/**
 * 数据段 GAME_CONFIG.SHOP — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 波次商店物品即时效果。 */
interface ShopItemEffect {
  heal?: number;
  healFull?: boolean;
  clearDebuffs?: boolean;
  shield?: number;
  shieldDuration?: number;
  [key: string]: unknown;
}

/** 波次间商店物品。 */
interface ShopItemConfig {
  id: string;
  name: string;
  cost: number;
  icon: string;
  description: string;
  useEffect?: ShopItemEffect;
  [key: string]: unknown;
}

/** 波次间商店配置。 */
interface ShopConfig {
  items: ShopItemConfig[];
  refreshCost: number;
  waveInterval: number;
  displayCount: number;
  [key: string]: unknown;
}
export const SHOP = {

    items: [
      { id: 'healthSmall', name: '小血包', cost: 30, icon: '❤️', description: '恢复30生命', useEffect: { heal: 30 } },
      { id: 'healthMedium', name: '中血包', cost: 80, icon: '💗', description: '恢复80生命', useEffect: { heal: 80 } },
      { id: 'healthLarge', name: '大血包', cost: 200, icon: '💖', description: '恢复全部生命', useEffect: { healFull: true } },
      { id: 'healthMega', name: '超级血包', cost: 350, icon: '💝', description: '恢复全部生命+清除减益', useEffect: { healFull: true, clearDebuffs: true } },
      { id: 'tempShield', name: '临时护盾', cost: 50, icon: '🛡️', description: '获得50点护盾(持续60秒)', useEffect: { shield: 50, shieldDuration: 60000 } },
      { id: 'fusionCore', name: '融合核心', cost: 150, icon: '🔮', description: '用于武器融合的稀有材料' },
      { id: 'catalystFire', name: '元素融合剂', cost: 150, icon: '🧪', description: '高级武器融合配方所需的稀有材料' },
      { id: 'catalystVoid', name: '传奇融合剂', cost: 200, icon: '💠', description: '传奇融合配方所需的顶级材料' },
      { id: 'attackBoost', name: '攻击强化', cost: 100, icon: '⚔️', description: '攻击力+15%' },
      { id: 'speedBoost', name: '速度强化', cost: 80, icon: '💨', description: '移动速度+10%' },
      { id: 'weaponSlot', name: '武器槽+1', cost: 300, icon: '🔫', description: '增加1个武器槽位' },
      { id: 'passiveSlot', name: '被动槽+1', cost: 250, icon: '🛡️', description: '增加1个被动槽位' },
      { id: 'weaponCrate', name: '武器箱', cost: 120, icon: '📦', description: '随机获得1把新武器' },
    ],
    refreshCost: 50,
    waveInterval: 5,
    displayCount: 3,
  
} satisfies ShopConfig;

/**
 * 数据段 GAME_CONFIG.PERMANENT_UPGRADES — 机械迁移自 src/legacy/config.js(值零改动)。
 * 注意: 以下函数字段属运行时逻辑, 留在 src/legacy/config.js(未迁移):
 *   - PERMANENT_UPGRADES.starCoinFormula
 *   - PERMANENT_UPGRADES.attack.costFormula
 *   - PERMANENT_UPGRADES.hp.costFormula
 *   - PERMANENT_UPGRADES.speed.costFormula
 *   - PERMANENT_UPGRADES.xp.costFormula
 *   - PERMANENT_UPGRADES.dropRate.costFormula
 */
/**
 * 永久升级（星币系统）。
 * 注意: starCoinFormula 及各方向 costFormula 为运行时函数, 留在 src/legacy/config.js。
 */
interface StarCoinMilestoneConfig {
  minutes: number;
  bonus: number;
  label: string;
  [key: string]: unknown;
}

/** 每级属性修正。 */
interface EffectPerLevelConfig {
  stat?: string;
  op?: string;
  value?: number;
  stats?: Array<{ stat: string; op: string; value: number }>;
  [key: string]: unknown;
}

/** 永久升级方向。 */
interface PermanentUpgradeDirectionConfig {
  id: string;
  name: string;
  icon: string;
  description: string;
  maxLevel: number;
  effectPerLevel: EffectPerLevelConfig;
  [key: string]: unknown;
}

interface PermanentUpgradeConfig {
  directions: string[];
  starCoinMilestones: StarCoinMilestoneConfig[];
  dailyFirstClearMultiplier: number;
  resetRefundRate: number;
  attack: PermanentUpgradeDirectionConfig;
  hp: PermanentUpgradeDirectionConfig;
  speed: PermanentUpgradeDirectionConfig;
  xp: PermanentUpgradeDirectionConfig;
  dropRate: PermanentUpgradeDirectionConfig;
  [key: string]: unknown;
}
export const PERMANENT_UPGRADES = {
  "directions": [
    "attack",
    "hp",
    "speed",
    "xp",
    "dropRate"
  ],
  "starCoinMilestones": [
    {
      "minutes": 10,
      "bonus": 50,
      "label": "生存10分钟"
    },
    {
      "minutes": 20,
      "bonus": 150,
      "label": "生存20分钟"
    },
    {
      "minutes": 30,
      "bonus": 300,
      "label": "生存30分钟"
    }
  ],
  "dailyFirstClearMultiplier": 1.5,
  "resetRefundRate": 0.8,
  "attack": {
    "id": "attack",
    "name": "攻击强化",
    "icon": "⚔️",
    "description": "每级+3%攻击力",
    "maxLevel": 20,
    "effectPerLevel": {
      "stat": "attack",
      "op": "multiply",
      "value": 0.03
    }
  },
  "hp": {
    "id": "hp",
    "name": "生命强化",
    "icon": "❤️",
    "description": "每级+4%最大生命",
    "maxLevel": 15,
    "effectPerLevel": {
      "stat": "hp",
      "op": "multiply",
      "value": 0.04
    }
  },
  "speed": {
    "id": "speed",
    "name": "移速强化",
    "icon": "💨",
    "description": "每级+2%移动速度",
    "maxLevel": 10,
    "effectPerLevel": {
      "stat": "speed",
      "op": "multiply",
      "value": 0.02
    }
  },
  "xp": {
    "id": "xp",
    "name": "经验强化",
    "icon": "📈",
    "description": "每级+5%经验获取",
    "maxLevel": 15,
    "effectPerLevel": {
      "stat": "xpMultiplier",
      "op": "multiply",
      "value": 0.05
    }
  },
  "dropRate": {
    "id": "dropRate",
    "name": "掉落强化",
    "icon": "💎",
    "description": "每级+3%掉落率",
    "maxLevel": 10,
    "effectPerLevel": {
      "stat": "dropRate",
      "op": "multiply",
      "value": 0.03
    }
  }
} satisfies PermanentUpgradeConfig;

