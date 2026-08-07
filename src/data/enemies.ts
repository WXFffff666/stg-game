/**
 * 数据段 GAME_CONFIG.ENEMIES — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** Boss 阶段 / 敌人 phases 条目（字段因阶段而异）。 */
interface BossPhaseConfig {
  hpThreshold?: number;
  bulletCount?: number;
  spreadAngle?: number;
  fireRate?: number;
  bulletSpeed?: number;
  [key: string]: unknown;
}

/** 敌人模板。 */
interface EnemyConfig {
  type: string;
  name: string;
  hp: number;
  speed: number;
  damage: number;
  score: number;
  xp: number;
  size: number;
  color: string;
  ai: string;
  fireRate: number;
  bulletSpeed?: number;
  bulletDamage?: number;
  bulletColor?: string;
  dropRate: number;
  bulletCount?: number;
  spreadAngle?: number;
  phases?: BossPhaseConfig[];
  [key: string]: unknown;
}
export const ENEMIES = {

    small: {
      type: 'small', name: '小兵',
      hp: 10, speed: 100, damage: 8, score: 50, xp: 8,
      size: 10, color: '#ff6666',
      ai: 'cross', // cross, follow, spiral, straight
      fireRate: 2500, bulletSpeed: 200, bulletDamage: 8, bulletColor: '#ff8888',
      dropRate: 0.08,
    },
    fastSmall: {
      type: 'fastSmall', name: '快速兵',
      hp: 10, speed: 165, damage: 12, score: 60, xp: 10,
      size: 8, color: '#ffaa44',
      ai: 'straight', fireRate: 3000, bulletSpeed: 320, bulletDamage: 8, bulletColor: '#ffaa44',
      dropRate: 0.1,
    },
    medium: {
      type: 'medium', name: '中型机',
      hp: 50, speed: 80, damage: 18, score: 150, xp: 25,
      size: 16, color: '#ff4444',
      ai: 'follow', fireRate: 1800, bulletSpeed: 280, bulletDamage: 10, bulletColor: '#ff4444',
      bulletCount: 3, spreadAngle: 15,
      dropRate: 0.2,
    },
    obstacle: {
      type: 'obstacle', name: '障碍物',
      hp: 200, speed: 40, damage: 30, score: 200, xp: 40,
      size: 30, color: '#888888',
      ai: 'straight', fireRate: 0,
      dropRate: 0,
    },
    elite: {
      type: 'elite', name: '精英机',
      hp: 200, speed: 70, damage: 25, score: 500, xp: 80,
      size: 22, color: '#ff00ff',
      ai: 'follow', fireRate: 1200, bulletSpeed: 320, bulletDamage: 12, bulletColor: '#ff44ff',
      bulletCount: 5, spreadAngle: 20,
      dropRate: 0.4,
    },
    sniper: {
      type: 'sniper', name: '狙击机',
      hp: 80, speed: 60, damage: 15, score: 300, xp: 50,
      size: 14, color: '#ffcc00',
      ai: 'aimed', fireRate: 2000, bulletSpeed: 450, bulletDamage: 15, bulletColor: '#ffcc00',
      dropRate: 0.25,
    },
    // --- 新敌人类型 ---
    splitter: {
      type: 'splitter', name: '分裂者',
      hp: 40, speed: 90, damage: 12, score: 120, xp: 20,
      size: 13, color: '#ff88aa',
      ai: 'splitter', fireRate: 3500, bulletSpeed: 220, bulletDamage: 8, bulletColor: '#ff88aa',
      dropRate: 0.15,
      splitCount: 2, splitType: 'small',
    },
    shielder: {
      type: 'shielder', name: '护盾兵',
      hp: 30, speed: 70, damage: 15, score: 200, xp: 35,
      size: 15, color: '#44aaff',
      ai: 'shielder', fireRate: 2000, bulletSpeed: 240, bulletDamage: 10, bulletColor: '#44aaff',
      dropRate: 0.25,
      shieldHp: 80, shieldRegenDelay: 5000, shieldRegenRate: 20, shieldColor: '#88ccff',
    },
    charger: {
      type: 'charger', name: '冲锋兵',
      hp: 60, speed: 50, damage: 20, score: 180, xp: 30,
      size: 12, color: '#ffff44',
      ai: 'charger', fireRate: 0, bulletSpeed: 0, bulletDamage: 0, bulletColor: '#ffff44',
      dropRate: 0.2,
      chargeSpeed: 500, chargeInterval: 4000,
    },
    weaver: {
      type: 'weaver', name: '蜿蜒者',
      hp: 35, speed: 80, damage: 12, score: 140, xp: 22,
      size: 11, color: '#44ff88',
      ai: 'weaver', fireRate: 2500, bulletSpeed: 200, bulletDamage: 8, bulletColor: '#44ff88',
      dropRate: 0.18,
    },
    teleporter: {
      type: 'teleporter', name: '瞬移者',
      hp: 45, speed: 0, damage: 18, score: 220, xp: 38,
      size: 14, color: '#cc44ff',
      ai: 'teleporter', fireRate: 1500, bulletSpeed: 280, bulletDamage: 10, bulletColor: '#cc44ff',
      bulletCount: 3, spreadAngle: 30,
      dropRate: 0.22,
      teleportInterval: 3000,
    },
    spawner: {
      type: 'spawner', name: '召唤者',
      hp: 100, speed: 30, damage: 15, score: 350, xp: 60,
      size: 20, color: '#ff8844',
      ai: 'spawner', fireRate: 3000, bulletSpeed: 180, bulletDamage: 8, bulletColor: '#ff8844',
      dropRate: 0.35,
      spawnInterval: 4000, spawnType: 'small', maxMinions: 4,
    },
    tank: {
      type: 'tank', name: '重装机',
      hp: 500, speed: 30, damage: 35, score: 400, xp: 80,
      size: 28, color: '#884422',
      ai: 'tank', fireRate: 2500, bulletSpeed: 160, bulletDamage: 12, bulletColor: '#884422',
      bulletCount: 3, spreadAngle: 25,
      dropRate: 0.3,
    },
    sniperElite: {
      type: 'sniperElite', name: '精英狙击',
      hp: 120, speed: 0, damage: 25, score: 300, xp: 55,
      size: 16, color: '#ff4444',
      ai: 'sniperElite', fireRate: 1800, bulletSpeed: 550, bulletDamage: 20, bulletColor: '#ff4444',
      bulletCount: 3, spreadAngle: 8,
      dropRate: 0.3,
    },
    swarmer: {
      type: 'swarmer', name: '蜂群',
      hp: 20, speed: 100, damage: 8, score: 50, xp: 8,
      size: 7, color: '#88ff44',
      ai: 'swarmer', fireRate: 4000, bulletSpeed: 150, bulletDamage: 6, bulletColor: '#88ff44',
      dropRate: 0.05,
      groupSize: 5,
    },
    kamikaze: {
      type: 'kamikaze', name: '自爆兵',
      hp: 25, speed: 250, damage: 40, score: 100, xp: 15,
      size: 11, color: '#ff2222',
      ai: 'kamikaze', fireRate: 0, bulletSpeed: 0, bulletDamage: 0, bulletColor: '#ff2222',
      dropRate: 0.05,
      explodeDamage: 40, explodeRadius: 80,
    },
    timeBomb: {
      type: 'timeBomb', name: '定时炸弹',
      hp: 35, speed: 80, damage: 10, score: 120, xp: 20,
      size: 12, color: '#ff6600',
      ai: 'follow', fireRate: 3000, bulletSpeed: 200, bulletDamage: 8, bulletColor: '#ff8844',
      dropRate: 0.15,
      // 死亡时: 延时爆炸并形成危险区域
      timeBombDelay: 2000,     // 2 second warning before explosion
      timeBombDamage: 25,      // damage per tick in the zone
      timeBombRadius: 100,     // explosion radius
      timeBombDuration: 5000,  // zone lingers for 5 seconds
    },
    // ============ 30种新敌人 ============
    // --- 元素系 ---
    fireElement: {
      type: 'fireElement', name: '火元素',
      hp: 55, speed: 85, damage: 15, score: 180, xp: 30,
      size: 14, color: '#ff4400',
      ai: 'follow', fireRate: 2200, bulletSpeed: 260, bulletDamage: 12, bulletColor: '#ff6600',
      bulletCount: 3, spreadAngle: 20,
      dropRate: 0.2,
      burnOnHit: true, burnDamage: 5, burnDuration: 2000,
    },
    iceElement: {
      type: 'iceElement', name: '冰元素',
      hp: 60, speed: 70, damage: 12, score: 180, xp: 30,
      size: 14, color: '#44ccff',
      ai: 'follow', fireRate: 2500, bulletSpeed: 240, bulletDamage: 10, bulletColor: '#66ddff',
      bulletCount: 2, spreadAngle: 15,
      dropRate: 0.2,
      slowOnHit: true, slowAmount: 0.4, slowDuration: 2000,
    },
    thunderElement: {
      type: 'thunderElement', name: '雷元素',
      hp: 45, speed: 110, damage: 18, score: 200, xp: 35,
      size: 12, color: '#ffee00',
      ai: 'follow', fireRate: 1800, bulletSpeed: 350, bulletDamage: 14, bulletColor: '#ffff44',
      bulletCount: 1, spreadAngle: 0,
      dropRate: 0.22,
      chainLightning: true, chainCount: 3, chainRange: 120,
    },
    poisonElement: {
      type: 'poisonElement', name: '毒元素',
      hp: 50, speed: 75, damage: 10, score: 180, xp: 30,
      size: 13, color: '#44ff44',
      ai: 'follow', fireRate: 2800, bulletSpeed: 200, bulletDamage: 8, bulletColor: '#66ff66',
      bulletCount: 4, spreadAngle: 30,
      dropRate: 0.2,
      poisonOnHit: true, poisonDamage: 6, poisonDuration: 3000,
    },
    // --- 精英系 ---
    berserker: {
      type: 'berserker', name: '狂战士',
      hp: 150, speed: 90, damage: 28, score: 400, xp: 65,
      size: 18, color: '#ff2200',
      ai: 'follow', fireRate: 1000, bulletSpeed: 300, bulletDamage: 14, bulletColor: '#ff4422',
      bulletCount: 3, spreadAngle: 25,
      dropRate: 0.35,
      aiBehavior: 'aggressive', berserkThreshold: 0.3, berserkSpeedBoost: 1.8, berserkFireRateBoost: 0.5,
    },
    guardian: {
      type: 'guardian', name: '守卫者',
      hp: 180, speed: 50, damage: 15, score: 350, xp: 55,
      size: 20, color: '#4488ff',
      ai: 'follow', fireRate: 2200, bulletSpeed: 220, bulletDamage: 10, bulletColor: '#6699ff',
      bulletCount: 3, spreadAngle: 20,
      dropRate: 0.3,
      shieldHp: 100, shieldRegenDelay: 4000, shieldRegenRate: 25, shieldColor: '#88bbff',
    },
    healer: {
      type: 'healer', name: '治愈者',
      hp: 80, speed: 60, damage: 8, score: 300, xp: 50,
      size: 13, color: '#44ff88',
      ai: 'healer', fireRate: 3000, bulletSpeed: 180, bulletDamage: 6, bulletColor: '#88ffaa',
      bulletCount: 2, spreadAngle: 15,
      dropRate: 0.3,
      healAmount: 5, healInterval: 2000, healRange: 200,
    },
    summoner: {
      type: 'summoner', name: '召唤师',
      hp: 120, speed: 40, damage: 12, score: 400, xp: 70,
      size: 18, color: '#aa44ff',
      ai: 'spawner', fireRate: 2500, bulletSpeed: 200, bulletDamage: 8, bulletColor: '#cc66ff',
      bulletCount: 2, spreadAngle: 20,
      dropRate: 0.35,
      spawnInterval: 5000, spawnType: 'small', maxMinions: 3,
    },
    // --- 特殊系 ---
    invisible: {
      type: 'invisible', name: '隐身者',
      hp: 70, speed: 95, damage: 20, score: 350, xp: 55,
      size: 12, color: '#aaaacc',
      ai: 'invisible', fireRate: 2000, bulletSpeed: 280, bulletDamage: 12, bulletColor: '#ccccff',
      bulletCount: 2, spreadAngle: 15,
      dropRate: 0.3,
      invisibleInterval: 3000, invisibleDuration: 2000,
    },
    splitMaster: {
      type: 'splitMaster', name: '多级分裂者',
      hp: 80, speed: 75, damage: 15, score: 250, xp: 45,
      size: 16, color: '#ff66aa',
      ai: 'splitMaster', fireRate: 3000, bulletSpeed: 220, bulletDamage: 8, bulletColor: '#ff88bb',
      bulletCount: 2, spreadAngle: 20,
      dropRate: 0.25,
      splitCount: 3, splitType: 'splitter', splitLevels: 2,
    },
    parasite: {
      type: 'parasite', name: '寄生者',
      hp: 60, speed: 120, damage: 15, score: 280, xp: 45,
      size: 10, color: '#cc44cc',
      ai: 'parasite', fireRate: 0, bulletSpeed: 0, bulletDamage: 0, bulletColor: '#cc44cc',
      dropRate: 0.25,
      latchDamage: 8, latchInterval: 1000, latchRange: 50,
    },
    devourer: {
      type: 'devourer', name: '吞噬者',
      hp: 100, speed: 65, damage: 20, score: 350, xp: 60,
      size: 18, color: '#884400',
      ai: 'devourer', fireRate: 2500, bulletSpeed: 200, bulletDamage: 10, bulletColor: '#aa6622',
      bulletCount: 2, spreadAngle: 20,
      dropRate: 0.3,
      growPerKill: 2, maxSize: 40, damagePerGrow: 3,
    },
    // --- 远程系 ---
    marksman: {
      type: 'marksman', name: '神射手',
      hp: 70, speed: 45, damage: 12, score: 320, xp: 55,
      size: 13, color: '#ffaa00',
      ai: 'sniperElite', fireRate: 2500, bulletSpeed: 500, bulletDamage: 22, bulletColor: '#ffcc44',
      bulletCount: 1, spreadAngle: 0,
      dropRate: 0.3,
      targetY: 60,
    },
    turret: {
      type: 'turret', name: '炮塔',
      hp: 200, speed: 0, damage: 18, score: 280, xp: 50,
      size: 18, color: '#888888',
      ai: 'sniperElite', fireRate: 1500, bulletSpeed: 350, bulletDamage: 12, bulletColor: '#aaaaaa',
      bulletCount: 2, spreadAngle: 10,
      dropRate: 0.25,
      targetY: 40,
    },
    missileCar: {
      type: 'missileCar', name: '导弹车',
      hp: 90, speed: 55, damage: 15, score: 300, xp: 50,
      size: 16, color: '#ff8844',
      ai: 'follow', fireRate: 3000, bulletSpeed: 200, bulletDamage: 18, bulletColor: '#ffaa66',
      bulletCount: 2, spreadAngle: 30,
      dropRate: 0.28,
      homing: true, homingStrength: 0.03,
    },
    laserTower: {
      type: 'laserTower', name: '激光塔',
      hp: 160, speed: 0, damage: 20, score: 350, xp: 60,
      size: 16, color: '#ff0088',
      ai: 'laserTower', fireRate: 4000, bulletSpeed: 600, bulletDamage: 25, bulletColor: '#ff44aa',
      bulletCount: 1, spreadAngle: 0,
      dropRate: 0.3,
      targetY: 50, laserWidth: 4, laserDuration: 800,
    },
    // --- 飞行系 ---
    flyingSwarm: {
      type: 'flyingSwarm', name: '飞行蜂群',
      hp: 15, speed: 130, damage: 6, score: 40, xp: 6,
      size: 6, color: '#aaff44',
      ai: 'swarmer', fireRate: 5000, bulletSpeed: 130, bulletDamage: 5, bulletColor: '#ccff66',
      dropRate: 0.04,
      groupSize: 8, movementPattern: 'sineWave', patternAmplitude: 120,
    },
    bat: {
      type: 'bat', name: '蝙蝠',
      hp: 25, speed: 150, damage: 10, score: 80, xp: 12,
      size: 8, color: '#664488',
      ai: 'cross', fireRate: 3500, bulletSpeed: 200, bulletDamage: 7, bulletColor: '#8866aa',
      dropRate: 0.1,
      movementPattern: 'zigzag', patternAmplitude: 100,
    },
    ghost: {
      type: 'ghost', name: '幽灵',
      hp: 40, speed: 80, damage: 12, score: 200, xp: 35,
      size: 14, color: '#88ffcc',
      ai: 'ghost', fireRate: 2500, bulletSpeed: 220, bulletDamage: 10, bulletColor: '#aaffdd',
      bulletCount: 2, spreadAngle: 20,
      dropRate: 0.22,
      phaseThrough: true, phaseChance: 0.3,
    },
    dragon: {
      type: 'dragon', name: '飞龙',
      hp: 250, speed: 60, damage: 25, score: 500, xp: 90,
      size: 24, color: '#ff8800',
      ai: 'follow', fireRate: 2000, bulletSpeed: 280, bulletDamage: 15, bulletColor: '#ffaa44',
      bulletCount: 4, spreadAngle: 30,
      dropRate: 0.4,
      movementPattern: 'sineWave', patternAmplitude: 150, fireBreathOnPhase: true,
    },
    // --- 重型系 ---
    titan: {
      type: 'titan', name: '泰坦',
      hp: 800, speed: 20, damage: 40, score: 600, xp: 120,
      size: 35, color: '#664422',
      ai: 'tank', fireRate: 3000, bulletSpeed: 150, bulletDamage: 18, bulletColor: '#886644',
      bulletCount: 5, spreadAngle: 35,
      dropRate: 0.45,
    },
    colossus: {
      type: 'colossus', name: '巨像',
      hp: 1000, speed: 15, damage: 45, score: 700, xp: 140,
      size: 40, color: '#555566',
      ai: 'tank', fireRate: 3500, bulletSpeed: 140, bulletDamage: 20, bulletColor: '#7777aa',
      bulletCount: 4, spreadAngle: 30,
      dropRate: 0.5,
      shieldHp: 200, shieldRegenDelay: 6000, shieldRegenRate: 15, shieldColor: '#8888cc',
    },
    fortress: {
      type: 'fortress', name: '堡垒',
      hp: 600, speed: 0, damage: 30, score: 500, xp: 100,
      size: 30, color: '#777777',
      ai: 'sniperElite', fireRate: 1200, bulletSpeed: 300, bulletDamage: 14, bulletColor: '#999999',
      bulletCount: 4, spreadAngle: 15,
      dropRate: 0.4,
      targetY: 35,
    },
    hive: {
      type: 'hive', name: '蜂巢',
      hp: 400, speed: 25, damage: 10, score: 450, xp: 85,
      size: 26, color: '#aa8844',
      ai: 'spawner', fireRate: 4000, bulletSpeed: 150, bulletDamage: 8, bulletColor: '#ccaa66',
      bulletCount: 2, spreadAngle: 20,
      dropRate: 0.4,
      spawnInterval: 3500, spawnType: 'flyingSwarm', maxMinions: 6,
    },
    // --- 其他特殊系 ---
    phantom: {
      type: 'phantom', name: '幻影',
      hp: 55, speed: 100, damage: 14, score: 250, xp: 40,
      size: 12, color: '#ccccff',
      ai: 'phantom', fireRate: 2200, bulletSpeed: 260, bulletDamage: 10, bulletColor: '#ddddff',
      bulletCount: 2, spreadAngle: 15,
      dropRate: 0.25,
      afterimageInterval: 2500, afterimageDuration: 1500, afterimageDamage: 8,
    },
    mirror: {
      type: 'mirror', name: '镜像',
      hp: 90, speed: 65, damage: 12, score: 280, xp: 45,
      size: 14, color: '#dddddd',
      ai: 'mirror', fireRate: 2500, bulletSpeed: 240, bulletDamage: 10, bulletColor: '#eeeeee',
      bulletCount: 2, spreadAngle: 20,
      dropRate: 0.25,
      reflectChance: 0.25, reflectDamage: 0.5,
    },
    magnet: {
      type: 'magnet', name: '磁铁',
      hp: 85, speed: 55, damage: 12, score: 260, xp: 42,
      size: 15, color: '#ff4488',
      ai: 'magnet', fireRate: 2800, bulletSpeed: 220, bulletDamage: 10, bulletColor: '#ff66aa',
      bulletCount: 2, spreadAngle: 20,
      dropRate: 0.25,
      pullStrength: 80, pullRange: 250,
    },
    time: {
      type: 'time', name: '时间者',
      hp: 75, speed: 70, damage: 10, score: 300, xp: 50,
      size: 14, color: '#8888ff',
      ai: 'time', fireRate: 2500, bulletSpeed: 200, bulletDamage: 10, bulletColor: '#aaaaff',
      bulletCount: 3, spreadAngle: 25,
      dropRate: 0.28,
      slowFieldRange: 180, slowFieldAmount: 0.35,
    },
    voidEnemy: {
      type: 'voidEnemy', name: '虚空者',
      hp: 65, speed: 90, damage: 16, score: 320, xp: 52,
      size: 13, color: '#220044',
      ai: 'voidEnemy', fireRate: 2000, bulletSpeed: 280, bulletDamage: 12, bulletColor: '#4422aa',
      bulletCount: 3, spreadAngle: 30,
      dropRate: 0.28,
      teleportInterval: 3500, warpRadius: 100,
    },
    chaos: {
      type: 'chaos', name: '混沌者',
      hp: 70, speed: 85, damage: 14, score: 300, xp: 48,
      size: 14, color: '#ff44ff',
      ai: 'chaos', fireRate: 2200, bulletSpeed: 250, bulletDamage: 11, bulletColor: '#ff88ff',
      bulletCount: 3, spreadAngle: 25,
      dropRate: 0.26,
      chaosInterval: 3000,
    },
    // --- Boss 类型 ---
    boss: {
      type: 'boss', name: '首领',
      hp: 5000, speed: 40, damage: 50, score: 5000, xp: 500,
      size: 50, color: '#ff0000',
      ai: 'boss', fireRate: 500, bulletSpeed: 250, bulletDamage: 15, bulletColor: '#ff0000',
      bulletCount: 12, spreadAngle: 360,
      dropRate: 1.0,
      phases: [
        { hpThreshold: 0.7, bulletCount: 16, spreadAngle: 360, fireRate: 400 },
        { hpThreshold: 0.4, bulletCount: 24, spreadAngle: 360, fireRate: 300, bulletSpeed: 300 },
        { hpThreshold: 0.15, bulletCount: 36, spreadAngle: 360, fireRate: 200, bulletSpeed: 350 },
      ]
    },
    boss_guardian: {
      type: 'boss_guardian', name: '守护者',
      hp: 8000, speed: 30, damage: 40, score: 8000, xp: 700,
      size: 55, color: '#4488ff',
      ai: 'boss_guardian', fireRate: 600, bulletSpeed: 220, bulletDamage: 15, bulletColor: '#4488ff',
      bulletCount: 8, spreadAngle: 360,
      dropRate: 1.0,
      shieldCount: 3, shieldHpEach: 200,
      phases: [
        { hpThreshold: 0.66, bulletCount: 12, spreadAngle: 360, fireRate: 500, bulletSpeed: 250 },
        { hpThreshold: 0.33, bulletCount: 16, spreadAngle: 360, fireRate: 400, bulletSpeed: 280 },
      ],
    },
    boss_summoner: {
      type: 'boss_summoner', name: '召唤之主',
      hp: 6000, speed: 25, damage: 35, score: 7500, xp: 650,
      size: 50, color: '#aa44ff',
      ai: 'boss_summoner', fireRate: 800, bulletSpeed: 200, bulletDamage: 12, bulletColor: '#aa44ff',
      bulletCount: 6, spreadAngle: 360,
      dropRate: 1.0,
      spawnInterval: 3000,
      phases: [
        { hpThreshold: 0.5, bulletCount: 10, spreadAngle: 360, fireRate: 600, bulletSpeed: 240 },
      ],
    },
    boss_dragon: {
      type: 'boss_dragon', name: '龙王',
      hp: 10000, speed: 35, damage: 45, score: 10000, xp: 800,
      size: 60, color: '#ff6600',
      ai: 'boss_dragon', fireRate: 500, bulletSpeed: 240, bulletDamage: 18, bulletColor: '#ff6600',
      bulletCount: 10, spreadAngle: 45,
      dropRate: 1.0,
      phases: [
        { hpThreshold: 0.6, bulletCount: 15, spreadAngle: 60, fireRate: 400, bulletSpeed: 280 },
        { hpThreshold: 0.3, bulletCount: 20, spreadAngle: 90, fireRate: 300, bulletSpeed: 320 },
      ],
    },
    boss_phantom: {
      type: 'boss_phantom', name: '幽灵领主',
      hp: 8000, speed: 50, damage: 35, score: 12000, xp: 900,
      size: 45, color: '#88ffff',
      ai: 'boss_phantom', fireRate: 400, bulletSpeed: 280, bulletDamage: 20, bulletColor: '#88ffff',
      bulletCount: 8, spreadAngle: 360,
      dropRate: 1.0,
      phases: [
        { hpThreshold: 0.7, bulletCount: 12, fireRate: 300, bulletSpeed: 320 },
        { hpThreshold: 0.4, bulletCount: 16, fireRate: 200, bulletSpeed: 360, teleportCooldown: 1500 },
      ],
    },

    // --- 扩展 BOSS 模板(与 BOSSES 表一一对应,使 WAVE_BOSS_ROTATION 全部可用) ---
    boss_tank: {
      type: 'boss_tank', name: '钢铁巨兽',
      hp: 5000, speed: 20, damage: 25, score: 5000, xp: 500,
      size: 55, color: '#8888cc',
      ai: 'boss_tank', fireRate: 800, bulletSpeed: 200, bulletDamage: 12, bulletColor: '#8888cc',
      bulletCount: 8, spreadAngle: 360,
      dropRate: 1.0,
      shieldCount: 3, shieldHpEach: 200,
      phases: [
        { hpThreshold: 1.0, bulletCount: 8, spreadAngle: 360, fireRate: 800, bulletSpeed: 200, specialAttack: 'charge', chargeInterval: 10000, chargeDamage: 40 },
        { hpThreshold: 0.66, bulletCount: 12, spreadAngle: 360, fireRate: 500, bulletSpeed: 250, shieldCount: 3, shieldHpEach: 200, specialAttack: 'missileBarrage', missileTracking: true, missileCount: 6, specialAttackCooldown: 7000 },
        { hpThreshold: 0.33, bulletCount: 16, spreadAngle: 360, fireRate: 400, bulletSpeed: 280, enrage: true, enrageSpeedMult: 1.5, specialAttack: 'groundSlam', shockwaveRadius: 180, shockwaveDamage: 30, specialAttackCooldown: 6000 },
      ],
    },
    boss_void: {
      type: 'boss_void', name: '虚空领主',
      hp: 15000, speed: 30, damage: 50, score: 20000, xp: 1200,
      size: 70, color: '#220044',
      ai: 'boss_void', fireRate: 400, bulletSpeed: 250, bulletDamage: 20, bulletColor: '#4422aa',
      bulletCount: 6, spreadAngle: 60,
      dropRate: 1.0,
      phases: [
        { hpThreshold: 1.0, bulletCount: 6, spreadAngle: 60, fireRate: 400, bulletSpeed: 250, specialAttack: 'voidZone', zoneRadius: 200, zoneDamage: 15, zoneDuration: 5000, specialAttackCooldown: 6000 },
        { hpThreshold: 0.66, bulletCount: 10, spreadAngle: 60, fireRate: 300, bulletSpeed: 300, specialAttack: 'riftSlash', riftCount: 3, riftDamage: 40, riftDuration: 3000, specialAttackCooldown: 5000 },
        { hpThreshold: 0.33, bulletCount: 14, spreadAngle: 60, fireRate: 200, bulletSpeed: 350, specialAttack: 'blackHoleCollapse', pullForce: 150, explosionDamage: 100, explosionRadius: 300, specialAttackCooldown: 12000 },
        { hpThreshold: 0.1, bulletCount: 20, spreadAngle: 360, fireRate: 150, bulletSpeed: 400, enrage: true, enrageSpeedMult: 1.8 },
      ],
    },
    boss_steelColossus: {
      type: 'boss_steelColossus', name: '钢铁巨像',
      hp: 10000, speed: 15, damage: 45, score: 12000, xp: 900,
      size: 70, color: '#666688',
      ai: 'boss_steelColossus', fireRate: 900, bulletSpeed: 200, bulletDamage: 20, bulletColor: '#8899bb',
      bulletCount: 10, spreadAngle: 180,
      dropRate: 1.0,
      phases: [
        { hpThreshold: 1.0, bulletCount: 10, spreadAngle: 180, fireRate: 900, bulletSpeed: 200, specialAttack: 'groundSlam', shockwaveRadius: 180, shockwaveDamage: 30, specialAttackCooldown: 6000 },
        { hpThreshold: 0.6, bulletCount: 16, spreadAngle: 360, fireRate: 500, bulletSpeed: 260, specialAttack: 'missileBarrage', missileTracking: true, missileCount: 6, specialAttackCooldown: 7000 },
        { hpThreshold: 0.3, bulletCount: 24, spreadAngle: 360, fireRate: 300, bulletSpeed: 340, enrage: true, enrageSpeedMult: 1.3, armorUp: true, damageReduction: 0.5 },
      ],
    },
    boss_shadowAssassin: {
      type: 'boss_shadowAssassin', name: '暗影刺客',
      hp: 6500, speed: 55, damage: 50, score: 11000, xp: 850,
      size: 42, color: '#333355',
      ai: 'boss_shadowAssassin', fireRate: 600, bulletSpeed: 350, bulletDamage: 25, bulletColor: '#6666aa',
      bulletCount: 6, spreadAngle: 45,
      dropRate: 1.0,
      phases: [
        { hpThreshold: 1.0, bulletCount: 6, spreadAngle: 45, fireRate: 600, bulletSpeed: 350, specialAttack: 'stealth', stealthDuration: 2000, stealthCooldown: 8000, backstabDamage: 80 },
        { hpThreshold: 0.5, bulletCount: 10, spreadAngle: 360, fireRate: 400, bulletSpeed: 300, specialAttack: 'shadowClone', cloneCount: 2, cloneHp: 1000, specialAttackCooldown: 8000 },
        { hpThreshold: 0.25, bulletCount: 16, spreadAngle: 360, fireRate: 200, bulletSpeed: 380, specialAttack: 'shadowFrenzy', multiTeleport: true, teleportCount: 3, specialAttackCooldown: 9000 },
      ],
    },
    boss_elementLord: {
      type: 'boss_elementLord', name: '元素领主',
      hp: 8500, speed: 30, damage: 35, score: 13000, xp: 950,
      size: 55, color: '#cc44ff',
      ai: 'boss_elementLord', fireRate: 500, bulletSpeed: 280, bulletDamage: 18, bulletColor: '#cc44ff',
      bulletCount: 12, spreadAngle: 360,
      dropRate: 1.0,
      phases: [
        { hpThreshold: 1.0, bulletCount: 12, spreadAngle: 360, fireRate: 500, bulletSpeed: 280, specialAttack: 'fireElement', element: 'fire', burnDamage: 12, burnDuration: 2500, specialAttackCooldown: 5000 },
        { hpThreshold: 0.5, bulletCount: 14, spreadAngle: 360, fireRate: 450, bulletSpeed: 250, specialAttack: 'iceElement', element: 'ice', freezeChance: 0.25, slowAmount: 0.6, specialAttackCooldown: 5000 },
        { hpThreshold: 0.25, bulletCount: 18, spreadAngle: 360, fireRate: 300, bulletSpeed: 340, specialAttack: 'thunderElement', element: 'thunder', chainLightning: true, chainCount: 5, specialAttackCooldown: 5000 },
      ],
    },
    boss_hiveMother: {
      type: 'boss_hiveMother', name: '虫巢母体',
      hp: 9000, speed: 18, damage: 20, score: 11500, xp: 880,
      size: 60, color: '#668833',
      ai: 'boss_hiveMother', fireRate: 700, bulletSpeed: 180, bulletDamage: 12, bulletColor: '#88aa55',
      bulletCount: 8, spreadAngle: 360,
      dropRate: 1.0,
      phases: [
        { hpThreshold: 1.0, bulletCount: 8, spreadAngle: 360, fireRate: 700, bulletSpeed: 180, specialAttack: 'swarmSummon', summonType: 'swarmer', summonCount: 5, summonInterval: 3000, specialAttackCooldown: 6000 },
        { hpThreshold: 0.5, bulletCount: 12, spreadAngle: 360, fireRate: 500, bulletSpeed: 200, specialAttack: 'toxicFog', poisonRadius: 220, poisonDamage: 15, specialAttackCooldown: 7000 },
        { hpThreshold: 0.25, bulletCount: 20, spreadAngle: 360, fireRate: 300, bulletSpeed: 260, specialAttack: 'hiveExplosion', eggCount: 4, eggSpawnType: 'elite', specialAttackCooldown: 8000 },
      ],
    },
    boss_timeLord: {
      type: 'boss_timeLord', name: '时间领主',
      hp: 7500, speed: 35, damage: 30, score: 14000, xp: 1000,
      size: 50, color: '#ffcc00',
      ai: 'boss_timeLord', fireRate: 600, bulletSpeed: 240, bulletDamage: 15, bulletColor: '#ffcc00',
      bulletCount: 10, spreadAngle: 360,
      dropRate: 1.0,
      phases: [
        { hpThreshold: 1.0, bulletCount: 10, spreadAngle: 360, fireRate: 600, bulletSpeed: 240, specialAttack: 'timeWarp', slowField: true, slowRadius: 200, slowAmount: 0.5, slowDuration: 3000, specialAttackCooldown: 7000 },
        { hpThreshold: 0.5, bulletCount: 14, spreadAngle: 360, fireRate: 400, bulletSpeed: 300, specialAttack: 'timeRewind', rewindHp: 0.15, specialAttackCooldown: 15000 },
        { hpThreshold: 0.25, bulletCount: 22, spreadAngle: 360, fireRate: 200, bulletSpeed: 360, specialAttack: 'timeEnd', timeStop: true, timeStopDuration: 1500, specialAttackCooldown: 8000 },
      ],
    },
  
} satisfies Record<string, EnemyConfig>;

