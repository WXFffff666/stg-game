/**
 * v3.3 深度补完扩展包：
 *   1. 3 架全新高特色战机（总计 9 → 12 架）：暴风战机、耀日战机、蚀月战机
 *   2. 4 种全新战术特种敌机：霜寒无人机、等离子轰炸机、跃迁刺客、护盾支援机
 *   3. 1 位全新旗舰首领：❄️ 极寒女皇（带冰晶皇冠专属矢量绘制）
 *   4. 1 个全新战术挑战：赏金猎手（高频悬赏目标与双倍悬赏奖励）
 */

export const V33_CHARACTERS: Record<string, Record<string, any>> = {
  tempest: {
    id: 'tempest',
    name: '暴风战机',
    icon: '🌪️',
    description: '极速连射机：射速+20%、移速+14%、擦弹充能+25%',
    unlockCondition: 'default',
    baseStats: { attack: 0.94, hp: 0.92, speed: 1.14, attackSpeed: 0.80, critRate: 0.08 },
    passiveTag: '风暴引擎 · 射速+20%',
    passiveTrait: { grazeChargeMult: 1.25, dashCooldownMult: 0.85 },
    color: '#44ffbb',
    trailColor: '#00cc88',
  },
  solaris: {
    id: 'solaris',
    name: '耀日战机',
    icon: '☀️',
    description: '炽阳重炮机：攻击+24%、过载时长+25%、护盾+30',
    unlockCondition: 'default',
    baseStats: { attack: 1.24, hp: 1.05, speed: 0.96, shieldAmount: 30, critMult: 1.75 },
    passiveTag: '日冕过载 · 时长+25%',
    passiveTrait: { overdriveDurationMult: 1.25, grazeChargeMult: 1.1 },
    color: '#ffaa22',
    trailColor: '#ff6600',
  },
  eclipse: {
    id: 'eclipse',
    name: '蚀月战机',
    icon: '🌘',
    description: '暗影穿透机：暴击+14%、闪避+12%、冷却-15%、额外弹道+1',
    unlockCondition: 'default',
    baseStats: { attack: 1.08, hp: 0.88, speed: 1.08, critRate: 0.14, dodgeChance: 0.12, cooldownReduction: 0.15, bulletCount: 1 },
    passiveTag: '月蚀双影 · 弹道+1',
    passiveTrait: { grazeRadiusMult: 1.25, dashCooldownMult: 0.80 },
    color: '#aa66ff',
    trailColor: '#6622cc',
  },
};

export const V33_ENEMIES: Record<string, Record<string, any>> = {
  cryoDrone: {
    id: 'cryoDrone',
    name: '霜寒无人机',
    hp: 76,
    speed: 98,
    damage: 14,
    score: 34,
    xp: 12,
    size: 18,
    hitRadius: 16,
    color: '#66ddff',
    glowColor: '#ccf6ff',
    ai: 'weaver',
    movementPattern: 'sineWave',
    bulletSpeed: 260,
    fireRate: 1550,
    bulletPattern: 'spread',
    bulletCount: 3,
    type: 'cryoDrone',
  },
  plasmaBomber: {
    id: 'plasmaBomber',
    name: '等离子轰炸机',
    hp: 165,
    speed: 62,
    damage: 21,
    score: 54,
    xp: 18,
    size: 23,
    hitRadius: 21,
    color: '#ff8822',
    glowColor: '#ffdd66',
    ai: 'bomber',
    movementPattern: 'linear',
    bulletSpeed: 250,
    fireRate: 1950,
    bulletPattern: 'circle',
    bulletCount: 6,
    type: 'plasmaBomber',
  },
  warpAssassin: {
    id: 'warpAssassin',
    name: '跃迁刺客',
    hp: 94,
    speed: 138,
    damage: 19,
    score: 48,
    xp: 16,
    size: 18,
    hitRadius: 16,
    color: '#cc55ff',
    glowColor: '#ee99ff',
    ai: 'voidEnemy',
    movementPattern: 'zigzag',
    teleportInterval: 3400,
    bulletSpeed: 370,
    fireRate: 1450,
    bulletPattern: 'aimed',
    bulletCount: 2,
    type: 'warpAssassin',
  },
  shieldSupport: {
    id: 'shieldSupport',
    name: '护盾支援机',
    hp: 145,
    speed: 68,
    damage: 13,
    score: 52,
    xp: 18,
    size: 21,
    hitRadius: 19,
    color: '#44ffaa',
    glowColor: '#aaffdd',
    ai: 'healer',
    movementPattern: 'figure8',
    shieldHp: 50,
    bulletSpeed: 235,
    fireRate: 1900,
    bulletPattern: 'burst',
    bulletCount: 3,
    type: 'shieldSupport',
  },
};