/**
 * 数据段 GAME_CONFIG.SHOP_ITEMS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 局间商店物品条目。 */
interface ShopItemEntryConfig {
  id: string;
  name: string;
  icon: string;
  description: string;
  price: number;
  consumable: boolean;
  category: string;
  [key: string]: unknown;
}
export const SHOP_ITEMS = {

    reviveToken: {
      id: 'reviveToken', name: '复活币', icon: '💎',
      description: '游戏结束时可原地复活1次，保留50%生命',
      price: 500, consumable: true, category: 'consumable',
    },
    luckyCharm: {
      id: 'luckyCharm', name: '幸运符', icon: '🍀',
      description: '下一局掉落率 +25%，持续整局',
      price: 300, consumable: true, category: 'consumable',
    },
    xpPotion: {
      id: 'xpPotion', name: '经验药水', icon: '🧪',
      description: '下一局经验获取 +50%，持续整局',
      price: 400, consumable: true, category: 'consumable',
    },
    damageScroll: {
      id: 'damageScroll', name: '力量卷轴', icon: '📜',
      description: '下一局攻击力 +20%，持续整局',
      price: 350, consumable: true, category: 'consumable',
    },
    shieldCrystal: {
      id: 'shieldCrystal', name: '护盾水晶', icon: '🔮',
      description: '开局获得100点护盾',
      price: 250, consumable: true, category: 'consumable',
    },
    factionTicket: {
      id: 'factionTicket', name: '流派选择券', icon: '🎫',
      description: '下次游戏可自由选择流派，无视随机',
      price: 600, consumable: true, category: 'consumable',
    },
    goldMagnet: {
      id: 'goldMagnet', name: '黄金磁铁', icon: '🧲',
      description: '永久解锁：拾取范围 +20',
      price: 1000, consumable: false, category: 'permanent',
    },
    critRing: {
      id: 'critRing', name: '暴击戒指', icon: '💍',
      description: '永久解锁：暴击率 +3%',
      price: 1500, consumable: false, category: 'permanent',
    },
    speedBoots: {
      id: 'speedBoots', name: '疾风之靴', icon: '👟',
      description: '永久解锁：移速 +8%',
      price: 1200, consumable: false, category: 'permanent',
    },
    armorPlate: {
      id: 'armorPlate', name: '强化装甲', icon: '🛡️',
      description: '永久解锁：减伤 5%',
      price: 1800, consumable: false, category: 'permanent',
    },
  
} satisfies Record<string, ShopItemEntryConfig>;

/**
 * 数据段 GAME_CONFIG.ITEMS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 局内掉落物条目。 */
