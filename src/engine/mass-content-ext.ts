/**
 * 大规模内容扩展：武器、技能、流派、敌人、Boss、波次池
 */
import { fmtAction, fmtStat, fmtTrigger, fmtWeapon } from './i18n';

export const CONTENT_MANIFEST = {
  weapons: 25,
  passives: 25,
  actives: 25,
  conditionals: 25,
  factions: 20,
  regularEnemies: 20,
  midBosses: 12,
  waveBosses: 8,
  finalBosses: 3,
} as const;

const WEAPON_PATTERNS = [
  'normal', 'spread', 'homing', 'pierce', 'laser', 'arc', 'missile', 'explosive',
  'wave', 'needle', 'flame', 'iceShard', 'lightningBolt', 'shuriken', 'rocketLauncher',
  'beamRifle', 'smartSpread', 'plasmaGun', 'frostCannon', 'lightningGun',
  'mineLayer', 'energyWhip', 'sawBlade', 'venomGun', 'magnetGun',
] as const;

const WEAPON_NAMES = [
  '星尘脉冲', '裂空散射', '幽冥追踪', '穿甲钉刺', '光子切割', '电弧鞭', '猎鹰导弹', '爆裂榴弹',
  '音波涟漪', '毒针风暴', '烈焰喷射', '极寒碎晶', '雷霆链枪', '回旋手里剑', '火箭阵列',
  '聚焦光束', '智能扇弹', '等离子环', '霜冻炮', '电磁炮',
  '地雷布设', '能量长鞭', '锯齿飞轮', '剧毒喷射', '引力弹',
];

const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;

const FACTION_THEMES = [
  { id: 'extFac_blaze', name: '🔥 赤焰宗', color: '#ff4422', stat: 'attack', val: 0.1 },
  { id: 'extFac_frost', name: '❄️ 寒霜殿', color: '#88ccff', stat: 'defense', val: 0.08 },
  { id: 'extFac_storm', name: '⚡ 雷暴门', color: '#ffdd44', stat: 'critRate', val: 0.06 },
  { id: 'extFac_void', name: '🕳️ 虚空教', color: '#8844cc', stat: 'attackSpeed', val: 0.08 },
  { id: 'extFac_holy', name: '✨ 圣光庭', color: '#ffeeaa', stat: 'hp', val: 0.12 },
  { id: 'extFac_shadow', name: '🌑 暗影会', color: '#444466', stat: 'critDamage', val: 0.15 },
  { id: 'extFac_nature', name: '🌿 翠林盟', color: '#44cc66', stat: 'lifesteal', val: 0.05 },
  { id: 'extFac_steel', name: '🛡️ 钢铁团', color: '#888899', stat: 'defense', val: 0.12 },
  { id: 'extFac_chaos', name: '🎭 混沌派', color: '#ff66ff', stat: 'attack', val: 0.12 },
  { id: 'extFac_crystal', name: '💎 晶石阁', color: '#aaeeff', stat: 'bulletCount', val: 1 },
  { id: 'extFac_blood', name: '🩸 血月社', color: '#cc2244', stat: 'lifesteal', val: 0.08 },
  { id: 'extFac_wind', name: '🍃 疾风营', color: '#66ffaa', stat: 'speed', val: 0.1 },
  { id: 'extFac_poison', name: '☠️ 毒瘴谷', color: '#66cc44', stat: 'attack', val: 0.08 },
  { id: 'extFac_mech', name: '🤖 机巧坊', color: '#aabbcc', stat: 'attackSpeed', val: 0.1 },
  { id: 'extFac_star', name: '⭐ 星辉殿', color: '#ffff88', stat: 'xpMultiplier', val: 0.1 },
  { id: 'extFac_time', name: '⏳ 时序塔', color: '#ffcc00', stat: 'cooldownReduction', val: 0.05 },
  { id: 'extFac_gravity', name: '🌌 引力所', color: '#6644aa', stat: 'pickupRange', val: 30 },
  { id: 'extFac_sonic', name: '🔊 音律馆', color: '#cc88ff', stat: 'attack', val: 0.09 },
  { id: 'extFac_plague', name: '🦠 疫渊', color: '#88aa44', stat: 'hp', val: 0.1 },
  { id: 'extFac_rune', name: '🔮 符纹院', color: '#cc66ff', stat: 'critRate', val: 0.08 },
  { id: 'extFac_necro', name: '🧟 亡灵术士', color: '#5c8a4a', stat: 'hp', val: 0.12 },
  { id: 'extFac_iceberg', name: '🏔️ 冰山', color: '#a8d8ea', stat: 'defense', val: 0.12 },
  { id: 'extFac_voidwalker', name: '🌀 虚空行者', color: '#8a6fe0', stat: 'attackSpeed', val: 0.08 },
  { id: 'extFac_alchemist', name: '⚗️ 炼金术士', color: '#d4a017', stat: 'xpMultiplier', val: 0.12 },
  { id: 'extFac_berserker', name: '😡 狂战士', color: '#e04830', stat: 'attack', val: 0.1 },
  { id: 'extFac_hexblade', name: '🧿 咒刃', color: '#a44cd6', stat: 'critDamage', val: 0.2 },
  { id: 'extFac_titan', name: '🗿 泰坦', color: '#9a8f7c', stat: 'defense', val: 0.15 },
  { id: 'extFac_hive', name: '🐝 蜂群', color: '#e8b030', stat: 'bulletCount', val: 1 },
];

const ENEMY_AIS = [
  'chaos', 'weaver', 'teleporter', 'kamikaze', 'charger', 'spawner', 'sniper', 'follow',
  'sniperElite', 'tank', 'shielder', 'splitter', 'healer',
] as const;

const MOVEMENTS = ['sineWave', 'circular', 'diveBomb', 'zigzag', 'figure8', 'linear'] as const;

const BOSS_AIS = ['boss', 'boss_guardian', 'boss_summoner', 'boss_dragon', 'boss_phantom'] as const;

const ACTIVE_ACTIONS = [
  { action: 'shockwave', damage: 50, radius: 220 },
  { action: 'lightning', damage: 70, count: 4 },
  { action: 'timeSlow', amount: 0.35, duration: 3500 },
  { action: 'invincible', duration: 2500 },
  { action: 'nova', damage: 45, radius: 180 },
  { action: 'heal', amount: 40 },
] as const;

const CONDITIONAL_TRIGGERS = ['onKill', 'onHit', 'onCrit', 'onDodge', 'onLowHp'] as const;

/**
 * 20 个 extFac_* 流派的专属技能(x3),由下方流派循环推入 cfg.SKILLS。
 * id 命名约定:extFac_<id>_s1/s2/s3,与 skills.js FACTION_SYSTEM.exclusiveSkills 对应。
 */