/**
 * 数据段 GAME_CONFIG.ELITE_AFFIXES — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 精英词缀定义。 */
interface EliteAffixDefinition {
  id: string;
  name: string;
  icon: string;
  description: string;
  effects: Record<string, number>;
  visualEffect: string;
  color: string;
  [key: string]: unknown;
}
export const ELITE_AFFIXES = {

    berserk: { id: 'berserk', name: '狂暴', icon: '🔴', description: '攻击速度+50%，伤害+30%', effects: { attackSpeedMult: 0.5, damageMult: 0.3 }, visualEffect: 'redGlow', color: '#ff0000' },
    split: { id: 'split', name: '分裂', icon: '🔸', description: '死亡时分裂为2个小型敌人', effects: { splitOnDeath: 2 }, visualEffect: 'crackPattern', color: '#ffaa00' },
    shield: { id: 'shield', name: '护盾', icon: '🔵', description: '获得等同于50%最大生命的护盾', effects: { shieldPercent: 0.50 }, visualEffect: 'shieldBubble', color: '#4488ff' },
    teleport: { id: 'teleport', name: '瞬移', icon: '💜', description: '每5秒随机瞬移一次', effects: { teleportInterval: 5000 }, visualEffect: 'afterimage', color: '#aa44ff' },
    lifesteal: { id: 'lifesteal', name: '吸血', icon: '🩸', description: '造成伤害的20%转化为生命', effects: { lifestealPercent: 0.20 }, visualEffect: 'redTrail', color: '#cc0000' },
    plague: { id: 'plague', name: '瘟疫', icon: '☠️', description: '死亡时释放毒雾(半径150像素，10伤害/秒)', effects: { deathPlagueRadius: 150, deathPlagueDps: 10 }, visualEffect: 'greenCloud', color: '#55cc44' },
    reflect: { id: 'reflect', name: '反伤', icon: '🪞', description: '反弹15%受到的伤害', effects: { reflectPercent: 0.15 }, visualEffect: 'mirrorShield', color: '#aaccff' },
    giant: { id: 'giant', name: '巨大化', icon: '🔺', description: '体型x2，生命+100%，伤害+50%', effects: { sizeMult: 2.0, hpMult: 1.0, damageMult: 0.5 }, visualEffect: 'sizeIncrease', color: '#ff4444' },
    haste: { id: 'haste', name: '急速', icon: '💨', description: '移动速度+80%', effects: { speedMult: 0.80 }, visualEffect: 'speedLines', color: '#44ddff' },
    lava: { id: 'lava', name: '熔岩', icon: '🌋', description: '留下火焰路径(15伤害/秒，持续3秒)', effects: { lavaTrailDps: 15, lavaTrailDuration: 3000 }, visualEffect: 'fireTrail', color: '#ff6600' },
    frostAura: { id: 'frostAura', name: '冰冻光环', icon: '❄️', description: '周围150像素内玩家减速40%', effects: { auraRadius: 150, slowAmount: 0.40 }, visualEffect: 'frostField', color: '#88ddff' },
    thunderBody: { id: 'thunderBody', name: '雷电护体', icon: '⚡', description: '被击中时释放闪电(25伤害/弹射3次)', effects: { onHitLightningDamage: 25, chainCount: 3 }, visualEffect: 'electricField', color: '#ffff00' },
    multiShot: { id: 'multiShot', name: '多重射击', icon: '🎯', description: '攻击时额外发射2发子弹', effects: { extraBullets: 2 }, visualEffect: 'bulletRain', color: '#ff8800' },
    harden: { id: 'harden', name: '硬化', icon: '🪨', description: '受到伤害-40%，但移速-20%', effects: { damageReduction: 0.40, speedPenalty: 0.20 }, visualEffect: 'rockArmor', color: '#888888' },
    regen: { id: 'regen', name: '再生', icon: '💚', description: '每秒恢复3%最大生命', effects: { hpRegenPercent: 0.03 }, visualEffect: 'greenHeal', color: '#44ff44' },
  
} satisfies Record<string, EliteAffixDefinition>;