interface ItemConfig {
  id: string;
  name: string;
  type: string; // 'buff' | 'debuff'
  effect: string;
  value: number;
  duration: number;
  color: string;
  shape: string;
  size: number;
  weight: number;
  dropText: string;
  [key: string]: unknown;
}
export const ITEMS = [

    // --- 增益(正向) ---
    { id: 'health_small', name: '小血包', type: 'buff', effect: 'heal', value: 20, duration: 0,
      color: '#44ff44', shape: 'cross', size: 12, weight: 30, dropText: '+20 HP' },
    { id: 'health_large', name: '大血包', type: 'buff', effect: 'heal', value: 50, duration: 0,
      color: '#00ff00', shape: 'cross', size: 16, weight: 15, dropText: '+50 HP' },
    { id: 'power_up', name: '火力升级', type: 'buff', effect: 'damageUp', value: 1.5, duration: 10000,
      color: '#ff8800', shape: 'star', size: 14, weight: 20, dropText: 'ATK UP!' },
    { id: 'power_up_big', name: '超级火力', type: 'buff', effect: 'damageUp', value: 2.5, duration: 6000,
      color: '#ff4400', shape: 'star', size: 18, weight: 8, dropText: 'SUPER ATK!' },
    { id: 'speed_boost', name: '速度提升', type: 'buff', effect: 'speedUp', value: 1.4, duration: 8000,
      color: '#44ddff', shape: 'diamond', size: 12, weight: 20, dropText: 'SPD UP!' },
    { id: 'fire_rate', name: '射速提升', type: 'buff', effect: 'fireRateUp', value: 1.6, duration: 8000,
      color: '#ffdd00', shape: 'diamond', size: 12, weight: 20, dropText: 'RATE UP!' },
    { id: 'shield_item', name: '护盾', type: 'buff', effect: 'shield', value: 30, duration: 12000,
      color: '#4488ff', shape: 'circle', size: 14, weight: 18, dropText: 'SHIELD' },
    { id: 'magnet_item', name: '磁铁', type: 'buff', effect: 'magnet', value: 150, duration: 10000,
      color: '#ff44ff', shape: 'circle', size: 14, weight: 15, dropText: 'MAGNET' },
    { id: 'invincible', name: '无敌', type: 'buff', effect: 'invincible', value: 1, duration: 5000,
      color: '#ffff00', shape: 'star', size: 16, weight: 6, dropText: 'INVINCIBLE!' },
    { id: 'xp_boost_item', name: '经验翻倍', type: 'buff', effect: 'xpBoost', value: 2.0, duration: 15000,
      color: '#aa66ff', shape: 'diamond', size: 14, weight: 12, dropText: 'XP x2!' },
    { id: 'slow_field', name: '减速力场', type: 'buff', effect: 'slowField', value: 0.5, duration: 8000,
      color: '#66ccff', shape: 'circle', size: 16, weight: 14, dropText: 'SLOW FIELD' },
    { id: 'crit_boost', name: '暴击提升', type: 'buff', effect: 'critBoost', value: 0.3, duration: 10000,
      color: '#ff0000', shape: 'star', size: 14, weight: 16, dropText: 'CRIT UP!' },
    { id: 'score_boost', name: '分数翻倍', type: 'buff', effect: 'scoreBoost', value: 2.0, duration: 15000,
      color: '#ffaa00', shape: 'star', size: 16, weight: 10, dropText: 'SCORE x2!' },

    // --- 减益(负向,避免) ---
    { id: 'poison_item', name: '毒药', type: 'debuff', effect: 'poison', value: 15, duration: 5000,
      color: '#44aa22', shape: 'cross', size: 12, weight: 15, dropText: 'POISON!' },
    { id: 'slow_debuff', name: '减速', type: 'debuff', effect: 'speedDown', value: 0.5, duration: 5000,
      color: '#6666aa', shape: 'diamond', size: 12, weight: 15, dropText: 'SLOW!' },
    { id: 'weaken', name: '虚弱', type: 'debuff', effect: 'damageDown', value: 0.5, duration: 6000,
      color: '#884488', shape: 'diamond', size: 12, weight: 15, dropText: 'WEAK!' },
    { id: 'blind', name: '致盲', type: 'debuff', effect: 'blind', value: 1, duration: 4000,
      color: '#444444', shape: 'circle', size: 14, weight: 12, dropText: 'BLIND!' },
    { id: 'curse', name: '诅咒', type: 'debuff', effect: 'curse', value: 1.5, duration: 8000,
      color: '#882244', shape: 'star', size: 14, weight: 10, dropText: 'CURSED!' },
    { id: 'reverse', name: '反转', type: 'debuff', effect: 'reverseControl', value: 1, duration: 5000,
      color: '#ff00ff', shape: 'circle', size: 14, weight: 8, dropText: 'REVERSE!' },
    { id: 'explosive_item', name: '炸弹', type: 'debuff', effect: 'explode', value: 25, duration: 0,
      color: '#ff2222', shape: 'circle', size: 16, weight: 20, dropText: 'BOOM!' },
    // --- 新: 增益 (15) ---
    { id: 'damage_reflect', name: '伤害反射', type: 'buff', effect: 'damageReflect', value: 0.3, duration: 10000,
      color: '#ff6644', shape: 'star', size: 14, weight: 14, dropText: 'REFLECT!' },
    { id: 'cooldown_reset', name: '冷却重置', type: 'buff', effect: 'cooldownReset', value: 1, duration: 0,
      color: '#ccbb88', shape: 'diamond', size: 16, weight: 8, dropText: 'RESET!' },
    { id: 'bullet_size_buff', name: '弹幕增大', type: 'buff', effect: 'bulletSizeUp', value: 1.8, duration: 10000,
      color: '#ff88ff', shape: 'circle', size: 14, weight: 16, dropText: 'BIG BULLETS!' },
    { id: 'pierce_buff', name: '穿透增强', type: 'buff', effect: 'pierceBuff', value: 3, duration: 12000,
      color: '#ffffff', shape: 'diamond', size: 14, weight: 14, dropText: 'PIERCE!' },
    { id: 'regen_boost', name: '回复增强', type: 'buff', effect: 'regenBoost', value: 3, duration: 8000,
      color: '#44ff44', shape: 'cross', size: 14, weight: 16, dropText: 'REGEN!' },
    { id: 'armor_buff', name: '护甲增强', type: 'buff', effect: 'armor', value: 0.3, duration: 12000,
      color: '#8888cc', shape: 'circle', size: 14, weight: 16, dropText: 'ARMOR UP!' },
    { id: 'speed_aura', name: '速度光环', type: 'buff', effect: 'speedAura', value: 1.3, duration: 8000,
      color: '#44ddff', shape: 'circle', size: 16, weight: 14, dropText: 'SPEED AURA!' },
    { id: 'attack_aura', name: '攻击光环', type: 'buff', effect: 'attackAura', value: 1.4, duration: 8000,
      color: '#ff4400', shape: 'star', size: 16, weight: 14, dropText: 'ATK AURA!' },
    { id: 'dodge_buff', name: '闪避提升', type: 'buff', effect: 'dodgeUp', value: 0.25, duration: 10000,
      color: '#aa88ff', shape: 'diamond', size: 14, weight: 14, dropText: 'DODGE UP!' },
    { id: 'lifesteal_boost', name: '吸血增强', type: 'buff', effect: 'lifestealUp', value: 0.15, duration: 10000,
      color: '#ff3366', shape: 'cross', size: 14, weight: 14, dropText: 'LIFESTEAL!' },
    { id: 'crit_damage_buff', name: '暴伤提升', type: 'buff', effect: 'critDamageUp', value: 1.0, duration: 10000,
      color: '#ff0000', shape: 'star', size: 14, weight: 14, dropText: 'CRIT DMG!' },
    { id: 'bullet_count_buff', name: '多重射击', type: 'buff', effect: 'bulletCountUp', value: 2, duration: 10000,
      color: '#ffcc00', shape: 'star', size: 16, weight: 12, dropText: 'MULTI SHOT!' },
    { id: 'magnet_range_buff', name: '磁铁范围', type: 'buff', effect: 'magnetRange', value: 200, duration: 10000,
      color: '#ff44ff', shape: 'circle', size: 14, weight: 16, dropText: 'MAGNET+' },
    { id: 'xp_explosion', name: '经验爆发', type: 'buff', effect: 'xpExplosion', value: 100, duration: 0,
      color: '#ffdd00', shape: 'star', size: 16, weight: 10, dropText: '+100 XP!' },
    { id: 'invincible_short', name: '短暂无敌', type: 'buff', effect: 'invincible', value: 1, duration: 3000,
      color: '#ffdd00', shape: 'star', size: 14, weight: 8, dropText: 'BRIEF INVINCIBLE!' },

    // --- 新: 减益 (5) ---
    { id: 'confusion', name: '混乱', type: 'debuff', effect: 'confusion', value: 1, duration: 5000,
      color: '#ff66ff', shape: 'circle', size: 14, weight: 12, dropText: 'CONFUSED!' },
    { id: 'shrink', name: '缩小', type: 'debuff', effect: 'shrink', value: 0.5, duration: 6000,
      color: '#88cc44', shape: 'diamond', size: 12, weight: 10, dropText: 'SHRINK!' },
    { id: 'silence', name: '沉默', type: 'debuff', effect: 'silence', value: 1, duration: 5000,
      color: '#666688', shape: 'circle', size: 14, weight: 12, dropText: 'SILENCED!' },
    { id: 'vulnerability', name: '易伤', type: 'debuff', effect: 'vulnerability', value: 1.5, duration: 6000,
      color: '#882222', shape: 'cross', size: 14, weight: 14, dropText: 'VULNERABLE!' },
    { id: 'gravity_trap', name: '重力陷阱', type: 'debuff', effect: 'gravityTrap', value: 0.4, duration: 5000,
      color: '#6644aa', shape: 'circle', size: 16, weight: 12, dropText: 'TRAPPED!' },

    // --- NEW: 恢复系 (4) ---
    { id: 'small_health', name: '小回复药', type: 'buff', effect: 'healPercent', value: 0.12, duration: 0,
      color: '#44ff44', shape: 'cross', size: 12, weight: 30, dropText: '+12% HP' },
    { id: 'medium_health', name: '中回复药', type: 'buff', effect: 'healPercent', value: 0.28, duration: 0,
      color: '#22dd22', shape: 'cross', size: 14, weight: 20, dropText: '+28% HP' },
    { id: 'large_health', name: '大回复药', type: 'buff', effect: 'healPercent', value: 0.55, duration: 0,
      color: '#00cc00', shape: 'cross', size: 16, weight: 12, dropText: '+55% HP' },
    { id: 'full_health', name: '满血药剂', type: 'buff', effect: 'healPercent', value: 1.0, duration: 0,
      color: '#00ff88', shape: 'star', size: 18, weight: 5, dropText: 'FULL HP!' },

    // --- NEW: 增益系 (4) ---
    { id: 'attack_boost', name: '攻击强化', type: 'buff', effect: 'damageUp', value: 1.2, duration: 30000,
      color: '#ff6600', shape: 'star', size: 14, weight: 16, dropText: 'ATK +20%!' },
    { id: 'swift_boost', name: '疾风之靴', type: 'buff', effect: 'speedUp', value: 1.25, duration: 30000,
      color: '#00ccff', shape: 'diamond', size: 14, weight: 16, dropText: 'SPD +25%!' },
    { id: 'shield_boost', name: '能量护盾', type: 'buff', effect: 'shield', value: 1, duration: 0,
      color: '#4488ff', shape: 'circle', size: 16, weight: 14, dropText: 'SHIELD +1!' },
    { id: 'invincibility', name: '神圣庇护', type: 'buff', effect: 'invincible', value: 1, duration: 3000,
      color: '#ffff88', shape: 'star', size: 18, weight: 5, dropText: 'INVINCIBLE!' },

    // --- NEW: 元素系 (4) ---
    { id: 'fire_enchant', name: '火焰附魔', type: 'buff', effect: 'fireEnchant', value: 1.0, duration: 15000,
      color: '#ff4400', shape: 'star', size: 14, weight: 12, dropText: 'FIRE ENCHANT!' },
    { id: 'ice_enchant', name: '冰霜附魔', type: 'buff', effect: 'iceEnchant', value: 1.0, duration: 15000,
      color: '#88ddff', shape: 'diamond', size: 14, weight: 12, dropText: 'ICE ENCHANT!' },
    { id: 'thunder_enchant', name: '雷电附魔', type: 'buff', effect: 'thunderEnchant', value: 1.0, duration: 15000,
      color: '#ffff00', shape: 'star', size: 14, weight: 12, dropText: 'THUNDER ENCHANT!' },
    { id: 'poison_enchant', name: '毒素附魔', type: 'buff', effect: 'poisonEnchant', value: 1.0, duration: 15000,
      color: '#88ff44', shape: 'diamond', size: 14, weight: 12, dropText: 'POISON ENCHANT!' },

    // --- NEW: 特殊系 (5) ---
    { id: 'fusion_core', name: '融合核心', type: 'buff', effect: 'fusionCore', value: 1.0, duration: 0,
      color: '#ff88ff', shape: 'star', size: 18, weight: 5, dropText: 'FUSION CORE!' },
    { id: 'overload_core', name: '超载核心', type: 'buff', effect: 'overloadCore', value: 1.0, duration: 0,
      color: '#ff2222', shape: 'star', size: 18, weight: 4, dropText: 'OVERLOAD!' },

    // --- NEW: 融合剂 (2) 高级融合材料，小概率掉落 ---
    { id: 'catalyst_fire', name: '元素融合剂', type: 'buff', effect: 'catalystFire', value: 1.0, duration: 0,
      color: '#ff8844', shape: 'diamond', size: 16, weight: 4, dropText: 'FIRE CATALYST!' },
    { id: 'catalyst_void', name: '传奇融合剂', type: 'buff', effect: 'catalystVoid', value: 1.0, duration: 0,
      color: '#cc88ff', shape: 'star', size: 17, weight: 2, dropText: 'VOID CATALYST!' },

    { id: 'exp_boost', name: '经验加速', type: 'buff', effect: 'xpBoost', value: 2.0, duration: 60000,
      color: '#aa66ff', shape: 'diamond', size: 16, weight: 10, dropText: 'XP x2!' },
    { id: 'gold_magnet', name: '金币磁铁', type: 'buff', effect: 'goldMagnet', value: 200, duration: 30000,
      color: '#ffcc00', shape: 'circle', size: 16, weight: 12, dropText: 'GOLD MAGNET!' },
    { id: 'revive_coin', name: '复活币', type: 'buff', effect: 'revive', value: 1, duration: 0,
      color: '#ffdd88', shape: 'diamond', size: 18, weight: 3, dropText: 'REVIVE!' },

    // --- NEW: 减益系 (3) ---
    { id: 'slow_trap', name: '减速陷阱', type: 'debuff', effect: 'speedDown', value: 0.4, duration: 6000,
      color: '#6666aa', shape: 'circle', size: 14, weight: 14, dropText: 'SLOW TRAP!' },
    { id: 'confuse_trap', name: '混乱陷阱', type: 'debuff', effect: 'confusion', value: 1, duration: 5000,
      color: '#ff66ff', shape: 'circle', size: 14, weight: 12, dropText: 'CONFUSED!' },
    { id: 'weaken_trap', name: '虚弱陷阱', type: 'debuff', effect: 'damageDown', value: 0.5, duration: 6000,
      color: '#884488', shape: 'diamond', size: 14, weight: 14, dropText: 'WEAKENED!' },
  
] satisfies ItemConfig[];