const FACTION_KITS: Record<string, { name: string; type: string; rarity: string; trigger?: string; cooldown?: number; effects: Record<string, unknown>[] }[]> = {
  extFac_blaze: [
    { name: '烈焰强化', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'attack', op: 'multiply', value: 0.12 }, { stat: 'burnDamage', op: 'add', value: 2 }] },
    { name: '灼烧之链', type: 'conditional', rarity: 'rare', trigger: 'onHit', effects: [{ action: 'fireNova', damage: 20, radius: 120, burnDuration: 1500 }] },
    { name: '炼狱喷发', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'inferno', damage: 55, duration: 2000, radius: 160, burnDamage: 6, burnDuration: 2500 }] },
  ],
  extFac_frost: [
    { name: '寒冰护甲', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'defense', op: 'add', value: 0.1 }, { stat: 'slowChance', op: 'add', value: 0.05 }] },
    { name: '霜冻新星', type: 'conditional', rarity: 'rare', trigger: 'onHit', effects: [{ action: 'frostNova', damage: 25, radius: 140, freezeDuration: 1000 }] },
    { name: '极寒风暴', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'hailstorm', damage: 40, count: 10, duration: 2500, radius: 180, slowAmount: 0.3 }] },
  ],
  extFac_storm: [
    { name: '雷电蓄能', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'critRate', op: 'add', value: 0.05 }, { stat: 'chainLightningChance', op: 'add', value: 0.05 }] },
    { name: '链式雷击', type: 'conditional', rarity: 'rare', trigger: 'onCrit', effects: [{ action: 'chainLightning', damage: 0.5, chainCount: 3, chainRange: 140 }] },
    { name: '雷霆审判', type: 'active', rarity: 'epic', cooldown: 13000, effects: [{ action: 'thunderclap', damage: 60, radius: 180, stunDuration: 600 }] },
  ],
  extFac_void: [
    { name: '虚空加速', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'attackSpeed', op: 'multiply', value: -0.1 }, { stat: 'voidExecuteThreshold', op: 'add', value: 0.02 }] },
    { name: '虚空吞噬', type: 'conditional', rarity: 'rare', trigger: 'onKill', effects: [{ action: 'voidRift', damage: 40, duration: 2000, radius: 150, executeChance: 0.25 }] },
    { name: '湮灭黑洞', type: 'active', rarity: 'epic', cooldown: 16000, effects: [{ action: 'blackHole', damage: 60, duration: 2500, radius: 180, pullForce: 120, finalExplosion: true }] },
  ],
  extFac_holy: [
    { name: '圣体强化', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'maxHp', op: 'add', value: 0.1 }, { stat: 'healOnKill', op: 'add', value: 2 }] },
    { name: '圣光护佑', type: 'conditional', rarity: 'rare', trigger: 'onKill', effects: [{ action: 'heal', amount: 6 }] },
    { name: '神圣审判', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'holyNova', damage: 55, radius: 180, healAmount: 15 }] },
  ],
  extFac_shadow: [
    { name: '影刃淬毒', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'critMult', op: 'add', value: 0.25 }, { stat: 'dodgeChance', op: 'add', value: 0.02 }] },
    { name: '暗影伏击', type: 'conditional', rarity: 'rare', trigger: 'onCrit', effects: [{ action: 'shadowStrike', damage: 40, teleportRange: 150, backstabMultiplier: 0.5 }] },
    { name: '夜幕降临', type: 'active', rarity: 'epic', cooldown: 15000, effects: [{ action: 'nightfall', duration: 2500, enemySlow: 0.3, playerAttackBoost: 0.25, radius: 220 }] },
  ],
  extFac_nature: [
    { name: '森之祝福', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'lifesteal', op: 'add', value: 0.04 }, { stat: 'regenRate', op: 'add', value: 0.001 }] },
    { name: '荆棘反噬', type: 'conditional', rarity: 'rare', trigger: 'onHit', effects: [{ action: 'poisonSpread', damage: 15, radius: 120, duration: 2500 }] },
    { name: '生命之泉', type: 'active', rarity: 'epic', cooldown: 15000, effects: [{ action: 'healingWard', healPerSec: 5, duration: 4000, radius: 150 }] },
  ],
  extFac_steel: [
    { name: '精钢装甲', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'defense', op: 'add', value: 0.1 }, { stat: 'shieldAmount', op: 'add', value: 10 }] },
    { name: '钢铁反击', type: 'conditional', rarity: 'rare', trigger: 'onHit', effects: [{ action: 'counterStrike', damage: 30, radius: 130 }] },
    { name: '护盾爆裂', type: 'active', rarity: 'epic', cooldown: 13000, effects: [{ action: 'shieldBurst', damage: 45, radius: 160 }] },
  ],
  extFac_chaos: [
    { name: '混沌之力', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'attack', op: 'multiply', value: 0.1 }, { stat: 'critRate', op: 'add', value: 0.03 }] },
    { name: '混乱爆发', type: 'conditional', rarity: 'rare', trigger: 'onKill', effects: [{ action: 'explosion', damage: 35, radius: 140 }] },
    { name: '万象陨落', type: 'active', rarity: 'epic', cooldown: 15000, effects: [{ action: 'meteorShower', damage: 40, count: 8, duration: 2000, radius: 130, fallRadius: 250 }] },
  ],
  extFac_crystal: [
    { name: '晶簇迸裂', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'bulletCount', op: 'add', value: 1 }, { stat: 'critRate', op: 'add', value: 0.03 }] },
    { name: '晶光折射', type: 'conditional', rarity: 'rare', trigger: 'onCrit', effects: [{ action: 'starBurst', damage: 35, radius: 150, chargeReset: false }] },
    { name: '碎晶风暴', type: 'active', rarity: 'epic', cooldown: 13000, effects: [{ action: 'bulletStorm', bulletCount: 24, duration: 400, spreadAngle: 30 }] },
  ],
  extFac_blood: [
    { name: '血之契约', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'lifesteal', op: 'add', value: 0.05 }, { stat: 'maxHp', op: 'add', value: 0.05 }] },
    { name: '嗜血狂暴', type: 'conditional', rarity: 'rare', trigger: 'onKill', effects: [{ action: 'vampiricShield', shieldAmount: 20, duration: 3000, lifestealOnHit: 0.1, reflectDamage: 0.05 }] },
    { name: '血月爆发', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'vampiricShield', shieldAmount: 30, duration: 3500, lifestealOnHit: 0.15, reflectDamage: 0.1 }] },
  ],
  extFac_wind: [
    { name: '疾风之速', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'speed', op: 'multiply', value: 0.12 }, { stat: 'dodgeChance', op: 'add', value: 0.02 }] },
    { name: '风刃回旋', type: 'conditional', rarity: 'rare', trigger: 'onDodge', effects: [{ action: 'shockwave', damage: 25, radius: 140 }] },
    { name: '飓风领域', type: 'active', rarity: 'epic', cooldown: 15000, effects: [{ action: 'whirlwind', damage: 35, duration: 2500, radius: 160, tickRate: 0.2 }] },
  ],
  extFac_poison: [
    { name: '淬毒攻击', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'attack', op: 'multiply', value: 0.06 }, { stat: 'poisonDamage', op: 'add', value: 3 }] },
    { name: '剧毒蔓延', type: 'conditional', rarity: 'rare', trigger: 'onKill', effects: [{ action: 'poisonSpread', damage: 20, radius: 140, duration: 3000 }] },
    { name: '毒爆新星', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'toxicNova', damage: 40, radius: 160, poisonDamage: 6, poisonDuration: 3000 }] },
  ],
  extFac_mech: [
    { name: '机械增幅', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'attackSpeed', op: 'multiply', value: -0.1 }, { stat: 'bulletCount', op: 'add', value: 1 }] },
    { name: '部署炮台', type: 'conditional', rarity: 'rare', trigger: 'onKill', effects: [{ action: 'summonTurret', damage: 12, duration: 4000, fireRate: 500, count: 1 }] },
    { name: '轨道打击', type: 'active', rarity: 'epic', cooldown: 15000, effects: [{ action: 'orbitalStrike', damage: 55, radius: 160, count: 4 }] },
  ],
  extFac_star: [
    { name: '星能汇聚', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'xpMultiplier', op: 'multiply', value: 0.15 }, { stat: 'chargeRate', op: 'add', value: 1 }] },
    { name: '星陨冲击', type: 'conditional', rarity: 'rare', trigger: 'onKill', effects: [{ action: 'starBurst', damage: 40, radius: 160, chargeReset: true }] },
    { name: '流星雨', type: 'active', rarity: 'epic', cooldown: 15000, effects: [{ action: 'meteorShower', damage: 35, count: 10, duration: 2500, radius: 120, fallRadius: 260 }] },
  ],
  extFac_time: [
    { name: '时间扭曲', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'cooldownReduction', op: 'add', value: 0.05 }, { stat: 'timeSlowAmount', op: 'add', value: 0.05 }] },
    { name: '时光回溯', type: 'conditional', rarity: 'rare', trigger: 'onHit', effects: [{ action: 'rewind', healPercent: 0.06 }] },
    { name: '时缓领域', type: 'active', rarity: 'epic', cooldown: 16000, effects: [{ action: 'timeSlow', amount: 0.4, duration: 3500 }] },
  ],
  extFac_gravity: [
    { name: '引力掌控', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'pickupRange', op: 'add', value: 40 }, { stat: 'gravityRadius', op: 'add', value: 20 }] },
    { name: '引力坍缩', type: 'conditional', rarity: 'rare', trigger: 'onKill', effects: [{ action: 'gravityCrush', damage: 35, radius: 160, threshold: 0.3 }] },
    { name: '奇点黑洞', type: 'active', rarity: 'epic', cooldown: 16000, effects: [{ action: 'singularity', damage: 55, duration: 2000, radius: 170, pullForce: 120 }] },
  ],
  extFac_sonic: [
    { name: '音波共振', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'attack', op: 'multiply', value: 0.07 }, { stat: 'sonicDamage', op: 'add', value: 0.1 }] },
    { name: '声波脉冲', type: 'conditional', rarity: 'rare', trigger: 'onCrit', effects: [{ action: 'shockwave', damage: 25, radius: 150 }] },
    { name: '毁灭音爆', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'thunderclap', damage: 50, radius: 170, stunDuration: 500 }] },
  ],
  extFac_plague: [
    { name: '疫病之体', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'maxHp', op: 'add', value: 0.08 }, { stat: 'poisonDamage', op: 'add', value: 2 }] },
    { name: '瘟疫扩散', type: 'conditional', rarity: 'rare', trigger: 'onKill', effects: [{ action: 'plague', damage: 30, duration: 2500, radius: 150 }] },
    { name: '凋零风暴', type: 'active', rarity: 'epic', cooldown: 15000, effects: [{ action: 'plagueBlizzard', damage: 35, duration: 2500, radius: 170, poisonDamage: 5, poisonDuration: 3000, slowAmount: 0.2 }] },
  ],
  extFac_rune: [
    { name: '符文铭刻', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'critRate', op: 'add', value: 0.05 }, { stat: 'runeEffect', op: 'add', value: 0.1 }] },
    { name: '符文连锁', type: 'conditional', rarity: 'rare', trigger: 'onCrit', effects: [{ action: 'runeChain', damage: 30, radius: 140, chainCount: 3 }] },
    { name: '符文爆裂', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'runeChain', damage: 50, radius: 200, chainCount: 4 }] },
  ],
  extFac_necro: [
    { name: '亡者契约', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'maxHp', op: 'add', value: 0.08 }, { stat: 'necroCurseDamage', op: 'add', value: 0.05 }] },
    { name: '诅咒蔓延', type: 'conditional', rarity: 'rare', trigger: 'onKill', effects: [{ action: 'poisonSpread', damage: 20, radius: 140, duration: 2500 }] },
    { name: '尸爆术', type: 'active', rarity: 'epic', cooldown: 15000, effects: [{ action: 'explosion', damage: 45, radius: 180 }] },
  ],
  extFac_iceberg: [
    { name: '冰山装甲', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'defense', op: 'add', value: 0.1 }, { stat: 'slowChance', op: 'add', value: 0.05 }] },
    { name: '碎冰冲击', type: 'conditional', rarity: 'rare', trigger: 'onHit', effects: [{ action: 'frostNova', damage: 30, radius: 150, freezeDuration: 800 }] },
    { name: '冰山倾覆', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'glacierBreak', damage: 50, radius: 180, freezeDuration: 1200 }] },
  ],
  extFac_voidwalker: [
    { name: '虚空之速', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'attackSpeed', op: 'multiply', value: -0.08 }, { stat: 'dodgeChance', op: 'add', value: 0.02 }] },
    { name: '相位斩', type: 'conditional', rarity: 'rare', trigger: 'onDodge', effects: [{ action: 'voidStrike', damage: 35, radius: 140 }] },
    { name: '虚空崩裂', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'voidSphere', damage: 45, radius: 160, pullForce: 80 }] },
  ],
  extFac_alchemist: [
    { name: '炼金转化', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'goldBonus', op: 'add', value: 0.1 }, { stat: 'lifesteal', op: 'add', value: 0.03 }] },
    { name: '黄金诱惑', type: 'conditional', rarity: 'rare', trigger: 'onKill', effects: [{ action: 'midas', damage: 20, radius: 130, goldMult: 1.5 }] },
    { name: '贤者药剂', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'heal', amount: 30 }, { stat: 'attack', op: 'multiply', value: 0.15, duration: 5000 }] },
  ],
  extFac_berserker: [
    { name: '怒意积攒', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'attack', op: 'multiply', value: 0.08 }, { stat: 'critRate', op: 'add', value: 0.04 }] },
    { name: '狂怒反击', type: 'conditional', rarity: 'rare', trigger: 'onHit', effects: [{ action: 'enrage', duration: 3000, attackBoost: 0.2 }] },
    { name: '嗜血连斩', type: 'active', rarity: 'epic', cooldown: 13000, effects: [{ action: 'bloodNova', damage: 50, radius: 170 }] },
  ],
  extFac_hexblade: [
    { name: '咒刃淬炼', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'critMult', op: 'add', value: 0.2 }, { stat: 'critRate', op: 'add', value: 0.03 }] },
    { name: '咒印噬魂', type: 'conditional', rarity: 'rare', trigger: 'onCrit', effects: [{ action: 'venomStrike', damage: 30, radius: 140, poisonDuration: 2000 }] },
    { name: '万咒归一', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'runeExplosion', damage: 50, radius: 180 }] },
  ],
  extFac_titan: [
    { name: '泰坦体魄', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'maxHp', op: 'add', value: 0.15 }, { stat: 'defense', op: 'add', value: 0.08 }] },
    { name: '大地震颤', type: 'conditional', rarity: 'rare', trigger: 'onHit', effects: [{ action: 'earthquake', damage: 30, radius: 150 }] },
    { name: '泰坦重击', type: 'active', rarity: 'epic', cooldown: 15000, effects: [{ action: 'megatonSlam', damage: 60, radius: 190, stunDuration: 600 }] },
  ],
  extFac_hive: [
    { name: '蜂群增殖', type: 'passive', rarity: 'uncommon', effects: [{ stat: 'bulletCount', op: 'add', value: 1 }, { stat: 'poisonDamage', op: 'add', value: 2 }] },
    { name: '毒针齐射', type: 'conditional', rarity: 'rare', trigger: 'onHit', effects: [{ action: 'venomBite', damage: 20, radius: 130, count: 3 }] },
    { name: '蜂群风暴', type: 'active', rarity: 'epic', cooldown: 14000, effects: [{ action: 'tornado', damage: 35, duration: 2500, radius: 160 }] },
  ],
};

