/**
 * 数据段 GAME_CONFIG.WAVES — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 生成模板。 */
interface SpawnTemplateConfig {
  enemy: string;
  count: number;
  spacing: number;
  pattern: string;
  [key: string]: unknown;
}

/** 难度分组的生成编队。 */
interface SpawnGroupConfig {
  minDifficulty: number;
  templates: SpawnTemplateConfig[];
  [key: string]: unknown;
}

/** 波次定义（分数 + 时间程序化生成 + 敌人池）。 */
interface WavesConfig {
  spawnRules: {
    baseInterval: number;
    minInterval: number;
    maxEnemiesOnScreen: number;
    maxEnemiesOnScreenMobile: number;
    groups: SpawnGroupConfig[];
    [key: string]: unknown;
  };
  bossTriggers: number[];
  enemyPool: Record<string, { weight: number; minWave: number }>;
  compositionDefault: Array<{ type: string; weight: number; minWave?: number }>;
  entryEdges: string[];
  spawnCountBase: number;
  spawnCountPerWave: number;
  spawnCountVariance: number;
  [key: string]: unknown;
}
export const WAVES = {

    // 波次基于分数 + 时间程序化生成
    // 此定义模板与缩放规则
    spawnRules: {
      baseInterval: 4500,
      minInterval: 800,
      maxEnemiesOnScreen: 15,
      maxEnemiesOnScreenMobile: 8,
      groups: [
        // 难度 0(开始): 仅小型敌人
        { minDifficulty: 0, templates: [
          { enemy: 'small', count: 2, spacing: 80, pattern: 'line' },
        ]},
        // 难度 1: 小型 + 快速 + 障碍几率
        { minDifficulty: 1, templates: [
          { enemy: 'small', count: 3, spacing: 70, pattern: 'v' },
          { enemy: 'fastSmall', count: 2, spacing: 80, pattern: 'random' },
          { enemy: 'obstacle', count: 1, spacing: 60, pattern: 'random' },
        ]},
        // 难度 2: 中型 + 新类型 + 障碍
        { minDifficulty: 2, templates: [
          { enemy: 'small', count: 4, spacing: 60, pattern: 'circle' },
          { enemy: 'fastSmall', count: 3, spacing: 60, pattern: 'random' },
          { enemy: 'medium', count: 1, spacing: 80, pattern: 'line' },
          { enemy: 'weaver', count: 1, spacing: 70, pattern: 'wave' },
          { enemy: 'obstacle', count: 2, spacing: 70, pattern: 'random' },
        ]},
        // 难度 3: 精英 + 更多种类 + 障碍
        { minDifficulty: 3, templates: [
          { enemy: 'small', count: 5, spacing: 50, pattern: 'wave' },
          { enemy: 'medium', count: 2, spacing: 70, pattern: 'v' },
          { enemy: 'elite', count: 1, spacing: 0, pattern: 'single' },
          { enemy: 'sniper', count: 1, spacing: 100, pattern: 'line' },
          { enemy: 'charger', count: 1, spacing: 90, pattern: 'random' },
          { enemy: 'obstacle', count: 2, spacing: 80, pattern: 'random' },
        ]},
        // 难度 4+: 重型 + 所有类型
        { minDifficulty: 4, templates: [
          { enemy: 'small', count: 10, spacing: 35, pattern: 'random' },
          { enemy: 'medium', count: 5, spacing: 60, pattern: 'circle' },
          { enemy: 'elite', count: 2, spacing: 120, pattern: 'line' },
          { enemy: 'sniper', count: 3, spacing: 80, pattern: 'random' },
          { enemy: 'obstacle', count: 2, spacing: 100, pattern: 'random' },
          { enemy: 'sniperElite', count: 2, spacing: 120, pattern: 'line' },
          { enemy: 'spawner', count: 2, spacing: 130, pattern: 'random' },
          { enemy: 'tank', count: 1, spacing: 0, pattern: 'single' },
          { enemy: 'shielder', count: 3, spacing: 70, pattern: 'v' },
        ]},
        // 难度 5+: 极端
        { minDifficulty: 5, templates: [
          { enemy: 'elite', count: 4, spacing: 120, pattern: 'circle' },
          { enemy: 'sniperElite', count: 3, spacing: 100, pattern: 'line' },
          { enemy: 'tank', count: 2, spacing: 150, pattern: 'line' },
          { enemy: 'spawner', count: 3, spacing: 120, pattern: 'random' },
          { enemy: 'charger', count: 4, spacing: 80, pattern: 'random' },
          { enemy: 'kamikaze', count: 6, spacing: 50, pattern: 'random' },
        ]},
      ],
    },
    bossTriggers: [5000, 25000, 50000, 80000, 120000, 170000, 230000, 300000],

    // ============ 敌人池(随机生成系统) ============
    // 每个敌人具有: weight(越高越可能), minWave(最早出现的波次)
    // 系统根据权重从池中随机选择敌人
    enemyPool: {
      // 基础敌人(自第 1 波起可用)
      small:      { weight: 40, minWave: 1 },
      fastSmall:  { weight: 25, minWave: 1 },
      // 中型敌人(第 3 波+)
      medium:     { weight: 20, minWave: 3 },
      obstacle:   { weight: 10, minWave: 2 },
      // 高级敌人(第 5 波+)
      splitter:   { weight: 15, minWave: 5 },
      shielder:   { weight: 12, minWave: 5 },
      charger:    { weight: 12, minWave: 5 },
      weaver:     { weight: 10, minWave: 6 },
      teleporter: { weight: 8, minWave: 7 },
      // 精英敌人(第 8 波+)
      elite:      { weight: 10, minWave: 8 },
      sniper:     { weight: 10, minWave: 8 },
      // 重型敌人(第 12 波+)
      tank:       { weight: 8, minWave: 12 },
      sniperElite:{ weight: 6, minWave: 12 },
      spawner:    { weight: 5, minWave: 12 },
      // 极端敌人(第 15 波+)
      kamikaze:   { weight: 8, minWave: 15 },
      // 支援敌人(第 10 波+)
      healer:     { weight: 6, minWave: 10 },
      // 危险敌人(第 18 波+)
      timeBomb:   { weight: 7, minWave: 18 },
    },

    // ============ 多怪种波次生成默认组成 (T27) ============
    // 每波生成时按权重混合 2-3 种敌人类型(替换"每波单一种"逻辑)。
    // 条目使用 config.js ENEMIES 中已存在的敌人 id; minWave 控制解锁波次。
    // 优先取 WAVES.compositions[waveNumber](每波配置, 可扩展), 否则用本默认。
    compositionDefault: [
      { type: 'small', weight: 5, minWave: 1 },
      { type: 'fastSmall', weight: 3, minWave: 1 },
      { type: 'medium', weight: 2, minWave: 3 },
      { type: 'tank', weight: 2, minWave: 12 },
    ],

    // ============ 敌人入场边缘 (T27) ============
    // top(上方进入向下, 原行为)、topLeft/topRight(屏幕外左上/右上角斜向入场,
    // 速度矢量指向竞技场中心附近)、left(左进右向)、right(右进左向)
    entryEdges: ['top', 'topLeft', 'topRight', 'left', 'right'],

    // 每波生成数量: 基础 + 波次 × 乘数,带随机波动
    spawnCountBase: 5,
    spawnCountPerWave: 1.5,
    spawnCountVariance: 0.3, // ±30% random variance
  
} satisfies WavesConfig;

