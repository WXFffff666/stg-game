/**
 * 数据段 GAME_CONFIG.UPGRADES — 机械迁移自 src/legacy/config.js(值零改动)。
 * 注意: 以下函数字段属运行时逻辑, 留在 src/legacy/config.js(未迁移):
 *   - UPGRADES.attackPower.effectDesc
 *   - UPGRADES.attackPower.statMod
 *   - UPGRADES.maxHp.effectDesc
 *   - UPGRADES.maxHp.statMod
 *   - UPGRADES.moveSpeed.effectDesc
 *   - UPGRADES.moveSpeed.statMod
 *   - UPGRADES.initialWeapon.effectDesc
 *   - UPGRADES.xpMultiplier.effectDesc
 *   - UPGRADES.dropRate.effectDesc
 *   - UPGRADES.costFormula
 */
/**
 * 升级（永久成长）。
 * 注意: 各条目 effectDesc/statMod 及顶层 costFormula 为运行时函数, 留在 src/legacy/config.js。
 */
interface UpgradeConfig {
  id: string;
  name: string;
  icon: string;
  description: string;
  maxLevel: number;
  [key: string]: unknown;
}
export const UPGRADES = {
  "attackPower": {
    "id": "attackPower",
    "name": "攻击强化",
    "icon": "⚔️",
    "description": "永久提升攻击力",
    "maxLevel": 10
  },
  "maxHp": {
    "id": "maxHp",
    "name": "生命强化",
    "icon": "❤️",
    "description": "永久提升最大生命值",
    "maxLevel": 10
  },
  "moveSpeed": {
    "id": "moveSpeed",
    "name": "移速强化",
    "icon": "💨",
    "description": "永久提升移动速度",
    "maxLevel": 10
  },
  "initialWeapon": {
    "id": "initialWeapon",
    "name": "初始武器等级",
    "icon": "🔫",
    "description": "提升游戏开始时的武器等级",
    "maxLevel": 3
  },
  "xpMultiplier": {
    "id": "xpMultiplier",
    "name": "经验加成",
    "icon": "📈",
    "description": "永久提升获得的经验值",
    "maxLevel": 10
  },
  "dropRate": {
    "id": "dropRate",
    "name": "掉落加成",
    "icon": "💎",
    "description": "永久提升道具掉落率",
    "maxLevel": 10
  }
} satisfies Record<string, UpgradeConfig>;

/**
 * 数据段 GAME_CONFIG.CHARACTERS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 角色配置。 */
interface CharacterConfig {
  id: string;
  name: string;
  icon: string;
  description: string;
  unlockCondition: string;
  baseStats: Record<string, number>;
  color: string;
  trailColor: string;
  [key: string]: unknown;
}
export const CHARACTERS = {

    vanguard: {
      id: 'vanguard', name: '先锋战机', icon: '🚀',
      description: '均衡型战机，攻击+15%',
      unlockCondition: 'default',
      baseStats: { attack: 1.15, hp: 1.0, speed: 1.0, critRate: 0.05, critMult: 1.5 },
      color: '#44ddff', trailColor: '#22aacc',
    },
    fortress: {
      id: 'fortress', name: '铁壁战机', icon: '🛡️',
      description: '防御型战机，生命+30%',
      unlockCondition: 'kill_500',
      baseStats: { attack: 1.0, hp: 1.3, speed: 0.95, critRate: 0.05, critMult: 1.5 },
      color: '#ff8844', trailColor: '#cc6622',
    },
    agile: {
      id: 'agile', name: '灵动战机', icon: '💨',
      description: '速度型战机，移速+20%',
      unlockCondition: 'defeat_boss',
      baseStats: { attack: 0.95, hp: 0.9, speed: 1.2, critRate: 0.08, critMult: 1.5 },
      color: '#88ff88', trailColor: '#44cc44',
    },
  
} satisfies Record<string, CharacterConfig>;

/**
 * 数据段 GAME_CONFIG.ACHIEVEMENTS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 成就条目。 */