/**
 * 数据段 GAME_CONFIG.WAVE_SHOP_CONFIG — 机械迁移自 src/legacy/config.js(值零改动)。
 * 注意: 以下函数字段属运行时逻辑, 留在 src/legacy/config.js(未迁移):
 *   - WAVE_SHOP_CONFIG.PASSIVES.0.effect
 *   - WAVE_SHOP_CONFIG.PASSIVES.1.effect
 *   - WAVE_SHOP_CONFIG.PASSIVES.2.effect
 *   - WAVE_SHOP_CONFIG.PASSIVES.3.effect
 *   - WAVE_SHOP_CONFIG.PASSIVES.4.effect
 */
/**
 * 波次商店配置。
 * 注意: PASSIVES[].effect 为运行时函数, 留在 src/legacy/config.js。
 */
interface WaveShopItemConfig {
  id: string;
  name: string;
  icon: string;
  price: number;
  description: string;
  category: string;
  useEffect?: Record<string, unknown>;
  maxLevel?: number;
  [key: string]: unknown;
}

/** 波次商店直购被动（effect 函数已剔除，留在 legacy）。 */
interface WaveShopPassiveConfig {
  id: string;
  name: string;
  icon: string;
  price: number;
  description: string;
  category: string;
  maxLevel: number;
  [key: string]: unknown;
}

