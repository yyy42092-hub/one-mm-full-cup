/**
 * 《差一毫米就满杯》核心引擎 — 风格 B（3D 黏土/盲盒真贴图 + 实时物理液面版）
 *
 * 严格遵循抖音小站 4 条红线：
 * 1. 推荐流首屏仅使用单击（无长按/拖拽/双击依赖），滴管长按微调仅在详情页开放
 * 2. 预留抖音安全区（顶部状态栏、右侧原生按钮避让、详情页右侧 44pt 滑出区、底部避让）
 * 3. 100% 离线零外部请求，静音下视觉反馈完整（3D黏土放大镜 + 动态盲盒小表情 + 表面张力穹顶）
 * 4. 推荐流成绩无缝继承至详情页；切后台自动暂停并保存进度（先读后写）
 */
(function (global) {
  const { DRINKS, DRINK_LIST, LEVELS, evaluateResult, getStreakTitle, getGrandFinaleTitle } = global.GAME_DATA;

  const STORAGE_KEY = 'one_mm_full_cup_clay_v2';
  const StorageBridge = {
    async load() {
      try {
        if (global.doubridge && global.doubridge.cloudStorage && global.doubridge.cloudStorage.get) {
          const cloudData = await global.doubridge.cloudStorage.get(STORAGE_KEY);
          if (cloudData) return JSON.parse(cloudData);
        }
      } catch (_) {}
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return JSON.parse(raw);
      } catch (_) {}
      return {
        bestMm: null,
        maxLevel: 1,
        streak: 0,
        bestStreak: 0,
        totalCups: 0,
        lastDrink: 'strawberry'
      };
    },
    async save(patch) {
      const current = await this.load();
      const next = Object.assign({}, current, patch);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch (_) {}
      try {
        if (global.doubridge && global.doubridge.cloudStorage && global.doubridge.cloudStorage.set) {
          await global.doubridge.cloudStorage.set(STORAGE_KEY, JSON.stringify(next));
        }
      } catch (_) {}
      return next;
    }
  };

  function loadImg(src) {
    const img = new Image();
    img.src = src;
    return img;
  }

  class OneMmCupGame {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.sound = new global.SoundEngine();

      // 加载离线 3D 渲染素材
      this.assets = {
        bg: loadImg('./assets/bg_clay_stage.jpg'),
        teapot: loadImg('./assets/teapot.png'),
        ice: loadImg('./assets/ice.png'),
        strawberry: loadImg('./assets/strawberry.png')
      };

      this.w = 390;
      this.h = 693;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.safeArea = {
        top: 44,
        bottomFeed: 122,
        bottomDetail: 34,
        rightFeed: 74,
        rightDetail: 44
      };
      this.showSafeOverlay = false;

      this.mode = 'feed';
      this.state = 'pouring';

      this.progress = {
        bestMm: null,
        maxLevel: 1,
        streak: 0,
        bestStreak: 0,
        totalCups: 0,
        lastDrink: 'strawberry',
        bestRunScore: null,
        bestGrandTitle: null
      };
      this.currentLevelIndex = 0;
      this.feedDrinkIndex = 0;
      this.feedInheritedSummary = null;
      this.runResults = []; // 记录本轮 10 关每关成绩，用于通关后累加得出终极大称号
      this.finaleSummary = null;

      this.fill = 0.05;
      this.foamHeight = 0;
      this.foamTargetExtra = 0;
      this.pourSpeed = 0.25;
      this.cupWidthRatio = 0.50;
      this.drink = DRINKS.strawberry;
      this.overflowed = false;
      this.settleTimer = 0;
      this.dripHolding = false;
      this.dripCooldown = 0;
      this.dripDrops = [];
      this.teapotTilt = 1;
      this.cupSquash = 0;

      this.waveCount = 20;
      this.waveY = new Float32Array(this.waveCount);
      this.waveV = new Float32Array(this.waveCount);

      this.bubbles = [];
      this.particles = [];
      this.spills = [];
      this.toppings = [];
      this.shakeTime = 0;
      this.shakeMag = 0;
      this.flashAlpha = 0;
      this.flashColor = '#ffffff';
      this.result = null;
      this.elapsed = 0;
      this.buttons = [];

      this.lastTime = performance.now();
      this.paused = false;

      this.resize();
      this.bindEvents();
      this.initGame();
    }

    async initGame() {
      this.progress = await StorageBridge.load();
      this.readDouyinSafeArea();
      this.startRound(true);
      this.loop(performance.now());
    }

    readDouyinSafeArea() {
      try {
        if (global.doubridge && typeof global.doubridge.getSafeArea === 'function') {
          const sa = global.doubridge.getSafeArea();
          if (sa) {
            this.safeArea.top = Math.max(40, sa.top || 44);
            this.safeArea.bottomDetail = Math.max(30, sa.bottom || 34);
            this.safeArea.rightDetail = Math.max(44, sa.right || 44);
          }
        }
      } catch (_) {}
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      this.w = Math.max(320, rect.width);
      this.h = Math.max(520, rect.height);
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.w * this.dpr);
      this.canvas.height = Math.round(this.h * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    bindEvents() {
      window.addEventListener('resize', () => this.resize());

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          this.paused = true;
          this.dripHolding = false;
          this.sound.stopPour();
        } else {
          this.paused = false;
          this.lastTime = performance.now();
          if (this.state === 'pouring') {
            this.sound.startPour();
          }
        }
      });

      const getPos = (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return {
          x: ((clientX - rect.left) / rect.width) * this.w,
          y: ((clientY - rect.top) / rect.height) * this.h
        };
      };

      const onDown = (e) => {
        e.preventDefault();
        this.sound.ensureContext();
        const pt = getPos(e);

        for (let i = this.buttons.length - 1; i >= 0; i--) {
          const btn = this.buttons[i];
          if (btn.shape === 'circle') {
            const dx = pt.x - btn.cx;
            const dy = pt.y - btn.cy;
            if (dx * dx + dy * dy <= btn.r * btn.r) {
              if (btn.id === 'drip_hold') {
                this.dripHolding = true;
                this.spawnDrop();
                return;
              }
              btn.onClick();
              return;
            }
          } else if (pt.x >= btn.x && pt.x <= btn.x + btn.w && pt.y >= btn.y && pt.y <= btn.y + btn.h) {
            if (btn.id === 'drip_hold') {
              this.dripHolding = true;
              this.spawnDrop();
              return;
            }
            btn.onClick();
            return;
          }
        }

        if (this.state === 'pouring') {
          this.stopPouring();
          return;
        }

        if (this.mode === 'detail' && this.state === 'dripper') {
          this.dripHolding = true;
          this.spawnDrop();
        }
      };

      const onUp = () => {
        this.dripHolding = false;
      };

      this.canvas.addEventListener('pointerdown', onDown, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    }

    getCupRect() {
      const centerX = this.w * 0.50;
      const bottomY = this.h * 0.732;
      const cupW = Math.min(212, this.w * this.cupWidthRatio);
      const cupH = Math.min(256, this.h * 0.365);
      return {
        cx: centerX,
        topY: bottomY - cupH,
        bottomY,
        topW: cupW,
        bottomW: cupW * 0.78,
        h: cupH
      };
    }

    getTeapotTransform(cup) {
      const tw = Math.min(220, this.w * 0.56);
      const th = tw * (218 / 274);
      const anchorX = this.w - tw * 0.32;
      const anchorY = cup.topY - th * 0.54;
      const angle = this.teapotTilt > 0.5
        ? -0.14 * (this.teapotTilt - 0.5) * 2
        : 0.28 * (0.5 - this.teapotTilt) * 2;

      const localSpoutX = -tw * 0.5 + tw * 0.042;
      const localSpoutY = -th * 0.5 + th * 0.595;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const spoutX = anchorX + localSpoutX * cos - localSpoutY * sin;
      const spoutY = anchorY + localSpoutX * sin + localSpoutY * cos;

      return { tw, th, anchorX, anchorY, angle, spoutX, spoutY };
    }

    startRound(autoStart = true) {
      if (this.mode === 'feed') {
        this.drink = DRINK_LIST[this.feedDrinkIndex % DRINK_LIST.length];
        this.pourSpeed = 0.17;
        this.cupWidthRatio = 0.51;
      } else {
        const lv = LEVELS[this.currentLevelIndex % LEVELS.length];
        this.drink = DRINKS[lv.drink];
        this.pourSpeed = lv.speed;
        this.cupWidthRatio = lv.cupWidthRatio;
      }

      this.fill = 0.06;
      this.foamHeight = 0;
      this.foamTargetExtra = 0;
      this.overflowed = false;
      this.settleTimer = 0;
      this.dripHolding = false;
      this.dripCooldown = 0;
      this.dripDrops = [];
      this.teapotTilt = autoStart ? 1 : 0;
      this.cupSquash = 0.05;
      this.result = null;
      this.particles = [];
      this.spills = [];
      this.bubbles = [];
      this.waveY.fill(0);
      this.waveV.fill(0);
      this.initToppings();

      this.state = autoStart ? 'pouring' : 'dripper';
      if (autoStart && !this.paused) {
        this.sound.startPour();
      }
    }

    initToppings() {
      this.toppings = [];
      if (this.drink.topping === 'pearls') {
        for (let i = 0; i < 16; i++) {
          this.toppings.push({
            type: 'pearl',
            nx: -0.74 + Math.random() * 1.48,
            ny: 0.06 + Math.random() * 0.13,
            r: 6 + Math.random() * 2.4
          });
        }
      } else if (this.drink.topping === 'berries_ice') {
        this.toppings.push(
          { type: 'berry', nx: -0.34, depth: 0.78, size: 54, rot: -0.38, bobPhase: 0.2 },
          { type: 'ice', nx: 0.30, depth: 0.72, size: 58, rot: 0.22, bobPhase: 1.1 },
          { type: 'ice', nx: -0.22, depth: 0.44, size: 56, rot: -0.18, bobPhase: 2.0 },
          { type: 'berry', nx: 0.26, depth: 0.44, size: 52, rot: 0.42, bobPhase: 2.9 },
          { type: 'ice', nx: -0.10, depth: 0.18, size: 56, rot: 0.12, bobPhase: 3.6 },
          { type: 'ice', nx: 0.28, depth: 0.16, size: 50, rot: -0.25, bobPhase: 4.3 }
        );
      } else if (this.drink.topping === 'ice') {
        this.toppings.push(
          { type: 'ice', nx: -0.26, depth: 0.68, size: 54, rot: -0.2, bobPhase: 0.4 },
          { type: 'ice', nx: 0.28, depth: 0.60, size: 56, rot: 0.24, bobPhase: 1.7 },
          { type: 'ice', nx: -0.12, depth: 0.26, size: 54, rot: 0.1, bobPhase: 2.8 },
          { type: 'ice', nx: 0.24, depth: 0.22, size: 50, rot: -0.16, bobPhase: 3.9 }
        );
      } else if (this.drink.topping === 'lemon_ice') {
        this.toppings.push(
          { type: 'ice', nx: -0.25, depth: 0.66, size: 54, rot: -0.22, bobPhase: 0.5 },
          { type: 'ice', nx: 0.26, depth: 0.30, size: 54, rot: 0.18, bobPhase: 1.9 },
          { type: 'ice', nx: -0.12, depth: 0.20, size: 50, rot: 0.12, bobPhase: 3.2 },
          { type: 'lemon', nx: 0.30, depth: 0.64, size: 22, rot: 0.35, bobPhase: 1.1 },
          { type: 'lemon', nx: -0.34, depth: 0.40, size: 20, rot: -0.45, bobPhase: 2.5 }
        );
      }
    }

    stopPouring() {
      if (this.state !== 'pouring') return;
      this.sound.stopPour();
      this.sound.playStopClick();
      this.cupSquash = 0.04;

      const mid = Math.floor(this.waveCount / 2);
      this.waveV[mid] += 125;
      if (mid > 0) this.waveV[mid - 1] += 70;
      if (mid < this.waveCount - 1) this.waveV[mid + 1] += 70;

      this.foamHeight = 0;
      this.foamTargetExtra = 0;
      this.settleTimer = 0.18;
      this.state = 'settling';
    }

    spawnDrop() {
      if (this.state !== 'dripper' || this.overflowed) return;
      const cup = this.getCupRect();
      const tp = this.getTeapotTransform(cup);
      this.dripDrops.push({
        x: tp.spoutX,
        y: tp.spoutY + 2,
        vx: (cup.cx - tp.spoutX) * 1.45,
        vy: 120
      });
      this.dripCooldown = 0.14;
    }

    triggerOverflow() {
      if (this.overflowed) return;
      this.overflowed = true;
      this.dripHolding = false;
      this.sound.stopPour();
      this.sound.playOverflow();
      this.shakeTime = 0.28;
      this.shakeMag = 6.5;
      this.cupSquash = -0.055;
      this.flashAlpha = 0.20;
      this.flashColor = '#ff6b81';

      const cup = this.getCupRect();
      for (let i = 0; i < 24; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        this.particles.push({
          x: cup.cx + side * (cup.topW * 0.46),
          y: cup.topY + 2,
          vx: side * (35 + Math.random() * 85),
          vy: -45 - Math.random() * 90,
          r: 3 + Math.random() * 3.5,
          alpha: 1,
          color: this.drink.liquidTop
        });
      }
      for (let i = 0; i < 6; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        this.spills.push({
          side,
          xOffset: (Math.random() - 0.5) * 12,
          len: 10 + Math.random() * 18,
          speed: 95 + Math.random() * 65,
          w: 4.5 + Math.random() * 4
        });
      }
      this.finishRound();
    }

    finishRound() {
      if (this.state === 'result') return;
      this.state = 'result';
      this.dripHolding = false;
      this.sound.stopPour();

      const totalLevel = this.fill;
      const mmToRim = (1.0 - totalLevel) * 100;
      const effectiveMm = this.overflowed ? -Math.max(0.01, (totalLevel - 1.0) * 100) : Math.max(0, mmToRim);

      this.result = evaluateResult(effectiveMm, this.overflowed);
      this.result.mmDisplay = effectiveMm;

      if (this.result.passed) {
        const isGodlike = this.result.grade === 'SSS';
        this.sound.playPerfect(isGodlike);
        this.cupSquash = 0.075;
        this.flashAlpha = isGodlike ? 0.22 : 0.12;
        this.flashColor = '#fff2b2';
        this.spawnCelebrationParticles(isGodlike ? 34 : 18);
      }

      const totalCups = (this.progress.totalCups || 0) + 1;
      const streak = this.result.passed ? (this.progress.streak || 0) + 1 : 0;
      const bestStreak = Math.max(this.progress.bestStreak || 0, streak);
      let bestMm = this.progress.bestMm;
      if (!this.overflowed) {
        const absMm = +Math.abs(effectiveMm).toFixed(2);
        if (bestMm === null || absMm < bestMm) bestMm = absMm;
      }
      let maxLevel = this.progress.maxLevel || 1;
      let bestRunScore = this.progress.bestRunScore || null;
      let bestGrandTitle = this.progress.bestGrandTitle || null;

      if (this.mode === 'detail' && this.result.passed) {
        maxLevel = Math.min(LEVELS.length, Math.max(maxLevel, this.currentLevelIndex + 2));
        // 记录本关过关成绩（同关重玩覆盖更新）
        this.runResults[this.currentLevelIndex] = {
          level: this.currentLevelIndex + 1,
          drinkName: this.drink.shortName,
          mm: +Math.abs(effectiveMm).toFixed(2),
          score: this.result.score,
          grade: this.result.grade
        };

        // 如果刚好打通第 10 关，立即汇总 10 关总分与总误差生成终极大称号
        if (this.currentLevelIndex === LEVELS.length - 1) {
          let totalScore = 0;
          let totalMm = 0;
          for (let i = 0; i < LEVELS.length; i++) {
            const rec = this.runResults[i] || { level: i + 1, drinkName: DRINKS[LEVELS[i].drink].shortName, mm: 0, score: 85, grade: 'B' };
            this.runResults[i] = rec;
            totalScore += rec.score;
            totalMm += rec.mm;
          }
          totalScore = +totalScore.toFixed(2);
          totalMm = +totalMm.toFixed(2);
          const grand = getGrandFinaleTitle(totalScore, totalMm);
          this.finaleSummary = {
            totalScore,
            totalMm,
            avgMm: +(totalMm / LEVELS.length).toFixed(2),
            grand,
            records: this.runResults.slice()
          };
          if (bestRunScore === null || totalScore > bestRunScore) {
            bestRunScore = totalScore;
            bestGrandTitle = grand.title;
          }
        }
      }

      if (this.mode === 'feed') {
        this.feedInheritedSummary = {
          grade: this.result.grade,
          mm: effectiveMm,
          drinkName: this.drink.shortName,
          overflowed: this.overflowed
        };
      }

      StorageBridge.save({
        bestMm,
        maxLevel,
        streak,
        bestStreak,
        totalCups,
        lastDrink: this.drink.id,
        bestRunScore,
        bestGrandTitle
      }).then((saved) => {
        this.progress = saved;
      });
    }

    spawnCelebrationParticles(count) {
      const cup = this.getCupRect();
      const colors = ['#ffe07d', '#ff96a8', '#ffffff', '#9be084', '#ffd154'];
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI * 0.12 - Math.random() * Math.PI * 0.76;
        const speed = 95 + Math.random() * 185;
        this.particles.push({
          x: cup.cx + (Math.random() - 0.5) * cup.topW * 0.78,
          y: cup.topY + 4,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 35,
          r: 3 + Math.random() * 4,
          alpha: 1,
          color: colors[i % colors.length]
        });
      }
    }

    enterDetailMode() {
      this.mode = 'detail';
      this.sound.stopPour();
      this.currentLevelIndex = 0;
      this.runResults = [];
      this.finaleSummary = null;
      this.startRound(true);
    }

    switchModeToggle() {
      this.sound.stopPour();
      this.mode = this.mode === 'feed' ? 'detail' : 'feed';
      if (this.mode === 'detail') {
        this.currentLevelIndex = 0;
        this.runResults = [];
        this.finaleSummary = null;
      }
      this.startRound(true);
    }

    openFinaleScreen() {
      this.state = 'finale';
      this.sound.playPerfect(true);
      this.spawnCelebrationParticles(44);
    }

    update(dt) {
      if (this.paused) return;
      this.elapsed += dt;

      const targetTilt = (this.state === 'pouring' || this.dripHolding) ? 1 : 0.15;
      this.teapotTilt += (targetTilt - this.teapotTilt) * Math.min(1, dt * 10);
      this.cupSquash += (0 - this.cupSquash) * Math.min(1, dt * 12);

      if (this.state === 'pouring') {
        const accel = 1 + this.fill * 0.06;
        this.fill += this.pourSpeed * accel * dt;
        this.sound.updatePour(this.fill);

        const mid = Math.floor(this.waveCount / 2);
        this.waveV[mid] += (Math.random() - 0.5) * 380 * dt;

        if (Math.random() < this.drink.bubbleRate * 0.75) {
          this.spawnBubble();
        }
        if (this.fill > 1.0) {
          this.triggerOverflow();
        }
      }

      if (this.state === 'settling') {
        this.settleTimer -= dt;
        if (this.fill > 1.0) {
          this.triggerOverflow();
        } else if (this.settleTimer <= 0) {
          if (this.mode === 'feed') this.finishRound();
          else this.state = 'dripper';
        }
      }

      if (this.state === 'dripper' && this.dripHolding) {
        this.dripCooldown -= dt;
        if (this.dripCooldown <= 0) this.spawnDrop();
      }

      const cup = this.getCupRect();
      const surfaceY = cup.bottomY - Math.min(1.0, this.fill) * cup.h;
      for (let i = this.dripDrops.length - 1; i >= 0; i--) {
        const d = this.dripDrops[i];
        d.vy += 700 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (d.y >= surfaceY) {
          this.dripDrops.splice(i, 1);
          this.fill += 0.0038;
          this.cupSquash = 0.022;
          this.sound.playDrop(this.fill);
          const mid = Math.floor(this.waveCount / 2);
          this.waveV[mid] += 50;
          if (this.fill > 1.0) {
            this.triggerOverflow();
            break;
          }
        }
      }

      const k = 120;
      const damp = 6.4;
      for (let i = 0; i < this.waveCount; i++) {
        const force = -k * this.waveY[i] - damp * this.waveV[i];
        this.waveV[i] += force * dt;
        this.waveY[i] += this.waveV[i] * dt;
      }
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < this.waveCount; i++) {
          if (i > 0) this.waveV[i - 1] += 0.22 * (this.waveY[i] - this.waveY[i - 1]) * 24;
          if (i < this.waveCount - 1) this.waveV[i + 1] += 0.22 * (this.waveY[i] - this.waveY[i + 1]) * 24;
        }
      }

      for (let i = this.bubbles.length - 1; i >= 0; i--) {
        const b = this.bubbles[i];
        b.ny += b.speed * dt;
        b.nx += Math.sin(this.elapsed * 4.5 + b.phase) * 0.06 * dt;
        if (b.ny >= this.fill) this.bubbles.splice(i, 1);
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.vy += 400 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.alpha -= dt * 1.1;
        if (p.alpha <= 0) this.particles.splice(i, 1);
      }

      for (const sp of this.spills) {
        sp.len = Math.min(cup.h * 0.85, sp.len + sp.speed * dt);
      }

      if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.2);
    }

    spawnBubble() {
      this.bubbles.push({
        nx: (Math.random() - 0.5) * 1.44,
        ny: 0.04 + Math.random() * Math.max(0.05, this.fill * 0.55),
        r: 1.4 + Math.random() * 2.6,
        speed: 0.18 + Math.random() * 0.30,
        phase: Math.random() * Math.PI * 2
      });
    }

    render() {
      const ctx = this.ctx;
      this.buttons = [];
      const cup = this.getCupRect();

      ctx.save();
      if (this.shakeTime > 0) {
        ctx.translate(
          (Math.random() - 0.5) * this.shakeMag * 2,
          (Math.random() - 0.5) * this.shakeMag * 2
        );
      }

      this.draw3DStageBackdrop(ctx, cup);
      this.drawTopTitleAndHUD(ctx);

      ctx.save();
      const sx = 1 + this.cupSquash * 0.5;
      const sy = 1 - this.cupSquash * 0.5;
      ctx.translate(cup.cx, cup.bottomY);
      ctx.scale(sx, sy);
      ctx.translate(-cup.cx, -cup.bottomY);
      this.drawCupAndLiquid(ctx, cup);
      ctx.restore();

      this.draw3DTeapotAndStream(ctx, cup);
      this.drawClayMagnifier(ctx, cup);
      this.drawBottomUI(ctx, cup);

      if (this.state === 'finale' && this.finaleSummary) {
        this.drawGrandFinaleOverlay(ctx);
      }

      for (const p of this.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (this.flashAlpha > 0) {
        ctx.fillStyle = this.flashColor;
        ctx.globalAlpha = this.flashAlpha;
        ctx.fillRect(0, 0, this.w, this.h);
        ctx.globalAlpha = 1;
      }

      ctx.restore();

      if (this.showSafeOverlay) {
        this.drawSafeAreaOverlay(ctx);
      }
    }

    draw3DStageBackdrop(ctx, cup) {
      const bg = this.assets.bg;
      if (bg && bg.complete && bg.naturalWidth > 0) {
        const imgRatio = bg.naturalWidth / bg.naturalHeight;
        const stageRatio = this.w / this.h;
        let dw = this.w;
        let dh = this.h;
        let dx = 0;
        let dy = 0;
        if (stageRatio > imgRatio) {
          dh = this.w / imgRatio;
          dy = (this.h - dh) * 0.5;
        } else {
          dw = this.h * imgRatio;
          dx = (this.w - dw) * 0.5;
        }
        ctx.drawImage(bg, dx, dy, dw, dh);

        if (this.drink.id !== 'strawberry') {
          ctx.save();
          ctx.globalAlpha = 0.18;
          ctx.fillStyle = this.drink.bgTop;
          ctx.fillRect(0, 0, this.w, this.h);
          ctx.restore();
        }
      } else {
        const g = ctx.createLinearGradient(0, 0, 0, this.h);
        g.addColorStop(0, this.drink.bgTop);
        g.addColorStop(1, this.drink.tableBottom);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, this.w, this.h);
      }

      ctx.save();
      const ao = ctx.createRadialGradient(cup.cx, cup.bottomY + 3, 12, cup.cx, cup.bottomY + 4, cup.bottomW * 0.58);
      ao.addColorStop(0, 'rgba(105, 62, 48, 0.30)');
      ao.addColorStop(0.65, 'rgba(120, 74, 58, 0.14)');
      ao.addColorStop(1, 'rgba(120, 74, 58, 0)');
      ctx.fillStyle = ao;
      ctx.beginPath();
      ctx.ellipse(cup.cx, cup.bottomY + 4, cup.bottomW * 0.58, 15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    drawTopTitleAndHUD(ctx) {
      const pillY = 12;
      const pillH = 24;
      this.drawSoftPill(ctx, {
        id: 'mode_toggle',
        x: 14,
        y: pillY,
        w: 82,
        h: pillH,
        text: this.mode === 'feed' ? '推荐流模式' : '详情页模式',
        bg: 'rgba(255,255,255,0.68)',
        color: this.drink.inkColor,
        fontSize: 10.5,
        onClick: () => this.switchModeToggle()
      });
      this.drawSoftPill(ctx, {
        id: 'safe_toggle',
        x: 102,
        y: pillY,
        w: 66,
        h: pillH,
        text: this.showSafeOverlay ? '安全区:开' : '安全区:关',
        bg: this.showSafeOverlay ? 'rgba(242,107,130,0.34)' : 'rgba(255,255,255,0.58)',
        color: this.drink.inkColor,
        fontSize: 10.5,
        onClick: () => { this.showSafeOverlay = !this.showSafeOverlay; }
      });
      this.drawSoftPill(ctx, {
        id: 'mute_toggle',
        x: 174,
        y: pillY,
        w: 52,
        h: pillH,
        text: this.sound.muted ? '🔇静音' : '🔊音效',
        bg: 'rgba(255,255,255,0.58)',
        color: this.drink.inkColor,
        fontSize: 10.5,
        onClick: () => this.sound.setMuted(!this.sound.muted)
      });

      const tx = 20;
      const ty = this.safeArea.top + 36;
      ctx.save();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';

      const drawCandyTitle = (text, x, y, size, fillTop, fillBot) => {
        ctx.font = `900 ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
        ctx.strokeStyle = 'rgba(176, 86, 98, 0.28)';
        ctx.lineWidth = 14;
        ctx.strokeText(text, x, y + 4);
        ctx.strokeStyle = '#fff9f4';
        ctx.lineWidth = 11;
        ctx.strokeText(text, x, y);
        ctx.strokeStyle = '#d95b74';
        ctx.lineWidth = 5;
        ctx.strokeText(text, x, y);
        const g = ctx.createLinearGradient(0, y - size * 0.45, 0, y + size * 0.45);
        g.addColorStop(0, fillTop);
        g.addColorStop(1, fillBot);
        ctx.fillStyle = g;
        ctx.fillText(text, x, y);
      };

      drawCandyTitle('差一毫米', tx, ty, 32, '#fff0f3', '#ff9eb0');
      drawCandyTitle('就满杯', tx + 26, ty + 38, 32, '#fff8d6', '#ffd275');

      const sb = this.assets.strawberry;
      if (sb && sb.complete && sb.naturalWidth > 0) {
        ctx.drawImage(sb, tx - 2, ty + 24, 22, 26);
      }

      // 饮品盲盒铭牌（双行紧凑排版：彻底远离右上茶壶嘴，又完整落在放大镜上方空白区）
      const drinkIcons = {
        strawberry: '🍓',
        milktea: '🧋',
        matcha: '🍵',
        cola: '🍋',
        beer: '🍺'
      };
      const icon = drinkIcons[this.drink.id] || '🥤';
      const primaryText = this.mode === 'feed'
        ? `${icon} ${this.drink.name}`
        : `第${LEVELS[this.currentLevelIndex % LEVELS.length].level}关 · ${icon} ${this.drink.name}`;

      ctx.font = 'bold 12px "PingFang SC", sans-serif';
      const pw = ctx.measureText(primaryText).width + 20;
      ctx.fillStyle = 'rgba(255, 251, 246, 0.88)';
      this.roundRect(ctx, tx, ty + 59, pw, 23, 11.5);
      ctx.fill();
      ctx.strokeStyle = this.drink.btnOuter;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = this.drink.inkColor;
      ctx.fillText(primaryText, tx + 10, ty + 71);

      // 第二行轻量化战绩条（连胜 + 0.01mm 最佳记录）
      const statParts = [];
      if (this.mode === 'detail') statParts.push(`连胜 ${this.progress.streak}`);
      if (this.progress.bestMm !== null) statParts.push(`最佳 ${this.progress.bestMm.toFixed(2)}mm`);
      if (statParts.length > 0) {
        const statText = statParts.join(' · ');
        ctx.font = '600 10.5px "PingFang SC", sans-serif';
        const sw = ctx.measureText(statText).width + 16;
        ctx.fillStyle = 'rgba(255, 250, 244, 0.62)';
        this.roundRect(ctx, tx, ty + 86, sw, 19, 9.5);
        ctx.fill();
        ctx.fillStyle = '#8f5e52';
        ctx.fillText(statText, tx + 8, ty + 96);
      }
      ctx.restore();
    }

    draw3DTeapotAndStream(ctx, cup) {
      const tp = this.getTeapotTransform(cup);
      const liquidY = cup.bottomY - Math.min(1.0, this.fill) * cup.h;

      if (this.state === 'pouring') {
        ctx.save();
        const wobble = Math.sin(this.elapsed * 24) * 1.2;
        const targetX = cup.cx + 4 + wobble * 0.5;
        const cpX = tp.spoutX - 18;
        const cpY = tp.spoutY + (liquidY - tp.spoutY) * 0.22;

        ctx.strokeStyle = this.drink.streamColor;
        ctx.globalAlpha = 0.86;
        ctx.lineWidth = 10 + wobble * 0.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tp.spoutX, tp.spoutY);
        ctx.quadraticCurveTo(cpX, cpY, targetX, liquidY + 4);
        ctx.stroke();

        ctx.globalAlpha = 0.72;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(tp.spoutX - 1.5, tp.spoutY + 1);
        ctx.quadraticCurveTo(cpX - 2, cpY, targetX - 1.8, liquidY);
        ctx.stroke();

        ctx.globalAlpha = 0.62;
        ctx.lineWidth = 1.6;
        const rippleR = 7 + ((this.elapsed * 26) % 12);
        ctx.beginPath();
        ctx.ellipse(targetX, liquidY + 2, rippleR, rippleR * 0.34, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      for (const d of this.dripDrops) {
        ctx.save();
        ctx.fillStyle = this.drink.liquidTop;
        ctx.beginPath();
        ctx.arc(d.x, d.y, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.72)';
        ctx.beginPath();
        ctx.arc(d.x - 1.6, d.y - 1.6, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const img = this.assets.teapot;
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.save();
        ctx.translate(tp.anchorX, tp.anchorY);
        ctx.rotate(tp.angle);
        ctx.shadowColor = 'rgba(135, 86, 70, 0.22)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 8;
        ctx.drawImage(img, -tp.tw / 2, -tp.th / 2, tp.tw, tp.th);
        ctx.restore();
      }
    }

    drawCupAndLiquid(ctx, cup) {
      const topL = cup.cx - cup.topW / 2;
      const topR = cup.cx + cup.topW / 2;
      const botL = cup.cx - cup.bottomW / 2;
      const botR = cup.cx + cup.bottomW / 2;
      const rimRy = 11;

      // 杯内裁剪路径（顶部向上微拱，与杯口透视一致，无平直横线重影）
      const cupClipPath = () => {
        ctx.beginPath();
        ctx.moveTo(topL, cup.topY);
        ctx.lineTo(botL, cup.bottomY - 18);
        ctx.quadraticCurveTo(botL + 2, cup.bottomY, botL + 22, cup.bottomY);
        ctx.lineTo(botR - 22, cup.bottomY);
        ctx.quadraticCurveTo(botR - 2, cup.bottomY, botR, cup.bottomY - 18);
        ctx.lineTo(topR, cup.topY);
        ctx.ellipse(cup.cx, cup.topY, cup.topW * 0.5, rimRy, 0, 0, Math.PI, true);
        ctx.closePath();
      };

      // 仅绘制左右杯壁与杯底（顶部开口，彻底消除与杯口椭圆重叠的双线重影！）
      const cupWallsPath = () => {
        ctx.beginPath();
        ctx.moveTo(topL, cup.topY);
        ctx.lineTo(botL, cup.bottomY - 18);
        ctx.quadraticCurveTo(botL + 2, cup.bottomY, botL + 22, cup.bottomY);
        ctx.lineTo(botR - 22, cup.bottomY);
        ctx.quadraticCurveTo(botR - 2, cup.bottomY, botR, cup.bottomY - 18);
        ctx.lineTo(topR, cup.topY);
      };

      ctx.save();
      // 1. 玻璃背壁底色
      cupClipPath();
      const glassBg = ctx.createLinearGradient(topL, cup.topY, topR, cup.topY);
      glassBg.addColorStop(0, 'rgba(255, 255, 255, 0.52)');
      glassBg.addColorStop(0.22, 'rgba(255, 255, 255, 0.14)');
      glassBg.addColorStop(0.78, 'rgba(255, 255, 255, 0.12)');
      glassBg.addColorStop(1, 'rgba(255, 255, 255, 0.45)');
      ctx.fillStyle = glassBg;
      ctx.fill();

      // 2. 杯口后半弧（在液体后面，制造真实 3D 纵深）
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(cup.cx, cup.topY, cup.topW * 0.5, rimRy, 0, Math.PI, Math.PI * 2);
      ctx.stroke();

      // 3. 裁剪杯内绘制液体与配料
      ctx.save();
      cupClipPath();
      ctx.clip();

      const clampedFill = Math.min(1.01, this.fill);
      const liquidSurfaceY = cup.bottomY - clampedFill * cup.h;

      const liqGrad = ctx.createLinearGradient(0, liquidSurfaceY, 0, cup.bottomY);
      liqGrad.addColorStop(0, this.drink.liquidTop + 'e6');
      liqGrad.addColorStop(0.55, this.drink.liquidMid + 'eb');
      liqGrad.addColorStop(1, this.drink.liquidBottom + 'f2');
      ctx.fillStyle = liqGrad;
      ctx.beginPath();
      ctx.moveTo(topL - 10, cup.bottomY + 12);
      for (let i = 0; i < this.waveCount; i++) {
        const t = i / (this.waveCount - 1);
        ctx.lineTo(topL + t * cup.topW, liquidSurfaceY + this.waveY[i]);
      }
      ctx.lineTo(topR + 10, cup.bottomY + 12);
      ctx.closePath();
      ctx.fill();

      this.draw3DToppings(ctx, cup, liquidSurfaceY);

      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = this.drink.liquidTop;
      ctx.fillRect(topL - 4, liquidSurfaceY, cup.topW + 8, cup.bottomY - liquidSurfaceY + 4);
      ctx.restore();

      if (this.fill > 0.06) {
        const wAtSurf = cup.bottomW + (cup.topW - cup.bottomW) * Math.min(1, this.fill);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
        ctx.beginPath();
        ctx.ellipse(cup.cx, liquidSurfaceY + 2, wAtSurf * 0.48, rimRy * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const b of this.bubbles) {
        const y = cup.bottomY - b.ny * cup.h;
        const wAtY = cup.bottomW + (cup.topW - cup.bottomW) * b.ny;
        const x = cup.cx + b.nx * (wAtY * 0.42);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(x, y, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      const baseGrad = ctx.createLinearGradient(0, cup.bottomY - 18, 0, cup.bottomY);
      baseGrad.addColorStop(0, 'rgba(255,255,255,0)');
      baseGrad.addColorStop(0.65, 'rgba(255,255,255,0.45)');
      baseGrad.addColorStop(1, 'rgba(255,255,255,0.78)');
      ctx.fillStyle = baseGrad;
      ctx.fillRect(botL - 6, cup.bottomY - 18, cup.bottomW + 12, 20);

      ctx.restore();

      // 4. 表面张力 Q 弹微凸水膜（以液体高度为准）
      if (!this.overflowed && this.fill > 0.985) {
        const bulge = Math.min(11, (this.fill - 0.985) * 480);
        ctx.fillStyle = this.drink.liquidTop;
        ctx.beginPath();
        ctx.moveTo(topL + 4, cup.topY + 1);
        ctx.quadraticCurveTo(cup.cx, cup.topY - bulge * 2.1, topR - 4, cup.topY + 1);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.72)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cup.cx - cup.topW * 0.25, cup.topY - bulge * 0.7);
        ctx.quadraticCurveTo(cup.cx, cup.topY - bulge * 1.35, cup.cx + cup.topW * 0.22, cup.topY - bulge * 0.65);
        ctx.stroke();
      }

      // 5. 溢出水流（严格贴合梯形杯壁斜率向下流淌，不再悬空！）
      if (this.overflowed) {
        ctx.save();
        ctx.strokeStyle = this.drink.liquidTop;
        ctx.lineCap = 'round';
        for (const sp of this.spills) {
          const ratio = Math.min(0.92, sp.len / cup.h);
          const startX = sp.side < 0 ? topL + 2 + sp.xOffset * 0.2 : topR - 2 + sp.xOffset * 0.2;
          const endX = sp.side < 0
            ? topL + (botL - topL) * ratio + 2 + sp.xOffset * 0.2
            : topR + (botR - topR) * ratio - 2 + sp.xOffset * 0.2;
          ctx.lineWidth = sp.w;
          ctx.beginPath();
          ctx.moveTo(startX, cup.topY + 3);
          ctx.lineTo(endX, cup.topY + 3 + sp.len);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 6. 玻璃杯两侧壁与杯底描边（开口顶部，无重影！）
      cupWallsPath();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.90)';
      ctx.lineWidth = 3;
      ctx.stroke();

      // 7. 清晰醒目的单一杯口前缘 + 高对比度满杯基准线
      ctx.save();
      // 柔和底层暗描边（让杯口在浅色背景上依然一目了然）
      ctx.strokeStyle = this.overflowed ? 'rgba(235, 64, 86, 0.95)' : 'rgba(186, 118, 22, 0.85)';
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.ellipse(cup.cx, cup.topY, cup.topW * 0.5, rimRy, 0, 0, Math.PI);
      ctx.stroke();

      // 上层亮金/亮红核心线
      ctx.strokeStyle = this.overflowed ? '#ff6b7d' : '#ffe169';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(cup.cx, cup.topY, cup.topW * 0.5, rimRy, 0, 0, Math.PI);
      ctx.stroke();

      // 右侧清晰「满杯线」小指示标
      const tagX = topR + 6;
      const tagY = cup.topY;
      ctx.fillStyle = this.overflowed ? '#eb4d62' : '#d98a16';
      ctx.beginPath();
      ctx.moveTo(tagX, tagY);
      ctx.lineTo(tagX + 6, tagY - 4);
      ctx.lineTo(tagX + 6, tagY + 4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = this.overflowed ? '#eb4d62' : '#8a5210';
      ctx.font = 'bold 10.5px "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('满杯线', tagX + 8, tagY);
      ctx.restore();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(topL + 13, cup.topY + 24);
      ctx.lineTo(botL + 14, cup.bottomY - 26);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(topR - 12, cup.topY + 28);
      ctx.lineTo(botR - 13, cup.bottomY - 32);
      ctx.stroke();

      this.drawKawaiiFace(ctx, cup);

      ctx.restore();
    }

    draw3DToppings(ctx, cup, surfaceY) {
      const iceImg = this.assets.ice;
      const berryImg = this.assets.strawberry;

      for (const t of this.toppings) {
        if (t.type === 'pearl') {
          const y = cup.bottomY - t.ny * cup.h;
          const x = cup.cx + t.nx * (cup.bottomW * 0.42);
          const pg = ctx.createRadialGradient(x - 2, y - 2, 1, x, y, t.r);
          pg.addColorStop(0, '#6b4230');
          pg.addColorStop(0.5, '#3b2016');
          pg.addColorStop(1, '#1e0e08');
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.arc(x, y, t.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.45)';
          ctx.beginPath();
          ctx.arc(x - t.r * 0.32, y - t.r * 0.32, t.r * 0.25, 0, Math.PI * 2);
          ctx.fill();
        } else if (t.type === 'ice' && this.fill > 0.12) {
          const bob = Math.sin(this.elapsed * 2.5 + t.bobPhase) * 2.4;
          const targetY = cup.bottomY - Math.min(this.fill * t.depth, this.fill - 0.08) * cup.h + bob;
          const y = Math.max(surfaceY + t.size * 0.38, Math.min(cup.bottomY - t.size * 0.48, targetY));
          const x = cup.cx + t.nx * (cup.topW * 0.38);
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(t.rot + Math.sin(this.elapsed * 1.6 + t.bobPhase) * 0.05);
          ctx.globalAlpha = 0.86;
          if (iceImg && iceImg.complete && iceImg.naturalWidth > 0) {
            ctx.drawImage(iceImg, -t.size / 2, -t.size / 2, t.size, t.size);
          }
          ctx.restore();
        } else if (t.type === 'berry' && this.fill > 0.14) {
          const bob = Math.sin(this.elapsed * 2.2 + t.bobPhase) * 2.4;
          const targetY = cup.bottomY - Math.min(this.fill * t.depth, this.fill - 0.10) * cup.h + bob;
          const y = Math.max(surfaceY + t.size * 0.38, Math.min(cup.bottomY - t.size * 0.45, targetY));
          const x = cup.cx + t.nx * (cup.topW * 0.38);
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(t.rot + Math.sin(this.elapsed * 1.4 + t.bobPhase) * 0.04);
          ctx.globalAlpha = 0.94;
          if (berryImg && berryImg.complete && berryImg.naturalWidth > 0) {
            const bw = t.size * (134 / 160);
            ctx.drawImage(berryImg, -bw / 2, -t.size / 2, bw, t.size);
          }
          ctx.restore();
        } else if (t.type === 'lemon' && this.fill > 0.15) {
          const bob = Math.sin(this.elapsed * 2.4 + t.bobPhase) * 2.4;
          const targetY = cup.bottomY - Math.min(this.fill * t.depth, this.fill - 0.1) * cup.h + bob;
          const y = Math.max(surfaceY + 20, Math.min(cup.bottomY - 22, targetY));
          const x = cup.cx + t.nx * (cup.topW * 0.36);
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(t.rot);
          ctx.fillStyle = '#ffe052';
          ctx.beginPath();
          ctx.arc(0, 0, t.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fff9d6';
          ctx.beginPath();
          ctx.arc(0, 0, t.size * 0.82, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffd23f';
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, t.size * 0.72, a + 0.08, a + Math.PI / 3 - 0.08);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }
      }
    }

    drawKawaiiFace(ctx, cup) {
      const fy = cup.topY + cup.h * 0.46;
      const eyeGap = cup.topW * 0.165;
      const isNervous = !this.overflowed && this.state !== 'result' && this.fill >= 0.80;
      const isHappyWin = this.state === 'result' && this.result && this.result.passed && (this.result.grade === 'SSS' || this.result.grade === 'S');

      ctx.save();
      ctx.fillStyle = 'rgba(255, 118, 145, 0.34)';
      ctx.beginPath();
      ctx.ellipse(cup.cx - eyeGap - 10, fy + 8, 9, 5, 0, 0, Math.PI * 2);
      ctx.ellipse(cup.cx + eyeGap + 10, fy + 8, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#4a2720';
      ctx.fillStyle = '#4a2720';
      ctx.lineCap = 'round';
      ctx.lineWidth = 3.2;

      if (this.overflowed) {
        const drawXEye = (ex, dir) => {
          ctx.beginPath();
          ctx.moveTo(ex - 6 * dir, fy - 5);
          ctx.lineTo(ex + 5 * dir, fy);
          ctx.lineTo(ex - 6 * dir, fy + 5);
          ctx.stroke();
        };
        drawXEye(cup.cx - eyeGap, 1);
        drawXEye(cup.cx + eyeGap, -1);
        ctx.beginPath();
        ctx.arc(cup.cx, fy + 13, 6, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      } else if (isHappyWin) {
        [-1, 1].forEach((side) => {
          ctx.beginPath();
          ctx.arc(cup.cx + side * eyeGap, fy + 2, 7, Math.PI * 1.12, Math.PI * 1.88);
          ctx.stroke();
        });
        ctx.fillStyle = '#ff6f87';
        ctx.beginPath();
        ctx.arc(cup.cx, fy + 7, 7.5, 0, Math.PI);
        ctx.fill();
        ctx.stroke();
      } else {
        const eyeR = isNervous ? 7.4 : 6.4;
        [-1, 1].forEach((side) => {
          const ex = cup.cx + side * eyeGap;
          ctx.fillStyle = '#46251e';
          ctx.beginPath();
          ctx.arc(ex, fy, eyeR, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(ex - 2.3, fy - 2.3, 2.3, 0, Math.PI * 2);
          ctx.fill();
        });

        if (isNervous) {
          ctx.strokeStyle = '#46251e';
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.ellipse(cup.cx, fy + 10, 4.2, 5.5, 0, 0, Math.PI * 2);
          ctx.stroke();
          const sx = cup.cx + eyeGap + 15;
          const sy = fy - 14 + Math.sin(this.elapsed * 12) * 2;
          ctx.fillStyle = '#8ad8ff';
          ctx.beginPath();
          ctx.moveTo(sx, sy - 7);
          ctx.quadraticCurveTo(sx + 6, sy + 2, sx, sy + 6);
          ctx.quadraticCurveTo(sx - 6, sy + 2, sx, sy - 7);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(cup.cx, fy + 4, 8.5, Math.PI * 0.18, Math.PI * 0.82);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    drawClayMagnifier(ctx, cup) {
      const mmLeft = (1.0 - this.fill) * 100;
      const r = 42;
      const mx = Math.max(r + 14, cup.cx - cup.topW * 0.5 - 6);
      const my = cup.topY + 12;

      ctx.save();
      ctx.fillStyle = 'rgba(138, 86, 74, 0.20)';
      ctx.beginPath();
      ctx.arc(mx, my + 5, r + 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.arc(mx, my, r - 4, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = '#fff8f2';
      ctx.fillRect(mx - r, my - r, r * 2, r * 2);

      const rimLineY = my - 4;
      const pxPerMm = 4.6;
      const liqY = rimLineY + mmLeft * pxPerMm;

      // 放大镜内直接显示彩色液体液面（不再被泡沫干扰判断）
      ctx.fillStyle = this.drink.liquidTop;
      ctx.fillRect(mx - r, liqY, r * 2, r * 3);

      ctx.strokeStyle = this.overflowed ? '#ff5263' : '#f2b824';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(mx - r, rimLineY);
      ctx.lineTo(mx + r, rimLineY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = 'rgba(109, 60, 51, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(mx - r, liqY);
      ctx.lineTo(mx + r, liqY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = this.overflowed ? '#e03c52' : this.drink.inkColor;
      ctx.font = 'bold 12px "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.overflowed ? '溢出!' : `${Math.max(0, mmLeft).toFixed(2)}mm`, mx, my + 12);

      const sheen = ctx.createLinearGradient(mx - r, my - r, mx, my);
      sheen.addColorStop(0, 'rgba(255,255,255,0.68)');
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      ctx.beginPath();
      ctx.ellipse(mx - 10, my - 16, r * 0.65, r * 0.36, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = this.overflowed ? '#f26b7a' : this.drink.btnOuter;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = this.drink.btnInner;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(mx, my, r - 1.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(mx, my, r + 3, Math.PI * 1.15, Math.PI * 1.78);
      ctx.stroke();
      ctx.restore();
    }

    drawBottomUI(ctx, cup) {
      const bottomSafe = this.mode === 'feed' ? this.safeArea.bottomFeed : this.safeArea.bottomDetail;
      const maxBottom = this.h - bottomSafe;
      const areaTop = cup.bottomY + 38;

      const leftBtnX = 44;
      const leftBtnY = cup.bottomY - 26;
      this.drawClayCircleButton(ctx, {
        id: 'quick_reset',
        cx: leftBtnX,
        cy: leftBtnY,
        r: 22,
        icon: 'reset',
        onClick: () => {
          if (this.mode === 'feed') this.feedDrinkIndex++;
          this.startRound(true);
        }
      });

      if (this.mode === 'detail' && this.state === 'dripper') {
        this.drawClayCircleButton(ctx, {
          id: 'drip_hold',
          cx: leftBtnX,
          cy: leftBtnY + 56,
          r: 25,
          icon: 'drop',
          active: this.dripHolding,
          onClick: () => {}
        });
      }

      if (this.state === 'pouring') {
        const pulse = 0.80 + Math.sin(this.elapsed * 7) * 0.20;
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.fillStyle = 'rgba(255, 250, 244, 0.86)';
        const tipW = 242;
        const tipH = 38;
        const tipY = Math.min(areaTop + 10, maxBottom - tipH - 4);
        this.roundRect(ctx, cup.cx - tipW / 2, tipY, tipW, tipH, 19);
        ctx.fill();
        ctx.strokeStyle = this.drink.btnOuter;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = this.drink.inkColor;
        ctx.font = 'bold 14px "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('👆 轻点屏幕任意位置 · 立刻停水', cup.cx, tipY + tipH / 2 + 0.5);
        ctx.restore();
        return;
      }

      if (this.state === 'settling') {
        ctx.save();
        ctx.fillStyle = this.drink.inkColor;
        ctx.font = 'bold 15px "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('✨ 液面稳定中...', cup.cx, Math.min(areaTop + 26, maxBottom - 16));
        ctx.restore();
        return;
      }

      if (this.state === 'dripper') {
        const btnY = Math.min(areaTop + 12, maxBottom - 52);
        const w1 = 156;
        const w2 = 104;
        const gap = 10;
        const startX = cup.cx - (w1 + w2 + gap) / 2;

        this.drawClayPillButton(ctx, {
          id: 'drip_hold',
          x: startX,
          y: btnY,
          w: w1,
          h: 46,
          text: this.dripHolding ? '💧 正在滴水...' : '💧 按住滴管微调',
          outer: this.drink.btnOuter,
          inner: this.dripHolding ? '#ffe07d' : this.drink.btnInner,
          color: this.drink.inkColor,
          onClick: () => {}
        });

        this.drawClayPillButton(ctx, {
          id: 'settle_now',
          x: startX + w1 + gap,
          y: btnY,
          w: w2,
          h: 46,
          text: '就这杯结算',
          outer: '#d8c3b8',
          inner: '#fff8f0',
          color: this.drink.inkColor,
          onClick: () => this.finishRound()
        });
        return;
      }

      if (this.state === 'result' && this.result) {
        const cardW = Math.min(306, this.w - (this.mode === 'feed' ? 84 : 62));
        const cardH = 126;
        const cardX = cup.cx - cardW / 2;
        const cardY = Math.min(areaTop + 2, maxBottom - cardH - 4);

        ctx.save();
        ctx.fillStyle = 'rgba(138, 86, 74, 0.18)';
        this.roundRect(ctx, cardX, cardY + 5, cardW, cardH, 22);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 252, 247, 0.96)';
        ctx.strokeStyle = this.overflowed ? '#f2798b' : this.drink.btnOuter;
        ctx.lineWidth = 3;
        this.roundRect(ctx, cardX, cardY, cardW, cardH, 22);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = this.result.color;
        ctx.font = '900 17.5px "PingFang SC", sans-serif';
        ctx.fillText(`[${this.result.grade}] ${this.result.title}`, cup.cx, cardY + 26);

        ctx.fillStyle = this.drink.inkColor;
        ctx.font = '600 11.5px "PingFang SC", sans-serif';
        ctx.fillText(this.result.comment, cup.cx, cardY + 47);

        ctx.fillStyle = '#9c6e63';
        ctx.font = 'bold 11.5px "PingFang SC", sans-serif';
        const scoreLine = this.mode === 'detail'
          ? `本关 ${this.result.score.toFixed(2)} 分  ·  ${getStreakTitle(this.progress.streak)}`
          : `本关得分：${this.result.score.toFixed(2)} / 100 分`;
        ctx.fillText(scoreLine, cup.cx, cardY + 66);

        const btnY = cardY + 77;
        const btnH = 38;
        if (this.mode === 'feed') {
          const w1 = cardW * 0.40;
          const w2 = cardW * 0.50;
          const gap = 8;
          const bx = cup.cx - (w1 + w2 + gap) / 2;

          this.drawClayPillButton(ctx, {
            id: 'feed_retry',
            x: bx,
            y: btnY,
            w: w1,
            h: btnH,
            text: '换杯再倒',
            outer: '#dec5b8',
            inner: '#fff6ec',
            color: this.drink.inkColor,
            fontSize: 13,
            onClick: () => {
              this.feedDrinkIndex++;
              this.startRound(true);
            }
          });

          this.drawClayPillButton(ctx, {
            id: 'enter_detail',
            x: bx + w1 + gap,
            y: btnY,
            w: w2,
            h: btnH,
            text: '详情·滴管10关 →',
            outer: this.drink.btnOuter,
            inner: this.drink.btnInner,
            color: this.drink.inkColor,
            fontSize: 13,
            onClick: () => this.enterDetailMode()
          });
        } else {
          const w1 = cardW * 0.42;
          const w2 = cardW * 0.48;
          const gap = 8;
          const bx = cup.cx - (w1 + w2 + gap) / 2;

          this.drawClayPillButton(ctx, {
            id: 'detail_retry',
            x: bx,
            y: btnY,
            w: w1,
            h: btnH,
            text: '重玩本关',
            outer: '#dec5b8',
            inner: '#fff6ec',
            color: this.drink.inkColor,
            fontSize: 13,
            onClick: () => this.startRound(true)
          });

          const canNext = this.result.passed;
          const isFinalClear = canNext && this.currentLevelIndex === LEVELS.length - 1;
          this.drawClayPillButton(ctx, {
            id: 'detail_next',
            x: bx + w1 + gap,
            y: btnY,
            w: w2,
            h: btnH,
            text: isFinalClear ? '领取终极大称号 →' : (canNext ? '下一关 →' : '再试一次'),
            outer: isFinalClear ? '#e8a838' : (canNext ? '#88cf9b' : this.drink.btnOuter),
            inner: isFinalClear ? '#fff0b3' : (canNext ? '#e8fae6' : this.drink.btnInner),
            color: this.drink.inkColor,
            fontSize: 13,
            onClick: () => {
              if (isFinalClear) {
                this.openFinaleScreen();
                return;
              }
              if (canNext) this.currentLevelIndex = (this.currentLevelIndex + 1) % LEVELS.length;
              this.startRound(true);
            }
          });
        }
        ctx.restore();
      }
    }

    /**
     * 全部 10 关通关：终极大称号荣誉证书浮层（汇总 10 关总分与累计毫米误差）
     */
    drawGrandFinaleOverlay(ctx) {
      const f = this.finaleSummary;
      const g = f.grand;

      ctx.save();
      ctx.fillStyle = 'rgba(72, 42, 36, 0.56)';
      ctx.fillRect(0, 0, this.w, this.h);

      const cw = Math.min(342, this.w - 32);
      const ch = Math.min(476, this.h - 92);
      const cx = (this.w - cw) / 2;
      const cy = (this.h - ch) / 2;

      // 证书外投影
      ctx.fillStyle = 'rgba(84, 46, 38, 0.28)';
      this.roundRect(ctx, cx, cy + 8, cw, ch, 26);
      ctx.fill();

      // 奶油糖果证书底板 + 金粉描边
      ctx.fillStyle = '#fffaf3';
      ctx.strokeStyle = '#f0a6b5';
      ctx.lineWidth = 4;
      this.roundRect(ctx, cx, cy, cw, ch, 26);
      ctx.fill();
      ctx.stroke();

      // 顶部通关徽章
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#d98600';
      ctx.font = 'bold 12px "PingFang SC", sans-serif';
      ctx.fillText('🎉 全部 10 关挑战通关 · 终极大称号', this.w * 0.5, cy + 28);

      // 巨型称号图标 + 终极大称号
      ctx.font = '36px sans-serif';
      ctx.fillText(g.badge, this.w * 0.5, cy + 68);

      ctx.fillStyle = g.color;
      ctx.font = '900 18px "PingFang SC", sans-serif';
      ctx.fillText(g.title, this.w * 0.5, cy + 106);

      ctx.fillStyle = '#7d5248';
      ctx.font = '600 11.5px "PingFang SC", sans-serif';
      ctx.fillText(g.desc, this.w * 0.5, cy + 130);

      // 两枚汇总数据卡：10关累计总分 + 10关累计误差
      const statY = cy + 150;
      const statW = (cw - 36) / 2;
      const statH = 54;
      const drawStatBox = (x, label, value, valColor) => {
        ctx.fillStyle = '#fff2df';
        this.roundRect(ctx, x, statY, statW, statH, 14);
        ctx.fill();
        ctx.fillStyle = '#996a5d';
        ctx.font = '600 10.5px "PingFang SC", sans-serif';
        ctx.fillText(label, x + statW / 2, statY + 17);
        ctx.fillStyle = valColor;
        ctx.font = '900 16px "PingFang SC", sans-serif';
        ctx.fillText(value, x + statW / 2, statY + 38);
      };
      drawStatBox(cx + 14, '10关累计总分', `${f.totalScore.toFixed(2)} / 1000`, g.color);
      drawStatBox(cx + 22 + statW, '10关累计总误差', `${f.totalMm.toFixed(2)} mm`, '#6d3c33');

      // 10 关明细小网格（5列 x 2行，方便玩家截图晒图！）
      const gridTop = statY + statH + 14;
      const cols = 5;
      const gap = 6;
      const cellW = (cw - 28 - gap * (cols - 1)) / cols;
      const cellH = 58;

      f.records.forEach((rec, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const bx = cx + 14 + col * (cellW + gap);
        const by = gridTop + row * (cellH + gap);

        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#f2dfd3';
        ctx.lineWidth = 1.2;
        this.roundRect(ctx, bx, by, cellW, cellH, 10);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#9c6e63';
        ctx.font = 'bold 9.5px "PingFang SC", sans-serif';
        ctx.fillText(`第${rec.level}关`, bx + cellW / 2, by + 13);

        ctx.fillStyle = rec.grade === 'SSS' ? '#e69b00' : (rec.grade === 'S' ? '#2fb872' : '#6d3c33');
        ctx.font = '900 11px "PingFang SC", sans-serif';
        ctx.fillText(rec.grade, bx + cellW / 2, by + 30);

        ctx.fillStyle = '#7d5248';
        ctx.font = '600 9px "PingFang SC", sans-serif';
        ctx.fillText(`${rec.mm.toFixed(2)}mm`, bx + cellW / 2, by + 46);
      });

      // 底部再来一轮按钮
      const btnW = cw - 44;
      const btnH = 44;
      this.drawClayPillButton(ctx, {
        id: 'finale_restart',
        x: cx + 22,
        y: cy + ch - btnH - 18,
        w: btnW,
        h: btnH,
        text: '✨ 开启新一轮 10 关挑战',
        outer: '#f2a1b1',
        inner: '#fde6ad',
        color: '#6d3c33',
        fontSize: 15,
        onClick: () => {
          this.currentLevelIndex = 0;
          this.runResults = [];
          this.finaleSummary = null;
          this.startRound(true);
        }
      });

      ctx.restore();
    }

    drawClayCircleButton(ctx, cfg) {
      this.buttons.push({ shape: 'circle', ...cfg });
      const { cx, cy, r, icon, active } = cfg;
      ctx.save();
      ctx.fillStyle = 'rgba(138, 86, 74, 0.22)';
      ctx.beginPath();
      ctx.arc(cx, cy + 4, r + 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = this.drink.btnOuter;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = active ? '#ffd86b' : this.drink.btnInner;
      ctx.beginPath();
      ctx.arc(cx, cy - (active ? 0 : 1), r - 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,255,0.58)';
      ctx.beginPath();
      ctx.ellipse(cx - 4, cy - r * 0.45, r * 0.42, r * 0.2, -0.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = this.drink.inkColor;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      if (icon === 'reset') {
        ctx.beginPath();
        ctx.arc(cx, cy, 8, 0.4, Math.PI * 1.82);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx + 5, cy - 8);
        ctx.lineTo(cx + 8.5, cy - 3);
        ctx.lineTo(cx + 3, cy - 2);
        ctx.stroke();
      } else if (icon === 'drop') {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 9);
        ctx.quadraticCurveTo(cx + 9, cy + 2, cx, cy + 9);
        ctx.quadraticCurveTo(cx - 9, cy + 2, cx, cy - 9);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawClayPillButton(ctx, cfg) {
      this.buttons.push({ shape: 'rect', ...cfg });
      const { x, y, w, h, text, outer, inner, color, fontSize } = cfg;
      ctx.save();
      ctx.fillStyle = 'rgba(138, 86, 74, 0.18)';
      this.roundRect(ctx, x, y + 4, w, h, h / 2);
      ctx.fill();

      ctx.fillStyle = outer;
      this.roundRect(ctx, x, y, w, h, h / 2);
      ctx.fill();

      ctx.fillStyle = inner;
      this.roundRect(ctx, x + 3, y + 3, w - 6, h - 6, (h - 6) / 2);
      ctx.fill();

      ctx.fillStyle = color;
      ctx.font = `bold ${fontSize || 14}px "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
      ctx.restore();
    }

    drawSoftPill(ctx, cfg) {
      this.buttons.push({ shape: 'rect', ...cfg });
      ctx.save();
      ctx.fillStyle = cfg.bg;
      this.roundRect(ctx, cfg.x, cfg.y, cfg.w, cfg.h, cfg.h / 2);
      ctx.fill();
      ctx.fillStyle = cfg.color;
      ctx.font = `600 ${cfg.fontSize || 11}px "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.text, cfg.x + cfg.w / 2, cfg.y + cfg.h / 2 + 0.5);
      ctx.restore();
    }

    drawSafeAreaOverlay(ctx) {
      ctx.save();
      ctx.fillStyle = 'rgba(242, 87, 108, 0.22)';
      ctx.fillRect(0, 0, this.w, this.safeArea.top);
      const rw = this.mode === 'feed' ? this.safeArea.rightFeed : this.safeArea.rightDetail;
      ctx.fillRect(this.w - rw, 0, rw, this.h);
      const bh = this.mode === 'feed' ? this.safeArea.bottomFeed : this.safeArea.bottomDetail;
      ctx.fillRect(0, this.h - bh, this.w, bh);

      ctx.fillStyle = '#9e2336';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        this.mode === 'feed' ? '抖音推荐流底部安全区（避让文案与主按钮）' : '详情页底部安全区',
        this.w * 0.45,
        this.h - bh / 2
      );
      ctx.restore();
    }

    roundRect(ctx, x, y, w, h, r) {
      const rr = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }

    loop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.update(dt);
      this.render();
      requestAnimationFrame((t) => this.loop(t));
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    const canvas = document.getElementById('gameCanvas');
    if (canvas) {
      global.__game = new OneMmCupGame(canvas);
    }
  });
})(window);