/**
 * 数据段 GAME_CONFIG.WAVE_TYPES — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 特殊波次类型。 */
interface WaveTypeConfig {
  id: string;
  name: string;
  color: string;
  description: string;
  duration: number;
  spawnIntervalMult: number;
  mods: Record<string, number>;
  [key: string]: unknown;
}

/** 特殊波次配置。 */
interface WaveTypesConfig {
  enabled: boolean;
  firstWave: number;
  interval: number;
  chance: number;
  types: Record<string, WaveTypeConfig>;
  [key: string]: unknown;
}
export const WAVE_TYPES = {

    enabled: true,
    firstWave: 6,   // 最早可触发的波次
    interval: 6,    // 每隔 interval 波评估一次(按 firstWave 对齐)
    chance: 0.5,    // 可触发波中的出现概率
    types: {
      survival: {
        id: 'survival', name: '生存波', color: '#44ff88',
        description: '限时 30 秒撑住,敌人只增不减',
        duration: 30000,
        spawnIntervalMult: 0.6,  // 生成间隔缩短 40%,持续补充
        mods: { hpMult: 1.25 },
      },
      bulletHell: {
        id: 'bulletHell', name: '弹幕地狱', color: '#ff66aa',
        description: '高密度弹幕,敌人血少',
        duration: 25000,
        spawnIntervalMult: 0.75,
        mods: { hpMult: 0.7, bulletCountMult: 2.2, bulletSpeedMult: 1.2 },
      },
      swift: {
        id: 'swift', name: '快速波', color: '#66ddff',
        description: '敌人高速低血,密集生成',
        duration: 20000,
        spawnIntervalMult: 0.4,
        mods: { hpMult: 0.6, speedMult: 1.5 },
      },
    },
  
} satisfies WaveTypesConfig;
