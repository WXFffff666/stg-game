/**
 * 数据段 GAME_CONFIG.FACTIONS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 流派配置（基础属性 + 核心被动数值）。 */
interface FactionConfig {
  id: string;
  name: string;
  color: string;
  description: string;
  icon: string;
  baseStats: Record<string, number>;
  [key: string]: unknown;
}
export const FACTIONS = {

    attackSpeed: {
      id: 'attackSpeed', name: '⚡ 攻速流', color: '#ffdd00',
      description: '极致射速，弹幕如雨',
      baseStats: { attackSpeed: 0.4, attack: 0.85, hp: 100, speed: 300, critRate: 0.05, critMult: 1.5, bulletCount: 0 },
      icon: '⚡'
    },
    counter: {
      id: 'counter', name: '🛡️ 反伤流', color: '#ff6644',
      description: '挨打反弹，以守为攻',
      baseStats: { attackSpeed: 1.0, attack: 0.9, hp: 150, speed: 260, reflectDamage: 0.3, defense: 0.2, critRate: 0.05, critMult: 1.5 },
      icon: '🛡️'
    },
    crit: {
      id: 'crit', name: '💥 暴击流', color: '#ff0000',
      description: '一击必杀，刀刀暴击',
      baseStats: { attackSpeed: 1.0, attack: 1.2, hp: 90, speed: 290, critRate: 0.25, critMult: 3.0, critDamage: 0 },
      icon: '💥'
    },
    summon: {
      id: 'summon', name: '🛸 召唤流', color: '#aa66ff',
      description: '浮游炮环绕，火力压制',
      baseStats: { attackSpeed: 1.0, attack: 0.7, hp: 100, speed: 280, drones: 2, droneDamage: 0.6 },
      icon: '🛸'
    },
    elemental: {
      id: 'elemental', name: '🔥 元素流', color: '#ff8800',
      description: '火焰灼烧，持续伤害',
      baseStats: { attackSpeed: 1.0, attack: 0.9, hp: 105, speed: 285, burnDamage: 5, burnDuration: 2000, elementalBonus: 0.2 },
      icon: '🔥'
    },
    lifesteal: {
      id: 'lifesteal', name: '🩸 吸血流转', color: '#ff3366',
      description: '越战越勇，吸血续航',
      baseStats: { attackSpeed: 1.1, attack: 0.85, hp: 110, speed: 295, lifesteal: 0.12, maxHpBonus: 0.1 },
      icon: '🩸'
    },
    shield: {
      id: 'shield', name: '🔮 盾反流', color: '#44aaff',
      description: '护盾抵挡，反弹伤害',
      baseStats: { attackSpeed: 1.0, attack: 0.8, hp: 130, speed: 270, shieldAmount: 40, shieldRegen: 1, shieldReflect: 0.5 },
      icon: '🔮'
    },
    poison: {
      id: 'poison', name: '☠️ 毒伤流', color: '#55cc44',
      description: '剧毒蔓延，缓慢死亡',
      baseStats: { attackSpeed: 1.0, attack: 0.75, hp: 105, speed: 285, poisonDamage: 8, poisonDuration: 3000, poisonSpread: 0.2 },
      icon: '☠️'
    },
    ice: {
      id: 'ice', name: '❄️ 冰控流', color: '#66ddff',
      description: '冰冻减速，掌控战场',
      baseStats: { attackSpeed: 1.0, attack: 0.85, hp: 100, speed: 290, slowChance: 0.35, slowAmount: 0.4, slowDuration: 2000, freezeChance: 0.05 },
      icon: '❄️'
    },
    barrage: {
      id: 'barrage', name: '🌊 弹幕流', color: '#ff66aa',
      description: '弹幕覆盖，范围压制',
      baseStats: { attackSpeed: 1.15, attack: 0.75, hp: 95, speed: 275, extraBullets: 2, bulletSize: 1.2, spreadMult: 1.3 },
      icon: '🌊'
    },
    gravity: {
      id: 'gravity', name: '🌌 重力流', color: '#8866cc',
      description: '重力场减速敌人，掌控战场节奏',
      baseStats: { attackSpeed: 1.0, attack: 0.85, hp: 110, speed: 275, gravityRadius: 200, gravitySlow: 0.35, gravityDamage: 5 },
      icon: '🌌'
    },
    void: {
      id: 'void', name: '🕳️ 虚空流', color: '#220044',
      description: '虚空吞噬，低血量敌人直接斩杀',
      baseStats: { attackSpeed: 1.1, attack: 1.0, hp: 95, speed: 290, voidExecuteThreshold: 0.15, voidExecuteChance: 0.2, voidDamage: 8 },
      icon: '🕳️'
    },
    thunder: {
      id: 'thunder', name: '🌩️ 雷电流', color: '#ffff00',
      description: '雷电连锁，电击传遍敌群',
      baseStats: { attackSpeed: 1.0, attack: 0.9, hp: 100, speed: 300, chainLightningChance: 0.3, chainCount: 3, chainDamage: 0.5 },
      icon: '🌩️'
    },
    wind: {
      id: 'wind', name: '🍃 风之流', color: '#88ff88',
      description: '疾风之力，击退敌人移速飙升',
      baseStats: { attackSpeed: 1.0, attack: 0.8, hp: 100, speed: 330, windPushForce: 80, windPushRadius: 180, dodgeChance: 0.08 },
      icon: '🍃'
    },
    shadow: {
      id: 'shadow', name: '🌑 暗影流', color: '#111166',
      description: '暗影潜行，隐身闪避致命攻击',
      baseStats: { attackSpeed: 1.05, attack: 1.1, hp: 85, speed: 310, stealthDuration: 2000, stealthCooldown: 15000, stealthDamageBonus: 1.5, dodgeChance: 0.05 },
      icon: '🌑'
    },
    holy: {
      id: 'holy', name: '✨ 圣光流', color: '#ffffcc',
      description: '圣光照耀，治愈光环净化黑暗',
      baseStats: { attackSpeed: 1.0, attack: 0.8, hp: 120, speed: 280, healAuraAmount: 1.5, healAuraRadius: 150, bossDamageBonus: 0.3 },
      icon: '✨'
    },
    blood: {
      id: 'blood', name: '🩸 血祭流', color: '#cc0000',
      description: '献祭生命，换取毁灭之力',
      baseStats: { attackSpeed: 1.05, attack: 1.4, hp: 70, speed: 295, bloodRageThreshold: 0.5, bloodRageDamage: 0.7, hpRegen: 1.0 },
      icon: '🩸'
    },
    magnet: {
      id: 'magnet', name: '🧲 磁力流', color: '#cc44cc',
      description: '磁力掌控，吸物品弹子弹',
      baseStats: { attackSpeed: 1.0, attack: 0.85, hp: 105, speed: 285, bulletRepelRadius: 120, bulletRepelChance: 0.3 },
      icon: '🧲'
    },
    mirror: {
      id: 'mirror', name: '🪞 镜之流', color: '#aaccee',
      description: '镜像分身，转移伤害迷惑敌人',
      baseStats: { attackSpeed: 1.0, attack: 0.85, hp: 100, speed: 290, decoyCount: 1, decoyDuration: 4000, damageRedirect: 0.4 },
      icon: '🪞'
    },
    time: {
      id: 'time', name: '⏳ 时之流', color: '#ccbb88',
      description: '操纵时间，减速世界加速自身',
      baseStats: { attackSpeed: 0.9, attack: 0.85, hp: 100, speed: 285, timeSlowAmount: 0.3, timeSlowDuration: 3000, cooldownReduction: 0.2 },
      icon: '⏳'
    },
    fury: {
      id: 'fury', name: '💢 狂怒流', color: '#ff0044',
      description: '低血加攻，绝地反击',
      baseStats: { attackSpeed: 0.8, attack: 1.3, hp: 80, speed: 310, lowHpBonus: 0.5, rageThreshold: 0.3 },
      icon: '💢'
    },
    luck: {
      id: 'luck', name: '🍀 幸运流', color: '#44ff44',
      description: '概率提升，运气爆棚',
      baseStats: { attackSpeed: 1.0, attack: 0.9, hp: 100, speed: 280, luckBonus: 0.2, critRate: 0.1, dropRateBonus: 0.15 },
      icon: '🍀'
    },
    sonic: {
      id: 'sonic', name: '🔊 音波流', color: '#ff88ff',
      description: '音波脉冲，震荡全场',
      baseStats: { attackSpeed: 1.0, attack: 0.85, hp: 100, speed: 285, sonicPulseInterval: 10, sonicDamage: 0.5, sonicRadius: 120 },
      icon: '🔊'
    },
    minion: {
      id: 'minion', name: '👹 魔仆流', color: '#ff4488',
      description: '鲜血收集，魔仆助战',
      baseStats: { attackSpeed: 1.0, attack: 0.8, hp: 110, speed: 275, minionCount: 0, minionDamage: 0.4, bloodOrbDrop: 0.15 },
      icon: '👹'
    },
    data: {
      id: 'data', name: '📊 数据流', color: '#00ffcc',
      description: '弱点扫描，精准打击',
      baseStats: { attackSpeed: 1.0, attack: 1.0, hp: 95, speed: 285, weakPointChance: 0.15, weakPointBonus: 0.5, scanRange: 200 },
      icon: '📊'
    },
    nature: {
      id: 'nature', name: '🌿 自然流', color: '#44ff88',
      description: '自然恢复，生生不息',
      baseStats: { attackSpeed: 1.0, attack: 0.85, hp: 130, speed: 265, regenRate: 0.003, thornDamage: 0.2, vineRoot: 0.1 },
      icon: '🌿'
    },
    psychic: {
      id: 'psychic', name: '🧠 心灵流', color: '#ff44ff',
      description: '心灵标记，预判增伤',
      baseStats: { attackSpeed: 1.0, attack: 1.0, hp: 90, speed: 290, markChance: 0.2, markBonus: 0.4, predictRange: 250 },
      icon: '🧠'
    },
    explosive: {
      id: 'explosive', name: '💥 爆破流', color: '#ff8800',
      description: '爆炸范围，连锁反应',
      baseStats: { attackSpeed: 1.0, attack: 1.1, hp: 85, speed: 285, explosionBonus: 0.3, explosionRadius: 70, chainExplosion: 0.1 },
      icon: '💥'
    },
    mech: {
      id: 'mech', name: '🤖 机械流', color: '#88aaff',
      description: '机器人军团，自动作战',
      baseStats: { attackSpeed: 1.0, attack: 0.9, hp: 115, speed: 270, robotCount: 0, robotDamage: 0.35, repairRate: 0.01 },
      icon: '🤖'
    },
    rune: {
      id: 'rune', name: '🔮 符文流', color: '#ffaa44',
      description: '符文印记，触发效果',
      baseStats: { attackSpeed: 1.0, attack: 0.95, hp: 100, speed: 280, runeDrop: 0.15, runeDuration: 5000, runeEffect: 0.3 },
      icon: '🔮'
    },
    star: {
      id: 'star', name: '⭐ 星辰流', color: '#ffffaa',
      description: '星能蓄力，满层爆发',
      baseStats: { attackSpeed: 1.0, attack: 1.0, hp: 100, speed: 280, starCharge: 0, maxStarCharge: 100, chargeRate: 5 },
      icon: '⭐'
    },
    darkGold: {
      id: 'darkGold', name: '💰 暗金流', color: '#ffcc00',
      description: '击杀额外金币，提升经济',
      baseStats: { attackSpeed: 1.0, attack: 0.9, hp: 100, speed: 280, goldBonus: 0.3, goldOnHit: 1, goldMagnet: 100 },
      icon: '💰'
    },
    storm: {
      id: 'storm', name: '🌪️ 风暴流', color: '#88ffcc',
      description: '风墙护体，龙卷攻击',
      baseStats: { attackSpeed: 1.0, attack: 0.9, hp: 100, speed: 290, windWallRadius: 80, windPushForce: 100, tornadoChance: 0.08 },
      icon: '🌪️'
    },
    soul: {
      id: 'soul', name: '👻 灵魂流', color: '#cc88ff',
      description: '收集灵魂，提升属性',
      baseStats: { attackSpeed: 1.0, attack: 0.9, hp: 100, speed: 280, soulCollect: 0, maxSouls: 50, soulBonus: 0.02 },
      icon: '👻'
    },
    genesis: {
      id: 'genesis', name: '🌌 创世流', color: '#ffffff',
      description: '随机增益，混沌创世',
      baseStats: { attackSpeed: 1.0, attack: 1.0, hp: 100, speed: 280, randomBuffInterval: 60000, buffDuration: 30000 },
      icon: '🌌'
    },
    tech: {
      id: 'tech', name: '⚙️ 科技流', color: '#44ddff',
      description: '技术强化，冷却缩减',
      baseStats: { attackSpeed: 1.0, attack: 1.0, hp: 100, speed: 280, skillBoost: 0.15, cooldownReduction: 0.1, nanoRepair: 0.005 },
      icon: '⚙️'
    },
    chaos: {
      id: 'chaos', name: '🎭 混沌流', color: '#ff44aa',
      description: '随机元素，混沌之力',
      baseStats: { attackSpeed: 1.0, attack: 1.0, hp: 100, speed: 280, randomEffectChance: 0.15, chaosMultiplier: 0.2 },
      icon: '🎭'
    },
    // ===== 新流派 (43) =====
    light: {
      id: 'light', name: '☀️ 光之流', color: '#fff9c4',
      description: '光能汇聚，辐射照耀',
      baseStats: { attackSpeed: 1.0, attack: 1.1, hp: 95, speed: 285, lightCharge: 0, lightBurstDamage: 30 },
      icon: '☀️'
    },
    dark: {
      id: 'dark', name: '🌚 黯影流', color: '#1a1a2e',
      description: '暗影之力，吞噬光芒',
      baseStats: { attackSpeed: 1.0, attack: 1.15, hp: 90, speed: 295, shadowMeld: 0.1, darkBolt: 15 },
      icon: '🌚'
    },
    lava: {
      id: 'lava', name: '🌋 熔岩流', color: '#bf360c',
      description: '熔岩滚滚，灼烧大地',
      baseStats: { attackSpeed: 1.0, attack: 1.1, hp: 110, speed: 265, magmaPoolDamage: 8, magmaPoolRadius: 100 },
      icon: '🌋'
    },
    steam: {
      id: 'steam', name: '♨️ 蒸汽流', color: '#b0bec5',
      description: '蒸汽增压，爆发推进',
      baseStats: { attackSpeed: 1.15, attack: 0.85, hp: 100, speed: 310, steamPressure: 0.1, steamBurstRadius: 120 },
      icon: '♨️'
    },
    dust: {
      id: 'dust', name: '🌫️ 沙尘流', color: '#8d6e63',
      description: '沙尘蔽日，迷乱视野',
      baseStats: { attackSpeed: 1.0, attack: 0.9, hp: 105, speed: 285, dustBlindChance: 0.1, dustSlowAmount: 0.15 },
      icon: '🌫️'
    },
    metal: {
      id: 'metal', name: '⛓️ 钢铁流', color: '#455a64',
      description: '钢铁装甲，坚不可摧',
      baseStats: { attackSpeed: 0.9, attack: 0.95, hp: 140, speed: 260, armorPierce: 0.15, shrapnelCount: 0 },
      icon: '⛓️'
    },
    glass: {
      id: 'glass', name: '💠 玻璃流', color: '#80deea',
      description: '玻璃锋锐，脆弱而致命',
      baseStats: { attackSpeed: 1.1, attack: 1.2, hp: 70, speed: 295, glassShardChance: 0.2, shardDamage: 20 },
      icon: '💠'
    },
    silk: {
      id: 'silk', name: '🧣 丝线流', color: '#f06292',
      description: '丝线缠绕，以柔克刚',
      baseStats: { attackSpeed: 1.0, attack: 0.85, hp: 105, speed: 290, silkSnareChance: 0.1, silkSnareDuration: 2000 },
      icon: '🧣'
    },
    bone: {
      id: 'bone', name: '🦴 骸骨流', color: '#bcaaa4',
      description: '骸骨之力，死灵复苏',
      baseStats: { attackSpeed: 1.0, attack: 0.95, hp: 110, speed: 275, boneSpikeDamage: 10, boneArmor: 0.05 },
      icon: '🦴'
    },
    arrow: {
      id: 'arrow', name: '🎯 箭术流', color: '#ff6d00',
      description: '百步穿杨，精准致命',
      baseStats: { attackSpeed: 1.0, attack: 1.15, hp: 90, speed: 285, arrowPrecision: 0.2, arrowCritBonus: 0.3 },
      icon: '🎯'
    },
    spear: {
      id: 'spear', name: '🔱 长枪流', color: '#00695c',
      description: '枪出如龙，贯穿敌阵',
      baseStats: { attackSpeed: 1.0, attack: 1.1, hp: 105, speed: 275, spearPierceCount: 1, spearRange: 30 },
      icon: '🔱'
    },
    hammer: {
      id: 'hammer', name: '🔨 重锤流', color: '#4e342e',
      description: '重锤砸击，震荡波碎',
      baseStats: { attackSpeed: 0.85, attack: 1.3, hp: 120, speed: 255, hammerStunChance: 0.08, hammerRadius: 30 },
      icon: '🔨'
    },
    whip: {
      id: 'whip', name: '🪢 鞭笞流', color: '#ad1457',
      description: '长鞭横扫，群体打击',
      baseStats: { attackSpeed: 1.05, attack: 0.9, hp: 95, speed: 290, whipChainCount: 1, whipRange: 20 },
      icon: '🪢'
    },
    sword: {
      id: 'sword', name: '⚔️ 剑气流', color: '#78909c',
      description: '剑气纵横，连击无双',
      baseStats: { attackSpeed: 1.1, attack: 1.0, hp: 100, speed: 295, swordComboCount: 0, swordComboBonus: 0.1 },
      icon: '⚔️'
    },
    ax: {
      id: 'ax', name: '🪓 巨斧流', color: '#e64a19',
      description: '巨斧劈砍，摧枯拉朽',
      baseStats: { attackSpeed: 0.9, attack: 1.25, hp: 115, speed: 265, axCleaveRadius: 20, axCleaveDamage: 0.4 },
      icon: '🪓'
    },
    dagger: {
      id: 'dagger', name: '🗡️ 匕首流', color: '#263238',
      description: '匕首迅疾，背刺要害',
      baseStats: { attackSpeed: 1.2, attack: 1.05, hp: 85, speed: 310, daggerBackstabMult: 1.5, daggerCritChance: 0.1 },
      icon: '🗡️'
    },
    staff: {
      id: 'staff', name: '🪄 法杖流', color: '#6a1b9a',
      description: '法杖聚能，魔法洪流',
      baseStats: { attackSpeed: 0.95, attack: 1.1, hp: 95, speed: 280, magicCharge: 0, magicBurstDamage: 40 },
      icon: '🪄'
    },
    bow: {
      id: 'bow', name: '🏹 弓术流', color: '#2e7d32',
      description: '弓开如月，箭射流星',
      baseStats: { attackSpeed: 0.95, attack: 1.2, hp: 90, speed: 285, bowVolleyCount: 0, bowRangeBonus: 20 },
      icon: '🏹'
    },
    wolf: {
      id: 'wolf', name: '🐺 狼群流', color: '#5d4037',
      description: '狼群狩猎，团结协作',
      baseStats: { attackSpeed: 1.05, attack: 1.0, hp: 100, speed: 295, wolfPackAttack: 0.1, wolfPackRadius: 150 },
      icon: '🐺'
    },
    bear: {
      id: 'bear', name: '🐻 熊罴流', color: '#3e2723',
      description: '熊罴之力，厚积薄发',
      baseStats: { attackSpeed: 0.85, attack: 1.15, hp: 150, speed: 255, bearFortify: 0.1, bearRoarRadius: 150 },
      icon: '🐻'
    },
    eagle: {
      id: 'eagle', name: '🦅 鹰击流', color: '#0d47a1',
      description: '鹰击长空，俯冲猎杀',
      baseStats: { attackSpeed: 1.05, attack: 1.0, hp: 90, speed: 310, eagleSwoopDamage: 0.3, eagleSwoopRange: 50 },
      icon: '🦅'
    },
    snake: {
      id: 'snake', name: '🐍 蛇影流', color: '#1b5e20',
      description: '蛇影潜行，毒牙致命',
      baseStats: { attackSpeed: 1.0, attack: 1.0, hp: 95, speed: 295, snakeVenomDamage: 5, snakeVenomDuration: 2500 },
      icon: '🐍'
    },
    lion: {
      id: 'lion', name: '🦁 狮王流', color: '#f9a825',
      description: '狮王威仪，统御战场',
      baseStats: { attackSpeed: 1.0, attack: 1.1, hp: 120, speed: 285, lionAuraDamage: 0.15, lionAuraRadius: 180 },
      icon: '🦁'
    },
    tiger: {
      id: 'tiger', name: '🐯 虎威流', color: '#e65100',
      description: '猛虎下山，势不可挡',
      baseStats: { attackSpeed: 1.05, attack: 1.15, hp: 95, speed: 300, tigerPounceDamage: 0.4, tigerPounceRange: 40 },
      icon: '🐯'
    },
    fox: {
      id: 'fox', name: '🦊 狐魅流', color: '#880e4f',
      description: '狐魅灵巧，以智取胜',
      baseStats: { attackSpeed: 1.1, attack: 0.9, hp: 90, speed: 315, foxDodgeChance: 0.05, foxTrickDamage: 0.2 },
      icon: '🦊'
    },
    crane: {
      id: 'crane', name: '🕊️ 鹤翼流', color: '#006064',
      description: '鹤翼舒展，流水行云',
      baseStats: { attackSpeed: 1.0, attack: 0.95, hp: 100, speed: 300, craneDanceChance: 0.08, craneDanceDuration: 2000 },
      icon: '🕊️'
    },
    dragon: {
      id: 'dragon', name: '🐉 龙神流', color: '#283593',
      description: '龙神之力，毁天灭地',
      baseStats: { attackSpeed: 1.0, attack: 1.2, hp: 110, speed: 280, dragonBreathDamage: 15, dragonBreathRadius: 80 },
      icon: '🐉'
    },
    phoenix: {
      id: 'phoenix', name: '🌅 凤凰流', color: '#b71c1c',
      description: '凤凰涅槃，浴火重生',
      baseStats: { attackSpeed: 1.0, attack: 1.1, hp: 85, speed: 290, phoenixRebirthHp: 0.3, phoenixFireDamage: 10 },
      icon: '🌅'
    },
    nightmare: {
      id: 'nightmare', name: '🌘 梦魇流', color: '#4a148c',
      description: '梦魇侵袭，恐惧蔓延',
      baseStats: { attackSpeed: 1.05, attack: 1.0, hp: 90, speed: 295, nightmareFearChance: 0.06, nightmareFearDuration: 1500 },
      icon: '🌘'
    },
    fate: {
      id: 'fate', name: '🎴 命运流', color: '#33691e',
      description: '命运交织，因果难逃',
      baseStats: { attackSpeed: 1.0, attack: 1.0, hp: 100, speed: 280, fateMarkChance: 0.15, fateMarkBonus: 0.25 },
      icon: '🎴'
    },
    destiny: {
      id: 'destiny', name: '✨ 天命流', color: '#e040fb',
      description: '天命所归，气运加身',
      baseStats: { attackSpeed: 1.0, attack: 1.0, hp: 105, speed: 285, destinyBuffChance: 0.12, destinyBuffAmount: 0.2 },
      icon: '✨'
    },
    karma: {
      id: 'karma', name: '☯️ 因果流', color: '#1de9b6',
      description: '因果循环，善恶有报',
      baseStats: { attackSpeed: 1.0, attack: 1.0, hp: 100, speed: 280, karmaReflect: 0.1, karmaStackBonus: 0.05 },
      icon: '☯️'
    },
    order: {
      id: 'order', name: '⚖️ 秩序流', color: '#1565c0',
      description: '秩序规约，法则掌控',
      baseStats: { attackSpeed: 1.0, attack: 0.95, hp: 110, speed: 275, orderRuneCount: 0, orderRuneDamage: 15 },
      icon: '⚖️'
    },
    truth: {
      id: 'truth', name: '👁️ 真实流', color: '#00acc1',
      description: '真实视野，破妄归真',
      baseStats: { attackSpeed: 1.0, attack: 1.05, hp: 95, speed: 285, trueSightChance: 0.1, trueDamageBonus: 0.2 },
      icon: '👁️'
    },
    lies: {
      id: 'lies', name: '🕸️ 谎言流', color: '#8e24aa',
      description: '编织谎言，迷惑敌人',
      baseStats: { attackSpeed: 1.0, attack: 0.95, hp: 95, speed: 295, liesDeceiveChance: 0.12, liesDeceiveDamage: 0.3 },
      icon: '🕸️'
    },
    forest: {
      id: 'forest', name: '🌲 森林流', color: '#004d40',
      description: '森林庇护，万物生长',
      baseStats: { attackSpeed: 1.0, attack: 0.9, hp: 125, speed: 270, forestRegen: 0.005, forestThornDamage: 0.15 },
      icon: '🌲'
    },
    mountain: {
      id: 'mountain', name: '⛰️ 山岳流', color: '#37474f',
      description: '山岳不动，稳如磐石',
      baseStats: { attackSpeed: 0.9, attack: 1.0, hp: 160, speed: 250, mountainDefense: 0.15, mountainCrush: 0.1 },
      icon: '⛰️'
    },
    river: {
      id: 'river', name: '🏞️ 川流流', color: '#0277bd',
      description: '川流不息，连绵不绝',
      baseStats: { attackSpeed: 1.1, attack: 0.9, hp: 100, speed: 295, riverFlowStack: 0, riverFlowBonus: 0.03 },
      icon: '🏞️'
    },
    ocean: {
      id: 'ocean', name: '🌏 沧海流', color: '#002171',
      description: '沧海深渊，暗流涌动',
      baseStats: { attackSpeed: 1.0, attack: 1.05, hp: 115, speed: 275, oceanDepthDamage: 5, oceanCurrentSlow: 0.1 },
      icon: '🌏'
    },
    desert: {
      id: 'desert', name: '🏜️ 沙漠流', color: '#d4a574',
      description: '炙热沙漠，干涸万物',
      baseStats: { attackSpeed: 1.0, attack: 1.0, hp: 100, speed: 285, desertScorchDamage: 4, desertThirstSlow: 0.1 },
      icon: '🏜️'
    },
    tundra: {
      id: 'tundra', name: '🧊 冻原流', color: '#eceff1',
      description: '冻原冰封，极寒主宰',
      baseStats: { attackSpeed: 1.0, attack: 0.95, hp: 110, speed: 275, tundraFrostChance: 0.1, tundraFrostDuration: 2000 },
      icon: '🧊'
    },
    phantom: {
      id: 'phantom', name: '👻 幻影流', color: '#b8d4ff',
      description: '虚化穿梭，无形杀敌',
      baseStats: { attackSpeed: 1.05, attack: 0.85, hp: 75, speed: 350, dodgeChance: 0.18, critRate: 0.10, critMult: 2.0 },
      icon: '👻'
    },
    chain: {
      id: 'chain', name: '⛓️ 连锁流', color: '#ffcc00',
      description: '闪电跳跃，链式反应',
      baseStats: { attackSpeed: 0.85, attack: 0.85, hp: 110, speed: 285, chainCount: 3, chainDamage: 0.55, critRate: 0.08, critMult: 1.7 },
      icon: '⛓️'
    },
    decay: {
      id: 'decay', name: '☢️ 衰变流', color: '#7fff00',
      description: '辐射侵蚀，缓慢消亡',
      baseStats: { attackSpeed: 0.75, attack: 0.75, hp: 130, speed: 275, decayRate: 0.04, decayDuration: 4, critRate: 0.06, critMult: 1.7 },
      icon: '☢️'
    },
    crystal: {
      id: 'crystal', name: '💎 晶能流', color: '#cc66ff',
      description: '晶碎四散，碎片风暴',
      baseStats: { attackSpeed: 0.9, attack: 1.05, hp: 100, speed: 295, crystalShards: 4, shatterDamage: 0.7, critRate: 0.07, critMult: 2.0 },
      icon: '💎'
    },
    momentum: {
      id: 'momentum', name: '⚡ 势能流', color: '#00ccff',
      description: '疾驰蓄力，动能转化',
      baseStats: { attackSpeed: 1.15, attack: 0.65, hp: 100, speed: 350, momentumRate: 0.06, maxMomentum: 100, critRate: 0.05, critMult: 1.5 },
      icon: '⚡'
    },
    pact: {
      id: 'pact', name: '📜 契约流', color: '#cc3344',
      description: '契约束缚，因果报偿',
      baseStats: { attackSpeed: 0.8, attack: 0.9, hp: 130, speed: 280, contractDuration: 5, maxContracts: 3, contractDamage: 0.25, critRate: 0.08, critMult: 1.8 },
      icon: '📜'
    },
    dream: {
      id: 'dream', name: '🌙 梦境流', color: '#7788dd',
      description: '催眠惑敌，幻境制胜',
      baseStats: { attackSpeed: 0.9, attack: 0.7, hp: 115, speed: 305, sleepChance: 0.12, confuseChance: 0.10, critRate: 0.10, critMult: 1.8 },
      icon: '🌙'
    },
    forge: {
      id: 'forge', name: '🔨 锻炉流', color: '#ff7733',
      description: '战场淬炼，越战越强',
      baseStats: { attackSpeed: 0.7, attack: 0.95, hp: 125, speed: 285, forgeStacksMax: 5, forgeDuration: 8, critRate: 0.06, critMult: 1.8 },
      icon: '🔨'
    },
    rebound: {
      id: 'rebound', name: '↩️ 弹射流', color: '#33ccaa',
      description: '弹跳连击，弹幕反弹',
      baseStats: { attackSpeed: 0.85, attack: 0.8, hp: 105, speed: 315, bounceCount: 3, bounceRetention: 0.65, critRate: 0.08, critMult: 1.6 },
      icon: '↩️'
    },
    shroud: {
      id: 'shroud', name: '🌫️ 迷雾流', color: '#6b5b8f',
      description: '烟雾笼罩，致盲匿踪',
      baseStats: { attackSpeed: 0.8, attack: 0.85, hp: 120, speed: 310, shroudRadius: 150, blindChance: 0.18, blindDuration: 3, critRate: 0.08, critMult: 1.7 },
      icon: '🌫️'
    },
  
} satisfies Record<string, FactionConfig>;
