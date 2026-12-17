/**
 * v3.2 内容扩展包：
 *   1. 6 架全新可操作战机（总计 3 → 9 架），各自带独特属性与机身特性
 *   2. 6 种全新机甲敌人（星域机兵军团）+ 2 个机甲首领，接入波次与首领池
 *   3. 2 个新挑战模式（极限擦弹 / 机甲狂潮）
 *
 * 通过运行时扩展挂载到 window.GAME_CONFIG，保持 src/data/game-config.ts
 * 与历史 config.js 零漂移（verify-config-parity 门禁保持 100% 绿）。
 */

export interface V32Manifest {
  characters: number;
  mechaEnemies: number;
  mechaBosses: number;
  challenges: number;
}

export const V32_EXPANSION_MANIFEST: V32Manifest = {
  characters: 6,
  mechaEnemies: 6,
  mechaBosses: 2,
  challenges: 2,
};

interface StgWindowLike extends Window {
  GAME_CONFIG?: Record<string, any>;
  _v32ExpansionApplied?: boolean;
}

/** 6 架全新可操作战机定义。 */
export const V32_CHARACTERS: Record<string, Record<string, any>> = {
  phantom: {
    id: 'phantom',
    name: '幻影战机',
    icon: '👻',
    description: '高闪避突袭机：闪避+15%、移速+15%、冲刺冷却-35%',
    unlockCondition: 'default',
    baseStats: { attack: 1.05, hp: 0.88, speed: 1.15, critRate: 0.08, critMult: 1.6, dodgeChance: 0.15 },
    passiveTag: '相位突袭 · 冲刺冷却-35%',
    passiveTrait: { dashCooldownMult: 0.65, grazeChargeMult: 1.15 },
    color: '#b488ff',
    trailColor: '#7744ee',
  },
  valkyrie: {
    id: 'valkyrie',
    name: '女武神战机',
    icon: '⚔️',
    description: '高爆斩杀机：暴击+18%、暴伤+60%、攻击+10%',
    unlockCondition: 'default',
    baseStats: { attack: 1.10, hp: 0.92, speed: 1.06, critRate: 0.18, critMult: 2.1 },
    passiveTag: '苍穹裁决 · 高额暴击',
    passiveTrait: { overdriveDurationMult: 1.15 },
    color: '#ff5577',
    trailColor: '#cc2244',
  },
  aegis: {
    id: 'aegis',
    name: '宙斯盾战机',
    icon: '💠',
    description: '重装护盾机：初始护盾+60、护甲+15%、生命+15%',
    unlockCondition: 'default',
    baseStats: { attack: 0.96, hp: 1.15, speed: 0.94, defense: 0.15, shieldAmount: 60, shieldRegen: 2.5 },
    passiveTag: '重甲力场 · 护盾自愈',
    passiveTrait: { dashCooldownMult: 1.0, grazeShieldGain: 2 },
    color: '#44ccff',
    trailColor: '#1188dd',
  },
  nova: {
    id: 'nova',
    name: '新星战机',
    icon: '🌟',
    description: '弹幕压制机：额外弹道+1、射速+12%、过载充能+35%',
    unlockCondition: 'default',
    baseStats: { attack: 0.95, hp: 0.95, speed: 1.02, attackSpeed: 0.88, bulletCount: 1 },
    passiveTag: '星爆矩阵 · 过载+35%',
    passiveTrait: { grazeChargeMult: 1.35 },
    color: '#ffdd44',
    trailColor: '#ff9900',
  },
  reaper: {
    id: 'reaper',
    name: '死神战机',
    icon: '🩸',
    description: '嗜血收割机：攻击+20%、吸血+12%、生命-15%',
    unlockCondition: 'default',
    baseStats: { attack: 1.20, hp: 0.85, speed: 1.05, lifesteal: 0.12, critRate: 0.08 },
    passiveTag: '猩红收割 · 高吸血',
    passiveTrait: { overdriveDurationMult: 1.1 },
    color: '#ff3355',
    trailColor: '#990022',
  },
  chronos: {
    id: 'chronos',
    name: '时穹战机',
    icon: '⏳',
    description: '控场战术机：冷却-18%、移速+10%、擦弹范围+40%',
    unlockCondition: 'default',
    baseStats: { attack: 1.0, hp: 1.0, speed: 1.10, cooldownReduction: 0.18, critRate: 0.06 },
    passiveTag: '时序力场 · 擦弹范围+40%',
    passiveTrait: { grazeRadiusMult: 1.4, grazeChargeMult: 1.25, dashCooldownMult: 0.85 },
    color: '#33ffcc',
    trailColor: '#00aa88',
  },
};

