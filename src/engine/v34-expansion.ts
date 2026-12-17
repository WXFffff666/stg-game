/**
 * v34-expansion.ts — v3.4.0 运行时内容扩展
 *
 * 在不改动 src/data/game-config.ts（保持 verify-config-parity 100% 稳定）的前提下：
 *   1. 新增 3 架可玩战机（总数 12 → 15）：
 *      - hyperion  ⚡ 亥伯龙 · 轨道重炮
 *      - specter   🌑 幽灵刺客 · 相位猎手
 *      - seraphim  ☀️ 炽天使 · 圣光主宰
 *   2. 新增 3 种高阶战术敌机（带主动技能倾向）：
 *      - aegisCommander 🛡️ 圣盾指挥官（护盾脉冲）
 *      - prismLancer    💠 棱镜枪骑（战术闪现 + 瞄准连射）
 *      - novaWeaver     ✨ 星爆织者（星环弹幕 + 战地治疗）
 *   3. 新增 2 位强力 Boss：
 *      - boss_voidEmperor 🌌 虚空帝皇（奇点牵引 + 十字激光网）
 *      - boss_solarSeraph ☀️ 炽阳炽天使（双层炽阳星环 + 追踪审判齐射）
 *   4. 新增 4 个战术平衡技能（破甲共振 / 战术超频 / 圣盾反击 / 猎王专精）
 */