interface WaveShopConfig {
  refreshCost: number;
  maxRefreshPerRun: number;
  autoRefreshWaves: number;
  bossDiscountDuration: number;
  items: WaveShopItemConfig[];
  bossDiscountItems: WaveShopItemConfig[];
  PASSIVES: WaveShopPassiveConfig[];
  [key: string]: unknown;
}
export const WAVE_SHOP_CONFIG = {
  "refreshCost": 20,
  "maxRefreshPerRun": 5,
  "autoRefreshWaves": 5,
  "bossDiscountDuration": 30000,
  "items": [
    {
      "id": "weaponUpgrade",
      "name": "武器强化",
      "icon": "⬆️",
      "price": 40,
      "description": "当前武器提升1级",
      "category": "upgrade"
    },
    {
      "id": "skillUpgrade",
      "name": "技能升级",
      "icon": "📖",
      "price": 60,
      "description": "随机技能提升1级",
      "category": "upgrade"
    },
    {
      "id": "healthSmall",
      "name": "小血包",
      "icon": "❤️",
      "price": 30,
      "description": "恢复30生命",
      "category": "consumable",
      "useEffect": {
        "heal": 30
      }
    },
    {
      "id": "healthMedium",
      "name": "中血包",
      "icon": "💗",
      "price": 55,
      "description": "恢复80生命",
      "category": "consumable",
      "useEffect": {
        "heal": 80
      }
    },
    {
      "id": "healthLarge",
      "name": "大血包",
      "icon": "💖",
      "price": 80,
      "description": "恢复全部生命",
      "category": "consumable",
      "useEffect": {
        "healFull": true
      }
    },
    {
      "id": "healthMega",
      "name": "超级血包",
      "icon": "💝",
      "price": 200,
      "description": "恢复全部生命并清除减益",
      "category": "consumable",
      "useEffect": {
        "healFull": true,
        "clearDebuffs": true
      }
    },
    {
      "id": "tempShield",
      "name": "临时护盾",
      "icon": "🛡️",
      "price": 50,
      "description": "获得50点护盾(持续60秒)",
      "category": "consumable",
      "useEffect": {
        "shield": 50,
        "shieldDuration": 60000
      }
    },
    {
      "id": "weaponCrate",
      "name": "武器箱",
      "icon": "📦",
      "price": 100,
      "description": "随机获得1把新武器",
      "category": "loot"
    },
    {
      "id": "skillDraw",
      "name": "技能抽取",
      "icon": "🎴",
      "price": 80,
      "description": "随机获得1个新技能",
      "category": "loot"
    },
    {
      "id": "fusionCore",
      "name": "融合核心",
      "icon": "🔮",
      "price": 150,
      "description": "用于武器融合的稀有材料",
      "category": "material"
    },
    {
      "id": "refreshShop",
      "name": "刷新商店",
      "icon": "🔄",
      "price": 20,
      "description": "刷新商店商品列表",
      "category": "service"
    },
    {
      "id": "weaponSlot",
      "name": "武器槽+1",
      "icon": "🔫",
      "price": 300,
      "description": "增加1个武器槽位",
      "category": "upgrade"
    }
  ],
  "bossDiscountItems": [
    {
      "id": "rareWeapon",
      "name": "稀有武器",
      "icon": "🌟",
      "price": 120,
      "description": "随机获得1把稀有武器",
      "category": "loot"
    },
    {
      "id": "fusionCoreSale",
      "name": "融合核心(特惠)",
      "icon": "🔮",
      "price": 100,
      "description": "融合核心5折特惠",
      "category": "material"
    },
    {
      "id": "overloadCore",
      "name": "超载核心",
      "icon": "⚡",
      "price": 200,
      "description": "超武伤害+50%",
      "category": "material"
    }
  ],
  "PASSIVES": [
    {
      "id": "passiveAttack",
      "name": "攻击+10%",
      "icon": "⚔️",
      "price": 60,
      "description": "攻击力+10%",
      "category": "upgrade",
      "maxLevel": 5
    },
    {
      "id": "passiveHp",
      "name": "生命+20",
      "icon": "❤️",
      "price": 50,
      "description": "最大生命+20",
      "category": "upgrade",
      "maxLevel": 5
    },
    {
      "id": "passiveSpeed",
      "name": "速度+5%",
      "icon": "👟",
      "price": 55,
      "description": "移动速度+5%",
      "category": "upgrade",
      "maxLevel": 5
    },
    {
      "id": "passiveCrit",
      "name": "暴击+3%",
      "icon": "💥",
      "price": 70,
      "description": "暴击率+3%",
      "category": "upgrade",
      "maxLevel": 5
    },
    {
      "id": "passiveFireRate",
      "name": "射速+6%",
      "icon": "🔫",
      "price": 65,
      "description": "射击间隔-6%",
      "category": "upgrade",
      "maxLevel": 5
    }
  ]
} satisfies WaveShopConfig;

