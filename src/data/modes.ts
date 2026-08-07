/**
 * 数据段 GAME_CONFIG.CHALLENGES — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 挑战模式条目。 */
interface ChallengeConfig {
  id: string;
  name: string;
  desc: string;
  icon: string;
  rules: Record<string, unknown>;
  reward?: number;
  [key: string]: unknown;
}
export const CHALLENGES = [

    { id: 'ch_no_weapons', name: '赤手空拳', icon: '✊', desc: '游戏开始时无武器', rules: { weaponSlots: 0 }, reward: 50 },
    { id: 'ch_glass_cannon', name: '玻璃大炮', icon: '💔', desc: '生命减半，攻击力3倍', rules: { hpMultiplier: 0.5, attackMultiplier: 3.0 }, reward: 40 },
    { id: 'ch_pacifist', name: '和平主义', icon: '☮️', desc: '攻击力-80%，移速+60%', rules: { attackMultiplier: 0.2, speedMultiplier: 1.6 }, reward: 35 },
    { id: 'ch_slow_motion', name: '慢动作', icon: '🐌', desc: '游戏速度-40%，经验+50%', rules: { timeScale: 0.6, xpMultiplier: 1.5 }, reward: 30 },
    { id: 'ch_speedrun', name: '速通', icon: '⚡', desc: '游戏速度+40%，敌人生命-30%', rules: { timeScale: 1.4, enemyHpMultiplier: 0.7 }, reward: 35 },
    { id: 'ch_magnet_only', name: '磁力大师', icon: '🧲', desc: '攻击力-40%', rules: { attackMultiplier: 0.6 }, reward: 25 },
    { id: 'ch_double_trouble', name: '双重麻烦', icon: '👥', desc: '敌人生成数量翻倍，掉落翻倍', rules: { enemyCountMultiplier: 2.0, dropRateMultiplier: 2.0 }, reward: 45 },
    { id: 'ch_fragile', name: '脆弱', icon: '💧', desc: '护甲归零，每3秒自动回血5%', rules: { defense: 0, regenPerSec: 0.0167 }, reward: 30 },
    // D3/G5: 新挑战模式
    { id: 'one_weapon', name: '单武器大师', desc: '仅1个武器槽', icon: '🗡️', rules: { maxWeaponSlots: 1, skillEffectBonus: 0.5 } },
    { id: 'pacifist', name: '和平主义者', desc: '不能射击', icon: '☮️', rules: { noWeapons: true, passiveDamageBonus: 3.0 } },
    { id: 'glass_cannon', name: '玻璃大炮', desc: '50%生命,200%伤害', icon: '💥', rules: { hpMult: 0.5, damageMult: 2.0 } },
    { id: 'bullet_hell', name: '弹幕地狱', desc: '3倍子弹', icon: '🔥', rules: { enemyBulletMult: 3.0, playerSpeedMult: 2.0 } },
    { id: 'chaos', name: '混沌模式', desc: '每60秒随机更换', icon: '🌀', rules: { randomizeEvery: 60 } },
  
] satisfies ChallengeConfig[];

/**
 * 数据段 GAME_CONFIG.ENDLESS_MODE — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 无尽模式配置。 */
interface EndlessModeConfig {
  postWave30DiffScale: number;
  regenChance: number;
  volatileChance: number;
  regenAmount: number;
  [key: string]: unknown;
}
export const ENDLESS_MODE = {

    postWave30DiffScale: 1.1,   // 每波难度×1.1
    regenChance: 0.03,          // 敌人3%概率再生
    volatileChance: 0.03,       // 敌人3%概率易爆
    regenAmount: 0.15,          // 再生回复15%HP
  
} satisfies EndlessModeConfig;

/**
 * 数据段 GAME_CONFIG.DIFFICULTY_MODES — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 难度模式条目。 */
interface DifficultyModeConfig {
  id: string;
  name: string;
  icon: string;
  color: string;
  description: string;
  multipliers: Record<string, number>;
  [key: string]: unknown;
}
export const DIFFICULTY_MODES = {

    normal: {
      id: 'normal', name: '普通', icon: '🟢', color: '#44ff44',
      description: '标准难度，适合新手',
      multipliers: { enemyHp: 1.0, enemyDamage: 1.0, dropRate: 1.0, xpGain: 1.0, spawnRate: 1.0, bossHp: 1.0 },
    },
    hard: {
      id: 'hard', name: '困难', icon: '🟡', color: '#ffaa00',
      description: '敌人强化50%，掉落提升20%',
      multipliers: { enemyHp: 1.5, enemyDamage: 1.5, dropRate: 1.2, xpGain: 1.3, spawnRate: 1.3, bossHp: 1.8 },
    },
    hell: {
      id: 'hell', name: '地狱', icon: '🔴', color: '#ff0000',
      description: '敌人强化150%，首领强化200%，掉落翻倍',
      multipliers: { enemyHp: 2.5, enemyDamage: 2.5, dropRate: 2.0, xpGain: 2.0, spawnRate: 1.8, bossHp: 3.0 },
    },
  
} satisfies Record<string, DifficultyModeConfig>;

/**
 * 数据段 GAME_CONFIG.DIFFICULTY — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 难度（3 级）数值。 */
interface DifficultyConfig {
  id: string;
  name: string;
  icon: string;
  description: string;
  enemyHpMult: number;
  enemyDamageMult: number;
  spawnRateMult: number;
  xpMult: number;
  dropRateMult: number;
  scoreMult: number;
  bossHpMult: number;
  eliteChance: number;
  [key: string]: unknown;
}
export const DIFFICULTY = {

    normal: {
      id: 'normal', name: '普通', icon: '⭐',
      description: '标准难度，适合新手',
      enemyHpMult: 1.0, enemyDamageMult: 1.0, spawnRateMult: 1.0,
      xpMult: 1.0, dropRateMult: 1.0, scoreMult: 1.0,
      bossHpMult: 1.0, eliteChance: 0.05,
    },
    hard: {
      id: 'hard', name: '困难', icon: '⭐⭐',
      description: '敌人血量×1.5，伤害×1.3，刷新率×1.2',
      enemyHpMult: 1.5, enemyDamageMult: 1.3, spawnRateMult: 1.2,
      xpMult: 1.3, dropRateMult: 1.1, scoreMult: 1.5,
      bossHpMult: 1.5, eliteChance: 0.10,
    },
    hell: {
      id: 'hell', name: '地狱', icon: '⭐⭐⭐',
      description: '敌人血量×2.5，伤害×2.0，刷新率×1.5',
      enemyHpMult: 2.5, enemyDamageMult: 2.0, spawnRateMult: 1.5,
      xpMult: 1.8, dropRateMult: 1.3, scoreMult: 2.5,
      bossHpMult: 2.5, eliteChance: 0.20,
    },
  
} satisfies Record<string, DifficultyConfig>;
