/**
 * 风格 B：Q弹糖果 3D 黏土/盲盒风（泡泡玛特质感）
 * 5 款糖果马卡龙饮品配色 + 10 关递增关卡 + 结算评价
 */
(function (global) {
  const DRINKS = {
    strawberry: {
      id: 'strawberry',
      name: '暴打草莓气泡',
      shortName: '草莓气泡',
      bgTop: '#f9cbb4',
      bgMid: '#fce2d2',
      tableTop: '#fdeee3',
      tableBottom: '#f2d5c4',
      coasterTop: '#faf3e0',
      coasterEdge: '#dfd0b8',
      teapotLight: '#fff8f2',
      teapotMid: '#f2dfd4',
      teapotShadow: '#d8bcae',
      teapotKnob: '#f3a4b3',
      liquidTop: '#ff96a8',
      liquidMid: '#f56b84',
      liquidBottom: '#e04c69',
      foamColor: '#fff4f6',
      streamColor: '#ff8da1',
      rimGlow: '#ffe07d',
      btnOuter: '#f2a1b1',
      btnInner: '#fde6ad',
      inkColor: '#6d3c33',
      topping: 'berries_ice',
      foamGrow: 0.032,
      bubbleRate: 0.85,
      tagline: '轻点停水，顶出草莓气泡表面张力'
    },
    milktea: {
      id: 'milktea',
      name: '黑糖珍珠奶茶',
      shortName: '珍珠奶茶',
      bgTop: '#f5d4b8',
      bgMid: '#fbe8d7',
      tableTop: '#fdf3e7',
      tableBottom: '#ebd4be',
      coasterTop: '#fff8ea',
      coasterEdge: '#dfd0ba',
      teapotLight: '#fff9f0',
      teapotMid: '#efe0cf',
      teapotShadow: '#d4beaa',
      teapotKnob: '#e8a87c',
      liquidTop: '#e8bc8e',
      liquidMid: '#d59d68',
      liquidBottom: '#b57743',
      foamColor: '#fff8ee',
      streamColor: '#dfa773',
      rimGlow: '#ffd966',
      btnOuter: '#e3a57c',
      btnInner: '#fce8b8',
      inkColor: '#633d28',
      topping: 'pearls',
      foamGrow: 0.016,
      bubbleRate: 0.35,
      tagline: 'Q弹黑糖珍珠，差1毫米才够香'
    },
    matcha: {
      id: 'matcha',
      name: '芝士抹茶奶盖',
      shortName: '抹茶奶盖',
      bgTop: '#cfead6',
      bgMid: '#e6f6e9',
      tableTop: '#f4fbf5',
      tableBottom: '#d7eadc',
      coasterTop: '#faf6e8',
      coasterEdge: '#d7d5be',
      teapotLight: '#fbfffb',
      teapotMid: '#e3efe4',
      teapotShadow: '#c1d6c5',
      teapotKnob: '#92d69a',
      liquidTop: '#9be084',
      liquidMid: '#71c45c',
      liquidBottom: '#4ca142',
      foamColor: '#fffdf5',
      streamColor: '#8ad474',
      rimGlow: '#ffe26a',
      btnOuter: '#8fd19e',
      btnInner: '#fcf0b8',
      inkColor: '#3a573d',
      topping: 'ice',
      foamGrow: 0.028,
      bubbleRate: 0.45,
      tagline: '治愈抹茶云朵，卡在金线最舒坦'
    },
    cola: {
      id: 'cola',
      name: '冰爽柠檬可乐',
      shortName: '柠檬可乐',
      bgTop: '#f7c7b7',
      bgMid: '#fde4da',
      tableTop: '#fef1ea',
      tableBottom: '#efd0c2',
      coasterTop: '#fdf4e3',
      coasterEdge: '#dfcbb5',
      teapotLight: '#fff7f2',
      teapotMid: '#efd9cf',
      teapotShadow: '#d4b4a7',
      teapotKnob: '#f0877a',
      liquidTop: '#9c4128',
      liquidMid: '#6e2414',
      liquidBottom: '#421208',
      foamColor: '#f7e5d2',
      streamColor: '#87331d',
      rimGlow: '#ffd452',
      btnOuter: '#ee9587',
      btnInner: '#fde6ad',
      inkColor: '#63332a',
      topping: 'lemon_ice',
      foamGrow: 0.050,
      bubbleRate: 0.98,
      tagline: '冰爽碳酸可乐，精准卡线不溢杯'
    },
    beer: {
      id: 'beer',
      name: '绵密蜂蜜生啤',
      shortName: '蜂蜜生啤',
      bgTop: '#fae0a8',
      bgMid: '#fdf0cf',
      tableTop: '#fff8e6',
      tableBottom: '#f0dfba',
      coasterTop: '#fffaf0',
      coasterEdge: '#e0d3b6',
      teapotLight: '#fffcf2',
      teapotMid: '#f4e6c9',
      teapotShadow: '#d9c5a0',
      teapotKnob: '#f7be59',
      liquidTop: '#ffd154',
      liquidMid: '#f2a824',
      liquidBottom: '#d4820c',
      foamColor: '#fffef7',
      streamColor: '#ffc845',
      rimGlow: '#ffae33',
      btnOuter: '#f2b866',
      btnInner: '#fff0bd',
      inkColor: '#6b451f',
      topping: 'foam',
      foamGrow: 0.068,
      bubbleRate: 1.0,
      tagline: '金黄蜂蜜生啤，差 0.01mm 绝杀！'
    }
  };

  const DRINK_ORDER = ['strawberry', 'milktea', 'matcha', 'cola', 'beer'];
  const DRINK_LIST = DRINK_ORDER.map((id) => DRINKS[id]);

  const LEVELS = [
    { level: 1, drink: 'strawberry', speed: 0.16, cupWidthRatio: 0.50, tip: '热身杯：停在金线附近，再用滴管微调' },
    { level: 2, drink: 'milktea', speed: 0.18, cupWidthRatio: 0.48, tip: '珍珠奶茶：轻点停水，享受Q弹手感' },
    { level: 3, drink: 'cola', speed: 0.20, cupWidthRatio: 0.46, tip: '冰爽柠檬可乐：精准停在满杯线' },
    { level: 4, drink: 'matcha', speed: 0.22, cupWidthRatio: 0.44, tip: '细口抹茶杯，液面涨速加快' },
    { level: 5, drink: 'beer', speed: 0.22, cupWidthRatio: 0.45, tip: '蜂蜜生啤：稳住节奏，差一毫米绝杀' },
    { level: 6, drink: 'strawberry', speed: 0.25, cupWidthRatio: 0.42, tip: '气泡暴走，考验瞬间反应' },
    { level: 7, drink: 'cola', speed: 0.27, cupWidthRatio: 0.41, tip: '碳酸极限：差 1mm 就满杯' },
    { level: 8, drink: 'matcha', speed: 0.29, cupWidthRatio: 0.39, tip: '超窄高杯，滴管顶出微凸水膜' },
    { level: 9, drink: 'beer', speed: 0.31, cupWidthRatio: 0.38, tip: '蜂蜜生啤大师试炼' },
    { level: 10, drink: 'milktea', speed: 0.34, cupWidthRatio: 0.36, tip: '终极盲盒隐藏款：神之手挑战！' }
  ];

  function evaluateResult(mmDiff, overflowed) {
    if (overflowed) {
      const overMm = Math.abs(mmDiff).toFixed(2);
      const roasts = [
        '哎呀！杯垫都喝饱了',
        '手速慢了 0.05 秒，惨案发生',
        '盲盒小杯子被你灌哭啦',
        '老板扣你半天奶茶工资'
      ];
      return {
        passed: false,
        grade: '溢出',
        score: 0,
        color: '#eb5769',
        title: `溢出 ${overMm} mm！`,
        comment: roasts[Math.floor(Math.random() * roasts.length)]
      };
    }

    const absMm = Math.abs(mmDiff);
    if (absMm <= 0.6) {
      return {
        passed: true,
        grade: 'SSS',
        score: +(100 - absMm * 0.5).toFixed(2),
        color: '#e69b00',
        title: absMm <= 0.05 ? `神之手！差 ${absMm.toFixed(2)} mm` : `绝杀！仅差 ${absMm.toFixed(2)} mm`,
        comment: '全网不到 3% 的人能卡到这个精度！'
      };
    }
    if (absMm <= 1.8) {
      return {
        passed: true,
        grade: 'S',
        score: +(99.2 - absMm * 1.8).toFixed(2),
        color: '#2fb872',
        title: `差 ${absMm.toFixed(2)} mm 就满杯`,
        comment: '手感Q弹，强迫症看了极度舒适'
      };
    }
    if (absMm <= 4.0) {
      return {
        passed: true,
        grade: 'A',
        score: +(95 - absMm * 2.5).toFixed(2),
        color: '#3c9ae8',
        title: `还差 ${absMm.toFixed(2)} mm`,
        comment: '稳是挺稳，再大胆一点就能绝杀'
      };
    }
    if (absMm <= 8.0) {
      return {
        passed: true,
        grade: 'B',
        score: +(86 - absMm * 2.2).toFixed(2),
        color: '#e88b35',
        title: `还差 ${absMm.toFixed(2)} mm`,
        comment: '顾客问：这杯怎么只倒了七分满？'
      };
    }
    return {
      passed: false,
      grade: 'C',
      score: Math.max(10, +(65 - absMm * 1.8).toFixed(2)),
      color: '#d96b52',
      title: `差了 ${absMm.toFixed(2)} mm`,
      comment: '你这是倒奶茶还是倒茅台？太省啦！'
    };
  }

  function getStreakTitle(streak) {
    if (streak >= 10) return '🏆 表面张力之神';
    if (streak >= 7) return '🍓 盲盒满杯销冠';
    if (streak >= 4) return '✨ 精准控水大师';
    if (streak >= 2) return '🧁 手感渐入佳境';
    return '🥤 见习调饮师';
  }

  /**
   * 全部 10 关通关后的终极大称号（根据 10 关累计总分 / 累计误差综合评定）
   */
  function getGrandFinaleTitle(totalScore, totalMm) {
    const scoreStr = totalScore.toFixed(2);
    const mmStr = totalMm.toFixed(2);
    if (totalScore >= 990) {
      return {
        tier: 'SSR',
        badge: '👑',
        title: '满杯造物主 · 零误差神之手',
        color: '#d98600',
        desc: `10关累计仅差 ${mmStr} mm（总分 ${scoreStr}），游标卡尺本尺！`
      };
    }
    if (totalScore >= 965) {
      return {
        tier: 'SSS',
        badge: '🏆',
        title: '表面张力宗师 · 毫米级艺术家',
        color: '#e07a1c',
        desc: `10关总误差 ${mmStr} mm（总分 ${scoreStr}），游走在溢出边缘的狠人！`
      };
    }
    if (totalScore >= 910) {
      return {
        tier: 'SS',
        badge: '✨',
        title: '金牌首席调饮官 · 稳如游标卡尺',
        color: '#259e62',
        desc: `10关滴水不漏（总分 ${scoreStr}），奶茶店长连夜发来 Offer！`
      };
    }
    if (totalScore >= 820) {
      return {
        tier: 'S',
        badge: '🧁',
        title: '治愈系满杯达人 · 优雅通关',
        color: '#3488d1',
        desc: `稳扎稳打拿下全部 10 关（总分 ${scoreStr}），离神之手只差一点胆量！`
      };
    }
    return {
      tier: 'A',
      badge: '🥤',
      title: '谨慎派守门员 · 绝不洒一滴',
      color: '#c7684a',
      desc: `虽然每杯留足了安全余量（总分 ${scoreStr}），但稳过 10 关也是真本事！`
    };
  }

  global.GAME_DATA = {
    DRINKS,
    DRINK_LIST,
    LEVELS,
    evaluateResult,
    getStreakTitle,
    getGrandFinaleTitle
  };
})(window);