/** 6 种全新机甲敌人（星域机兵军团）。 */
export const V32_MECHA_ENEMIES: Record<string, Record<string, any>> = {
  mechTrooper: {
    id: 'mechTrooper',
    name: '脉冲机兵',
    hp: 62,
    speed: 92,
    damage: 13,
    score: 26,
    xp: 9,
    size: 17,
    hitRadius: 15,
    color: '#55bbff',
    glowColor: '#88ddff',
    ai: 'weaver',
    movementPattern: 'sineWave',
    bulletSpeed: 290,
    fireRate: 1450,
    bulletPattern: 'burst',
    bulletCount: 3,
    mechStyle: 'trooper',
    type: 'mechTrooper',
  },
  mechAegis: {
    id: 'mechAegis',
    name: '重盾机人',
    hp: 155,
    speed: 58,
    damage: 16,
    score: 48,
    xp: 16,
    size: 22,
    hitRadius: 20,
    color: '#4488dd',
    glowColor: '#77ccff',
    ai: 'shielder',
    movementPattern: 'linear',
    bulletSpeed: 240,
    fireRate: 1850,
    bulletPattern: 'spread',
    bulletCount: 3,
    shieldHp: 45,
    mechStyle: 'aegis',
    type: 'mechAegis',
  },
  mechStriker: {
    id: 'mechStriker',
    name: '突袭机甲',
    hp: 78,
    speed: 145,
    damage: 15,
    score: 38,
    xp: 13,
    size: 18,
    hitRadius: 16,
    color: '#ff9933',
    glowColor: '#ffcc66',
    ai: 'charger',
    movementPattern: 'zigzag',
    chargeSpeed: 260,
    bulletSpeed: 320,
    fireRate: 1300,
    bulletPattern: 'spread',
    bulletCount: 4,
    mechStyle: 'striker',
    type: 'mechStriker',
  },
  mechSniper: {
    id: 'mechSniper',
    name: '磁轨狙击机',
    hp: 88,
    speed: 74,
    damage: 20,
    score: 44,
    xp: 15,
    size: 19,
    hitRadius: 17,
    color: '#cc66ff',
    glowColor: '#ee99ff',
    ai: 'sniperElite',
    movementPattern: 'figure8',
    bulletSpeed: 460,
    fireRate: 2100,
    bulletPattern: 'aimed',
    bulletCount: 1,
    mechStyle: 'sniper',
    type: 'mechSniper',
  },
  mechCarrier: {
    id: 'mechCarrier',
    name: '蜂巢机母',
    hp: 190,
    speed: 52,
    damage: 18,
    score: 68,
    xp: 22,
    size: 25,
    hitRadius: 23,
    color: '#66ddaa',
    glowColor: '#aaffee',
    ai: 'spawner',
    movementPattern: 'circular',
    bulletSpeed: 230,
    fireRate: 2200,
    bulletPattern: 'circle',
    bulletCount: 8,
    mechStyle: 'carrier',
    type: 'mechCarrier',
  },
  mechBerserker: {
    id: 'mechBerserker',
    name: '狂暴熔炉机',
    hp: 135,
    speed: 108,
    damage: 19,
    score: 56,
    xp: 18,
    size: 21,
    hitRadius: 19,
    color: '#ff4433',
    glowColor: '#ff8866',
    ai: 'chaos',
    movementPattern: 'diveBomb',
    berserkSpeedBoost: 1.45,
    bulletSpeed: 310,
    fireRate: 1200,
    bulletPattern: 'spread',
    bulletCount: 5,
    mechStyle: 'berserker',
    type: 'mechBerserker',
  },
};

