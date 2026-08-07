/**
 * 数据段 GAME_CONFIG.WEAPONS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 武器升级专属属性（每级成长）。 */
interface WeaponSpecialConfig {
  attr: string;
  base: number;
  perLevel: number;
  [key: string]: unknown;
}

/** 武器配置。 */
interface WeaponConfig {
  id: string;
  name: string;
  icon: string;
  rarity: string;
  description: string;
  pattern: string;
  fireRate: number;
  damage: number;
  bulletSpeed?: number;
  bulletSize?: number;
  bulletColor: string;
  trailColor: string;
  special?: WeaponSpecialConfig;
  fused?: boolean;
  element?: string;
  [key: string]: unknown;
}
export const WEAPONS = {

    normal: {
      id: 'normal', name: '标准弹', icon: '🔫', rarity: 'common',
      description: '标准直射弹幕',
      pattern: 'normal', fireRate: 350, damage: 8, bulletSpeed: 550, bulletSize: 3,
      bulletColor: '#ffff00', trailColor: '#ffaa00',
    },
    homing: {
      id: 'homing', name: '追踪弹', icon: '🎯', rarity: 'uncommon',
      description: '自动追踪最近敌人',
      pattern: 'homing', fireRate: 550, damage: 14, bulletSpeed: 380, bulletSize: 4,
      homingStrength: 0.05, homingRange: 300, bulletColor: '#ff44ff', trailColor: '#cc22cc',
    },
    laser: {
      id: 'laser', name: '激光炮', icon: '⚡', rarity: 'uncommon',
      description: '超高射速直线光束',
      pattern: 'laser', fireRate: 80, damage: 3, bulletSpeed: 1200, bulletSize: 2,
      beamWidth: 3, beamLength: 600, bulletColor: '#00ffff', trailColor: '#0088ff',
    },
    spread: {
      id: 'spread', name: '散射弹', icon: '💫', rarity: 'common',
      description: '扇形散射多发弹幕',
      pattern: 'spread', fireRate: 600, damage: 7, bulletSpeed: 450, bulletSize: 3,
      bulletCount: 5, spreadAngle: 25, bulletColor: '#ff8844', trailColor: '#ff4400',
      special: { attr: 'bulletCount', base: 5, perLevel: 1 },
    },
    orbital: {
      id: 'orbital', name: '浮游炮', icon: '🛰️', rarity: 'rare',
      description: '环绕浮游炮自动射击',
      pattern: 'orbital', fireRate: 450, damage: 5, bulletSpeed: 500, bulletSize: 2,
      orbitRadius: 70, orbitSpeed: 2.5, orbitCount: 4, bulletColor: '#88ddff', trailColor: '#4488cc',
    },
    arc: {
      id: 'arc', name: '电弧链', icon: '⚡', rarity: 'rare',
      description: '雷电链式传导伤害',
      pattern: 'arc', fireRate: 700, damage: 18, chainCount: 3, chainRange: 180,
      chainDamageFalloff: 0.3, bulletColor: '#88ffff', trailColor: '#44aaff',
      special: { attr: 'chainCount', base: 3, perLevel: 1 },
    },
    boomerang: {
      id: 'boomerang', name: '回旋镖', icon: '🪃', rarity: 'uncommon',
      description: '飞出后回旋造成双段伤害',
      pattern: 'boomerang', fireRate: 650, damage: 22, bulletSpeed: 350, bulletSize: 5,
      returnSpeed: 500, range: 350, bulletColor: '#ff9944', trailColor: '#ff6600',
    },
    pierce: {
      id: 'pierce', name: '穿甲弹', icon: '🗡️', rarity: 'uncommon',
      description: '穿透多个敌人',
      pattern: 'pierce', fireRate: 550, damage: 28, bulletSpeed: 650, bulletSize: 4,
      pierceCount: 3, bulletColor: '#ffffff', trailColor: '#cccccc',
      special: { attr: 'pierceCount', base: 3, perLevel: 1 },
    },
    explosive: {
      id: 'explosive', name: '爆破弹', icon: '💣', rarity: 'rare',
      description: '命中爆炸范围伤害',
      pattern: 'explosive', fireRate: 900, damage: 35, bulletSpeed: 400, bulletSize: 6,
      explosionRadius: 70, bulletColor: '#ff4444', trailColor: '#ff0000',
      special: { attr: 'explosionRadius', base: 70, perLevel: 15 },
    },
    wave: {
      id: 'wave', name: '波动炮', icon: '〰️', rarity: 'uncommon',
      description: '波浪形弹道覆盖更广',
      pattern: 'wave', fireRate: 500, damage: 10, bulletSpeed: 450, bulletSize: 3,
      waveAmplitude: 3, waveFrequency: 0.06, bulletsPerWave: 3, bulletColor: '#44ff88', trailColor: '#22aa44',
    },
    missile: {
      id: 'missile', name: '导弹群', icon: '🚀', rarity: 'epic',
      description: '多发追踪导弹爆炸范围伤害',
      pattern: 'missile', fireRate: 750, damage: 40, bulletSpeed: 300, bulletSize: 7,
      homingStrength: 0.04, homingRange: 350, explosionRadius: 80, missileCount: 3, bulletColor: '#ff6622', trailColor: '#ff4400',
    },
    needle: {
      id: 'needle', name: '针弹', icon: '📌', rarity: 'uncommon',
      description: '极速连射穿透针弹',
      pattern: 'needle', fireRate: 120, damage: 4, bulletSpeed: 900, bulletSize: 1.5,
      bulletCount: 2, pierceCount: 2, bulletColor: '#aaffff', trailColor: '#66cccc',
    },
    gravityWell: {
      id: 'gravityWell', name: '重力井', icon: '🌀', rarity: 'rare',
      description: '发射引力井吸引并伤害敌人',
      pattern: 'gravityWell', fireRate: 600, damage: 12, bulletSpeed: 350, bulletSize: 5,
      wellRadius: 100, wellDuration: 3000, pullForce: 80, wellDamage: 8, bulletColor: '#9966cc', trailColor: '#6633aa',
    },
    flame: {
      id: 'flame', name: '火焰喷射', icon: '🔥', rarity: 'uncommon',
      description: '近距离火焰持续灼烧',
      pattern: 'flame', fireRate: 50, damage: 4, bulletSpeed: 350, bulletSize: 8,
      flameLength: 180, flameAngle: 40, burnDamage: 6, burnDuration: 2000, bulletColor: '#ff6600', trailColor: '#ff3300',
    },
    shuriken: {
      id: 'shuriken', name: '手里剑', icon: '🪃', rarity: 'rare',
      description: '旋转飞镖穿透多次',
      pattern: 'shuriken', fireRate: 500, damage: 18, bulletSpeed: 400, bulletSize: 5,
      spinSpeed: 8, pierceCount: 5, orbitRadius: 60, bulletColor: '#aaaacc', trailColor: '#8888aa',
    },
    voidRift: {
      id: 'voidRift', name: '虚空裂隙', icon: '🕳️', rarity: 'epic',
      description: '召唤虚空裂隙持续伤害并斩杀低血量敌人',
      pattern: 'voidRift', fireRate: 800, damage: 8, bulletSpeed: 250, bulletSize: 6,
      riftDuration: 4000, riftDamage: 12, riftRadius: 70, executeThreshold: 0.1, bulletColor: '#440088', trailColor: '#220044',
    },
    lightningBolt: {
      id: 'lightningBolt', name: '雷电', icon: '⚡', rarity: 'epic',
      description: '闪电链式弹射多个敌人',
      pattern: 'lightningBolt', fireRate: 600, damage: 22, bulletSpeed: 1200, bulletSize: 2,
      chainCount: 4, chainRange: 150, chainDamageFalloff: 0.25, boltWidth: 2, bulletColor: '#ffff44', trailColor: '#ffaa00',
      special: { attr: 'chainCount', base: 4, perLevel: 1 },
    },
    iceShard: {
      id: 'iceShard', name: '冰晶', icon: '❄️', rarity: 'rare',
      description: '冰冻减速敌人，击杀碎裂范围伤害',
      pattern: 'iceShard', fireRate: 450, damage: 10, bulletSpeed: 500, bulletSize: 3,
      slowAmount: 0.4, slowDuration: 2000, shatterDamage: 30, shatterRadius: 80, bulletColor: '#88ddff', trailColor: '#4499cc',
    },
    rocketBarrage: {
      id: 'rocketBarrage', name: '火箭弹幕', icon: '💥', rarity: 'legendary',
      description: '扇形火箭弹幕覆盖大范围',
      pattern: 'rocketBarrage', fireRate: 1000, damage: 50, bulletSpeed: 220, bulletSize: 9,
      rocketCount: 5, explosionRadius: 90, spreadAngle: 30, bulletColor: '#ff4444', trailColor: '#cc0000',
    },
    photonBeam: {
      id: 'photonBeam', name: '光子束', icon: '💡', rarity: 'legendary',
      description: '持续光子光束扫射',
      pattern: 'photonBeam', fireRate: 40, damage: 5, bulletSpeed: 1500, bulletSize: 3,
      beamWidth: 8, beamLength: 600, tickRate: 50, bulletColor: '#ffffff', trailColor: '#aaaaff',
    },

    // ---- 融合武器(通过融合系统创建) ----
    plasmaGun: {
      id: 'plasmaGun', name: '等离子机枪', icon: '🔮', rarity: 'legendary', fused: true,
      description: '高射速穿透等离子弹',
      pattern: 'plasmaGun', fireRate: 100, damage: 6, bulletSpeed: 900, bulletSize: 3,
      pierceCount: 2, bulletColor: '#cc44ff', trailColor: '#8844ff',
      special: { attr: 'pierceCount', base: 2, perLevel: 1 },
    },
    smartSpread: {
      id: 'smartSpread', name: '智能散射', icon: '🌟', rarity: 'legendary', fused: true,
      description: '自动追踪扇形弹幕',
      pattern: 'smartSpread', fireRate: 500, damage: 9, bulletSpeed: 420, bulletSize: 3.5,
      bulletCount: 5, spreadAngle: 30, homingStrength: 0.04, homingRange: 350,
      bulletColor: '#ff88ff', trailColor: '#cc44cc',
      special: { attr: 'bulletCount', base: 5, perLevel: 1 },
    },
    teslaOrbital: {
      id: 'teslaOrbital', name: '特斯拉浮游炮', icon: '⚡', rarity: 'legendary', fused: true,
      description: '链式闪电环绕浮游炮',
      pattern: 'teslaOrbital', fireRate: 400, damage: 8, bulletSpeed: 600, bulletSize: 2.5,
      orbitRadius: 75, orbitSpeed: 2.8, orbitCount: 4, chainCount: 2, chainRange: 120,
      bulletColor: '#88ffff', trailColor: '#44ddff',
    },
    phantomBlade: {
      id: 'phantomBlade', name: '幻影之刃', icon: '👻', rarity: 'legendary', fused: true,
      description: '穿透回旋幻影飞刃',
      pattern: 'phantomBlade', fireRate: 550, damage: 30, bulletSpeed: 400, bulletSize: 5,
      pierceCount: 4, returnSpeed: 550, range: 380, bulletColor: '#aaccff', trailColor: '#6688cc',
    },
    shockwave: {
      id: 'shockwave', name: '震荡波', icon: '🌊', rarity: 'legendary', fused: true,
      description: '范围爆炸波动冲击',
      pattern: 'shockwaveWep', fireRate: 700, damage: 25, bulletSpeed: 380, bulletSize: 5,
      waveAmplitude: 4, waveFrequency: 0.05, bulletsPerWave: 4, explosionRadius: 55,
      bulletColor: '#44ffaa', trailColor: '#22cc66',
    },

    // ============ 新: 10 种特殊武器 ============
    flameThrower: {
      id: 'flameThrower', name: '火焰喷射器', icon: '🔥', rarity: 'rare',
      description: '近程扇形火焰，附加燃烧',
      pattern: 'flameThrower', fireRate: 80, damage: 5, bulletSpeed: 400, bulletSize: 10,
      flameAngle: 50, flameCount: 5, burnDamage: 6, burnDuration: 2000, bulletColor: '#ff6600', trailColor: '#ff3300',
    },
    frostCannon: {
      id: 'frostCannon', name: '冰霜炮', icon: '❄️', rarity: 'rare',
      description: '单发冰弹，附加减速',
      pattern: 'frostCannon', fireRate: 600, damage: 20, bulletSpeed: 450, bulletSize: 5,
      slowAmount: 0.5, slowDuration: 3000, bulletColor: '#88ddff', trailColor: '#4499cc',
    },
    lightningGun: {
      id: 'lightningGun', name: '闪电枪', icon: '⚡', rarity: 'epic',
      description: '连锁电弧弹射多个敌人',
      pattern: 'lightningGun', fireRate: 500, damage: 15, bulletSpeed: 1000, bulletSize: 3,
      chainCount: 5, chainRange: 200, bulletColor: '#ffff44', trailColor: '#ffaa00',
      special: { attr: 'chainCount', base: 5, perLevel: 1 },
    },
    rocketLauncher: {
      id: 'rocketLauncher', name: '火箭筒', icon: '🚀', rarity: 'epic',
      description: '单发重型火箭，大范围爆炸',
      pattern: 'rocketLauncher', fireRate: 800, damage: 45, bulletSpeed: 350, bulletSize: 8,
      explosionRadius: 100, bulletColor: '#ff4444', trailColor: '#cc0000',
      special: { attr: 'explosionRadius', base: 100, perLevel: 20 },
    },
    mineLayer: {
      id: 'mineLayer', name: '地雷投放器', icon: '💣', rarity: 'rare',
      description: '移动布雷，敌人触碰爆炸',
      pattern: 'mineLayer', fireRate: 400, damage: 30, bulletSpeed: 200, bulletSize: 4,
      explosionRadius: 80, mineCount: 3, bulletColor: '#ff8844', trailColor: '#cc4400',
    },
    energyWhip: {
      id: 'energyWhip', name: '能量鞭', icon: '🌀', rarity: 'rare',
      description: '360度旋转近程能量鞭',
      pattern: 'energyWhip', fireRate: 300, damage: 12, bulletSpeed: 500, bulletSize: 3,
      whipCount: 8, bulletColor: '#44ffcc', trailColor: '#22cc88',
    },
    sawBlade: {
      id: 'sawBlade', name: '飞锯', icon: '⚙️', rarity: 'uncommon',
      description: '弹射旋转锯片穿透多次',
      pattern: 'sawBlade', fireRate: 400, damage: 15, bulletSpeed: 450, bulletSize: 6,
      spinSpeed: 12, pierceCount: 6, bulletColor: '#cccccc', trailColor: '#888888',
      special: { attr: 'pierceCount', base: 6, perLevel: 2 },
    },
    venomGun: {
      id: 'venomGun', name: '毒液枪', icon: '☠️', rarity: 'uncommon',
      description: '毒雾弹持续中毒伤害',
      pattern: 'venomGun', fireRate: 350, damage: 6, bulletSpeed: 350, bulletSize: 8,
      pierceCount: 2, poisonDamage: 8, poisonDuration: 3500, bulletColor: '#88ff44', trailColor: '#44cc00',
    },
    magnetGun: {
      id: 'magnetGun', name: '磁力枪', icon: '🧲', rarity: 'rare',
      description: '磁力弹吸引附近敌人',
      pattern: 'magnetGun', fireRate: 500, damage: 8, bulletSpeed: 300, bulletSize: 6,
      wellRadius: 150, pullForce: 120, bulletColor: '#ff44ff', trailColor: '#cc22cc',
    },
    blackHoleGen: {
      id: 'blackHoleGen', name: '黑洞发生器', icon: '🕳️', rarity: 'legendary',
      description: '发射黑洞吸入并伤害敌人',
      pattern: 'blackHoleGen', fireRate: 1200, damage: 10, bulletSpeed: 200, bulletSize: 8,
      wellRadius: 200, pullForce: 150, wellDamage: 15, executeThreshold: 0.15, bulletColor: '#6600aa', trailColor: '#440066',
    },

    // ---- 融合武器: 第三代(5 个新) ----
    magmaCannon: {
      id: 'magmaCannon', name: '熔岩炮', icon: '🌋', rarity: 'legendary', fused: true,
      description: '火焰爆破弹附加持续灼烧',
      pattern: 'explosive', fireRate: 850, damage: 40, bulletSpeed: 380, bulletSize: 7,
      explosionRadius: 85, burnDamage: 10, burnDuration: 3000, bulletColor: '#ff4400', trailColor: '#cc2200',
    },
    stormBlade: {
      id: 'stormBlade', name: '风暴之刃', icon: '🌪️', rarity: 'legendary', fused: true,
      description: '高速旋转飞刃附带冰冻减速',
      pattern: 'shuriken', fireRate: 450, damage: 22, bulletSpeed: 450, bulletSize: 5,
      element: 'ice',
      spinSpeed: 10, pierceCount: 6, slowAmount: 0.35, slowDuration: 2000, bulletColor: '#66ddff', trailColor: '#3399cc',
    },
    necroBeam: {
      id: 'necroBeam', name: '死灵光束', icon: '💀', rarity: 'legendary', fused: true,
      description: '虚空激光附带生命吸取和斩杀',
      pattern: 'laser', fireRate: 100, damage: 5, bulletSpeed: 1000, bulletSize: 2.5,
      beamWidth: 4, executeThreshold: 0.12, lifestealOnHit: 0.08, bulletColor: '#8800ff', trailColor: '#440088',
    },
    chainLightningGun: {
      id: 'chainLightningGun', name: '超级连锁闪电', icon: '⚡', rarity: 'legendary', fused: true,
      description: '强化连锁闪电弹射更多敌人',
      pattern: 'lightningBolt', fireRate: 550, damage: 25, bulletSpeed: 1200, bulletSize: 2,
      chainCount: 6, chainRange: 200, chainDamageFalloff: 0.2, bulletColor: '#ffff66', trailColor: '#ffcc00',
    },
    frostMissile: {
      id: 'frostMissile', name: '冰霜导弹', icon: '🧊', rarity: 'legendary', fused: true,
      description: '追踪冰冻导弹爆炸后减速范围敌人',
      pattern: 'thunderMissile', fireRate: 700, damage: 42, bulletSpeed: 320, bulletSize: 7,
      homingStrength: 0.05, homingRange: 380, explosionRadius: 85, slowAmount: 0.45, slowDuration: 2500,
      missileCount: 3, bulletColor: '#88ddff', trailColor: '#4499cc',
    },

    // ============ 25 种新武器: 光束(5) / 投射(5) / 区域(5) / 特殊(5) / 混合(5) ============

    // --- 光束武器 (5) ---
    beamRifle: {
      id: 'beamRifle', name: '光束步枪', icon: '🔫', rarity: 'rare',
      description: '聚焦光束穿透敌人',
      pattern: 'beamRifle', fireRate: 200, damage: 10, bulletSpeed: 800, bulletSize: 2,
      pierceCount: 3, beamWidth: 3, bulletColor: '#44ddff', trailColor: '#2288cc',
    },
    spreadBeam: {
      id: 'spreadBeam', name: '散射光束', icon: '💫', rarity: 'uncommon',
      description: '扇形光束覆盖范围',
      pattern: 'spreadBeam', fireRate: 450, damage: 6, bulletSpeed: 600, bulletSize: 2.5,
      bulletCount: 5, spreadAngle: 20, bulletColor: '#88ff44', trailColor: '#44cc00',
    },
    pulseBeam: {
      id: 'pulseBeam', name: '脉冲光束', icon: '〰️', rarity: 'rare',
      description: '脉冲式光束连射',
      pattern: 'pulseBeam', fireRate: 350, damage: 12, bulletSpeed: 550, bulletSize: 4,
      pulseCount: 3, pulseInterval: 0.15, bulletColor: '#ff88ff', trailColor: '#cc44cc',
    },
    sniperBeam: {
      id: 'sniperBeam', name: '狙击光束', icon: '🎯', rarity: 'epic',
      description: '超远程高伤害狙击',
      pattern: 'sniperBeam', fireRate: 1500, damage: 50, bulletSpeed: 2000, bulletSize: 2,
      beamWidth: 2, bulletColor: '#ffffff', trailColor: '#aaaaff',
    },
    crossBeam: {
      id: 'crossBeam', name: '十字光束', icon: '✚', rarity: 'rare',
      description: '十字形五方向光束',
      pattern: 'crossBeam', fireRate: 500, damage: 8, bulletSpeed: 500, bulletSize: 3,
      beamCount: 5, bulletColor: '#88ddff', trailColor: '#4499cc',
    },

    // --- 投射/近战武器 (5) ---
    buckshot: {
      id: 'buckshot', name: '霰弹枪', icon: '💥', rarity: 'uncommon',
      description: '大范围霰弹散射',
      pattern: 'buckshot', fireRate: 700, damage: 5, bulletSpeed: 400, bulletSize: 2.5,
      pelletCount: 8, spreadAngle: 40, bulletColor: '#ff8844', trailColor: '#cc4400',
    },
    railgun: {
      id: 'railgun', name: '电磁炮', icon: '⚡', rarity: 'epic',
      description: '超高速贯穿电磁弹',
      pattern: 'railgun', fireRate: 1200, damage: 60, bulletSpeed: 2500, bulletSize: 2,
      pierceCount: 10, bulletColor: '#44ffff', trailColor: '#00aaaa',
    },
    slugRound: {
      id: 'slugRound', name: '重弹头', icon: '🔩', rarity: 'uncommon',
      description: '低速高伤害重弹',
      pattern: 'slugRound', fireRate: 900, damage: 35, bulletSpeed: 300, bulletSize: 7,
      bulletColor: '#cc8844', trailColor: '#885522',
    },
    plasmaCutter: {
      id: 'plasmaCutter', name: '等离子切割', icon: '🔪', rarity: 'rare',
      description: '近距离等离子切割刃',
      pattern: 'plasmaCutter', fireRate: 150, damage: 8, bulletSpeed: 350, bulletSize: 6,
      cutCount: 3, cutAngle: 15, bulletColor: '#cc44ff', trailColor: '#8822cc',
    },
    chainSaw: {
      id: 'chainSaw', name: '电锯', icon: '🪚', rarity: 'epic',
      description: '近距离高速旋转切割',
      pattern: 'chainSaw', fireRate: 60, damage: 3, bulletSpeed: 250, bulletSize: 8,
      sawCount: 5, sawAngle: 60, pierceCount: 3, spinSpeed: 15, bulletColor: '#cc8844', trailColor: '#885522',
    },

    // --- 区域/召唤武器 (5) ---
    teslaField: {
      id: 'teslaField', name: '特斯拉场', icon: '⚡', rarity: 'rare',
      description: '部署电场连锁伤害',
      pattern: 'teslaField', fireRate: 600, damage: 6, bulletSpeed: 150, bulletSize: 5,
      chainCount: 3, chainRange: 130, fieldDuration: 3000, bulletColor: '#88ffff', trailColor: '#44aaaa',
    },
    flamePuddle: {
      id: 'flamePuddle', name: '火焰池', icon: '🔥', rarity: 'uncommon',
      description: '留下火焰灼烧地面',
      pattern: 'flamePuddle', fireRate: 500, damage: 4, bulletSpeed: 100, bulletSize: 10,
      puddleDuration: 2000, burnDamage: 6, burnDuration: 2000, bulletColor: '#ff6600', trailColor: '#ff3300',
    },
    frostMine: {
      id: 'frostMine', name: '冰霜雷', icon: '❄️', rarity: 'rare',
      description: '冰冻地雷减速爆炸',
      pattern: 'frostMine', fireRate: 700, damage: 15, bulletSpeed: 180, bulletSize: 5,
      mineCount: 3, explosionRadius: 70, slowAmount: 0.5, slowDuration: 2500, bulletColor: '#88ddff', trailColor: '#4499cc',
    },
    acidSplash: {
      id: 'acidSplash', name: '酸液池', icon: '☠️', rarity: 'uncommon',
      description: '酸液持续腐蚀区域',
      pattern: 'acidSplash', fireRate: 550, damage: 5, bulletSpeed: 200, bulletSize: 8,
      pierceCount: 1, poisonDamage: 6, poisonDuration: 3500, bulletColor: '#88ff44', trailColor: '#44cc00',
    },
    droneSwarm: {
      id: 'droneSwarm', name: '无人机群', icon: '🛸', rarity: 'epic',
      description: '释放追踪无人机群攻击',
      pattern: 'droneSwarm', fireRate: 900, damage: 8, bulletSpeed: 200, bulletSize: 3,
      droneCount: 4, homingStrength: 0.06, homingRange: 350, bulletColor: '#44aa88', trailColor: '#226644',
    },

    // --- 特殊/独特武器 (5) ---
    bouncingBullet: {
      id: 'bouncingBullet', name: '弹射弹', icon: '🏓', rarity: 'uncommon',
      description: '墙壁弹射反弹攻击',
      pattern: 'bouncingBullet', fireRate: 400, damage: 10, bulletSpeed: 450, bulletSize: 3,
      bounceCount: 3, bulletColor: '#ffaa44', trailColor: '#cc7722',
    },
    sonicWave: {
      id: 'sonicWave', name: '音波炮', icon: '🔊', rarity: 'rare',
      description: '扇形音波震荡波',
      pattern: 'sonicWave', fireRate: 600, damage: 14, bulletSpeed: 350, bulletSize: 6,
      waveCount: 7, spreadAngle: 60, bulletColor: '#ff88ff', trailColor: '#cc44cc',
    },
    phaseBlade: {
      id: 'phaseBlade', name: '相位刃', icon: '🌀', rarity: 'epic',
      description: '相位穿梭穿透攻击',
      pattern: 'phaseBlade', fireRate: 500, damage: 20, bulletSpeed: 600, bulletSize: 4,
      pierceCount: 5, waveAmplitude: 2, waveFrequency: 0.08, bulletColor: '#9966ff', trailColor: '#6633cc',
    },
    lifestealBlade: {
      id: 'lifestealBlade', name: '吸血刃', icon: '🩸', rarity: 'rare',
      description: '造成伤害时回复生命',
      pattern: 'lifestealBlade', fireRate: 400, damage: 12, bulletSpeed: 500, bulletSize: 4,
      lifestealPercent: 0.15, bulletColor: '#ff4466', trailColor: '#cc2244',
    },
    delayedBomb: {
      id: 'delayedBomb', name: '延时炸弹', icon: '⏰', rarity: 'rare',
      description: '延时大范围爆炸',
      pattern: 'delayedBomb', fireRate: 1000, damage: 20, bulletSpeed: 250, bulletSize: 8,
      delayTime: 1.5, explosionRadius: 120, bulletColor: '#ff4444', trailColor: '#cc0000',
    },

    // --- 混合/融合武器 (5) ---
    iceFlame: {
      id: 'iceFlame', name: '冰焰双袭', icon: '❄️🔥', rarity: 'legendary',
      description: '冰火交替攻击',
      pattern: 'iceFlame', fireRate: 300, damage: 14, bulletSpeed: 500, bulletSize: 4,
      burnDamage: 8, burnDuration: 2000, slowAmount: 0.4, slowDuration: 2000,
      bulletColor: '#ff8844', trailColor: '#44aaff',
    },
    plasmaStorm: {
      id: 'plasmaStorm', name: '等离子风暴', icon: '🌩️', rarity: 'legendary',
      description: '风暴等离子链式闪电',
      pattern: 'plasmaStorm', fireRate: 550, damage: 18, bulletSpeed: 400, bulletSize: 5,
      chainCount: 4, chainRange: 160, explosionRadius: 50, bulletColor: '#44ffaa', trailColor: '#22cc88',
    },
    voidBeam: {
      id: 'voidBeam', name: '虚空光束', icon: '🕳️', rarity: 'legendary',
      description: '虚空穿透光束斩杀低血量敌人',
      pattern: 'voidBeam', fireRate: 500, damage: 12, bulletSpeed: 600, bulletSize: 3,
      pierceCount: 5, executeThreshold: 0.12, bulletColor: '#6600cc', trailColor: '#440088',
    },
    gravityMissile: {
      id: 'gravityMissile', name: '重力导弹', icon: '🚀🌀', rarity: 'legendary',
      description: '追踪导弹附带引力井',
      pattern: 'gravityMissile', fireRate: 800, damage: 30, bulletSpeed: 280, bulletSize: 7,
      homingStrength: 0.05, explosionRadius: 70, wellRadius: 100, pullForce: 80,
      bulletColor: '#cc6644', trailColor: '#994422',
    },
    thunderBoomerang: {
      id: 'thunderBoomerang', name: '雷霆回旋镖', icon: '⚡🪃', rarity: 'legendary',
      description: '回旋镖链式闪电',
      pattern: 'thunderBoomerang', fireRate: 650, damage: 25, bulletSpeed: 380, bulletSize: 5,
      range: 350, chainCount: 3, chainRange: 140, bulletColor: '#ffff66', trailColor: '#ffaa22',
    },
  
} satisfies Record<string, WeaponConfig>;