/**
 * 数据段 GAME_CONFIG.ELITE_AFFIX_CONFIG — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 精英词缀概率配置（配置驱动）。 */
interface EliteAffixSettings {
  enabled: boolean;
  baseChance: number;
  eliteOnly: boolean;
  waveStart: number;
  maxAffixes: number;
  pool: Array<{ id: string; name: string; color: string; weight: number; [key: string]: unknown }>;
  [key: string]: unknown;
}
export const ELITE_AFFIX_CONFIG = {

    enabled: true,
    baseChance: 0.3,
    eliteOnly: false,
    waveStart: 10,
    maxAffixes: 2,
    pool: [
      { id: 'berserker', name: '狂暴', color: '#ff4444', weight: 10 },
      { id: 'shield',    name: '护盾', color: '#4488ff', weight: 10 },
      { id: 'split',     name: '分裂', color: '#44ff44', weight: 8 },
      { id: 'lifesteal', name: '吸血', color: '#cc0000', weight: 8 },
      { id: 'teleport',  name: '传送', color: '#aa44ff', weight: 8 },
      { id: 'reflect',   name: '反射', color: '#aaccff', weight: 8 },
      { id: 'heal',      name: '治愈', color: '#44ff88', weight: 7 },
      { id: 'aura',      name: '光环', color: '#ff66ff', weight: 7 },
      // 保留原有扩展词缀
      { id: 'regen',   name: '再生', color: '#44ff88', weight: 6 },
      { id: 'fast',    name: '迅捷', color: '#ffff44', weight: 6 },
      { id: 'tank',    name: '坚韧', color: '#8844ff', weight: 6 },
      { id: 'volatile', name: '易爆', color: '#ff8800', weight: 5 },
      { id: 'ghost',   name: '幽灵', color: '#88ffff', weight: 5 },
    ],
  
} satisfies EliteAffixSettings;