/** 2 个全新机甲首领。 */
export const V32_MECHA_BOSSES: Record<string, Record<string, any>> = {
  boss_ironTitan: {
    id: 'boss_ironTitan',
    name: '🦾 钢铁泰坦·零式',
    hp: 4200,
    speed: 58,
    damage: 26,
    score: 1200,
    xp: 260,
    size: 56,
    hitRadius: 50,
    color: '#ff7733',
    glowColor: '#ffbb66',
    isBoss: true,
    ai: 'boss_guardian',
    bulletSpeed: 290,
    fireRate: 1150,
    bulletPattern: 'circle',
    bulletCount: 16,
    specialAttack: 'groundSlam',
    specialAttackConfig: { shockwaveRadius: 190, shockwaveDamage: 28 },
    mechBossStyle: 'ironTitan',
    type: 'boss_ironTitan',
  },
  boss_valkyrieMech: {
    id: 'boss_valkyrieMech',
    name: '⚔️ 炽天使机神',
    hp: 3800,
    speed: 88,
    damage: 24,
    score: 1350,
    xp: 280,
    size: 52,
    hitRadius: 46,
    color: '#ee55ff',
    glowColor: '#ffaaff',
    isBoss: true,
    ai: 'boss_phantom',
    bulletSpeed: 330,
    fireRate: 980,
    bulletPattern: 'spiral',
    bulletCount: 14,
    specialAttack: 'missileBarrage',
    specialAttackConfig: { missileCount: 8 },
    mechBossStyle: 'valkyrieMech',
    type: 'boss_valkyrieMech',
  },
};

/** 2 个全新挑战模式。 */
export const V32_CHALLENGES = [
  {
    id: 'ch_graze_master',
    name: '极限擦弹',
    icon: '⚡',
    desc: '敌弹+80%、移速+30%、擦弹充能2.5倍',
    rules: { enemyBulletMult: 1.8, speedMultiplier: 1.3, overdriveChargeMult: 2.5 },
    reward: 60,
  },
  {
    id: 'ch_mech_invasion',
    name: '机甲狂潮',
    icon: '🤖',
    desc: '敌人生命+40%、金币与经验+60%',
    rules: { enemyHpMultiplier: 1.4, dropRateMultiplier: 1.6, xpMultiplier: 1.6 },
    reward: 55,
  },
];

export function applyV32Expansion(): void {
  const w = window as StgWindowLike;
  const cfg = w.GAME_CONFIG;
  if (!cfg || w._v32ExpansionApplied) return;
  w._v32ExpansionApplied = true;

  // 1. 扩展可操作战机
  if (cfg.CHARACTERS && typeof cfg.CHARACTERS === 'object') {
    Object.assign(cfg.CHARACTERS, V32_CHARACTERS);
  }

  // 2. 扩展机甲敌人与机甲首领
  if (cfg.ENEMIES && typeof cfg.ENEMIES === 'object') {
    Object.assign(cfg.ENEMIES, V32_MECHA_ENEMIES, V32_MECHA_BOSSES);
  }

  // 3. 把机甲敌人自然接入波次刷怪池（第 3 波起渐进登场）
  const pools = cfg.WAVE_ENEMY_POOLS;
  if (Array.isArray(pools)) {
    const mechaKeys = Object.keys(V32_MECHA_ENEMIES);
    for (let i = 0; i < pools.length; i++) {
      const entry = pools[i];
      if (!entry || !Array.isArray(entry.enemies)) continue;
      if (i >= 1) {
        if (!entry.enemies.includes('mechTrooper')) entry.enemies.push('mechTrooper');
      }
      if (i >= 2) {
        if (!entry.enemies.includes('mechStriker')) entry.enemies.push('mechStriker');
        if (!entry.enemies.includes('mechAegis')) entry.enemies.push('mechAegis');
      }
      if (i >= 3) {
        for (const k of mechaKeys) {
          if (!entry.enemies.includes(k)) entry.enemies.push(k);
        }
      }
    }
  }

  // 4. 接入 Boss 池（若存在数组型池）
  if (Array.isArray(cfg.BOSS_TYPES)) {
    for (const bk of Object.keys(V32_MECHA_BOSSES)) {
      if (!cfg.BOSS_TYPES.includes(bk)) cfg.BOSS_TYPES.push(bk);
    }
  }

  // 5. 接入新挑战模式
  if (Array.isArray(cfg.CHALLENGES)) {
    for (const ch of V32_CHALLENGES) {
      if (!cfg.CHALLENGES.some((c: any) => c && c.id === ch.id)) {
        cfg.CHALLENGES.push(ch);
      }
    }
  }
}