interface AchievementConfig {
  id: string;
  name: string;
  description: string;
  icon: string;
  condition: Record<string, unknown>;
  reward: Record<string, number>;
  [key: string]: unknown;
}
export const ACHIEVEMENTS = [

    { id: 'firstKill', name: '初次战斗', description: '击杀第1个敌人', icon: '⚔️', condition: { type: 'kills', value: 1 }, reward: { starCoins: 10 } },
    { id: 'kill100', name: '百人斩', description: '单局击杀100个敌人', icon: '💯', condition: { type: 'kills', value: 100 }, reward: { starCoins: 50 } },
    { id: 'kill500', name: '修罗场', description: '单局击杀500个敌人', icon: '🔥', condition: { type: 'kills', value: 500 }, reward: { starCoins: 150 } },
    { id: 'kill1000', name: '千人斩', description: '单局击杀1000个敌人', icon: '💀', condition: { type: 'kills', value: 1000 }, reward: { starCoins: 300 } },
    { id: 'survive5', name: '生存新手', description: '存活5分钟', icon: '⏱️', condition: { type: 'survive', value: 300 }, reward: { starCoins: 20 } },
    { id: 'survive10', name: '老兵', description: '存活10分钟', icon: '🕐', condition: { type: 'survive', value: 600 }, reward: { starCoins: 80 } },
    { id: 'survive20', name: '不死传说', description: '存活20分钟', icon: '🕑', condition: { type: 'survive', value: 1200 }, reward: { starCoins: 200 } },
    { id: 'firstBoss', name: '首领猎手', description: '首次击败首领', icon: '👹', condition: { type: 'bossKills', value: 1 }, reward: { starCoins: 100 } },
    { id: 'bossSlayer', name: '首领屠杀者', description: '击败所有5种首领', icon: '👑', condition: { type: 'uniqueBossKills', value: 5 }, reward: { starCoins: 500 } },
    { id: 'firstElite', name: '精英猎人', description: '首次击杀精英怪', icon: '⭐', condition: { type: 'eliteKills', value: 1 }, reward: { starCoins: 30 } },
    { id: 'eliteHunter', name: '精英屠杀者', description: '累计击杀50个精英怪', icon: '🌟', condition: { type: 'eliteKills', value: 50 }, reward: { starCoins: 200 } },
    { id: 'firstFusion', name: '初次融合', description: '首次触发武器融合', icon: '🔮', condition: { type: 'fusions', value: 1 }, reward: { starCoins: 50 } },
    { id: 'fusionMaster', name: '融合大师', description: '触发5次武器融合', icon: '✨', condition: { type: 'fusions', value: 5 }, reward: { starCoins: 200 } },
    { id: 'maxWeapon', name: '武器精通', description: '持有1把满级(5级)武器', icon: '🔫', condition: { type: 'maxLevelWeapons', value: 1 }, reward: { starCoins: 40 } },
    { id: 'weaponCollector', name: '军火库', description: '同时持有5把满级武器', icon: '🎯', condition: { type: 'maxLevelWeapons', value: 5 }, reward: { starCoins: 300 } },
    { id: 'allFactions', name: '全流派大师', description: '使用每种流派各通关1次', icon: '🏆', condition: { type: 'uniqueFactionWins', value: 20 }, reward: { starCoins: 1000 } },
    { id: 'noHit5min', name: '完美闪避', description: '连续5分钟不受伤害', icon: '🛡️', condition: { type: 'noHitStreak', value: 300 }, reward: { starCoins: 150 } },
    { id: 'combo100', name: '连击达人', description: '连击数达到100', icon: '💥', condition: { type: 'maxCombo', value: 100 }, reward: { starCoins: 80 } },
    { id: 'score100k', name: '得分王', description: '单局得分达到100000', icon: '🏅', condition: { type: 'score', value: 100000 }, reward: { starCoins: 200 } },
    { id: 'speedrunner', name: '速通达人', description: '15分钟内击败首领', icon: '⚡', condition: { type: 'bossKillTime', value: 900 }, reward: { starCoins: 300 } },
  
] satisfies AchievementConfig[];

/**
 * 数据段 GAME_CONFIG.RARITY_WEIGHTS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 稀有度权重（随机选择）。 */
interface RarityWeightsConfig {
  common: number;
  uncommon: number;
  rare: number;
  epic: number;
  legendary: number;
  [key: string]: unknown;
}
export const RARITY_WEIGHTS = {

  common: 45,
  uncommon: 30,
  rare: 15,
  epic: 7,
  legendary: 3,

} satisfies RarityWeightsConfig;
