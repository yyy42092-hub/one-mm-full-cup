/**
 * 零外部资源 WebAudio 合成音效引擎
 * 支持静音模式与自动解锁（兼容 iOS / 抖音内置 WebView）
 */
(function (global) {
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.pourNodes = null;
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMuted(flag) {
      this.muted = !!flag;
      if (this.muted) {
        this.stopPour();
      }
    }

    /**
     * 开始连续倒水声（滤波噪声 + 随液面升高的共振峰）
     */
    startPour() {
      const ctx = this.ensureContext();
      if (!ctx || this.pourNodes) return;

      const bufferSize = ctx.sampleRate * 1.5;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 420;
      bandpass.Q.value = 3.2;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.08);

      // 柔和的液柱音调
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 260;

      const oscGain = ctx.createGain();
      oscGain.gain.setValueAtTime(0.001, ctx.currentTime);
      oscGain.gain.exponentialRampToValueAtTime(0.035, ctx.currentTime + 0.08);

      noise.connect(bandpass);
      bandpass.connect(gain);
      gain.connect(ctx.destination);

      osc.connect(oscGain);
      oscGain.connect(ctx.destination);

      noise.start();
      osc.start();

      this.pourNodes = { noise, bandpass, gain, osc, oscGain };
    }

    /**
     * 根据液面比例 [0, 1.1] 动态抬高音调，制造“快满杯”的听觉张力
     */
    updatePour(fillRatio) {
      if (!this.pourNodes || !this.ctx || this.muted) return;
      const clamped = Math.max(0, Math.min(1.15, fillRatio));
      const now = this.ctx.currentTime;
      const targetFreq = 340 + clamped * clamped * 1150;
      const targetOsc = 230 + clamped * clamped * 560;
      this.pourNodes.bandpass.frequency.setTargetAtTime(targetFreq, now, 0.04);
      this.pourNodes.osc.frequency.setTargetAtTime(targetOsc, now, 0.04);
    }

    stopPour() {
      if (!this.pourNodes || !this.ctx) return;
      const { noise, gain, osc, oscGain } = this.pourNodes;
      const now = this.ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0.0001, now, 0.025);
        oscGain.gain.cancelScheduledValues(now);
        oscGain.gain.setTargetAtTime(0.0001, now, 0.025);
        setTimeout(() => {
          try { noise.stop(); } catch (_) {}
          try { osc.stop(); } catch (_) {}
        }, 90);
      } catch (_) {}
      this.pourNodes = null;
    }

    /**
     * 滴管水滴声
     */
    playDrop(fillRatio = 0.8) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const base = 520 + fillRatio * 480;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.055);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    }

    /**
     * 停水咔哒声
     */
    playStopClick() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.05);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    }

    /**
     * 完美满杯和弦提示音
     */
    playPerfect(isGodlike = false) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = isGodlike ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const t = now + idx * 0.065;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.38);
      });
    }

    /**
     * 溢出翻车水花声
     */
    playOverflow() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      // 低沉下滑音
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.28);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.32);
    }
  }

  global.SoundEngine = SoundEngine;
})(window);