/**
 * 数据段 GAME_CONFIG.FACTION_SIGNATURE_WEAPONS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 流派签名武器（升级选项中的主题武器偏好）。 */
interface FactionSignatureWeapons {
  [key: string]: string[];
}
export const FACTION_SIGNATURE_WEAPONS = {

    attackSpeed: ['needle', 'laser', 'plasmaGun'],
    counter: ['boomerang', 'energyWhip', 'pierce'],
    crit: ['pierce', 'railgun', 'sniperBeam'],
    summon: ['orbital', 'droneSwarm', 'teslaOrbital'],
    elemental: ['flame', 'flameThrower', 'magmaCannon'],
    lifesteal: ['lifestealBlade', 'needle', 'homing'],
    shield: ['boomerang', 'pierce', 'energyWhip'],
    poison: ['venomGun', 'acidSplash', 'flamePuddle'],
    ice: ['iceShard', 'frostCannon', 'frostMine'],
    barrage: ['spread', 'buckshot', 'rocketBarrage'],
    gravity: ['gravityWell', 'magnetGun', 'blackHoleGen'],
    void: ['voidRift', 'voidBeam', 'blackHoleGen'],
    thunder: ['arc', 'lightningBolt', 'lightningGun'],
    wind: ['wave', 'sonicWave', 'energyWhip'],
    shadow: ['phantomBlade', 'phaseBlade', 'shuriken'],
    holy: ['photonBeam', 'beamRifle', 'crossBeam'],
    blood: ['lifestealBlade', 'needle', 'chainSaw'],
    magnet: ['magnetGun', 'gravityWell', 'teslaField'],
    mirror: ['boomerang', 'bouncingBullet', 'phaseBlade'],
    time: ['laser', 'pulseBeam', 'delayedBomb'],
    fury: ['chainSaw', 'slugRound', 'explosive'],
    luck: ['homing', 'smartSpread', 'bouncingBullet'],
    sonic: ['sonicWave', 'wave', 'energyWhip'],
    minion: ['orbital', 'droneSwarm', 'missile'],
    data: ['sniperBeam', 'railgun', 'homing'],
    nature: ['wave', 'flamePuddle', 'flame'],
    psychic: ['homing', 'smartSpread', 'missile'],
    explosive: ['explosive', 'rocketLauncher', 'mineLayer'],
    mech: ['droneSwarm', 'teslaField', 'railgun'],
    rune: ['crossBeam', 'arc', 'lightningGun'],
    star: ['photonBeam', 'pulseBeam', 'rocketBarrage'],
    darkGold: ['spread', 'homing', 'missile'],
    storm: ['stormBlade', 'sonicWave', 'plasmaStorm'],
    soul: ['voidRift', 'necroBeam', 'lifestealBlade'],
    genesis: ['plasmaStorm', 'iceFlame', 'iceShard'],
    tech: ['laser', 'beamRifle', 'droneSwarm'],
    chaos: ['iceFlame', 'plasmaStorm', 'bouncingBullet'],
    light: ['photonBeam', 'beamRifle', 'crossBeam'],
    dark: ['voidRift', 'necroBeam', 'phaseBlade'],
    lava: ['flameThrower', 'magmaCannon', 'flamePuddle'],
    steam: ['flame', 'sonicWave', 'wave'],
    dust: ['spread', 'buckshot', 'acidSplash'],
    metal: ['railgun', 'pierce', 'sawBlade'],
    glass: ['shuriken', 'needle', 'iceShard'],
    silk: ['energyWhip', 'wave', 'sonicWave'],
    bone: ['pierce', 'shuriken', 'slugRound'],
    arrow: ['homing', 'pierce', 'sniperBeam'],
    spear: ['pierce', 'railgun', 'phaseBlade'],
    hammer: ['slugRound', 'explosive', 'shockwave'],
    whip: ['energyWhip', 'arc', 'chainSaw'],
    sword: ['phaseBlade', 'pierce', 'shuriken'],
    ax: ['boomerang', 'sawBlade', 'chainSaw'],
    dagger: ['needle', 'shuriken', 'phantomBlade'],
    staff: ['beamRifle', 'pulseBeam', 'crossBeam'],
    bow: ['homing', 'spread', 'buckshot'],
    wolf: ['homing', 'droneSwarm', 'shuriken'],
    bear: ['slugRound', 'chainSaw', 'boomerang'],
    eagle: ['sniperBeam', 'homing', 'missile'],
    snake: ['venomGun', 'acidSplash', 'wave'],
    lion: ['spread', 'buckshot', 'explosive'],
    tiger: ['shuriken', 'phantomBlade', 'phaseBlade'],
    fox: ['boomerang', 'bouncingBullet', 'homing'],
    crane: ['wave', 'energyWhip', 'sonicWave'],
    dragon: ['flameThrower', 'rocketBarrage', 'magmaCannon'],
    phoenix: ['flame', 'iceFlame', 'rocketBarrage'],
    dream: ['phaseBlade', 'homing', 'shuriken'],
    nightmare: ['voidRift', 'necroBeam', 'delayedBomb'],
    fate: ['homing', 'sniperBeam', 'pierce'],
    destiny: ['photonBeam', 'pulseBeam', 'crossBeam'],
    karma: ['boomerang', 'lifestealBlade', 'energyWhip'],
    order: ['crossBeam', 'beamRifle', 'pierce'],
    truth: ['pierce', 'railgun', 'sniperBeam'],
    lies: ['phantomBlade', 'phaseBlade', 'bouncingBullet'],
    forest: ['flamePuddle', 'wave', 'flame'],
    mountain: ['slugRound', 'gravityWell', 'shockwave'],
    river: ['wave', 'homing', 'gravityMissile'],
    ocean: ['gravityWell', 'wave', 'acidSplash'],
    desert: ['flame', 'spread', 'flameThrower'],
    tundra: ['frostCannon', 'iceShard', 'frostMine'],
    phantom: ['phaseBlade', 'phantomBlade', 'shuriken'],
    chain: ['arc', 'lightningGun', 'chainLightningGun'],
    decay: ['venomGun', 'acidSplash', 'voidRift'],
    crystal: ['iceShard', 'shuriken', 'frostMine'],
    momentum: ['boomerang', 'needle', 'shuriken'],
    pact: ['lifestealBlade', 'homing', 'needle'],
    forge: ['chainSaw', 'flameThrower', 'sawBlade'],
    rebound: ['bouncingBullet', 'boomerang', 'thunderBoomerang'],
    shroud: ['phaseBlade', 'phantomBlade', 'shuriken']
  
} satisfies FactionSignatureWeapons;