/**
 * 数据段 GAME_CONFIG.META_SHOP — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 元商店武器条目。 */
interface MetaShopWeaponConfig {
  id: string;
  weaponId: string;
  name: string;
  icon: string;
  price: number;
  description: string;
  [key: string]: unknown;
}

/** 元商店升级条目。 */
interface MetaShopUpgradeConfig {
  id: string;
  name: string;
  icon: string;
  price: number;
  maxLevel: number;
  description: string;
  effect: { stat: string; op: string; value: number };
  [key: string]: unknown;
}

/** 元商店（局间星币商店）配置。 */
interface MetaShopConfig {
  weapons: Record<string, MetaShopWeaponConfig>;
  upgrades: Record<string, MetaShopUpgradeConfig>;
  [key: string]: unknown;
}
export const META_SHOP = {

    // 武器购买: 购买以在配置选择中解锁
    weapons: {
      normal:   { id: 'normal',   weaponId: 'normal',   name: '标准弹', icon: '🔫', price: 0,   description: '标准直射弹幕（默认武器）' },
      homing:   { id: 'homing',   weaponId: 'homing',   name: '追踪弹', icon: '🎯', price: 80,  description: '自动追踪最近敌人' },
      laser:    { id: 'laser',    weaponId: 'laser',    name: '激光炮', icon: '⚡', price: 100, description: '超高射速直线光束' },
      spread:   { id: 'spread',   weaponId: 'spread',   name: '散射弹', icon: '💫', price: 60,  description: '扇形散射多发弹幕' },
      orbital:  { id: 'orbital',  weaponId: 'orbital',  name: '浮游炮', icon: '🛰️', price: 150, description: '环绕浮游炮自动射击' },
      arc:      { id: 'arc',      weaponId: 'arc',      name: '电弧链', icon: '⚡', price: 140, description: '雷电链式传导伤害' },
      boomerang:{ id: 'boomerang',weaponId: 'boomerang', name: '回旋镖', icon: '🪃', price: 90,  description: '飞出后回旋造成双段伤害' },
      pierce:   { id: 'pierce',   weaponId: 'pierce',   name: '穿甲弹', icon: '🗡️', price: 100, description: '穿透多个敌人' },
      explosive:{ id: 'explosive',weaponId: 'explosive', name: '爆破弹', icon: '💣', price: 160, description: '命中爆炸范围伤害' },
      wave:     { id: 'wave',     weaponId: 'wave',     name: '波动炮', icon: '〰️', price: 90,  description: '波浪形弹道覆盖更广' },
      missile:  { id: 'missile',  weaponId: 'missile',  name: '导弹群', icon: '🚀', price: 200, description: '多发追踪导弹爆炸范围伤害' },
      needle:   { id: 'needle',   weaponId: 'needle',   name: '针弹',   icon: '📌', price: 80,  description: '极速连射穿透针弹' },
      gravityWell:{ id: 'gravityWell', weaponId: 'gravityWell', name: '重力井', icon: '🌀', price: 150, description: '发射引力井吸引并伤害敌人' },
      flame:    { id: 'flame',    weaponId: 'flame',    name: '火焰喷射', icon: '🔥', price: 110, description: '近距离火焰持续灼烧' },
      shuriken: { id: 'shuriken', weaponId: 'shuriken', name: '手里剑', icon: '🪃', price: 150, description: '旋转飞镖穿透多次' },
      voidRift: { id: 'voidRift', weaponId: 'voidRift', name: '虚空裂隙', icon: '🕳️', price: 180, description: '召唤虚空裂隙持续伤害并斩杀' },
      lightningBolt:{ id: 'lightningBolt', weaponId: 'lightningBolt', name: '雷电', icon: '⚡', price: 180, description: '闪电链式弹射多个敌人' },
      iceShard:  { id: 'iceShard',  weaponId: 'iceShard',  name: '冰晶', icon: '❄️', price: 130, description: '冰冻减速弹幕' },
      rocketBarrage:{ id: 'rocketBarrage', weaponId: 'rocketBarrage', name: '火箭弹幕', icon: '🚀', price: 170, description: '密集火箭弹幕覆盖' },
      spreadBeam: { id: 'spreadBeam', weaponId: 'spreadBeam', name: '散射光束', icon: '💫', price: 95, description: '扇形光束覆盖范围' },
      beamRifle: { id: 'beamRifle', weaponId: 'beamRifle', name: '光束步枪', icon: '🔫', price: 110, description: '聚焦光束穿透敌人' },
      photonBeam:{ id: 'photonBeam', weaponId: 'photonBeam', name: '光子束', icon: '✨', price: 200, description: '强力光子直线攻击' },
    },
    // 可用星币购买的永久升级
    upgrades: {
      attackBoost:  { id: 'attackBoost',  name: '攻击强化', icon: '⚔️', price: 120, maxLevel: 5, description: '每级攻击力+5%', effect: { stat: 'attack', op: 'multiply', value: 0.05 } },
      hpBoost:      { id: 'hpBoost',      name: '生命强化', icon: '❤️', price: 100, maxLevel: 5, description: '每级最大生命+10%', effect: { stat: 'hp', op: 'multiply', value: 0.10 } },
      speedBoost:   { id: 'speedBoost',   name: '移速强化', icon: '💨', price: 100, maxLevel: 3, description: '每级移动速度+3%', effect: { stat: 'speed', op: 'multiply', value: 0.03 } },
      critBoost:    { id: 'critBoost',    name: '暴击强化', icon: '💥', price: 150, maxLevel: 3, description: '每级暴击率+2%', effect: { stat: 'critRate', op: 'add', value: 0.02 } },
      xpBoost:      { id: 'xpBoost',      name: '经验强化', icon: '📈', price: 80,  maxLevel: 5, description: '每级经验获取+8%', effect: { stat: 'xpMultiplier', op: 'multiply', value: 0.08 } },
      talentPoint:  { id: 'talentPoint',  name: '天赋点', icon: '🧠', price: 2000, maxLevel: 10, description: '永久+1天赋点(每局生效)', effect: { stat: 'talentPoints', op: 'add', value: 1 } },
    },
  
} satisfies MetaShopConfig;