/**
 * 数据段 GAME_CONFIG.BOSSES — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** Boss 阶段（BOSSES 表专用，含阶段名与弹幕模式）。 */
interface BossPhase extends BossPhaseConfig {
  name?: string;
  bulletPattern?: string;
  bulletDamage?: number;
}

/** Boss 配置。 */
interface BossConfig {
  id: string;
  name: string;
  icon: string;
  color: string;
  size: number;
  baseHp: number;
  baseDamage: number;
  baseSpeed: number;
  score: number;
  xp: number;
  phases: BossPhase[];
  dropGuaranteed?: string[];
  [key: string]: unknown;
}
export const BOSSES = {

    boss_tank: { id: 'boss_tank', name: '钢铁巨兽', icon: '🤖', color: '#8888cc', size: 55, baseHp: 5000, baseDamage: 25, baseSpeed: 20, score: 5000, xp: 500,
      phases: [
        { name: '第一阶段', hpThreshold: 1.0, bulletPattern: 'circle', bulletCount: 8, spreadAngle: 360, fireRate: 800, bulletSpeed: 200, bulletDamage: 12, specialAttack: 'charge', chargeInterval: 10000, chargeDamage: 40 },
        { name: '第二阶段', hpThreshold: 0.66, bulletPattern: 'circle', bulletCount: 12, spreadAngle: 360, fireRate: 500, bulletSpeed: 250, bulletDamage: 15, shieldCount: 3, shieldHpEach: 200 },
        { name: '最终阶段', hpThreshold: 0.33, bulletPattern: 'circle', bulletCount: 16, spreadAngle: 360, fireRate: 400, bulletSpeed: 280, bulletDamage: 18, enrage: true, enrageSpeedMult: 1.5 },
      ], dropGuaranteed: ['weaponCrate'] },
    boss_summoner: { id: 'boss_summoner', name: '召唤之主', icon: '🧙', color: '#aa44ff', size: 50, baseHp: 6000, baseDamage: 35, baseSpeed: 25, score: 7500, xp: 650,
      phases: [
        { name: '召唤阶段', hpThreshold: 1.0, bulletPattern: 'circle', bulletCount: 6, spreadAngle: 360, fireRate: 800, bulletSpeed: 200, bulletDamage: 12, summonInterval: 3000, summonType: 'small', summonCount: 3 },
        { name: '狂暴召唤', hpThreshold: 0.5, bulletPattern: 'circle', bulletCount: 10, spreadAngle: 360, fireRate: 600, bulletSpeed: 240, bulletDamage: 15, summonInterval: 2000, summonType: 'fastSmall', summonCount: 4 },
      ], dropGuaranteed: ['fusionCore'] },
    boss_dragon: { id: 'boss_dragon', name: '龙王', icon: '🐉', color: '#ff6600', size: 60, baseHp: 10000, baseDamage: 45, baseSpeed: 35, score: 10000, xp: 800,
      phases: [
        { name: '吐息阶段', hpThreshold: 1.0, bulletPattern: 'cone', bulletCount: 10, spreadAngle: 45, fireRate: 500, bulletSpeed: 240, bulletDamage: 18, specialAttack: 'fireBreath', breathDuration: 3000, breathDamage: 25 },
        { name: '俯冲阶段', hpThreshold: 0.6, bulletPattern: 'cone', bulletCount: 15, spreadAngle: 60, fireRate: 400, bulletSpeed: 280, bulletDamage: 22, specialAttack: 'diveBomb', diveInterval: 8000, diveDamage: 60 },
        { name: '狂怒阶段', hpThreshold: 0.3, bulletPattern: 'cone', bulletCount: 20, spreadAngle: 90, fireRate: 300, bulletSpeed: 320, bulletDamage: 25, specialAttack: 'meteorRain', meteorCount: 8, meteorDamage: 40 },
      ], dropGuaranteed: ['weaponCrate', 'fusionCore'] },
    boss_phantom: { id: 'boss_phantom', name: '幽灵领主', icon: '👻', color: '#88ffff', size: 45, baseHp: 8000, baseDamage: 35, baseSpeed: 50, score: 12000, xp: 900,
      phases: [
        { name: '潜行阶段', hpThreshold: 1.0, bulletPattern: 'circle', bulletCount: 8, spreadAngle: 360, fireRate: 600, bulletSpeed: 280, bulletDamage: 20, specialAttack: 'stealth', stealthDuration: 2000, stealthCooldown: 8000 },
        { name: '追击阶段', hpThreshold: 0.7, bulletPattern: 'circle', bulletCount: 12, spreadAngle: 360, fireRate: 300, bulletSpeed: 320, bulletDamage: 22, specialAttack: 'teleportStrike', teleportCooldown: 3000, strikeDamage: 45 },
        { name: '虚无阶段', hpThreshold: 0.4, bulletPattern: 'circle', bulletCount: 16, spreadAngle: 360, fireRate: 200, bulletSpeed: 360, bulletDamage: 25, invulnerableInterval: 10000, invulnerableDuration: 2000 },
      ], dropGuaranteed: ['weaponCrate', 'fusionCore', 'overloadCore'] },
    boss_void: { id: 'boss_void', name: '虚空领主', icon: '🕳️', color: '#220044', size: 70, baseHp: 15000, baseDamage: 50, baseSpeed: 30, score: 20000, xp: 1200,
      phases: [
        { name: '虚空侵蚀', hpThreshold: 1.0, bulletPattern: 'spiral', bulletCount: 6, spreadAngle: 60, fireRate: 400, bulletSpeed: 250, bulletDamage: 20, specialAttack: 'voidZone', zoneRadius: 200, zoneDamage: 15, zoneDuration: 5000 },
        { name: '空间撕裂', hpThreshold: 0.66, bulletPattern: 'spiral', bulletCount: 10, spreadAngle: 60, fireRate: 300, bulletSpeed: 300, bulletDamage: 25, specialAttack: 'riftSlash', riftCount: 3, riftDamage: 40, riftDuration: 3000 },
        { name: '黑洞坍缩', hpThreshold: 0.33, bulletPattern: 'spiral', bulletCount: 14, spreadAngle: 60, fireRate: 200, bulletSpeed: 350, bulletDamage: 30, specialAttack: 'blackHoleCollapse', pullForce: 150, explosionDamage: 100, explosionRadius: 300 },
        { name: '终焉', hpThreshold: 0.1, bulletPattern: 'chaos', bulletCount: 20, spreadAngle: 360, fireRate: 150, bulletSpeed: 400, bulletDamage: 35, enrage: true, enrageSpeedMult: 1.8 },
      ], dropGuaranteed: ['weaponCrate', 'fusionCore', 'overloadCore', 'timeCrystal'] },
    boss_steelColossus: { id: 'boss_steelColossus', name: '钢铁巨像', icon: '🦾', color: '#666688', size: 70, baseHp: 10000, baseDamage: 45, baseSpeed: 15, score: 12000, xp: 900,
      phases: [
        { name: '重锤阶段', hpThreshold: 1.0, bulletPattern: 'cone', bulletCount: 10, spreadAngle: 180, fireRate: 900, bulletSpeed: 200, bulletDamage: 20, specialAttack: 'groundSlam', shockwaveRadius: 180, shockwaveDamage: 30 },
        { name: '导弹齐射', hpThreshold: 0.6, bulletPattern: 'circle', bulletCount: 16, spreadAngle: 360, fireRate: 500, bulletSpeed: 260, bulletDamage: 22, specialAttack: 'missileBarrage', missileTracking: true, missileCount: 6 },
        { name: '钢铁风暴', hpThreshold: 0.3, bulletPattern: 'circle', bulletCount: 24, spreadAngle: 360, fireRate: 300, bulletSpeed: 340, bulletDamage: 28, enrage: true, enrageSpeedMult: 1.3, armorUp: true, damageReduction: 0.5 },
      ], dropGuaranteed: ['weaponCrate', 'fusionCore'] },
    boss_shadowAssassin: { id: 'boss_shadowAssassin', name: '暗影刺客', icon: '🗡️', color: '#333355', size: 42, baseHp: 6500, baseDamage: 50, baseSpeed: 55, score: 11000, xp: 850,
      phases: [
        { name: '潜行阶段', hpThreshold: 1.0, bulletPattern: 'cone', bulletCount: 6, spreadAngle: 45, fireRate: 600, bulletSpeed: 350, bulletDamage: 25, specialAttack: 'stealth', stealthDuration: 2000, backstabDamage: 80 },
        { name: '影分身', hpThreshold: 0.5, bulletPattern: 'circle', bulletCount: 10, spreadAngle: 360, fireRate: 400, bulletSpeed: 300, bulletDamage: 22, specialAttack: 'shadowClone', cloneCount: 2, cloneHp: 1000, teleportCooldown: 2000 },
        { name: '暗影乱舞', hpThreshold: 0.25, bulletPattern: 'circle', bulletCount: 16, spreadAngle: 360, fireRate: 200, bulletSpeed: 380, bulletDamage: 28, specialAttack: 'shadowFrenzy', multiTeleport: true, teleportCount: 3 },
      ], dropGuaranteed: ['weaponCrate', 'fusionCore', 'overloadCore'] },
    boss_elementLord: { id: 'boss_elementLord', name: '元素领主', icon: '🌀', color: '#cc44ff', size: 55, baseHp: 8500, baseDamage: 35, baseSpeed: 30, score: 13000, xp: 950,
      phases: [
        { name: '烈焰形态', hpThreshold: 1.0, bulletPattern: 'circle', bulletCount: 12, spreadAngle: 360, fireRate: 500, bulletSpeed: 280, bulletDamage: 18, specialAttack: 'fireElement', element: 'fire', burnDamage: 12, burnDuration: 2500 },
        { name: '寒冰形态', hpThreshold: 0.5, bulletPattern: 'circle', bulletCount: 14, spreadAngle: 360, fireRate: 450, bulletSpeed: 250, bulletDamage: 20, specialAttack: 'iceElement', element: 'ice', freezeChance: 0.25, slowAmount: 0.6 },
        { name: '雷霆形态', hpThreshold: 0.25, bulletPattern: 'circle', bulletCount: 18, spreadAngle: 360, fireRate: 300, bulletSpeed: 340, bulletDamage: 25, specialAttack: 'thunderElement', element: 'thunder', chainLightning: true, chainCount: 5 },
      ], dropGuaranteed: ['weaponCrate', 'fusionCore', 'overloadCore'] },
    boss_hiveMother: { id: 'boss_hiveMother', name: '虫巢母体', icon: '🐛', color: '#668833', size: 60, baseHp: 9000, baseDamage: 20, baseSpeed: 18, score: 11500, xp: 880,
      phases: [
        { name: '虫群召唤', hpThreshold: 1.0, bulletPattern: 'circle', bulletCount: 8, spreadAngle: 360, fireRate: 700, bulletSpeed: 180, bulletDamage: 12, specialAttack: 'swarmSummon', summonType: 'swarm', summonCount: 5, summonInterval: 3000 },
        { name: '毒雾弥漫', hpThreshold: 0.5, bulletPattern: 'circle', bulletCount: 12, spreadAngle: 360, fireRate: 500, bulletSpeed: 200, bulletDamage: 15, specialAttack: 'toxicFog', poisonRadius: 220, poisonDamage: 15, spawnMinions: true },
        { name: '虫巢爆发', hpThreshold: 0.25, bulletPattern: 'circle', bulletCount: 20, spreadAngle: 360, fireRate: 300, bulletSpeed: 260, bulletDamage: 20, specialAttack: 'hiveExplosion', eggCount: 4, eggHp: 800, eggSpawnType: 'elite' },
      ], dropGuaranteed: ['weaponCrate', 'fusionCore'] },
    boss_timeLord: { id: 'boss_timeLord', name: '时间领主', icon: '⏳', color: '#ffcc00', size: 50, baseHp: 7500, baseDamage: 30, baseSpeed: 35, score: 14000, xp: 1000,
      phases: [
        { name: '时间扭曲', hpThreshold: 1.0, bulletPattern: 'circle', bulletCount: 10, spreadAngle: 360, fireRate: 600, bulletSpeed: 240, bulletDamage: 15, specialAttack: 'timeWarp', slowField: true, slowRadius: 200, slowAmount: 0.5, slowDuration: 3000 },
        { name: '时间倒流', hpThreshold: 0.5, bulletPattern: 'circle', bulletCount: 14, spreadAngle: 360, fireRate: 400, bulletSpeed: 300, bulletDamage: 20, specialAttack: 'timeRewind', rewindHp: 0.15, rewindCooldown: 15000, teleportCooldown: 2500 },
        { name: '时间终结', hpThreshold: 0.25, bulletPattern: 'circle', bulletCount: 22, spreadAngle: 360, fireRate: 200, bulletSpeed: 360, bulletDamage: 28, specialAttack: 'timeEnd', timeStop: true, timeStopDuration: 1500, timeStopCooldown: 8000 },
      ], dropGuaranteed: ['weaponCrate', 'fusionCore', 'overloadCore', 'timeCrystal'] },
  
} satisfies Record<string, BossConfig>;

/**
 * 数据段 GAME_CONFIG.ENEMY_SCALING — 机械迁移自 src/legacy/config.js(值零改动)。
 * 注意: 以下函数字段属运行时逻辑, 留在 src/legacy/config.js(未迁移):
 *   - ENEMY_SCALING.calcHp
 *   - ENEMY_SCALING.calcDamage
 *   - ENEMY_SCALING.calcSpeed
 *   - ENEMY_SCALING.calcXp
 *   - ENEMY_SCALING.calcScore
 */
/**
 * 敌人缩放配置。
 * 注意: calcHp/calcDamage/calcSpeed/calcXp/calcScore 为运行时函数, 留在 src/legacy/config.js。
 */
interface EnemyScalingConfig {
  hpGrowthRate: number;
  damageGrowthRate: number;
  speedGrowthRate: number;
  xpGrowthRate: number;
  scoreGrowthRate: number;
  [key: string]: unknown;
}
export const ENEMY_SCALING = {
  "hpGrowthRate": 0.06,
  "damageGrowthRate": 0.04,
  "speedGrowthRate": 0.01,
  "xpGrowthRate": 0.02,
  "scoreGrowthRate": 0.03
} satisfies EnemyScalingConfig;