/**
 * 数据段 GAME_CONFIG.WEAPON_UPGRADE — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 武器升级曲线（1-8 级）。 */
interface WeaponUpgradeConfig {
  maxLevel: number;
  damageMult: number[];
  fireRateMult: number[];
  specialMult: number[];
  descriptions: string[];
  milestones: number[];
  milestoneBonuses: Record<string, { type: string; value: number | boolean }>;
  [key: string]: unknown;
}
export const WEAPON_UPGRADE = {

    maxLevel: 8,
    damageMult:  [1.0, 1.20, 1.42, 1.65, 1.90, 2.15, 2.40, 2.70, 3.0],
    fireRateMult:[1.0, 0.94, 0.88, 0.82, 0.76, 0.70, 0.65, 0.60, 0.55],
    specialMult: [1.0, 1.12, 1.25, 1.38, 1.52, 1.68, 1.85, 2.05, 2.3],
    descriptions: [
      '', '基础', '改良', '精良', '卓越', '大师', '传说', '神话', '超越'
    ],
    milestones: [3, 5, 8],
    // 里程碑真实数值加成(配置驱动):
    //   Lv3 → bulletCount: 弹数 +value
    //   Lv5 → specialMult: 特殊属性乘数 ×value(乘到 getWeaponSpecialMult 结果)
    //   Lv8 → ultimate:    终极清屏(开火时周期性触发全屏 AOE)
    milestoneBonuses: {
      3: { type: 'bulletCount', value: 1 },
      5: { type: 'specialMult', value: 1.5 },
      8: { type: 'ultimate', value: true },
    },
  
} satisfies WeaponUpgradeConfig;