/**
 * 数据段 GAME_CONFIG.ACTIVE_ITEMS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 一次性道具（ActiveItemManager 管理）。 */
interface ActiveItemConfig {
  id: string;
  name: string;
  icon: string;
  effect: string;
  cooldownMs: number;
  desc: string;
  value?: number;
  duration?: number;
  [key: string]: unknown;
}
export const ACTIVE_ITEMS = [

    // --- 生存系 ---
    { id: 'ai_medkit',      name: '急救包',   icon: '🚑', effect: 'heal',       cooldownMs: 25000, value: 60,  duration: 0,     desc: '立即回复六十点生命值' },
    { id: 'ai_purify',      name: '净化',     icon: '✨', effect: 'cleanse',    cooldownMs: 20000, desc: '清除身上所有减益状态' },
    { id: 'ai_shield',      name: '能量护盾', icon: '🛡️', effect: 'shield',     cooldownMs: 25000, value: 80,  duration: 8000,  desc: '获得可吸收八十点伤害的能量护盾' },
    { id: 'ai_invincible',  name: '绝对无敌', icon: '🌟', effect: 'invincible', cooldownMs: 30000, duration: 3000, desc: '三秒内免疫一切伤害' },
    { id: 'ai_blink',       name: '紧急闪现', icon: '💨', effect: 'invincible', cooldownMs: 20000, duration: 1000, desc: '紧急闪现远离敌群并获得短暂无敌' },
    // --- 火力系 ---
    { id: 'ai_damage_up',   name: '火力升级', icon: '🔥', effect: 'damageUp',   cooldownMs: 25000, value: 1.5, duration: 12000, desc: '十二秒内攻击力提升五成' },
    { id: 'ai_mega_damage', name: '超级火力', icon: '💥', effect: 'damageUp',   cooldownMs: 30000, value: 2.5, duration: 8000,  desc: '八秒内攻击力飙升至两倍半' },
    { id: 'ai_fire_rate',   name: '射速提升', icon: '⚡', effect: 'fireRateUp', cooldownMs: 25000, value: 1.6, duration: 10000, desc: '十秒内射击速度大幅提升' },
    { id: 'ai_multi_shot',  name: '多重射击', icon: '🎯', effect: 'fireRateUp', cooldownMs: 30000, value: 2,   duration: 10000, desc: '十秒内弹幕数量显著增加' },
    { id: 'ai_pierce_boost',name: '穿透增强', icon: '🗡️', effect: 'damageUp',   cooldownMs: 30000, value: 3,   duration: 12000, desc: '十二秒内子弹穿透与威力增强' },
    // --- 机动/收集系 ---
    { id: 'ai_speed_up',    name: '速度提升', icon: '💨', effect: 'speedUp',    cooldownMs: 22000, value: 1.4, duration: 8000,  desc: '八秒内移动速度大幅提升' },
    { id: 'ai_magnet',      name: '磁铁',     icon: '🧲', effect: 'magnet',     cooldownMs: 22000, value: 220, duration: 10000, desc: '十秒内自动吸取大范围掉落物' },
    { id: 'ai_mega_magnet', name: '超级磁铁', icon: '🧲', effect: 'magnet',     cooldownMs: 30000, value: 480, duration: 12000, desc: '十二秒内全屏吸取掉落物' },
    // --- 成长系 ---
    { id: 'ai_xp_boost',    name: '经验翻倍', icon: '📈', effect: 'xpBoost',    cooldownMs: 25000, value: 2,   duration: 15000, desc: '十五秒内获得经验翻倍' },
    { id: 'ai_score_boost', name: '分数翻倍', icon: '⭐', effect: 'scoreBoost', cooldownMs: 25000, value: 2,   duration: 15000, desc: '十五秒内获得分数翻倍' },
    { id: 'ai_xp_burst',    name: '经验爆发', icon: '💫', effect: 'xpBoost',    cooldownMs: 20000, value: 80,  duration: 0,     desc: '立即获得大量经验值' },
    // --- 战术系 ---
    { id: 'ai_smart_bomb',  name: '全屏炸弹', icon: '💣', effect: 'smartBomb',  cooldownMs: 30000, desc: '清除全屏敌弹并对所有敌人造成巨量伤害' },
    { id: 'ai_time_slow',   name: '时间减速', icon: '⏳', effect: 'timeSlow',   cooldownMs: 30000, duration: 5000, desc: '五秒内令战场时间大幅减速' },
    { id: 'ai_summon',      name: '召唤援护', icon: '🛸', effect: 'summon',     cooldownMs: 30000, value: 8,   duration: 8000,  desc: '召唤无人机僚机协同作战八秒' },
    { id: 'ai_fusion_core', name: '融合核心', icon: '🔮', effect: 'critBoost',  cooldownMs: 30000, value: 0.5, duration: 10000, desc: '十秒内融合核心之力全面强化' },
  
] satisfies ActiveItemConfig[];