export function installV34Expansion(): void {
  const w = window as unknown as Record<string, any>;
  const cfg = w.GAME_CONFIG;
  if (!cfg || w.__v34ExpansionInstalled) return;
  w.__v34ExpansionInstalled = true;

  // 1. 新增 3 架可玩战机（12 → 15）
  if (cfg.CHARACTERS && typeof cfg.CHARACTERS === 'object') {
    const newChars: Record<string, any> = {
      hyperion: {
        id: 'hyperion',
        name: '⚡ 亥伯龙',
        title: '轨道重炮',
        description: '重型轨道火力艇，自带破甲共振与厚重护盾，专为攻坚多 Boss 波次打造。',
        faction: 'laser',
        color: '#ffaa33',
        secondaryColor: '#ffe088',
        baseStats: {
          maxHp: 135,
          speed: 255,
          attack: 26,
          fireRate: 1.0,
          critRate: 0.14,
          critDamage: 1.85,
          armor: 14,
          shield: 55,
          armorPen: 0.25,
          bossDamageBonus: 0.12,
        },
        startingWeapon: 'laser',
        passiveName: '轨道破甲',
        passiveDesc: '无视敌机 25% 波次护甲，对 Boss 与精英伤害 +12%',
        unlockCost: 0,
      },
      specter: {
        id: 'specter',
        name: '🌑 幽灵刺客',
        title: '相位猎手',
        description: '高机动相位隐袭机，极高闪避与暴击倍率，擅长在密集弹幕中穿行收割。',
        faction: 'shadow',
        color: '#aa66ff',
        secondaryColor: '#e0b8ff',
        baseStats: {
          maxHp: 92,
          speed: 355,
          attack: 24,
          fireRate: 1.25,
          critRate: 0.26,
          critDamage: 2.15,
          dodgeRate: 0.16,
          shield: 20,
          overdriveChargeMult: 1.2,
        },
        startingWeapon: 'shadowBlade',
        passiveName: '相位收割',
        passiveDesc: '暴击率 +26%、闪避 +16%，超载充能效率 +20%',
        unlockCost: 0,
      },
      seraphim: {
        id: 'seraphim',
        name: '☀️ 炽天使',
        title: '圣光主宰',
        description: '全能型圣光指挥机，拥有强劲的能量护盾恢复与反击清弹能力。',
        faction: 'elemental',
        color: '#ffdd55',
        secondaryColor: '#ffffff',
        baseStats: {
          maxHp: 120,
          speed: 295,
          attack: 23,
          fireRate: 1.12,
          critRate: 0.15,
          critDamage: 1.8,
          shield: 70,
          shieldRegen: 4,
          aegisCounter: 1,
        },
        startingWeapon: 'plasmaGun',
        passiveName: '圣盾反击',
        passiveDesc: '初始 70 点可再生圣光护盾，受击或闪避时释放清弹冲击波',
        unlockCost: 0,
      },
    };
    for (const key of Object.keys(newChars)) {
      if (!cfg.CHARACTERS[key]) {
        cfg.CHARACTERS[key] = newChars[key];
      }
    }
  }

  // 2. 新增 3 种高阶战术敌机 + 2 位新 Boss
  if (cfg.ENEMIES && typeof cfg.ENEMIES === 'object') {
    const newEnemies: Record<string, any> = {
      aegisCommander: {
        type: 'aegisCommander',
        name: '圣盾指挥官',
        hp: 210,
        speed: 78,
        damage: 18,
        bulletDamage: 13,
        size: 32,
        color: '#44ccff',
        score: 180,
        xp: 34,
        fireRate: 1.7,
        bulletSpeed: 230,
        bulletPattern: 'spread3',
        shieldHp: 90,
        enemySkill: 'shieldPulse',
        minWave: 5,
        weight: 10,
      },
      prismLancer: {
        type: 'prismLancer',
        name: '棱镜枪骑',
        hp: 155,
        speed: 142,
        damage: 20,
        bulletDamage: 15,
        size: 26,
        color: '#ff66dd',
        score: 165,
        xp: 30,
        fireRate: 1.45,
        bulletSpeed: 310,
        bulletPattern: 'aimed',
        enemySkill: 'tacticalBlink',
        minWave: 6,
        weight: 11,
      },
      novaWeaver: {
        type: 'novaWeaver',
        name: '星爆织者',
        hp: 185,
        speed: 92,
        damage: 17,
        bulletDamage: 13,
        size: 29,
        color: '#66ffaa',
        score: 190,
        xp: 36,
        fireRate: 2.1,
        bulletSpeed: 210,
        bulletPattern: 'ring',
        enemySkill: 'allyHeal',
        minWave: 8,
        weight: 9,
      },
      boss_voidEmperor: {
        type: 'boss_voidEmperor',
        name: '🌌 虚空帝皇',
        isBoss: true,
        hp: 4600,
        speed: 82,
        damage: 34,
        bulletDamage: 20,
        size: 74,
        color: '#9933ff',
        secondaryColor: '#ff44cc',
        score: 3600,
        xp: 480,
        fireRate: 1.15,
        bulletSpeed: 255,
        bulletPattern: 'spiral',
        shieldHp: 650,
        bossSkillSet: ['gravityPull', 'crossLaser', 'homingSalvo'],
      },
      boss_solarSeraph: {
        type: 'boss_solarSeraph',
        name: '☀️ 炽阳炽天使',
        isBoss: true,
        hp: 4900,
        speed: 95,
        damage: 32,
        bulletDamage: 19,
        size: 72,
        color: '#ffaa22',
        secondaryColor: '#ffee66',
        score: 3800,
        xp: 500,
        fireRate: 1.05,
        bulletSpeed: 265,
        bulletPattern: 'ring',
        shieldHp: 750,
        bossSkillSet: ['novaRing', 'crossLaser', 'homingSalvo'],
      },
    };

    for (const key of Object.keys(newEnemies)) {
      if (!cfg.ENEMIES[key]) {
        cfg.ENEMIES[key] = newEnemies[key];
      }
    }

    // 注册新 Boss 到波次轮换列表
    if (Array.isArray(cfg.WAVE_BOSS_ROTATION)) {
      for (const bId of ['boss_voidEmperor', 'boss_solarSeraph']) {
        if (!cfg.WAVE_BOSS_ROTATION.includes(bId)) {
          cfg.WAVE_BOSS_ROTATION.push(bId);
        }
      }
    }
  }

  // 3. 新增 4 个战术平衡技能
  if (Array.isArray(cfg.SKILLS)) {
    const existingIds = new Set(cfg.SKILLS.map((s: any) => s && s.id));
    const newSkills = [
      {
        id: 'armorBreaker',
        name: '破甲共振',
        icon: '🔨',
        rarity: 'rare',
        type: 'passive',
        maxStacks: 3,
        description: '无视敌机 20% 波次护甲，并提升对护盾目标 35% 破盾效率',
        effects: [
          { stat: 'armorPen', op: 'add', value: 0.2 },
          { stat: 'shieldDamageBonus', op: 'add', value: 0.35 },
        ],
      },
      {
        id: 'tacticalOverclock',
        name: '战术超频',
        icon: '⚙️',
        rarity: 'rare',
        type: 'passive',
        maxStacks: 3,
        description: '超载充能速度 +22%，射速 +10%，相位冲刺冷却缩短 12%',
        effects: [
          { stat: 'overdriveChargeMult', op: 'add', value: 0.22 },
          { stat: 'attackSpeed', op: 'multiply', value: 0.1 },
          { stat: 'dashCooldownReduction', op: 'add', value: 0.12 },
        ],
      },
      {
        id: 'aegisCounter',
        name: '圣盾反击',
        icon: '🛡️',
        rarity: 'epic',
        type: 'passive',
        maxStacks: 2,
        description: '最大护盾 +25，受击或闪避时释放清弹反击冲击波',
        effects: [
          { stat: 'shieldAmount', op: 'add', value: 25 },
          { stat: 'aegisCounter', op: 'add', value: 1 },
        ],
      },
      {
        id: 'bossHunter',
        name: '猎王专精',
        icon: '🎯',
        rarity: 'epic',
        type: 'passive',
        maxStacks: 3,
        description: '对 Boss 与精英伤害 +16%，并略微放宽 Boss 单次受击上限',
        effects: [
          { stat: 'bossDamageBonus', op: 'add', value: 0.16 },
          { stat: 'bossCapBonus', op: 'add', value: 0.015 },
        ],
      },
    ];
    for (const sk of newSkills) {
      if (!existingIds.has(sk.id)) {
        cfg.SKILLS.push(sk);
      }
    }
  }
}
