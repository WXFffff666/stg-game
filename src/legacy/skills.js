/**
 * STG Game - Skill Manager
 * XP tracking, level-up, random skill selection, passive/active/conditional effects.
 *
 * Global: window.SkillManager
 * Dependencies: window.GAME_CONFIG, window.game, window.Player, window.Bullet
 */

// ====================================================================
//  FACTION SYSTEM — Core passives, exclusive skills, ultimate talents
// ====================================================================
var FACTION_SYSTEM = {
  attackSpeed: {
    corePassive: { effects: [{ stat: 'attackSpeed', op: 'multiply', value: -0.15 }, { stat: 'attack', op: 'multiply', value: 0.1 }] },
    exclusiveSkills: ['as_dual_wield', 'as_frenzy', 'as_machine_gun'],
    ultimate: { id: 'ut_attackSpeed', name: '⚡ 弹幕终结', faction: 'attackSpeed', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '极致攻速的终极形态',
      effects: [{ stat: 'attackSpeed', op: 'multiply', value: -0.5 }, { stat: 'ricochet', op: 'add', value: 3 }],
      visualColor: '#ffdd00', visualType: 'lightning' }
  },
  counter: {
    corePassive: { effects: [{ stat: 'defense', op: 'add', value: 0.1 }, { stat: 'reflectDamage', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['ct_thorns', 'ct_fortify', 'ct_retaliate'],
    ultimate: { id: 'ut_counter', name: '🛡️ 不灭壁垒', faction: 'counter', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '铜墙铁壁，无坚不摧',
      effects: [{ stat: 'defense', op: 'multiply', value: 0.5 }, { stat: 'reflectDamage', op: 'multiply', value: 1.0 }],
      visualColor: '#ff6644', visualType: 'fire' }
  },
  crit: {
    corePassive: { effects: [{ stat: 'critRate', op: 'add', value: 0.1 }, { stat: 'critMult', op: 'add', value: 0.5 }] },
    exclusiveSkills: ['cr_deadly', 'cr_execute', 'cr_chain_crit'],
    ultimate: { id: 'ut_crit', name: '💥 致命审判', faction: 'crit', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '每一击都是致命一击',
      effects: [{ stat: 'critRate', op: 'add', value: 0.3 }, { stat: 'critAoeDamage', op: 'set', value: 50 }, { stat: 'critAoeRadius', op: 'set', value: 150 }],
      visualColor: '#ff0000', visualType: 'fire' }
  },
  summon: {
    corePassive: { effects: [{ stat: 'drones', op: 'add', value: 1 }, { stat: 'droneDamage', op: 'add', value: 0.15 }] },
    exclusiveSkills: ['sm_drone_plus', 'sm_drone_dmg', 'sm_drone_speed'],
    ultimate: { id: 'ut_summon', name: '🛸 蜂群意识', faction: 'summon', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '浮游炮进化为蜂群',
      effects: [{ stat: 'drones', op: 'add', value: 3 }, { stat: 'droneDamage', op: 'multiply', value: 1.0 }, { stat: 'droneBlock', op: 'set', value: true }],
      visualColor: '#aa66ff', visualType: 'holy' }
  },
  elemental: {
    corePassive: { effects: [{ stat: 'burnDamage', op: 'add', value: 3 }, { stat: 'burnDuration', op: 'add', value: 500 }] },
    exclusiveSkills: ['el_burn', 'el_fire_trail', 'el_explosion'],
    ultimate: { id: 'ut_elemental', name: '🔥 凤凰涅槃', faction: 'elemental', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '浴火重生，烈焰吞噬一切',
      effects: [{ stat: 'burnDamage', op: 'multiply', value: 2.0 }, { stat: 'burnSpread', op: 'set', value: true }, { stat: 'fireTrail', op: 'set', value: true }],
      visualColor: '#ff8800', visualType: 'fire' }
  },
  lifesteal: {
    corePassive: { effects: [{ stat: 'lifesteal', op: 'add', value: 0.05 }, { stat: 'maxHpBonus', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['ls_vampire', 'ls_blood_rage', 'ls_overheal'],
    ultimate: { id: 'ut_lifesteal', name: '🩸 血族之王', faction: 'lifesteal', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '鲜血之力觉醒，不死不灭',
      effects: [{ stat: 'lifesteal', op: 'add', value: 0.3 }, { stat: 'overheal', op: 'set', value: 0.5 }, { stat: 'healOnKill', op: 'add', value: 10 }],
      visualColor: '#ff3366', visualType: 'poison' }
  },
  shield: {
    corePassive: { effects: [{ stat: 'shieldAmount', op: 'add', value: 15 }, { stat: 'shieldRegen', op: 'add', value: 0.5 }] },
    exclusiveSkills: ['sh_bigger', 'sh_regen', 'sh_reflect'],
    ultimate: { id: 'ut_shield', name: '🔮 绝对防御', faction: 'shield', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '护盾进化为绝对防御',
      effects: [{ stat: 'shieldAmount', op: 'multiply', value: 1.0 }, { stat: 'shieldRegen', op: 'multiply', value: 2.0 }, { stat: 'shieldReflect', op: 'multiply', value: 1.0 }],
      visualColor: '#44aaff', visualType: 'ice' }
  },
  poison: {
    corePassive: { effects: [{ stat: 'poisonDamage', op: 'add', value: 3 }, { stat: 'poisonSpread', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['ps_venom', 'ps_contagion', 'ps_weakness'],
    ultimate: { id: 'ut_poison', name: '☠️ 瘟疫领主', faction: 'poison', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '瘟疫蔓延，万物凋零',
      effects: [{ stat: 'poisonDamage', op: 'multiply', value: 2.0 }, { stat: 'poisonVulnerability', op: 'set', value: 0.5 }],
      visualColor: '#55cc44', visualType: 'poison' }
  },
  ice: {
    corePassive: { effects: [{ stat: 'slowChance', op: 'add', value: 0.1 }, { stat: 'freezeChance', op: 'add', value: 0.03 }] },
    exclusiveSkills: ['ic_frost', 'ic_freeze', 'ic_shatter'],
    ultimate: { id: 'ut_ice', name: '❄️ 冰封王座', faction: 'ice', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '绝对零度，万物冻结',
      effects: [{ stat: 'freezeChance', op: 'add', value: 0.3 }, { stat: 'frozenExplode', op: 'set', value: true }, { stat: 'slowAura', op: 'set', value: 0.3 }],
      visualColor: '#66ddff', visualType: 'ice' }
  },
  barrage: {
    corePassive: { effects: [{ stat: 'extraBullets', op: 'add', value: 1 }, { stat: 'bulletSize', op: 'multiply', value: 0.1 }] },
    exclusiveSkills: ['bg_spread', 'bg_wide', 'bg_piercing'],
    ultimate: { id: 'ut_barrage', name: '🌊 弹幕地狱', faction: 'barrage', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '弹幕覆盖天地，无处可逃',
      effects: [{ stat: 'bulletCount', op: 'multiply', value: 2.0 }, { stat: 'bulletSize', op: 'multiply', value: 1.0 }, { stat: 'bulletExplosion', op: 'set', value: { damage: 20, radius: 60 } }],
      visualColor: '#ff66aa', visualType: 'fire' }
  },
  gravity: {
    corePassive: { effects: [{ stat: 'gravityRadius', op: 'add', value: 30 }, { stat: 'gravitySlow', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['gv_weight', 'gv_crush', 'gv_singularity'],
    ultimate: { id: 'ut_gravity', name: '🌌 奇点坍缩', faction: 'gravity', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '引力场坍缩为奇点',
      effects: [{ stat: 'gravityRadius', op: 'multiply', value: 1.0 }, { stat: 'gravityDamage', op: 'multiply', value: 2.0 }, { stat: 'gravityPull', op: 'set', value: 150 }],
      visualColor: '#8866cc', visualType: 'holy' }
  },
  void: {
    corePassive: { effects: [{ stat: 'voidExecuteThreshold', op: 'add', value: 0.03 }, { stat: 'voidDamage', op: 'add', value: 3 }] },
    exclusiveSkills: ['vd_voidTouch', 'vd_consume', 'vd_annihilate'],
    ultimate: { id: 'ut_void', name: '🕳️ 深渊之门', faction: 'void', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '虚空之力觉醒，万物归于虚无',
      effects: [{ stat: 'voidExecuteThreshold', op: 'add', value: 0.2 }, { stat: 'voidExecuteHeal', op: 'set', value: true }, { stat: 'voidDamage', op: 'multiply', value: 2.0 }],
      visualColor: '#220044', visualType: 'holy' }
  },
  thunder: {
    corePassive: { effects: [{ stat: 'chainLightningChance', op: 'add', value: 0.1 }, { stat: 'chainDamage', op: 'multiply', value: 0.15 }] },
    exclusiveSkills: ['th_charged', 'th_arc', 'th_overcharge'],
    ultimate: { id: 'ut_thunder', name: '🌩️ 雷神降临', faction: 'thunder', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '雷神之力觉醒，电击万物',
      effects: [{ stat: 'chainCount', op: 'multiply', value: 2.0 }, { stat: 'chainDamage', op: 'multiply', value: 1.0 }, { stat: 'chainRange', op: 'multiply', value: 1.0 }],
      visualColor: '#ffff00', visualType: 'lightning' }
  },
  wind: {
    corePassive: { effects: [{ stat: 'speed', op: 'multiply', value: 0.08 }, { stat: 'dodgeChance', op: 'add', value: 0.03 }] },
    exclusiveSkills: ['wd_tailwind', 'wd_gust', 'wd_cyclone'],
    ultimate: { id: 'ut_wind', name: '🍃 暴风之眼', faction: 'wind', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '风之极致，无形无相',
      effects: [{ stat: 'speed', op: 'multiply', value: 0.5 }, { stat: 'dodgeChance', op: 'add', value: 0.2 }, { stat: 'dodgeShockwave', op: 'set', value: { damage: 40, radius: 200 } }],
      visualColor: '#88ff88', visualType: 'poison' }
  },
  shadow: {
    corePassive: { effects: [{ stat: 'dodgeChance', op: 'add', value: 0.03 }, { stat: 'stealthDamageBonus', op: 'add', value: 0.3 }] },
    exclusiveSkills: ['sd_darkCloak', 'sd_ambush', 'sd_shadowStep'],
    ultimate: { id: 'ut_shadow', name: '🌑 暗影之主', faction: 'shadow', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '暗影之力完全觉醒',
      effects: [{ stat: 'stealthDuration', op: 'multiply', value: 2.0 }, { stat: 'stealthDamageBonus', op: 'multiply', value: 2.0 }, { stat: 'dodgeChance', op: 'add', value: 0.15 }],
      visualColor: '#111166', visualType: 'holy' }
  },
  holy: {
    corePassive: { effects: [{ stat: 'healAuraAmount', op: 'add', value: 0.5 }, { stat: 'bossDamageBonus', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['hy_blessing', 'hy_smite', 'hy_holyNova'],
    ultimate: { id: 'ut_holy', name: '✨ 神圣审判', faction: 'holy', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '圣光净化一切邪恶',
      effects: [{ stat: 'healAuraAmount', op: 'multiply', value: 2.0 }, { stat: 'bossDamageBonus', op: 'multiply', value: 2.0 }, { stat: 'healOnHit', op: 'set', value: 3 }],
      visualColor: '#ffffcc', visualType: 'holy' }
  },
  blood: {
    corePassive: { effects: [{ stat: 'hpRegen', op: 'add', value: 0.5 }, { stat: 'bloodRageDamage', op: 'add', value: 0.15 }] },
    exclusiveSkills: ['bd_bloodletting', 'bd_bloodFrenzy', 'bd_crimsonPact'],
    ultimate: { id: 'ut_blood', name: '🩸 血之帝王', faction: 'blood', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '以血为代价，换取无上力量',
      effects: [{ stat: 'bloodEmperor', op: 'set', value: true }, { stat: 'lifesteal', op: 'add', value: 0.25 }],
      visualColor: '#cc0000', visualType: 'fire' }
  },
  magnet: {
    corePassive: { effects: [{ stat: 'pickupRange', op: 'add', value: 30 }, { stat: 'bulletRepelChance', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['mg_polarize', 'mg_attract', 'mg_magneticField'],
    ultimate: { id: 'ut_magnet', name: '🧲 万磁之王', faction: 'magnet', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '磁力掌控万物',
      effects: [{ stat: 'pickupRange', op: 'multiply', value: 4.0 }, { stat: 'bulletRepelChance', op: 'set', value: 1.0 }, { stat: 'itemAutoAttract', op: 'set', value: true }],
      visualColor: '#cc44cc', visualType: 'holy' }
  },
  mirror: {
    corePassive: { effects: [{ stat: 'damageRedirect', op: 'add', value: 0.1 }, { stat: 'decoyDuration', op: 'add', value: 500 }] },
    exclusiveSkills: ['mr_reflection', 'mr_mirage', 'mr_shatter'],
    ultimate: { id: 'ut_mirror', name: '🪞 镜花水月', faction: 'mirror', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '虚实难辨，真假莫测',
      effects: [{ stat: 'decoyCount', op: 'add', value: 3 }, { stat: 'decoyDamage', op: 'set', value: 1.0 }, { stat: 'damageRedirect', op: 'add', value: 0.4 }],
      visualColor: '#aaccee', visualType: 'ice' }
  },
  time: {
    corePassive: { effects: [{ stat: 'cooldownReduction', op: 'add', value: 0.05 }, { stat: 'timeSlowAmount', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['tm_haste', 'tm_rewind', 'tm_timeFreeze'],
    ultimate: { id: 'ut_time', name: '⏳ 时间领主', faction: 'time', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '掌控时间之力，逆转乾坤',
      effects: [{ stat: 'enemySlow', op: 'set', value: 0.5 }, { stat: 'cooldownReduction', op: 'add', value: 0.75 }, { stat: 'timeSlowAmount', op: 'multiply', value: 1.0 }],
      visualColor: '#ccbb88', visualType: 'holy' }
  },
  fury: {
    corePassive: { effects: [{ stat: 'lowHpBonus', op: 'add', value: 0.1 }, { stat: 'attack', op: 'multiply', value: 0.1 }] },
    exclusiveSkills: ['fr_berserk', 'fr_lastStand', 'fr_rage'],
    ultimate: { id: 'ut_fury', name: '💢 不灭狂怒', faction: 'fury', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '怒火焚天，不死不休',
      effects: [{ stat: 'lowHpBonus', op: 'add', value: 1.0 }, { stat: 'rageThreshold', op: 'add', value: 0.3 }, { stat: 'attackSpeed', op: 'multiply', value: -0.3 }],
      visualColor: '#ff0044', visualType: 'fire' }
  },
  luck: {
    corePassive: { effects: [{ stat: 'luckBonus', op: 'add', value: 0.05 }, { stat: 'critRate', op: 'add', value: 0.03 }] },
    exclusiveSkills: ['lk_fortune', 'lk_jackpot', 'lk_miracle'],
    ultimate: { id: 'ut_luck', name: '🍀 命运之子', faction: 'luck', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '天命所归，万事皆顺',
      effects: [{ stat: 'luckBonus', op: 'add', value: 0.5 }, { stat: 'critRate', op: 'add', value: 0.25 }, { stat: 'dropRateBonus', op: 'add', value: 0.5 }, { stat: 'luckyDodge', op: 'set', value: 0.15 }],
      visualColor: '#44ff44', visualType: 'holy' }
  },
  sonic: {
    corePassive: { effects: [{ stat: 'sonicDamage', op: 'add', value: 0.15 }, { stat: 'sonicRadius', op: 'add', value: 20 }] },
    exclusiveSkills: ['sn_wave', 'sn_echo', 'sn_resonance'],
    ultimate: { id: 'ut_sonic', name: '🔊 毁灭共鸣', faction: 'sonic', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '音波共鸣达到极致，万物共振碎裂',
      effects: [{ stat: 'sonicDamage', op: 'multiply', value: 2.0 }, { stat: 'sonicRadius', op: 'multiply', value: 1.0 }, { stat: 'sonicStun', op: 'set', value: 1000 }],
      visualColor: '#ff88ff', visualType: 'holy' }
  },
  rune: {
    corePassive: { effects: [{ stat: 'runeDrop', op: 'add', value: 0.05 }, { stat: 'runeEffect', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['rn_mark', 'rn_chain', 'rn_explosion'],
    ultimate: { id: 'ut_rune', name: '🔮 符文之主', faction: 'rune', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '符文之力觉醒，印记永驻',
      effects: [{ stat: 'runeDrop', op: 'multiply', value: 2.0 }, { stat: 'runeDuration', op: 'multiply', value: 2.0 }, { stat: 'runeNova', op: 'set', value: { damage: 60, radius: 250 } }],
      visualColor: '#ffaa44', visualType: 'holy' }
  },
  star: {
    corePassive: { effects: [{ stat: 'chargeRate', op: 'add', value: 1 }, { stat: 'attack', op: 'multiply', value: 0.05 }] },
    exclusiveSkills: ['st_charge', 'st_burst', 'st_shower'],
    ultimate: { id: 'ut_star', name: '⭐ 超新星', faction: 'star', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '星辰之力爆发，照亮一切黑暗',
      effects: [{ stat: 'chargeRate', op: 'multiply', value: 3.0 }, { stat: 'starBurstDamage', op: 'multiply', value: 2.0 }, { stat: 'starBurstHeal', op: 'set', value: 30 }],
      visualColor: '#ffffaa', visualType: 'lightning' }
  },
  darkGold: {
    corePassive: { effects: [{ stat: 'goldBonus', op: 'add', value: 0.1 }, { stat: 'goldOnHit', op: 'add', value: 1 }] },
    exclusiveSkills: ['dg_goldRush', 'dg_midas', 'dg_magnet'],
    ultimate: { id: 'ut_darkGold', name: '💰 黄金帝王', faction: 'darkGold', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '万物皆可化金，财富即力量',
      effects: [{ stat: 'goldBonus', op: 'multiply', value: 3.0 }, { stat: 'goldDamageConvert', op: 'set', value: 0.15 }, { stat: 'goldShield', op: 'set', value: { amount: 50, regen: 2 } }],
      visualColor: '#ffcc00', visualType: 'holy' }
  },
  minion: {
    corePassive: { effects: [{ stat: 'minionCount', op: 'add', value: 1 }, { stat: 'minionDamage', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['mn_bloodOrb', 'mn_minionDmg', 'mn_minionCount'],
    ultimate: { id: 'ut_minion', name: '👹 魔仆军团', faction: 'minion', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '鲜血之力觉醒，魔仆大军降临',
      effects: [{ stat: 'minionCount', op: 'add', value: 3 }, { stat: 'minionDamage', op: 'multiply', value: 1.5 }, { stat: 'bloodOrbHeal', op: 'set', value: 15 }],
      visualColor: '#ff4488', visualType: 'fire' }
  },
  data: {
    corePassive: { effects: [{ stat: 'weakPointChance', op: 'add', value: 0.05 }, { stat: 'weakPointBonus', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['dt_weakScan', 'dt_critBonus', 'dt_scanRange'],
    ultimate: { id: 'ut_data', name: '📊 全知之眼', faction: 'data', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '数据之力完全解析，洞悉一切弱点',
      effects: [{ stat: 'weakPointChance', op: 'set', value: 0.8 }, { stat: 'weakPointBonus', op: 'multiply', value: 2.0 }, { stat: 'scanCritGuarantee', op: 'set', value: true }],
      visualColor: '#00ffcc', visualType: 'holy' }
  },
  storm: {
    corePassive: { effects: [{ stat: 'windWallRadius', op: 'add', value: 20 }, { stat: 'windPushForce', op: 'add', value: 25 }] },
    exclusiveSkills: ['sm_wall', 'sm_gust', 'sm_tornado'],
    ultimate: { id: 'ut_storm', name: '🌪️ 风暴领主', faction: 'storm', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '风暴之力觉醒，龙卷风暴席卷战场',
      effects: [{ stat: 'windWallRadius', op: 'multiply', value: 2.0 }, { stat: 'windPushForce', op: 'multiply', value: 2.0 }, { stat: 'tornadoChance', op: 'add', value: 0.5 }],
      visualColor: '#88ffcc', visualType: 'poison' }
  },
  soul: {
    corePassive: { effects: [{ stat: 'maxSouls', op: 'add', value: 10 }, { stat: 'soulBonus', op: 'add', value: 0.01 }] },
    exclusiveSkills: ['so_collect', 'so_burst', 'so_siphon'],
    ultimate: { id: 'ut_soul', name: '👻 灵魂收割者', faction: 'soul', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '灵魂之力完全觉醒，万物灵魂归于己身',
      effects: [{ stat: 'maxSouls', op: 'multiply', value: 2.0 }, { stat: 'soulBonus', op: 'multiply', value: 3.0 }, { stat: 'soulExplosion', op: 'set', value: { damage: 40, radius: 200 } }],
      visualColor: '#cc88ff', visualType: 'holy' }
  },
  genesis: {
    corePassive: { effects: [{ stat: 'buffDuration', op: 'add', value: 5000 }, { stat: 'attack', op: 'multiply', value: 0.05 }] },
    exclusiveSkills: ['ge_chaos', 'ge_creation', 'ge_entropy'],
    ultimate: { id: 'ut_genesis', name: '🌌 创世神', faction: 'genesis', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '混沌创世之力觉醒，随机增益变为三倍',
      effects: [{ stat: 'randomBuffInterval', op: 'multiply', value: -0.5 }, { stat: 'buffDuration', op: 'multiply', value: 2.0 }, { stat: 'genesisMultiBuff', op: 'set', value: 3 }],
      visualColor: '#ffffff', visualType: 'holy' }
  },
  nature: {
    corePassive: { effects: [{ stat: 'regenRate', op: 'add', value: 0.003 }, { stat: 'thornDamage', op: 'add', value: 0.15 }] },
    exclusiveSkills: ['nt_regeneration', 'nt_thorns', 'nt_vineRoot'],
    ultimate: { id: 'ut_nature', name: '🌿 自然之怒', faction: 'nature', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '自然之力完全觉醒，万物复苏生生不息',
      effects: [{ stat: 'regenRate', op: 'multiply', value: 2.0 }, { stat: 'thornDamage', op: 'multiply', value: 2.0 }, { stat: 'vineRootChance', op: 'set', value: 0.5 }],
      visualColor: '#44ff88', visualType: 'holy' }
  },
  psychic: {
    corePassive: { effects: [{ stat: 'markChance', op: 'add', value: 0.1 }, { stat: 'markBonus', op: 'add', value: 0.2 }] },
    exclusiveSkills: ['ps_mark', 'ps_predict', 'ps_burst'],
    ultimate: { id: 'ut_psychic', name: '🧠 心灵风暴', faction: 'psychic', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '心灵之力完全释放，标记所有敌人',
      effects: [{ stat: 'markChance', op: 'set', value: 1.0 }, { stat: 'markBonus', op: 'multiply', value: 2.0 }, { stat: 'predictCrit', op: 'set', value: true }],
      visualColor: '#ff44ff', visualType: 'holy' }
  },
  explosive: {
    corePassive: { effects: [{ stat: 'explosionBonus', op: 'add', value: 0.15 }, { stat: 'explosionRadius', op: 'add', value: 30 }] },
    exclusiveSkills: ['ex_explosiveAmmo', 'ex_chainReaction', 'ex_bigBang'],
    ultimate: { id: 'ut_explosive', name: '💥 核爆终焉', faction: 'explosive', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '终极爆破之力，核爆毁灭一切',
      effects: [{ stat: 'explosionBonus', op: 'multiply', value: 2.0 }, { stat: 'explosionRadius', op: 'multiply', value: 1.5 }, { stat: 'explosionChainCount', op: 'set', value: 3 }],
      visualColor: '#ff8800', visualType: 'fire' }
  },
  mech: {
    corePassive: { effects: [{ stat: 'repairRate', op: 'add', value: 0.01 }, { stat: 'robotDamage', op: 'add', value: 0.15 }] },
    exclusiveSkills: ['mc_repairKit', 'mc_robotArm', 'mc_deploy'],
    ultimate: { id: 'ut_mech', name: '🤖 机械天网', faction: 'mech', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '机械军团全面觉醒，钢铁洪流席卷战场',
      effects: [{ stat: 'robotCount', op: 'add', value: 2 }, { stat: 'robotDamage', op: 'multiply', value: 1.5 }, { stat: 'repairRate', op: 'multiply', value: 2.0 }],
      visualColor: '#88aaff', visualType: 'lightning' }
  },
  tech: {
    corePassive: { effects: [{ stat: 'cooldownReduction', op: 'add', value: 0.05 }, { stat: 'skillBoost', op: 'add', value: 0.08 }] },
    exclusiveSkills: ['tc_cooldown', 'tc_skillBoost', 'tc_nanoField'],
    ultimate: { id: 'ut_tech', name: '⚙️ 科技巅峰', faction: 'tech', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '科技之力达到巅峰，技能无冷却',
      effects: [{ stat: 'cooldownReduction', op: 'add', value: 0.75 }, { stat: 'skillBoost', op: 'multiply', value: 2.0 }, { stat: 'nanoRepair', op: 'multiply', value: 2.0 }],
      visualColor: '#44ddff', visualType: 'ice' }
  },
  chaos: {
    corePassive: { effects: [{ stat: 'randomEffectChance', op: 'add', value: 0.1 }, { stat: 'chaosMultiplier', op: 'add', value: 0.15 }] },
    exclusiveSkills: ['ch_randomShot', 'ch_chaosOrb', 'ch_wildMagic'],
    ultimate: { id: 'ut_chaos', name: '🎭 混沌之源', faction: 'chaos', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '混沌本源觉醒，万物归于混沌',
      effects: [{ stat: 'randomEffectChance', op: 'set', value: 1.0 }, { stat: 'chaosMultiplier', op: 'multiply', value: 3.0 }, { stat: 'chaosDoubleProc', op: 'set', value: true }],
      visualColor: '#ff44aa', visualType: 'poison' }
  },
  // ===== New Faction Systems (43) =====
  light: {
    corePassive: { effects: [{ stat: 'attack', op: 'multiply', value: 0.1 }, { stat: 'lightCharge', op: 'add', value: 10 }] },
    exclusiveSkills: ['lt_radiance', 'lt_flash', 'lt_solarBeam'],
    ultimate: { id: 'ut_light', name: '☀️ 极光领域', faction: 'light', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '光能完全释放，极光笼罩战场',
      effects: [{ stat: 'lightCharge', op: 'multiply', value: 2.0 }, { stat: 'lightBurstDamage', op: 'multiply', value: 2.0 }, { stat: 'lightAuraDamage', op: 'set', value: 20 }],
      visualColor: '#fff9c4', visualType: 'holy' }
  },
  dark: {
    corePassive: { effects: [{ stat: 'attack', op: 'multiply', value: 0.1 }, { stat: 'shadowMeld', op: 'add', value: 0.06 }] },
    exclusiveSkills: ['dk_shroud', 'dk_consume', 'dk_voidStrike'],
    ultimate: { id: 'ut_dark', name: '🌚 永暗之夜', faction: 'dark', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '黑暗吞噬一切光芒',
      effects: [{ stat: 'shadowMeld', op: 'add', value: 0.4 }, { stat: 'darkBolt', op: 'multiply', value: 3.0 }, { stat: 'darkVulnerability', op: 'set', value: 0.3 }],
      visualColor: '#1a1a2e', visualType: 'holy' }
  },
  lava: {
    corePassive: { effects: [{ stat: 'magmaPoolDamage', op: 'add', value: 3 }, { stat: 'magmaPoolRadius', op: 'add', value: 20 }] },
    exclusiveSkills: ['lv_erupt', 'lv_magma', 'lv_volcano'],
    ultimate: { id: 'ut_lava', name: '🌋 末日火山', faction: 'lava', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '熔岩爆发，焚尽万物',
      effects: [{ stat: 'magmaPoolDamage', op: 'multiply', value: 2.0 }, { stat: 'magmaPoolRadius', op: 'multiply', value: 1.5 }, { stat: 'lavaEruption', op: 'set', value: { damage: 80, radius: 300, interval: 3000 } }],
      visualColor: '#bf360c', visualType: 'fire' }
  },
  steam: {
    corePassive: { effects: [{ stat: 'steamPressure', op: 'add', value: 0.05 }, { stat: 'speed', op: 'multiply', value: 0.05 }] },
    exclusiveSkills: ['se_pressure', 'se_cloud', 'se_geyser'],
    ultimate: { id: 'ut_steam', name: '♨️ 蒸汽风暴', faction: 'steam', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '蒸汽压力达到极限，爆发毁灭之力',
      effects: [{ stat: 'steamPressure', op: 'multiply', value: 2.0 }, { stat: 'steamBurstDamage', op: 'set', value: 50 }, { stat: 'steamBurstRadius', op: 'set', value: 250 }],
      visualColor: '#b0bec5', visualType: 'poison' }
  },
  dust: {
    corePassive: { effects: [{ stat: 'dustBlindChance', op: 'add', value: 0.05 }, { stat: 'dustSlowAmount', op: 'add', value: 0.08 }] },
    exclusiveSkills: ['du_sandBlast', 'du_dustDevil', 'du_sirocco'],
    ultimate: { id: 'ut_dust', name: '🌫️ 沙暴末日', faction: 'dust', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '沙暴蔽日，万物迷失',
      effects: [{ stat: 'dustBlindChance', op: 'add', value: 0.35 }, { stat: 'dustSlowAmount', op: 'multiply', value: 1.0 }, { stat: 'dustStormRadius', op: 'set', value: 300 }],
      visualColor: '#8d6e63', visualType: 'poison' }
  },
  metal: {
    corePassive: { effects: [{ stat: 'armorPierce', op: 'add', value: 0.08 }, { stat: 'defense', op: 'add', value: 0.08 }] },
    exclusiveSkills: ['mt_shrapnel', 'mt_armor', 'mt_railgun'],
    ultimate: { id: 'ut_metal', name: '⛓️ 钢铁要塞', faction: 'metal', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '钢铁之力完全觉醒，不破壁垒',
      effects: [{ stat: 'armorPierce', op: 'add', value: 0.3 }, { stat: 'defense', op: 'multiply', value: 0.5 }, { stat: 'shrapnelCount', op: 'add', value: 5 }],
      visualColor: '#455a64', visualType: 'fire' }
  },
  glass: {
    corePassive: { effects: [{ stat: 'glassShardChance', op: 'add', value: 0.1 }, { stat: 'critRate', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['gl_fragile', 'gl_splinter', 'gl_mirrorBlade'],
    ultimate: { id: 'ut_glass', name: '💠 琉璃碎梦', faction: 'glass', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '琉璃粉碎，万物崩裂',
      effects: [{ stat: 'glassShardChance', op: 'add', value: 0.3 }, { stat: 'shardDamage', op: 'multiply', value: 2.0 }, { stat: 'glassExplosion', op: 'set', value: { damage: 100, radius: 180 } }],
      visualColor: '#80deea', visualType: 'ice' }
  },
  silk: {
    corePassive: { effects: [{ stat: 'silkSnareChance', op: 'add', value: 0.06 }, { stat: 'silkSnareDuration', op: 'add', value: 500 }] },
    exclusiveSkills: ['si_weave', 'si_cocoon', 'si_webTrap'],
    ultimate: { id: 'ut_silk', name: '🧣 天罗地网', faction: 'silk', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '丝线编织天罗地网，困住一切敌人',
      effects: [{ stat: 'silkSnareChance', op: 'add', value: 0.3 }, { stat: 'silkSnareDuration', op: 'multiply', value: 2.0 }, { stat: 'silkAuraSlow', op: 'set', value: 0.4 }],
      visualColor: '#f06292', visualType: 'poison' }
  },
  bone: {
    corePassive: { effects: [{ stat: 'boneSpikeDamage', op: 'add', value: 5 }, { stat: 'boneArmor', op: 'add', value: 0.03 }] },
    exclusiveSkills: ['bn_spike', 'bn_ossify', 'bn_skeleton'],
    ultimate: { id: 'ut_bone', name: '🦴 骸骨王朝', faction: 'bone', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '骸骨之力觉醒，亡者大军降临',
      effects: [{ stat: 'boneSpikeDamage', op: 'multiply', value: 2.0 }, { stat: 'boneArmor', op: 'add', value: 0.2 }, { stat: 'boneMinionCount', op: 'set', value: 2 }],
      visualColor: '#bcaaa4', visualType: 'holy' }
  },
  arrow: {
    corePassive: { effects: [{ stat: 'arrowPrecision', op: 'add', value: 0.1 }, { stat: 'critRate', op: 'add', value: 0.04 }] },
    exclusiveSkills: ['ar_pierce', 'ar_volley', 'ar_trueshot'],
    ultimate: { id: 'ut_arrow', name: '🎯 穿云一箭', faction: 'arrow', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '一箭穿云，万物可破',
      effects: [{ stat: 'arrowPrecision', op: 'add', value: 0.4 }, { stat: 'arrowCritBonus', op: 'multiply', value: 1.5 }, { stat: 'arrowGuaranteedCrit', op: 'set', value: 3 }],
      visualColor: '#ff6d00', visualType: 'lightning' }
  },
  spear: {
    corePassive: { effects: [{ stat: 'spearPierceCount', op: 'add', value: 1 }, { stat: 'attack', op: 'multiply', value: 0.08 }] },
    exclusiveSkills: ['sp_thrust', 'sp_impale', 'sp_whirlwind'],
    ultimate: { id: 'ut_spear', name: '🔱 破阵之枪', faction: 'spear', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '枪出破阵，贯穿一切',
      effects: [{ stat: 'spearPierceCount', op: 'add', value: 3 }, { stat: 'spearRange', op: 'multiply', value: 1.0 }, { stat: 'spearAoeDamage', op: 'set', value: 0.5 }],
      visualColor: '#00695c', visualType: 'lightning' }
  },
  hammer: {
    corePassive: { effects: [{ stat: 'hammerStunChance', op: 'add', value: 0.05 }, { stat: 'attack', op: 'multiply', value: 0.12 }] },
    exclusiveSkills: ['hm_smash', 'hm_quake', 'hm_megaton'],
    ultimate: { id: 'ut_hammer', name: '🔨 碎星之锤', faction: 'hammer', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '巨锤碎星，大地震颤',
      effects: [{ stat: 'hammerStunChance', op: 'add', value: 0.25 }, { stat: 'hammerRadius', op: 'multiply', value: 1.5 }, { stat: 'hammerStunDuration', op: 'set', value: 2000 }],
      visualColor: '#4e342e', visualType: 'fire' }
  },
  whip: {
    corePassive: { effects: [{ stat: 'whipChainCount', op: 'add', value: 1 }, { stat: 'whipRange', op: 'add', value: 10 }] },
    exclusiveSkills: ['wh_lash', 'wh_snare', 'wh_cascade'],
    ultimate: { id: 'ut_whip', name: '🪢 万蛇噬体', faction: 'whip', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '长鞭化万蛇，缠绕吞噬',
      effects: [{ stat: 'whipChainCount', op: 'multiply', value: 2.0 }, { stat: 'whipRange', op: 'multiply', value: 1.0 }, { stat: 'whipChainDamage', op: 'add', value: 0.3 }],
      visualColor: '#ad1457', visualType: 'poison' }
  },
  sword: {
    corePassive: { effects: [{ stat: 'swordComboCount', op: 'add', value: 1 }, { stat: 'swordComboBonus', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['sw_slash', 'sw_bladeFury', 'sw_iaijutsu'],
    ultimate: { id: 'ut_sword', name: '⚔️ 无想剑域', faction: 'sword', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '剑心通明，万剑归宗',
      effects: [{ stat: 'swordComboCount', op: 'add', value: 4 }, { stat: 'swordComboBonus', op: 'multiply', value: 2.0 }, { stat: 'swordFinalSlash', op: 'set', value: { damage: 200, radius: 300 } }],
      visualColor: '#78909c', visualType: 'lightning' }
  },
  ax: {
    corePassive: { effects: [{ stat: 'axCleaveRadius', op: 'add', value: 10 }, { stat: 'axCleaveDamage', op: 'add', value: 0.15 }] },
    exclusiveSkills: ['ax_cleave', 'ax_brutal', 'ax_whirlwind'],
    ultimate: { id: 'ut_ax', name: '🪓 开天辟地', faction: 'ax', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '巨斧开天，一斩破万法',
      effects: [{ stat: 'axCleaveRadius', op: 'multiply', value: 2.0 }, { stat: 'axCleaveDamage', op: 'multiply', value: 1.5 }, { stat: 'axExecuteThreshold', op: 'set', value: 0.25 }],
      visualColor: '#e64a19', visualType: 'fire' }
  },
  dagger: {
    corePassive: { effects: [{ stat: 'daggerBackstabMult', op: 'add', value: 0.3 }, { stat: 'daggerCritChance', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['da_backstab', 'da_poisonBlade', 'da_shadowStrike'],
    ultimate: { id: 'ut_dagger', name: '🗡️ 暗杀之星', faction: 'dagger', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '暗影中的致命刺杀',
      effects: [{ stat: 'daggerBackstabMult', op: 'multiply', value: 2.0 }, { stat: 'daggerCritChance', op: 'add', value: 0.2 }, { stat: 'daggerAutocritStealth', op: 'set', value: true }],
      visualColor: '#263238', visualType: 'holy' }
  },
  staff: {
    corePassive: { effects: [{ stat: 'magicCharge', op: 'add', value: 5 }, { stat: 'magicBurstDamage', op: 'add', value: 15 }] },
    exclusiveSkills: ['sf_arcane', 'sf_manaSurge', 'sf_arcaneStorm'],
    ultimate: { id: 'ut_staff', name: '🪄 奥术洪流', faction: 'staff', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '奥术能量完全释放，魔力洪流席卷一切',
      effects: [{ stat: 'magicCharge', op: 'multiply', value: 3.0 }, { stat: 'magicBurstDamage', op: 'multiply', value: 2.0 }, { stat: 'magicChain', op: 'set', value: true }],
      visualColor: '#6a1b9a', visualType: 'holy' }
  },
  bow: {
    corePassive: { effects: [{ stat: 'bowVolleyCount', op: 'add', value: 1 }, { stat: 'attack', op: 'multiply', value: 0.05 }] },
    exclusiveSkills: ['bw_rapid', 'bw_rain', 'bw_barrage'],
    ultimate: { id: 'ut_bow', name: '🏹 流星箭雨', faction: 'bow', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '万箭齐发，如流星坠落',
      effects: [{ stat: 'bowVolleyCount', op: 'multiply', value: 3.0 }, { stat: 'bowRangeBonus', op: 'multiply', value: 1.0 }, { stat: 'bowRainDamage', op: 'set', value: 0.8 }],
      visualColor: '#2e7d32', visualType: 'lightning' }
  },
  wolf: {
    corePassive: { effects: [{ stat: 'wolfPackAttack', op: 'add', value: 0.06 }, { stat: 'speed', op: 'multiply', value: 0.05 }] },
    exclusiveSkills: ['wf_howl', 'wf_pack', 'wf_hunt'],
    ultimate: { id: 'ut_wolf', name: '🐺 狼神降世', faction: 'wolf', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '狼神之力附体，族群共战',
      effects: [{ stat: 'wolfPackAttack', op: 'add', value: 0.3 }, { stat: 'wolfSummonCount', op: 'set', value: 2 }, { stat: 'wolfPackRadius', op: 'multiply', value: 1.5 }],
      visualColor: '#5d4037', visualType: 'fire' }
  },
  bear: {
    corePassive: { effects: [{ stat: 'bearFortify', op: 'add', value: 0.06 }, { stat: 'maxHp', op: 'multiply', value: 0.1 }] },
    exclusiveSkills: ['br_roar', 'br_hibernate', 'br_maul'],
    ultimate: { id: 'ut_bear', name: '🐻 熊王之力', faction: 'bear', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '熊王觉醒，不动如山',
      effects: [{ stat: 'bearFortify', op: 'add', value: 0.3 }, { stat: 'maxHp', op: 'multiply', value: 0.5 }, { stat: 'bearRegen', op: 'set', value: 0.02 }],
      visualColor: '#3e2723', visualType: 'fire' }
  },
  eagle: {
    corePassive: { effects: [{ stat: 'eagleSwoopDamage', op: 'add', value: 0.15 }, { stat: 'eagleSwoopRange', op: 'add', value: 20 }] },
    exclusiveSkills: ['eg_dive', 'eg_keen', 'eg_storm'],
    ultimate: { id: 'ut_eagle', name: '🦅 鹰击长空', faction: 'eagle', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '雄鹰展翅，俯瞰万物',
      effects: [{ stat: 'eagleSwoopDamage', op: 'multiply', value: 2.0 }, { stat: 'eagleSwoopRange', op: 'multiply', value: 1.5 }, { stat: 'eagleAerialCrit', op: 'set', value: 1.0 }],
      visualColor: '#0d47a1', visualType: 'lightning' }
  },
  snake: {
    corePassive: { effects: [{ stat: 'snakeVenomDamage', op: 'add', value: 3 }, { stat: 'snakeVenomDuration', op: 'add', value: 500 }] },
    exclusiveSkills: ['sa_coil', 'sa_venomFang', 'sa_serpent'],
    ultimate: { id: 'ut_snake', name: '🐍 蛇影缠身', faction: 'snake', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '万蛇缠绕，毒噬一切',
      effects: [{ stat: 'snakeVenomDamage', op: 'multiply', value: 2.0 }, { stat: 'snakeVenomDuration', op: 'multiply', value: 2.0 }, { stat: 'snakeVenomSpread', op: 'set', value: true }],
      visualColor: '#1b5e20', visualType: 'poison' }
  },
  lion: {
    corePassive: { effects: [{ stat: 'lionAuraDamage', op: 'add', value: 0.08 }, { stat: 'lionAuraRadius', op: 'add', value: 30 }] },
    exclusiveSkills: ['li_majesty', 'li_pride', 'li_territory'],
    ultimate: { id: 'ut_lion', name: '🦁 狮王领域', faction: 'lion', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '狮王领域展开，万兽臣服',
      effects: [{ stat: 'lionAuraDamage', op: 'multiply', value: 2.0 }, { stat: 'lionAuraRadius', op: 'multiply', value: 1.5 }, { stat: 'lionAuraFear', op: 'set', value: 0.3 }],
      visualColor: '#f9a825', visualType: 'fire' }
  },
  tiger: {
    corePassive: { effects: [{ stat: 'tigerPounceDamage', op: 'add', value: 0.2 }, { stat: 'tigerPounceRange', op: 'add', value: 15 }] },
    exclusiveSkills: ['ti_pounce', 'ti_fury', 'ti_stalk'],
    ultimate: { id: 'ut_tiger', name: '🐯 猛虎下山', faction: 'tiger', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '猛虎出山，势不可挡',
      effects: [{ stat: 'tigerPounceDamage', op: 'multiply', value: 2.0 }, { stat: 'tigerPounceRange', op: 'multiply', value: 2.0 }, { stat: 'tigerBerserk', op: 'set', value: { speed: 0.4, attackSpeed: -0.3 } }],
      visualColor: '#e65100', visualType: 'fire' }
  },
  fox: {
    corePassive: { effects: [{ stat: 'foxDodgeChance', op: 'add', value: 0.03 }, { stat: 'foxTrickDamage', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['fx_trick', 'fx_evade', 'fx_willowisp'],
    ultimate: { id: 'ut_fox', name: '🦊 狐火燎原', faction: 'fox', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '狐火漫天，灵巧致命',
      effects: [{ stat: 'foxDodgeChance', op: 'add', value: 0.15 }, { stat: 'foxTrickDamage', op: 'multiply', value: 2.0 }, { stat: 'foxAfterimage', op: 'set', value: true }],
      visualColor: '#880e4f', visualType: 'poison' }
  },
  crane: {
    corePassive: { effects: [{ stat: 'craneDanceChance', op: 'add', value: 0.04 }, { stat: 'craneDanceDuration', op: 'add', value: 500 }] },
    exclusiveSkills: ['cn_glide', 'cn_wing', 'cn_tranquility'],
    ultimate: { id: 'ut_crane', name: '🕊️ 千鹤翔天', faction: 'crane', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '千鹤齐飞，舞动苍穹',
      effects: [{ stat: 'craneDanceChance', op: 'add', value: 0.2 }, { stat: 'craneDanceDuration', op: 'multiply', value: 2.0 }, { stat: 'craneDanceHeal', op: 'set', value: 3 }],
      visualColor: '#006064', visualType: 'ice' }
  },
  dragon: {
    corePassive: { effects: [{ stat: 'dragonBreathDamage', op: 'add', value: 5 }, { stat: 'dragonBreathRadius', op: 'add', value: 20 }] },
    exclusiveSkills: ['dr_breath', 'dr_scales', 'dr_ascend'],
    ultimate: { id: 'ut_dragon', name: '🐉 龙神天降', faction: 'dragon', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '神龙降世，毁天灭地',
      effects: [{ stat: 'dragonBreathDamage', op: 'multiply', value: 2.0 }, { stat: 'dragonBreathRadius', op: 'multiply', value: 1.5 }, { stat: 'dragonMight', op: 'set', value: { damage: 1.5, defense: 0.3 } }],
      visualColor: '#283593', visualType: 'fire' }
  },
  phoenix: {
    corePassive: { effects: [{ stat: 'phoenixFireDamage', op: 'add', value: 5 }, { stat: 'phoenixRebirthHp', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['px_flame', 'px_rebirth', 'px_inferno'],
    ultimate: { id: 'ut_phoenix', name: '🌅 凤凰涅槃', faction: 'phoenix', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '凤凰浴火，九转重生',
      effects: [{ stat: 'phoenixFireDamage', op: 'multiply', value: 2.0 }, { stat: 'phoenixRebirthHp', op: 'add', value: 0.5 }, { stat: 'phoenixAura', op: 'set', value: { damage: 30, radius: 200 } }],
      visualColor: '#b71c1c', visualType: 'fire' }
  },
  nightmare: {
    corePassive: { effects: [{ stat: 'nightmareFearChance', op: 'add', value: 0.04 }, { stat: 'nightmareFearDuration', op: 'add', value: 300 }] },
    exclusiveSkills: ['nm_terror', 'nm_haunt', 'nm_abyss'],
    ultimate: { id: 'ut_nightmare', name: '🌘 永夜梦魇', faction: 'nightmare', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '永夜降临，恐惧吞噬灵魂',
      effects: [{ stat: 'nightmareFearChance', op: 'add', value: 0.25 }, { stat: 'nightmareFearDuration', op: 'multiply', value: 2.0 }, { stat: 'nightmareAura', op: 'set', value: { fear: 0.2, radius: 250 } }],
      visualColor: '#4a148c', visualType: 'poison' }
  },
  fate: {
    corePassive: { effects: [{ stat: 'fateMarkChance', op: 'add', value: 0.1 }, { stat: 'fateMarkBonus', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['ft_weave', 'ft_inevitable', 'ft_redemption'],
    ultimate: { id: 'ut_fate', name: '🎴 命运之轮', faction: 'fate', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '命运之轮转动，万物皆定',
      effects: [{ stat: 'fateMarkChance', op: 'set', value: 1.0 }, { stat: 'fateMarkBonus', op: 'multiply', value: 2.0 }, { stat: 'fateReversal', op: 'set', value: true }],
      visualColor: '#33691e', visualType: 'holy' }
  },
  destiny: {
    corePassive: { effects: [{ stat: 'destinyBuffChance', op: 'add', value: 0.08 }, { stat: 'destinyBuffAmount', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['dy_bless', 'dy_vision', 'dy_manifest'],
    ultimate: { id: 'ut_destiny', name: '✨ 天命所归', faction: 'destiny', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '天命之子的终极觉醒',
      effects: [{ stat: 'destinyBuffChance', op: 'add', value: 0.4 }, { stat: 'destinyBuffAmount', op: 'multiply', value: 2.0 }, { stat: 'destinyAllBuff', op: 'set', value: true }],
      visualColor: '#e040fb', visualType: 'holy' }
  },
  karma: {
    corePassive: { effects: [{ stat: 'karmaReflect', op: 'add', value: 0.05 }, { stat: 'karmaStackBonus', op: 'add', value: 0.03 }] },
    exclusiveSkills: ['km_retribution', 'km_balance', 'km_cycle'],
    ultimate: { id: 'ut_karma', name: '☯️ 因果报应', faction: 'karma', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '善恶终有报，天道好轮回',
      effects: [{ stat: 'karmaReflect', op: 'multiply', value: 2.0 }, { stat: 'karmaStackBonus', op: 'multiply', value: 2.0 }, { stat: 'karmaFinalJudgment', op: 'set', value: { damage: 200, radius: 300 } }],
      visualColor: '#1de9b6', visualType: 'holy' }
  },
  order: {
    corePassive: { effects: [{ stat: 'orderRuneCount', op: 'add', value: 1 }, { stat: 'orderRuneDamage', op: 'add', value: 5 }] },
    exclusiveSkills: ['or_law', 'or_discipline', 'or_sanction'],
    ultimate: { id: 'ut_order', name: '⚖️ 绝对秩序', faction: 'order', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '秩序法则绝对化，掌控战场规律',
      effects: [{ stat: 'orderRuneCount', op: 'multiply', value: 2.0 }, { stat: 'orderRuneDamage', op: 'multiply', value: 2.0 }, { stat: 'orderEnemySlow', op: 'set', value: 0.5 }],
      visualColor: '#1565c0', visualType: 'holy' }
  },
  truth: {
    corePassive: { effects: [{ stat: 'trueSightChance', op: 'add', value: 0.06 }, { stat: 'trueDamageBonus', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['tr_reveal', 'tr_pierce', 'tr_judgment'],
    ultimate: { id: 'ut_truth', name: '👁️ 真实之眼', faction: 'truth', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '洞悉一切真实，无视所有虚妄',
      effects: [{ stat: 'trueSightChance', op: 'add', value: 0.4 }, { stat: 'trueDamageBonus', op: 'multiply', value: 2.0 }, { stat: 'trueSightAll', op: 'set', value: true }],
      visualColor: '#00acc1', visualType: 'holy' }
  },
  lies: {
    corePassive: { effects: [{ stat: 'liesDeceiveChance', op: 'add', value: 0.08 }, { stat: 'liesDeceiveDamage', op: 'add', value: 0.15 }] },
    exclusiveSkills: ['le_mirage', 'le_betray', 'le_puppet'],
    ultimate: { id: 'ut_lies', name: '🕸️ 谎言之网', faction: 'lies', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '谎言编织成网，迷惑众生',
      effects: [{ stat: 'liesDeceiveChance', op: 'add', value: 0.3 }, { stat: 'liesDeceiveDamage', op: 'multiply', value: 2.0 }, { stat: 'liesDuplicate', op: 'set', value: 0.5 }],
      visualColor: '#8e24aa', visualType: 'poison' }
  },
  forest: {
    corePassive: { effects: [{ stat: 'forestRegen', op: 'add', value: 0.003 }, { stat: 'forestThornDamage', op: 'add', value: 0.08 }] },
    exclusiveSkills: ['fo_growth', 'fo_bramble', 'fo_entangle'],
    ultimate: { id: 'ut_forest', name: '🌲 森罗万象', faction: 'forest', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '森林之力觉醒，万物生长不息',
      effects: [{ stat: 'forestRegen', op: 'multiply', value: 2.0 }, { stat: 'forestThornDamage', op: 'multiply', value: 2.0 }, { stat: 'forestAura', op: 'set', value: { heal: 5, damage: 10, radius: 200 } }],
      visualColor: '#004d40', visualType: 'poison' }
  },
  mountain: {
    corePassive: { effects: [{ stat: 'mountainDefense', op: 'add', value: 0.08 }, { stat: 'mountainCrush', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['mo_stone', 'mo_bulwark', 'mo_landslide'],
    ultimate: { id: 'ut_mountain', name: '⛰️ 不动明王', faction: 'mountain', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '如山岳般巍峨，不可撼动',
      effects: [{ stat: 'mountainDefense', op: 'multiply', value: 2.0 }, { stat: 'maxHp', op: 'multiply', value: 0.5 }, { stat: 'mountainAvalanche', op: 'set', value: { damage: 150, radius: 350 } }],
      visualColor: '#37474f', visualType: 'fire' }
  },
  river: {
    corePassive: { effects: [{ stat: 'riverFlowStack', op: 'add', value: 1 }, { stat: 'riverFlowBonus', op: 'add', value: 0.02 }] },
    exclusiveSkills: ['rv_current', 'rv_rapids', 'rv_deluge'],
    ultimate: { id: 'ut_river', name: '🏞️ 川流不息', faction: 'river', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '川流长存，连绵不绝',
      effects: [{ stat: 'riverFlowStack', op: 'multiply', value: 2.0 }, { stat: 'riverFlowBonus', op: 'multiply', value: 2.0 }, { stat: 'riverMaxStacks', op: 'set', value: 20 }],
      visualColor: '#0277bd', visualType: 'ice' }
  },
  ocean: {
    corePassive: { effects: [{ stat: 'oceanDepthDamage', op: 'add', value: 3 }, { stat: 'oceanCurrentSlow', op: 'add', value: 0.06 }] },
    exclusiveSkills: ['oc_tide', 'oc_whirlpool', 'oc_tsunami'],
    ultimate: { id: 'ut_ocean', name: '🌏 深海渊啸', faction: 'ocean', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '深海之力爆发，暗流吞噬一切',
      effects: [{ stat: 'oceanDepthDamage', op: 'multiply', value: 2.0 }, { stat: 'oceanCurrentSlow', op: 'add', value: 0.3 }, { stat: 'oceanTidalWave', op: 'set', value: { damage: 100, radius: 400, pushForce: 200 } }],
      visualColor: '#002171', visualType: 'ice' }
  },
  desert: {
    corePassive: { effects: [{ stat: 'desertScorchDamage', op: 'add', value: 3 }, { stat: 'desertThirstSlow', op: 'add', value: 0.06 }] },
    exclusiveSkills: ['de_scorch', 'de_mirage', 'de_sandstorm'],
    ultimate: { id: 'ut_desert', name: '🏜️ 炙热地狱', faction: 'desert', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '沙漠变得如同地狱般炙热',
      effects: [{ stat: 'desertScorchDamage', op: 'multiply', value: 2.0 }, { stat: 'desertThirstSlow', op: 'add', value: 0.25 }, { stat: 'desertBurnAura', op: 'set', value: { damage: 25, radius: 200 } }],
      visualColor: '#d4a574', visualType: 'fire' }
  },
  tundra: {
    corePassive: { effects: [{ stat: 'tundraFrostChance', op: 'add', value: 0.06 }, { stat: 'tundraFrostDuration', op: 'add', value: 500 }] },
    exclusiveSkills: ['tn_blizzard', 'tn_permfrost', 'tn_glacier'],
    ultimate: { id: 'ut_tundra', name: '🧊 永冻冰原', faction: 'tundra', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '极寒之力爆发，万物冰封',
      effects: [{ stat: 'tundraFrostChance', op: 'add', value: 0.3 }, { stat: 'tundraFrostDuration', op: 'multiply', value: 2.0 }, { stat: 'tundraGlacierCrush', op: 'set', value: { damage: 100, radius: 250 } }],
      visualColor: '#eceff1', visualType: 'ice' }
  },
  phantom: {
    corePassive: { effects: [{ stat: 'dodgeChance', op: 'add', value: 0.08 }, { stat: 'speed', op: 'multiply', value: 0.1 }] },
    exclusiveSkills: ['ph_ghostWalk', 'ph_afterimage', 'ph_phantomStrike'],
    ultimate: { id: 'ut_phantom', name: '👻 幻影领域', faction: 'phantom', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '完全虚化，召唤幻影大军',
      effects: [{ stat: 'dodgeChance', op: 'add', value: 0.3 }, { stat: 'phantomClones', op: 'set', value: 5 }, { stat: 'invincibleDuration', op: 'set', value: 4000 }],
      visualColor: '#88ccff', visualType: 'holy' }
  },
  chain: {
    corePassive: { effects: [{ stat: 'chainCount', op: 'add', value: 1 }, { stat: 'chainDamage', op: 'multiply', value: 0.15 }] },
    exclusiveSkills: ['ch_arcJump', 'ch_conductive', 'ch_cascade'],
    ultimate: { id: 'ut_chain', name: '⛓️ 无限连锁', faction: 'chain', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '连锁跳跃无限次',
      effects: [{ stat: 'chainCount', op: 'set', value: 99 }, { stat: 'chainDamage', op: 'multiply', value: 0.5 }, { stat: 'chainRange', op: 'multiply', value: 2.0 }],
      visualColor: '#ffdd44', visualType: 'lightning' }
  },
  decay: {
    corePassive: { effects: [{ stat: 'decayRate', op: 'add', value: 0.02 }, { stat: 'attack', op: 'multiply', value: 0.05 }] },
    exclusiveSkills: ['dc_radioactive', 'dc_contagious', 'dc_criticalMass'],
    ultimate: { id: 'ut_decay', name: '☢️ 核子寒冬', faction: 'decay', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '全场辐射降临',
      effects: [{ stat: 'decayRate', op: 'multiply', value: 2.0 }, { stat: 'decaySpread', op: 'set', value: true }, { stat: 'enemySlow', op: 'set', value: 0.4 }],
      visualColor: '#88ff44', visualType: 'poison' }
  },
  crystal: {
    corePassive: { effects: [{ stat: 'crystalShards', op: 'add', value: 1 }, { stat: 'critRate', op: 'add', value: 0.03 }] },
    exclusiveSkills: ['cr_crystalGrowth', 'cr_shatterStorm', 'cr_prism'],
    ultimate: { id: 'ut_crystal', name: '💎 钻石风暴', faction: 'crystal', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '全场结晶引爆',
      effects: [{ stat: 'crystalShards', op: 'add', value: 5 }, { stat: 'shatterDamage', op: 'multiply', value: 2.0 }, { stat: 'critRate', op: 'add', value: 0.15 }],
      visualColor: '#dd88ff', visualType: 'holy' }
  },
  momentum: {
    corePassive: { effects: [{ stat: 'speed', op: 'multiply', value: 0.12 }, { stat: 'momentumRate', op: 'add', value: 0.02 }] },
    exclusiveSkills: ['mm_inertial', 'mm_wake', 'mm_terminal'],
    ultimate: { id: 'ut_momentum', name: '⚡ 相对论冲击', faction: 'momentum', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '突破速度极限',
      effects: [{ stat: 'speed', op: 'multiply', value: 0.5 }, { stat: 'pierceCount', op: 'set', value: 99 }, { stat: 'momentumRate', op: 'multiply', value: 3.0 }],
      visualColor: '#44eeff', visualType: 'lightning' }
  },
  pact: {
    corePassive: { effects: [{ stat: 'maxContracts', op: 'add', value: 1 }, { stat: 'contractDamage', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['pa_deathContract', 'pa_punishment', 'pa_network'],
    ultimate: { id: 'ut_pact', name: '📜 灵魂收割', faction: 'pact', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '全场契约收割',
      effects: [{ stat: 'maxContracts', op: 'set', value: 99 }, { stat: 'contractDamage', op: 'multiply', value: 2.0 }, { stat: 'healOnKill', op: 'add', value: 20 }],
      visualColor: '#ff4466', visualType: 'fire' }
  },
  dream: {
    corePassive: { effects: [{ stat: 'sleepChance', op: 'add', value: 0.05 }, { stat: 'attack', op: 'multiply', value: 0.05 }] },
    exclusiveSkills: ['dr_lullaby', 'dr_nightTerror', 'dr_confusion'],
    ultimate: { id: 'ut_dream', name: '🌙 永恒沉睡', faction: 'dream', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '全场坠入梦境',
      effects: [{ stat: 'sleepChance', op: 'set', value: 1.0 }, { stat: 'damageBonus', op: 'add', value: 1.0 }, { stat: 'sleepDuration', op: 'multiply', value: 2.0 }],
      visualColor: '#9988ee', visualType: 'holy' }
  },
  forge: {
    corePassive: { effects: [{ stat: 'forgeStacksMax', op: 'add', value: 1 }, { stat: 'attack', op: 'multiply', value: 0.05 }] },
    exclusiveSkills: ['fg_battleTemper', 'fg_flameQuench', 'fg_forgeMaster'],
    ultimate: { id: 'ut_forge', name: '🔨 神匠武库', faction: 'forge', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '瞬间满炉全属性提升',
      effects: [{ stat: 'attack', op: 'multiply', value: 0.3 }, { stat: 'attackSpeed', op: 'multiply', value: -0.3 }, { stat: 'critRate', op: 'add', value: 0.15 }],
      visualColor: '#ff9944', visualType: 'fire' }
  },
  rebound: {
    corePassive: { effects: [{ stat: 'bounceCount', op: 'add', value: 1 }, { stat: 'bounceRetention', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['rb_ricochet', 'rb_pinball', 'rb_split'],
    ultimate: { id: 'ut_rebound', name: '↩️ 弹射地狱', faction: 'rebound', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '无限弹射越弹越强',
      effects: [{ stat: 'bounceCount', op: 'set', value: 99 }, { stat: 'bounceRetention', op: 'set', value: 1.5 }, { stat: 'splitBounce', op: 'set', value: 3 }],
      visualColor: '#55eebb', visualType: 'holy' }
  },
  shroud: {
    corePassive: { effects: [{ stat: 'shroudRadius', op: 'add', value: 30 }, { stat: 'blindChance', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['sh_smokeScreen', 'sh_ambush', 'sh_chokingHaze'],
    ultimate: { id: 'ut_shroud', name: '🌫️ 全蚀之幕', faction: 'shroud', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '全场浓雾致盲',
      effects: [{ stat: 'shroudRadius', op: 'set', value: 999 }, { stat: 'blindChance', op: 'set', value: 1.0 }, { stat: 'damageBonus', op: 'add', value: 0.6 }],
      visualColor: '#8877aa', visualType: 'poison' }
  },

  // ===== Mass-content ext factions (20) =====
  extFac_blaze: {
    corePassive: { effects: [{ stat: 'attack', op: 'multiply', value: 0.1 }, { stat: 'burnDamage', op: 'add', value: 3 }] },
    exclusiveSkills: ['extFac_blaze_s1', 'extFac_blaze_s2', 'extFac_blaze_s3'],
    ultimate: { id: 'ut_extFac_blaze', name: '🔥 焚天火神', faction: 'extFac_blaze', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '烈焰吞天，焚尽八荒',
      effects: [{ stat: 'attack', op: 'multiply', value: 0.4 }, { stat: 'burnDamage', op: 'multiply', value: 2.0 }, { stat: 'fireTrail', op: 'set', value: true }],
      visualColor: '#ff4422', visualType: 'fire' }
  },
  extFac_frost: {
    corePassive: { effects: [{ stat: 'defense', op: 'add', value: 0.08 }, { stat: 'freezeChance', op: 'add', value: 0.03 }] },
    exclusiveSkills: ['extFac_frost_s1', 'extFac_frost_s2', 'extFac_frost_s3'],
    ultimate: { id: 'ut_extFac_frost', name: '❄️ 绝对零度', faction: 'extFac_frost', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '极寒领域，万物冻结',
      effects: [{ stat: 'defense', op: 'multiply', value: 0.5 }, { stat: 'freezeChance', op: 'add', value: 0.25 }, { stat: 'slowAura', op: 'set', value: 0.3 }],
      visualColor: '#88ccff', visualType: 'ice' }
  },
  extFac_storm: {
    corePassive: { effects: [{ stat: 'critRate', op: 'add', value: 0.06 }, { stat: 'chainLightningChance', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['extFac_storm_s1', 'extFac_storm_s2', 'extFac_storm_s3'],
    ultimate: { id: 'ut_extFac_storm', name: '⚡ 雷神降临', faction: 'extFac_storm', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '雷链万钧，天罚永劫',
      effects: [{ stat: 'chainCount', op: 'multiply', value: 2.0 }, { stat: 'chainDamage', op: 'multiply', value: 1.0 }, { stat: 'critRate', op: 'add', value: 0.15 }],
      visualColor: '#ffdd44', visualType: 'lightning' }
  },
  extFac_void: {
    corePassive: { effects: [{ stat: 'attackSpeed', op: 'multiply', value: -0.08 }, { stat: 'voidExecuteThreshold', op: 'add', value: 0.03 }] },
    exclusiveSkills: ['extFac_void_s1', 'extFac_void_s2', 'extFac_void_s3'],
    ultimate: { id: 'ut_extFac_void', name: '🕳️ 深渊之门', faction: 'extFac_void', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '虚空吞噬，万物归于虚无',
      effects: [{ stat: 'attackSpeed', op: 'multiply', value: -0.2 }, { stat: 'voidExecuteThreshold', op: 'add', value: 0.15 }, { stat: 'voidDamage', op: 'multiply', value: 2.0 }],
      visualColor: '#8844cc', visualType: 'holy' }
  },
  extFac_holy: {
    corePassive: { effects: [{ stat: 'maxHp', op: 'add', value: 0.12 }, { stat: 'healOnKill', op: 'add', value: 2 }] },
    exclusiveSkills: ['extFac_holy_s1', 'extFac_holy_s2', 'extFac_holy_s3'],
    ultimate: { id: 'ut_extFac_holy', name: '✨ 神圣荣光', faction: 'extFac_holy', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '圣光不息，众生普渡',
      effects: [{ stat: 'maxHp', op: 'multiply', value: 0.3 }, { stat: 'healOnKill', op: 'add', value: 8 }, { stat: 'bossDamageBonus', op: 'multiply', value: 1.0 }],
      visualColor: '#ffeeaa', visualType: 'holy' }
  },
  extFac_shadow: {
    corePassive: { effects: [{ stat: 'critMult', op: 'add', value: 0.15 }, { stat: 'dodgeChance', op: 'add', value: 0.02 }] },
    exclusiveSkills: ['extFac_shadow_s1', 'extFac_shadow_s2', 'extFac_shadow_s3'],
    ultimate: { id: 'ut_extFac_shadow', name: '🌑 暗影主宰', faction: 'extFac_shadow', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '影噬万物，无影无踪',
      effects: [{ stat: 'critMult', op: 'add', value: 0.6 }, { stat: 'dodgeChance', op: 'add', value: 0.12 }, { stat: 'stealthDamageBonus', op: 'multiply', value: 1.5 }],
      visualColor: '#444466', visualType: 'holy' }
  },
  extFac_nature: {
    corePassive: { effects: [{ stat: 'lifesteal', op: 'add', value: 0.05 }, { stat: 'regenRate', op: 'add', value: 0.001 }] },
    exclusiveSkills: ['extFac_nature_s1', 'extFac_nature_s2', 'extFac_nature_s3'],
    ultimate: { id: 'ut_extFac_nature', name: '🌿 万物复苏', faction: 'extFac_nature', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '森罗万象，生生不息',
      effects: [{ stat: 'lifesteal', op: 'multiply', value: 1.5 }, { stat: 'regenRate', op: 'multiply', value: 3.0 }, { stat: 'healOnKill', op: 'add', value: 6 }],
      visualColor: '#44cc66', visualType: 'poison' }
  },
  extFac_steel: {
    corePassive: { effects: [{ stat: 'defense', op: 'add', value: 0.12 }, { stat: 'reflectDamage', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['extFac_steel_s1', 'extFac_steel_s2', 'extFac_steel_s3'],
    ultimate: { id: 'ut_extFac_steel', name: '🛡️ 不灭要塞', faction: 'extFac_steel', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '钢铁之躯，万法不侵',
      effects: [{ stat: 'defense', op: 'multiply', value: 0.6 }, { stat: 'shieldAmount', op: 'multiply', value: 1.5 }, { stat: 'reflectDamage', op: 'multiply', value: 1.0 }],
      visualColor: '#888899', visualType: 'ice' }
  },
  extFac_chaos: {
    corePassive: { effects: [{ stat: 'attack', op: 'multiply', value: 0.12 }, { stat: 'randomEffectChance', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['extFac_chaos_s1', 'extFac_chaos_s2', 'extFac_chaos_s3'],
    ultimate: { id: 'ut_extFac_chaos', name: '🎭 混沌之核', faction: 'extFac_chaos', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '无序之力，万象皆乱',
      effects: [{ stat: 'attack', op: 'multiply', value: 0.4 }, { stat: 'critRate', op: 'add', value: 0.15 }, { stat: 'randomEffectChance', op: 'set', value: 0.5 }],
      visualColor: '#ff66ff', visualType: 'fire' }
  },
  extFac_crystal: {
    corePassive: { effects: [{ stat: 'bulletCount', op: 'add', value: 1 }, { stat: 'shatterDamage', op: 'multiply', value: 0.5 }] },
    exclusiveSkills: ['extFac_crystal_s1', 'extFac_crystal_s2', 'extFac_crystal_s3'],
    ultimate: { id: 'ut_extFac_crystal', name: '💎 晶壁重生', faction: 'extFac_crystal', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '晶光折射，碎裂亦生',
      effects: [{ stat: 'bulletCount', op: 'add', value: 2 }, { stat: 'shatterDamage', op: 'multiply', value: 2.0 }, { stat: 'critRate', op: 'add', value: 0.1 }],
      visualColor: '#aaeeff', visualType: 'lightning' }
  },
  extFac_blood: {
    corePassive: { effects: [{ stat: 'lifesteal', op: 'add', value: 0.08 }, { stat: 'bloodRageDamage', op: 'add', value: 0.15 }] },
    exclusiveSkills: ['extFac_blood_s1', 'extFac_blood_s2', 'extFac_blood_s3'],
    ultimate: { id: 'ut_extFac_blood', name: '🩸 血月诅咒', faction: 'extFac_blood', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '以血为祭，屠戮不朽',
      effects: [{ stat: 'lifesteal', op: 'add', value: 0.25 }, { stat: 'bloodRageDamage', op: 'multiply', value: 1.5 }, { stat: 'healOnKill', op: 'add', value: 8 }],
      visualColor: '#cc2244', visualType: 'fire' }
  },
  extFac_wind: {
    corePassive: { effects: [{ stat: 'speed', op: 'multiply', value: 0.1 }, { stat: 'dodgeChance', op: 'add', value: 0.03 }] },
    exclusiveSkills: ['extFac_wind_s1', 'extFac_wind_s2', 'extFac_wind_s3'],
    ultimate: { id: 'ut_extFac_wind', name: '🍃 风神领域', faction: 'extFac_wind', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '疾风无形，无往不利',
      effects: [{ stat: 'speed', op: 'multiply', value: 0.4 }, { stat: 'dodgeChance', op: 'add', value: 0.15 }, { stat: 'dodgeShockwave', op: 'set', value: { damage: 40, radius: 200 } }],
      visualColor: '#66ffaa', visualType: 'poison' }
  },
  extFac_poison: {
    corePassive: { effects: [{ stat: 'attack', op: 'multiply', value: 0.08 }, { stat: 'poisonDamage', op: 'add', value: 3 }] },
    exclusiveSkills: ['extFac_poison_s1', 'extFac_poison_s2', 'extFac_poison_s3'],
    ultimate: { id: 'ut_extFac_poison', name: '☠️ 万毒归宗', faction: 'extFac_poison', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '毒瘴千里，万灵寂灭',
      effects: [{ stat: 'attack', op: 'multiply', value: 0.2 }, { stat: 'poisonDamage', op: 'multiply', value: 2.0 }, { stat: 'poisonVulnerability', op: 'set', value: 0.4 }],
      visualColor: '#66cc44', visualType: 'poison' }
  },
  extFac_mech: {
    corePassive: { effects: [{ stat: 'attackSpeed', op: 'multiply', value: -0.1 }, { stat: 'pierceCount', op: 'add', value: 1 }] },
    exclusiveSkills: ['extFac_mech_s1', 'extFac_mech_s2', 'extFac_mech_s3'],
    ultimate: { id: 'ut_extFac_mech', name: '🤖 天机核心', faction: 'extFac_mech', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '机巧造极，轨道天罚',
      effects: [{ stat: 'attackSpeed', op: 'multiply', value: -0.3 }, { stat: 'pierceCount', op: 'add', value: 2 }, { stat: 'bulletCount', op: 'add', value: 2 }],
      visualColor: '#aabbcc', visualType: 'lightning' }
  },
  extFac_star: {
    corePassive: { effects: [{ stat: 'xpMultiplier', op: 'multiply', value: 0.1 }, { stat: 'chargeRate', op: 'add', value: 1 }] },
    exclusiveSkills: ['extFac_star_s1', 'extFac_star_s2', 'extFac_star_s3'],
    ultimate: { id: 'ut_extFac_star', name: '⭐ 超新星', faction: 'extFac_star', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '星辉爆裂，照亮永夜',
      effects: [{ stat: 'chargeRate', op: 'multiply', value: 3.0 }, { stat: 'starBurstDamage', op: 'multiply', value: 2.0 }, { stat: 'xpMultiplier', op: 'multiply', value: 0.5 }],
      visualColor: '#ffff88', visualType: 'lightning' }
  },
  extFac_time: {
    corePassive: { effects: [{ stat: 'cooldownReduction', op: 'add', value: 0.05 }, { stat: 'timeSlowAmount', op: 'add', value: 0.05 }] },
    exclusiveSkills: ['extFac_time_s1', 'extFac_time_s2', 'extFac_time_s3'],
    ultimate: { id: 'ut_extFac_time', name: '⏳ 时间领主', faction: 'extFac_time', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '掌控时序，逆转乾坤',
      effects: [{ stat: 'cooldownReduction', op: 'add', value: 0.5 }, { stat: 'timeSlowAmount', op: 'multiply', value: 1.0 }, { stat: 'enemySlow', op: 'set', value: 0.35 }],
      visualColor: '#ffcc00', visualType: 'holy' }
  },
  extFac_gravity: {
    corePassive: { effects: [{ stat: 'pickupRange', op: 'add', value: 30 }, { stat: 'gravityRadius', op: 'add', value: 20 }] },
    exclusiveSkills: ['extFac_gravity_s1', 'extFac_gravity_s2', 'extFac_gravity_s3'],
    ultimate: { id: 'ut_extFac_gravity', name: '🌌 奇点核心', faction: 'extFac_gravity', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '引力坍缩，吞噬星河',
      effects: [{ stat: 'pickupRange', op: 'multiply', value: 3.0 }, { stat: 'gravityRadius', op: 'multiply', value: 1.5 }, { stat: 'gravityPull', op: 'set', value: 150 }],
      visualColor: '#6644aa', visualType: 'holy' }
  },
  extFac_sonic: {
    corePassive: { effects: [{ stat: 'attack', op: 'multiply', value: 0.09 }, { stat: 'sonicDamage', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['extFac_sonic_s1', 'extFac_sonic_s2', 'extFac_sonic_s3'],
    ultimate: { id: 'ut_extFac_sonic', name: '🔊 湮灭共振', faction: 'extFac_sonic', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '音浪共鸣，万物碎裂',
      effects: [{ stat: 'attack', op: 'multiply', value: 0.3 }, { stat: 'sonicDamage', op: 'multiply', value: 2.0 }, { stat: 'sonicStun', op: 'set', value: 800 }],
      visualColor: '#cc88ff', visualType: 'holy' }
  },
  extFac_plague: {
    corePassive: { effects: [{ stat: 'maxHp', op: 'add', value: 0.1 }, { stat: 'poisonDamage', op: 'add', value: 2 }] },
    exclusiveSkills: ['extFac_plague_s1', 'extFac_plague_s2', 'extFac_plague_s3'],
    ultimate: { id: 'ut_extFac_plague', name: '🦠 天灾降临', faction: 'extFac_plague', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '疫病横行，凋零殆尽',
      effects: [{ stat: 'maxHp', op: 'multiply', value: 0.3 }, { stat: 'poisonDamage', op: 'multiply', value: 1.5 }, { stat: 'plagueRadius', op: 'multiply', value: 1.5 }],
      visualColor: '#88aa44', visualType: 'poison' }
  },
  extFac_rune: {
    corePassive: { effects: [{ stat: 'critRate', op: 'add', value: 0.08 }, { stat: 'runeEffect', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['extFac_rune_s1', 'extFac_rune_s2', 'extFac_rune_s3'],
    ultimate: { id: 'ut_extFac_rune', name: '🔮 符文之主', faction: 'extFac_rune', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '符纹铭刻，万法皆明',
      effects: [{ stat: 'critRate', op: 'add', value: 0.2 }, { stat: 'runeDrop', op: 'multiply', value: 2.0 }, { stat: 'runeDuration', op: 'multiply', value: 2.0 }],
      visualColor: '#cc66ff', visualType: 'holy' }
  },
  // ===== W3-29: New ext factions (8) =====
  extFac_necro: {
    corePassive: { effects: [{ stat: 'maxHp', op: 'add', value: 0.1 }, { stat: 'necroCurseDamage', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['extFac_necro_s1', 'extFac_necro_s2', 'extFac_necro_s3'],
    ultimate: { id: 'ut_extFac_necro', name: '🧟 亡灵天灾', faction: 'extFac_necro', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '亡者大军，诅咒蔓延',
      effects: [{ stat: 'necroSkeletonCount', op: 'add', value: 3 }, { stat: 'necroCurseDamage', op: 'multiply', value: 2.0 }, { stat: 'necroPlague', op: 'set', value: true }],
      visualColor: '#5c8a4a', visualType: 'poison' }
  },
  extFac_iceberg: {
    corePassive: { effects: [{ stat: 'icebergSlamDamage', op: 'add', value: 8 }, { stat: 'defense', op: 'add', value: 0.1 }] },
    exclusiveSkills: ['extFac_iceberg_s1', 'extFac_iceberg_s2', 'extFac_iceberg_s3'],
    ultimate: { id: 'ut_extFac_iceberg', name: '🏔️ 冰河时代', faction: 'extFac_iceberg', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '冰山倾覆，万物冰封',
      effects: [{ stat: 'icebergSlamDamage', op: 'multiply', value: 2.0 }, { stat: 'freezeChance', op: 'add', value: 0.25 }, { stat: 'icebergCrush', op: 'set', value: true }],
      visualColor: '#a8d8ea', visualType: 'ice' }
  },
  extFac_voidwalker: {
    corePassive: { effects: [{ stat: 'voidwalkerStrikeChance', op: 'add', value: 0.1 }, { stat: 'dodgeChance', op: 'add', value: 0.03 }] },
    exclusiveSkills: ['extFac_voidwalker_s1', 'extFac_voidwalker_s2', 'extFac_voidwalker_s3'],
    ultimate: { id: 'ut_extFac_voidwalker', name: '🌀 虚空崩解', faction: 'extFac_voidwalker', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '穿梭虚空，瓦解现实',
      effects: [{ stat: 'voidwalkerStrikeChance', op: 'set', value: 0.4 }, { stat: 'voidwalkerDamage', op: 'multiply', value: 2.0 }, { stat: 'voidPhaseShift', op: 'set', value: true }],
      visualColor: '#8a6fe0', visualType: 'holy' }
  },
  extFac_alchemist: {
    corePassive: { effects: [{ stat: 'alchemyGoldBonus', op: 'add', value: 0.15 }, { stat: 'lifesteal', op: 'add', value: 0.04 }] },
    exclusiveSkills: ['extFac_alchemist_s1', 'extFac_alchemist_s2', 'extFac_alchemist_s3'],
    ultimate: { id: 'ut_extFac_alchemist', name: '⚗️ 贤者之石', faction: 'extFac_alchemist', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '点石成金，万金为我所用',
      effects: [{ stat: 'alchemyGoldBonus', op: 'multiply', value: 2.0 }, { stat: 'alchemyPotionChance', op: 'set', value: 0.5 }, { stat: 'goldDamageConvert', op: 'set', value: 0.15 }],
      visualColor: '#d4a017', visualType: 'holy' }
  },
  extFac_berserker: {
    corePassive: { effects: [{ stat: 'berserkerRageGain', op: 'add', value: 0.05 }, { stat: 'attack', op: 'multiply', value: 0.08 }] },
    exclusiveSkills: ['extFac_berserker_s1', 'extFac_berserker_s2', 'extFac_berserker_s3'],
    ultimate: { id: 'ut_extFac_berserker', name: '😡 不灭狂怒', faction: 'extFac_berserker', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '怒火焚身，不死不休',
      effects: [{ stat: 'berserkerRageGain', op: 'add', value: 0.3 }, { stat: 'attackSpeed', op: 'multiply', value: -0.3 }, { stat: 'berserkerUnstoppable', op: 'set', value: true }],
      visualColor: '#e04830', visualType: 'fire' }
  },
  extFac_hexblade: {
    corePassive: { effects: [{ stat: 'hexbladeHexChance', op: 'add', value: 0.1 }, { stat: 'critMult', op: 'add', value: 0.2 }] },
    exclusiveSkills: ['extFac_hexblade_s1', 'extFac_hexblade_s2', 'extFac_hexblade_s3'],
    ultimate: { id: 'ut_extFac_hexblade', name: '🧿 万咒归一', faction: 'extFac_hexblade', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '咒印齐鸣，万物皆咒',
      effects: [{ stat: 'hexbladeHexChance', op: 'set', value: 0.5 }, { stat: 'hexbladeBurstDamage', op: 'set', value: 80 }, { stat: 'hexbladeChain', op: 'set', value: true }],
      visualColor: '#a44cd6', visualType: 'poison' }
  },
  extFac_titan: {
    corePassive: { effects: [{ stat: 'titanSlamDamage', op: 'add', value: 8 }, { stat: 'defense', op: 'add', value: 0.12 }] },
    exclusiveSkills: ['extFac_titan_s1', 'extFac_titan_s2', 'extFac_titan_s3'],
    ultimate: { id: 'ut_extFac_titan', name: '🗿 泰坦陨落', faction: 'extFac_titan', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '巨人之力，撼动天地',
      effects: [{ stat: 'titanSlamDamage', op: 'multiply', value: 2.0 }, { stat: 'titanStunChance', op: 'set', value: 0.5 }, { stat: 'maxHp', op: 'multiply', value: 0.5 }],
      visualColor: '#9a8f7c', visualType: 'fire' }
  },
  extFac_hive: {
    corePassive: { effects: [{ stat: 'hiveStingers', op: 'add', value: 2 }, { stat: 'hiveStingDamage', op: 'add', value: 3 }] },
    exclusiveSkills: ['extFac_hive_s1', 'extFac_hive_s2', 'extFac_hive_s3'],
    ultimate: { id: 'ut_extFac_hive', name: '🐝 蜂群风暴', faction: 'extFac_hive', type: 'passive', rarity: 'legendary', ultimate: true,
      description: '蜂群蔽日，吞噬一切',
      effects: [{ stat: 'hiveStingers', op: 'add', value: 4 }, { stat: 'hiveStingDamage', op: 'multiply', value: 2.0 }, { stat: 'hiveSwarm', op: 'set', value: true }],
      visualColor: '#e8b030', visualType: 'poison' }
  }
};

// Build exclusive→faction lookup and inject ultimates into SKILLS pool
var _EXCLUSIVE_TO_FACTION = {};
(function() {
  for (var fid in FACTION_SYSTEM) {
    if (!FACTION_SYSTEM.hasOwnProperty(fid)) continue;
    var exc = FACTION_SYSTEM[fid].exclusiveSkills;
    for (var i = 0; i < exc.length; i++) {
      _EXCLUSIVE_TO_FACTION[exc[i]] = fid;
    }
    if (FACTION_SYSTEM[fid].ultimate) {
      GAME_CONFIG.SKILLS.push(FACTION_SYSTEM[fid].ultimate);
    }
  }
})();

class SkillManager {
  constructor(player) {
    this.player = player;

    // XP & level
    this.xp = 0;
    this.level = 1;
    this.skillPoints = 0;

    // Learned skills: Map of skillId → stack count (1 = base, 2+ = stacked)
    this.learnedSkills = new Map();

    // Weapon levels: Map of weaponId → level (0 = not owned, 1-5 = owned)
    this.weaponLevels = new Map();

    // Reference to WeaponManager (set externally by main.js)
    this.weaponManager = null;

    // Active skill cooldowns: Map of skillId → remaining ms
    this.activeCooldowns = new Map();

    // Conditional skill cooldowns: Map of skillId → remaining ms
    this.conditionalCooldowns = new Map();

    // Active timed effects: array of { skillId, remaining, mods: [...], buffRecords: [...] }
    this._activeTimers = [];

    // Temporary stat buff records: array of { stat, modIndex, _tempId }
    // Used to remove temporary modifiers when they expire
    this._tempBuffs = [];

    // Level-up UI state
    this._pendingLevelUps = 0;
    this._isChoosing = false;
    this._nextTempId = 1;

    // Slot expansion system
    this.MAX_WEAPON_SLOTS = 6;
    this.MAX_PASSIVE_SLOTS = 6;
    this.weaponSlotsUnlocked = 4;   // Start with 4 weapon slots for smoother endless runs
    this.passiveSlotsUnlocked = 2;  // Start with 2 passive skill slots
    this._slotUnlockLevel = 5;      // Minimum level for passive slot expansion

    // Fusion system state
    this.fusedWeapons = new Set();   // Set of fused weapon IDs already created
    this.fusedSkills = new Set();    // Set of fused skill IDs already created
    this._pendingFusions = [];       // Array of available fusion recipes
    this.onFusionAvailable = null;   // Callback: (fusions) => {} — called when new fusion becomes available
    this.fusionCoreCount = 0;        // Number of fusion cores in inventory
    this.catalystFireCount = 0;      // 元素融合剂 (catalystFire) 数量
    this.catalystVoidCount = 0;      // 传奇融合剂 (catalystVoid) 数量

    // Faction system state
    this._factionPassiveApplied = false;
    this._exclusiveSkillsLearned = {};  // factionId → [skillId, ...]
    this._ultimateUnlocked = {};        // factionId → boolean

    // Auto-apply faction passive on creation if faction already set
    if (this.player.factionId) {
      this.applyFactionPassive();
    }

    // Link SkillManager to player for bidirectional access
    if (typeof this.player.linkSkillManager === 'function') {
      this.player.linkSkillManager(this);
    }
  }

  // ====================================================================
  //  FACTION PASSIVE
  // ====================================================================

  /**
   * Apply faction core passive (permanent stat modifiers).
   * Called once on game start when faction is set.
   */
  applyFactionPassive() {
    if (this._factionPassiveApplied) return;
    var fid = this.player.factionId;
    if (!fid) return;
    var fData = FACTION_SYSTEM[fid];

    this._factionPassiveApplied = true;
    this._exclusiveSkillsLearned[fid] = this._exclusiveSkillsLearned[fid] || [];
    this._ultimateUnlocked[fid] = this._ultimateUnlocked[fid] || false;

    if (fData && fData.corePassive) {
      this.player.applyStatModifiers(fData.corePassive.effects);
    }

    this._grantFactionSignatureActive(fid);

    // Visual feedback: faction-colored burst
    this._spawnFactionVisual(this.player.x, this.player.y, 'burst');
  }

  /**
   * 开局赠送流派专属主动战技（自动释放）
   */
  _grantFactionSignatureActive(fid) {
    var fCfg = GAME_CONFIG.FACTIONS[fid];
    var skillId = (fCfg && fCfg.signatureActive) ? fCfg.signatureActive : this._findFactionActiveSkillId(fid);
    if (!skillId || this.learnedSkills.has(skillId)) return;

    var skill = this._findSkill(skillId);
    if (!skill || skill.type !== 'active') return;

    this.learnedSkills.set(skillId, 1);
    var warmCd = skill.cooldown ? Math.min(skill.cooldown * 0.12, 700) : 500;
    this.activeCooldowns.set(skillId, warmCd);

    if (window.ui && typeof window.ui.showToast === 'function') {
      window.ui.showToast('⚡ ' + skill.name + ' [自动释放]', 2200, (fCfg && fCfg.color) || '#ffdd00');
    }
  }

  _findFactionActiveSkillId(fid) {
    var skills = GAME_CONFIG.SKILLS || [];
    var best = null;
    var bestScore = -1;
    for (var i = 0; i < skills.length; i++) {
      var s = skills[i];
      if (s.faction !== fid || s.type !== 'active' || s.ultimate) continue;
      var score = 0;
      if (s.rarity === 'legendary') score = 4;
      else if (s.rarity === 'epic') score = 3;
      else if (s.rarity === 'rare') score = 2;
      else score = 1;
      if (score > bestScore) { bestScore = score; best = s.id; }
    }
    return best;
  }

  /** 玩家默认射击方向：直线向前（朝上） */
  _getForwardAngle(spreadRad) {
    var a = -Math.PI / 2;
    if (spreadRad) a += (Math.random() - 0.5) * spreadRad;
    return a;
  }

  /**
   * Check if all exclusive skills for a faction are learned.
   * If so, inject the ultimate into the next skill choice.
   */
  _checkUltimateUnlock(factionId) {
    var fData = FACTION_SYSTEM[factionId];
    if (!fData || !fData.ultimate) return false;
    if (this._ultimateUnlocked[factionId]) return false;

    var excList = fData.exclusiveSkills;
    for (var i = 0; i < excList.length; i++) {
      if (!this.learnedSkills.has(excList[i])) return false;
    }
    return true;
  }

  /**
   * Spawn faction-colored visual effect.
   * @param {number} x - Origin X
   * @param {number} y - Origin Y
   * @param {string} type - 'burst' | 'aura' | 'unlock'
   */
  _spawnFactionVisual(x, y, type) {
    var fid = this.player.factionId;
    if (!fid) return;
    var faction = GAME_CONFIG.FACTIONS[fid];
    if (!faction) return;
    var color = faction.color;

    // Parse hex color
    var r = parseInt(color.slice(1, 3), 16);
    var g = parseInt(color.slice(3, 5), 16);
    var b = parseInt(color.slice(5, 7), 16);

    if (type === 'burst') {
      // Expanding ring burst
      window.game.addEntity({
        x: x, y: y, radius: 10, maxRadius: 120,
        active: true, category: 'particle', drawLayer: 4,
        _age: 0, _r: r, _g: g, _b: b,
        update: function(dt) {
          this._age += dt;
          this.radius += 300 * dt;
          if (this.radius >= this.maxRadius) { this.active = false; window.game.removeEntity(this); }
        },
        draw: function(ctx) {
          if (this.radius <= 0 || this.radius >= this.maxRadius || !isFinite(this.radius)) return;
          var alpha = 1 - (this.radius / this.maxRadius);
          ctx.save();
          ctx.strokeStyle = 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',' + (alpha * 0.8) + ')';
          ctx.lineWidth = 3 * alpha;
          ctx.beginPath();
          ctx.arc(this.x, this.y, Math.max(1, Math.min(this.radius, this.maxRadius)), 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',' + (alpha * 0.15) + ')';
          ctx.fill();
          ctx.restore();
        }
      });
      // Particle sparks
      for (var i = 0; i < 12; i++) {
        var angle = (i / 12) * Math.PI * 2;
        var spd = 100 + Math.random() * 150;
        window.game.addEntity({
          x: x, y: y, vx: Math.cos(angle) * spd, vy: Math.sin(angle) * spd,
          active: true, category: 'particle', drawLayer: 4,
          _age: 0, _life: 0.6, _r: r, _g: g, _b: b,
          update: function(dt) {
            this._age += dt;
            this.x += this.vx * dt;
            this.y += this.vy * dt;
            this.vx *= 0.96;
            this.vy *= 0.96;
            if (this._age >= this._life) window.game.removeEntity(this);
          },
          draw: function(ctx) {
            var alpha = 1 - (this._age / this._life);
            ctx.fillStyle = 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',' + alpha + ')';
            ctx.beginPath();
            ctx.arc(this.x, this.y, 2 + alpha * 2, 0, Math.PI * 2);
            ctx.fill();
          }
        });
      }
    } else if (type === 'unlock') {
      // Dramatic screen flash + expanding rings
      if (window.ParticleSystem) {
        ParticleSystem.screenFlash('rgba(' + r + ',' + g + ',' + b + ',0.3)', 500);
      }
      window.game.addShake(6);
      for (var ring = 0; ring < 3; ring++) {
        (function(ringIdx) {
          setTimeout(function() {
            window.game.addEntity({
              x: x, y: y, radius: 10, maxRadius: 200 + ringIdx * 80,
              active: true, category: 'particle', drawLayer: 4,
              _age: 0, _r: r, _g: g, _b: b,
              update: function(dt) {
                this._age += dt;
                this.radius += 400 * dt;
                if (this.radius >= this.maxRadius) window.game.removeEntity(this);
              },
              draw: function(ctx) {
                if (this.radius >= this.maxRadius) return;
                var alpha = 1 - (this.radius / this.maxRadius);
                ctx.save();
                ctx.strokeStyle = 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',' + (alpha * 0.9) + ')';
                ctx.lineWidth = 4 * alpha;
                ctx.beginPath();
          ctx.arc(this.x, this.y, Math.max(1, Math.min(this.radius, this.maxRadius)), 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
              }
            });
          }, ringIdx * 150);
        })(ring);
      }
    }
  }

  /**
   * Spawn persistent ultimate aura that follows the player.
   * Visual style depends on faction's visualType.
   */
  _spawnUltimateAura() {
    var self = this;
    var fid = this.player.factionId;
    if (!fid) return;
    var faction = GAME_CONFIG.FACTIONS[fid];
    if (!faction) return;
    var color = faction.color;
    var r = parseInt(color.slice(1, 3), 16);
    var g = parseInt(color.slice(3, 5), 16);
    var b = parseInt(color.slice(5, 7), 16);
    var vType = (FACTION_SYSTEM[fid].ultimate && FACTION_SYSTEM[fid].ultimate.visualType) || 'holy';

    window.game.addEntity({
      active: true, category: 'particle', drawLayer: 4,
      _age: 0, _r: r, _g: g, _b: b, _vType: vType, _sm: self,
      update: function(dt) {
        this._age += dt;
        var p = window.game.player;
        if (!p || !p.active) { window.game.removeEntity(this); return; }
        this.x = p.x;
        this.y = p.y;
      },
      draw: function(ctx) {
        var p = window.game.player;
        if (!p) return;
        var t = this._age;
        var baseR = 28 + Math.sin(t * 3) * 6;
        ctx.save();

        if (this._vType === 'fire') {
          // Fire aura: flickering orange glow
          var flicker = 0.6 + Math.sin(t * 12) * 0.2 + Math.sin(t * 19) * 0.1;
          var grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, baseR + 10);
          grad.addColorStop(0, 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',' + (0.25 * flicker) + ')');
          grad.addColorStop(0.6, 'rgba(255,150,30,' + (0.12 * flicker) + ')');
          grad.addColorStop(1, 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, baseR + 10, 0, Math.PI * 2);
          ctx.fill();
        } else if (this._vType === 'ice') {
          // Ice aura: crystalline blue ring
          ctx.strokeStyle = 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',' + (0.4 + Math.sin(t * 2) * 0.15) + ')';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, baseR, 0, Math.PI * 2);
          ctx.stroke();
          // Frost particles
          for (var i = 0; i < 6; i++) {
            var ang = t * 1.5 + (i / 6) * Math.PI * 2;
            var px = p.x + Math.cos(ang) * (baseR + 4);
            var py = p.y + Math.sin(ang) * (baseR + 4);
            ctx.fillStyle = 'rgba(200,230,255,' + (0.5 + Math.sin(t * 4 + i) * 0.3) + ')';
            ctx.beginPath();
            ctx.arc(px, py, 1.5, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (this._vType === 'lightning') {
          // Lightning aura: yellow sparks
          ctx.strokeStyle = 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',' + (0.3 + Math.sin(t * 8) * 0.2) + ')';
          ctx.lineWidth = 1.5;
          for (var j = 0; j < 4; j++) {
            if (Math.sin(t * 10 + j * 2.5) > 0.3) {
              var sa = (j / 4) * Math.PI * 2 + t * 2;
              ctx.beginPath();
              ctx.moveTo(p.x + Math.cos(sa) * baseR * 0.6, p.y + Math.sin(sa) * baseR * 0.6);
              ctx.lineTo(p.x + Math.cos(sa) * (baseR + 8), p.y + Math.sin(sa) * (baseR + 8));
              ctx.stroke();
            }
          }
        } else if (this._vType === 'poison') {
          // Poison aura: green bubbles
          var pAlpha = 0.3 + Math.sin(t * 2) * 0.1;
          var grad2 = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, baseR + 8);
          grad2.addColorStop(0, 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',' + (pAlpha * 0.5) + ')');
          grad2.addColorStop(1, 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',0)');
          ctx.fillStyle = grad2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, baseR + 8, 0, Math.PI * 2);
          ctx.fill();
          for (var k = 0; k < 4; k++) {
            var ba = t * 1.2 + k * 1.8;
            var br = baseR * 0.5 + Math.sin(t * 3 + k) * baseR * 0.3;
            var bx = p.x + Math.cos(ba) * br;
            var by = p.y + Math.sin(ba) * br;
            ctx.fillStyle = 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',0.35)';
            ctx.beginPath();
            ctx.arc(bx, by, 2 + Math.sin(t * 5 + k) * 1, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // Holy/default aura: radiant glow
          var hAlpha = 0.2 + Math.sin(t * 2.5) * 0.1;
          var grad3 = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, baseR + 12);
          grad3.addColorStop(0, 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',' + (hAlpha * 0.6) + ')');
          grad3.addColorStop(0.5, 'rgba(255,255,255,' + (hAlpha * 0.2) + ')');
          grad3.addColorStop(1, 'rgba(' + this._r + ',' + this._g + ',' + this._b + ',0)');
          ctx.fillStyle = grad3;
          ctx.beginPath();
          ctx.arc(p.x, p.y, baseR + 12, 0, Math.PI * 2);
          ctx.fill();
          // Rotating rays
          for (var m = 0; m < 6; m++) {
            var ra = t * 1.0 + (m / 6) * Math.PI * 2;
            ctx.fillStyle = 'rgba(255,255,255,' + (0.08 + Math.sin(t * 3 + m) * 0.05) + ')';
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x + Math.cos(ra) * (baseR + 15), p.y + Math.sin(ra) * (baseR + 15));
            ctx.lineTo(p.x + Math.cos(ra + 0.15) * (baseR * 0.4), p.y + Math.sin(ra + 0.15) * (baseR * 0.4));
            ctx.closePath();
            ctx.fill();
          }
        }
        ctx.restore();
      }
    });
  }

  // ====================================================================
  //  XP SYSTEM
  // ====================================================================

  /**
   * Add XP, apply multiplier, check for level-ups.
   */
  addXp(amount) {
    var mult = 1;
    if (this.player.stats && this.player.stats.xpMultiplier !== undefined) {
      mult = 1 + this.player.stats.xpMultiplier;
    }
    this.xp += amount * mult;

    // Process all level-ups
    while (this.xp >= this.xpNeeded) {
      this.levelUp();
    }
    // Show level-up choices once (all pending are accumulated)
    if (this._pendingLevelUps > 0 && !this._isChoosing) {
      this._showLevelUpChoices();
    }
  }

  /**
   * XP needed for current level → next level.
   * Reads from GAME_CONFIG.BALANCE.XP_CURVE[level], capped at last entry.
   */
  get xpNeeded() {
    var curve = GAME_CONFIG.BALANCE.XP_CURVE;
    var idx = this.level;
    if (idx < curve.length) return curve[idx];
    return curve[curve.length - 1];
  }

  /**
   * Gain a level. Deducts XP, increments level, queues UI callback.
   */
  levelUp() {
    this.xp -= this.xpNeeded;
    this.level++;
    this.skillPoints++;
    this._pendingLevelUps++;
  }

  /**
   * Show level-up skill selection (pauses game, fires callback).
   */
  _finishLevelUpFlow() {
    this._pendingLevelUps = Math.max(0, (this._pendingLevelUps || 1) - 1);
    if (this._pendingLevelUps > 0) {
      this._isChoosing = false;
      this._showLevelUpChoices();
      return;
    }
    this._isChoosing = false;
    window._isLevelingUp = false;
    if (window.game) window.game.resume();
  }

  _showLevelUpChoices() {
    if (this._isChoosing) return;
    var choices = this.getSkillChoices(3);
    if (!choices || choices.length === 0) {
      this._finishLevelUpFlow();
      return;
    }
    this._isChoosing = true;
    window._isLevelingUp = true;
    if (this.onLevelUp) {
      this.onLevelUp(choices);
    }
  }

  // ====================================================================
  //  SKILL SELECTION (weighted random)
  // ====================================================================

  /**
   * Get `count` random skill/weapon choices from the combined pool.
   * Weighted by rarity and faction bias (3x weight for matching faction).
   * Includes both skills (unlearned) and weapons (owned=upgrade, new=acquire).
   * @param {number} count - Number of choices (default 3)
   * @returns {Array} Array of skill/weapon config objects with _choiceType field
   */
  getSkillChoices(count) {
    count = count || 3;

    // B4/B5: Auto-upgrade duplicate weapons and skills before building choices
    // Auto-upgrade one random owned weapon (if any below max level)
    this._autoUpgradeRandomWeapon();
    // Auto-stack one random learned skill (if any)
    this._autoUpgradeRandomSkill();

    // Build pool of ALL skills (learned ones can be re-selected for stacking)
    var pool = [];
    var playerFaction = this.player.factionId;

    for (var i = 0; i < GAME_CONFIG.SKILLS.length; i++) {
      var skill = GAME_CONFIG.SKILLS[i];
      if (skill.fused) continue; // Fused skills don't appear in normal choices
      if (skill.ultimate) continue; // Ultimates handled separately below
      // Exclusive skills: only appear for matching faction
      var ownerFaction = _EXCLUSIVE_TO_FACTION[skill.id];
      if (ownerFaction && ownerFaction !== playerFaction) continue;
      var curStack = this.learnedSkills.get(skill.id) || 0;
      // Skip new passive skills when passive slots are full
      if (skill.type === 'passive' && curStack === 0 &&
          this._countEquippedPassiveSkills() >= this.passiveSlotsUnlocked) {
        continue;
      }
      pool.push({ _choiceType: 'skill', _data: skill, _stackCount: curStack });
    }

    // Check if ultimate talent should be offered
    if (playerFaction && this._checkUltimateUnlock(playerFaction)) {
      var ultSkill = FACTION_SYSTEM[playerFaction].ultimate;
      if (ultSkill) {
        var ultStack = this.learnedSkills.get(ultSkill.id) || 0;
        pool.push({ _choiceType: 'skill', _data: ultSkill, _stackCount: ultStack });
      }
    }

    // Build pool of weapons (exclude fused weapons — they're created via fusion)
    var weapons = GAME_CONFIG.WEAPONS;
    var upgradeCfg = GAME_CONFIG.WEAPON_UPGRADE;
    var maxLvl = (typeof window.getWeaponMaxLevel === 'function')
      ? window.getWeaponMaxLevel()
      : (upgradeCfg ? upgradeCfg.maxLevel : 5);
    var wm = this.weaponManager;
    var hasEmptySlot = wm && wm._findEmptySlot ? wm._findEmptySlot() >= 0 : true;
    for (var wid in weapons) {
      if (!weapons.hasOwnProperty(wid)) continue;
      var w = weapons[wid];
      if (w.fused && !(typeof window.isUnlimitedUpgradeMode === 'function' && window.isUnlimitedUpgradeMode())) continue;
      var curLvl = this.weaponLevels.get(wid) || 0;
      if (curLvl >= maxLvl) continue; // Already max level, skip
      // If weapon is not yet owned, only offer it when a slot is available
      if (curLvl === 0 && !hasEmptySlot) continue;
      // Create a weapon choice entry
      var wChoice = {
        _choiceType: 'weapon',
        _data: w,
        _weaponId: wid,
        _currentLevel: curLvl,
        _nextLevel: curLvl + 1,
        _hasEmptySlot: hasEmptySlot,
      };
      pool.push(wChoice);
    }

    // --- Slot expansion choices ---
    // Count empty weapon slots
    var emptyWeaponSlots = this.MAX_WEAPON_SLOTS - this.weaponSlotsUnlocked;
    // Count empty passive slots (only if level >= _slotUnlockLevel)
    var emptyPassiveSlots = (this.level >= this._slotUnlockLevel)
      ? this.MAX_PASSIVE_SLOTS - this.passiveSlotsUnlocked
      : 0;

    if (emptyWeaponSlots > 0) {
      pool.push({
        _choiceType: 'slot',
        _slotType: 'weapon',
        _data: {
          icon: '🔫',
          name: '新武器槽',
          rarity: 'rare',
          description: '增加一个武器槽位 (' + this.weaponSlotsUnlocked + '/' + this.MAX_WEAPON_SLOTS + ')'
        }
      });
    }
    if (emptyPassiveSlots > 0) {
      pool.push({
        _choiceType: 'slot',
        _slotType: 'passive',
        _data: {
          icon: '🛡️',
          name: '新被动槽',
          rarity: 'rare',
          description: '增加一个被动槽位 (' + this.passiveSlotsUnlocked + '/' + this.MAX_PASSIVE_SLOTS + ')'
        }
      });
    }

    // Nothing left to choose
    if (pool.length === 0) return [];
    // Clamp count to pool size
    if (count > pool.length) count = pool.length;

    var factionId = this.player.factionId;
    var choices = [];

    for (var c = 0; c < count; c++) {
      // Calculate weights
      var totalWeight = 0;
      var weightedList = [];
      for (var j = 0; j < pool.length; j++) {
        var item = pool[j];
        var d = item._data;
        var weight = GAME_CONFIG.RARITY_WEIGHTS[d.rarity] || 1;
        // Faction bias: 3x weight for matching faction skills (only for skills)
        if (item._choiceType === 'skill' && d.faction === factionId) {
          weight *= 3;
        }
        // Faction signature weapons: 2.5x weight for thematic weapons
        if (item._choiceType === 'weapon' && factionId && GAME_CONFIG.FACTION_SIGNATURE_WEAPONS) {
          var sigList = GAME_CONFIG.FACTION_SIGNATURE_WEAPONS[factionId];
          if (sigList && sigList.indexOf(item._weaponId) >= 0) {
            weight *= 2.5;
          }
        }
        // Weapon upgrade: slight weight boost for already-owned weapons (encourage upgrading)
        if (item._choiceType === 'weapon' && item._currentLevel > 0) {
          weight *= 1.5;
        }
        // Slot choices: high priority when slots are empty (weight = emptySlots * 20)
        if (item._choiceType === 'slot') {
          var emptyCount = (item._slotType === 'weapon')
            ? (this.MAX_WEAPON_SLOTS - this.weaponSlotsUnlocked)
            : (this.MAX_PASSIVE_SLOTS - this.passiveSlotsUnlocked);
          weight = Math.max(10, emptyCount * 20);
        }
        totalWeight += weight;
        weightedList.push({ item: item, weight: weight, cumulative: totalWeight });
      }

      // Weighted random pick
      var roll = Math.random() * totalWeight;
      var picked = null;
      var pickedIdx = -1;
      for (var k = 0; k < weightedList.length; k++) {
        if (roll < weightedList[k].cumulative) {
          picked = weightedList[k].item;
          pickedIdx = k;
          break;
        }
      }
      // Fallback (shouldn't happen)
      if (!picked) {
        picked = pool[pool.length - 1];
        pickedIdx = pool.length - 1;
      }

      choices.push(picked);
      // Remove from pool to avoid duplicate choices
      pool.splice(pickedIdx, 1);
      if (pool.length === 0) break;
    }

    return choices;
  }

  _countEquippedPassiveSkills() {
    var count = 0;
    var self = this;
    this.learnedSkills.forEach(function(stack, skillId) {
      var sk = self._findSkill(skillId);
      if (sk && sk.type === 'passive' && stack > 0) count++;
    });
    return count;
  }

  // ====================================================================
  //  LEARN SKILL
  // ====================================================================

  /**
   * Learn a skill by ID. Apply passive effects, register active cooldowns,
   * or set up conditional triggers.
   */
  learnSkill(skillId) {
    var skill = this._findSkill(skillId);
    if (!skill) return;

    // Track stack count: increment if already learned, start at 1 if new
    var prevCount = this.learnedSkills.get(skillId) || 0;

    // Enforce passive skill slot limit for new passives
    if (skill.type === 'passive' && prevCount === 0) {
      var passiveCount = this._countEquippedPassiveSkills();
      if (passiveCount >= this.passiveSlotsUnlocked) {
        if (window.ui) {
          window.ui.showToast('🛡️ 被动槽已满 (' + passiveCount + '/' + this.passiveSlotsUnlocked + ')', 2000, '#ffaa00');
        }
        return;
      }
    }

    this.learnedSkills.set(skillId, prevCount + 1);
    if (window.UpgradeTrack) UpgradeTrack.increment('skills', skillId);
    if (window.CodexProgressManager && prevCount === 0) {
      window.CodexProgressManager.discoverSkill(skillId);
    }

    switch (skill.type) {
      case 'passive':
        // Apply stat modifiers from effects array (re-apply for each stack)
        this.player.applyStatModifiers(skill.effects);
        break;
      case 'active':
        // 战技自动释放：首次学习后短暂预热再进入自动循环
        if (prevCount === 0) {
          var warmCd = skill.cooldown ? Math.min(skill.cooldown * 0.15, 800) : 600;
          this.activeCooldowns.set(skillId, warmCd);
        }
        break;
      case 'conditional':
        // Conditional skills are handled by trigger methods (onKill, onHit, etc.)
        // Register cooldown if skill has one (only on first learn)
        if (skill.cooldown && prevCount === 0) {
          this.conditionalCooldowns.set(skillId, 0);
        }
        break;
    }

    // Check for available fusions after learning a skill
    var availableFusions = this.checkFusions();
    if (availableFusions.length > 0 && this.onFusionAvailable) {
      this.onFusionAvailable(availableFusions);
    }

    // Track exclusive skill learning and check ultimate unlock
    var fid = this.player.factionId;
    if (fid && FACTION_SYSTEM[fid]) {
      var ownerFaction = _EXCLUSIVE_TO_FACTION[skillId];
      if (ownerFaction === fid) {
        if (!this._exclusiveSkillsLearned[fid]) this._exclusiveSkillsLearned[fid] = [];
        if (this._exclusiveSkillsLearned[fid].indexOf(skillId) === -1) {
          this._exclusiveSkillsLearned[fid].push(skillId);
          // Visual feedback for exclusive skill acquisition
          this._spawnFactionVisual(this.player.x, this.player.y, 'burst');
        }
        // Check if all 3 exclusives learned → unlock ultimate
        if (this._checkUltimateUnlock(fid) && !this._ultimateUnlocked[fid]) {
          this._ultimateUnlocked[fid] = true;
          // Dramatic unlock visual
          this._spawnFactionVisual(this.player.x, this.player.y, 'unlock');
          if (window.ui) {
            var ult = FACTION_SYSTEM[fid].ultimate;
            window.ui.showToast('🌟 终极天赋解锁: ' + ult.name, 3000, ult.visualColor || '#ffaa00');
          }
        }
      }
      // If ultimate itself was learned, apply aura visual
      var ultData = FACTION_SYSTEM[fid].ultimate;
      if (ultData && skillId === ultData.id) {
        this._spawnUltimateAura();
      }
    }

    this._pendingLevelUps--;
    if (this._pendingLevelUps > 0) {
      // More level-ups pending: show next set of choices
      this._isChoosing = false; // Reset before recursive call
      this._showLevelUpChoices();
    } else {
      this._isChoosing = false;
      window._isLevelingUp = false;
      if (window.game) window.game.resume();
    }
  }

  // ====================================================================
  //  WEAPON SELECTION & UPGRADE
  // ====================================================================

  /**
   * Select or upgrade a weapon by ID.
   * If weapon is new: find first empty slot in weaponManager.weaponSlots, assign it there.
   *   If all slots full, auto-replace slot 0 with a warning.
   * If weapon is already owned: upgrade its level (up to max) in its current slot.
   * @param {string} weaponId - key in GAME_CONFIG.WEAPONS
   */
  selectWeapon(weaponId) {
    var wCfg = GAME_CONFIG.WEAPONS[weaponId];
    if (!wCfg) return;

    var upgradeCfg = GAME_CONFIG.WEAPON_UPGRADE;
    var maxLvl = (typeof window.getWeaponMaxLevel === 'function')
      ? window.getWeaponMaxLevel()
      : (upgradeCfg ? upgradeCfg.maxLevel : 5);
    var curLvl = this.weaponLevels.get(weaponId) || 0;
    var isNew = curLvl === 0;

    // Level or acquire
    if (curLvl < maxLvl) {
      curLvl++;
      this.weaponLevels.set(weaponId, curLvl);
      if (window.UpgradeTrack) UpgradeTrack.increment('weapons', weaponId);
    }

    // Slot management via WeaponManager
    if (this.weaponManager) {
      var wmSlots = this.weaponManager.weaponSlots;

      if (isNew) {
        var slotIdx = this.weaponManager._findEmptySlot
          ? this.weaponManager._findEmptySlot()
          : -1;
        if (slotIdx < 0) {
          if (window.ui) window.ui.showToast('武器槽已满！请在背包中调整或购买武器槽+1', 2500, '#ff6644');
        } else {
          this.weaponManager.addWeaponToSlot(weaponId, slotIdx);
        }
      }

      // Sync the slot's level to match weaponLevels (source of truth for damage/fire-rate calcs)
      for (var i = 0; i < wmSlots.length; i++) {
        if (wmSlots[i] && wmSlots[i].weaponId === weaponId) {
          wmSlots[i].level = curLvl;
          break;
        }
      }

      this._applyWeaponUpgrades(weaponId);
    }

    // Show toast notification
    if (window.ui) {
      var label = upgradeCfg && upgradeCfg.descriptions ? upgradeCfg.descriptions[curLvl] : ('Lv' + curLvl);
      if (isNew) {
        window.ui.showToast(wCfg.icon + ' 获得武器: ' + wCfg.name, 2000, wCfg.bulletColor || '#ffdd00');
      } else {
        window.ui.showToast(wCfg.icon + ' ' + wCfg.name + ' 升级至 ' + label, 2000, wCfg.bulletColor || '#ffdd00');
      }
      if (window.ui._markWeaponBarDirty) window.ui._markWeaponBarDirty();
    }
    if (window.CodexProgressManager && isNew) CodexProgressManager.discoverWeapon(weaponId);

    // Check for available fusions after weapon upgrade
    var availableFusions = this.checkFusions();
    if (availableFusions.length > 0 && this.onFusionAvailable) {
      this.onFusionAvailable(availableFusions);
    }

    // Handle pending level-ups (same logic as learnSkill)
    this._pendingLevelUps--;
    if (this._pendingLevelUps > 0) {
      this._isChoosing = false;
      this._showLevelUpChoices();
    } else {
      this._isChoosing = false;
      window._isLevelingUp = false;
      if (window.game) window.game.resume();
    }
  }

  // ====================================================================
  //  B4/B5: AUTO-UPGRADE DUPLICATE WEAPONS &amp; SKILLS
  // ====================================================================
  //  B4/B5: AUTO-UPGRADE DUPLICATE WEAPONS & SKILLS
  // ====================================================================

  /**
   * Auto-upgrade one random owned weapon that is below max level.
   * Called during getSkillChoices(). B4 requirement.
   * Uses lightweight upgrade (does NOT trigger level-up UI flow).
   */
  _autoUpgradeRandomWeapon() {
    var upgradeCfg = GAME_CONFIG.WEAPON_UPGRADE;
    var maxLvl = (typeof window.getWeaponMaxLevel === 'function')
      ? window.getWeaponMaxLevel()
      : (upgradeCfg ? upgradeCfg.maxLevel : 5);

    // Collect all owned weapons below max level that are NOT fused and currently equipped
    var candidates = [];
    var weapons = GAME_CONFIG.WEAPONS;
    var wmSlots = this.weaponManager ? this.weaponManager.weaponSlots : null;
    for (var wid in weapons) {
      if (!weapons.hasOwnProperty(wid)) continue;
      var w = weapons[wid];
      if (w.fused) continue;
      var curLvl = this.weaponLevels.get(wid) || 0;
      if (curLvl > 0 && curLvl < maxLvl) {
        // Only auto-upgrade weapons that are currently in a slot
        if (wmSlots) {
          var inSlot = false;
          for (var i = 0; i < wmSlots.length; i++) {
            if (wmSlots[i] && wmSlots[i].weaponId === wid) { inSlot = true; break; }
          }
          if (!inSlot) continue;
        }
        candidates.push(wid);
      }
    }

    if (candidates.length === 0) return;

    // Pick one random candidate and upgrade it (no UI flow triggers)
    var pick = candidates[Math.floor(Math.random() * candidates.length)];
    var wCfg = GAME_CONFIG.WEAPONS[pick];
    var curLvl = this.weaponLevels.get(pick) || 0;
    var newLvl = curLvl + 1;

    this.weaponLevels.set(pick, newLvl);

    // Sync slot level
    if (wmSlots) {
      for (var i = 0; i < wmSlots.length; i++) {
        if (wmSlots[i] && wmSlots[i].weaponId === pick) {
          wmSlots[i].level = newLvl;
          break;
        }
      }
    }

    // B4: Toast
    var label = upgradeCfg && upgradeCfg.descriptions ? upgradeCfg.descriptions[newLvl] : ('Lv' + newLvl);
    if (window.ui) {
      window.ui.showToast('⚔️ ' + (wCfg ? wCfg.name : pick) + ' 自动升级至 ' + label, 2000, (wCfg ? wCfg.bulletColor : '#ffdd00'));
    }
  }

  /**
   * Auto-stack one random learned skill (if any).
   * Called during getSkillChoices(). B5 requirement.
   * Uses lightweight stack (does NOT trigger level-up UI flow).
   */
  _autoUpgradeRandomSkill() {
    var candidates = [];
    var learnedEntries = Array.from(this.learnedSkills.entries());
    for (var i = 0; i < learnedEntries.length; i++) {
      var skillId = learnedEntries[i][0];
      var skill = this._findSkill(skillId);
      if (!skill || skill.fused || skill.ultimate) continue;
      candidates.push(skillId);
    }

    if (candidates.length === 0) return;

    var pick = candidates[Math.floor(Math.random() * candidates.length)];
    var stackCount = (this.learnedSkills.get(pick) || 0) + 1;
    this.learnedSkills.set(pick, stackCount);

    // Re-apply passive effects
    var skill = this._findSkill(pick);
    if (skill && skill.type === 'passive') {
      this.player.applyStatModifiers(skill.effects);
    }

    // B5: Toast
    if (window.ui) {
      var skillName = skill ? skill.name : pick;
      window.ui.showToast('✨ ' + skillName + ' 自动堆叠至 Lv' + stackCount, 2000, '#ffaa44');
    }
  }

  // ====================================================================
  //  SLOT EXPANSION
  // ====================================================================

  /**
   * Assign a new weapon or passive slot.
   * Called when player selects a slot expansion card in the level-up choices.
   * @param {string} slotType - 'weapon' or 'passive'
   */
  _assignSlot(slotType) {
    if (slotType === 'weapon') {
      var wCap = (typeof window.getWeaponSlotCap === 'function') ? window.getWeaponSlotCap() : this.MAX_WEAPON_SLOTS;
      if (this.weaponSlotsUnlocked >= wCap) {
        this._finishLevelUpFlow();
        return;
      }
      if (typeof window.tryExpandWeaponSlots === 'function') {
        window.tryExpandWeaponSlots(this.weaponSlotsUnlocked + 1);
      }
      this.weaponSlotsUnlocked++;
      this.MAX_WEAPON_SLOTS = Math.max(this.MAX_WEAPON_SLOTS, this.weaponSlotsUnlocked);
      if (this.weaponManager) {
        this.weaponManager.maxWeaponSlots = this.weaponSlotsUnlocked;
      }
      if (window.ui) {
        window.ui.showToast('🔫 新武器槽已解锁 (' + this.weaponSlotsUnlocked + '槽)', 2000, '#ffdd44');
      }
    } else if (slotType === 'passive') {
      var pCap = (typeof window.getPassiveSlotCap === 'function') ? window.getPassiveSlotCap() : this.MAX_PASSIVE_SLOTS;
      if (this.passiveSlotsUnlocked >= pCap) {
        this._finishLevelUpFlow();
        return;
      }
      if (typeof window.tryExpandPassiveSlots === 'function') {
        window.tryExpandPassiveSlots(this.passiveSlotsUnlocked + 1);
      }
      this.passiveSlotsUnlocked++;
      this.MAX_PASSIVE_SLOTS = Math.max(this.MAX_PASSIVE_SLOTS, this.passiveSlotsUnlocked);
      if (this.weaponManager) this.weaponManager.maxPassiveSlots = this.passiveSlotsUnlocked;
      if (window.ui) {
        window.ui.showToast('🛡️ 新被动槽已解锁 (' + this.passiveSlotsUnlocked + '槽)', 2000, '#44ddff');
      }
    }

    // Handle pending level-ups (same pattern as learnSkill / selectWeapon)
    this._pendingLevelUps--;
    if (this._pendingLevelUps > 0) {
      this._isChoosing = false;
      this._showLevelUpChoices();
    } else {
      this._isChoosing = false;
      window._isLevelingUp = false;
      if (window.game) window.game.resume();
    }
  }

  /**
   * Apply weapon upgrade stat modifiers based on weapon level.
   * Modifies the weapon's effective stats by adjusting player stat modifiers.
   * @param {string} weaponId
   */
  _applyWeaponUpgrades(weaponId) {
    // Weapon upgrades are applied dynamically during fire() in weapons.js
    // via getWeaponDamageMult() and getWeaponFireRateMult() which read from here.
    // No permanent stat modifiers needed — the WeaponManager reads these methods.
  }

  /**
   * Get damage multiplier for a weapon based on its upgrade level.
   * Called by WeaponManager.fire().
   * @param {string} weaponId
   * @returns {number} damage multiplier (1.0 at base)
   */
  /**
   * Extrapolate weapon upgrade multiplier beyond configured array (endless high levels).
   */
  _scaleWeaponMult(arr, lvl) {
    if (!arr || arr.length === 0) return 1.0;
    var idx = Math.max(0, lvl);
    if (idx < arr.length) return arr[idx];
    var last = arr[arr.length - 1];
    var prev = arr[Math.max(0, arr.length - 2)] || last;
    var ratio = prev !== 0 ? last / prev : 1.08;
    return last * Math.pow(ratio, idx - arr.length + 1);
  }

  getWeaponDamageMult(weaponId) {
    var lvl = this.weaponLevels.get(weaponId) || 0;
    if (lvl <= 0) return 1.0;
    var upgradeCfg = GAME_CONFIG.WEAPON_UPGRADE;
    if (!upgradeCfg || !upgradeCfg.damageMult) return 1.0;
    return this._scaleWeaponMult(upgradeCfg.damageMult, lvl);
  }

  /**
   * Get fire rate multiplier for a weapon based on its upgrade level.
   * Called by WeaponManager.fire(). Lower = faster.
   * @param {string} weaponId
   * @returns {number} fire rate multiplier (1.0 at base)
   */
  getWeaponFireRateMult(weaponId) {
    var lvl = this.weaponLevels.get(weaponId) || 0;
    if (lvl <= 0) return 1.0;
    var upgradeCfg = GAME_CONFIG.WEAPON_UPGRADE;
    if (!upgradeCfg || !upgradeCfg.fireRateMult) return 1.0;
    return this._scaleWeaponMult(upgradeCfg.fireRateMult, lvl);
  }

  /**
   * Get special stat multiplier for a weapon based on its upgrade level.
   * Used for weapon-specific stats (explosion radius, chain count, etc.).
   * @param {string} weaponId
   * @returns {number} special multiplier (1.0 at base)
   */
  getWeaponSpecialMult(weaponId) {
    var lvl = this.weaponLevels.get(weaponId) || 0;
    if (lvl <= 0) return 1.0;
    var upgradeCfg = GAME_CONFIG.WEAPON_UPGRADE;
    if (!upgradeCfg || !upgradeCfg.specialMult) return 1.0;
    return this._scaleWeaponMult(upgradeCfg.specialMult, lvl);
  }

  // ====================================================================
  //  FUSION SYSTEM
  // ====================================================================

  /**
   * Check all fusion recipes and return those that are now available.
   * A fusion is available when both ingredients are at the required level
   * and the fusion hasn't been completed yet.
   * Weapon fusions also require at least one fusion core.
   * @returns {Array} Array of available fusion recipe objects
   */
  checkFusions() {
    var recipes = GAME_CONFIG.FUSION_RECIPES;
    if (!recipes) return [];
    var requiredLevel = recipes.requiredLevel || 5;
    var tier2Level = recipes.tier2RequiredLevel || requiredLevel;
    var available = [];

    var hasFusionCore = this.fusionCoreCount > 0;
    for (var i = 0; i < recipes.weapons.length; i++) {
      var recipe = recipes.weapons[i];
      if (this.fusedWeapons.has(recipe.id)) continue;
      var reqLvl = recipe.tier === 2 ? tier2Level : requiredLevel;
      var lvlA = this.weaponLevels.get(recipe.ingredientA) || 0;
      var lvlB = this.weaponLevels.get(recipe.ingredientB) || 0;
      if (lvlA >= reqLvl && lvlB >= reqLvl && hasFusionCore && this._hasCatalystFor(recipe)) {
        available.push({ type: 'weapon', recipe: recipe });
      }
    }

    // Check skill fusions (also require fusion core for consistency)
    for (var j = 0; j < recipes.skills.length; j++) {
      var sRecipe = recipes.skills[j];
      if (this.fusedSkills.has(sRecipe.id)) continue;
      var hasA = this.learnedSkills.has(sRecipe.ingredientA);
      var hasB = this.learnedSkills.has(sRecipe.ingredientB);
      // For skills, both must be learned and a fusion core is required
      if (hasA && hasB && hasFusionCore && this._hasCatalystFor(sRecipe)) {
        available.push({ type: 'skill', recipe: sRecipe });
      }
    }

    return available;
  }

  /**
   * Check whether the player owns the catalyst required by a recipe.
   * Recipes without a `catalyst` field have no extra material requirement.
   * @param {object} recipe - Fusion recipe from FUSION_RECIPES
   * @returns {boolean} true when the recipe needs no catalyst or the catalyst is held
   */
  _hasCatalystFor(recipe) {
    if (!recipe || !recipe.catalyst) return true;
    return this._catalystCount(recipe.catalyst) > 0;
  }

  /**
   * Get the held count for a catalyst type.
   * @param {string} type - 'catalystFire' or 'catalystVoid'
   * @returns {number} held count (0 for unknown types)
   */
  _catalystCount(type) {
    if (type === 'catalystFire') return this.catalystFireCount || 0;
    if (type === 'catalystVoid') return this.catalystVoidCount || 0;
    return 0;
  }

  /**
   * Consume the catalyst required by a recipe (if any).
   * @param {object} recipe - Fusion recipe from FUSION_RECIPES
   */
  _consumeCatalyst(recipe) {
    if (!recipe || !recipe.catalyst) return;
    if (recipe.catalyst === 'catalystFire' && this.catalystFireCount > 0) {
      this.catalystFireCount--;
    } else if (recipe.catalyst === 'catalystVoid' && this.catalystVoidCount > 0) {
      this.catalystVoidCount--;
    }
  }

  /**
   * Execute a weapon fusion: consume both ingredient weapons and a fusion core, create the fused weapon.
   * @param {object} recipe - Fusion recipe from FUSION_RECIPES.weapons
   */
  executeWeaponFusion(recipe) {
    if (this.fusedWeapons.has(recipe.id)) return false;

    // Check fusion core
    if (this.fusionCoreCount <= 0) return false;

    // Check extra catalyst material (if the recipe requires one)
    if (!this._hasCatalystFor(recipe)) return false;

    // Mark as fused
    this.fusedWeapons.add(recipe.id);

    // Consume one fusion core
    this.fusionCoreCount--;

    // Consume the recipe's catalyst (if any)
    this._consumeCatalyst(recipe);

    // Remove ingredient weapons from weaponLevels (they're consumed)
    this.weaponLevels.delete(recipe.ingredientA);
    this.weaponLevels.delete(recipe.ingredientB);

    // Add the fused weapon at max level
    var fusedWeaponId = recipe.result;
    var fusedLevel = (typeof window.getWeaponMaxLevel === 'function')
      ? window.getWeaponMaxLevel()
      : (GAME_CONFIG.WEAPON_UPGRADE.maxLevel || 5);
    this.weaponLevels.set(fusedWeaponId, fusedLevel);

    // Remove ingredient weapons from their slots and place the fused weapon
    if (this.weaponManager) {
      var wmSlots = this.weaponManager.weaponSlots;

      // Clear ingredient weapons from their slots
      for (var i = 0; i < wmSlots.length; i++) {
        if (wmSlots[i] && (wmSlots[i].weaponId === recipe.ingredientA || wmSlots[i].weaponId === recipe.ingredientB)) {
          this.weaponManager.removeWeaponFromSlot(i);
        }
      }

      // Place fused weapon in first empty slot (or slot 0)
      var slotIdx = -1;
      for (var i = 0; i < wmSlots.length; i++) {
        if (!wmSlots[i]) { slotIdx = i; break; }
      }
      if (slotIdx === -1) slotIdx = 0;
      this.weaponManager.addWeaponToSlot(fusedWeaponId, slotIdx);

      // Sync level on the slot
      var maxLevel = GAME_CONFIG.WEAPON_UPGRADE.maxLevel || 5;
      for (var i = 0; i < wmSlots.length; i++) {
        if (wmSlots[i] && wmSlots[i].weaponId === fusedWeaponId) {
          wmSlots[i].level = maxLevel;
          break;
        }
      }
    }

    // Show toast
    if (window.ui) {
      window.ui.showToast('🔮 融合成功: ' + recipe.name + '!', 3000, '#ff44ff');
    }

    return true;
  }

  /**
   * Execute a skill fusion: mark both ingredients as fused, learn the fused skill.
   * @param {object} recipe - Fusion recipe from FUSION_RECIPES.skills
   */
  executeSkillFusion(recipe) {
    if (this.fusedSkills.has(recipe.id)) return false;

    // Check fusion core
    if (this.fusionCoreCount <= 0) return false;

    // Check extra catalyst material (if the recipe requires one)
    if (!this._hasCatalystFor(recipe)) return false;

    // Check that the result skill exists in SKILLS config.
    // Must run BEFORE consuming the core / marking the recipe fused,
    // otherwise a missing config would waste the core and block retries.
    var fusedSkill = this._findSkill(recipe.result);
    if (!fusedSkill) {
      if (window.ui) {
        window.ui.showToast('⚠️ 融合技能配置缺失: ' + recipe.result, 3000, '#ff4444');
      }
      return false;
    }

    // Mark as fused
    this.fusedSkills.add(recipe.id);

    // Consume one fusion core
    this.fusionCoreCount--;

    // Consume the recipe's catalyst (if any)
    this._consumeCatalyst(recipe);

    // Remove ingredient skills from learnedSkills (they're consumed)
    this.learnedSkills.delete(recipe.ingredientA);
    this.learnedSkills.delete(recipe.ingredientB);

    // Add the fused skill
    this.learnedSkills.set(recipe.result, 1);

    // Apply the fused skill's effects
    if (fusedSkill.type === 'active' && fusedSkill.cooldown) {
      this.activeCooldowns.set(recipe.result, 0);
    }

    // Show toast
    if (window.ui) {
      window.ui.showToast('✨ 融合成功: ' + recipe.name + '!', 3000, '#44ffff');
    }

    return true;
  }

  /**
   * Get all fusion recipes (for UI display / codex).
   * @returns {object} { weapons: [...], skills: [...] }
   */
  getAllFusionRecipes() {
    return GAME_CONFIG.FUSION_RECIPES || { weapons: [], skills: [] };
  }

  /**
   * Check if a specific fusion has been completed.
   * @param {string} fusionId
   * @returns {boolean}
   */
  isFusionComplete(fusionId) {
    return this.fusedWeapons.has(fusionId) || this.fusedSkills.has(fusionId);
  }

  /**
   * Add fusion cores to inventory.
   * @param {number} count - number of cores to add (default 1)
   */
  addFusionCore(count) {
    this.fusionCoreCount += (count || 1);
    // Notify player
    if (window.ui) {
      window.ui.showToast('🔮 获得融合核心! (拥有: ' + this.fusionCoreCount + ')', 2000, '#cc44ff');
    }
    // Check if any new fusions are now available
    var availableFusions = this.checkFusions();
    if (availableFusions.length > 0 && this.onFusionAvailable) {
      this.onFusionAvailable(availableFusions);
    }
  }

  /**
   * Check if player has at least one fusion core.
   * @returns {boolean}
   */
  hasFusionCore() {
    return this.fusionCoreCount > 0;
  }

  /**
   * Add fusion catalysts to inventory.
   * Catalysts are extra materials required by advanced fusion recipes.
   * @param {string} type - 'catalystFire' or 'catalystVoid'
   * @param {number} count - number of catalysts to add (default 1)
   */
  addCatalyst(type, count) {
    if (type === 'catalystFire') this.catalystFireCount += (count || 1);
    else if (type === 'catalystVoid') this.catalystVoidCount += (count || 1);
    else return;
    // Notify player
    var names = { catalystFire: '🧪 元素融合剂', catalystVoid: '💠 传奇融合剂' };
    if (window.ui) {
      window.ui.showToast((names[type] || '融合剂') + ' +' + (count || 1) + ' (拥有: ' + this._catalystCount(type) + ')', 2000, '#ff88cc');
    }
    // Check if any new fusions are now available
    var availableFusions = this.checkFusions();
    if (availableFusions.length > 0 && this.onFusionAvailable) {
      this.onFusionAvailable(availableFusions);
    }
  }

  /**
   * Check if player has at least one catalyst of the given type.
   * @param {string} type - 'catalystFire' or 'catalystVoid'
   * @returns {boolean}
   */
  hasCatalyst(type) {
    return this._catalystCount(type) > 0;
  }

  /**
   * Open a weapon crate: gives the player a random unowned weapon.
   */
  _openWeaponCrate() {
    if (!this.weaponManager) return;
    var allWeapons = GAME_CONFIG.WEAPONS;
    if (!allWeapons) return;
    var owned = [];
    this.weaponLevels.forEach(function(lvl, wid) { owned.push(wid); });
    var unowned = [];
    for (var wid in allWeapons) {
      if (allWeapons.hasOwnProperty(wid) && owned.indexOf(wid) === -1 && !allWeapons[wid].fused) {
        unowned.push(wid);
      }
    }
    if (unowned.length === 0) {
      if (window.ui) window.ui.showToast('📦 已拥有所有武器!', 2000, '#ffaa00');
      return;
    }
    var pick = unowned[Math.floor(Math.random() * unowned.length)];
    this.weaponLevels.set(pick, 1);
    var emptySlot = this.weaponManager._findEmptySlot
      ? this.weaponManager._findEmptySlot() : -1;
    if (emptySlot >= 0) {
      this.weaponManager.addWeaponToSlot(pick, emptySlot);
      if (this.weaponManager.weaponSlots[emptySlot]) {
        this.weaponManager.weaponSlots[emptySlot].level = 1;
      }
    }
    if (window.ui) {
      var wCfg = allWeapons[pick];
      window.ui.showToast('📦 获得新武器: ' + (wCfg ? wCfg.name : pick) + '!', 2500, '#44ddff');
    }
    // Codex discovery
    if (window.CodexProgressManager) {
      window.CodexProgressManager.discoverWeapon(pick);
    }
  }

  // ====================================================================
  //  PASSIVE EFFECTS
  // ====================================================================

  /**
   * Recalculate all passive stat modifiers from learned passive skills.
   * Calls player._recalculateStats() to rebuild computed stats.
   */
  applyPassiveEffects() {
    this.player._recalculateStats();
  }

  // ====================================================================
  //  UPDATE (per-frame)
  // ====================================================================

  /**
   * Update cooldowns, active timers, and auto-fire active skills.
   * @param {number} dt - Delta time in seconds
   */
  update(dt) {
    var dtMs = dt * 1000;

    // --- Decrement active skill cooldowns & auto-fire ---
    this.activeCooldowns.forEach(function(remaining, skillId, map) {
      var newRemaining = remaining - dtMs;
      if (newRemaining <= 0) {
        // Cooldown ready: fire the active skill and reset cooldown
        map.set(skillId, 0);
        this._dispatchActive(skillId);
      } else {
        map.set(skillId, newRemaining);
      }
    }.bind(this));

    // --- Decrement conditional skill cooldowns ---
    this.conditionalCooldowns.forEach(function(remaining, skillId, map) {
      if (remaining > 0) {
        var newRemaining = remaining - dtMs;
        map.set(skillId, Math.max(0, newRemaining));
      }
    }.bind(this));

    // --- Decrement active timed effects (temporary buffs) ---
    for (var i = this._activeTimers.length - 1; i >= 0; i--) {
      var timer = this._activeTimers[i];
      timer.remaining -= dtMs;
      if (timer.remaining <= 0) {
        this._removeTempBuffs(timer);
        this._activeTimers.splice(i, 1);
      }
    }

    // --- Star charge accumulation ---
    var player = this.player;
    if (player && player.stats) {
      var chargeRate = player.stats.chargeRate || 0;
      var maxCharge = player.stats.maxStarCharge || 0;
      if (chargeRate > 0 && maxCharge > 0) {
        // Accumulate charge over time
        player.stats.starCharge = (player.stats.starCharge || 0) + chargeRate * dtMs / 1000;
        if (player.stats.starCharge >= maxCharge) {
          player.stats.starCharge = maxCharge;
          this.onMaxCharge(player.x, player.y);
        }
      }
    }

    // --- Rune effect proc timer ---
    if (player && player.stats && player.stats.runeDrop > 0) {
      this._runeProcTimer = (this._runeProcTimer || 0) + dtMs;
      // Proc rune effect every 3 seconds when rune stats are present
      if (this._runeProcTimer >= 3000) {
        this._runeProcTimer = 0;
        if (player.stats.runeEffect && Math.random() < player.stats.runeEffect) {
          this.onRuneTrigger(player.x, player.y);
        }
      }
    }
  }

  // ====================================================================
  //  TRIGGER HANDLERS
  // ====================================================================

  /**
   * Fire onKill trigger. Called when an enemy is killed.
   * @param {number} x - Kill position X
   * @param {number} y - Kill position Y
   */
  onKill(x, y) {
    this._fireConditional('onKill', x, y);
  }

  /**
   * Fire onHit trigger when player lands an attack on an enemy.
   * @param {number} x - Hit position X
   * @param {number} y - Hit position Y
   */
  onAttackHit(x, y) {
    this._fireConditional('onHit', x, y);
  }

  /**
   * @deprecated Use onAttackHit for attack conditionals; kept for player-damage hooks.
   */
  onHit() {
    this._fireConditional('onHit');
  }

  /**
   * Fire onDodge trigger. Called when the player dodges an attack.
   */
  onDodge() {
    this._fireConditional('onDodge');
  }

  /**
   * Fire onCrit trigger. Called when the player lands a critical hit.
   * @param {number} x - Hit position X
   * @param {number} y - Hit position Y
   */
  onCrit(x, y) {
    this._fireConditional('onCrit', x, y);
  }

  /**
   * Fire onPickup trigger. Called when the player picks up an item.
   */
  onPickup() {
    this._fireConditional('onPickup');
  }

  /**
   * Fire onKillFrozen trigger. Called when a frozen enemy is killed.
   * @param {number} x - Kill position X
   * @param {number} y - Kill position Y
   */
  onKillFrozen(x, y) {
    this._fireConditional('onKillFrozen', x, y);
  }

  /**
   * Fire onStealthEnd trigger. Called when shadow stealth expires.
   */
  onStealthEnd() {
    this._fireConditional('onStealthEnd');
  }

  /**
   * Fire onRuneTrigger trigger. Called when a rune effect procs.
   * @param {number} x - Event position X
   * @param {number} y - Event position Y
   */
  onRuneTrigger(x, y) {
    this._fireConditional('onRuneTrigger', x, y);
  }

  /**
   * Fire onDecoyDestroy trigger. Called when a decoy is destroyed.
   * @param {number} x - Destroy position X
   * @param {number} y - Destroy position Y
   */
  onDecoyDestroy(x, y) {
    this._fireConditional('onDecoyDestroy', x, y);
  }

  /**
   * Fire onLethalDamage trigger. Called when the player would die.
   */
  onLethalDamage() {
    this._fireConditional('onLethalDamage');
  }

  /**
   * Fire onMaxCharge trigger. Called when star charge reaches maximum.
   * @param {number} x - Player position X
   * @param {number} y - Player position Y
   */
  onMaxCharge(x, y) {
    this._fireConditional('onMaxCharge', x, y);
  }

  // ====================================================================
  //  INTERNAL: DISPATCH
  // ====================================================================

  /**
   * Find and fire all learned conditional skills matching the given trigger.
   * @param {string} trigger - Trigger type ('onKill', 'onHit', etc.)
   * @param {number} [x] - Event position X
   * @param {number} [y] - Event position Y
   */
  _fireConditional(trigger, x, y) {
    var player = this.player;
    var self = this;
    this.learnedSkills.forEach(function(count, skillId) {
      var skill = self._findSkill(skillId);
      if (!skill || skill.type !== 'conditional' || skill.trigger !== trigger) return;

      // Check conditional cooldown
      if (skill.cooldown) {
        var cd = self.conditionalCooldowns.get(skill.id) || 0;
        if (cd > 0) return;
      }

      // Check probability (chance field on individual effects)
      var effects = skill.effects || [];
      var byChance = [];
      var guaranteed = [];
      for (var j = 0; j < effects.length; j++) {
        var fx = effects[j];
        if (fx.chance !== undefined) {
          if (Math.random() < fx.chance) {
            byChance.push(fx);
          }
        } else {
          guaranteed.push(fx);
        }
      }

      var allFx = guaranteed.concat(byChance);
      if (allFx.length === 0) return;

      // Set cooldown if skill has one
      if (skill.cooldown) {
        self.conditionalCooldowns.set(skill.id, skill.cooldown);
      }

      // Position for position-dependent effects
      var posX = (x !== undefined) ? x : player.x;
      var posY = (y !== undefined) ? y : player.y;

      // Apply effects
      for (var k = 0; k < allFx.length; k++) {
        self._applyEffect(allFx[k], posX, posY, skill);
      }

      // If skill has a duration, register temp buff tracking
      if (skill.duration && allFx.length > 0) {
        self._registerTempTimer(skill, allFx);
      }
    });
  }

  /**
   * Dispatch an active skill (auto-fire when cooldown is ready).
   * @param {string} skillId
   */
  _dispatchActive(skillId) {
    var skill = this._findSkill(skillId);
    if (!skill || skill.type !== 'active') return;

    var player = this.player;
    var effects = skill.effects || [];

    for (var i = 0; i < effects.length; i++) {
      var fx = effects[i];
      if (fx.chance !== undefined) {
        if (Math.random() >= fx.chance) continue;
      }
      this._applyEffect(fx, player.x, player.y, skill);
    }

    // Reset cooldown after firing
    if (skill.cooldown) {
      this.activeCooldowns.set(skillId, skill.cooldown);
    }
  }

  /**
   * Apply a single effect object.
   * @param {object} fx - Effect config
   * @param {number} x - Origin X
   * @param {number} y - Origin Y
   * @param {object} skill - Parent skill config
   */
  _applyEffect(fx, x, y, skill) {
    // Stat modifier effects
    if (fx.stat !== undefined) {
      var mod = {
        stat: fx.stat,
        op: fx.op || 'add',
        value: fx.value,
        condition: fx.condition || null,
        duration: fx.duration || 0
      };

      if (fx.duration && fx.duration > 0) {
        // Temporary stat buff: apply and track for expiry
        this._applyTempStatMod(mod, fx.duration);
      } else {
        // Permanent or instant stat change
        if (fx.stat === 'hp') {
          if (fx.value > 0) this.player.heal(fx.value);
          else this.player.takeDamage(-fx.value);
        } else if (fx.stat === 'shieldAmount') {
          // Instant shield gain
          this.player.maxShield = (this.player.maxShield || 0) + fx.value;
          this.player.shield = Math.min(
            (this.player.shield || 0) + fx.value,
            this.player.maxShield
          );
        } else {
          this.player.applyStatModifiers([{
            stat: fx.stat,
            op: fx.op || 'add',
            value: fx.value,
            condition: fx.condition || null
          }]);
        }
      }
      return;
    }

    // Action effects
    if (fx.action !== undefined) {
      switch (fx.action) {
        case 'shockwave':
          this._doShockwave(x, y, fx.damage, fx.radius);
          break;
        case 'lightning':
          this._doLightning(fx.damage, fx.count);
          break;
        case 'timeSlow':
          this._doTimeSlow(fx.amount, fx.duration);
          break;
        case 'invincible':
          this._doInvincible(fx.duration);
          break;
        case 'burstFire':
          this._doBurstFire(fx.bulletCount, fx.duration);
          break;
        case 'fireNova':
          this._doFireNova(x, y, fx.damage, fx.radius, fx.burnDuration);
          break;
        case 'blizzard':
          this._doBlizzard(x, y, fx.damage, fx.duration, fx.radius);
          break;
        case 'shieldBurst':
          this._doShieldBurst(x, y, fx.damage, fx.radius);
          break;
        case 'plague':
          this._doPlague(x, y, fx.damage, fx.duration, fx.radius);
          break;
        case 'bulletStorm':
          this._doBulletStorm(fx.bulletCount, fx.duration, fx.spreadAngle);
          break;
        case 'overdrive':
          this._doOverdrive(fx.damage, fx.duration);
          break;
        case 'orbitalStrike':
          this._doOrbitalStrike(fx.damage, fx.radius, fx.count);
          break;
        case 'clone':
          this._doClone(fx.count, fx.duration);
          break;
        case 'explosion':
          this._doExplosion(x, y, fx.damage, fx.radius);
          break;
        case 'poisonSpread':
          this._doPoisonSpread(x, y, fx.damage, fx.radius, fx.duration);
          break;
        case 'freeze':
          this._doFreeze(fx.chance, fx.duration);
          break;
        case 'chainDamage':
          this._doChainDamage(x, y, fx.damage, fx.radius);
          break;
        case 'chainLightning':
          this._doChainLightningFromHit(x, y, fx.damage, fx.chainCount, fx.chainRange);
          break;
        case 'execute':
          this._doExecute(fx.threshold, fx.damage);
          break;
        case 'counterStrike':
          this._doCounterStrike(x, y, fx.damage, fx.radius);
          break;
        case 'plagueBlizzard':
          this._doPlagueBlizzard(x, y, fx.damage, fx.duration, fx.radius, fx.poisonDamage, fx.poisonDuration, fx.slowAmount);
          break;
        case 'stormFire':
          this._doStormFire(x, y, fx.damage, fx.chainCount, fx.chainRange, fx.burnDamage, fx.burnDuration);
          break;
        case 'vampiricShield':
          this._doVampiricShield(fx.shieldAmount, fx.duration, fx.lifestealOnHit, fx.reflectDamage);
          break;
        // --- Meteor / Fire ---
        case 'meteorShower':
          this._doMeteorShower(x, y, fx.damage, fx.count, fx.duration, fx.radius, fx.fallRadius);
          break;
        case 'firePillar':
          this._doFirePillar(x, y, fx.damage, fx.duration, fx.radius, fx.count);
          break;
        case 'pyroclasm':
          this._doPyroclasm(x, y, fx.damage, fx.radius, fx.expanding, fx.duration);
          break;
        case 'inferno':
          this._doInferno(x, y, fx.damage, fx.duration, fx.radius, fx.burnDamage, fx.burnDuration);
          break;
        case 'flameWave':
          this._doFlameWave(x, y, fx.damage, fx.radius, fx.angle);
          break;
        // --- Ice / Frost ---
        case 'frostNova':
          this._doFrostNova(x, y, fx.damage, fx.radius, fx.freezeDuration);
          break;
        case 'iceWall':
          this._doIceWall(x, y, fx.duration, fx.wallWidth, fx.hp, fx.blocksBullets);
          break;
        case 'hailstorm':
          this._doHailstorm(x, y, fx.damage, fx.count, fx.duration, fx.radius, fx.slowAmount);
          break;
        case 'frostArmor':
          this._doFrostArmor(fx.duration, fx.freezeAttackers, fx.freezeDuration, fx.defense);
          break;
        // --- Lightning / Thunder ---
        case 'thunderbolt':
          this._doThunderbolt(x, y, fx.damage, fx.radius, fx.stunDuration);
          break;
        case 'lightningDash':
          this._doLightningDash(fx.damage, fx.trailDamage, fx.distance, fx.trailDuration);
          break;
        case 'staticField':
          this._doStaticField(x, y, fx.damage, fx.duration, fx.radius, fx.tickRate);
          break;
        case 'thunderclap':
          this._doThunderclap(x, y, fx.damage, fx.radius, fx.stunDuration);
          break;
        // --- Poison / Toxic ---
        case 'poisonCloud':
          this._doPoisonCloud(x, y, fx.damage, fx.duration, fx.radius, fx.poisonDamage, fx.poisonDuration);
          break;
        case 'toxicNova':
          this._doToxicNova(x, y, fx.damage, fx.radius, fx.poisonDamage, fx.poisonDuration);
          break;
        case 'acidRain':
          this._doAcidRain(x, y, fx.damage, fx.duration, fx.radius, fx.defenseShred);
          break;
        case 'venomStrike':
          this._doVenomStrike(fx.damage, fx.poisonDamage, fx.poisonDuration, fx.singleTarget);
          break;
        // --- Summon / Minions ---
        case 'summonTurret':
          this._doSummonTurret(x, y, fx.damage, fx.duration, fx.fireRate, fx.count);
          break;
        case 'summonWolves':
          this._doSummonWolves(x, y, fx.damage, fx.duration, fx.count, fx.speed);
          break;
        case 'landmine':
          this._doLandmine(x, y, fx.damage, fx.radius, fx.count, fx.duration);
          break;
        case 'arcaneMissiles':
          this._doArcaneMissiles(x, y, fx.damage, fx.count, fx.homing, fx.homingStrength);
          break;
        // --- Defense / Barrier ---
        case 'barrier':
          this._doBarrier(fx.shieldAmount, fx.duration, fx.radius);
          break;
        case 'phalanx':
          this._doPhalanx(fx.shieldOrbs, fx.duration, fx.orbDamage, fx.blockBullets);
          break;
        case 'runicShield':
          this._doRunicShield(fx.shieldAmount, fx.duration, fx.reflectDamage, fx.healOnBlock);
          break;
        case 'reverseBullets':
          this._doReverseBullets(fx.duration, fx.radius, fx.reflectedDamage);
          break;
        // --- Mobility / Teleport ---
        case 'teleport':
          this._doTeleport(fx.range, fx.damage, fx.radius);
          break;
        case 'warpStrike':
          this._doWarpStrike(fx.damage, fx.stunDuration, fx.teleportToEnemy);
          break;
        case 'smokeBomb':
          this._doSmokeBomb(fx.duration, fx.radius, fx.stealth, fx.enemySlow);
          break;
        case 'phantomStrike':
          this._doPhantomStrike(fx.damage, fx.count, fx.dashDistance, fx.slashRadius);
          break;
        // --- AOE / Explosion ---
        case 'chainExplosion':
          this._doChainExplosion(x, y, fx.damage, fx.radius, fx.chainCount, fx.chainRange);
          break;
        case 'doom':
          this._doDoom(x, y, fx.damage, fx.radius, fx.delay, fx.screenShake);
          break;
        case 'earthquake':
          this._doEarthquake(x, y, fx.damage, fx.duration, fx.radius, fx.tickRate, fx.stunChance);
          break;
        case 'plasmaBall':
          this._doPlasmaBall(x, y, fx.damage, fx.speed, fx.radius, fx.duration, fx.pierce);
          break;
        // --- Special / Unique ---
        case 'laserSweep':
          this._doLaserSweep(x, y, fx.damage, fx.duration, fx.sweepAngle, fx.beamLength, fx.tickRate);
          break;
        case 'deathMark':
          this._doDeathMark(fx.damageMultiplier, fx.duration, fx.targetCount);
          break;
        case 'bladeStorm':
          this._doBladeStorm(x, y, fx.damage, fx.duration, fx.radius, fx.tickRate, fx.pierce);
          break;
        case 'sunburst':
          this._doSunburst(x, y, fx.damage, fx.radius, fx.blindDuration, fx.healAmount);
          break;
        case 'avalanche':
          this._doAvalanche(x, y, fx.damage, fx.duration, fx.radius, fx.pushForce, fx.slowAmount);
          break;
        case 'soulDrain':
          this._doSoulDrain(x, y, fx.damage, fx.lifesteal, fx.duration, fx.radius);
          break;
        case 'voidSphere':
          this._doVoidSphere(x, y, fx.damage, fx.speed, fx.radius, fx.duration, fx.pullForce);
          break;
        case 'enrage':
          this._doEnrage(fx.attackBoost, fx.speedBoost, fx.duration, fx.takeMoreDamage);
          break;
        case 'healingWard':
          this._doHealingWard(x, y, fx.healPerSec, fx.duration, fx.radius);
          break;
        case 'lightningRod':
          this._doLightningRod(x, y, fx.damage, fx.duration, fx.radius, fx.strikeInterval, fx.targetRandomEnemy);
          break;
        case 'frozenComet':
          this._doFrozenComet(x, y, fx.damage, fx.radius, fx.freezeDuration, fx.impactDamage, fx.splashRadius);
          break;
        case 'whirlwind':
          this._doWhirlwind(x, y, fx.damage, fx.duration, fx.radius, fx.tickRate);
          break;
        case 'runeChain':
          this._doRuneChain(x, y, fx.damage, fx.radius, fx.chainCount);
          break;
        case 'rewind':
          this._doRewind(fx.healPercent);
          break;
        case 'starBurst':
          this._doStarBurst(x, y, fx.damage, fx.radius, fx.chargeReset);
          break;
        // --- Mass content extension actives (nova/heal) ---
        case 'nova':
          this._doNova(x, y, fx.damage, fx.radius);
          break;
        case 'heal':
          this._doHeal(fx.amount);
          break;
        // --- Holy / Order / Truth ---
        case 'holyNova':
          this._doHolyNova(x, y, fx.damage, fx.radius, fx.healAmount);
          break;
        case 'smite':
          this._doSmite(fx.damage, fx.bossMultiplier);
          break;
        case 'judgment':
          this._doJudgment(x, y, fx.damage, fx.radius, fx.bossDamage, fx.stunDuration);
          break;
        case 'trueJudgment':
          this._doTrueJudgment(x, y, fx.damage, fx.radius, fx.trueDamage);
          break;
        case 'truePierce':
          this._doTruePierce(fx.damage);
          break;
        case 'orderSanction':
          this._doOrderSanction(x, y, fx.damage, fx.radius, fx.enemySlow, fx.duration);
          break;
        case 'orderStrike':
          this._doOrderStrike(x, y, fx.damage, fx.radius, fx.slowAmount);
          break;
        case 'consecration':
          this._doConsecration(x, y, fx.damage, fx.duration, fx.radius, fx.healPerSec);
          break;
        case 'trueshot':
          this._doTrueshot(fx.damage, fx.singleTarget, fx.guaranteedCrit);
          break;
        case 'assassinate':
          this._doAssassinate(fx.damage, fx.teleportRange, fx.executeThreshold);
          break;
        case 'iaijutsu':
          this._doIaijutsu(x, y, fx.damage, fx.radius, fx.lineWidth);
          break;
        // --- Shadow / Nightmare / Fear ---
        case 'voidStrike':
          this._doVoidStrike(x, y, fx.damage, fx.radius, fx.shadowBonus);
          break;
        case 'shadowStrike':
          this._doShadowStrike(fx.damage, fx.teleportRange, fx.backstabMultiplier);
          break;
        case 'shadowStep':
          this._doShadowStep(x, y, fx.damage, fx.radius, fx.teleportRange);
          break;
        case 'nightfall':
          this._doNightfall(fx.duration, fx.enemySlow, fx.playerAttackBoost, fx.radius);
          break;
        case 'nightmare':
          this._doNightmare(x, y, fx.damage, fx.confuseDuration, fx.fearChance);
          break;
        case 'abyssGaze':
          this._doAbyssGaze(x, y, fx.damage, fx.duration, fx.radius, fx.fearDuration);
          break;
        case 'haunt':
          this._doHaunt(x, y, fx.damage, fx.duration, fx.radius, fx.fearChance);
          break;
        // --- Gravity / Void / Black hole ---
        case 'blackHole':
          this._doBlackHole(x, y, fx.damage, fx.duration, fx.radius, fx.pullForce, fx.finalExplosion);
          break;
        case 'singularity':
          this._doSingularity(x, y, fx.damage, fx.duration, fx.radius, fx.pullForce);
          break;
        case 'abyssGate':
          this._doAbyssGate(x, y, fx.damage, fx.duration, fx.radius, fx.executeThreshold, fx.pullForce);
          break;
        case 'voidRift':
          this._doVoidRift(x, y, fx.damage, fx.duration, fx.radius, fx.executeChance);
          break;
        case 'gravityCrush':
          this._doGravityCrush(x, y, fx.damage, fx.radius, fx.threshold);
          break;
        case 'orbitCapture':
          this._doOrbitCapture(fx.damage, fx.orbitRadius, fx.orbitSpeed, fx.maxOrbits);
          break;
        // --- Time ---
        case 'timeFreeze':
          this._doTimeFreeze(fx.duration, fx.radius);
          break;
        case 'chronosphere':
          this._doChronosphere(fx.timeSlow, fx.duration, fx.speedBoost, fx.cooldownReset);
          break;
        case 'paradox':
          this._doParadox(fx.doubleCastChance);
          break;
        // --- Wind / Storm / Tornado ---
        case 'tornado':
          this._doTornado(x, y, fx.damage, fx.duration, fx.radius, fx.travelSpeed, fx.pullForce);
          break;
        case 'tempest':
          this._doTempest(x, y, fx.damage, fx.duration, fx.radius, fx.pushForce, fx.vacuum);
          break;
        case 'cyclone':
          this._doCyclone(x, y, fx.damage, fx.duration, fx.radius, fx.pushForce, fx.bulletReflect);
          break;
        case 'gust':
          this._doGust(x, y, fx.damage, fx.pushForce, fx.radius);
          break;
        case 'eagleStorm':
          this._doEagleStorm(x, y, fx.damage, fx.duration, fx.radius, fx.pushForce);
          break;
        case 'sirocco':
          this._doSirocco(x, y, fx.damage, fx.duration, fx.radius, fx.pushForce);
          break;
        case 'dustDevil':
          this._doDustDevil(x, y, fx.damage, fx.duration, fx.radius, fx.slowAmount);
          break;
        case 'sandstorm':
          this._doSandstorm(x, y, fx.damage, fx.duration, fx.radius, fx.blindChance);
          break;
        case 'steamCloud':
          this._doSteamCloud(x, y, fx.damage, fx.duration, fx.radius, fx.slowAmount);
          break;
        // --- Ocean / Water ---
        case 'tsunami':
          this._doTsunami(x, y, fx.damage, fx.radius, fx.pushForce, fx.slowAmount);
          break;
        case 'deluge':
          this._doDeluge(x, y, fx.damage, fx.radius, fx.pushForce, fx.slowAmount);
          break;
        case 'whirlpool':
          this._doWhirlpool(x, y, fx.damage, fx.duration, fx.radius, fx.pullForce);
          break;
        case 'geyser':
          this._doGeyser(x, y, fx.damage, fx.radius, fx.pushForce);
          break;
        // --- Nature / Forest / Vine ---
        case 'bloom':
          this._doBloom(fx.healAmount, fx.duration, fx.radius, fx.regenBoost);
          break;
        case 'thornStrike':
          this._doThornStrike(x, y, fx.damage, fx.radius);
          break;
        case 'bramble':
          this._doBramble(x, y, fx.damage, fx.radius, fx.thornReturn);
          break;
        case 'vineRoot':
          this._doVineRoot(x, y, fx.duration, fx.radius, fx.slowAmount);
          break;
        case 'entangle':
          this._doEntangle(x, y, fx.duration, fx.radius, fx.slowAmount, fx.damagePerSec);
          break;
        case 'webTrap':
          this._doWebTrap(x, y, fx.radius, fx.duration, fx.slowAmount);
          break;
        case 'cocoon':
          this._doCocoon(fx.duration, fx.slowAmount);
          break;
        case 'venomBite':
          this._doVenomBite(fx.damage, fx.poisonDamage, fx.poisonDuration);
          break;
        case 'poisonBlade':
          this._doPoisonBlade(fx.damage, fx.poisonDamage, fx.poisonDuration);
          break;
        case 'permfrost':
          this._doPermfrost(fx.freezeDuration, fx.frostDamage);
          break;
        case 'glacierBreak':
          this._doGlacierBreak(x, y, fx.damage, fx.radius, fx.freezeDuration);
          break;
        // --- Explosive / Volcano / Lava ---
        case 'bigBang':
          this._doBigBang(x, y, fx.damage, fx.radius, fx.chainExplosionBonus);
          break;
        case 'volcano':
          this._doVolcano(x, y, fx.damage, fx.radius, fx.duration, fx.tickRate);
          break;
        case 'magmaSplash':
          this._doMagmaSplash(x, y, fx.damage, fx.radius, fx.burnDuration);
          break;
        case 'landslide':
          this._doLandslide(x, y, fx.damage, fx.radius, fx.stunDuration, fx.knockback);
          break;
        case 'megatonSlam':
          this._doMegatonSlam(x, y, fx.damage, fx.radius, fx.stunDuration);
          break;
        case 'maul':
          this._doMaul(x, y, fx.damage, fx.radius, fx.stunDuration);
          break;
        case 'impale':
          this._doImpale(fx.damage, fx.stunDuration);
          break;
        case 'cleaveExplosion':
          this._doCleaveExplosion(x, y, fx.damage, fx.radius);
          break;
        // --- Light / Crystal / Beam ---
        case 'flash':
          this._doFlash(x, y, fx.damage, fx.radius, fx.blindDuration);
          break;
        case 'solarBeam':
          this._doSolarBeam(x, y, fx.damage, fx.duration, fx.beamWidth, fx.tickRate);
          break;
        case 'prismBeam':
          this._doPrismBeam(x, y, fx.damage, fx.duration, fx.splitCount);
          break;
        case 'railgun':
          this._doRailgun(fx.damage, fx.pierceCount, fx.range);
          break;
        case 'shardSpray':
          this._doShardSpray(x, y, fx.damage, fx.count, fx.spreadAngle);
          break;
        case 'splinter':
          this._doSplinter(x, y, fx.damage, fx.count, fx.spreadAngle);
          break;
        case 'mirrorBlade':
          this._doMirrorBlade(x, y, fx.damage, fx.duration, fx.radius, fx.tickRate);
          break;
        // --- Archery / Arrow ---
        case 'arrowRain':
          this._doArrowRain(x, y, fx.damage, fx.count, fx.radius);
          break;
        case 'arrowVolley':
          this._doArrowVolley(x, y, fx.damage, fx.count, fx.spreadAngle);
          break;
        case 'bowBarrage':
          this._doBowBarrage(fx.damage, fx.count, fx.duration, fx.spreadAngle);
          break;
        case 'starShower':
          this._doStarShower(x, y, fx.damage, fx.count, fx.duration, fx.radius);
          break;
        case 'foxFire':
          this._doFoxFire(fx.damage, fx.count, fx.homing);
          break;
        case 'willOWisp':
          this._doWillOWisp(fx.damage, fx.count, fx.duration, fx.homing);
          break;
        case 'wolfHunt':
          this._doWolfHunt(fx.damage, fx.count, fx.duration, fx.targetLowHp);
          break;
        // --- Sonic ---
        case 'sonicBoom':
          this._doSonicBoom(x, y, fx.damage, fx.duration, fx.radius, fx.pushForce, fx.stunDuration);
          break;
        case 'sonicEcho':
          this._doSonicEcho(x, y, fx.damage, fx.radius, fx.echoCount);
          break;
        case 'sonicResonance':
          this._doSonicResonance(x, y, fx.damage, fx.duration, fx.radius, fx.stunDuration);
          break;
        // --- Thunder ---
        case 'thorWrath':
          this._doThorWrath(x, y, fx.damage, fx.duration, fx.chainCount, fx.radius, fx.interval);
          break;
        case 'thunderStorm':
          this._doThunderStorm(x, y, fx.damage, fx.count, fx.duration, fx.radius);
          break;
        // --- Summon / Minions ---
        case 'summonSkeleton':
          this._doSummonSkeleton(fx.count, fx.duration, fx.damage);
          break;
        case 'summonSerpent':
          this._doSummonSerpent(fx.damage, fx.duration, fx.radius, fx.poisonAura);
          break;
        case 'deployRobot':
          this._doDeployRobot(fx.count, fx.duration, fx.damage);
          break;
        case 'mindControl':
          this._doMindControl(fx.duration, fx.radius, fx.convertDamage);
          break;
        case 'puppetMaster':
          this._doPuppetMaster(fx.duration, fx.convertChance, fx.radius);
          break;
        // --- Decoy / Mirror / Illusion ---
        case 'createDecoy':
          this._doCreateDecoy(fx.count, fx.duration);
          break;
        case 'hallOfMirrors':
          this._doHallOfMirrors(fx.decoyCount, fx.duration, fx.decoyDamage);
          break;
        case 'kaleidoscope':
          this._doKaleidoscope(fx.decoyCount, fx.duration, fx.reflectDamage, fx.decoyDamage);
          break;
        case 'illusionField':
          this._doIllusionField(fx.duration, fx.radius, fx.confuseEnemies, fx.decoyCount);
          break;
        // --- Ax / Spear / Whip ---
        case 'axWhirlwind':
          this._doAxWhirlwind(x, y, fx.damage, fx.duration, fx.radius);
          break;
        case 'spearWhirlwind':
          this._doSpearWhirlwind(x, y, fx.damage, fx.duration, fx.radius);
          break;
        case 'whipCascade':
          this._doWhipCascade(x, y, fx.damage, fx.hits, fx.radius);
          break;
        case 'whipSnare':
          this._doWhipSnare(fx.duration, fx.slowAmount);
          break;
        // --- Dragon / Phoenix ---
        case 'dragonAscend':
          this._doDragonAscend(x, y, fx.damage, fx.duration, fx.radius, fx.burnDamage);
          break;
        case 'rebirth':
          this._doRebirth(fx.healPercent, fx.radius, fx.damage);
          break;
        case 'stalk':
          this._doStalk(fx.duration, fx.stealth, fx.nextAttackBonus);
          break;
        // --- Magnet / Field ---
        case 'emp':
          this._doEmp(fx.radius, fx.destroyBullets, fx.damage);
          break;
        case 'attract':
          this._doAttract(fx.pullRadius, fx.pullForce);
          break;
        case 'magneticField':
          this._doMagneticField(fx.duration, fx.radius, fx.bulletDeflect, fx.itemPull);
          break;
        case 'repulsionField':
          this._doRepulsionField(x, y, fx.damage, fx.radius, fx.pushForce, fx.bulletReflect);
          break;
        case 'goldMagnet':
          this._doGoldMagnet(fx.radius, fx.duration, fx.goldPerSecond);
          break;
        case 'midas':
          this._doMidas(fx.goldMultiplier, fx.duration);
          break;
        case 'nanoField':
          this._doNanoField(fx.healPerSec, fx.duration, fx.radius, fx.cooldownBoost);
          break;
        case 'tranquility':
          this._doTranquility(fx.healPerSec, fx.duration, fx.radius, fx.enemySlow);
          break;
        case 'territory':
          this._doTerritory(x, y, fx.damage, fx.duration, fx.radius, fx.allyBuff);
          break;
        case 'destinyManifest':
          this._doDestinyManifest(fx.duration, fx.allStatsBonus, fx.radius);
          break;
        case 'arcaneStorm':
          this._doArcaneStorm(x, y, fx.damage, fx.duration, fx.radius, fx.tickRate);
          break;
        // --- Karma / Fate ---
        case 'karmaBalance':
          this._doKarmaBalance(fx.damage, fx.healAmount);
          break;
        case 'karmaCycle':
          this._doKarmaCycle(x, y, fx.damage, fx.radius, fx.stackConsume, fx.bonusPerStack);
          break;
        case 'fateMark':
          this._doFateMark(fx.duration, fx.bonusDamage);
          break;
        case 'fateRedemption':
          this._doFateRedemption(fx.healPercent, fx.markedEnemyDamage);
          break;
        // --- Blood / Chaos ---
        case 'bloodRitual':
          this._doBloodRitual(fx.hpCost, fx.damageBoost, fx.duration, fx.radius);
          break;
        case 'bloodNova':
          this._doBloodNova(x, y, fx.hpCostRatio, fx.damagePerHp, fx.radius);
          break;
        case 'wildMagic':
          this._doWildMagic(x, y, fx.damage, fx.radius, fx.chaosMultiplierBoost);
          break;
        case 'chaosOrb':
          this._doChaosOrb(x, y, fx.damage, fx.radius, fx.randomEffect);
          break;
        case 'betray':
          this._doBetray(fx.damage, fx.confuseEnemy, fx.duration);
          break;
        case 'psychicBurst':
          this._doPsychicBurst(x, y, fx.damage, fx.radius, fx.markAll);
          break;
        case 'predictShot':
          this._doPredictShot(fx.bonusDamage, fx.predictRange);
          break;
        case 'runeExplosion':
          this._doRuneExplosion(x, y, fx.damage, fx.radius, fx.runeEffectBoost);
          break;
      }
    }
  }

  // ====================================================================
  //  ACTIVE EFFECT DISPATCHERS
  // ====================================================================

  /**
   * Shockwave: expanding circle that damages enemies in radius.
   */
  _doShockwave(x, y, damage, radius) {
    damage = damage || 25;
    radius = radius || 200;
    var self = this;

    window.game.addEntity({
      x: x,
      y: y,
      radius: 10,
      maxRadius: radius,
      damage: damage,
      active: true,
      category: 'particle',
      drawLayer: 3,
      _hitEnemies: {},

      update: function(dt) {
        this.radius += 600 * dt;
        if (this.radius >= this.maxRadius) {
          window.game.removeEntity(this);
          return;
        }
        // Damage enemies within current radius
        var enemies = window.game.enemies;
        for (var i = enemies.length - 1; i >= 0; i--) {
          var e = enemies[i];
          if (!e.active || this._hitEnemies[e._id]) continue;
          var dx = e.x - this.x;
          var dy = e.y - this.y;
          if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
            this._hitEnemies[e._id] = true;
            e.takeDamage(this.damage);
          }
        }
        // Kill tracking: if enemy dies from this, trigger onKill
        // (handled by enemy takeDamage if it calls back)
      },

      draw: function(ctx) {
        var alpha = 1 - (this.radius / this.maxRadius);
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 200, 50, ' + (alpha * 0.8) + ')';
        ctx.lineWidth = 3 * alpha;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    });

    window.game.addShake(4);
  }

  /**
   * Lightning: strike random enemies with visual bolts.
   */
  _doLightning(damage, count) {
    damage = damage || 60;
    count = count || 3;
    var player = this.player;
    var enemies = window.game.enemies;

    // Collect active enemies
    var targets = [];
    for (var i = 0; i < enemies.length; i++) {
      if (enemies[i].active) targets.push(enemies[i]);
    }
    if (targets.length === 0) return;

    // Pick random targets (up to count)
    var picked = [];
    var remaining = targets.slice();
    for (var j = 0; j < count && remaining.length > 0; j++) {
      var idx = Math.floor(Math.random() * remaining.length);
      picked.push(remaining[idx]);
      remaining.splice(idx, 1);
    }

    // Strike each target
    for (var k = 0; k < picked.length; k++) {
      var target = picked[k];
      target.takeDamage(damage);
      this._spawnLightningBolt(player.x, player.y, target.x, target.y);
    }

    window.game.addShake(2);
  }

  /**
   * Spawn a visual lightning bolt entity between two points.
   */
  _spawnLightningBolt(x1, y1, x2, y2) {
    var midX = (x1 + x2) / 2;
    var midY = (y1 + y2) / 2;
    var dx = x2 - x1;
    var dy = y2 - y1;
    var dist = Math.sqrt(dx * dx + dy * dy);

    window.game.addEntity({
      x1: x1, y1: y1, x2: x2, y2: y2,
      active: true,
      category: 'particle',
      drawLayer: 5,
      lifetime: 0.3,
      _age: 0,

      update: function(dt) {
        this._age += dt;
        if (this._age >= this.lifetime) {
          window.game.removeEntity(this);
        }
      },

      draw: function(ctx) {
        var alpha = 1 - (this._age / this.lifetime);
        ctx.save();
        ctx.strokeStyle = 'rgba(100, 200, 255, ' + (alpha * 0.9) + ')';
        ctx.lineWidth = 2.5 * alpha;
        ctx.beginPath();
        ctx.moveTo(this.x1, this.y1);
        // Jagged line segments
        var segments = 5 + Math.floor(Math.random() * 3);
        var sx = this.x1, sy = this.y1;
        var stepX = (this.x2 - this.x1) / segments;
        var stepY = (this.y2 - this.y1) / segments;
        for (var s = 1; s <= segments; s++) {
          var jx = this.x1 + stepX * s + (Math.random() - 0.5) * 40;
          var jy = this.y1 + stepY * s + (Math.random() - 0.5) * 40;
          ctx.lineTo(jx, jy);
        }
        ctx.stroke();
        // Bright core
        ctx.strokeStyle = 'rgba(255, 255, 255, ' + (alpha * 0.6) + ')';
        ctx.lineWidth = 1 * alpha;
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  /**
   * Time Slow: reduce game time scale temporarily.
   */
  _doTimeSlow(amount, duration) {
    amount = amount || 0.4;
    duration = duration || 4000;
    var game = window.game;
    game.timeScale = amount;
    var self = this;
    setTimeout(function() {
      game.timeScale = 1.0;
    }, duration);
  }

  /**
   * Invincible: make player invincible for a duration.
   */
  _doInvincible(duration) {
    this.player.invincibleTimer = Math.max(this.player.invincibleTimer, duration);
  }

  /**
   * Burst Fire: rapid-fire many bullets from player.
   */
  _doBurstFire(bulletCount, duration) {
    bulletCount = bulletCount || 36;
    duration = duration || 500;
    var self = this;
    var player = this.player;
    var interval = duration / bulletCount;
    var fired = 0;

    function fireOne() {
      if (fired >= bulletCount) return;
      fired++;
      // Fire toward mouse/enemy direction
      var game = window.game;
      var angle = self._getForwardAngle(0.3);
      self._spawnPlayerBullet(player.x, player.y, angle);
      setTimeout(fireOne, interval);
    }
    fireOne();
  }

  /**
   * Fire Nova: expanding fire ring that damages and burns enemies.
   */
  _doFireNova(x, y, damage, radius, burnDuration) {
    damage = damage || 50;
    radius = radius || 250;
    burnDuration = burnDuration || 4000;

    window.game.addEntity({
      x: x, y: y,
      radius: 20,
      maxRadius: radius,
      damage: damage,
      burnDuration: burnDuration,
      active: true,
      category: 'particle',
      drawLayer: 3,
      _hitEnemies: {},

      update: function(dt) {
        this.radius += 400 * dt;
        if (this.radius >= this.maxRadius) {
          window.game.removeEntity(this);
          return;
        }
        var enemies = window.game.enemies;
        for (var i = enemies.length - 1; i >= 0; i--) {
          var e = enemies[i];
          if (!e.active || this._hitEnemies[e._id]) continue;
          var dx = e.x - this.x;
          var dy = e.y - this.y;
          if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
            this._hitEnemies[e._id] = true;
            e.takeDamage(this.damage);
            // Apply burn
            if (e.burnTimer === undefined) e.burnTimer = 0;
            e.burnTimer = this.burnDuration;
            e.burnDamage = 5;
          }
        }
      },

      draw: function(ctx) {
        var alpha = 1 - (this.radius / this.maxRadius);
        ctx.save();
        // Outer fire ring
        ctx.strokeStyle = 'rgba(255, 100, 20, ' + (alpha * 0.7) + ')';
        ctx.lineWidth = 6 * alpha;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.stroke();
        // Inner glow
        ctx.strokeStyle = 'rgba(255, 220, 50, ' + (alpha * 0.5) + ')';
        ctx.lineWidth = 2 * alpha;
        ctx.stroke();
        ctx.restore();
      }
    });

    window.game.addShake(5);
  }

  /**
   * Blizzard: slow all enemies in a large radius for a duration.
   */
  _doBlizzard(x, y, damage, duration, radius) {
    damage = damage || 5;
    duration = duration || 5000;
    radius = radius || 350;
    var game = window.game;

    // Slow enemies and do periodic damage
    var elapsed = 0;
    var tickInterval = 500; // ms between damage ticks

    var blizzardEntity = {
      x: x, y: y,
      radius: radius,
      damage: damage,
      active: true,
      category: 'particle',
      drawLayer: 3,
      duration: duration,
      _elapsed: 0,
      _tickTimer: 0,
      _slowedEnemies: [],

      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= this.duration) {
          // Remove slow from all tracked enemies
          for (var si = 0; si < this._slowedEnemies.length; si++) {
            var entry = this._slowedEnemies[si];
            if (entry.enemy && entry.enemy.active) {
              entry.enemy.speed = entry.origSpeed;
            }
          }
          this._slowedEnemies = [];
          window.game.removeEntity(this);
          return;
        }

        // Apply slow to enemies in radius
        var enemies = window.game.enemies;
        for (var i = 0; i < enemies.length; i++) {
          var e = enemies[i];
          if (!e.active) continue;
          var dx = e.x - this.x;
          var dy = e.y - this.y;
          var inside = Math.sqrt(dx * dx + dy * dy) < this.radius;
          if (inside) {
            // Check if already tracked
            var alreadyTracked = false;
            for (var si = 0; si < this._slowedEnemies.length; si++) {
              if (this._slowedEnemies[si].enemy === e) { alreadyTracked = true; break; }
            }
            if (!alreadyTracked) {
              this._slowedEnemies.push({ enemy: e, origSpeed: e.speed });
              e.speed *= 0.35;
              // Apply freeze effect to enemies in blizzard radius
              e.frozenTimer = Math.max(e.frozenTimer || 0, 1000);
            }
          }
        }

        // Periodic damage tick
        this._tickTimer += dt * 1000;
        while (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x;
            var dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(this.damage);
            }
          }
        }
      },

      draw: function(ctx) {
        var alpha = Math.max(0, 1 - (this._elapsed / this.duration));
        ctx.save();
        // Snow particles
        for (var i = 0; i < 12; i++) {
          var angle = (i / 12) * Math.PI * 2 + this._elapsed * 0.003;
          var r = this.radius * 0.3 + (i % 3) * this.radius * 0.2;
          var sx = this.x + Math.cos(angle) * r;
          var sy = this.y + Math.sin(angle) * r;
          ctx.fillStyle = 'rgba(180, 220, 255, ' + (alpha * 0.6) + ')';
          ctx.beginPath();
          ctx.arc(sx, sy, 3 + Math.random() * 2, 0, Math.PI * 2);
          ctx.fill();
        }
        // Outer ring
        ctx.strokeStyle = 'rgba(150, 200, 255, ' + (alpha * 0.3) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };

    window.game.addEntity(blizzardEntity);
  }

  /**
   * Shield Burst: damage enemies based on current shield amount.
   */
  _doShieldBurst(x, y, damage, radius) {
    var player = this.player;
    var shieldAmount = player.shield || 0;
    var totalDamage = damage + shieldAmount;
    this._doShockwave(x, y, totalDamage, radius || 200);
  }

  /**
   * Plague: apply poison DoT to all enemies in radius.
   */
  _doPlague(x, y, damage, duration, radius) {
    damage = damage || 20;
    duration = duration || 8000;
    radius = radius || 300;
    var enemies = window.game.enemies;

    // Apply poison to each enemy in radius
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x;
      var dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e.poisonTimer = Math.max(e.poisonTimer || 0, duration);
        e.poisonDamage = Math.max(e.poisonDamage || 0, damage);
      }
    }

    // Visual effect: green expanding circle
    window.game.addEntity({
      x: x, y: y,
      radius: 20,
      maxRadius: radius,
      active: true,
      category: 'particle',
      drawLayer: 3,
      lifetime: 1.0,
      _age: 0,

      update: function(dt) {
        this._age += dt;
        this.radius += 500 * dt;
        if (this._age >= this.lifetime) {
          window.game.removeEntity(this);
        }
      },

      draw: function(ctx) {
        var alpha = 1 - (this._age / this.lifetime);
        ctx.save();
        ctx.strokeStyle = 'rgba(80, 200, 60, ' + (alpha * 0.6) + ')';
        ctx.lineWidth = 3 * alpha;
        ctx.beginPath();
        ctx.arc(this.x, this.y, Math.min(this.radius, this.maxRadius), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  /**
   * Bullet Storm: fire bullets in all directions.
   */
  _doBulletStorm(bulletCount, duration, spreadAngle) {
    bulletCount = bulletCount || 60;
    duration = duration || 2000;
    spreadAngle = spreadAngle || 360;
    var player = this.player;
    var interval = duration / bulletCount;
    var fired = 0;
    var baseAngle = -Math.PI / 2;
    var halfSpread = (spreadAngle * Math.PI / 180) / 2;

    function fireOne() {
      if (fired >= bulletCount) return;
      fired++;
      var angle = baseAngle - halfSpread + (fired / bulletCount) * spreadAngle * Math.PI / 180;
      window._smBulletStorm = window._smBulletStorm || {};
      window._smBulletStorm.spawnBullet(player.x, player.y, angle);
      setTimeout(fireOne, interval);
    }
    fireOne();
  }

  /**
   * Overdrive: massive damage boost + visual effect.
   */
  _doOverdrive(damage, duration) {
    duration = duration || 6000;
    var player = this.player;

    // Apply temp attack buff
    this._applyTempStatMod({
      stat: 'attack',
      op: 'multiply',
      value: 1.5
    }, duration);

    // Visual aura
    var elapsed = 0;
    var aura = {
      active: true,
      category: 'particle',
      drawLayer: 4,
      lifetime: duration,
      _age: 0,

      update: function(dt) {
        this._age += dt * 1000;
        if (this._age >= this.lifetime) {
          window.game.removeEntity(this);
        }
      },

      draw: function(ctx) {
        var alpha = Math.max(0, 1 - (this._age / this.lifetime));
        var p = window.game.player;
        if (!p || !p.active) return;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 50, 50, ' + (alpha * 0.15) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 30 + alpha * 40, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 200, 50, ' + (alpha * 0.6) + ')';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    };
    window.game.addEntity(aura);
  }

  /**
   * Orbital Strike: drop damage zones from top of screen.
   */
  _doOrbitalStrike(damage, radius, count) {
    damage = damage || 300;
    radius = radius || 400;
    count = count || 5;
    var game = window.game;
    var screenWidth = game.width;

    for (var i = 0; i < count; i++) {
      var strikeX = screenWidth * 0.1 + Math.random() * screenWidth * 0.8;
      var delay = i * 300;
      var strikeDamage = damage;
      var strikeRadius = radius;

      setTimeout(function(sx, sr, sd) {
        // Warning indicator
        var indicator = {
          x: sx,
          y: -20,
          active: true,
          category: 'particle',
          drawLayer: 2,
          lifetime: 0.4,
          _age: 0,
          radius: sr * 0.2,

          update: function(dt) {
            this._age += dt;
            this.radius += 200 * dt;
            if (this._age >= this.lifetime) {
              window.game.removeEntity(this);
            }
          },

          draw: function(ctx) {
            var alpha = 1 - (this._age / this.lifetime);
            ctx.save();
            ctx.fillStyle = 'rgba(255, 100, 30, ' + (alpha * 0.4) + ')';
            ctx.beginPath();
            ctx.arc(this.x, window.game.height / 2, this.radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        };
        window.game.addEntity(indicator);

        // Damage all enemies in radius
        window.game.addShake(8);
        var enemies = window.game.enemies;
        for (var j = 0; j < enemies.length; j++) {
          var e = enemies[j];
          if (!e.active) continue;
          var dx = e.x - sx;
          var dy = e.y - window.game.height / 2;
          if (Math.sqrt(dx * dx + dy * dy) < sr) {
            e.takeDamage(sd);
          }
        }

        // Strike flash
        window.game.addEntity({
          x: sx,
          y: window.game.height / 2,
          active: true,
          category: 'particle',
          drawLayer: 6,
          lifetime: 0.3,
          _age: 0,
          radius: sr,

          update: function(dt) {
            this._age += dt;
            if (this._age >= this.lifetime) {
              window.game.removeEntity(this);
            }
          },

          draw: function(ctx) {
            var alpha = Math.max(0, 1 - (this._age / this.lifetime));
            ctx.save();
            var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
            grad.addColorStop(0, 'rgba(255, 255, 200, ' + (alpha * 0.8) + ')');
            grad.addColorStop(0.5, 'rgba(255, 150, 50, ' + (alpha * 0.4) + ')');
            grad.addColorStop(1, 'rgba(255, 50, 20, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        });
      }, delay, strikeX, strikeRadius, strikeDamage);
    }
  }

  /**
   * Clone: create temporary duplicate player entities that fire.
   */
  _doClone(count, duration) {
    count = count || 2;
    duration = duration || 8000;
    var player = this.player;
    var skillManager = this; // Capture SkillManager for decoy destroy trigger

    for (var i = 0; i < count; i++) {
      var offsetX = (Math.random() - 0.5) * 80;
      var offsetY = (Math.random() - 0.5) * 60;
      var clone = {
        x: player.x + offsetX,
        y: player.y + offsetY,
        active: true,
        category: 'particle',
        drawLayer: 5,
        lifetime: duration,
        _age: 0,
        _fireTimer: 0,
        _fireRate: 450,
        _isDecoy: true,

        update: function(dt) {
          this._age += dt * 1000;
          if (this._age >= this.lifetime) {
            // Fire onDecoyDestroy trigger before removing
            if (skillManager && typeof skillManager.onDecoyDestroy === 'function') {
              skillManager.onDecoyDestroy(this.x, this.y);
            }
            window.game.removeEntity(this);
            return;
          }
          // Follow player loosely
          this.x += (player.x + offsetX - this.x) * 0.1;
          this.y += (player.y + offsetY - this.y) * 0.1;

          // Auto-fire toward enemies
          this._fireTimer += dt * 1000;
          if (this._fireTimer >= this._fireRate) {
            this._fireTimer = 0;
            var enemies = window.game.enemies;
            var nearest = null;
            var nearestDist = Infinity;
            for (var j = 0; j < enemies.length; j++) {
              if (!enemies[j].active) continue;
              var dx = enemies[j].x - this.x;
              var dy = enemies[j].y - this.y;
              var d = dx * dx + dy * dy;
              if (d < nearestDist) {
                nearestDist = d;
                nearest = enemies[j];
              }
            }
            if (nearest) {
              window._smCloneSpawnBullet(this.x, this.y, -Math.PI / 2);
            }
          }
        },

        draw: function(ctx) {
          var alpha = Math.min(1, Math.max(0.2, 1 - (this._age / this.lifetime)));
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(this.x, this.y);
          ctx.fillStyle = player.factionColor;
          ctx.beginPath();
          ctx.moveTo(0, -10);
          ctx.lineTo(-7, 7);
          ctx.lineTo(7, 7);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      };
      window.game.addEntity(clone);
    }
  }

  /**
   * Explosion: damage enemies in radius (from onKill conditional).
   */
  _doExplosion(x, y, damage, radius) {
    damage = damage || 25;
    radius = radius || 100;
    this._doShockwave(x, y, damage, radius);
  }

  /**
   * Poison Spread: apply poison to enemies near a killed enemy.
   */
  _doPoisonSpread(x, y, damage, radius, duration) {
    damage = damage || 15;
    radius = radius || 120;
    duration = duration || 4000;
    this._doPlague(x, y, damage, duration, radius);
  }

  /**
   * Rune Chain: chain lightning from rune source to nearby enemies.
   */
  _doRuneChain(x, y, damage, radius, chainCount) {
    damage = damage || 30;
    radius = radius || 180;
    chainCount = chainCount || 2;
    var enemies = window.game.enemies;
    var hit = [];
    var currentX = x;
    var currentY = y;

    for (var c = 0; c < chainCount; c++) {
      var nearest = null;
      var nearestDist = radius * radius;
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        if (!e.active || hit.indexOf(e) !== -1) continue;
        var dx = e.x - currentX;
        var dy = e.y - currentY;
        var d = dx * dx + dy * dy;
        if (d < nearestDist) {
          nearestDist = d;
          nearest = e;
        }
      }
      if (!nearest) break;
      nearest.takeDamage(damage);
      hit.push(nearest);
      // Lightning visual
      if (window.ParticleSystem && window.ParticleSystem.lightning) {
        window.ParticleSystem.lightning(currentX, currentY, nearest.x, nearest.y);
      }
      currentX = nearest.x;
      currentY = nearest.y;
    }
  }

  /**
   * Rewind: heal the player by a percentage of max HP instead of dying.
   */
  _doRewind(healPercent) {
    healPercent = healPercent || 0.3;
    var player = this.player;
    if (!player || player.hp <= 0) return;
    var healAmount = Math.floor(player.maxHp * healPercent);
    player.hp = Math.min(player.hp + healAmount, player.maxHp);
    // HP changed — re-evaluate conditional (e.g. lowHp) stat modifiers
    player._recalculateStats();
    // Brief invincibility to prevent immediate re-death
    player.invincibleTimer = Math.max(player.invincibleTimer || 0, 1500);
    if (window.ui) {
      window.ui.showToast('⏳ 时间倒流! 恢复 ' + healAmount + ' HP', 2000, '#44ddff');
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.burst(player.x, player.y, '#44ddff', 20);
    }
  }

  /**
   * Star Burst: large AOE damage around the player and reset charge.
   */
  _doStarBurst(x, y, damage, radius, chargeReset) {
    damage = damage || 80;
    radius = radius || 300;
    this._doShockwave(x, y, damage, radius);
    // Reset star charge
    if (chargeReset && this.player && this.player.stats) {
      this.player.stats.starCharge = 0;
    }
    // Visual burst
    if (window.ParticleSystem && window.ParticleSystem.burst) {
      window.ParticleSystem.burst(x, y, '#ffff88', 30);
    }
  }

  /**
   * Freeze: freeze enemies within a radius.
   */
  _doFreeze(chance, duration) {
    chance = chance || 0.08;
    duration = duration || 1500;
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      if (Math.random() < chance) {
        e.frozenTimer = Math.max(e.frozenTimer || 0, duration);
      }
    }
  }

  /**
   * Chain Damage: damage nearby enemies around the crit target.
   */
  _doChainDamage(x, y, damage, radius) {
    damage = damage || 0.5; // multiplier on original damage
    radius = radius || 150;
    var enemies = window.game.enemies;
    var player = this.player;
    var baseDamage = player.stats.attack ? player.stats.attack * 5 : 20;

    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x;
      var dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e.takeDamage(baseDamage * damage);
      }
    }
  }

  /**
   * Chain lightning from attack hit position (th_arc etc.).
   */
  _doChainLightningFromHit(x, y, damage, chainCount, chainRange) {
    var game = window.game;
    if (!game || !game.enemies) return;
    chainCount = chainCount || 3;
    chainRange = chainRange || 200;
    damage = damage || 25;

    var origin = null, bestD = 60 * 60;
    for (var i = 0; i < game.enemies.length; i++) {
      var e = game.enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      var d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; origin = e; }
    }
    if (!origin) return;

    var chainFn = game._chainDamage;
    if (typeof chainFn === 'function') {
      chainFn(origin, damage, 0);
      return;
    }

    // Fallback: radial zap
    this._doChainDamage(x, y, damage / 20, chainRange);
  }

  /**
   * Execute: instantly kill enemies below a HP threshold.
   */
  _doExecute(threshold, damage) {
    threshold = threshold || 0.2;
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var hpPct = e.hp / e.maxHp;
      if (hpPct <= threshold) {
        e.takeDamage(damage || 9999);
      }
    }
  }

  /**
   * Counter Strike: damage enemies around the player when hit.
   */
  _doCounterStrike(x, y, damage, radius) {
    damage = damage || 30;
    radius = radius || 120;
    this._doShockwave(x, y, damage, radius);
  }

  // ====================================================================
  //  FUSION SKILL EFFECTS
  // ====================================================================

  /**
   * Plague Blizzard: Slow + DoT area effect. Combines blizzard slow with poison damage.
   * Green-blue expanding zone that slows and poisons enemies inside.
   */
  _doPlagueBlizzard(x, y, damage, duration, radius, poisonDamage, poisonDuration, slowAmount) {
    damage = damage || 8;
    duration = duration || 6000;
    radius = radius || 380;
    poisonDamage = poisonDamage || 10;
    poisonDuration = poisonDuration || 4000;
    slowAmount = slowAmount || 0.5;

    var game = window.game;
    var self = this;
    var elapsed = 0;
    var tickInterval = 500;
    var tickTimer = 0;

    var entity = {
      x: x, y: y,
      radius: radius,
      active: true,
      category: 'particle',
      drawLayer: 3,
      duration: duration / 1000,
      _elapsed: 0,
      _tickTimer: 0,
      _trackedEnemies: [],

      update: function(dt) {
        this._elapsed += dt;
        if (this._elapsed >= this.duration) {
          this._trackedEnemies = [];
          game.removeEntity(this);
          return;
        }

        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x;
            var dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              // Apply damage via takeDamage for proper death handling
              e.takeDamage(damage);
              // Apply poison using standard enemy properties
              e.poisonTimer = Math.max(e.poisonTimer || 0, poisonDuration);
              e.poisonDamage = Math.max(e.poisonDamage || 0, poisonDamage);
              // Apply slow using standard mechanism
              e.slowTimer = Math.max(e.slowTimer || 0, tickInterval + 100);
              e.slowAmount = Math.max(e.slowAmount || 0, slowAmount);
            }
          }
        }
      },

      draw: function(ctx) {
        var alpha = 0.4 * (1 - this._elapsed / this.duration);
        ctx.save();
        // Green-blue gradient circle
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(100, 220, 180, ' + (alpha * 0.5) + ')');
        grad.addColorStop(0.5, 'rgba(80, 180, 220, ' + (alpha * 0.3) + ')');
        grad.addColorStop(1, 'rgba(60, 140, 200, ' + (alpha * 0.1) + ')');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fill();
        // Border ring
        ctx.strokeStyle = 'rgba(100, 255, 200, ' + (alpha * 0.8) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * (0.5 + 0.5 * Math.sin(this._elapsed * 3)), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };

    game.addEntity(entity);
  }

  /**
   * Storm Fire: Chain lightning that also applies burn. Combines chain lightning + burn.
   * Strikes enemies and chains to nearby targets, applying burn DoT to each.
   */
  _doStormFire(x, y, damage, chainCount, chainRange, burnDamage, burnDuration) {
    damage = damage || 15;
    chainCount = chainCount || 4;
    chainRange = chainRange || 160;
    burnDamage = burnDamage || 12;
    burnDuration = burnDuration || 3000;

    var game = window.game;
    var enemies = game.enemies;
    var player = this.player;
    var originX = player.x;
    var originY = player.y;

    // Find nearest enemy to start chain
    var nearest = null;
    var nearestDist = Infinity;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - originX;
      var dy = e.y - originY;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = e;
      }
    }

    if (!nearest) return;

    // Chain lightning with burn
    var alreadyHit = {};
    var current = nearest;
    var chainDmg = damage;
    var chainRangeSq = chainRange * chainRange;

    for (var c = 0; c < chainCount && current; c++) {
      var cid = current._uid || (current._uid = Math.random());
      if (alreadyHit[cid]) break;
      alreadyHit[cid] = true;

      // Damage and burn (use takeDamage for proper death handling)
      current.takeDamage(chainDmg);
      current.burnTimer = Math.max(current.burnTimer || 0, burnDuration);
      current.burnDamage = Math.max(current.burnDamage || 0, burnDamage);

      // Spawn lightning visual
      this._spawnStormFireVisual(originX, originY, current.x, current.y);

      // Find next chain target
      originX = current.x;
      originY = current.y;
      var next = null;
      var nextDist = Infinity;
      for (var j = 0; j < enemies.length; j++) {
        var ej = enemies[j];
        if (!ej.active) continue;
        var ejid = ej._uid || (ej._uid = Math.random());
        if (alreadyHit[ejid]) continue;
        var ddx = ej.x - originX;
        var ddy = ej.y - originY;
        var dd = ddx * ddx + ddy * ddy;
        if (dd < chainRangeSq && dd < nextDist) {
          nextDist = dd;
          next = ej;
        }
      }
      current = next;
      chainDmg *= 0.8; // Damage falloff
    }
  }

  /**
   * Spawn storm fire visual (red-yellow lightning bolt between two points).
   */
  _spawnStormFireVisual(x1, y1, x2, y2) {
    var game = window.game;
    var segments = 6;
    var points = [{ x: x1, y: y1 }];
    for (var i = 1; i < segments; i++) {
      var t = i / segments;
      var mx = x1 + (x2 - x1) * t + (Math.random() - 0.5) * 30;
      var my = y1 + (y2 - y1) * t + (Math.random() - 0.5) * 30;
      points.push({ x: mx, y: my });
    }
    points.push({ x: x2, y: y2 });

    game.addEntity({
      points: points,
      active: true,
      category: 'particle',
      drawLayer: 6,
      life: 0.3,
      maxLife: 0.3,

      update: function(dt) {
        this.life -= dt;
        if (this.life <= 0) {
          this.active = false;
          game.removeEntity(this);
        }
      },

      draw: function(ctx) {
        var alpha = this.life / this.maxLife;
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 180, 50, ' + alpha + ')';
        ctx.lineWidth = 2;
        ctx.shadowColor = '#ff6600';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.moveTo(this.points[0].x, this.points[0].y);
        for (var i = 1; i < this.points.length; i++) {
          ctx.lineTo(this.points[i].x, this.points[i].y);
        }
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  /**
   * Vampiric Shield: Shield that heals on hit. Combines shield + lifesteal.
   * Grants a shield and adds lifesteal + reflect for a duration.
   */
  _doVampiricShield(shieldAmount, duration, lifestealOnHit, reflectDamage) {
    shieldAmount = shieldAmount || 60;
    duration = duration || 10000;
    lifestealOnHit = lifestealOnHit || 0.15;
    reflectDamage = reflectDamage || 0.4;

    var player = this.player;

    // Grant shield
    player.maxShield = (player.maxShield || 0) + shieldAmount;
    player.shield = Math.min(
      (player.shield || 0) + shieldAmount,
      player.maxShield
    );

    // Apply temporary lifesteal and reflect
    this._applyTempStatMod({ stat: 'lifesteal', op: 'add', value: lifestealOnHit }, duration);
    this._applyTempStatMod({ stat: 'shieldReflect', op: 'add', value: reflectDamage }, duration);

    // Visual: purple-red shield aura
    var game = window.game;
    game.addEntity({
      x: player.x, y: player.y,
      active: true,
      category: 'particle',
      drawLayer: 5,
      life: duration / 1000,
      maxLife: duration / 1000,

      update: function(dt) {
        this.life -= dt;
        if (this.life <= 0) {
          this.active = false;
          game.removeEntity(this);
          return;
        }
        // Follow player
        if (game.player && game.player.active) {
          this.x = game.player.x;
          this.y = game.player.y;
        }
      },

      draw: function(ctx) {
        var alpha = 0.3 + 0.2 * Math.sin(this.life * 6);
        var r = 25 + 5 * Math.sin(this.life * 4);
        ctx.save();
        // Purple-red glow
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, r);
        grad.addColorStop(0, 'rgba(200, 50, 100, ' + (alpha * 0.4) + ')');
        grad.addColorStop(0.7, 'rgba(150, 30, 80, ' + (alpha * 0.2) + ')');
        grad.addColorStop(1, 'rgba(100, 20, 60, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    });
  }

  // ====================================================================
  //  NEW ACTIVE SKILL HANDLERS (45+)
  // ====================================================================

  // ----------------------------------------------------------------
  //  METEOR / FIRE
  // ----------------------------------------------------------------

  /**
   * Meteor Shower: rain meteors from the sky over a duration.
   */
  _doMeteorShower(x, y, damage, count, duration, radius, fallRadius) {
    damage = damage || 80;
    count = count || 12;
    duration = duration || 4000;
    radius = radius || 60;
    fallRadius = fallRadius || 350;
    var game = window.game;
    var interval = duration / count;
    for (var i = 0; i < count; i++) {
      (function(idx) {
        setTimeout(function() {
          var mx = x - fallRadius / 2 + Math.random() * fallRadius;
          var my = y - fallRadius / 2 + Math.random() * fallRadius;
          // Warning indicator
          game.addEntity({
            x: mx, y: my - 30, active: true, category: 'particle', drawLayer: 2,
            lifetime: 0.3, _age: 0,
            update: function(dt) { this._age += dt; if (this._age >= this.lifetime) game.removeEntity(this); },
            draw: function(ctx) {
              var a = 1 - this._age / this.lifetime;
              ctx.fillStyle = 'rgba(255,100,30,' + (a * 0.5) + ')';
              ctx.beginPath(); ctx.arc(this.x, this.y, 20 + a * 20, 0, Math.PI * 2); ctx.fill();
            }
          });
          // Impact
          if (window.ParticleSystem) window.ParticleSystem.explosion(mx, my, 'small');
          game.addShake(3);
          var enemies = game.enemies;
          for (var j = 0; j < enemies.length; j++) {
            var e = enemies[j];
            if (!e.active) continue;
            var dx = e.x - mx, dy = e.y - my;
            if (Math.sqrt(dx * dx + dy * dy) < radius) {
              e.takeDamage(damage);
              // Apply burn
              e.burnTimer = Math.max(e.burnTimer || 0, 2000);
              e.burnDamage = Math.max(e.burnDamage || 0, 5);
            }
          }
        }, idx * interval);
      })(i);
    }
  }

  /**
   * Fire Pillar: pillars of flame erupt from the ground.
   */
  _doFirePillar(x, y, damage, duration, radius, count) {
    damage = damage || 50;
    duration = duration || 2000;
    radius = radius || 60;
    count = count || 3;
    var game = window.game;
    var interval = duration / count;
    for (var i = 0; i < count; i++) {
      (function(idx) {
        setTimeout(function() {
          var px = x - 60 + Math.random() * 120;
          var py = y - 40 + Math.random() * 80;
          // Visual pillar
          game.addEntity({
            x: px, y: py, active: true, category: 'particle', drawLayer: 3,
            lifetime: 0.6, _age: 0, maxRadius: radius,
            update: function(dt) {
              this._age += dt;
              if (this._age >= this.lifetime) game.removeEntity(this);
              var enemies = game.enemies;
              for (var j = 0; j < enemies.length; j++) {
                var e = enemies[j];
                if (!e.active) continue;
                var dx = e.x - this.x, dy = e.y - this.y;
                if (Math.sqrt(dx * dx + dy * dy) < radius) {
                  e.takeDamage(damage);
                }
              }
            },
            draw: function(ctx) {
              var a = Math.max(0, 1 - this._age / this.lifetime);
              ctx.save();
              var grad = ctx.createRadialGradient(px, py, 0, px, py, radius);
              grad.addColorStop(0, 'rgba(255,255,200,' + (a * 0.8) + ')');
              grad.addColorStop(0.5, 'rgba(255,150,50,' + (a * 0.5) + ')');
              grad.addColorStop(1, 'rgba(255,50,20,' + (a * 0.2) + ')');
              ctx.fillStyle = grad;
              ctx.beginPath(); ctx.arc(px, py, radius * (0.5 + 0.5 * (1 - this._age / this.lifetime)), 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
          });
          game.addShake(3);
        }, idx * interval);
      })(i);
    }
  }

  /**
   * Pyroclasm: expanding ring of fire that damages enemies.
   */
  _doPyroclasm(x, y, damage, radius, expanding, duration) {
    damage = damage || 70;
    radius = radius || 300;
    expanding = expanding !== false;
    duration = duration || 2000;
    if (expanding) {
      // Use fireNova pattern but with pyroclasm visuals
      this._doShockwave(x, y, damage, radius);
    }
    // Visual: additional fire particles
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 16, speed: 200, life: 600,
        colors: ['#ff4400', '#ff8800', '#ffcc00', '#ffffff'],
        size: 4, gravity: -20
      });
      window.ParticleSystem.screenFlash('#ff4400', 200);
    }
    game.addShake(6);
  }

  /**
   * Inferno: persistent fire damage zone.
   */
  _doInferno(x, y, damage, duration, radius, burnDamage, burnDuration) {
    damage = damage || 25;
    duration = duration || 5000;
    radius = radius || 280;
    burnDamage = burnDamage || 10;
    burnDuration = burnDuration || 3000;
    // Reuse blizzard-like DOT zone pattern
    var game = window.game;
    var tickInterval = 300;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              e.burnTimer = Math.max(e.burnTimer || 0, burnDuration);
              e.burnDamage = Math.max(e.burnDamage || 0, burnDamage);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(255,200,50,' + (a * 0.6) + ')');
        grad.addColorStop(0.5, 'rgba(255,100,20,' + (a * 0.3) + ')');
        grad.addColorStop(1, 'rgba(200,40,10,' + (a * 0.1) + ')');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        // Ring
        ctx.strokeStyle = 'rgba(255,150,50,' + (a * 0.6) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * (0.4 + 0.6 * Math.sin(this._elapsed * 0.005)), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Flame Wave: cone of flame projectiles.
   */
  _doFlameWave(x, y, damage, radius, angle) {
    damage = damage || 45;
    radius = radius || 350;
    angle = angle !== undefined ? angle : 180;
    var player = this.player;
    var game = window.game;
    var targetAngle = -Math.PI / 2;
    var halfAngle = (angle * Math.PI / 180) / 2;
    var count = 8;
    if (window.BulletPatterns) {
      for (var i = 0; i < count; i++) {
        var a = targetAngle - halfAngle + (i / (count - 1)) * halfAngle * 2;
        window.BulletPatterns.flame(x, y, a, 350, damage, radius, '#ff6600', '#ff4400');
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.screenFlash('#ff6600', 100);
  }

  // ----------------------------------------------------------------
  //  ICE / FROST
  // ----------------------------------------------------------------

  /**
   * Frost Nova: expanding ice ring that freezes enemies.
   */
  _doFrostNova(x, y, damage, radius, freezeDuration) {
    damage = damage || 55;
    radius = radius || 220;
    freezeDuration = freezeDuration || 2000;
    var game = window.game;
    game.addEntity({
      x: x, y: y, radius: 20, maxRadius: radius, damage: damage, freezeDuration: freezeDuration,
      active: true, category: 'particle', drawLayer: 3, _hitEnemies: {},
      update: function(dt) {
        this.radius += 400 * dt;
        if (this.radius >= this.maxRadius) { game.removeEntity(this); return; }
        var enemies = game.enemies;
        for (var i = enemies.length - 1; i >= 0; i--) {
          var e = enemies[i];
          if (!e.active || this._hitEnemies[e._id]) continue;
          var dx = e.x - this.x, dy = e.y - this.y;
          if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
            this._hitEnemies[e._id] = true;
            e.takeDamage(this.damage);
            e.frozenTimer = Math.max(e.frozenTimer || 0, this.freezeDuration);
          }
        }
      },
      draw: function(ctx) {
        var alpha = 1 - (this.radius / this.maxRadius);
        ctx.save();
        ctx.strokeStyle = 'rgba(100, 200, 255, ' + (alpha * 0.8) + ')';
        ctx.lineWidth = 4 * alpha;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(200, 240, 255, ' + (alpha * 0.5) + ')';
        ctx.lineWidth = 2 * alpha;
        ctx.stroke();
        ctx.restore();
      }
    });
    if (window.ParticleSystem) {
      window.ParticleSystem.nova(x, y, '#88ddff');
    }
    game.addShake(4);
  }

  /**
   * Ice Wall: create a temporary wall that blocks enemies and bullets.
   */
  _doIceWall(x, y, duration, wallWidth, hp, blocksBullets) {
    duration = duration || 4000;
    wallWidth = wallWidth || 300;
    hp = hp || 200;
    blocksBullets = blocksBullets !== false;
    var game = window.game;
    var player = this.player;
    var wallX = player.x + 60;
    var wallY = player.y;
    var wall = {
      x: wallX, y: wallY, w: wallWidth, h: 20, hp: hp, maxHp: hp,
      active: true, category: 'particle', drawLayer: 4,
      duration: duration / 1000, _elapsed: 0,
      update: function(dt) {
        this._elapsed += dt;
        // Follow player with offset
        this.x = player.x + 60; this.y = player.y;
        if (this._elapsed >= this.duration || this.hp <= 0) { game.removeEntity(this); return; }
      },
      draw: function(ctx) {
        var a = Math.max(0.3, 1 - this._elapsed / this.duration);
        var hpPct = this.hp / this.maxHp;
        ctx.save();
        ctx.fillStyle = 'rgba(100, 200, 255, ' + (a * 0.4 * hpPct) + ')';
        var x = this.x - this.w / 2;
        ctx.fillRect(x, this.y - this.h / 2, this.w, this.h);
        ctx.strokeStyle = 'rgba(150, 220, 255, ' + (a * 0.8) + ')';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, this.y - this.h / 2, this.w, this.h);
        ctx.restore();
      }
    };
    game.addEntity(wall);
  }

  /**
   * Hailstorm: rain ice shards over an area.
   */
  _doHailstorm(x, y, damage, count, duration, radius, slowAmount) {
    damage = damage || 35;
    count = count || 20;
    duration = duration || 3000;
    radius = radius || 300;
    slowAmount = slowAmount || 0.3;
    var game = window.game;
    var interval = duration / count;
    for (var i = 0; i < count; i++) {
      (function(idx) {
        setTimeout(function() {
          var hx = x - radius / 2 + Math.random() * radius;
          var hy = y - radius / 2 + Math.random() * radius - 50;
          // Ice shard projectile
          if (window.BulletPatterns && window.Bullet) {
            var b = new window.Bullet({
              x: hx, y: hy, vx: 0, vy: 200 + Math.random() * 100,
              damage: damage, speed: 250, size: 3, color: '#88ddff',
              trailColor: '#aaddff', category: 'playerBullet',
              lifetime: 1.5, slowAmount: slowAmount, slowDuration: 2000
            });
            game.addEntity(b);
          }
        }, idx * interval);
      })(i);
    }
  }

  /**
   * Frost Armor: temporary defense buff that freezes attackers.
   */
  _doFrostArmor(duration, freezeAttackers, freezeDuration, defense) {
    duration = duration || 6000;
    freezeAttackers = freezeAttackers !== false;
    freezeDuration = freezeDuration || 1500;
    defense = defense || 0.2;
    var player = this.player;
    // Apply defensive buff
    this._applyTempStatMod({ stat: 'defense', op: 'add', value: defense }, duration);
    // Track freeze-on-hit
    player._frostArmorTimer = Math.max(player._frostArmorTimer || 0, duration);
    player._frostArmorFreezeDuration = freezeDuration;
    // Visual: blue aura
    var game = window.game;
    game.addEntity({
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 4,
      _age: 0, lifetime: duration / 1000,
      update: function(dt) {
        this._age += dt;
        if (this._age >= this.lifetime) { game.removeEntity(this); return; }
        if (game.player && game.player.active) { this.x = game.player.x; this.y = game.player.y; }
      },
      draw: function(ctx) {
        var a = 0.3 + 0.2 * Math.sin(this._age * 4);
        ctx.save();
        ctx.strokeStyle = 'rgba(100, 200, 255, ' + a + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(this.x, this.y, 20 + 5 * Math.sin(this._age * 3), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  // ----------------------------------------------------------------
  //  LIGHTNING / THUNDER
  // ----------------------------------------------------------------

  /**
   * Thunderbolt: powerful single-target lightning strike.
   */
  _doThunderbolt(x, y, damage, radius, stunDuration) {
    damage = damage || 120;
    radius = radius || 100;
    stunDuration = stunDuration || 1000;
    var game = window.game;
    var enemies = game.enemies;
    // Find nearest enemy
    var nearest = null, nearestDist = Infinity;
    var player = this.player;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - player.x, dy = e.y - player.y;
      var d = dx * dx + dy * dy;
      if (d < nearestDist) { nearestDist = d; nearest = e; }
    }
    if (!nearest) return;
    // Strike
    nearest.takeDamage(damage);
    if (window.ParticleSystem) {
      window.ParticleSystem.lightning(player.x, player.y, nearest.x, nearest.y, '#ffff88');
      window.ParticleSystem.screenFlash('#ffff88', 100);
    }
    game.addShake(5);
    // AOE damage around target
    var px = nearest.x, py = nearest.y;
    for (var j = 0; j < enemies.length; j++) {
      var e2 = enemies[j];
      if (!e2.active || e2 === nearest) continue;
      var ddx = e2.x - px, ddy = e2.y - py;
      if (Math.sqrt(ddx * ddx + ddy * ddy) < radius) {
        e2.takeDamage(Math.floor(damage * 0.5));
        if (stunDuration) {
          e2._paralyzeTimer = Math.max(e2._paralyzeTimer || 0, stunDuration);
        }
      }
    }
  }

  /**
   * Lightning Dash: dash forward leaving a trail of lightning damage.
   */
  _doLightningDash(damage, trailDamage, distance, trailDuration) {
    damage = damage || 60;
    trailDamage = trailDamage || 20;
    distance = distance || 350;
    trailDuration = trailDuration || 1500;
    var player = this.player;
    var game = window.game;
    var startX = player.x, startY = player.y;
    var targetX = game.mouseX, targetY = game.mouseY;
    var dx = targetX - startX, dy = targetY - startY;
    var dist = Math.sqrt(dx * dx + dy * dy) || 1;
    var normX = dx / dist, normY = dy / dist;
    var endX = startX + normX * distance, endY = startY + normY * distance;
    // Teleport player
    player.x = endX; player.y = endY;
    // Lightning trail
    if (window.ParticleSystem) {
      window.ParticleSystem.lightning(startX, startY, endX, endY, '#88ffff');
    }
    // Damage enemies along the path
    var enemies = game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var ex = e.x, ey = e.y;
      // Check distance to line segment
      var t = Math.max(0, Math.min(1, ((ex - startX) * normX + (ey - startY) * normY) / distance));
      var cx = startX + normX * t * distance, cy = startY + normY * t * distance;
      var ddx = ex - cx, ddy = ey - cy;
      if (Math.sqrt(ddx * ddx + ddy * ddy) < 60) {
        e.takeDamage(damage);
      }
    }
    game.addShake(4);
  }

  /**
   * Static Field: persistent electric damage zone.
   */
  _doStaticField(x, y, damage, duration, radius, tickRate) {
    damage = damage || 10;
    duration = duration || 5000;
    radius = radius || 180;
    tickRate = tickRate || 300;
    var game = window.game;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickRate) {
          this._tickTimer -= tickRate;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              // Apply shock
              e._shockedTimer = Math.max(e._shockedTimer || 0, 500);
            }
          }
          // Visual spark
          if (window.ParticleSystem) {
            var enemies2 = game.enemies;
            for (var k = 0; k < enemies2.length; k++) {
              var ek = enemies2[k];
              if (!ek.active) continue;
              var ddx = ek.x - this.x, ddy = ek.y - this.y;
              if (Math.sqrt(ddx * ddx + ddy * ddy) < this.radius) {
                window.ParticleSystem.lightning(this.x, this.y, ek.x, ek.y, '#ffff44');
                break;
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.3 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,100,' + a + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * (0.6 + 0.4 * Math.sin(this._elapsed * 0.01)), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Thunderclap: thunder AOE burst around player.
   */
  _doThunderclap(x, y, damage, radius, stunDuration) {
    damage = damage || 65;
    radius = radius || 250;
    stunDuration = stunDuration || 800;
    var game = window.game;
    var player = this.player;
    this._doShockwave(player.x, player.y, damage, radius);
    // Lightning visuals outward
    if (window.ParticleSystem) {
      var enemies = game.enemies;
      for (var i = 0; i < enemies.length && i < 6; i++) {
        var e = enemies[i];
        if (!e.active) continue;
        window.ParticleSystem.lightning(player.x, player.y, e.x, e.y, '#ffff44');
      }
      window.ParticleSystem.screenFlash('#ffff44', 150);
    }
    game.addShake(6);
  }

  // ----------------------------------------------------------------
  //  POISON / TOXIC
  // ----------------------------------------------------------------

  /**
   * Poison Cloud: persistent poison damage zone.
   */
  _doPoisonCloud(x, y, damage, duration, radius, poisonDamage, poisonDuration) {
    damage = damage || 12;
    duration = duration || 5000;
    radius = radius || 160;
    poisonDamage = poisonDamage || 8;
    poisonDuration = poisonDuration || 3000;
    var game = window.game;
    var tickInterval = 500;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              e.poisonTimer = Math.max(e.poisonTimer || 0, poisonDuration);
              e.poisonDamage = Math.max(e.poisonDamage || 0, poisonDamage);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.3 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(80,220,60,' + (a * 0.5) + ')');
        grad.addColorStop(0.5, 'rgba(60,180,40,' + (a * 0.3) + ')');
        grad.addColorStop(1, 'rgba(40,120,30,' + (a * 0.1) + ')');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(80,200,60,' + (a * 0.5) + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * (0.5 + 0.5 * Math.sin(this._elapsed * 0.004)), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Toxic Nova: poison nova that damages and poisons enemies.
   */
  _doToxicNova(x, y, damage, radius, poisonDamage, poisonDuration) {
    damage = damage || 40;
    radius = radius || 280;
    poisonDamage = poisonDamage || 15;
    poisonDuration = poisonDuration || 4000;
    var game = window.game;
    this._doShockwave(x, y, damage, radius);
    // Apply poison to all enemies in radius
    var enemies = game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e.poisonTimer = Math.max(e.poisonTimer || 0, poisonDuration);
        e.poisonDamage = Math.max(e.poisonDamage || 0, poisonDamage);
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 20, speed: 200, life: 500,
        colors: ['#55cc44', '#88ff44', '#aaff00'], size: 3.5, gravity: 10
      });
    }
    game.addShake(4);
  }

  /**
   * Acid Rain: acid zone that damages and shreds defense.
   */
  _doAcidRain(x, y, damage, duration, radius, defenseShred) {
    damage = damage || 18;
    duration = duration || 5000;
    radius = radius || 350;
    defenseShred = defenseShred || 0.3;
    var game = window.game;
    var tickInterval = 400;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0, _shredEnemies: {},
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              // Defense shred via vulnerability
              if (defenseShred) {
                e._vulnerableTimer = Math.max(e._vulnerableTimer || 0, 1000);
                e._vulnerableMult = Math.max(e._vulnerableMult || 0, defenseShred);
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.3 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(100,200,80,' + (a * 0.4) + ')');
        grad.addColorStop(0.5, 'rgba(60,160,40,' + (a * 0.2) + ')');
        grad.addColorStop(1, 'rgba(40,100,30,' + (a * 0.05) + ')');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        // Rain lines
        ctx.strokeStyle = 'rgba(80,200,60,' + (a * 0.3) + ')';
        ctx.lineWidth = 1;
        for (var i = 0; i < 10; i++) {
          var rx = this.x - this.radius + (this.radius * 2 * ((i + this._elapsed * 0.001) % 1));
          ctx.beginPath();
          ctx.moveTo(rx, this.y - this.radius);
          ctx.lineTo(rx + 5, this.y - this.radius + 20);
          ctx.stroke();
        }
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Venom Strike: single-target high poison damage strike.
   */
  _doVenomStrike(damage, poisonDamage, poisonDuration, singleTarget) {
    damage = damage || 80;
    poisonDamage = poisonDamage || 20;
    poisonDuration = poisonDuration || 4000;
    var game = window.game;
    var player = this.player;
    var enemies = game.enemies;
    // Find nearest enemy
    var nearest = null, nearestDist = Infinity;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - player.x, dy = e.y - player.y;
      var d = dx * dx + dy * dy;
      if (d < nearestDist) { nearestDist = d; nearest = e; }
    }
    if (!nearest) return;
    nearest.takeDamage(damage);
    nearest.poisonTimer = Math.max(nearest.poisonTimer || 0, poisonDuration);
    nearest.poisonDamage = Math.max(nearest.poisonDamage || 0, poisonDamage);
    // Visual
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(nearest.x, nearest.y, {
        count: 12, speed: 100, life: 400,
        colors: ['#55cc44', '#88ff44', '#aaff00'], size: 3, gravity: -20
      });
      window.ParticleSystem.damageNumber(nearest.x, nearest.y - 20, damage, '#55ff44');
    }
  }

  // ----------------------------------------------------------------
  //  SUMMON / MINIONS
  // ----------------------------------------------------------------

  /**
   * Summon Turret: deploy a temporary auto-firing turret.
   */
  _doSummonTurret(x, y, damage, duration, fireRate, count) {
    damage = damage || 10;
    duration = duration || 8000;
    fireRate = fireRate || 400;
    count = count || 1;
    var game = window.game;
    var player = this.player;
    for (var i = 0; i < count; i++) {
      (function(idx) {
        var offsetX = (idx - (count - 1) / 2) * 50;
        var turret = {
          x: player.x + offsetX, y: player.y - 30,
          active: true, category: 'particle', drawLayer: 4,
          _elapsed: 0, _fireTimer: 0, _fireRate: fireRate,
          _damage: damage, _lifetime: duration / 1000,
          update: function(dt) {
            this._elapsed += dt;
            if (this._elapsed >= this._lifetime) { game.removeEntity(this); return; }
            // Follow player
            this.x = player.x + offsetX; this.y = player.y - 30;
            // Auto-fire
            this._fireTimer += dt * 1000;
            if (this._fireTimer >= this._fireRate) {
              this._fireTimer -= this._fireRate;
              if (window.Bullet) {
                var b = new window.Bullet({
                  x: this.x, y: this.y,
                  vx: 0, vy: -400,
                  damage: this._damage, speed: 400, size: 3,
                  color: '#ffaa44', trailColor: '#ff8800',
                  category: 'playerBullet', lifetime: 2
                });
                game.addEntity(b);
              }
            }
          },
          draw: function(ctx) {
            var a = Math.max(0.3, 1 - this._elapsed / this._lifetime);
            ctx.save(); ctx.globalAlpha = a;
            ctx.fillStyle = '#ffaa44';
            ctx.fillRect(this.x - 8, this.y - 4, 16, 8);
            ctx.fillStyle = '#ffcc66';
            ctx.fillRect(this.x - 4, this.y - 10, 8, 6);
            ctx.restore();
          }
        };
        game.addEntity(turret);
      })(i);
    }
  }

  /**
   * Summon Wolves: deploy temporary wolf minions that chase enemies.
   */
  _doSummonWolves(x, y, damage, duration, count, speed) {
    damage = damage || 25;
    duration = duration || 10000;
    count = count || 2;
    speed = speed || 200;
    var game = window.game;
    var player = this.player;
    for (var i = 0; i < count; i++) {
      (function(idx) {
        var wolf = {
          x: player.x + (idx - (count - 1) / 2) * 40, y: player.y + 20,
          active: true, category: 'particle', drawLayer: 4,
          _elapsed: 0, _lifetime: duration / 1000, _speed: speed,
          _damage: damage, _target: null, _attackTimer: 0, _attackRate: 600,
          update: function(dt) {
            this._elapsed += dt;
            if (this._elapsed >= this._lifetime) { game.removeEntity(this); return; }
            // Find nearest enemy
            var enemies = game.enemies;
            var nearest = null, nd = Infinity;
            for (var j = 0; j < enemies.length; j++) {
              if (!enemies[j].active) continue;
              var dx = enemies[j].x - this.x, dy = enemies[j].y - this.y;
              var d = dx * dx + dy * dy;
              if (d < nd && d < 350 * 350) { nd = d; nearest = enemies[j]; }
            }
            if (nearest) {
              var dx = nearest.x - this.x, dy = nearest.y - this.y;
              var dist = Math.sqrt(dx * dx + dy * dy);
              if (dist > 20) {
                this.x += (dx / dist) * this._speed * dt;
                this.y += (dy / dist) * this._speed * dt;
              }
              // Attack
              this._attackTimer += dt * 1000;
              if (this._attackTimer >= this._attackRate && dist < 40) {
                this._attackTimer -= this._attackRate;
                nearest.takeDamage(this._damage);
              }
            } else {
              // Follow player
              var dx = player.x - this.x, dy = player.y - this.y;
              var dist = Math.sqrt(dx * dx + dy * dy);
              if (dist > 30) {
                this.x += (dx / dist) * this._speed * 0.5 * dt;
                this.y += (dy / dist) * this._speed * 0.5 * dt;
              }
            }
          },
          draw: function(ctx) {
            var a = Math.max(0.3, 1 - this._elapsed / this._lifetime);
            ctx.save(); ctx.globalAlpha = a;
            ctx.fillStyle = '#88aaff';
            ctx.beginPath();
            // Wolf shape (triangle + ears)
            ctx.moveTo(this.x + 10, this.y);
            ctx.lineTo(this.x - 6, this.y - 6);
            ctx.lineTo(this.x - 6, this.y + 6);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#aaccff';
            ctx.beginPath();
            ctx.arc(this.x - 2, this.y, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        };
        game.addEntity(wolf);
      })(i);
    }
  }

  /**
   * Landmine: deploy proximity mines that explode when enemies approach.
   */
  _doLandmine(x, y, damage, radius, count, duration) {
    damage = damage || 100;
    radius = radius || 120;
    count = count || 3;
    duration = duration || 15000;
    var game = window.game;
    var player = this.player;
    for (var i = 0; i < count; i++) {
      (function(idx) {
        var offsetX = (Math.random() - 0.5) * 120;
        var offsetY = (Math.random() - 0.5) * 80;
        var mine = {
          x: player.x + offsetX, y: player.y + offsetY,
          active: true, category: 'particle', drawLayer: 3,
          _elapsed: 0, _lifetime: duration / 1000, _exploded: false,
          _damage: damage, _radius: radius,
          update: function(dt) {
            this._elapsed += dt;
            if (this._elapsed >= this._lifetime || this._exploded) {
              if (this._exploded && !this._removed) {
                this._removed = true;
                game.removeEntity(this);
              } else if (!this._exploded) {
                game.removeEntity(this);
              }
              return;
            }
            // Check for nearby enemies
            var enemies = game.enemies;
            for (var j = 0; j < enemies.length; j++) {
              var e = enemies[j];
              if (!e.active) continue;
              var dx = e.x - this.x, dy = e.y - this.y;
              if (Math.sqrt(dx * dx + dy * dy) < 30) {
                // Explode!
                this._exploded = true;
                this._removed = false;
                if (window.ParticleSystem) window.ParticleSystem.explosion(this.x, this.y, 'normal');
                game.addShake(4);
                for (var k = 0; k < enemies.length; k++) {
                  var e2 = enemies[k];
                  if (!e2.active) continue;
                  var ddx = e2.x - this.x, ddy = e2.y - this.y;
                  if (Math.sqrt(ddx * ddx + ddy * ddy) < this._radius) {
                    e2.takeDamage(this._damage);
                  }
                }
                this._age = this._lifetime; // force removal next frame
              }
            }
          },
          draw: function(ctx) {
            var a = Math.max(0.3, 1 - this._elapsed / this._lifetime);
            ctx.save(); ctx.globalAlpha = a;
            // Mine visual
            ctx.fillStyle = '#ff4444';
            ctx.beginPath(); ctx.arc(this.x, this.y, 6, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#ffff00';
            ctx.beginPath(); ctx.arc(this.x, this.y, 3, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
          }
        };
        game.addEntity(mine);
      })(i);
    }
  }

  /**
   * Arcane Missiles: homing projectiles that seek enemies.
   */
  _doArcaneMissiles(x, y, damage, count, homing, homingStrength) {
    damage = damage || 30;
    count = count || 8;
    homing = homing !== false;
    homingStrength = homingStrength || 0.08;
    var game = window.game;
    var player = this.player;
    if (window.BulletPatterns) {
      for (var i = 0; i < count; i++) {
        var angle = (i / count) * Math.PI * 2 - Math.PI / 2;
        window.BulletPatterns.homing(
          player.x + Math.cos(angle) * 20,
          player.y + Math.sin(angle) * 20,
          300, damage, '#aa88ff', '#8866cc',
          null, homingStrength
        );
      }
    }
  }

  // ----------------------------------------------------------------
  //  DEFENSE / BARRIER
  // ----------------------------------------------------------------

  /**
   * Barrier: temporary shield that absorbs damage.
   */
  _doBarrier(shieldAmount, duration, radius) {
    shieldAmount = shieldAmount || 60;
    duration = duration || 5000;
    radius = radius || 100;
    var player = this.player;
    player.maxShield = (player.maxShield || 0) + shieldAmount;
    player.shield = Math.min((player.shield || 0) + shieldAmount, player.maxShield);
    // Visual: barrier ring
    var game = window.game;
    game.addEntity({
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 5,
      _age: 0, lifetime: duration / 1000,
      update: function(dt) {
        this._age += dt;
        if (this._age >= this.lifetime) { game.removeEntity(this); return; }
        if (game.player && game.player.active) { this.x = game.player.x; this.y = game.player.y; }
      },
      draw: function(ctx) {
        var a = 0.3 + 0.2 * Math.sin(this._age * 5);
        ctx.save();
        ctx.strokeStyle = 'rgba(68, 170, 255, ' + a + ')';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(this.x, this.y, 24, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    });
  }

  /**
   * Phalanx: rotating shield orbs that damage enemies and block bullets.
   */
  _doPhalanx(shieldOrbs, duration, orbDamage, blockBullets) {
    shieldOrbs = shieldOrbs || 4;
    duration = duration || 8000;
    orbDamage = orbDamage || 20;
    blockBullets = blockBullets !== false;
    var game = window.game;
    var player = this.player;
    for (var i = 0; i < shieldOrbs; i++) {
      (function(idx) {
        var orb = {
          x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 5,
          _age: 0, _lifetime: duration / 1000, _angle: (idx / shieldOrbs) * Math.PI * 2,
          _orbitRadius: 30, _damage: orbDamage,
          update: function(dt) {
            this._age += dt;
            if (this._age >= this._lifetime) { game.removeEntity(this); return; }
            this._angle += dt * 3; // rotate
            if (game.player && game.player.active) {
              this.x = game.player.x + Math.cos(this._angle) * this._orbitRadius;
              this.y = game.player.y + Math.sin(this._angle) * this._orbitRadius;
            }
            // Damage enemies on contact
            var enemies = game.enemies;
            for (var j = 0; j < enemies.length; j++) {
              var e = enemies[j];
              if (!e.active) continue;
              var dx = e.x - this.x, dy = e.y - this.y;
              if (Math.sqrt(dx * dx + dy * dy) < 20) {
                e.takeDamage(this._damage);
              }
            }
          },
          draw: function(ctx) {
            var a = Math.max(0.3, 1 - this._age / this._lifetime);
            ctx.save(); ctx.globalAlpha = a;
            ctx.fillStyle = '#66bbff';
            ctx.beginPath(); ctx.arc(this.x, this.y, 8, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.arc(this.x, this.y, 4, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
          }
        };
        game.addEntity(orb);
      })(i);
    }
  }

  /**
   * Runic Shield: powerful shield that reflects and heals.
   */
  _doRunicShield(shieldAmount, duration, reflectDamage, healOnBlock) {
    shieldAmount = shieldAmount || 100;
    duration = duration || 8000;
    reflectDamage = reflectDamage || 0.3;
    healOnBlock = healOnBlock || 5;
    var player = this.player;
    player.maxShield = (player.maxShield || 0) + shieldAmount;
    player.shield = Math.min((player.shield || 0) + shieldAmount, player.maxShield);
    // Apply reflect + heal-on-block
    this._applyTempStatMod({ stat: 'shieldReflect', op: 'add', value: reflectDamage }, duration);
    // Track heal-on-block
    player._runicHealOnBlock = Math.max(player._runicHealOnBlock || 0, healOnBlock);
    // Visual: glowing runic aura
    var game = window.game;
    game.addEntity({
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 5,
      _age: 0, _lifetime: duration / 1000,
      update: function(dt) {
        this._age += dt;
        if (this._age >= this._lifetime) { game.removeEntity(this); player._runicHealOnBlock = 0; return; }
        if (game.player && game.player.active) { this.x = game.player.x; this.y = game.player.y; }
      },
      draw: function(ctx) {
        var a = 0.4 + 0.2 * Math.sin(this._age * 4);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, 30);
        grad.addColorStop(0, 'rgba(200,150,255,' + (a * 0.5) + ')');
        grad.addColorStop(0.5, 'rgba(150,100,200,' + (a * 0.3) + ')');
        grad.addColorStop(1, 'rgba(100,50,150,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, 30, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(200,150,255,' + a + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, 25, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    });
  }

  /**
   * Reverse Bullets: reverse enemy bullets in a radius.
   */
  _doReverseBullets(duration, radius, reflectedDamage) {
    duration = duration || 3000;
    radius = radius || 350;
    reflectedDamage = reflectedDamage || 1.5;
    var game = window.game;
    var player = this.player;
    // Apply bullet reflection buff
    player._reverseBulletsTimer = Math.max(player._reverseBulletsTimer || 0, duration);
    player._reverseBulletsRadius = radius;
    player._reverseBulletsMult = reflectedDamage;
    // Visual: glowing field
    game.addEntity({
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 5,
      _age: 0, _lifetime: duration / 1000,
      update: function(dt) {
        this._age += dt;
        if (this._age >= this._lifetime) {
          if (game.player) { game.player._reverseBulletsTimer = 0; }
          game.removeEntity(this); return;
        }
        if (game.player && game.player.active) { this.x = game.player.x; this.y = game.player.y; }
      },
      draw: function(ctx) {
        var a = 0.3 + 0.2 * Math.sin(this._age * 4);
        ctx.save();
        ctx.strokeStyle = 'rgba(200,200,255,' + a + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(this.x, this.y, radius * (0.3 + 0.1 * Math.sin(this._age * 2)), 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(this.x, this.y, radius * 0.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  // ----------------------------------------------------------------
  //  MOBILITY / TELEPORT
  // ----------------------------------------------------------------

  /**
   * Teleport: instantly move to cursor position with AOE damage.
   */
  _doTeleport(range, damage, radius) {
    range = range || 350;
    damage = damage || 40;
    radius = radius || 120;
    var player = this.player;
    var game = window.game;
    var startX = player.x, startY = player.y;
    // Teleport toward cursor
    var dx = game.mouseX - player.x, dy = game.mouseY - player.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > 0) {
      var t = Math.min(dist, range) / dist;
      player.x += dx * t;
      player.y += dy * t;
    }
    // Damage at origin and destination
    if (window.ParticleSystem) window.ParticleSystem.explosion(startX, startY, 'small');
    if (window.ParticleSystem) window.ParticleSystem.explosion(player.x, player.y, 'small');
    // Damage enemies at both locations
    this._doShockwave(startX, startY, damage, radius);
    this._doShockwave(player.x, player.y, damage, radius);
    game.addShake(3);
  }

  /**
   * Warp Strike: teleport to nearest enemy and strike.
   */
  _doWarpStrike(damage, stunDuration, teleportToEnemy) {
    damage = damage || 150;
    stunDuration = stunDuration || 1000;
    var game = window.game;
    var player = this.player;
    var enemies = game.enemies;
    var nearest = null, nd = Infinity;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - player.x, dy = e.y - player.y;
      var d = dx * dx + dy * dy;
      if (d < nd) { nd = d; nearest = e; }
    }
    if (!nearest) return;
    // Teleport to enemy
    var startX = player.x, startY = player.y;
    player.x = nearest.x + 20;
    player.y = nearest.y;
    // Damage and stun
    nearest.takeDamage(damage);
    if (stunDuration) {
      nearest._paralyzeTimer = Math.max(nearest._paralyzeTimer || 0, stunDuration);
    }
    // Visual
    if (window.ParticleSystem) {
      window.ParticleSystem.lightning(startX, startY, player.x, player.y, '#aa88ff');
      window.ParticleSystem.explosion(nearest.x, nearest.y, 'small');
      window.ParticleSystem.screenFlash('#aa88ff', 100);
    }
    game.addShake(5);
  }

  /**
   * Smoke Bomb: deploy smoke screen that slows enemies and grants stealth.
   */
  _doSmokeBomb(duration, radius, stealth, enemySlow) {
    duration = duration || 3000;
    radius = radius || 180;
    enemySlow = enemySlow || 0.3;
    var game = window.game;
    var player = this.player;
    // Grant stealth (enemies can't target)
    player._stealthTimer = Math.max(player._stealthTimer || 0, duration);
    // Slow enemies in radius
    var tickInterval = 300;
    var entity = {
      x: player.x, y: player.y, radius: radius, active: true, category: 'particle', drawLayer: 6,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.slowTimer = Math.max(e.slowTimer || 0, 500);
              e.slowAmount = Math.max(e.slowAmount || 0, enemySlow);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.3 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(150,150,150,' + (a * 0.4) + ')');
        grad.addColorStop(0.5, 'rgba(100,100,100,' + (a * 0.2) + ')');
        grad.addColorStop(1, 'rgba(50,50,50,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Phantom Strike: rapid dash-slash combo hitting multiple enemies.
   */
  _doPhantomStrike(damage, count, dashDistance, slashRadius) {
    damage = damage || 50;
    count = count || 5;
    dashDistance = dashDistance || 100;
    slashRadius = slashRadius || 80;
    var game = window.game;
    var player = this.player;
    var enemies = game.enemies;
    var hitEnemies = {};
    var currentX = player.x, currentY = player.y;
    for (var i = 0; i < count; i++) {
      (function(idx) {
        setTimeout(function() {
          // Find nearest enemy not yet hit
          var target = null, nd = Infinity;
          for (var j = 0; j < enemies.length; j++) {
            var e = enemies[j];
            if (!e.active || hitEnemies[e._id]) continue;
            var dx = e.x - currentX, dy = e.y - currentY;
            var d = dx * dx + dy * dy;
            if (d < nd) { nd = d; target = e; }
          }
          if (!target) return;
          // Dash toward target
          var dx = target.x - currentX, dy = target.y - currentY;
          var dist = Math.sqrt(dx * dx + dy * dy);
          var t = Math.min(dist, dashDistance) / dist;
          currentX += dx * t; currentY += dy * t;
          // Slash damage in radius
          hitEnemies[target._id] = true;
          for (var k = 0; k < enemies.length; k++) {
            var ek = enemies[k];
            if (!ek.active) continue;
            var ddx = ek.x - currentX, ddy = ek.y - currentY;
            if (Math.sqrt(ddx * ddx + ddy * ddy) < slashRadius) {
              ek.takeDamage(damage);
              hitEnemies[ek._id] = true;
            }
          }
          // Visual
          if (window.ParticleSystem) {
            window.ParticleSystem.spawn(currentX, currentY, {
              count: 6, speed: 80, life: 300,
              colors: ['#aaccff', '#ffffff', '#88aaff'], size: 2.5, gravity: -15
            });
          }
        }, idx * 200);
      })(i);
    }
  }

  // ----------------------------------------------------------------
  //  AOE / EXPLOSION
  // ----------------------------------------------------------------

  /**
   * Chain Explosion: explosions chain from enemy to enemy.
   */
  _doChainExplosion(x, y, damage, radius, chainCount, chainRange) {
    damage = damage || 100;
    radius = radius || 150;
    chainCount = chainCount || 8;
    chainRange = chainRange || 180;
    var game = window.game;
    var enemies = game.enemies;
    var hit = {};
    // Find nearest enemy from x,y to start
    var current = null, nd = Infinity;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      var d = dx * dx + dy * dy;
      if (d < nd) { nd = d; current = e; }
    }
    if (!current) return;
    var chainDmg = damage;
    var rangeSq = chainRange * chainRange;
    for (var c = 0; c < chainCount && current; c++) {
      var cid = current._uid || (current._uid = Math.random());
      if (hit[cid]) break;
      hit[cid] = true;
      // Explosion!
      current.takeDamage(chainDmg);
      if (window.ParticleSystem) window.ParticleSystem.explosion(current.x, current.y, 'small');
      game.addShake(3);
      // Find next target
      var next = null, nextDist = Infinity;
      for (var j = 0; j < enemies.length; j++) {
        var e2 = enemies[j];
        if (!e2.active) continue;
        var e2id = e2._uid || (e2._uid = Math.random());
        if (hit[e2id]) continue;
        var ddx = e2.x - current.x, ddy = e2.y - current.y;
        var dd = ddx * ddx + ddy * ddy;
        if (dd < rangeSq && dd < nextDist) { nextDist = dd; next = e2; }
      }
      current = next;
      chainDmg *= 0.8;
    }
  }

  /**
   * Doom: delayed massive area explosion.
   */
  _doDoom(x, y, damage, radius, delay, screenShake) {
    damage = damage || 500;
    radius = radius || 400;
    delay = delay || 3000;
    screenShake = screenShake !== false;
    var game = window.game;
    // Warning zone
    var warning = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 2,
      _age: 0, _lifetime: delay / 1000,
      update: function(dt) {
        this._age += dt;
        if (this._age >= this._lifetime) {
          // EXPLOSION!
          game.removeEntity(this);
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
            }
          }
          if (window.ParticleSystem) {
            window.ParticleSystem.layeredExplosion(this.x, this.y, 'big');
            window.ParticleSystem.screenFlash('#ffffff', 300);
          }
          if (screenShake) game.addShake(15);
        }
      },
      draw: function(ctx) {
        var a = Math.min(1, this._age / this._lifetime);
        var pulse = 1 + Math.sin(this._age * 8) * 0.05;
        ctx.save();
        ctx.strokeStyle = 'rgba(255,0,0,' + (0.3 + a * 0.4) + ')';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 10]);
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255,0,0,' + (a * 0.1) + ')';
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };
    game.addEntity(warning);
  }

  /**
   * Earthquake: persistent tremor zone that damages and stuns.
   */
  _doEarthquake(x, y, damage, duration, radius, tickRate, stunChance) {
    damage = damage || 35;
    duration = duration || 3000;
    radius = radius || 400;
    tickRate = tickRate || 400;
    stunChance = stunChance || 0.3;
    var game = window.game;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickRate) {
          this._tickTimer -= tickRate;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              if (Math.random() < stunChance) {
                e._paralyzeTimer = Math.max(e._paralyzeTimer || 0, 500);
              }
            }
          }
          game.addShake(3);
        }
      },
      draw: function(ctx) {
        var a = 0.3 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.strokeStyle = 'rgba(180,140,80,' + a + ')';
        ctx.lineWidth = 2;
        // Shaking ring
        var offset = (this._elapsed * 0.1) % 20 - 10;
        ctx.beginPath();
        ctx.arc(this.x + offset * Math.sin(this._elapsed * 0.05), this.y + offset * Math.cos(this._elapsed * 0.05),
          this.radius * (0.5 + 0.5 * Math.sin(this._elapsed * 0.003)), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Plasma Ball: slow-moving orb of plasma that pierces enemies.
   */
  _doPlasmaBall(x, y, damage, speed, radius, duration, pierce) {
    damage = damage || 60;
    speed = speed || 150;
    radius = radius || 80;
    duration = duration || 6000;
    pierce = pierce !== false;
    var game = window.game;
    var player = this.player;
    var angle = this._getForwardAngle(0);
    if (window.Bullet) {
      var b = new window.Bullet({
        x: player.x, y: player.y,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        damage: damage, speed: speed, size: radius / 8,
        color: '#ff88ff', trailColor: '#cc44ff',
        category: 'playerBullet', lifetime: duration / 1000,
        explosionRadius: radius, pierceCount: pierce ? 10 : 0
      });
      game.addEntity(b);
    }
  }

  // ----------------------------------------------------------------
  //  SPECIAL / UNIQUE
  // ----------------------------------------------------------------

  /**
   * Laser Sweep: sweeping beam of laser damage.
   */
  _doLaserSweep(x, y, damage, duration, sweepAngle, beamLength, tickRate) {
    damage = damage || 15;
    duration = duration || 3000;
    sweepAngle = sweepAngle || 180;
    beamLength = beamLength || 500;
    tickRate = tickRate || 100;
    var game = window.game;
    var player = this.player;
    var halfSweep = sweepAngle * Math.PI / 180 / 2;
    var startAngle = -halfSweep;
    var endAngle = halfSweep;
    var beam = {
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _lifetime: duration / 1000, _tickTimer: 0,
      _currentAngle: startAngle,
      update: function(dt) {
        this._elapsed += dt;
        if (this._elapsed >= this._lifetime) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        // Sweep angle
        var t = this._elapsed / this._lifetime;
        this._currentAngle = startAngle + (endAngle - startAngle) * Math.sin(t * Math.PI);
        // Damage along beam
        var baseAngle = -Math.PI / 2;
        var beamAngle = baseAngle + this._currentAngle;
        var endX = this.x + Math.cos(beamAngle) * beamLength;
        var endY = this.y + Math.sin(beamAngle) * beamLength;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickRate) {
          this._tickTimer -= tickRate;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            // Distance to line segment
            var dx = e.x - this.x, dy = e.y - this.y;
            var proj = (dx * Math.cos(beamAngle) + dy * Math.sin(beamAngle));
            proj = Math.max(0, Math.min(beamLength, proj));
            var cx = this.x + Math.cos(beamAngle) * proj;
            var cy = this.y + Math.sin(beamAngle) * proj;
            var ddx = e.x - cx, ddy = e.y - cy;
            if (Math.sqrt(ddx * ddx + ddy * ddy) < 20) {
              e.takeDamage(damage);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = Math.max(0.3, 1 - this._elapsed / this._lifetime);
        var baseAngle = -Math.PI / 2;
        var beamAngle = baseAngle + this._currentAngle;
        var endX = this.x + Math.cos(beamAngle) * beamLength;
        var endY = this.y + Math.sin(beamAngle) * beamLength;
        ctx.save();
        ctx.globalAlpha = a * 0.6;
        var grad = ctx.createLinearGradient(this.x, this.y, endX, endY);
        grad.addColorStop(0, 'rgba(255,100,100,0.8)');
        grad.addColorStop(0.3, 'rgba(255,200,100,0.5)');
        grad.addColorStop(1, 'rgba(255,50,50,0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 8;
        ctx.beginPath(); ctx.moveTo(this.x, this.y); ctx.lineTo(endX, endY); ctx.stroke();
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,200,' + (a * 0.8) + ')';
        ctx.beginPath(); ctx.moveTo(this.x, this.y); ctx.lineTo(endX, endY); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(beam);
  }

  /**
   * Death Mark: mark enemies to take extra damage.
   */
  _doDeathMark(damageMultiplier, duration, targetCount) {
    damageMultiplier = damageMultiplier || 2.0;
    duration = duration || 5000;
    targetCount = targetCount || 3;
    var game = window.game;
    var player = this.player;
    var enemies = game.enemies;
    // Mark nearest enemies
    var marks = [];
    var allEnemies = [];
    for (var i = 0; i < enemies.length; i++) {
      if (enemies[i].active) allEnemies.push(enemies[i]);
    }
    // Sort by distance to player
    allEnemies.sort(function(a, b) {
      var da = (a.x - player.x) * (a.x - player.x) + (a.y - player.y) * (a.y - player.y);
      var db = (b.x - player.x) * (b.x - player.x) + (b.y - player.y) * (b.y - player.y);
      return da - db;
    });
    for (var i = 0; i < Math.min(targetCount, allEnemies.length); i++) {
      var e = allEnemies[i];
      e._vulnerableTimer = Math.max(e._vulnerableTimer || 0, duration);
      e._vulnerableMult = Math.max(e._vulnerableMult || 0, damageMultiplier);
      if (window.ParticleSystem) {
        window.ParticleSystem.spawn(e.x, e.y, {
          count: 4, speed: 30, life: 400,
          colors: ['#ff0000', '#ff4444'], size: 3, gravity: -20
        });
      }
    }
  }

  /**
   * Blade Storm: spinning blades around player.
   */
  _doBladeStorm(x, y, damage, duration, radius, tickRate, pierce) {
    damage = damage || 15;
    duration = duration || 4000;
    radius = radius || 160;
    tickRate = tickRate || 150;
    pierce = pierce !== false;
    var game = window.game;
    var player = this.player;
    var entity = {
      x: player.x, y: player.y, radius: radius, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _tickTimer: 0, _angle: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._angle += dt * 5;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickRate) {
          this._tickTimer -= tickRate;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = Math.max(0.2, 1 - this._elapsed / duration);
        ctx.save(); ctx.globalAlpha = a;
        // Draw spinning blades
        var bladeCount = 4;
        for (var i = 0; i < bladeCount; i++) {
          var ba = this._angle + (i / bladeCount) * Math.PI * 2;
          var bx = this.x + Math.cos(ba) * this.radius * 0.6;
          var by = this.y + Math.sin(ba) * this.radius * 0.6;
          ctx.fillStyle = '#aaccff';
          ctx.save();
          ctx.translate(bx, by);
          ctx.rotate(ba);
          ctx.beginPath();
          ctx.moveTo(10, 0); ctx.lineTo(-3, -4); ctx.lineTo(-3, 4); ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        // Outer circle
        ctx.strokeStyle = 'rgba(170,204,255,' + (a * 0.5) + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * 0.6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Sunburst: holy burst of light that damages and heals.
   */
  _doSunburst(x, y, damage, radius, blindDuration, healAmount) {
    damage = damage || 120;
    radius = radius || 300;
    blindDuration = blindDuration || 2000;
    healAmount = healAmount || 40;
    var game = window.game;
    var player = this.player;
    // Heal player
    if (healAmount > 0) player.heal(healAmount);
    // Holy nova damage
    this._doShockwave(x, y, damage, radius);
    // Blind enemies (reduce accuracy)
    var enemies = game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e._blindTimer = Math.max(e._blindTimer || 0, blindDuration);
        e._blindAmount = 0.5;
      }
    }
    // Visual
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 30, speed: 200, life: 600,
        colors: ['#ffffcc', '#ffffff', '#ffff88', '#ffdd66'], size: 4, gravity: -30
      });
      window.ParticleSystem.screenFlash('#ffffcc', 300);
      window.ParticleSystem.damageNumber(x, y - 30, '+' + healAmount, '#44ff44');
    }
    game.addShake(6);
  }

  /**
   * Avalanche: crush enemies with a wave of ice and force.
   */
  _doAvalanche(x, y, damage, duration, radius, pushForce, slowAmount) {
    damage = damage || 70;
    duration = duration || 3000;
    radius = radius || 250;
    pushForce = pushForce || 100;
    slowAmount = slowAmount || 0.5;
    var game = window.game;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0, _tickInterval: 500,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= this._tickInterval) {
          this._tickTimer -= this._tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            var dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < this.radius) {
              e.takeDamage(damage);
              // Push enemies away from center
              if (pushForce && dist > 1) {
                e.x += (dx / dist) * pushForce;
                e.y += (dy / dist) * pushForce;
              }
              // Slow
              e.slowTimer = Math.max(e.slowTimer || 0, 1500);
              e.slowAmount = Math.max(e.slowAmount || 0, slowAmount);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.3 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(150,200,255,' + (a * 0.4) + ')');
        grad.addColorStop(0.5, 'rgba(120,180,220,' + (a * 0.2) + ')');
        grad.addColorStop(1, 'rgba(100,150,200,' + (a * 0.05) + ')');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(150,200,255,' + (a * 0.6) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * (0.3 + 0.7 * ((this._elapsed % 1000) / 1000)), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Soul Drain: draining zone that damages and heals.
   */
  _doSoulDrain(x, y, damage, lifesteal, duration, radius) {
    damage = damage || 30;
    lifesteal = lifesteal || 0.5;
    duration = duration || 3000;
    radius = radius || 200;
    var game = window.game;
    var player = this.player;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0, _tickInterval: 500,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= this._tickInterval) {
          this._tickTimer -= this._tickInterval;
          var enemies = game.enemies;
          var totalDmg = 0;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              totalDmg += damage;
            }
          }
          // Heal player based on damage dealt
          if (totalDmg > 0 && lifesteal > 0) {
            player.heal(Math.floor(totalDmg * lifesteal));
          }
        }
      },
      draw: function(ctx) {
        var a = 0.3 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(180,80,220,' + (a * 0.5) + ')');
        grad.addColorStop(0.5, 'rgba(130,50,180,' + (a * 0.3) + ')');
        grad.addColorStop(1, 'rgba(80,30,120,' + (a * 0.1) + ')');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        // Soul particles streaming to player
        ctx.strokeStyle = 'rgba(200,100,255,' + (a * 0.4) + ')';
        ctx.lineWidth = 1;
        for (var i = 0; i < 4; i++) {
          var px = this.x + Math.cos(i * 1.57 + this._elapsed * 0.005) * this.radius * 0.3;
          var py = this.y + Math.sin(i * 1.57 + this._elapsed * 0.005) * this.radius * 0.3;
          ctx.beginPath(); ctx.moveTo(px, py);
          ctx.lineTo(player.x, player.y);
          ctx.stroke();
        }
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Void Sphere: slow-moving orb that pulls enemies toward its center.
   */
  _doVoidSphere(x, y, damage, speed, radius, duration, pullForce) {
    damage = damage || 25;
    speed = speed || 100;
    radius = radius || 60;
    duration = duration || 5000;
    pullForce = pullForce || 60;
    var game = window.game;
    var player = this.player;
    var angle = this._getForwardAngle(0);
    if (window.Bullet) {
      var b = new window.Bullet({
        x: player.x, y: player.y,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        damage: damage, speed: speed, size: 6,
        color: '#8844cc', trailColor: '#6622aa',
        category: 'playerBullet', lifetime: duration / 1000,
        wellRadius: radius * 2, pullForce: pullForce,
        pierceCount: 5
      });
      game.addEntity(b);
    }
  }

  /**
   * Enrage: self-buff that increases attack and speed but increases damage taken.
   */
  _doEnrage(attackBoost, speedBoost, duration, takeMoreDamage) {
    attackBoost = attackBoost || 1.4;
    speedBoost = speedBoost || 1.3;
    duration = duration || 5000;
    takeMoreDamage = takeMoreDamage || 0.2;
    var player = this.player;
    this._applyTempStatMod({ stat: 'attack', op: 'multiply', value: attackBoost }, duration);
    this._applyTempStatMod({ stat: 'attackSpeed', op: 'multiply', value: speedBoost - 1 }, duration);
    // Track vulnerability
    player._enrageVulnerability = Math.max(
      (player._enrageVulnerability || 0) + takeMoreDamage,
      takeMoreDamage
    );
    setTimeout(function() {
      if (player) player._enrageVulnerability = 0;
    }, duration);
    // Visual: rage aura
    var game = window.game;
    game.addEntity({
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 4,
      _age: 0, _lifetime: duration / 1000,
      update: function(dt) {
        this._age += dt;
        if (this._age >= this._lifetime) { game.removeEntity(this); return; }
        if (game.player && game.player.active) { this.x = game.player.x; this.y = game.player.y; }
      },
      draw: function(ctx) {
        var a = 0.3 + 0.3 * Math.sin(this._age * 6);
        ctx.save();
        ctx.fillStyle = 'rgba(255,50,50,' + (a * 0.2) + ')';
        ctx.beginPath();
        ctx.arc(this.x, this.y, 20 + 10 * Math.sin(this._age * 4), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,100,50,' + a + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(this.x, this.y, 25 + 5 * Math.sin(this._age * 5), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  /**
   * Healing Ward: stationary ward that heals the player.
   */
  _doHealingWard(x, y, healPerSec, duration, radius) {
    healPerSec = healPerSec || 4;
    duration = duration || 8000;
    radius = radius || 200;
    var game = window.game;
    var player = this.player;
    var entity = {
      x: y !== undefined ? x : player.x,
      y: y !== undefined ? y : player.y,
      radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0, _tickInterval: 500,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= this._tickInterval) {
          this._tickTimer -= this._tickInterval;
          // Heal player if within radius
          var dx = player.x - this.x, dy = player.y - this.y;
          if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
            var healAmt = healPerSec * (this._tickInterval / 1000);
            player.heal(Math.max(1, Math.floor(healAmt)));
            if (window.ParticleSystem) {
              window.ParticleSystem.healEffect(player.x, player.y);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.3 * (1 - this._elapsed / duration);
        ctx.save();
        // Golden healing circle
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(100,255,100,' + (a * 0.3) + ')');
        grad.addColorStop(0.5, 'rgba(80,200,80,' + (a * 0.15) + ')');
        grad.addColorStop(1, 'rgba(50,150,50,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        // Cross symbol
        ctx.strokeStyle = 'rgba(100,255,100,' + (a * 0.7) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(this.x - 8, this.y); ctx.lineTo(this.x + 8, this.y);
        ctx.moveTo(this.x, this.y - 8); ctx.lineTo(this.x, this.y + 8);
        ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Lightning Rod: repeatedly strikes a random enemy with lightning.
   */
  _doLightningRod(x, y, damage, duration, radius, strikeInterval, targetRandomEnemy) {
    damage = damage || 50;
    duration = duration || 5000;
    radius = radius || 100;
    strikeInterval = strikeInterval || 800;
    targetRandomEnemy = targetRandomEnemy !== false;
    var game = window.game;
    var player = this.player;
    var entity = {
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= strikeInterval) {
          this._tickTimer -= strikeInterval;
          var enemies = game.enemies;
          var validTargets = [];
          for (var i = 0; i < enemies.length; i++) {
            if (enemies[i].active) validTargets.push(enemies[i]);
          }
          if (validTargets.length === 0) return;
          var target = targetRandomEnemy
            ? validTargets[Math.floor(Math.random() * validTargets.length)]
            : validTargets[0];
          // Strike
          target.takeDamage(damage);
          if (window.ParticleSystem) {
            window.ParticleSystem.lightning(this.x, this.y, target.x, target.y, '#ffff44');
          }
          // AOE around target
          for (var j = 0; j < enemies.length; j++) {
            var e = enemies[j];
            if (!e.active || e === target) continue;
            var dx = e.x - target.x, dy = e.y - target.y;
            if (Math.sqrt(dx * dx + dy * dy) < radius) {
              e.takeDamage(Math.floor(damage * 0.5));
              e._shockedTimer = Math.max(e._shockedTimer || 0, 500);
            }
          }
          game.addShake(2);
        }
      },
      draw: function(ctx) {
        var a = 0.3 + 0.2 * Math.sin(this._elapsed * 0.01);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,100,' + a + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(this.x, this.y, 12 + 3 * Math.sin(this._elapsed * 0.005), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Frozen Comet: powerful ice comet that impacts with splash.
   */
  _doFrozenComet(x, y, damage, radius, freezeDuration, impactDamage, splashRadius) {
    damage = damage || 130;
    radius = radius || 120;
    freezeDuration = freezeDuration || 2500;
    impactDamage = impactDamage || 60;
    splashRadius = splashRadius || 80;
    var game = window.game;
    var player = this.player;
    // Find nearest enemy as target
    var enemies = game.enemies;
    var target = null, nd = Infinity;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - player.x, dy = e.y - player.y;
      var d = dx * dx + dy * dy;
      if (d < nd) { nd = d; target = e; }
    }
    if (!target) return;
    // Impact visual
    if (window.ParticleSystem) {
      window.ParticleSystem.nova(target.x, target.y, '#88ddff');
      window.ParticleSystem.screenFlash('#88ddff', 200);
    }
    game.addShake(6);
    // Primary target damage + freeze
    target.takeDamage(damage);
    target.frozenTimer = Math.max(target.frozenTimer || 0, freezeDuration);
    // Splash damage
    if (impactDamage > 0) {
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        if (!e.active || e === target) continue;
        var dx = e.x - target.x, dy = e.y - target.y;
        if (Math.sqrt(dx * dx + dy * dy) < (splashRadius + radius)) {
          e.takeDamage(impactDamage);
          e.frozenTimer = Math.max(e.frozenTimer || 0, freezeDuration * 0.5);
        }
      }
    }
  }

  /**
   * Whirlwind: spinning blades of wind around player.
   */
  _doWhirlwind(x, y, damage, duration, radius, tickRate) {
    damage = damage || 20;
    duration = duration || 2000;
    radius = radius || 120;
    tickRate = tickRate || 200;
    var game = window.game;
    var player = this.player;
    var entity = {
      x: player.x, y: player.y, radius: radius, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickRate) {
          this._tickTimer -= tickRate;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              // Push
              if (Math.sqrt(dx * dx + dy * dy) > 5) {
                var dist = Math.sqrt(dx * dx + dy * dy);
                e.x += (dx / dist) * 20;
                e.y += (dy / dist) * 20;
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save(); ctx.globalAlpha = a;
        // Spinning wind lines
        for (var i = 0; i < 6; i++) {
          var ba = this._elapsed * 0.005 + (i / 6) * Math.PI * 2;
          var bx = this.x + Math.cos(ba) * this.radius;
          var by = this.y + Math.sin(ba) * this.radius;
          ctx.strokeStyle = '#88ffaa';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(this.x, this.y);
          ctx.lineTo(bx, by);
          ctx.stroke();
        }
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  // ====================================================================
  //  MASS EXTENSION EFFECTS (nova / heal)
  // ====================================================================

  /**
   * Nova: expanding ring of pure energy damaging enemies.
   */
  _doNova(x, y, damage, radius) {
    damage = damage || 45;
    radius = radius || 180;
    var game = window.game;
    game.addEntity({
      x: x, y: y,
      radius: 10,
      maxRadius: radius,
      damage: damage,
      active: true,
      category: 'particle',
      drawLayer: 3,
      _hitEnemies: {},

      update: function(dt) {
        this.radius += 550 * dt;
        if (this.radius >= this.maxRadius) {
          window.game.removeEntity(this);
          return;
        }
        var enemies = window.game.enemies;
        for (var i = enemies.length - 1; i >= 0; i--) {
          var e = enemies[i];
          if (!e.active || this._hitEnemies[e._id]) continue;
          var dx = e.x - this.x;
          var dy = e.y - this.y;
          if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
            this._hitEnemies[e._id] = true;
            e.takeDamage(this.damage);
          }
        }
      },

      draw: function(ctx) {
        var alpha = 1 - (this.radius / this.maxRadius);
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 220, 80, ' + (alpha * 0.8) + ')';
        ctx.lineWidth = 5 * alpha;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 255, 255, ' + (alpha * 0.5) + ')';
        ctx.lineWidth = 2 * alpha;
        ctx.stroke();
        ctx.restore();
      }
    });
    if (window.ParticleSystem) {
      window.ParticleSystem.nova(x, y, '#ffdd44');
    }
    game.addShake(4);
  }

  /**
   * Heal: instantly restore a flat amount of HP.
   */
  _doHeal(amount) {
    amount = amount || 35;
    var player = this.player;
    if (!player) return;
    player.heal(amount);
    if (window.ParticleSystem) {
      window.ParticleSystem.healEffect(player.x, player.y);
      window.ParticleSystem.damageNumber(player.x, player.y - 30, '+' + amount, '#44ff44');
    }
    if (window.ui) {
      window.ui.showToast('💚 +' + amount + ' HP', 1200, '#44ff44');
    }
  }

  // ====================================================================
  //  HOLY / ORDER / TRUTH EFFECTS
  // ====================================================================

  /**
   * Holy Nova: damaging nova that also heals the player.
   */
  _doHolyNova(x, y, damage, radius, healAmount) {
    damage = damage || 60;
    radius = radius || 250;
    healAmount = healAmount || 30;
    this._doNova(x, y, damage, radius);
    if (healAmount > 0 && this.player) this.player.heal(healAmount);
    // Blind enemies inside the burst
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e._blindTimer = Math.max(e._blindTimer || 0, 1200);
        e._blindAmount = Math.max(e._blindAmount || 0, 0.5);
      }
    }
  }

  /**
   * Smite: holy bolt that strikes the nearest enemy; bonus vs bosses.
   */
  _doSmite(damage, bossMultiplier) {
    damage = damage || 50;
    bossMultiplier = bossMultiplier || 2.5;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    var finalDmg = nearest.isBoss ? Math.floor(damage * bossMultiplier) : damage;
    nearest.takeDamage(finalDmg);
    if (window.ParticleSystem) {
      window.ParticleSystem.lightning(player.x, player.y, nearest.x, nearest.y, '#ffffcc');
      window.ParticleSystem.damageNumber(nearest.x, nearest.y - 20, finalDmg, '#ffffcc');
    }
    window.game.addShake(3);
  }

  /**
   * Judgment: massive holy nova; bosses take bonus damage and enemies are stunned.
   */
  _doJudgment(x, y, damage, radius, bossDamage, stunDuration) {
    damage = damage || 300;
    radius = radius || 300;
    bossDamage = bossDamage || 600;
    stunDuration = stunDuration || 2000;
    this._doNova(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        if (e.isBoss) e.takeDamage(bossDamage - damage);
        if (stunDuration) {
          e._paralyzeTimer = Math.max(e._paralyzeTimer || 0, stunDuration);
        }
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.screenFlash('#ffffcc', 250);
  }

  /**
   * True Judgment: holy nova that ignores enemy armor (marks vulnerable).
   */
  _doTrueJudgment(x, y, damage, radius, trueDamage) {
    damage = damage || 120;
    radius = radius || 200;
    this._doNova(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e._vulnerableTimer = Math.max(e._vulnerableTimer || 0, 1000);
        e._vulnerableMult = Math.max(e._vulnerableMult || 0, 1.5);
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.nova(x, y, '#ffffee');
  }

  /**
   * True Pierce: single-target true damage bolt.
   */
  _doTruePierce(damage) {
    damage = damage || 25;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    nearest.takeDamage(damage);
    // Ignore defense: mark vulnerable for a short window
    nearest._vulnerableTimer = Math.max(nearest._vulnerableTimer || 0, 800);
    nearest._vulnerableMult = Math.max(nearest._vulnerableMult || 0, 2.0);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(nearest.x, nearest.y, {
        count: 8, speed: 120, life: 400,
        colors: ['#ffffff', '#ffffcc', '#fff8e0'], size: 2.5, gravity: -20
      });
    }
  }

  /**
   * Order Sanction: shockwave that damages and slows enemies.
   */
  _doOrderSanction(x, y, damage, radius, enemySlow, duration) {
    damage = damage || 80;
    radius = radius || 180;
    enemySlow = enemySlow || 0.5;
    duration = duration || 3000;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e.slowTimer = Math.max(e.slowTimer || 0, duration);
        e.slowAmount = Math.max(e.slowAmount || 0, enemySlow);
      }
    }
  }

  /**
   * Order Strike: small shockwave with slow, from onKill.
   */
  _doOrderStrike(x, y, damage, radius, slowAmount) {
    damage = damage || 30;
    radius = radius || 100;
    slowAmount = slowAmount || 0.3;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e.slowTimer = Math.max(e.slowTimer || 0, 1200);
        e.slowAmount = Math.max(e.slowAmount || 0, slowAmount);
      }
    }
  }

  /**
   * Consecration: holy ground that damages enemies and heals the player.
   */
  _doConsecration(x, y, damage, duration, radius, healPerSec) {
    damage = damage || 12;
    duration = duration || 6000;
    radius = radius || 200;
    healPerSec = healPerSec || 3;
    var game = window.game;
    var player = this.player;
    var tickInterval = 500;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
            }
          }
          var pdx = player.x - this.x, pdy = player.y - this.y;
          if (Math.sqrt(pdx * pdx + pdy * pdy) < this.radius) {
            player.heal(Math.max(1, Math.floor(healPerSec * tickInterval / 1000)));
          }
        }
      },
      draw: function(ctx) {
        var a = 0.35 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(255,240,180,' + (a * 0.5) + ')');
        grad.addColorStop(0.5, 'rgba(255,220,120,' + (a * 0.3) + ')');
        grad.addColorStop(1, 'rgba(240,200,80,' + (a * 0.1) + ')');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,240,180,' + (a * 0.7) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * 0.5, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Trueshot: single high-crit shot piercing through enemies.
   */
  _doTrueshot(damage, singleTarget, guaranteedCrit) {
    damage = damage || 200;
    var player = this.player;
    var angle = this._getForwardAngle(0);
    if (window.Bullet) {
      var b = new window.Bullet({
        x: player.x, y: player.y,
        vx: Math.cos(angle) * 900, vy: Math.sin(angle) * 900,
        damage: damage, speed: 900, size: 5,
        color: '#ffee88', trailColor: '#ffcc44',
        category: 'playerBullet', lifetime: 1.2,
        pierceCount: singleTarget ? 0 : 10,
        guaranteedCrit: !!guaranteedCrit
      });
      window.game.addEntity(b);
    }
    if (window.ParticleSystem) window.ParticleSystem.screenFlash('#ffee88', 80);
  }

  /**
   * Assassinate: teleport behind the nearest enemy and execute low-HP targets.
   */
  _doAssassinate(damage, teleportRange, executeThreshold) {
    damage = damage || 500;
    teleportRange = teleportRange || 400;
    executeThreshold = executeThreshold || 0.4;
    var player = this.player;
    var game = window.game;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    var startX = player.x, startY = player.y;
    player.x = nearest.x + 15;
    player.y = nearest.y;
    var hpPct = nearest.hp / nearest.maxHp;
    if (hpPct <= executeThreshold) {
      nearest.takeDamage(9999);
    } else {
      nearest.takeDamage(damage);
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.explosion(startX, startY, 'small');
      window.ParticleSystem.lightning(startX, startY, nearest.x, nearest.y, '#444466');
      window.ParticleSystem.damageNumber(nearest.x, nearest.y - 20, damage, '#cc2222');
    }
    game.addShake(4);
  }

  /**
   * Iaijutsu: a single devastating sword slash in the forward line.
   */
  _doIaijutsu(x, y, damage, radius, lineWidth) {
    damage = damage || 180;
    radius = radius || 200;
    lineWidth = lineWidth || 50;
    var player = this.player;
    var angle = this._getForwardAngle(0);
    var endX = player.x + Math.cos(angle) * radius;
    var endY = player.y + Math.sin(angle) * radius;
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var ax = e.x - player.x, ay = e.y - player.y;
      var bx = endX - player.x, by = endY - player.y;
      var blen = Math.sqrt(bx * bx + by * by) || 1;
      var t = Math.max(0, Math.min(1, (ax * bx + ay * by) / (blen * blen)));
      var cx = player.x + bx * t, cy = player.y + by * t;
      var dx = e.x - cx, dy = e.y - cy;
      if (Math.sqrt(dx * dx + dy * dy) < lineWidth) {
        e.takeDamage(damage);
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(player.x, player.y, {
        count: 20, speed: 260, life: 500,
        colors: ['#ffffff', '#ffe8a0', '#ffdd88'], size: 3.5, gravity: -30
      });
      window.ParticleSystem.screenFlash('#ffffff', 150);
    }
    window.game.addShake(5);
  }

  // ====================================================================
  //  SHADOW / NIGHTMARE / FEAR EFFECTS
  // ====================================================================

  /**
   * Void Strike: void nova that amplifies shadow damage (marks enemies).
   */
  _doVoidStrike(x, y, damage, radius, shadowBonus) {
    damage = damage || 80;
    radius = radius || 150;
    shadowBonus = shadowBonus || 0.5;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e._vulnerableTimer = Math.max(e._vulnerableTimer || 0, 1500);
        e._vulnerableMult = Math.max(e._vulnerableMult || 0, 1 + shadowBonus);
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.implosion(x, y);
  }

  /**
   * Shadow Strike: teleport to the nearest enemy and strike from behind.
   */
  _doShadowStrike(damage, teleportRange, backstabMultiplier) {
    damage = damage || 70;
    teleportRange = teleportRange || 250;
    backstabMultiplier = backstabMultiplier || 2.0;
    var player = this.player;
    var game = window.game;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    var startX = player.x, startY = player.y;
    player.x = nearest.x + 20;
    player.y = nearest.y;
    var finalDmg = Math.floor(damage * backstabMultiplier);
    nearest.takeDamage(finalDmg);
    if (window.ParticleSystem) {
      window.ParticleSystem.explosion(startX, startY, 'small');
      window.ParticleSystem.explosion(nearest.x, nearest.y, 'small');
      window.ParticleSystem.damageNumber(nearest.x, nearest.y - 20, finalDmg, '#8844cc');
    }
    game.addShake(3);
  }

  /**
   * Shadow Step: blink toward the cursor, damaging around departure and arrival.
   */
  _doShadowStep(x, y, damage, radius, teleportRange) {
    damage = damage || 60;
    radius = radius || 150;
    teleportRange = teleportRange || 300;
    var player = this.player;
    var game = window.game;
    var startX = player.x, startY = player.y;
    var dx = game.mouseX - player.x, dy = game.mouseY - player.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > 0) {
      var t = Math.min(dist, teleportRange) / dist;
      player.x += dx * t;
      player.y += dy * t;
    }
    this._doShockwave(startX, startY, damage, radius);
    this._doShockwave(player.x, player.y, damage, radius);
    if (window.ParticleSystem) {
      window.ParticleSystem.nova(startX, startY, '#6644cc');
      window.ParticleSystem.nova(player.x, player.y, '#6644cc');
    }
    game.addShake(4);
  }

  /**
   * Nightfall: dark field slowing enemies and boosting player attack.
   */
  _doNightfall(duration, enemySlow, playerAttackBoost, radius) {
    duration = duration || 5000;
    enemySlow = enemySlow || 0.4;
    playerAttackBoost = playerAttackBoost || 1.3;
    radius = radius || 500;
    this._applyTempStatMod({ stat: 'attack', op: 'multiply', value: playerAttackBoost }, duration);
    var game = window.game;
    var player = this.player;
    var tickInterval = 500;
    var entity = {
      x: player.x, y: player.y, radius: radius, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.slowTimer = Math.max(e.slowTimer || 0, 600);
              e.slowAmount = Math.max(e.slowAmount || 0, enemySlow);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.35 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(30,20,60,' + (a * 0.4) + ')');
        grad.addColorStop(0.5, 'rgba(20,15,45,' + (a * 0.2) + ')');
        grad.addColorStop(1, 'rgba(10,10,30,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(120,80,200,' + (a * 0.5) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * 0.6, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Nightmare: confuse the attacker, dealing damage and fearing nearby enemies.
   */
  _doNightmare(x, y, damage, confuseDuration, fearChance) {
    damage = damage || 15;
    confuseDuration = confuseDuration || 2000;
    fearChance = fearChance || 0.3;
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < 200) {
        e.takeDamage(damage);
        if (Math.random() < fearChance) {
          e._blindTimer = Math.max(e._blindTimer || 0, confuseDuration);
          e._blindAmount = Math.max(e._blindAmount || 0, 0.6);
        }
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.nova(x, y, '#8844cc');
  }

  /**
   * Abyss Gaze: persistent fear zone that damages and blinds enemies.
   */
  _doAbyssGaze(x, y, damage, duration, radius, fearDuration) {
    damage = damage || 40;
    duration = duration || 3000;
    radius = radius || 250;
    fearDuration = fearDuration || 2000;
    var game = window.game;
    var tickInterval = 500;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              e._blindTimer = Math.max(e._blindTimer || 0, fearDuration);
              e._blindAmount = Math.max(e._blindAmount || 0, 0.4);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.35 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(120,60,180,' + (a * 0.4) + ')');
        grad.addColorStop(0.5, 'rgba(80,40,140,' + (a * 0.2) + ')');
        grad.addColorStop(1, 'rgba(50,20,100,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(200,140,255,' + (a * 0.6) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, 20 + 8 * Math.sin(this._elapsed * 0.005), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Haunt: lingering ghost zone dealing damage with a fear chance per tick.
   */
  _doHaunt(x, y, damage, duration, radius, fearChance) {
    damage = damage || 10;
    duration = duration || 5000;
    radius = radius || 100;
    fearChance = fearChance || 0.2;
    var game = window.game;
    var tickInterval = 600;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              if (Math.random() < fearChance) {
                e._blindTimer = Math.max(e._blindTimer || 0, 1000);
                e._blindAmount = Math.max(e._blindAmount || 0, 0.4);
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save();
        for (var i = 0; i < 3; i++) {
          var wa = this._elapsed * 0.004 + (i / 3) * Math.PI * 2;
          var wx = this.x + Math.cos(wa) * this.radius * 0.6;
          var wy = this.y + Math.sin(wa) * this.radius * 0.6;
          ctx.fillStyle = 'rgba(160,160,220,' + (a * 0.5) + ')';
          ctx.beginPath(); ctx.arc(wx, wy, 8, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  // ====================================================================
  //  GRAVITY / VOID / BLACK HOLE EFFECTS
  // ====================================================================

  /**
   * Black Hole: gravitational well that pulls enemies in and explodes at the end.
   */
  _doBlackHole(x, y, damage, duration, radius, pullForce, finalExplosion) {
    damage = damage || 20;
    duration = duration || 5000;
    radius = radius || 300;
    pullForce = pullForce || 200;
    finalExplosion = finalExplosion || 150;
    var game = window.game;
    var tickInterval = 300;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0, _pullForce: pullForce,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) {
          game.removeEntity(this);
          this._explode();
          return;
        }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            var dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < this.radius) {
              e.takeDamage(damage);
              if (dist > 5) {
                var pull = this._pullForce * (1 - dist / this.radius);
                e.x += (dx / dist) * pull * dt;
                e.y += (dy / dist) * pull * dt;
              }
            }
          }
        }
      },
      _explode: function() {
        var enemies = game.enemies;
        for (var i = 0; i < enemies.length; i++) {
          var e = enemies[i];
          if (!e.active) continue;
          var dx = e.x - this.x, dy = e.y - this.y;
          if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
            e.takeDamage(finalExplosion);
          }
        }
        if (window.ParticleSystem) {
          window.ParticleSystem.implosion(this.x, this.y);
          window.ParticleSystem.layeredExplosion(this.x, this.y, 'big');
        }
        game.addShake(8);
      },
      draw: function(ctx) {
        var a = 0.8 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, 40);
        grad.addColorStop(0, 'rgba(0,0,0,' + a + ')');
        grad.addColorStop(0.6, 'rgba(80,30,140,' + (a * 0.6) + ')');
        grad.addColorStop(1, 'rgba(30,10,60,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, 40, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(160,80,255,' + (a * 0.5) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, 40 + 12 * Math.sin(this._elapsed * 0.008), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Singularity: smaller gravitational pull zone.
   */
  _doSingularity(x, y, damage, duration, radius, pullForce) {
    damage = damage || 8;
    duration = duration || 4000;
    radius = radius || 200;
    pullForce = pullForce || 120;
    var game = window.game;
    var tickInterval = 400;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0, _pullForce: pullForce,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            var dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < this.radius) {
              e.takeDamage(damage);
              if (dist > 5) {
                var pull = this._pullForce * (1 - dist / this.radius);
                e.x += (dx / dist) * pull * dt;
                e.y += (dy / dist) * pull * dt;
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.6 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, 25);
        grad.addColorStop(0, 'rgba(0,0,0,' + a + ')');
        grad.addColorStop(1, 'rgba(60,20,120,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, 25, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(140,70,220,' + (a * 0.5) + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(this.x, this.y, 25 + 10 * Math.sin(this._elapsed * 0.006), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Abyss Gate: pull zone that also executes low-HP enemies.
   */
  _doAbyssGate(x, y, damage, duration, radius, executeThreshold, pullForce) {
    damage = damage || 40;
    duration = duration || 6000;
    radius = radius || 350;
    executeThreshold = executeThreshold || 0.3;
    pullForce = pullForce || 150;
    var game = window.game;
    var tickInterval = 400;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0, _pullForce: pullForce,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            var dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < this.radius) {
              e.takeDamage(damage);
              var hpPct = e.hp / e.maxHp;
              if (hpPct <= executeThreshold) {
                e.takeDamage(9999);
                if (window.ParticleSystem) window.ParticleSystem.damageNumber(e.x, e.y - 20, '执行', '#cc44ff');
              }
              if (dist > 5) {
                var pull = this._pullForce * (1 - dist / this.radius);
                e.x += (dx / dist) * pull * dt;
                e.y += (dy / dist) * pull * dt;
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.7 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, 35);
        grad.addColorStop(0, 'rgba(10,0,30,' + a + ')');
        grad.addColorStop(1, 'rgba(80,0,160,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, 35, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(180,80,255,' + (a * 0.5) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, 35 + 14 * Math.sin(this._elapsed * 0.006), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Void Rift: crackling void zone with an execute chance per tick.
   */
  _doVoidRift(x, y, damage, duration, radius, executeChance) {
    damage = damage || 15;
    duration = duration || 4000;
    radius = radius || 180;
    executeChance = executeChance || 0.3;
    var game = window.game;
    var tickInterval = 500;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              if (Math.random() < executeChance && e.hp > 0) {
                e.takeDamage(e.maxHp * 0.15);
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.5 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius * 0.4);
        grad.addColorStop(0, 'rgba(120,40,200,' + (a * 0.4) + ')');
        grad.addColorStop(1, 'rgba(60,20,120,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * 0.4, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(170,80,255,' + (a * 0.6) + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * (0.3 + 0.2 * Math.sin(this._elapsed * 0.007)), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Gravity Crush: pull enemies together and crush low-HP ones.
   */
  _doGravityCrush(x, y, damage, radius, threshold) {
    damage = damage || 30;
    radius = radius || 180;
    threshold = threshold || 0.3;
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < radius) {
        e.takeDamage(damage);
        if (dist > 5) {
          var pull = 80 * (1 - dist / radius);
          e.x += (dx / dist) * pull;
          e.y += (dy / dist) * pull;
        }
        if (e.hp / e.maxHp <= threshold) {
          e.takeDamage(9999);
        }
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.implosion(x, y);
    window.game.addShake(3);
  }

  /**
   * Orbit Capture: spawn orbiting gravity orbs that damage enemies on contact.
   */
  _doOrbitCapture(damage, orbitRadius, orbitSpeed, maxOrbits) {
    damage = damage || 12;
    orbitRadius = orbitRadius || 160;
    orbitSpeed = orbitSpeed || 1.5;
    maxOrbits = maxOrbits || 4;
    var game = window.game;
    var player = this.player;
    var duration = 6000;
    for (var i = 0; i < maxOrbits; i++) {
      (function(idx) {
        var orb = {
          x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 4,
          _age: 0, _lifetime: duration / 1000, _angle: (idx / maxOrbits) * Math.PI * 2,
          _orbitRadius: orbitRadius, _damage: damage, _speed: orbitSpeed,
          update: function(dt) {
            this._age += dt;
            if (this._age >= this._lifetime) { game.removeEntity(this); return; }
            this._angle += dt * this._speed;
            if (game.player && game.player.active) {
              this.x = game.player.x + Math.cos(this._angle) * this._orbitRadius;
              this.y = game.player.y + Math.sin(this._angle) * this._orbitRadius;
            }
            var enemies = game.enemies;
            for (var j = 0; j < enemies.length; j++) {
              var e = enemies[j];
              if (!e.active) continue;
              var dx = e.x - this.x, dy = e.y - this.y;
              if (Math.sqrt(dx * dx + dy * dy) < 24) {
                e.takeDamage(this._damage);
              }
            }
          },
          draw: function(ctx) {
            var a = Math.max(0.3, 1 - this._age / this._lifetime);
            ctx.save(); ctx.globalAlpha = a;
            ctx.fillStyle = '#8844cc';
            ctx.beginPath(); ctx.arc(this.x, this.y, 8, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#ddaaff';
            ctx.beginPath(); ctx.arc(this.x, this.y, 4, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
          }
        };
        game.addEntity(orb);
      })(i);
    }
  }

  // ====================================================================
  //  TIME EFFECTS
  // ====================================================================

  /**
   * Time Freeze: freeze every enemy in a large radius + brief time slow.
   */
  _doTimeFreeze(duration, radius) {
    duration = duration || 2500;
    radius = radius || 450;
    var game = window.game;
    var player = this.player;
    var enemies = game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - player.x, dy = e.y - player.y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e.frozenTimer = Math.max(e.frozenTimer || 0, duration);
      }
    }
    // Brief global time slow for cinematic feel.
    // Save the pre-freeze scale and restore THAT value, not a hardcoded 1.0,
    // so other time-scale effects (hitstop, other slows) are not overwritten.
    var _preTimeFreezeScale = game.timeScale;
    game.timeScale = Math.min(game.timeScale, 0.5);
    setTimeout(function() {
      game.timeScale = _preTimeFreezeScale;
    }, Math.min(duration, 800));
    if (window.ParticleSystem) {
      window.ParticleSystem.nova(player.x, player.y, '#88ddff');
      window.ParticleSystem.screenFlash('#88ddff', 150);
    }
  }

  /**
   * Chronosphere: slow enemies, boost player speed, and reset one cooldown.
   */
  _doChronosphere(timeSlow, duration, speedBoost, cooldownReset) {
    timeSlow = timeSlow || 0.3;
    duration = duration || 5000;
    speedBoost = speedBoost || 1.5;
    var player = this.player;
    this._applyTempStatMod({ stat: 'speed', op: 'multiply', value: speedBoost }, duration);
    if (cooldownReset && this.activeCooldowns) {
      this.activeCooldowns.forEach(function(remaining, skillId, map) {
        if (remaining > 0) map.set(skillId, 1);
      });
    }
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      e.slowTimer = Math.max(e.slowTimer || 0, duration);
      e.slowAmount = Math.max(e.slowAmount || 0, timeSlow);
    }
    if (window.ParticleSystem) window.ParticleSystem.nova(player.x, player.y, '#ffcc00');
  }

  /**
   * Paradox: chance to reset all active cooldowns (double-cast potential).
   */
  _doParadox(doubleCastChance) {
    doubleCastChance = doubleCastChance || 0.3;
    if (!this.activeCooldowns) return;
    this.activeCooldowns.forEach(function(remaining, skillId, map) {
      if (remaining > 0 && Math.random() < doubleCastChance) {
        map.set(skillId, 1);
      }
    });
    if (window.ParticleSystem) {
      window.ParticleSystem.nova(this.player.x, this.player.y, '#44ddff');
      window.ParticleSystem.damageNumber(this.player.x, this.player.y - 30, '悖论!', '#44ddff');
    }
  }

  // ====================================================================
  //  WIND / TORNADO EFFECTS
  // ====================================================================

  /**
   * Tornado: traveling vortex that pulls and damages enemies.
   */
  _doTornado(x, y, damage, duration, radius, travelSpeed, pullForce) {
    damage = damage || 15;
    duration = duration || 5000;
    radius = radius || 80;
    travelSpeed = travelSpeed || 120;
    pullForce = pullForce || 100;
    var game = window.game;
    var player = this.player;
    var dirX = game.mouseX - player.x, dirY = game.mouseY - player.y;
    var dist = Math.sqrt(dirX * dirX + dirY * dirY) || 1;
    dirX /= dist; dirY /= dist;
    var tickInterval = 250;
    var entity = {
      x: player.x, y: player.y, radius: radius, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x += dirX * travelSpeed * dt;
        this.y += dirY * travelSpeed * dt;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            var ed = Math.sqrt(dx * dx + dy * dy);
            if (ed < this.radius * 2) {
              e.takeDamage(damage);
              if (ed > 5) {
                var pull = pullForce * (1 - ed / (this.radius * 2));
                e.x += (dx / ed) * pull * dt;
                e.y += (dy / ed) * pull * dt;
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = Math.max(0.2, 1 - this._elapsed / duration);
        ctx.save(); ctx.globalAlpha = a;
        ctx.strokeStyle = '#aaffcc';
        ctx.lineWidth = 2;
        for (var i = 0; i < 4; i++) {
          var ba = this._elapsed * 0.01 + (i / 4) * Math.PI * 2;
          var bx = this.x + Math.cos(ba) * this.radius;
          var by = this.y + Math.sin(ba) * this.radius;
          ctx.beginPath();
          ctx.moveTo(this.x, this.y);
          ctx.lineTo(bx, by);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(170,255,204,0.3)';
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Tempest: massive storm zone that pulls (vacuum) or pushes enemies.
   */
  _doTempest(x, y, damage, duration, radius, pushForce, vacuum) {
    damage = damage || 25;
    duration = duration || 5000;
    radius = radius || 400;
    pushForce = pushForce || 200;
    var game = window.game;
    var tickInterval = 300;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            var ed = Math.sqrt(dx * dx + dy * dy);
            if (ed < this.radius) {
              e.takeDamage(damage);
              if (ed > 5) {
                var dir = vacuum ? -1 : 1;
                var force = pushForce * (1 - ed / this.radius) * dir;
                e.x += (dx / ed) * force * dt;
                e.y += (dy / ed) * force * dt;
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.35 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.strokeStyle = 'rgba(170,255,204,' + a + ')';
        ctx.lineWidth = 2;
        for (var i = 0; i < 8; i++) {
          var ba = this._elapsed * 0.008 + (i / 8) * Math.PI * 2;
          var rr = this.radius * (0.3 + 0.7 * ((i % 3) / 3));
          var bx = this.x + Math.cos(ba) * rr;
          var by = this.y + Math.sin(ba) * rr;
          ctx.beginPath();
          ctx.moveTo(this.x, this.y);
          ctx.lineTo(bx, by);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(170,255,204,' + (a * 0.6) + ')';
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * 0.8, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Cyclone: player-centered wind shield that damages, pushes, and reflects bullets.
   */
  _doCyclone(x, y, damage, duration, radius, pushForce, bulletReflect) {
    damage = damage || 10;
    duration = duration || 6000;
    radius = radius || 150;
    pushForce = pushForce || 80;
    var player = this.player;
    if (bulletReflect) {
      player._reverseBulletsTimer = Math.max(player._reverseBulletsTimer || 0, duration);
      player._reverseBulletsRadius = Math.max(player._reverseBulletsRadius || 0, radius);
    }
    var game = window.game;
    var tickInterval = 300;
    var entity = {
      x: player.x, y: player.y, radius: radius, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) {
          game.removeEntity(this);
          return;
        }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            var ed = Math.sqrt(dx * dx + dy * dy);
            if (ed < this.radius) {
              e.takeDamage(damage);
              if (ed > 5) {
                var force = pushForce * (1 - ed / this.radius);
                e.x += (dx / ed) * force * dt;
                e.y += (dy / ed) * force * dt;
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save(); ctx.globalAlpha = a;
        for (var i = 0; i < 6; i++) {
          var ba = this._elapsed * 0.01 + (i / 6) * Math.PI * 2;
          var bx = this.x + Math.cos(ba) * this.radius;
          var by = this.y + Math.sin(ba) * this.radius;
          ctx.strokeStyle = '#88ffaa';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(this.x, this.y);
          ctx.lineTo(bx, by);
          ctx.stroke();
        }
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Gust: a sudden burst of wind pushing enemies back and damaging them.
   */
  _doGust(x, y, damage, pushForce, radius) {
    damage = damage || 20;
    pushForce = pushForce || 150;
    radius = radius || 200;
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      var ed = Math.sqrt(dx * dx + dy * dy);
      if (ed < radius && ed > 5) {
        e.takeDamage(damage);
        e.x += (dx / ed) * pushForce;
        e.y += (dy / ed) * pushForce;
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.nova(x, y, '#88ffaa');
    window.game.addShake(2);
  }

  /**
   * Eagle Storm: storm of wind around the player damaging and pushing enemies.
   */
  _doEagleStorm(x, y, damage, duration, radius, pushForce) {
    damage = damage || 30;
    duration = duration || 4000;
    radius = radius || 180;
    pushForce = pushForce || 80;
    var game = window.game;
    var player = this.player;
    var tickInterval = 250;
    var entity = {
      x: player.x, y: player.y, radius: radius, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            var ed = Math.sqrt(dx * dx + dy * dy);
            if (ed < this.radius) {
              e.takeDamage(damage);
              if (ed > 5) {
                var force = pushForce * (1 - ed / this.radius);
                e.x += (dx / ed) * force * dt;
                e.y += (dy / ed) * force * dt;
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save(); ctx.globalAlpha = a;
        for (var i = 0; i < 5; i++) {
          var ba = this._elapsed * 0.012 + (i / 5) * Math.PI * 2;
          var bx = this.x + Math.cos(ba) * this.radius;
          var by = this.y + Math.sin(ba) * this.radius;
          ctx.strokeStyle = '#bbffcc';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(this.x, this.y);
          ctx.lineTo(bx, by);
          ctx.stroke();
        }
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Sirocco: hot desert wind zone that damages and pushes enemies.
   */
  _doSirocco(x, y, damage, duration, radius, pushForce) {
    damage = damage || 40;
    duration = duration || 4000;
    radius = radius || 250;
    pushForce = pushForce || 100;
    var game = window.game;
    var tickInterval = 400;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            var ed = Math.sqrt(dx * dx + dy * dy);
            if (ed < this.radius) {
              e.takeDamage(damage);
              if (ed > 5) {
                var force = pushForce * (1 - ed / this.radius);
                e.x += (dx / ed) * force * dt;
                e.y += (dy / ed) * force * dt;
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.fillStyle = 'rgba(255,180,80,' + (a * 0.2) + ')';
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,200,110,' + (a * 0.6) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * (0.4 + 0.6 * Math.sin(this._elapsed * 0.004)), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Dust Devil: swirling dust zone that damages and slows enemies.
   */
  _doDustDevil(x, y, damage, duration, radius, slowAmount) {
    damage = damage || 15;
    duration = duration || 3000;
    radius = radius || 150;
    slowAmount = slowAmount || 0.3;
    var game = window.game;
    var tickInterval = 400;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              e.slowTimer = Math.max(e.slowTimer || 0, 500);
              e.slowAmount = Math.max(e.slowAmount || 0, slowAmount);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save(); ctx.globalAlpha = a;
        ctx.fillStyle = 'rgba(190,150,90,' + (a * 0.3) + ')';
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * 0.6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(200,160,100,' + (a * 0.6) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * (0.4 + 0.3 * Math.sin(this._elapsed * 0.006)), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Sandstorm: blinding sand zone with a chance to blind enemies each tick.
   */
  _doSandstorm(x, y, damage, duration, radius, blindChance) {
    damage = damage || 20;
    duration = duration || 5000;
    radius = radius || 280;
    blindChance = blindChance || 0.3;
    var game = window.game;
    var tickInterval = 500;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              if (Math.random() < blindChance) {
                e._blindTimer = Math.max(e._blindTimer || 0, 1500);
                e._blindAmount = Math.max(e._blindAmount || 0, 0.5);
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.fillStyle = 'rgba(220,180,100,' + (a * 0.25) + ')';
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(230,190,110,' + (a * 0.5) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * 0.7, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Steam Cloud: scalding steam cloud that damages and slows.
   */
  _doSteamCloud(x, y, damage, duration, radius, slowAmount) {
    damage = damage || 10;
    duration = duration || 3000;
    radius = radius || 120;
    slowAmount = slowAmount || 0.3;
    var game = window.game;
    var tickInterval = 400;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              e.slowTimer = Math.max(e.slowTimer || 0, 500);
              e.slowAmount = Math.max(e.slowAmount || 0, slowAmount);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.fillStyle = 'rgba(220,220,230,' + (a * 0.3) + ')';
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(240,240,250,' + (a * 0.5) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * 0.6, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  // ====================================================================
  //  OCEAN / WATER EFFECTS
  // ====================================================================

  /**
   * Tsunami: massive wave that damages, pushes, and slows everything.
   */
  _doTsunami(x, y, damage, radius, pushForce, slowAmount) {
    damage = damage || 60;
    radius = radius || 400;
    pushForce = pushForce || 300;
    slowAmount = slowAmount || 0.4;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      var ed = Math.sqrt(dx * dx + dy * dy);
      if (ed < radius && ed > 5) {
        e.x += (dx / ed) * pushForce;
        e.y += (dy / ed) * pushForce;
        e.slowTimer = Math.max(e.slowTimer || 0, 2500);
        e.slowAmount = Math.max(e.slowAmount || 0, slowAmount);
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.nova(x, y, '#44aaff');
    window.game.addShake(6);
  }

  /**
   * Deluge: rushing water burst that pushes and slows.
   */
  _doDeluge(x, y, damage, radius, pushForce, slowAmount) {
    damage = damage || 40;
    radius = radius || 300;
    pushForce = pushForce || 150;
    slowAmount = slowAmount || 0.3;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      var ed = Math.sqrt(dx * dx + dy * dy);
      if (ed < radius && ed > 5) {
        e.x += (dx / ed) * pushForce;
        e.y += (dy / ed) * pushForce;
        e.slowTimer = Math.max(e.slowTimer || 0, 1500);
        e.slowAmount = Math.max(e.slowAmount || 0, slowAmount);
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.nova(x, y, '#66ccff');
    window.game.addShake(4);
  }

  /**
   * Whirlpool: water vortex that pulls enemies in and damages them.
   */
  _doWhirlpool(x, y, damage, duration, radius, pullForce) {
    damage = damage || 15;
    duration = duration || 4000;
    radius = radius || 150;
    pullForce = pullForce || 100;
    var game = window.game;
    var tickInterval = 300;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            var ed = Math.sqrt(dx * dx + dy * dy);
            if (ed < this.radius) {
              e.takeDamage(damage);
              if (ed > 5) {
                var pull = pullForce * (1 - ed / this.radius);
                e.x += (dx / ed) * pull * dt;
                e.y += (dy / ed) * pull * dt;
              }
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.5 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.strokeStyle = 'rgba(80,180,255,' + a + ')';
        ctx.lineWidth = 2;
        for (var i = 0; i < 5; i++) {
          var ba = this._elapsed * 0.01 + (i / 5) * Math.PI * 2;
          var rr = this.radius * (0.2 + 0.8 * ((i % 2) / 2));
          var bx = this.x + Math.cos(ba) * rr;
          var by = this.y + Math.sin(ba) * rr;
          ctx.beginPath();
          ctx.moveTo(this.x, this.y);
          ctx.lineTo(bx, by);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(80,180,255,0.15)';
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Geyser: eruption of steam pushing enemies upward.
   */
  _doGeyser(x, y, damage, radius, pushForce) {
    damage = damage || 50;
    radius = radius || 150;
    pushForce = pushForce || 150;
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      var ed = Math.sqrt(dx * dx + dy * dy);
      if (ed < radius) {
        e.takeDamage(damage);
        if (ed > 5) {
          e.x += (dx / ed) * pushForce * 0.3;
          e.y -= pushForce;
        }
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 16, speed: 250, life: 600,
        colors: ['#ffffff', '#ddeeff', '#aaccff'], size: 4, gravity: -60
      });
    }
    window.game.addShake(3);
  }

  // ====================================================================
  //  NATURE / FOREST / VINE EFFECTS
  // ====================================================================

  /**
   * Bloom: healing aura that also boosts regeneration.
   */
  _doBloom(healAmount, duration, radius, regenBoost) {
    healAmount = healAmount || 50;
    duration = duration || 6000;
    radius = radius || 250;
    regenBoost = regenBoost || 0.01;
    var player = this.player;
    player.heal(healAmount);
    this._applyTempStatMod({ stat: 'hpRegen', op: 'add', value: regenBoost }, duration);
    var game = window.game;
    var entity = {
      x: player.x, y: player.y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0, _tickInterval: 500,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= this._tickInterval) {
          this._tickTimer -= this._tickInterval;
          player.heal(Math.max(1, Math.floor(regenBoost * 10)));
          if (window.ParticleSystem) window.ParticleSystem.healEffect(player.x, player.y);
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(120,255,120,' + (a * 0.4) + ')');
        grad.addColorStop(0.5, 'rgba(80,200,80,' + (a * 0.2) + ')');
        grad.addColorStop(1, 'rgba(40,150,40,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(180,255,160,' + (a * 0.6) + ')';
        ctx.lineWidth = 2;
        for (var i = 0; i < 6; i++) {
          var ba = (i / 6) * Math.PI * 2;
          var bx = this.x + Math.cos(ba) * 18;
          var by = this.y + Math.sin(ba) * 18;
          ctx.beginPath(); ctx.arc(bx, by, 6, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Thorn Strike: counter thorns that damage all nearby enemies.
   */
  _doThornStrike(x, y, damage, radius) {
    damage = damage || 25;
    radius = radius || 100;
    this._doShockwave(x, y, damage, radius);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 12, speed: 160, life: 400,
        colors: ['#88cc44', '#aaff66', '#66aa22'], size: 3, gravity: -20
      });
    }
  }

  /**
   * Bramble: thorny burst that damages enemies and returns healing.
   */
  _doBramble(x, y, damage, radius, thornReturn) {
    damage = damage || 20;
    radius = radius || 120;
    thornReturn = thornReturn || 0.2;
    this._doShockwave(x, y, damage, radius);
    var healed = Math.floor(damage * thornReturn);
    if (healed > 0 && this.player) this.player.heal(healed);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 10, speed: 140, life: 350,
        colors: ['#66aa22', '#88cc44', '#bbff88'], size: 3, gravity: -25
      });
    }
  }

  /**
   * Vine Root: entangling roots that root enemies in place.
   */
  _doVineRoot(x, y, duration, radius, slowAmount) {
    duration = duration || 3000;
    radius = radius || 180;
    slowAmount = slowAmount || 0.6;
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e.frozenTimer = Math.max(e.frozenTimer || 0, duration);
        e.slowTimer = Math.max(e.slowTimer || 0, duration);
        e.slowAmount = Math.max(e.slowAmount || 0, slowAmount);
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 16, speed: 80, life: 500,
        colors: ['#44aa33', '#66cc44', '#88dd66'], size: 3, gravity: -10
      });
    }
  }

  /**
   * Entangle: root zone that also deals damage per second.
   */
  _doEntangle(x, y, duration, radius, slowAmount, damagePerSec) {
    duration = duration || 3000;
    radius = radius || 200;
    slowAmount = slowAmount || 0.5;
    damagePerSec = damagePerSec || 10;
    var game = window.game;
    var tickInterval = 500;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damagePerSec * tickInterval / 1000);
              e.frozenTimer = Math.max(e.frozenTimer || 0, tickInterval + 50);
              e.slowTimer = Math.max(e.slowTimer || 0, tickInterval + 50);
              e.slowAmount = Math.max(e.slowAmount || 0, slowAmount);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.fillStyle = 'rgba(60,160,50,' + (a * 0.25) + ')';
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(80,200,60,' + (a * 0.6) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * 0.6, 0, Math.PI * 2); ctx.stroke();
        for (var i = 0; i < 5; i++) {
          var ba = this._elapsed * 0.003 + (i / 5) * Math.PI * 2;
          var rr = this.radius * (0.3 + 0.7 * ((i % 3) / 3));
          var bx = this.x + Math.cos(ba) * rr;
          var by = this.y + Math.sin(ba) * rr;
          ctx.beginPath(); ctx.arc(bx, by, 4, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Web Trap: sticky web that heavily slows enemies inside.
   */
  _doWebTrap(x, y, radius, duration, slowAmount) {
    radius = radius || 180;
    duration = duration || 5000;
    slowAmount = slowAmount || 0.5;
    var game = window.game;
    var tickInterval = 400;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.slowTimer = Math.max(e.slowTimer || 0, 500);
              e.slowAmount = Math.max(e.slowAmount || 0, slowAmount);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.45 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.strokeStyle = 'rgba(220,220,240,' + a + ')';
        ctx.lineWidth = 1;
        for (var i = 0; i < 6; i++) {
          var ba = (i / 6) * Math.PI * 2;
          var bx = this.x + Math.cos(ba) * this.radius;
          var by = this.y + Math.sin(ba) * this.radius;
          ctx.beginPath(); ctx.moveTo(this.x, this.y); ctx.lineTo(bx, by); ctx.stroke();
        }
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * 0.6, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Cocoon: wrap the attacker in silk, rooting them.
   */
  _doCocoon(duration, slowAmount) {
    duration = duration || 2000;
    slowAmount = slowAmount || 0.6;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    nearest.frozenTimer = Math.max(nearest.frozenTimer || 0, duration);
    nearest.slowTimer = Math.max(nearest.slowTimer || 0, duration);
    nearest.slowAmount = Math.max(nearest.slowAmount || 0, slowAmount);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(nearest.x, nearest.y, {
        count: 12, speed: 60, life: 500,
        colors: ['#ffffff', '#e0e0ee', '#c0c0d0'], size: 2.5, gravity: 10
      });
    }
  }

  /**
   * Venom Bite: single-target poison bite.
   */
  _doVenomBite(damage, poisonDamage, poisonDuration) {
    damage = damage || 20;
    poisonDamage = poisonDamage || 10;
    poisonDuration = poisonDuration || 4000;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    nearest.takeDamage(damage);
    nearest.poisonTimer = Math.max(nearest.poisonTimer || 0, poisonDuration);
    nearest.poisonDamage = Math.max(nearest.poisonDamage || 0, poisonDamage);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(nearest.x, nearest.y, {
        count: 10, speed: 80, life: 400,
        colors: ['#88cc44', '#55cc44', '#aaff66'], size: 2.5, gravity: -20
      });
    }
  }

  /**
   * Poison Blade: coated dagger strike with poison.
   */
  _doPoisonBlade(damage, poisonDamage, poisonDuration) {
    damage = damage || 10;
    poisonDamage = poisonDamage || 5;
    poisonDuration = poisonDuration || 3000;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    nearest.takeDamage(damage);
    nearest.poisonTimer = Math.max(nearest.poisonTimer || 0, poisonDuration);
    nearest.poisonDamage = Math.max(nearest.poisonDamage || 0, poisonDamage);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(nearest.x, nearest.y, {
        count: 8, speed: 100, life: 350,
        colors: ['#aaff66', '#88cc44', '#66aa22'], size: 2.5, gravity: -25
      });
    }
  }

  /**
   * Permfrost: deep frost that freezes and deals bonus frost damage.
   */
  _doPermfrost(freezeDuration, frostDamage) {
    freezeDuration = freezeDuration || 1500;
    frostDamage = frostDamage || 20;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    nearest.frozenTimer = Math.max(nearest.frozenTimer || 0, freezeDuration);
    nearest.takeDamage(frostDamage);
    if (window.ParticleSystem) window.ParticleSystem.nova(nearest.x, nearest.y, '#88ddff');
  }

  /**
   * Glacier Break: ice nova that freezes enemies.
   */
  _doGlacierBreak(x, y, damage, radius, freezeDuration) {
    damage = damage || 80;
    radius = radius || 250;
    freezeDuration = freezeDuration || 2000;
    this._doFrostNova(x, y, damage, radius, freezeDuration);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e._vulnerableTimer = Math.max(e._vulnerableTimer || 0, 1500);
        e._vulnerableMult = Math.max(e._vulnerableMult || 0, 1.5);
      }
    }
  }

  // ====================================================================
  //  EXPLOSIVE / VOLCANO / EARTH EFFECTS
  // ====================================================================

  /**
   * Big Bang: cataclysmic explosion with chain detonation bonus.
   */
  _doBigBang(x, y, damage, radius, chainExplosionBonus) {
    damage = damage || 120;
    radius = radius || 300;
    chainExplosionBonus = chainExplosionBonus || 0.3;
    this._doShockwave(x, y, damage, radius);
    if (chainExplosionBonus > 0) {
      var enemies = window.game.enemies;
      var chainTargets = [];
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        if (!e.active) continue;
        var dx = e.x - x, dy = e.y - y;
        if (Math.sqrt(dx * dx + dy * dy) < radius) chainTargets.push(e);
      }
      if (chainTargets.length > 0) {
        var target = chainTargets[Math.floor(Math.random() * chainTargets.length)];
        target.takeDamage(Math.floor(damage * chainExplosionBonus));
        if (window.ParticleSystem) window.ParticleSystem.explosion(target.x, target.y, 'small');
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.layeredExplosion(x, y, 'big');
      window.ParticleSystem.screenFlash('#ffffff', 300);
    }
    window.game.addShake(10);
  }

  /**
   * Volcano: erupting zone dealing damage in bursts.
   */
  _doVolcano(x, y, damage, radius, duration, tickRate) {
    damage = damage || 60;
    radius = radius || 280;
    duration = duration || 3000;
    tickRate = tickRate || 500;
    var game = window.game;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickRate) {
          this._tickTimer -= tickRate;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              e.burnTimer = Math.max(e.burnTimer || 0, 1500);
              e.burnDamage = Math.max(e.burnDamage || 0, 8);
            }
          }
          if (window.ParticleSystem) {
            window.ParticleSystem.spawn(this.x + (Math.random() - 0.5) * this.radius, this.y, {
              count: 6, speed: 220, life: 500,
              colors: ['#ff4400', '#ff8800', '#ffcc00'], size: 4, gravity: -40
            });
          }
          game.addShake(3);
        }
      },
      draw: function(ctx) {
        var a = 0.45 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(255,80,20,' + (a * 0.4) + ')');
        grad.addColorStop(0.5, 'rgba(220,50,10,' + (a * 0.2) + ')');
        grad.addColorStop(1, 'rgba(180,30,10,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,140,50,' + (a * 0.6) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * (0.4 + 0.6 * Math.sin(this._elapsed * 0.005)), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Magma Splash: on-kill magma eruption with burn.
   */
  _doMagmaSplash(x, y, damage, radius, burnDuration) {
    damage = damage || 25;
    radius = radius || 100;
    burnDuration = burnDuration || 2000;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e.burnTimer = Math.max(e.burnTimer || 0, burnDuration);
        e.burnDamage = Math.max(e.burnDamage || 0, 6);
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 12, speed: 160, life: 400,
        colors: ['#ff4400', '#ff8800', '#ffcc00'], size: 3.5, gravity: -30
      });
    }
  }

  /**
   * Landslide: crushing rocks that damage, stun, and knock back.
   */
  _doLandslide(x, y, damage, radius, stunDuration, knockback) {
    damage = damage || 80;
    radius = radius || 300;
    stunDuration = stunDuration || 1000;
    knockback = knockback || 200;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      var ed = Math.sqrt(dx * dx + dy * dy);
      if (ed < radius && ed > 5) {
        e._paralyzeTimer = Math.max(e._paralyzeTimer || 0, stunDuration);
        e.x += (dx / ed) * knockback;
        e.y += (dy / ed) * knockback;
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 16, speed: 180, life: 500,
        colors: ['#bb9966', '#ccaa77', '#997744'], size: 4, gravity: 80
      });
    }
    window.game.addShake(6);
  }

  /**
   * Megaton Slam: massive earth-cracking slam.
   */
  _doMegatonSlam(x, y, damage, radius, stunDuration) {
    damage = damage || 150;
    radius = radius || 250;
    stunDuration = stunDuration || 1500;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e._paralyzeTimer = Math.max(e._paralyzeTimer || 0, stunDuration);
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.layeredExplosion(x, y, 'big');
      window.ParticleSystem.screenFlash('#ffaa44', 250);
    }
    window.game.addShake(12);
  }

  /**
   * Maul: bear swipe damaging and stunning enemies.
   */
  _doMaul(x, y, damage, radius, stunDuration) {
    damage = damage || 100;
    radius = radius || 120;
    stunDuration = stunDuration || 1200;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e._paralyzeTimer = Math.max(e._paralyzeTimer || 0, stunDuration);
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 12, speed: 150, life: 400,
        colors: ['#ccaa88', '#bb9966', '#a08050'], size: 4, gravity: 60
      });
    }
    window.game.addShake(5);
  }

  /**
   * Impale: skewer the nearest enemy, stunning them.
   */
  _doImpale(damage, stunDuration) {
    damage = damage || 40;
    stunDuration = stunDuration || 1000;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    nearest.takeDamage(damage);
    nearest._paralyzeTimer = Math.max(nearest._paralyzeTimer || 0, stunDuration);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(nearest.x, nearest.y, {
        count: 8, speed: 100, life: 300,
        colors: ['#ddccaa', '#ffffff', '#ccaa88'], size: 3, gravity: -20
      });
      window.ParticleSystem.damageNumber(nearest.x, nearest.y - 20, damage, '#ddccaa');
    }
  }

  /**
   * Cleave Explosion: brutal cleave that explodes nearby enemies.
   */
  _doCleaveExplosion(x, y, damage, radius) {
    damage = damage || 40;
    radius = radius || 120;
    this._doShockwave(x, y, damage, radius);
    if (window.ParticleSystem) window.ParticleSystem.explosion(x, y, 'small');
  }

  // ====================================================================
  //  LIGHT / CRYSTAL / BEAM EFFECTS
  // ====================================================================

  /**
   * Flash: blinding burst of light damaging and blinding enemies.
   */
  _doFlash(x, y, damage, radius, blindDuration) {
    damage = damage || 30;
    radius = radius || 120;
    blindDuration = blindDuration || 1500;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e._blindTimer = Math.max(e._blindTimer || 0, blindDuration);
        e._blindAmount = Math.max(e._blindAmount || 0, 0.5);
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.screenFlash('#ffffff', 200);
  }

  /**
   * Solar Beam: persistent beam of scorching light.
   */
  _doSolarBeam(x, y, damage, duration, beamWidth, tickRate) {
    damage = damage || 15;
    duration = duration || 3000;
    beamWidth = beamWidth || 40;
    tickRate = tickRate || 200;
    var game = window.game;
    var player = this.player;
    var beam = {
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _tickTimer: 0, _tickRate: tickRate,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= this._tickRate) {
          this._tickTimer -= this._tickRate;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            if (Math.abs(e.x - this.x) < beamWidth && e.y > this.y - 800 && e.y < this.y) {
              e.takeDamage(damage);
              e.burnTimer = Math.max(e.burnTimer || 0, 800);
              e.burnDamage = Math.max(e.burnDamage || 0, 4);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = Math.max(0.3, 1 - this._elapsed / duration);
        ctx.save();
        ctx.globalAlpha = a * 0.7;
        var grad = ctx.createLinearGradient(this.x, this.y, this.x, this.y - 800);
        grad.addColorStop(0, 'rgba(255,255,220,0.9)');
        grad.addColorStop(0.3, 'rgba(255,240,140,0.5)');
        grad.addColorStop(1, 'rgba(255,220,80,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(this.x - beamWidth / 2, this.y - 800, beamWidth, 800);
        ctx.strokeStyle = 'rgba(255,255,255,' + (a * 0.8) + ')';
        ctx.lineWidth = 1;
        ctx.strokeRect(this.x - beamWidth / 2, this.y - 800, beamWidth, 800);
        ctx.restore();
      }
    };
    game.addEntity(beam);
  }

  /**
   * Prism Beam: crystal beam that splits into several bolts.
   */
  _doPrismBeam(x, y, damage, duration, splitCount) {
    damage = damage || 40;
    duration = duration || 3000;
    splitCount = splitCount || 3;
    var player = this.player;
    var angle = this._getForwardAngle(0);
    if (window.BulletPatterns) {
      for (var i = 0; i < splitCount; i++) {
        var a = angle - 0.3 + (i / Math.max(1, splitCount - 1)) * 0.6;
        window.BulletPatterns.homing(
          player.x + Math.cos(a) * 20,
          player.y + Math.sin(a) * 20,
          550, damage, '#88eeff', '#55ccff', null, 0.02
        );
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.screenFlash('#88eeff', 100);
  }

  /**
   * Railgun: hyper-velocity piercing shot.
   */
  _doRailgun(damage, pierceCount, range) {
    damage = damage || 120;
    pierceCount = pierceCount || 5;
    range = range || 500;
    var player = this.player;
    var angle = this._getForwardAngle(0);
    if (window.Bullet) {
      var b = new window.Bullet({
        x: player.x, y: player.y,
        vx: Math.cos(angle) * 1200, vy: Math.sin(angle) * 1200,
        damage: damage, speed: 1200, size: 4,
        color: '#aaddff', trailColor: '#6699cc',
        category: 'playerBullet', lifetime: range / 1200,
        pierceCount: pierceCount
      });
      window.game.addEntity(b);
    }
    if (window.ParticleSystem) window.ParticleSystem.screenFlash('#aaddff', 100);
  }

  /**
   * Shard Spray: crystal shards launched in a spread.
   */
  _doShardSpray(x, y, damage, count, spreadAngle) {
    damage = damage || 15;
    count = count || 3;
    spreadAngle = spreadAngle || 60;
    var player = this.player;
    var baseAngle = this._getForwardAngle(0);
    var halfSpread = (spreadAngle * Math.PI / 180) / 2;
    if (window.BulletPatterns) {
      for (var i = 0; i < count; i++) {
        var a = baseAngle - halfSpread + (count === 1 ? 0 : (i / (count - 1)) * halfSpread * 2);
        window.BulletPatterns.homing(
          player.x, player.y,
          500, damage, '#aaeeff', '#77ccff', null, 0
        );
      }
    }
  }

  /**
   * Splinter: glass shards bursting in a wide spread.
   */
  _doSplinter(x, y, damage, count, spreadAngle) {
    damage = damage || 20;
    count = count || 4;
    spreadAngle = spreadAngle || 90;
    var player = this.player;
    var baseAngle = this._getForwardAngle(0);
    var halfSpread = (spreadAngle * Math.PI / 180) / 2;
    if (window.BulletPatterns) {
      for (var i = 0; i < count; i++) {
        var a = baseAngle - halfSpread + (count === 1 ? 0 : (i / (count - 1)) * halfSpread * 2);
        window.BulletPatterns.homing(
          player.x, player.y,
          480, damage, '#ccffee', '#88ddcc', null, 0
        );
      }
    }
  }

  /**
   * Mirror Blade: spinning mirror shards around the player.
   */
  _doMirrorBlade(x, y, damage, duration, radius, tickRate) {
    damage = damage || 35;
    duration = duration || 3000;
    radius = radius || 150;
    tickRate = tickRate || 200;
    this._doBladeStorm(x, y, damage, duration, radius, tickRate, true);
    this.player._reverseBulletsTimer = Math.max(this.player._reverseBulletsTimer || 0, duration);
    this.player._reverseBulletsRadius = Math.max(this.player._reverseBulletsRadius || 0, radius);
  }

  // ====================================================================
  //  ARCHERY / ARROW / STAR EFFECTS
  // ====================================================================

  /**
   * Arrow Rain: arrows fall from above onto an area.
   */
  _doArrowRain(x, y, damage, count, radius) {
    damage = damage || 15;
    count = count || 8;
    radius = radius || 180;
    var game = window.game;
    for (var i = 0; i < count; i++) {
      (function(idx) {
        setTimeout(function() {
          var ax = x - radius / 2 + Math.random() * radius;
          var ay = y - radius / 2 + Math.random() * radius;
          if (window.Bullet) {
            var b = new window.Bullet({
              x: ax, y: ay - 200, vx: 0, vy: 600,
              damage: damage, speed: 600, size: 3,
              color: '#ddaa66', trailColor: '#cc8844',
              category: 'playerBullet', lifetime: 1.5
            });
            game.addEntity(b);
          }
        }, idx * 120);
      })(i);
    }
  }

  /**
   * Arrow Volley: quick arrow spread from the player.
   */
  _doArrowVolley(x, y, damage, count, spreadAngle) {
    damage = damage || 20;
    count = count || 5;
    spreadAngle = spreadAngle || 30;
    var player = this.player;
    var baseAngle = this._getForwardAngle(0);
    var halfSpread = (spreadAngle * Math.PI / 180) / 2;
    if (window.BulletPatterns) {
      for (var i = 0; i < count; i++) {
        var a = baseAngle - halfSpread + (count === 1 ? 0 : (i / (count - 1)) * halfSpread * 2);
        window.BulletPatterns.homing(
          player.x, player.y,
          520, damage, '#eecc88', '#ddaa66', null, 0
        );
      }
    }
  }

  /**
   * Bow Barrage: sustained arrow volley over a duration.
   */
  _doBowBarrage(damage, count, duration, spreadAngle) {
    damage = damage || 25;
    count = count || 12;
    duration = duration || 2000;
    spreadAngle = spreadAngle || 45;
    var player = this.player;
    var interval = duration / count;
    var fired = 0;
    var baseAngle = -Math.PI / 2;
    var halfSpread = (spreadAngle * Math.PI / 180) / 2;
    function fireOne() {
      if (fired >= count) return;
      fired++;
      var angle = baseAngle - halfSpread + Math.random() * halfSpread * 2;
      if (window.BulletPatterns) {
        window.BulletPatterns.homing(
          player.x, player.y,
          500, damage, '#eecc88', '#ddaa66', null, 0
        );
      }
      setTimeout(fireOne, interval);
    }
    fireOne();
  }

  /**
   * Star Shower: stars rain down dealing damage.
   */
  _doStarShower(x, y, damage, count, duration, radius) {
    damage = damage || 40;
    count = count || 8;
    duration = duration || 3000;
    radius = radius || 250;
    var game = window.game;
    var interval = duration / count;
    for (var i = 0; i < count; i++) {
      (function(idx) {
        setTimeout(function() {
          var sx = x - radius / 2 + Math.random() * radius;
          var sy = y - radius / 2 + Math.random() * radius - 50;
          if (window.Bullet) {
            var b = new window.Bullet({
              x: sx, y: sy, vx: 0, vy: 500,
              damage: damage, speed: 500, size: 4,
              color: '#ffdd66', trailColor: '#ffcc33',
              category: 'playerBullet', lifetime: 1.2,
              explosionRadius: 40
            });
            game.addEntity(b);
          }
        }, idx * interval);
      })(i);
    }
  }

  /**
   * Fox Fire: homing fire orbs that seek enemies.
   */
  _doFoxFire(damage, count, homing) {
    damage = damage || 20;
    count = count || 3;
    homing = homing !== false;
    var player = this.player;
    if (window.BulletPatterns) {
      for (var i = 0; i < count; i++) {
        var angle = (i / count) * Math.PI * 2 - Math.PI / 2;
        window.BulletPatterns.homing(
          player.x + Math.cos(angle) * 15,
          player.y + Math.sin(angle) * 15,
          380, damage, '#ffaa44', '#ff8800',
          null, homing ? 0.05 : 0
        );
      }
    }
  }

  /**
   * Will-O-Wisp: ghostly homing wisps released over time.
   */
  _doWillOWisp(damage, count, duration, homing) {
    damage = damage || 15;
    count = count || 5;
    duration = duration || 5000;
    homing = homing !== false;
    var player = this.player;
    var interval = duration / count;
    for (var i = 0; i < count; i++) {
      (function(idx) {
        setTimeout(function() {
          if (window.BulletPatterns) {
            window.BulletPatterns.homing(
              player.x, player.y,
              350, damage, '#66ff88', '#33cc55',
              null, homing ? 0.06 : 0
            );
          }
        }, idx * interval);
      })(i);
    }
  }

  /**
   * Wolf Hunt: summon wolves that target low-HP enemies.
   */
  _doWolfHunt(damage, count, duration, targetLowHp) {
    damage = damage || 40;
    count = count || 3;
    duration = duration || 6000;
    this._doSummonWolves(this.player.x, this.player.y, damage, duration, count, 240);
    if (targetLowHp) {
      var enemies = window.game.enemies;
      var weakest = null, minHpPct = 1;
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        if (!e.active) continue;
        var pct = e.hp / e.maxHp;
        if (pct < minHpPct) { minHpPct = pct; weakest = e; }
      }
      if (weakest) {
        weakest._vulnerableTimer = Math.max(weakest._vulnerableTimer || 0, 3000);
        weakest._vulnerableMult = Math.max(weakest._vulnerableMult || 0, 1.3);
      }
    }
  }

  // ====================================================================
  //  SONIC / THUNDER EFFECTS
  // ====================================================================

  /**
   * Sonic Boom: massive sound blast that damages, pushes, and stuns.
   */
  _doSonicBoom(x, y, damage, duration, radius, pushForce, stunDuration) {
    damage = damage || 60;
    duration = duration || 5000;
    radius = radius || 350;
    pushForce = pushForce || 200;
    stunDuration = stunDuration || 2000;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      var ed = Math.sqrt(dx * dx + dy * dy);
      if (ed < radius && ed > 5) {
        e._paralyzeTimer = Math.max(e._paralyzeTimer || 0, stunDuration);
        e.x += (dx / ed) * pushForce;
        e.y += (dy / ed) * pushForce;
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.screenFlash('#cc88ff', 200);
    window.game.addShake(8);
  }

  /**
   * Sonic Echo: echo waves that hit nearby enemies repeatedly.
   */
  _doSonicEcho(x, y, damage, radius, echoCount) {
    damage = damage || 20;
    radius = radius || 150;
    echoCount = echoCount || 2;
    var self = this;
    var game = window.game;
    for (var i = 0; i < echoCount; i++) {
      (function(idx) {
        setTimeout(function() {
          self._doShockwave(x, y, damage, radius + idx * 40);
        }, idx * 200);
      })(i);
    }
    game.addShake(3);
  }

  /**
   * Sonic Resonance: persistent resonance zone stunning enemies.
   */
  _doSonicResonance(x, y, damage, duration, radius, stunDuration) {
    damage = damage || 35;
    duration = duration || 4000;
    radius = radius || 200;
    stunDuration = stunDuration || 1000;
    var game = window.game;
    var tickInterval = 400;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              e._paralyzeTimer = Math.max(e._paralyzeTimer || 0, stunDuration);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.45 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.strokeStyle = 'rgba(200,120,255,' + a + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * (0.5 + 0.5 * Math.sin(this._elapsed * 0.006)), 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * 0.3, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Thor Wrath: storm of lightning strikes hitting random enemies over time.
   */
  _doThorWrath(x, y, damage, duration, chainCount, radius, interval) {
    damage = damage || 80;
    duration = duration || 6000;
    chainCount = chainCount || 10;
    radius = radius || 400;
    interval = interval || 300;
    var game = window.game;
    var player = this.player;
    var entity = {
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= interval) {
          this._tickTimer -= interval;
          var enemies = game.enemies;
          var validTargets = [];
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < radius) validTargets.push(e);
          }
          if (validTargets.length === 0) return;
          var target = validTargets[Math.floor(Math.random() * validTargets.length)];
          target.takeDamage(damage);
          if (window.ParticleSystem) {
            window.ParticleSystem.lightning(this.x, this.y, target.x, target.y, '#ffff88');
          }
          game.addShake(3);
        }
      },
      draw: function(ctx) {
        var a = 0.5 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,100,' + a + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(this.x, this.y, radius * 0.4, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Thunder Storm: multiple lightning strikes over an area.
   */
  _doThunderStorm(x, y, damage, count, duration, radius) {
    damage = damage || 50;
    count = count || 8;
    duration = duration || 4000;
    radius = radius || 350;
    var game = window.game;
    var interval = duration / count;
    for (var i = 0; i < count; i++) {
      (function(idx) {
        setTimeout(function() {
          var tx = x - radius / 2 + Math.random() * radius;
          var ty = y - radius / 2 + Math.random() * radius;
          var enemies = game.enemies;
          var nearest = null, nd = Infinity;
          for (var j = 0; j < enemies.length; j++) {
            var e = enemies[j];
            if (!e.active) continue;
            var dx = e.x - tx, dy = e.y - ty;
            var d = dx * dx + dy * dy;
            if (d < nd) { nd = d; nearest = e; }
          }
          if (nearest) {
            nearest.takeDamage(damage);
            if (window.ParticleSystem) {
              window.ParticleSystem.lightning(tx, ty, nearest.x, nearest.y, '#ffff88');
            }
          }
          game.addShake(2);
        }, idx * interval);
      })(i);
    }
  }

  // ====================================================================
  //  SUMMON / MINION EFFECTS
  // ====================================================================

  /**
   * Summon Skeleton: raise undead skeletons that fight for you.
   */
  _doSummonSkeleton(count, duration, damage) {
    count = count || 2;
    duration = duration || 8000;
    damage = damage || 15;
    this._doSummonWolves(this.player.x, this.player.y, damage, duration, count, 160);
    // Skeleton tint: mark spawn location
    if (window.ParticleSystem) {
      window.ParticleSystem.nova(this.player.x, this.player.y, '#ccccff');
    }
  }

  /**
   * Summon Serpent: summon a poison-aura serpent minion.
   */
  _doSummonSerpent(damage, duration, radius, poisonAura) {
    damage = damage || 25;
    duration = duration || 6000;
    radius = radius || 120;
    var game = window.game;
    var player = this.player;
    var serpent = {
      x: player.x, y: player.y + 30, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _lifetime: duration / 1000, _damage: damage,
      _target: null, _attackTimer: 0, _attackRate: 500, _speed: 180,
      _radius: radius,
      update: function(dt) {
        this._elapsed += dt;
        if (this._elapsed >= this._lifetime) { game.removeEntity(this); return; }
        var enemies = game.enemies;
        var nearest = null, nd = Infinity;
        for (var j = 0; j < enemies.length; j++) {
          if (!enemies[j].active) continue;
          var dx = enemies[j].x - this.x, dy = enemies[j].y - this.y;
          var d = dx * dx + dy * dy;
          if (d < nd && d < 350 * 350) { nd = d; nearest = enemies[j]; }
        }
        if (nearest) {
          var dx = nearest.x - this.x, dy = nearest.y - this.y;
          var dist = Math.sqrt(dx * dx + dy * dy);
          if (dist > 20) {
            this.x += (dx / dist) * this._speed * dt;
            this.y += (dy / dist) * this._speed * dt;
          }
          this._attackTimer += dt * 1000;
          if (this._attackTimer >= this._attackRate && dist < 45) {
            this._attackTimer -= this._attackRate;
            nearest.takeDamage(this._damage);
          }
          // Poison aura
          if (poisonAura) {
            nearest.poisonTimer = Math.max(nearest.poisonTimer || 0, 2000);
            nearest.poisonDamage = Math.max(nearest.poisonDamage || 0, 6);
          }
        }
      },
      draw: function(ctx) {
        var a = Math.max(0.3, 1 - this._elapsed / this._lifetime);
        ctx.save(); ctx.globalAlpha = a;
        ctx.strokeStyle = '#66cc44';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this._radius * 0.4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#88dd66';
        ctx.beginPath();
        ctx.arc(this.x, this.y, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };
    game.addEntity(serpent);
  }

  /**
   * Deploy Robot: drop combat robots that auto-fire.
   */
  _doDeployRobot(count, duration, damage) {
    count = count || 2;
    duration = duration || 8000;
    damage = damage || 20;
    this._doSummonTurret(this.player.x, this.player.y, damage, duration, 400, count);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(this.player.x, this.player.y, {
        count: 10, speed: 120, life: 500,
        colors: ['#aabbcc', '#ccddee', '#8899aa'], size: 3, gravity: -30
      });
    }
  }

  /**
   * Mind Control: take control of a nearby enemy, making it fight for you.
   */
  _doMindControl(duration, radius, convertDamage) {
    duration = duration || 4000;
    radius = radius || 200;
    convertDamage = convertDamage || 1.5;
    var game = window.game;
    var player = this.player;
    var enemies = game.enemies;
    var target = null, nd = Infinity;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - player.x, dy = e.y - player.y;
      var d = dx * dx + dy * dy;
      if (d < nd && d < radius * radius) { nd = d; target = e; }
    }
    if (!target) return;
    // Charm minion: temp friendly entity that damages other enemies
    var minion = {
      x: target.x, y: target.y, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _lifetime: duration / 1000, _damage: Math.floor(convertDamage * 20),
      _target: null, _attackTimer: 0, _attackRate: 450, _speed: 200,
      update: function(dt) {
        this._elapsed += dt;
        if (this._elapsed >= this._lifetime) { game.removeEntity(this); return; }
        var enemies = game.enemies;
        var nearest = null, nnd = Infinity;
        for (var j = 0; j < enemies.length; j++) {
          var e = enemies[j];
          if (!e.active || e === target) continue;
          var dx = e.x - this.x, dy = e.y - this.y;
          var d = dx * dx + dy * dy;
          if (d < nnd && d < 400 * 400) { nnd = d; nearest = e; }
        }
        if (nearest) {
          var dx = nearest.x - this.x, dy = nearest.y - this.y;
          var dist = Math.sqrt(dx * dx + dy * dy);
          if (dist > 20) {
            this.x += (dx / dist) * this._speed * dt;
            this.y += (dy / dist) * this._speed * dt;
          }
          this._attackTimer += dt * 1000;
          if (this._attackTimer >= this._attackRate && dist < 45) {
            this._attackTimer -= this._attackRate;
            nearest.takeDamage(this._damage);
          }
        }
      },
      draw: function(ctx) {
        var a = Math.max(0.3, 1 - this._elapsed / this._lifetime);
        ctx.save(); ctx.globalAlpha = a;
        ctx.fillStyle = '#ff88cc';
        ctx.beginPath();
        ctx.moveTo(this.x + 8, this.y);
        ctx.lineTo(this.x - 5, this.y - 5);
        ctx.lineTo(this.x - 5, this.y + 5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#ff88cc';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(player.x, player.y);
        ctx.lineTo(this.x, this.y);
        ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(minion);
  }

  /**
   * Puppet Master: chance to charm enemies in radius to fight for you.
   */
  _doPuppetMaster(duration, convertChance, radius) {
    duration = duration || 4000;
    convertChance = convertChance || 0.5;
    radius = radius || 200;
    var game = window.game;
    var player = this.player;
    var enemies = game.enemies;
    var converted = 0;
    for (var i = 0; i < enemies.length && converted < 2; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - player.x, dy = e.y - player.y;
      if (Math.sqrt(dx * dx + dy * dy) > radius) continue;
      if (Math.random() >= convertChance) continue;
      converted++;
      // Charm: pause enemy and spawn a charmed minion that attacks others
      e._paralyzeTimer = Math.max(e._paralyzeTimer || 0, duration);
      e.frozenTimer = Math.max(e.frozenTimer || 0, duration);
      var minion = {
        x: e.x, y: e.y, active: true, category: 'particle', drawLayer: 4,
        _elapsed: 0, _lifetime: duration / 1000, _damage: 18,
        _attackTimer: 0, _attackRate: 500, _speed: 190,
        update: function(dt) {
          this._elapsed += dt;
          if (this._elapsed >= this._lifetime) { game.removeEntity(this); return; }
          var enemies = game.enemies;
          var nearest = null, nnd = Infinity;
          for (var j = 0; j < enemies.length; j++) {
            var e2 = enemies[j];
            if (!e2.active || e2 === e) continue;
            var dx = e2.x - this.x, dy = e2.y - this.y;
            var d = dx * dx + dy * dy;
            if (d < nnd && d < 400 * 400) { nnd = d; nearest = e2; }
          }
          if (nearest) {
            var dx = nearest.x - this.x, dy = nearest.y - this.y;
            var dist = Math.sqrt(dx * dx + dy * dy);
            if (dist > 20) {
              this.x += (dx / dist) * this._speed * dt;
              this.y += (dy / dist) * this._speed * dt;
            }
            this._attackTimer += dt * 1000;
            if (this._attackTimer >= this._attackRate && dist < 45) {
              this._attackTimer -= this._attackRate;
              nearest.takeDamage(this._damage);
            }
          }
        },
        draw: function(ctx) {
          var a = Math.max(0.3, 1 - this._elapsed / this._lifetime);
          ctx.save(); ctx.globalAlpha = a;
          ctx.fillStyle = '#ff66aa';
          ctx.beginPath(); ctx.arc(this.x, this.y, 7, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#ff66aa';
          ctx.beginPath();
          ctx.moveTo(player.x, player.y);
          ctx.lineTo(this.x, this.y);
          ctx.stroke();
          ctx.restore();
        }
      };
      game.addEntity(minion);
    }
    if (window.ParticleSystem) window.ParticleSystem.nova(player.x, player.y, '#ff88cc');
  }

  // ====================================================================
  //  DECOY / ILLUSION EFFECTS
  // ====================================================================

  /**
   * Create Decoy: spawn temporary decoys that distract and fire.
   */
  _doCreateDecoy(count, duration) {
    count = count || 1;
    duration = duration || 3000;
    this._doClone(count, duration);
  }

  /**
   * Hall of Mirrors: reflect damage and spawn mirror decoys.
   */
  _doHallOfMirrors(decoyCount, duration, decoyDamage) {
    decoyCount = decoyCount || 3;
    duration = duration || 5000;
    decoyDamage = decoyDamage || 0.5;
    this._doClone(decoyCount, duration);
    this.player._reverseBulletsTimer = Math.max(this.player._reverseBulletsTimer || 0, duration);
    this.player._reverseBulletsMult = Math.max(this.player._reverseBulletsMult || 0, decoyDamage);
    if (window.ParticleSystem) window.ParticleSystem.nova(this.player.x, this.player.y, '#88ddff');
  }

  /**
   * Kaleidoscope: spawn many decoys that also reflect bullets.
   */
  _doKaleidoscope(decoyCount, duration, reflectDamage, decoyDamage) {
    decoyCount = decoyCount || 5;
    duration = duration || 6000;
    reflectDamage = reflectDamage || 0.5;
    decoyDamage = decoyDamage || 0.6;
    this._doClone(decoyCount, duration);
    this.player._reverseBulletsTimer = Math.max(this.player._reverseBulletsTimer || 0, duration);
    this.player._reverseBulletsRadius = 200;
    this.player._reverseBulletsMult = Math.max(this.player._reverseBulletsMult || 0, reflectDamage);
    if (window.ParticleSystem) {
      window.ParticleSystem.nova(this.player.x, this.player.y, '#ff66ff');
      window.ParticleSystem.screenFlash('#ff66ff', 150);
    }
  }

  /**
   * Illusion Field: confuse enemies inside and spawn decoys.
   */
  _doIllusionField(duration, radius, confuseEnemies, decoyCount) {
    duration = duration || 5000;
    radius = radius || 200;
    decoyCount = decoyCount || 2;
    if (decoyCount > 0) this._doClone(decoyCount, duration);
    if (confuseEnemies) {
      var enemies = window.game.enemies;
      var player = this.player;
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        if (!e.active) continue;
        var dx = e.x - player.x, dy = e.y - player.y;
        if (Math.sqrt(dx * dx + dy * dy) < radius) {
          e._blindTimer = Math.max(e._blindTimer || 0, duration);
          e._blindAmount = Math.max(e._blindAmount || 0, 0.5);
        }
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.nova(this.player.x, this.player.y, '#aa88ff');
  }

  // ====================================================================
  //  AX / SPEAR / WHIP EFFECTS
  // ====================================================================

  /**
   * Ax Whirlwind: spin axes around the player damaging enemies.
   */
  _doAxWhirlwind(x, y, damage, duration, radius) {
    damage = damage || 30;
    duration = duration || 3000;
    radius = radius || 160;
    this._doWhirlwind(x, y, damage, duration, radius, 250);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 8, speed: 120, life: 400,
        colors: ['#ccaa66', '#ddbb77', '#aa8844'], size: 3.5, gravity: -20
      });
    }
  }

  /**
   * Spear Whirlwind: spin spears around the player damaging enemies.
   */
  _doSpearWhirlwind(x, y, damage, duration, radius) {
    damage = damage || 30;
    duration = duration || 2500;
    radius = radius || 160;
    this._doWhirlwind(x, y, damage, duration, radius, 200);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 8, speed: 130, life: 400,
        colors: ['#99ccff', '#88bbdd', '#77aacc'], size: 3, gravity: -20
      });
    }
  }

  /**
   * Whip Cascade: rapid multi-hit whip strikes.
   */
  _doWhipCascade(x, y, damage, hits, radius) {
    damage = damage || 25;
    hits = hits || 5;
    radius = radius || 180;
    var self = this;
    for (var i = 0; i < hits; i++) {
      (function(idx) {
        setTimeout(function() {
          self._doShockwave(x, y, damage, radius);
        }, idx * 150);
      })(i);
    }
    if (window.ParticleSystem) window.ParticleSystem.screenFlash('#ffddaa', 80);
  }

  /**
   * Whip Snare: entangle the attacker with a whip.
   */
  _doWhipSnare(duration, slowAmount) {
    duration = duration || 2000;
    slowAmount = slowAmount || 0.4;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    nearest.slowTimer = Math.max(nearest.slowTimer || 0, duration);
    nearest.slowAmount = Math.max(nearest.slowAmount || 0, slowAmount);
    nearest.frozenTimer = Math.max(nearest.frozenTimer || 0, duration * 0.5);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(nearest.x, nearest.y, {
        count: 8, speed: 90, life: 400,
        colors: ['#ffddaa', '#ffcc88', '#ffbb66'], size: 2.5, gravity: -10
      });
    }
  }

  // ====================================================================
  //  DRAGON / PHOENIX EFFECTS
  // ====================================================================

  /**
   * Dragon Ascend: draconic flame aura damaging and burning enemies.
   */
  _doDragonAscend(x, y, damage, duration, radius, burnDamage) {
    damage = damage || 50;
    duration = duration || 5000;
    radius = radius || 300;
    burnDamage = burnDamage || 15;
    var game = window.game;
    var player = this.player;
    var tickInterval = 400;
    var entity = {
      x: player.x, y: player.y, radius: radius, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
              e.burnTimer = Math.max(e.burnTimer || 0, 2000);
              e.burnDamage = Math.max(e.burnDamage || 0, burnDamage);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.45 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(255,120,20,' + (a * 0.4) + ')');
        grad.addColorStop(0.5, 'rgba(255,80,30,' + (a * 0.2) + ')');
        grad.addColorStop(1, 'rgba(200,40,20,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,180,60,' + (a * 0.6) + ')';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * (0.4 + 0.6 * Math.sin(this._elapsed * 0.004)), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Rebirth: revive with a heal and damage enemies around.
   */
  _doRebirth(healPercent, radius, damage) {
    healPercent = healPercent || 0.5;
    radius = radius || 300;
    damage = damage || 80;
    var player = this.player;
    if (!player) return;
    var healAmount = Math.floor(player.maxHp * healPercent);
    player.hp = Math.min(player.hp + healAmount, player.maxHp);
    player._recalculateStats();
    player.invincibleTimer = Math.max(player.invincibleTimer || 0, 2000);
    this._doShockwave(player.x, player.y, damage, radius);
    if (window.ParticleSystem) {
      window.ParticleSystem.layeredExplosion(player.x, player.y, 'big');
      window.ParticleSystem.screenFlash('#ffaa88', 300);
    }
    if (window.ui) window.ui.showToast('🦅 涅槃重生! +' + healAmount + ' HP', 2000, '#ffaa66');
  }

  /**
   * Stalk: enter stealth and boost next attack.
   */
  _doStalk(duration, stealth, nextAttackBonus) {
    duration = duration || 4000;
    stealth = stealth !== false;
    nextAttackBonus = nextAttackBonus || 2.0;
    var player = this.player;
    if (stealth) {
      player._stealthTimer = Math.max(player._stealthTimer || 0, duration);
    }
    this._applyTempStatMod({ stat: 'attack', op: 'multiply', value: nextAttackBonus }, duration);
    player._stalkAttackBoost = Math.max(player._stalkAttackBoost || 0, nextAttackBonus);
    setTimeout(function() {
      if (player) player._stalkAttackBoost = 0;
    }, duration);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(player.x, player.y, {
        count: 12, speed: 60, life: 500,
        colors: ['#666699', '#8888bb', '#444466'], size: 3, gravity: -10
      });
    }
  }

  // ====================================================================
  //  MAGNET / FIELD / EMP EFFECTS
  // ====================================================================

  /**
   * EMP: destroy enemy bullets and shock all enemies.
   */
  _doEmp(radius, destroyBullets, damage) {
    radius = radius || 300;
    destroyBullets = destroyBullets !== false;
    damage = damage || 40;
    var game = window.game;
    if (destroyBullets && game.enemyBullets) {
      for (var i = game.enemyBullets.length - 1; i >= 0; i--) {
        var b = game.enemyBullets[i];
        if (!b.active) continue;
        var dx = b.x - this.player.x, dy = b.y - this.player.y;
        if (Math.sqrt(dx * dx + dy * dy) < radius) {
          if (typeof b._deactivate === 'function') b._deactivate();
          else { b.active = false; game.removeEntity(b); }
          if (window.ParticleSystem) window.ParticleSystem.spark(b.x, b.y);
        }
      }
    }
    var enemies = game.enemies;
    for (var j = 0; j < enemies.length; j++) {
      var e = enemies[j];
      if (!e.active) continue;
      var edx = e.x - this.player.x, edy = e.y - this.player.y;
      if (Math.sqrt(edx * edx + edy * edy) < radius) {
        e.takeDamage(damage);
        e._shockedTimer = Math.max(e._shockedTimer || 0, 2000);
        e._paralyzeTimer = Math.max(e._paralyzeTimer || 0, 800);
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.nova(this.player.x, this.player.y, '#aaffff');
      window.ParticleSystem.screenFlash('#aaffff', 200);
    }
    game.addShake(6);
  }

  /**
   * Attract: pull all items/XP toward the player.
   */
  _doAttract(pullRadius, pullForce) {
    pullRadius = pullRadius || 250;
    pullForce = pullForce || 200;
    var player = this.player;
    // Temporarily boost pickup range for a strong magnet effect
    this._applyTempStatMod({ stat: 'pickupRange', op: 'add', value: pullRadius }, 3000);
    // Directly pull existing items toward the player for an immediate effect
    var game = window.game;
    if (game.items) {
      for (var i = 0; i < game.items.length; i++) {
        var it = game.items[i];
        if (!it.active) continue;
        var dx = player.x - it.x, dy = player.y - it.y;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < pullRadius && dist > 5) {
          var pull = pullForce * (1 - dist / pullRadius);
          it.x += (dx / dist) * pull;
          it.y += (dy / dist) * pull;
        }
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(player.x, player.y, {
        count: 16, speed: 200, life: 600,
        colors: ['#4488ff', '#66aaff', '#ffffff'], size: 3, gravity: -30
      });
    }
  }

  /**
   * Magnetic Field: deflect bullets and pull items around the player.
   */
  _doMagneticField(duration, radius, bulletDeflect, itemPull) {
    duration = duration || 6000;
    radius = radius || 220;
    var player = this.player;
    if (bulletDeflect) {
      player._reverseBulletsTimer = Math.max(player._reverseBulletsTimer || 0, duration);
      player._reverseBulletsRadius = Math.max(player._reverseBulletsRadius || 0, radius);
    }
    if (itemPull) {
      this._applyTempStatMod({ stat: 'pickupRange', op: 'add', value: radius }, duration);
    }
    var game = window.game;
    game.addEntity({
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 4,
      _age: 0, lifetime: duration / 1000,
      update: function(dt) {
        this._age += dt;
        if (this._age >= this.lifetime) { game.removeEntity(this); return; }
        if (game.player && game.player.active) { this.x = game.player.x; this.y = game.player.y; }
      },
      draw: function(ctx) {
        var a = 0.35 * (1 - this._age / this.lifetime);
        ctx.save();
        ctx.strokeStyle = 'rgba(120,120,255,' + a + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(this.x, this.y, radius * (0.3 + 0.1 * Math.sin(this._age * 3)), 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(this.x, this.y, radius * 0.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  /**
   * Repulsion Field: push enemies back and reflect bullets.
   */
  _doRepulsionField(x, y, damage, radius, pushForce, bulletReflect) {
    damage = damage || 100;
    radius = radius || 350;
    pushForce = pushForce || 300;
    var player = this.player;
    if (bulletReflect) {
      player._reverseBulletsTimer = Math.max(player._reverseBulletsTimer || 0, 3000);
      player._reverseBulletsRadius = Math.max(player._reverseBulletsRadius || 0, radius);
    }
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      var ed = Math.sqrt(dx * dx + dy * dy);
      if (ed < radius && ed > 5) {
        e.x += (dx / ed) * pushForce;
        e.y += (dy / ed) * pushForce;
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.screenFlash('#8888ff', 150);
    window.game.addShake(6);
  }

  /**
   * Gold Magnet: attract items and grant bonus score over time.
   */
  _doGoldMagnet(radius, duration, goldPerSecond) {
    radius = radius || 400;
    duration = duration || 5000;
    goldPerSecond = goldPerSecond || 5;
    var player = this.player;
    this._applyTempStatMod({ stat: 'pickupRange', op: 'add', value: radius }, duration);
    // Grant score continuously
    var game = window.game;
    var entity = {
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 4,
      _elapsed: 0, _tickTimer: 0, _tickInterval: 1000,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= this._tickInterval) {
          this._tickTimer -= this._tickInterval;
          if (game) game.score += goldPerSecond;
          if (window.ParticleSystem) {
            window.ParticleSystem.damageNumber(player.x, player.y - 30, '+' + goldPerSecond + ' 金币', '#ffcc44');
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,220,80,' + a + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, radius * 0.25, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Midas: temporarily multiply score gains.
   */
  _doMidas(goldMultiplier, duration) {
    goldMultiplier = goldMultiplier || 2.0;
    duration = duration || 3000;
    var player = this.player;
    this._applyTempStatMod({ stat: 'scoreMultiplier', op: 'multiply', value: goldMultiplier }, duration);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(player.x, player.y, {
        count: 12, speed: 140, life: 600,
        colors: ['#ffdd44', '#ffcc00', '#ffaa00'], size: 3.5, gravity: -30
      });
      window.ParticleSystem.damageNumber(player.x, player.y - 30, '金币翻倍!', '#ffcc00');
    }
  }

  // ====================================================================
  //  HEALING ZONES / BUFF AURAS
  // ====================================================================

  /**
   * Nano Field: heal the player and boost cooldown recovery.
   */
  _doNanoField(healPerSec, duration, radius, cooldownBoost) {
    healPerSec = healPerSec || 8;
    duration = duration || 5000;
    radius = radius || 180;
    cooldownBoost = cooldownBoost || 0.2;
    var player = this.player;
    if (cooldownBoost) {
      this._applyTempStatMod({ stat: 'cooldownReduction', op: 'add', value: cooldownBoost }, duration);
    }
    var game = window.game;
    var tickInterval = 500;
    var entity = {
      x: player.x, y: player.y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          player.heal(Math.max(1, Math.floor(healPerSec * tickInterval / 1000)));
          if (window.ParticleSystem) window.ParticleSystem.healEffect(player.x, player.y);
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(100,255,200,' + (a * 0.4) + ')');
        grad.addColorStop(1, 'rgba(60,200,150,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(120,255,210,' + (a * 0.6) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius * (0.5 + 0.5 * Math.sin(this._elapsed * 0.005)), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Tranquility: calm field that heals and slows enemies.
   */
  _doTranquility(healPerSec, duration, radius, enemySlow) {
    healPerSec = healPerSec || 10;
    duration = duration || 5000;
    radius = radius || 200;
    enemySlow = enemySlow || 0.3;
    var game = window.game;
    var player = this.player;
    var tickInterval = 500;
    var entity = {
      x: player.x, y: player.y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this.x = player.x; this.y = player.y;
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          player.heal(Math.max(1, Math.floor(healPerSec * tickInterval / 1000)));
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.slowTimer = Math.max(e.slowTimer || 0, 600);
              e.slowAmount = Math.max(e.slowAmount || 0, enemySlow);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.35 * (1 - this._elapsed / duration);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(140,255,200,' + (a * 0.4) + ')');
        grad.addColorStop(1, 'rgba(100,220,170,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(160,255,210,' + (a * 0.5) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, 12 + 4 * Math.sin(this._elapsed * 0.005), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Territory: mark a zone that damages enemies and buffs allies.
   */
  _doTerritory(x, y, damage, duration, radius, allyBuff) {
    damage = damage || 20;
    duration = duration || 6000;
    radius = radius || 250;
    allyBuff = allyBuff || 0.2;
    var player = this.player;
    if (allyBuff) {
      this._applyTempStatMod({ stat: 'attack', op: 'multiply', value: allyBuff }, duration);
    }
    var game = window.game;
    var tickInterval = 500;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickInterval) {
          this._tickTimer -= tickInterval;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.35 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,200,80,' + a + ')';
        ctx.lineWidth = 2;
        ctx.setLineDash([12, 8]);
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255,200,80,' + (a * 0.15) + ')';
        ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  /**
   * Destiny Manifest: manifest destiny, boosting all stats nearby.
   */
  _doDestinyManifest(duration, allStatsBonus, radius) {
    duration = duration || 5000;
    allStatsBonus = allStatsBonus || 0.3;
    radius = radius || 200;
    var player = this.player;
    this._applyTempStatMod({ stat: 'attack', op: 'multiply', value: allStatsBonus }, duration);
    this._applyTempStatMod({ stat: 'defense', op: 'add', value: allStatsBonus }, duration);
    var game = window.game;
    game.addEntity({
      x: player.x, y: player.y, active: true, category: 'particle', drawLayer: 4,
      _age: 0, lifetime: duration / 1000,
      update: function(dt) {
        this._age += dt;
        if (this._age >= this.lifetime) { game.removeEntity(this); return; }
        if (game.player && game.player.active) { this.x = game.player.x; this.y = game.player.y; }
      },
      draw: function(ctx) {
        var a = 0.35 * (1 - this._age / this.lifetime);
        ctx.save();
        var grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, radius);
        grad.addColorStop(0, 'rgba(255,255,160,' + (a * 0.4) + ')');
        grad.addColorStop(1, 'rgba(255,220,80,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(this.x, this.y, radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,240,120,' + (a * 0.6) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, 22 + 6 * Math.sin(this._age * 4), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    });
  }

  /**
   * Arcane Storm: storm of arcane energy damaging enemies over time.
   */
  _doArcaneStorm(x, y, damage, duration, radius, tickRate) {
    damage = damage || 35;
    duration = duration || 4000;
    radius = radius || 220;
    tickRate = tickRate || 300;
    var game = window.game;
    var entity = {
      x: x, y: y, radius: radius, active: true, category: 'particle', drawLayer: 3,
      _elapsed: 0, _tickTimer: 0,
      update: function(dt) {
        this._elapsed += dt * 1000;
        if (this._elapsed >= duration) { game.removeEntity(this); return; }
        this._tickTimer += dt * 1000;
        if (this._tickTimer >= tickRate) {
          this._tickTimer -= tickRate;
          var enemies = game.enemies;
          for (var i = 0; i < enemies.length; i++) {
            var e = enemies[i];
            if (!e.active) continue;
            var dx = e.x - this.x, dy = e.y - this.y;
            if (Math.sqrt(dx * dx + dy * dy) < this.radius) {
              e.takeDamage(damage);
            }
          }
        }
      },
      draw: function(ctx) {
        var a = 0.4 * (1 - this._elapsed / duration);
        ctx.save();
        ctx.strokeStyle = 'rgba(170,120,255,' + a + ')';
        ctx.lineWidth = 2;
        for (var i = 0; i < 6; i++) {
          var ba = this._elapsed * 0.006 + (i / 6) * Math.PI * 2;
          var rr = this.radius * (0.3 + 0.7 * ((i % 3) / 3));
          var bx = this.x + Math.cos(ba) * rr;
          var by = this.y + Math.sin(ba) * rr;
          ctx.beginPath(); ctx.moveTo(this.x, this.y); ctx.lineTo(bx, by); ctx.stroke();
        }
        ctx.restore();
      }
    };
    game.addEntity(entity);
  }

  // ====================================================================
  //  KARMA / FATE EFFECTS
  // ====================================================================

  /**
   * Karma Balance: strike a target and heal for damage dealt.
   */
  _doKarmaBalance(damage, healAmount) {
    damage = damage || 30;
    healAmount = healAmount || 15;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    nearest.takeDamage(damage);
    player.heal(Math.max(1, Math.floor(healAmount)));
    if (window.ParticleSystem) {
      window.ParticleSystem.damageNumber(player.x, player.y - 30, '+' + healAmount, '#66ff88');
      window.ParticleSystem.damageNumber(nearest.x, nearest.y - 20, damage, '#ffaa66');
    }
  }

  /**
   * Karma Cycle: cycle damage across enemies, consuming stacks for bonus.
   */
  _doKarmaCycle(x, y, damage, radius, stackConsume, bonusPerStack) {
    damage = damage || 60;
    radius = radius || 250;
    bonusPerStack = bonusPerStack || 0.1;
    this._doShockwave(x, y, damage, radius);
    // Consume karma stacks on the player for bonus damage
    var player = this.player;
    var stacks = (player._karmaStacks || 0);
    if (stackConsume && stacks > 0) {
      var bonus = Math.floor(damage * stacks * bonusPerStack);
      var enemies = window.game.enemies;
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        if (!e.active) continue;
        var dx = e.x - x, dy = e.y - y;
        if (Math.sqrt(dx * dx + dy * dy) < radius) {
          e.takeDamage(bonus);
        }
      }
      player._karmaStacks = 0;
    } else {
      player._karmaStacks = (player._karmaStacks || 0) + 1;
    }
    if (window.ParticleSystem) window.ParticleSystem.nova(x, y, '#ffaa66');
  }

  /**
   * Fate Mark: mark enemies to take bonus damage.
   */
  _doFateMark(duration, bonusDamage) {
    duration = duration || 5000;
    bonusDamage = bonusDamage || 0.3;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    nearest._vulnerableTimer = Math.max(nearest._vulnerableTimer || 0, duration);
    nearest._vulnerableMult = Math.max(nearest._vulnerableMult || 0, 1 + bonusDamage);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(nearest.x, nearest.y, {
        count: 6, speed: 50, life: 500,
        colors: ['#ffcc44', '#ffdd66', '#ffbb22'], size: 3, gravity: -20
      });
    }
  }

  /**
   * Fate Redemption: heal and damage marked enemies.
   */
  _doFateRedemption(healPercent, markedEnemyDamage) {
    healPercent = healPercent || 0.4;
    markedEnemyDamage = markedEnemyDamage || 100;
    var player = this.player;
    if (!player) return;
    player.heal(Math.floor(player.maxHp * healPercent));
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active || !e._vulnerableTimer) continue;
      e.takeDamage(markedEnemyDamage);
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.healEffect(player.x, player.y);
      window.ParticleSystem.damageNumber(player.x, player.y - 30, '+' + Math.floor(player.maxHp * healPercent), '#ffcc44');
    }
  }

  // ====================================================================
  //  BLOOD / CHAOS / PSYCHIC / RUNE EFFECTS
  // ====================================================================

  /**
   * Blood Ritual: sacrifice HP to boost damage and scorch enemies.
   */
  _doBloodRitual(hpCost, damageBoost, duration, radius) {
    hpCost = hpCost || 20;
    damageBoost = damageBoost || 1.5;
    duration = duration || 5000;
    radius = radius || 250;
    var player = this.player;
    if (!player) return;
    var cost = Math.min(hpCost, Math.floor(player.hp - 1));
    if (cost > 0) {
      player.takeDamage(cost);
    }
    this._applyTempStatMod({ stat: 'attack', op: 'multiply', value: damageBoost }, duration);
    this._doShockwave(player.x, player.y, Math.floor(cost * 2), radius);
    if (window.ParticleSystem) {
      window.ParticleSystem.nova(player.x, player.y, '#cc2244');
      window.ParticleSystem.screenFlash('#cc2244', 150);
    }
    window.game.addShake(4);
  }

  /**
   * Blood Nova: sacrifice a portion of HP to unleash a devastating nova.
   */
  _doBloodNova(x, y, hpCostRatio, damagePerHp, radius) {
    hpCostRatio = hpCostRatio || 0.3;
    damagePerHp = damagePerHp || 2;
    radius = radius || 350;
    var player = this.player;
    if (!player) return;
    var cost = Math.floor(player.maxHp * hpCostRatio);
    var actual = Math.min(cost, Math.floor(player.hp - 1));
    if (actual > 0) player.takeDamage(actual);
    this._doShockwave(x, y, Math.max(1, actual * damagePerHp), radius);
    if (window.ParticleSystem) {
      window.ParticleSystem.layeredExplosion(x, y, 'big');
      window.ParticleSystem.screenFlash('#cc2244', 250);
    }
    window.game.addShake(8);
  }

  /**
   * Wild Magic: chaotic nova that applies a random status to enemies.
   */
  _doWildMagic(x, y, damage, radius, chaosMultiplierBoost) {
    damage = damage || 60;
    radius = radius || 220;
    chaosMultiplierBoost = chaosMultiplierBoost || 0.5;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    var statuses = ['burn', 'poison', 'freeze', 'slow', 'shock', 'blind'];
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) > radius) continue;
      var s = statuses[Math.floor(Math.random() * statuses.length)];
      if (s === 'burn') {
        e.burnTimer = Math.max(e.burnTimer || 0, 2000);
        e.burnDamage = Math.max(e.burnDamage || 0, Math.floor(8 * chaosMultiplierBoost));
      } else if (s === 'poison') {
        e.poisonTimer = Math.max(e.poisonTimer || 0, 2500);
        e.poisonDamage = Math.max(e.poisonDamage || 0, Math.floor(10 * chaosMultiplierBoost));
      } else if (s === 'freeze') {
        e.frozenTimer = Math.max(e.frozenTimer || 0, 1200);
      } else if (s === 'slow') {
        e.slowTimer = Math.max(e.slowTimer || 0, 2000);
        e.slowAmount = Math.max(e.slowAmount || 0, 0.4);
      } else if (s === 'shock') {
        e._shockedTimer = Math.max(e._shockedTimer || 0, 1500);
        e._paralyzeTimer = Math.max(e._paralyzeTimer || 0, 800);
      } else {
        e._blindTimer = Math.max(e._blindTimer || 0, 1500);
        e._blindAmount = Math.max(e._blindAmount || 0, 0.5);
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 24, speed: 220, life: 600,
        colors: ['#ff66ff', '#66ffff', '#ffff66', '#ffffff'], size: 4, gravity: -20
      });
    }
    window.game.addShake(5);
  }

  /**
   * Chaos Orb: orb of chaos with a random secondary effect.
   */
  _doChaosOrb(x, y, damage, radius, randomEffect) {
    damage = damage || 35;
    radius = radius || 140;
    this._doShockwave(x, y, damage, radius);
    if (randomEffect) {
      var roll = Math.floor(Math.random() * 3);
      var enemies = window.game.enemies;
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        if (!e.active) continue;
        var dx = e.x - x, dy = e.y - y;
        if (Math.sqrt(dx * dx + dy * dy) > radius) continue;
        if (roll === 0) {
          e.burnTimer = Math.max(e.burnTimer || 0, 2000);
          e.burnDamage = Math.max(e.burnDamage || 0, 6);
        } else if (roll === 1) {
          e.poisonTimer = Math.max(e.poisonTimer || 0, 2000);
          e.poisonDamage = Math.max(e.poisonDamage || 0, 8);
        } else {
          e._paralyzeTimer = Math.max(e._paralyzeTimer || 0, 1000);
        }
      }
    }
    if (window.ParticleSystem) window.ParticleSystem.nova(x, y, '#ff66ff');
  }

  /**
   * Betray: damage and confuse the attacker, causing friendly fire.
   */
  _doBetray(damage, confuseEnemy, duration) {
    damage = damage || 35;
    duration = duration || 2000;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    nearest.takeDamage(damage);
    if (confuseEnemy) {
      nearest._blindTimer = Math.max(nearest._blindTimer || 0, duration);
      nearest._blindAmount = Math.max(nearest._blindAmount || 0, 0.5);
      nearest.frozenTimer = Math.max(nearest.frozenTimer || 0, duration * 0.5);
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(nearest.x, nearest.y, {
        count: 8, speed: 100, life: 400,
        colors: ['#aa88aa', '#cc99cc', '#886688'], size: 3, gravity: -20
      });
    }
  }

  /**
   * Psychic Burst: psychic nova that marks all enemies vulnerable.
   */
  _doPsychicBurst(x, y, damage, radius, markAll) {
    damage = damage || 55;
    radius = radius || 200;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e._vulnerableTimer = Math.max(e._vulnerableTimer || 0, 3000);
        e._vulnerableMult = Math.max(e._vulnerableMult || 0, 1.3);
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 20, speed: 200, life: 500,
        colors: ['#cc88ff', '#eeaaff', '#ffffff'], size: 3.5, gravity: -25
      });
    }
    window.game.addShake(4);
  }

  /**
   * Predict Shot: mark the nearest enemy, dealing bonus damage later.
   */
  _doPredictShot(bonusDamage, predictRange) {
    bonusDamage = bonusDamage || 30;
    predictRange = predictRange || 300;
    var player = this.player;
    var nearest = this._findNearestEnemy(player.x, player.y);
    if (!nearest) return;
    nearest.takeDamage(bonusDamage);
    nearest._vulnerableTimer = Math.max(nearest._vulnerableTimer || 0, 3000);
    nearest._vulnerableMult = Math.max(nearest._vulnerableMult || 0, 1.2);
    if (window.ParticleSystem) {
      window.ParticleSystem.lightning(player.x, player.y, nearest.x, nearest.y, '#cc88ff');
    }
  }

  /**
   * Rune Explosion: explode rune energy around the player.
   */
  _doRuneExplosion(x, y, damage, radius, runeEffectBoost) {
    damage = damage || 50;
    radius = radius || 250;
    runeEffectBoost = runeEffectBoost || 0.5;
    this._doShockwave(x, y, damage, radius);
    var enemies = window.game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        e._vulnerableTimer = Math.max(e._vulnerableTimer || 0, 2000);
        e._vulnerableMult = Math.max(e._vulnerableMult || 0, 1 + runeEffectBoost);
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(x, y, {
        count: 16, speed: 180, life: 500,
        colors: ['#cc66ff', '#ff66cc', '#ffcc66', '#ffffff'], size: 3.5, gravity: -25
      });
      window.ParticleSystem.screenFlash('#cc66ff', 150);
    }
    window.game.addShake(4);
  }
  // ====================================================================
  //  TEMPORARY STAT BUFFS
  // ====================================================================

  /**
   * Apply a temporary stat modifier, track it for later removal.
   * @param {object} mod - { stat, op, value }
   * @param {number} duration - Duration in ms
   */
  _applyTempStatMod(mod, duration) {
    var player = this.player;
    var tempId = this._nextTempId++;
    var taggedMod = {
      stat: mod.stat,
      op: mod.op || 'add',
      value: mod.value,
      condition: mod.condition || null,
      _tempId: tempId
    };

    // Track this modifier
    this._tempBuffs.push({
      stat: mod.stat,
      _tempId: tempId,
      modRef: taggedMod
    });

    // Apply immediately
    if (!player._modifiers[mod.stat]) {
      player._modifiers[mod.stat] = [];
    }
    player._modifiers[mod.stat].push(taggedMod);
    player._recalculateStats();
  }

  /**
   * Register a timer for temporary buffs applied by a skill.
   * @param {object} skill - Skill config
   * @param {Array} effects - Applied effects
   */
  _registerTempTimer(skill, effects) {
    if (skill.duration && skill.duration > 0) {
      // Collect temp stat mods applied during _fireConditional
      var appliedMods = [];
      for (var i = 0; i < effects.length; i++) {
        var fx = effects[i];
        if (fx.stat !== undefined && fx.duration === undefined) {
          // These were applied as permanent (no duration on individual effects)
          // Need to remove them manually.
          // For conditional skills with duration, the stat effects should be temporary
          // We tag the most recently added modifiers as temp
          var addedMods = this.player._modifiers[fx.stat] || [];
          if (addedMods.length > 0) {
            var lastMod = addedMods[addedMods.length - 1];
            if (lastMod._tempId === undefined) {
              var tempId = this._nextTempId++;
              lastMod._tempId = tempId;
              this._tempBuffs.push({
                stat: fx.stat,
                _tempId: tempId,
                modRef: lastMod
              });
              appliedMods.push(lastMod);
            }
          }
        }
      }

      if (appliedMods.length > 0) {
        this._activeTimers.push({
          skillId: skill.id,
          remaining: skill.duration,
          mods: appliedMods
        });
      }
    }
  }

  /**
   * Remove temporary buffs when their timer expires.
   * @param {object} timer - Timer record from _activeTimers
   */
  _removeTempBuffs(timer) {
    var player = this.player;
    var modsRemoved = false;

    for (var i = 0; i < timer.mods.length; i++) {
      var mod = timer.mods[i];
      var stat = mod.stat;
      var mods = player._modifiers[stat];
      if (mods) {
        for (var j = mods.length - 1; j >= 0; j--) {
          if (mods[j]._tempId === mod._tempId) {
            mods.splice(j, 1);
            modsRemoved = true;
          }
        }
      }
      // Clean up _tempBuffs
      for (var k = this._tempBuffs.length - 1; k >= 0; k--) {
        if (this._tempBuffs[k]._tempId === mod._tempId) {
          this._tempBuffs.splice(k, 1);
        }
      }
    }

    if (modsRemoved) {
      player._recalculateStats();
    }
  }

  // ====================================================================
  //  UTILITY
  // ====================================================================

  /**
   * Find a skill config by ID.
   * @param {string} skillId
   * @returns {object|null}
   */
  _findSkill(skillId) {
    for (var i = 0; i < GAME_CONFIG.SKILLS.length; i++) {
      if (GAME_CONFIG.SKILLS[i].id === skillId) return GAME_CONFIG.SKILLS[i];
    }
    return null;
  }

  /**
   * Spawn a player bullet entity.
   * @param {number} x - Origin X
   * @param {number} y - Origin Y
   * @param {number} angle - Direction in radians
   */
  _spawnPlayerBullet(x, y, angle) {
    var player = this.player;
    var speed = 550;
    var damage = 8;
    var size = 3;
    var color = '#ffff00';
    var trailColor = '#ffaa00';

    // Use player stats if available
    if (player.stats) {
      speed = window.resolvePlayerBulletSpeed
        ? window.resolvePlayerBulletSpeed(550, player.stats)
        : 550;
      if (player.stats.attack) damage = player.stats.attack * 1.5;
      if (player.stats.bulletSize) size = Math.max(2, player.stats.bulletSize);
    }

    if (window.Bullet) {
      var bullet = new window.Bullet({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        damage: damage,
        speed: speed,
        size: size,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        lifetime: 3,
        pierceCount: (player.stats && player.stats.pierceCount) || 0
      });
      window.game.addEntity(bullet);
    }
  }

  /**
   * Collect random active enemies.
   * @param {number} count - Max enemies to collect
   * @returns {Array} Array of enemy objects
   */
  _getRandomEnemies(count) {
    var enemies = window.game.enemies;
    var active = [];
    for (var i = 0; i < enemies.length; i++) {
      if (enemies[i].active) active.push(enemies[i]);
    }
    var result = [];
    var remaining = active.slice();
    for (var j = 0; j < count && remaining.length > 0; j++) {
      var idx = Math.floor(Math.random() * remaining.length);
      result.push(remaining[idx]);
      remaining.splice(idx, 1);
    }
    return result;
  }

  /**
   * Find the nearest active enemy to a position.
   * @param {number} x - Origin X
   * @param {number} y - Origin Y
   * @returns {object|null} Nearest enemy or null
   */
  _findNearestEnemy(x, y) {
    var enemies = window.game.enemies;
    var nearest = null;
    var nearestDist = Infinity;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x;
      var dy = e.y - y;
      var d = dx * dx + dy * dy;
      if (d < nearestDist) {
        nearestDist = d;
        nearest = e;
      }
    }
    return nearest;
  }
}

// ====================================================================
//  GLOBAL BULLET SPAWNER HELPERS (for async bullet spawning)
// ====================================================================

// Used by _doBulletStorm's setTimeout closures
window._smBulletStorm = {
  spawnBullet: function(x, y, angle) {
    var player = window.game.player;
    if (!player || !player.active) return;
    var speed = 500;
    var damage = 6;
    var size = 2.5;
    if (player.stats) {
      speed = window.resolvePlayerBulletSpeed
        ? window.resolvePlayerBulletSpeed(500, player.stats)
        : 500;
      if (player.stats.attack) damage = player.stats.attack * 1.2;
      if (player.stats.bulletSize) size = Math.max(2, player.stats.bulletSize);
    }
    if (window.Bullet) {
      window.game.addEntity(new window.Bullet({
        x: x, y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        damage: damage,
        speed: speed,
        size: size,
        color: '#ff66aa',
        trailColor: '#ff3388',
        category: 'playerBullet',
        lifetime: 2.5
      }));
    }
  }
};

// Used by _doClone's fire callback
window._smCloneSpawnBullet = function(x, y, angle) {
  var player = window.game.player;
  if (!player || !player.active) return;
  var speed = 450;
  var damage = 5;
  var size = 2;
  if (player.stats) {
    speed = window.resolvePlayerBulletSpeed
      ? window.resolvePlayerBulletSpeed(450, player.stats) * 0.8
      : 360;
    if (player.stats.attack) damage = player.stats.attack * 0.8;
    if (player.stats.bulletSize) size = Math.max(2, player.stats.bulletSize * 0.7);
  }
  if (window.Bullet) {
    window.game.addEntity(new window.Bullet({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      damage: damage,
      speed: speed,
      size: size,
      color: '#aa88ff',
      trailColor: '#8866cc',
      category: 'playerBullet',
      lifetime: 2.5
    }));
  }
};

// ====================================================================
//  TALENT MANAGER (per-run talent tree)
// ====================================================================

class TalentManager {
  constructor() {
    this.cfg = GAME_CONFIG.TALENTS;
    this.branches = this.cfg.branches;
    this.pointsPerRun = this.cfg.pointsPerRun || 5;
    this.bonusPerBoss = this.cfg.bonusPointsPerBoss || 1;
    this._factionId = null;

    this.remaining = 0;
    this.selected = {};
    this._player = null;

    this.reset();
  }

  /**
   * Bind selected faction — customizes faction_attack / faction_ultimate branch colors.
   */
  setFaction(factionId) {
    this._factionId = factionId;
    var f = GAME_CONFIG.FACTIONS && GAME_CONFIG.FACTIONS[factionId];
    if (!f) return;

    // Load handcrafted per-faction talent branches
    if (window.FactionTalents) {
      var fb = window.FactionTalents.getBranches(factionId);
      if (fb) {
        if (fb.attack) this.cfg.faction_attack = fb.attack;
        if (fb.ultimate) this.cfg.faction_ultimate = fb.ultimate;
      }
    } else if (f.color) {
      if (this.cfg.faction_attack) this.cfg.faction_attack.color = f.color;
      if (this.cfg.faction_ultimate) this.cfg.faction_ultimate.color = f.color;
    }
  }

  getLayerTotalPoints(branchId, layerIndex) {
    var branch = this.selected[branchId];
    if (!branch) return 0;
    var layer = branch[layerIndex];
    if (!layer || typeof layer !== 'object') return 0;
    var sum = 0;
    for (var id in layer) {
      if (layer.hasOwnProperty(id)) sum += layer[id];
    }
    return sum;
  }

  getTalentStack(branchId, layerIndex, talentId) {
    var branch = this.selected[branchId];
    if (!branch || !branch[layerIndex]) return 0;
    return branch[layerIndex][talentId] || 0;
  }

  isLayerUnlocked(branchId, layerIndex) {
    if (layerIndex <= 0) return true;
    return this.getLayerTotalPoints(branchId, layerIndex - 1) > 0;
  }

  /**
   * Reset for a new run.
   */
  reset() {
    this.remaining = this.pointsPerRun;
    this.selected = {};
    for (var i = 0; i < this.branches.length; i++) {
      this.selected[this.branches[i]] = {};
    }
    // Reset boss kill counter
    this._bossKillsThisRun = 0;
  }

  /**
   * Set player reference (called after player is created).
   */
  setPlayer(player) {
    this._player = player;
  }

  /**
   * Called when a boss is killed. Grants +1 talent point.
   */
  onBossKill() {
    this.remaining += this.bonusPerBoss;
  }

  /**
   * Check if a talent can be selected.
   * Rules: must have points; same talent/layer can be picked repeatedly;
   * layer N requires at least 1 point spent in layer N-1.
   */
  canSelect(branchId, layerIndex, talentId) {
    if (this.remaining <= 0) return false;
    if (!this.isLayerUnlocked(branchId, layerIndex)) return false;
    var branchCfg = this.cfg[branchId];
    if (!branchCfg || !branchCfg.layers || !branchCfg.layers[layerIndex]) return false;
    var layerCfg = branchCfg.layers[layerIndex];
    for (var i = 0; i < layerCfg.length; i++) {
      if (layerCfg[i].id === talentId) return true;
    }
    return false;
  }

  /**
   * Select a talent (stackable). Returns true if successful.
   */
  select(branchId, layerIndex, talentId) {
    if (!this.canSelect(branchId, layerIndex, talentId)) return false;

    if (!this.selected[branchId]) this.selected[branchId] = {};
    if (!this.selected[branchId][layerIndex]) this.selected[branchId][layerIndex] = {};
    var layer = this.selected[branchId][layerIndex];
    layer[talentId] = (layer[talentId] || 0) + 1;
    this.remaining--;

    if (this._player) {
      this._applyTalentEffects(branchId, layerIndex, talentId);
    }

    return true;
  }

  /**
   * Reset all talent selections (refund points).
   */
  resetSelections() {
    this.remaining = this.pointsPerRun + (this._bossKillsThisRun || 0) * this.bonusPerBoss;
    this.selected = {};
    for (var i = 0; i < this.branches.length; i++) {
      this.selected[this.branches[i]] = {};
    }
    // Note: player stat modifiers from talents are NOT removed
    // (they accumulate in _modifiers). A full reset would need modifier tracking.
    // For simplicity, we just reset the selection state.
  }

  /**
   * Apply all selected talent effects to player.
   * Called once when talents are confirmed (before game starts).
   */
  applyAllTalents(player) {
    this._player = player;
    for (var b = 0; b < this.branches.length; b++) {
      var branchId = this.branches[b];
      var branchSelections = this.selected[branchId];
      for (var layerIdx in branchSelections) {
        if (!branchSelections.hasOwnProperty(layerIdx)) continue;
        var layerMap = branchSelections[layerIdx];
        if (!layerMap || typeof layerMap !== 'object') continue;
        for (var talentId in layerMap) {
          if (!layerMap.hasOwnProperty(talentId)) continue;
          var stacks = layerMap[talentId] || 0;
          for (var s = 0; s < stacks; s++) {
            this._applyTalentEffects(branchId, parseInt(layerIdx, 10), talentId);
          }
        }
      }
    }
  }

  /**
   * Apply a single talent's effects to the player.
   */
  _applyTalentEffects(branchId, layerIndex, talentId) {
    var player = this._player;
    if (!player) return;

    // Find the talent config
    var branchCfg = this.cfg[branchId];
    if (!branchCfg || !branchCfg.layers) return;

    var layerCfg = branchCfg.layers[layerIndex];
    if (!layerCfg) return;

    var talent = null;
    for (var i = 0; i < layerCfg.length; i++) {
      if (layerCfg[i].id === talentId) { talent = layerCfg[i]; break; }
    }
    if (!talent) return;

    // Collect modifiers from effect
    var mods = [];
    var effect = talent.effect;
    if (!effect) return;

    if (effect.multi) {
      // Multi-effect: array of { stat, op, value }
      for (var m = 0; m < effect.multi.length; m++) {
        mods.push({
          stat: effect.multi[m].stat,
          op: effect.multi[m].op || 'add',
          value: effect.multi[m].value
        });
      }
    } else if (effect.stat) {
      var statName = effect.stat;
      if (statName === 'armorPen') statName = 'armorPenetration';
      mods.push({
        stat: statName,
        op: effect.op || 'add',
        value: effect.value
      });
    }

    if (mods.length > 0) {
      player.applyStatModifiers(mods);
    }
  }

  /**
   * Get all selected talent IDs (for UI display).
   */
  getSelectedIds() {
    var ids = [];
    for (var b = 0; b < this.branches.length; b++) {
      var branchId = this.branches[b];
      var branchSelections = this.selected[branchId];
      for (var layerIdx in branchSelections) {
        if (branchSelections.hasOwnProperty(layerIdx)) {
          ids.push(branchSelections[layerIdx]);
        }
      }
    }
    return ids;
  }

  /**
   * Get the selected talent ID for a specific branch and layer.
   * Returns talent ID string, or null if none selected.
   */
  getSelectedInLayer(branchId, layerIndex) {
    var branch = this.selected[branchId];
    if (!branch) return null;
    return branch[layerIndex] || null;
  }

  getSelectedCountInLayer(branchId, layerIndex) {
    return this.getLayerTotalPoints(branchId, layerIndex);
  }

  isTalentSelected(branchId, talentId) {
    var branch = this.selected[branchId];
    if (!branch) return false;
    for (var lk in branch) {
      if (!branch.hasOwnProperty(lk)) continue;
      var layerMap = branch[lk];
      if (layerMap && layerMap[talentId]) return true;
    }
    return false;
  }
}

// ====================================================================
//  ELEMENTAL REACTION SYSTEM
// ====================================================================

/**
 * Element Reaction System
 * Tracks active elements on enemies and triggers reactions when two combine.
 *
 * Elements: fire (burn), ice (freeze/slow), poison (DoT), lightning (chain)
 * Reactions:
 *   fire + ice       = steam      → blind (enemy accuracy reduced)
 *   fire + poison    = explosion  → AoE burst damage
 *   ice + lightning   = shatter    → enemy takes +50% damage
 *   poison + lightning = paralyze  → enemy frozen in place
 *
 * Integration: called from handleBulletHitEnemy in main.js.
 * Visual effects: ParticleSystem.reactionEffect()
 *
 * Global: window.ElementalReactionSystem
 */
var ElementalReactionSystem = {

  // --- Element type constants ---
  FIRE:      'fire',
  ICE:       'ice',
  POISON:    'poison',
  LIGHTNING: 'lightning',

  // --- Faction → primary element mapping ---
  FACTION_ELEMENTS: {
    elemental: 'fire',
    ice:       'ice',
    poison:    'poison',
    thunder:   'lightning'
  },

  // --- Reaction definitions (key is sorted pair) ---
  REACTIONS: {
    'fire+ice':        { name: 'melt',     effect: 'melt',     duration: 0,    damageMult: 2.0,  color: '#ffaaaa' },
    'fire+poison':     { name: 'explosion', effect: 'aoe',       duration: 0,    damageMult: 3.0,  radius: 120, color: '#ff6600' },
    'ice+lightning':   { name: 'shatter',   effect: 'shatter', duration: 0,    damageMult: 1.5,  color: '#88ffff', enhanceShock: true },
    'poison+lightning': { name: 'paralyze', effect: 'stun',      duration: 2000, damageMult: 0.8,  color: '#aaff00' }
  },

  // --- Per-enemy reaction cooldown (WeakMap) ---
  _reactionCooldowns: (typeof WeakMap !== 'undefined') ? new WeakMap() : null,
  _cooldownTimers: {},  // fallback for environments without WeakMap
  COOLDOWN_MS: 600,

  // ---------------------------------------------------------------
  //  HELPERS
  // ---------------------------------------------------------------

  /** Build sorted reaction key from two elements. */
  _key: function(a, b) {
    return a < b ? a + '+' + b : b + '+' + a;
  },

  /** Get/set cooldown for an enemy (supports WeakMap or uid fallback). */
  _getCooldown: function(enemy) {
    if (this._reactionCooldowns) return this._reactionCooldowns.get(enemy) || 0;
    var uid = enemy._elemUid || (enemy._elemUid = Math.random());
    return this._cooldownTimers[uid] || 0;
  },
  _setCooldown: function(enemy, ts) {
    if (this._reactionCooldowns) { this._reactionCooldowns.set(enemy, ts); return; }
    var uid = enemy._elemUid || (enemy._elemUid = Math.random());
    this._cooldownTimers[uid] = ts;
  },

  // ---------------------------------------------------------------
  //  ELEMENT QUERY
  // ---------------------------------------------------------------

  /**
   * Return array of active element type strings on the enemy.
   * Reads existing status-effect timers.
   */
  getActiveElements: function(enemy) {
    var list = [];
    if (enemy.burnTimer > 0)   list.push(this.FIRE);
    if (enemy.frozenTimer > 0 || enemy.slowTimer > 0) list.push(this.ICE);
    if (enemy.poisonTimer > 0) list.push(this.POISON);
    if (enemy._shockedTimer > 0) list.push(this.LIGHTNING);
    return list;
  },

  /**
   * Does the enemy currently have the given element active?
   */
  hasElement: function(enemy, element) {
    switch (element) {
      case this.FIRE:      return enemy.burnTimer > 0;
      case this.ICE:       return enemy.frozenTimer > 0 || enemy.slowTimer > 0;
      case this.POISON:    return enemy.poisonTimer > 0;
      case this.LIGHTNING: return enemy._shockedTimer > 0;
    }
    return false;
  },

  // ---------------------------------------------------------------
  //  REACTION TRIGGER
  // ---------------------------------------------------------------

  /**
   * Call after applying an element status effect to an enemy.
   * Checks whether another element is already present → triggers reaction.
   *
   * @param {object} enemy      - Enemy entity
   * @param {string} newElement - Element just applied (fire/ice/poison/lightning)
   * @param {number} baseDamage - Bullet damage (used for reaction damage scaling)
   * @param {object} player     - Player entity (for faction bonus)
   * @returns {object|null}     - Reaction data if triggered, null otherwise
   */
  checkAndTrigger: function(enemy, newElement, baseDamage, player) {
    if (!enemy || !enemy.active) return null;

    // Cooldown guard
    var now = Date.now ? Date.now() : +new Date();
    if (now - this._getCooldown(enemy) < this.COOLDOWN_MS) return null;

    // Find a complementary element already on the enemy
    var active = this.getActiveElements(enemy);
    for (var i = 0; i < active.length; i++) {
      var existing = active[i];
      if (existing === newElement) continue;

      var key = this._key(newElement, existing);
      var reaction = this.REACTIONS[key];
      if (!reaction) continue;

      // --- Reaction found ---
      this._setCooldown(enemy, now);

      // Calculate reaction damage
      var dmg = baseDamage * reaction.damageMult;

      // Faction element bonus
      if (player && player.factionId) {
        var bonus = this.getFactionBonus(player.factionId, newElement);
        if (bonus > 0) dmg = Math.floor(dmg * (1 + bonus));
      }

      // Apply reaction effect
      this._applyReaction(enemy, reaction, dmg);

      // Consume both elements
      this._clearElement(enemy, newElement);
      this._clearElement(enemy, existing);

      return reaction;
    }
    return null;
  },

  // ---------------------------------------------------------------
  //  REACTION EFFECTS
  // ---------------------------------------------------------------

  _applyReaction: function(enemy, reaction, damage) {
    var game = window.game;

    switch (reaction.effect) {
      case 'blind':
        // Steam: enemy accuracy reduced
        enemy._blindTimer = reaction.duration;
        enemy._blindAmount = 0.7; // 70% miss chance
        enemy.takeDamage(damage);
        break;

      case 'melt':
        // C4: Melt (fire+ice): double damage, clear both effects
        enemy.takeDamage(damage);
        break;

      case 'aoe':
        // Explosion: AoE burst around enemy
        enemy.takeDamage(damage);
        this._aoeExplosion(enemy.x, enemy.y, reaction.radius || 120, Math.floor(damage * 0.5));
        if (game) game.addShake(8);
        break;

      case 'shatter':
        // Shatter: instant damage + enhanced shock on nearby enemies
        enemy.takeDamage(damage);
        // C4: Enhanced Shock - chain to more targets with +50% range
        if (reaction.enhanceShock) {
          var enhancedRange = 180;
          var enhancedCount = 6;
          var chainTargets = [];
          for (var i = 0; i < game.enemies.length; i++) {
            var e = game.enemies[i];
            if (!e.active || e === enemy) continue;
            var dx = e.x - enemy.x, dy = e.y - enemy.y;
            var dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < enhancedRange) chainTargets.push({ enemy: e, dist: dist });
          }
          chainTargets.sort(function(a, b) { return a.dist - b.dist; });
          for (var j = 0; j < Math.min(chainTargets.length, enhancedCount); j++) {
            var target = chainTargets[j].enemy;
            var chainDmg = Math.floor(damage * 0.4);
            target.takeDamage(chainDmg);
            if (window.ParticleSystem) {
              window.ParticleSystem.lightning(enemy.x, enemy.y, target.x, target.y, '#88ffff');
            }
          }
        }
        break;

      case 'vulnerable':
        // Shatter: enemy takes increased damage
        enemy._vulnerableTimer = reaction.duration;
        enemy._vulnerableMult = 1.5;
        enemy.takeDamage(damage);
        break;

      case 'stun':
        // Paralyze: enemy completely stopped
        enemy._paralyzeTimer = reaction.duration;
        enemy.takeDamage(damage);
        break;
    }

    // Visual effects
    if (window.ParticleSystem) {
      window.ParticleSystem.reactionEffect(enemy.x, enemy.y, reaction.name);
      window.ParticleSystem.damageNumber(
        enemy.x, enemy.y - 20,
        reaction.name.toUpperCase() + '!',
        reaction.color || '#ffffff',
        false, true
      );
    }
  },

  /** AoE damage to nearby enemies. */
  _aoeExplosion: function(x, y, radius, damage) {
    var game = window.game;
    if (!game) return;
    var rSq = radius * radius;
    var enemies = game.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x, dy = e.y - y;
      if (dx * dx + dy * dy < rSq) {
        e.takeDamage(damage);
      }
    }
  },

  /** Remove a specific element from an enemy (clear its timer). */
  _clearElement: function(enemy, element) {
    switch (element) {
      case this.FIRE:      enemy.burnTimer = 0; break;
      case this.ICE:       enemy.frozenTimer = 0; enemy.slowTimer = 0; break;
      case this.POISON:    enemy.poisonTimer = 0; break;
      case this.LIGHTNING: enemy._shockedTimer = 0; break;
    }
  },

  // ---------------------------------------------------------------
  //  FACTION ELEMENT BONUS
  // ---------------------------------------------------------------

  /**
   * Returns bonus multiplier (0.25 = +25%) if player faction matches element.
   */
  getFactionBonus: function(factionId, element) {
    if (!factionId || !element) return 0;
    return this.FACTION_ELEMENTS[factionId] === element ? 0.25 : 0;
  },

  /**
   * Apply element damage bonus to a raw damage number.
   * Call from handleBulletHitEnemy when dealing element-sourced damage.
   */
  applyBonus: function(damage, player, element) {
    if (!player || !player.factionId) return damage;
    var bonus = this.getFactionBonus(player.factionId, element);
    return bonus > 0 ? Math.floor(damage * (1 + bonus)) : damage;
  },

  // ---------------------------------------------------------------
  //  PER-FRAME UPDATE (call from enemy update loop)
  // ---------------------------------------------------------------

  /**
   * Tick reaction-related timers on an enemy.
   * Call from enemies.js update() or from main.js game loop.
   */
  updateTimers: function(enemy, dt) {
    // Shocked timer
    if (enemy._shockedTimer > 0) {
      enemy._shockedTimer -= dt * 1000;
      if (enemy._shockedTimer <= 0) enemy._shockedTimer = 0;
    }
    // Blind timer
    if (enemy._blindTimer > 0) {
      enemy._blindTimer -= dt * 1000;
      if (enemy._blindTimer <= 0) enemy._blindTimer = 0;
    }
    // Vulnerable timer
    if (enemy._vulnerableTimer > 0) {
      enemy._vulnerableTimer -= dt * 1000;
      if (enemy._vulnerableTimer <= 0) enemy._vulnerableTimer = 0;
    }
    // Paralyze timer
    if (enemy._paralyzeTimer > 0) {
      enemy._paralyzeTimer -= dt * 1000;
      if (enemy._paralyzeTimer <= 0) {
        enemy._paralyzeTimer = 0;
        enemy.speed = enemy.baseSpeed;
      }
    }
  }
};

// ====================================================================
//  AUTO-COMPLETE FACTION_SYSTEM — disabled (hand-crafted factions only)
// ====================================================================
if (false) (function _completeMissingFactions() {
  var factions = GAME_CONFIG.FACTIONS || {};
  var visualTypes = ['lightning', 'fire', 'ice', 'poison', 'holy', 'shadow', 'void', 'arc'];
  var vi = 0;
  for (var fid in factions) {
    if (!factions.hasOwnProperty(fid)) continue;
    if (FACTION_SYSTEM[fid]) continue;
    var f = factions[fid];
    var vt = visualTypes[vi % visualTypes.length];
    vi++;
    var skA = fid + '_ex1';
    var skB = fid + '_ex2';
    var skC = fid + '_ex3';
    var stats = f.baseStats || {};
    var effects = [];
    for (var sk in stats) {
      if (!stats.hasOwnProperty(sk)) continue;
      effects.push({ stat: sk, op: 'multiply', value: stats[sk] });
    }
    if (effects.length === 0) {
      effects.push({ stat: 'attack', op: 'multiply', value: 0.08 });
    }
    FACTION_SYSTEM[fid] = {
      corePassive: { effects: effects },
      exclusiveSkills: [skA, skB, skC],
      ultimate: {
        id: 'ut_' + fid, name: (f.icon || '✨') + ' ' + (f.name || fid) + '终极',
        faction: fid, type: 'passive', rarity: 'legendary', ultimate: true,
        description: (f.description || '') + ' — 终极形态',
        effects: effects.length ? effects : [{ stat: 'attack', op: 'multiply', value: 0.25 }],
        visualColor: f.color || '#ffffff', visualType: vt
      }
    };
    var skillDefs = [
      { id: skA, name: f.name + '·本能', type: 'passive', effects: effects.slice(0, 1) },
      { id: skB, name: f.name + '·战技', type: 'active', cooldown: 12000, effects: [{ action: 'nova', damage: 40, radius: 120 }] },
      { id: skC, name: f.name + '·秘术', type: 'conditional', trigger: 'onKill', effects: [{ action: 'heal', amount: 5 }] }
    ];
    for (var si = 0; si < skillDefs.length; si++) {
      var sd = skillDefs[si];
      var exists = false;
      for (var ki = 0; ki < GAME_CONFIG.SKILLS.length; ki++) {
        if (GAME_CONFIG.SKILLS[ki].id === sd.id) { exists = true; break; }
      }
      if (!exists) {
        GAME_CONFIG.SKILLS.push({
          id: sd.id, name: sd.name, faction: fid, type: sd.type,
          rarity: si === 0 ? 'uncommon' : (si === 1 ? 'rare' : 'epic'),
          cooldown: sd.cooldown, trigger: sd.trigger, effects: sd.effects
        });
      }
    }
    if (typeof _EXCLUSIVE_TO_FACTION !== 'undefined') {
      _EXCLUSIVE_TO_FACTION[skA] = fid;
      _EXCLUSIVE_TO_FACTION[skB] = fid;
      _EXCLUSIVE_TO_FACTION[skC] = fid;
    }
  }
})();

// ====================================================================
//  EXPORT
// ====================================================================
window.SkillManager = SkillManager;
window.TalentManager = TalentManager;
window.ElementalReactionSystem = ElementalReactionSystem;