/**
 * 数据段 GAME_CONFIG.MYSTERY_POOL — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 神秘物品池条目。 */
interface MysteryPoolItemConfig {
  id: string;
  type: string; // 'activeItem' | 'weaponBox' | 'skillScroll' | 'fusionCore' | 'buff'
  name: string;
  icon: string;
  cost: number;
  desc: string;
  itemId?: string;
  effect?: Record<string, unknown>;
  [key: string]: unknown;
}
export const MYSTERY_POOL = [

    // --- 一次性道具(ActiveItemManager 入槽) ---
    { id: 'mysteryBomb', type: 'activeItem', itemId: 'ai_smart_bomb', name: '全屏炸弹', icon: '💣', cost: 90, desc: '获得一次性道具:清除全屏敌弹并对所有敌人造成巨量伤害' },
    { id: 'mysteryTimeSlow', type: 'activeItem', itemId: 'ai_time_slow', name: '时间减速', icon: '⏳', cost: 85, desc: '获得一次性道具:五秒内令战场时间大幅减速' },
    { id: 'mysterySummon', type: 'activeItem', itemId: 'ai_summon', name: '召唤援护', icon: '🛸', cost: 110, desc: '获得一次性道具:召唤无人机僚机协同作战八秒' },
    { id: 'mysteryInvincible', type: 'activeItem', itemId: 'ai_invincible', name: '绝对无敌', icon: '🌟', cost: 120, desc: '获得一次性道具:三秒内免疫一切伤害' },
    { id: 'mysteryPurify', type: 'activeItem', itemId: 'ai_purify', name: '净化', icon: '✨', cost: 70, desc: '获得一次性道具:清除身上所有减益状态' },
    // --- 稀有战利品/材料 ---
    { id: 'mysteryWeaponBox', type: 'weaponBox', name: '神秘武器箱', icon: '🎁', cost: 120, desc: '随机获得一把未拥有的武器' },
    { id: 'mysterySkillScroll', type: 'skillScroll', name: '技能卷轴', icon: '📜', cost: 100, desc: '随机获得一个技能' },
    { id: 'mysteryFusionCore', type: 'fusionCore', name: '融合核心', icon: '🔮', cost: 150, desc: '用于武器融合的稀有材料' },
    // --- 属性强化 ---
    { id: 'mysteryAttackBuff', type: 'buff', name: '伤害增幅器', icon: '💪', cost: 130, desc: '攻击力永久+8%', effect: { stat: 'attack', op: 'multiply', value: 0.08 } },
    { id: 'mysteryFireRateBuff', type: 'buff', name: '急速核心', icon: '💨', cost: 130, desc: '射速永久+8%', effect: { stat: 'attackSpeed', op: 'multiply', value: -0.08 } },
  
] satisfies MysteryPoolItemConfig[];