export const V33_BOSSES: Record<string, Record<string, any>> = {
  boss_cryoEmpress: {
    id: 'boss_cryoEmpress',
    name: '❄️ 极寒女皇',
    hp: 4600,
    speed: 64,
    damage: 25,
    score: 1400,
    xp: 300,
    size: 56,
    hitRadius: 48,
    color: '#55ddff',
    glowColor: '#ccf8ff',
    isBoss: true,
    type: 'boss_cryoEmpress',
    ai: 'boss',
    bulletSpeed: 270,
    fireRate: 920,
    bulletPattern: 'spiral',
    bulletCount: 10,
    phases: [
      { hpThreshold: 0.65, fireRate: 760, bulletPattern: 'circle', bulletCount: 14, specialAttack: 'bulletStorm' },
      { hpThreshold: 0.30, fireRate: 620, bulletPattern: 'spiral', bulletCount: 18, specialAttack: 'laserSweep' },
    ],
  },
};

export const V33_CHALLENGES: Record<string, any>[] = [
  {
    id: 'ch_bounty_hunter',
    name: '赏金猎手',
    icon: '🎯',
    description: '高危敌群强化 + 悬赏击杀双倍金币与过载充能',
    rules: { enemyHpMult: 1.35, bountyRewardMult: 2.0, enemyBulletSpeedMult: 1.15 },
    reward: { gold: 900, badge: '🏆 赏金之王' },
  },
];

interface StgWindowLike extends Window {
  GAME_CONFIG?: Record<string, any>;
  _v33ExpansionApplied?: boolean;
}

export function applyV33Expansion(): void {
  const win = window as StgWindowLike;
  const cfg = win.GAME_CONFIG;
  if (!cfg || win._v33ExpansionApplied) return;
  win._v33ExpansionApplied = true;

  if (cfg.CHARACTERS) {
    for (const [id, charDef] of Object.entries(V33_CHARACTERS)) {
      if (!cfg.CHARACTERS[id]) cfg.CHARACTERS[id] = charDef;
    }
  }

  if (cfg.ENEMIES) {
    for (const [id, enemyDef] of Object.entries(V33_ENEMIES)) {
      if (!cfg.ENEMIES[id]) cfg.ENEMIES[id] = enemyDef;
    }
    for (const [id, bossDef] of Object.entries(V33_BOSSES)) {
      if (!cfg.ENEMIES[id]) cfg.ENEMIES[id] = bossDef;
    }
  }

  if (Array.isArray(cfg.WAVE_ENEMY_POOLS)) {
    const pushUnique = (poolIdx: number, ids: string[]) => {
      const pool = cfg.WAVE_ENEMY_POOLS[poolIdx];
      if (!pool || !Array.isArray(pool.enemies)) return;
      for (const id of ids) {
        if (!pool.enemies.includes(id)) pool.enemies.push(id);
      }
    };
    pushUnique(1, ['cryoDrone']);
    pushUnique(2, ['cryoDrone', 'shieldSupport']);
    pushUnique(3, ['cryoDrone', 'plasmaBomber', 'warpAssassin', 'shieldSupport']);
    for (let i = 4; i < cfg.WAVE_ENEMY_POOLS.length; i++) {
      pushUnique(i, ['cryoDrone', 'plasmaBomber', 'warpAssassin', 'shieldSupport']);
    }
  }

  if (Array.isArray(cfg.BOSS_TYPES)) {
    for (const id of Object.keys(V33_BOSSES)) {
      if (!cfg.BOSS_TYPES.includes(id)) cfg.BOSS_TYPES.push(id);
    }
  }

  if (Array.isArray(cfg.CHALLENGES)) {
    for (const ch of V33_CHALLENGES) {
      if (!cfg.CHALLENGES.some((c: any) => c && c.id === ch.id)) {
        cfg.CHALLENGES.push(ch);
      }
    }
  }
}