function hue(i: number): string {
  const h = (i * 37) % 360;
  return `hsl(${h},70%,55%)`;
}

function rarityAt(i: number): (typeof RARITIES)[number] {
  return RARITIES[Math.min(4, Math.floor(i / 5))];
}

export function applyMassContentExtension(): void {
  const cfg = (window as StgWindow).GAME_CONFIG;
  if (!cfg || (window as StgWindow)._massContentApplied) return;
  (window as StgWindow)._massContentApplied = true;

  // ---- 武器 x25 ----
  for (let i = 0; i < CONTENT_MANIFEST.weapons; i++) {
    const id = `ext_wep_${i}`;
    const pattern = WEAPON_PATTERNS[i % WEAPON_PATTERNS.length];
    const base: Record<string, unknown> = {
      id,
      name: WEAPON_NAMES[i],
      icon: ['⚔️', '🎯', '💫', '🔫', '⚡', '🌊', '🔥', '❄️'][i % 8],
      rarity: rarityAt(i),
      description: fmtWeapon(WEAPON_NAMES[i], pattern, i),
      pattern,
      fireRate: 120 + (i % 8) * 45,
      damage: 8 + (i % 6) * 3,
      bulletSpeed: 500 + (i % 10) * 40,
      bulletSize: 3 + (i % 3),
      bulletColor: hue(i),
      trailColor: hue(i + 60),
    };
    if (['spread', 'smartSpread', 'wave'].includes(pattern)) {
      base.bulletCount = 3 + (i % 5);
      base.spreadAngle = 20 + (i % 6) * 8;
    }
    if (pattern === 'homing') base.homingStrength = 0.02 + (i % 5) * 0.008;
    if (pattern === 'pierce') base.pierceCount = 2 + (i % 4);
    if (pattern === 'missile' || pattern === 'rocketLauncher') {
      base.homingStrength = 0.025;
      base.explosionRadius = 60 + (i % 4) * 15;
    }
    cfg.WEAPONS[id] = base;
  }

  // ---- 流派 x20 ----
  const FACTION_SIG_ACTIVES = [
    { action: 'nova', damage: 42, radius: 170 },
    { action: 'shockwave', damage: 38, radius: 150 },
    { action: 'lightning', damage: 55, count: 4 },
    { action: 'burstFire', bulletCount: 24, duration: 400 },
    { action: 'frostNova', damage: 48, radius: 190, freezeDuration: 1500 },
    { action: 'fireNova', damage: 50, radius: 200, burnDuration: 3000 },
    { action: 'heal', amount: 35 },
    { action: 'invincible', duration: 2000 },
    { action: 'timeSlow', amount: 0.35, duration: 3000 },
    { action: 'overdrive', damage: 0, duration: 5000 },
  ] as const;

  for (let fi = 0; fi < FACTION_THEMES.length; fi++) {
    const f = FACTION_THEMES[fi];
    const sigTpl = FACTION_SIG_ACTIVES[fi % FACTION_SIG_ACTIVES.length];
    const sigId = `${f.id}_signature`;
    cfg.SKILLS.push({
      id: sigId,
      name: `${f.name}·专属战技`,
      type: 'active',
      faction: f.id,
      rarity: 'epic',
      icon: f.name.split(' ')[0] || '💥',
      cooldown: 7000 + (fi % 5) * 1200,
      description: `${f.name}专属自动战技，冷却后自动释放`,
      effects: [{ ...sigTpl }],
    });
    cfg.FACTIONS[f.id] = {
      id: f.id,
      name: f.name,
      color: f.color,
      description: `${f.name}专属战斗流派，开局获得专属自动战技`,
      signatureActive: sigId,
      baseStats: {
        attackSpeed: 1.0,
        attack: 1.0,
        hp: 110,
        speed: 285,
        critRate: 0.05,
        critMult: 1.5,
        [f.stat]: f.val,
      },
      icon: f.name.split(' ')[0],
    };

    // 流派专属技能 x3 —— id 与 skills.js FACTION_SYSTEM.exclusiveSkills 对应
    const kit = FACTION_KITS[f.id];
    if (kit) {
      for (let ki = 0; ki < kit.length; ki++) {
        const k = kit[ki];
        const def: Record<string, unknown> = {
          id: `${f.id}_s${ki + 1}`,
          name: `${f.name}·${k.name}`,
          type: k.type,
          faction: f.id,
          rarity: k.rarity,
          icon: '✨',
          description: `${f.name}专属${k.name}`,
          effects: k.effects,
        };
        if (k.trigger) def.trigger = k.trigger;
        if (k.cooldown) def.cooldown = k.cooldown;
        cfg.SKILLS.push(def);
      }
    }
  }

  // ---- 技能 x75 (25 passive + 25 active + 25 conditional) ----
  if (!Array.isArray(cfg.SKILLS)) cfg.SKILLS = [];

  for (let i = 0; i < CONTENT_MANIFEST.passives; i++) {
    const fac = FACTION_THEMES[i % FACTION_THEMES.length];
    cfg.SKILLS.push({
      id: `ext_pass_${i}`,
      name: `强化·${fac.name.slice(2, 5)}${i + 1}`,
      type: 'passive',
      faction: fac.id,
      rarity: rarityAt(i),
      icon: '⬆️',
      description: `攻击力+${4 + (i % 5)}%，${fmtStat(fac.stat, fac.stat === 'bulletCount' || fac.stat === 'pickupRange' ? 'add' : 'multiply', fac.val)}`,
      effects: [
        { stat: 'attack', op: 'multiply', value: 0.04 + (i % 5) * 0.01 },
        { stat: fac.stat, op: fac.stat === 'bulletCount' || fac.stat === 'pickupRange' ? 'add' : 'multiply', value: fac.val },
      ],
    });
  }

  for (let i = 0; i < CONTENT_MANIFEST.actives; i++) {
    const tpl = ACTIVE_ACTIONS[i % ACTIVE_ACTIONS.length];
    const fac = FACTION_THEMES[i % FACTION_THEMES.length];
    cfg.SKILLS.push({
      id: `ext_act_${i}`,
      name: `战技·${fac.name.slice(2, 5)}${i + 1}`,
      type: 'active',
      faction: i % 3 === 0 ? 'any' : fac.id,
      rarity: rarityAt(i),
      icon: '💥',
      cooldown: 6000 + (i % 8) * 1500,
      description: fmtAction(tpl),
      effects: [{ ...tpl, damage: (tpl as { damage?: number }).damage ? (tpl as { damage: number }).damage + i * 2 : undefined }],
    });
  }

  for (let i = 0; i < CONTENT_MANIFEST.conditionals; i++) {
    const trigger = CONDITIONAL_TRIGGERS[i % CONDITIONAL_TRIGGERS.length];
    const fac = FACTION_THEMES[i % FACTION_THEMES.length];
    const eff =
      trigger === 'onKill'
        ? [{ action: 'heal', amount: 3 + (i % 5) }]
        : trigger === 'onHit'
          ? [{ stat: 'shieldAmount', op: 'add', value: 10 + i, duration: 4000 }]
          : trigger === 'onCrit'
            ? [{ stat: 'attack', op: 'multiply', value: 0.05, duration: 3000 }]
            : trigger === 'onDodge'
              ? [{ action: 'shockwave', damage: 25 + i, radius: 120 }]
              : [{ stat: 'attack', op: 'multiply', value: 0.15, duration: 5000 }];
    cfg.SKILLS.push({
      id: `ext_cond_${i}`,
      name: `秘术·${fac.name.slice(2, 5)}${i + 1}`,
      type: 'conditional',
      faction: fac.id,
      rarity: rarityAt(i),
      icon: '🔮',
      trigger,
      cooldown: 8000 + (i % 6) * 2000,
      description: fmtTrigger(trigger),
      effects: eff,
    });
  }

  // ---- 普通敌人 x20 ----
  const enemies = cfg.ENEMIES as Record<string, Record<string, unknown>>;
  for (let i = 0; i < CONTENT_MANIFEST.regularEnemies; i++) {
    const id = `ext_en_${i}`;
    const ai = ENEMY_AIS[i % ENEMY_AIS.length];
    const mov = MOVEMENTS[i % MOVEMENTS.length];
    enemies[id] = {
      type: id,
      name: `异种${['α', 'β', 'γ', 'δ', 'ε'][i % 5]}-${i + 1}`,
      hp: 40 + i * 12,
      speed: 45 + (i % 8) * 15,
      damage: 8 + (i % 6) * 3,
      score: 30 + i * 8,
      xp: 12 + i * 3,
      size: 12 + (i % 5) * 2,
      color: hue(i + 120),
      ai,
      fireRate: 500 + (i % 7) * 120,
      bulletSpeed: 220 + (i % 6) * 35,
      bulletDamage: 6 + (i % 5) * 2,
      bulletColor: hue(i + 180),
      bulletCount: 1 + (i % 4),
      spreadAngle: 15 + (i % 5) * 10,
      dropRate: 0.15 + (i % 5) * 0.03,
      movementPattern: mov,
      patternAmplitude: 80 + (i % 6) * 20,
      burstFire: i % 3 === 0,
    };
    cfg.WAVES.enemyPool[id] = { weight: 6 + (i % 8), minWave: 4 + Math.floor(i / 3) };
  }

  // ---- 命名敌人 x10 (W3-32)：AI/移动复用已实现分支，属性按原型平衡 ----
  const NAMED_ENEMIES: {
    id: string;
    name: string;
    ai: string;
    movementPattern: string;
    hp: number;
    speed: number;
    damage: number;
    score: number;
    xp: number;
    size: number;
    color: string;
    fireRate: number;
    bulletSpeed: number;
    bulletDamage: number;
    bulletColor: string;
    bulletCount?: number;
    spreadAngle?: number;
    dropRate: number;
    weight: number;
    minWave: number;
    targetY?: number;
    patternAmplitude?: number;
    teleportInterval?: number;
    chargeInterval?: number;
    explodeDamage?: number;
    explodeRadius?: number;
    spawnInterval?: number;
    spawnType?: string;
    maxMinions?: number;
    shieldHp?: number;
    shieldRegenDelay?: number;
    shieldRegenRate?: number;
    shieldColor?: string;
    splitCount?: number;
    splitType?: string;
    healAmount?: number;
    healInterval?: number;
    healRange?: number;
  }[] = [
    // 远程狙击系 —— 站桩狙击 + 8字盘旋
    {
      id: 'ext_nen_voidHunter', name: '虚空猎手', ai: 'sniper', movementPattern: 'figure8',
      hp: 100, speed: 40, damage: 18, score: 350, xp: 60,
      size: 14, color: '#7744cc',
      fireRate: 2600, bulletSpeed: 500, bulletDamage: 18, bulletColor: '#9966ee',
      targetY: 60, patternAmplitude: 90, dropRate: 0.3,
      weight: 7, minWave: 8,
    },
    // 机动系 —— 蜿蜒编织 + 正弦
    {
      id: 'ext_nen_shadowWeaver', name: '幽影织网者', ai: 'weaver', movementPattern: 'sineWave',
      hp: 70, speed: 95, damage: 12, score: 260, xp: 45,
      size: 11, color: '#55dd88',
      fireRate: 2200, bulletSpeed: 260, bulletDamage: 10, bulletColor: '#77ffaa',
      bulletCount: 2, spreadAngle: 20, patternAmplitude: 120, dropRate: 0.22,
      weight: 8, minWave: 5,
    },
    // 自杀系 —— 高速冲锋自爆 + 俯冲
    {
      id: 'ext_nen_annihilator', name: '湮灭使徒', ai: 'kamikaze', movementPattern: 'diveBomb',
      hp: 45, speed: 150, damage: 30, score: 300, xp: 50,
      size: 10, color: '#ff3355',
      fireRate: 0, bulletSpeed: 0, bulletDamage: 0, bulletColor: '#ff3355',
      explodeDamage: 35, explodeRadius: 90, patternAmplitude: 100, dropRate: 0.2,
      weight: 7, minWave: 10,
    },
    // 瞬移系 —— 周期闪现 + 折线
    {
      id: 'ext_nen_phaseRaider', name: '相位突袭者', ai: 'teleporter', movementPattern: 'zigzag',
      hp: 85, speed: 50, damage: 15, score: 320, xp: 55,
      size: 12, color: '#aa55ee',
      fireRate: 1800, bulletSpeed: 320, bulletDamage: 12, bulletColor: '#cc77ff',
      bulletCount: 3, spreadAngle: 30, teleportInterval: 2400, patternAmplitude: 100, dropRate: 0.26,
      weight: 8, minWave: 7,
    },
    // 冲锋系 —— 蓄力冲撞 + 直线
    {
      id: 'ext_nen_magCharger', name: '磁暴冲锋者', ai: 'charger', movementPattern: 'linear',
      hp: 95, speed: 70, damage: 20, score: 300, xp: 50,
      size: 13, color: '#ffdd44',
      fireRate: 0, bulletSpeed: 0, bulletDamage: 0, bulletColor: '#ffdd44',
      chargeInterval: 2000, patternAmplitude: 60, dropRate: 0.24,
      weight: 9, minWave: 5,
    },
    // 召唤系 —— 母体孵化 + 环轨
    {
      id: 'ext_nen_hiveMother', name: '虫巢母体', ai: 'spawner', movementPattern: 'circular',
      hp: 200, speed: 25, damage: 10, score: 400, xp: 70,
      size: 22, color: '#ccaa66',
      fireRate: 3000, bulletSpeed: 200, bulletDamage: 8, bulletColor: '#ddcc88',
      spawnInterval: 3000, spawnType: 'small', maxMinions: 4, patternAmplitude: 100, dropRate: 0.4,
      weight: 5, minWave: 10,
    },
    // 重型系 —— 重装碾压 + 直线
    {
      id: 'ext_nen_steelBulwark', name: '铁壁重装', ai: 'tank', movementPattern: 'linear',
      hp: 300, speed: 25, damage: 22, score: 450, xp: 80,
      size: 26, color: '#8899aa',
      fireRate: 2800, bulletSpeed: 180, bulletDamage: 15, bulletColor: '#99aabb',
      bulletCount: 4, spreadAngle: 35, patternAmplitude: 50, dropRate: 0.42,
      weight: 6, minWave: 12,
    },
    // 护盾系 —— 晶盾防御 + 折线
    {
      id: 'ext_nen_crystalGuard', name: '晶盾卫士', ai: 'shielder', movementPattern: 'zigzag',
      hp: 110, speed: 40, damage: 14, score: 330, xp: 55,
      size: 14, color: '#44aaff',
      fireRate: 2400, bulletSpeed: 240, bulletDamage: 10, bulletColor: '#66ccff',
      bulletCount: 2, spreadAngle: 25, patternAmplitude: 90, dropRate: 0.28,
      shieldHp: 60, shieldRegenDelay: 6000, shieldRegenRate: 12, shieldColor: '#88ddff',
      weight: 8, minWave: 7,
    },
    // 分裂系 —— 死亡分裂 + 8字
    {
      id: 'ext_nen_fissionSpore', name: '裂变孢子', ai: 'splitter', movementPattern: 'figure8',
      hp: 55, speed: 85, damage: 10, score: 200, xp: 35,
      size: 10, color: '#ff88aa',
      fireRate: 3200, bulletSpeed: 220, bulletDamage: 8, bulletColor: '#ff99bb',
      splitCount: 2, splitType: 'small', patternAmplitude: 80, dropRate: 0.18,
      weight: 8, minWave: 6,
    },
    // 辅助系 —— 治疗友军 + 正弦
    {
      id: 'ext_nen_lightHealer', name: '圣光疗愈者', ai: 'healer', movementPattern: 'sineWave',
      hp: 75, speed: 55, damage: 8, score: 260, xp: 45,
      size: 12, color: '#88ffaa',
      fireRate: 3000, bulletSpeed: 200, bulletDamage: 6, bulletColor: '#aaffcc',
      healAmount: 6, healInterval: 2000, healRange: 220, patternAmplitude: 100, dropRate: 0.24,
      weight: 6, minWave: 9,
    },
  ];
  for (const e of NAMED_ENEMIES) {
    const { id, weight, minWave, ...def } = e;
    enemies[id] = { type: id, ...def };
    cfg.WAVES.enemyPool[id] = { weight, minWave };
  }

  // ---- 主题新敌人 x12 (W4-39): 影蝶/晶刺虫/怨灵灯/分裂蛛/噬魂蝠/钢甲龟/召唤师/狂暴狼/幽灵刺客/传送魔/治愈蝶/光环使者 ----
  const NEW_ENEMIES_12: {
    id: string;
    name: string;
    ai: string;
    movementPattern?: string;
    hp: number;
    speed: number;
    damage: number;
    score: number;
    xp: number;
    size: number;
    color: string;
    fireRate: number;
    bulletSpeed: number;
    bulletDamage: number;
    bulletColor: string;
    bulletCount?: number;
    spreadAngle?: number;
    dropRate: number;
    weight: number;
    minWave: number;
    patternAmplitude?: number;
    targetY?: number;
    teleportInterval?: number;
    chargeInterval?: number;
    splitCount?: number;
    splitType?: string;
    shieldHp?: number;
    shieldRegenDelay?: number;
    shieldRegenRate?: number;
    shieldColor?: string;
    spawnInterval?: number;
    spawnType?: string;
    maxMinions?: number;
    berserkThreshold?: number;
    berserkSpeedBoost?: number;
    berserkFireRateBoost?: number;
    invisibleInterval?: number;
    invisibleDuration?: number;
    healAmount?: number;
    healInterval?: number;
    healRange?: number;
    vampireInterval?: number;
    auraRange?: number;
    auraDamageMult?: number;
    auraFireRateMult?: number;
  }[] = [
    // 影蝶 —— 正弦追踪(横向摆荡追尾玩家)
    {
      id: 'ext_nen_shadowMoth', name: '影蝶', ai: 'follow', movementPattern: 'sineWave',
      hp: 45, speed: 110, damage: 12, score: 150, xp: 24,
      size: 9, color: '#7766cc',
      fireRate: 2600, bulletSpeed: 240, bulletDamage: 9, bulletColor: '#9988ee',
      bulletCount: 1, spreadAngle: 0, patternAmplitude: 140, dropRate: 0.16,
      weight: 8, minWave: 5,
    },
    // 晶刺虫 —— 蓄力冲刺撞向玩家
    {
      id: 'ext_nen_crystalSpiker', name: '晶刺虫', ai: 'charger',
      hp: 70, speed: 55, damage: 20, score: 220, xp: 36,
      size: 12, color: '#55ddff',
      fireRate: 0, bulletSpeed: 0, bulletDamage: 0, bulletColor: '#55ddff',
      chargeInterval: 3200, dropRate: 0.2,
      weight: 7, minWave: 7,
    },
    // 怨灵灯 —— 悬浮于顶部,扇形散射鬼火
    {
      id: 'ext_nen_wraithLantern', name: '怨灵灯', ai: 'sniperElite',
      hp: 60, speed: 40, damage: 14, score: 280, xp: 46,
      size: 13, color: '#66ccaa',
      fireRate: 2400, bulletSpeed: 300, bulletDamage: 11, bulletColor: '#88eebb',
      bulletCount: 5, spreadAngle: 32, targetY: 70, dropRate: 0.24,
      weight: 7, minWave: 8,
    },
    // 分裂蛛 —— 死亡时分裂为两只小蛛
    {
      id: 'ext_nen_splitSpider', name: '分裂蛛', ai: 'splitter', movementPattern: 'figure8',
      hp: 55, speed: 90, damage: 12, score: 190, xp: 32,
      size: 11, color: '#ff88aa',
      fireRate: 3000, bulletSpeed: 220, bulletDamage: 8, bulletColor: '#ff99bb',
      splitCount: 2, splitType: 'small', patternAmplitude: 100, dropRate: 0.18,
      weight: 8, minWave: 6,
    },
    // 噬魂蝠 —— 追踪玩家,周期性吸血攻击
    {
      id: 'ext_nen_soulVampire', name: '噬魂蝠', ai: 'soulVampire', movementPattern: 'zigzag',
      hp: 65, speed: 105, damage: 16, score: 300, xp: 50,
      size: 10, color: '#aa2244',
      fireRate: 0, bulletSpeed: 0, bulletDamage: 0, bulletColor: '#cc2244',
      vampireInterval: 2800, patternAmplitude: 90, dropRate: 0.22,
      weight: 6, minWave: 9,
    },
    // 钢甲龟 —— 高额护盾,周期性再生
    {
      id: 'ext_nen_steelTurtle', name: '钢甲龟', ai: 'shielder',
      hp: 140, speed: 35, damage: 18, score: 340, xp: 58,
      size: 20, color: '#8899aa',
      fireRate: 2800, bulletSpeed: 180, bulletDamage: 12, bulletColor: '#99aabb',
      bulletCount: 2, spreadAngle: 25, dropRate: 0.3,
      shieldHp: 90, shieldRegenDelay: 4000, shieldRegenRate: 25, shieldColor: '#aabbcc',
      weight: 6, minWave: 10,
    },
    // 召唤师 —— 持续召唤魔仆助战
    {
      id: 'ext_nen_masterSummoner', name: '召唤师', ai: 'spawner',
      hp: 130, speed: 35, damage: 14, score: 380, xp: 64,
      size: 18, color: '#aa44ff',
      fireRate: 2600, bulletSpeed: 200, bulletDamage: 9, bulletColor: '#cc66ff',
      bulletCount: 2, spreadAngle: 20, dropRate: 0.35,
      spawnInterval: 3500, spawnType: 'medium', maxMinions: 4,
      weight: 5, minWave: 10,
    },
    // 狂暴狼 —— 低血时进入狂暴,速度与射速暴增
    {
      id: 'ext_nen_berserkWolf', name: '狂暴狼', ai: 'berserkWolf',
      hp: 120, speed: 95, damage: 20, score: 320, xp: 54,
      size: 14, color: '#ff5533',
      fireRate: 1800, bulletSpeed: 280, bulletDamage: 12, bulletColor: '#ff7744',
      bulletCount: 2, spreadAngle: 22, dropRate: 0.26,
      berserkThreshold: 0.3, berserkSpeedBoost: 1.9, berserkFireRateBoost: 0.45,
      weight: 7, minWave: 9,
    },
    // 幽灵刺客 —— 周期隐身潜行,现身瞬间突袭
    {
      id: 'ext_nen_ghostAssassin', name: '幽灵刺客', ai: 'invisible',
      hp: 75, speed: 100, damage: 18, score: 330, xp: 56,
      size: 11, color: '#aaaacc',
      fireRate: 2000, bulletSpeed: 300, bulletDamage: 12, bulletColor: '#ccccff',
      bulletCount: 2, spreadAngle: 15, dropRate: 0.26,
      invisibleInterval: 2500, invisibleDuration: 1800,
      weight: 6, minWave: 9,
    },
    // 传送魔 —— 周期闪现,传送后释放追踪弹
    {
      id: 'ext_nen_teleportDemon', name: '传送魔', ai: 'teleportDemon',
      hp: 85, speed: 60, damage: 16, score: 340, xp: 58,
      size: 13, color: '#cc44ff',
      fireRate: 2200, bulletSpeed: 280, bulletDamage: 11, bulletColor: '#dd66ff',
      bulletCount: 1, spreadAngle: 0, dropRate: 0.28,
      teleportInterval: 2600,
      weight: 6, minWave: 8,
    },
    // 治愈蝶 —— 持续治疗范围内友军
    {
      id: 'ext_nen_healButterfly', name: '治愈蝶', ai: 'healer',
      hp: 60, speed: 65, damage: 8, score: 240, xp: 40,
      size: 9, color: '#88ffaa',
      fireRate: 3000, bulletSpeed: 180, bulletDamage: 6, bulletColor: '#aaffcc',
      bulletCount: 1, spreadAngle: 0, dropRate: 0.22,
      healAmount: 7, healInterval: 1800, healRange: 240,
      weight: 6, minWave: 9,
    },
    // 光环使者 —— 为周围敌群施加伤害/射速增益光环
    {
      id: 'ext_nen_auraBearer', name: '光环使者', ai: 'auraBearer',
      hp: 90, speed: 45, damage: 10, score: 300, xp: 50,
      size: 14, color: '#ff66ff',
      fireRate: 2600, bulletSpeed: 200, bulletDamage: 8, bulletColor: '#ff88ff',
      bulletCount: 2, spreadAngle: 20, dropRate: 0.24,
      auraRange: 220, auraDamageMult: 1.35, auraFireRateMult: 0.65,
      weight: 5, minWave: 11,
    },
  ];
  for (const e of NEW_ENEMIES_12) {
    const { id, weight, minWave, ...def } = e;
    enemies[id] = { type: id, ...def };
    cfg.WAVES.enemyPool[id] = { weight, minWave };
  }

  // ---- 中Boss x12 ----
  const midNames = [
    '熔岩巨兽', '冰霜督军', '雷暴执政官', '虚空先驱', '瘟疫母体', '钢铁毁灭者',
    '暗影巨像', '晶石泰坦', '风暴领主', '血月狂徒', '机巧巨兵', '时序看守者',
  ];
  for (let i = 0; i < CONTENT_MANIFEST.midBosses; i++) {
    const id = `ext_mid_${i}`;
    const ai = ['tank', 'spawner', 'chaos', 'sniperElite', 'charger', 'titan'][i % 6];
    enemies[id] = {
      type: id,
      name: midNames[i],
      hp: 2200 + i * 350,
      speed: 18 + (i % 4) * 8,
      damage: 28 + i * 4,
      score: 800 + i * 120,
      xp: 150 + i * 25,
      size: 32 + (i % 4) * 4,
      color: hue(i + 200),
      ai: ai === 'titan' ? 'tank' : ai,
      fireRate: 400 + (i % 5) * 100,
      bulletSpeed: 200 + (i % 6) * 30,
      bulletDamage: 14 + (i % 4) * 3,
      bulletColor: hue(i + 240),
      bulletCount: 4 + (i % 5),
      spreadAngle: 25 + (i % 4) * 15,
      dropRate: 0.55,
      isMidBoss: true,
      movementPattern: MOVEMENTS[i % MOVEMENTS.length],
      patternAmplitude: 100 + i * 10,
      shieldHp: i % 3 === 0 ? 150 + i * 20 : 0,
      spawnInterval: ai === 'spawner' ? 2500 : undefined,
    };
    cfg.WAVES.enemyPool[id] = { weight: 3 + (i % 3), minWave: 12 + i };
  }

  // ---- 波次Boss x8 (ENEMIES 出战) ----
  const waveBossDefs = [
    { id: 'boss_ext_titan', name: '泰坦毁灭者', ai: 'boss', hp: 7500, color: '#aa6644' },
    { id: 'boss_ext_void', name: '虚空执政官', ai: 'boss_phantom', hp: 8200, color: '#6644aa' },
    { id: 'boss_ext_flame', name: '炼狱龙王', ai: 'boss_dragon', hp: 9500, color: '#ff4400' },
    { id: 'boss_ext_crystal', name: '晶石守护神', ai: 'boss_guardian', hp: 8800, color: '#88aaff' },
    { id: 'boss_ext_plague', name: '瘟疫编织者', ai: 'boss_summoner', hp: 7000, color: '#66aa44' },
    { id: 'boss_ext_storm', name: '雷暴暴君', ai: 'boss_dragon', hp: 10200, color: '#ffcc00' },
    { id: 'boss_ext_shadow', name: '暗影大公', ai: 'boss_phantom', hp: 8600, color: '#333355' },
    { id: 'boss_ext_steel', name: '钢铁要塞', ai: 'boss_guardian', hp: 11000, color: '#888899' },
  ];
  const waveBossRotation: string[] = [
    'boss', 'boss_guardian', 'boss_summoner', 'boss_dragon', 'boss_phantom',
    // 扩展 BOSS(config.js ENEMIES 已补模板,含专属 AI 与 specialAttack)
    'boss_tank', 'boss_void', 'boss_steelColossus', 'boss_shadowAssassin',
    'boss_elementLord', 'boss_hiveMother', 'boss_timeLord',
  ];
  for (const b of waveBossDefs) {
    enemies[b.id] = {
      type: b.id,
      name: b.name,
      hp: b.hp,
      speed: 28,
      damage: 38,
      score: 9000,
      xp: 700,
      size: 52,
      color: b.color,
      ai: b.ai,
      fireRate: 550,
      bulletSpeed: 240,
      bulletDamage: 16,
      bulletColor: b.color,
      bulletCount: 10,
      spreadAngle: 360,
      dropRate: 1.0,
      phases: [
        { hpThreshold: 0.66, bulletCount: 14, fireRate: 450, bulletSpeed: 270 },
        { hpThreshold: 0.33, bulletCount: 18, fireRate: 350, bulletSpeed: 300 },
      ],
    };
    waveBossRotation.push(b.id);
    if (!cfg.BOSSES) cfg.BOSSES = {};
    (cfg.BOSSES as Record<string, unknown>)[b.id] = {
      id: b.id,
      name: b.name,
      icon: '👹',
      color: b.color,
      size: 52,
      baseHp: b.hp,
      baseDamage: 38,
      baseSpeed: 28,
      score: 9000,
      xp: 700,
      phases: enemies[b.id].phases,
      dropGuaranteed: ['weaponCrate'],
    };
  }

  // ---- 最终Boss x3 ----
  const finalDefs = [
    { id: 'boss_final_seraph', name: '终焉炽天使', wave: 50, ai: 'boss_dragon', hp: 18000, color: '#ffee88', icon: '👼' },
    { id: 'boss_final_omega', name: '欧米伽核心', wave: 100, ai: 'boss', hp: 28000, color: '#ff2244', icon: 'Ω' },
    { id: 'boss_final_apocalypse', name: '天启审判者', wave: 150, ai: 'boss_phantom', hp: 40000, color: '#aa00ff', icon: '☄️' },
  ];
  const finalBossWaves: Record<number, string> = {};
  for (const fb of finalDefs) {
    enemies[fb.id] = {
      type: fb.id,
      name: fb.name,
      hp: fb.hp,
      speed: 32,
      damage: 55,
      score: 50000,
      xp: 3000,
      size: 68,
      color: fb.color,
      ai: fb.ai,
      fireRate: 400,
      bulletSpeed: 300,
      bulletDamage: 28,
      bulletColor: fb.color,
      bulletCount: 14,
      spreadAngle: 360,
      dropRate: 1.0,
      isFinalBoss: true,
      phases: [
        { hpThreshold: 0.75, bulletCount: 18, fireRate: 350, bulletSpeed: 320 },
        { hpThreshold: 0.5, bulletCount: 22, fireRate: 280, bulletSpeed: 360 },
        { hpThreshold: 0.25, bulletCount: 28, fireRate: 200, bulletSpeed: 400 },
      ],
    };
    finalBossWaves[fb.wave] = fb.id;
    (cfg.BOSSES as Record<string, unknown>)[fb.id] = {
      id: fb.id,
      name: fb.name,
      icon: fb.icon,
      color: fb.color,
      size: 68,
      baseHp: fb.hp,
      baseDamage: 55,
      baseSpeed: 32,
      score: 50000,
      xp: 3000,
      isFinalBoss: true,
      phases: enemies[fb.id].phases,
      dropGuaranteed: ['weaponCrate', 'fusionCore', 'overloadCore'],
    };
  }

  cfg.WAVE_BOSS_ROTATION = waveBossRotation;
  cfg.FINAL_BOSS_WAVES = finalBossWaves;
  cfg.MID_BOSS_WAVES = [7, 14, 21, 28, 35, 42, 49, 56, 63, 70, 77, 84];

  // 精英波次模板追加中Boss
  const groups = cfg.WAVES.spawnRules.groups;
  const lateGroup = groups[groups.length - 1];
  if (lateGroup?.templates) {
    for (let i = 0; i < 6; i++) {
      lateGroup.templates.push({
        enemy: `ext_mid_${i}`,
        count: 1,
        spacing: 0,
        pattern: 'single',
      });
    }
  }

  // 无尽难度参数
  if (!cfg.ENDLESS_MODE) cfg.ENDLESS_MODE = {};
  Object.assign(cfg.ENDLESS_MODE, {
    postWave30DiffScale: 1.085,
    postWave30SpawnAccel: 1.02,
    postWave50HpScale: 1.05,
    enemyRegenStartWave: 35,
    volatileStartWave: 45,
  });
}

interface StgWindow extends Window {
  GAME_CONFIG?: {
    WEAPONS: Record<string, unknown>;
    SKILLS: unknown[];
    FACTIONS: Record<string, unknown>;
    ENEMIES: Record<string, Record<string, unknown>>;
    BOSSES?: Record<string, unknown>;
    WAVES: {
      enemyPool: Record<string, { weight: number; minWave: number }>;
      spawnRules: { groups: { templates: unknown[] }[] };
    };
    WAVE_BOSS_ROTATION?: string[];
    FINAL_BOSS_WAVES?: Record<number, string>;
    MID_BOSS_WAVES?: number[];
    ENDLESS_MODE?: Record<string, number>;
  };
  _massContentApplied?: boolean;
}

declare const window: StgWindow;
