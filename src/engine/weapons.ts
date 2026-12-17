/**
 * 武器系统：融合武器注册、弹道配置修复、武器管理器与环绕/电弧武器。
 *
 * TS 化说明（v3.1.21）：原先在 src/legacy/weapons.js（1722 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-weapons.mjs）。
 * WeaponManager 有 1200+ 行、涉及射速/散射/追踪/连锁/元素等大量逻辑，
 * 手写重排等于重写全部射击手感。脚本只做类型声明与导出，**方法体未改**。
 *
 * ⚠️ 两个 IIFE 在**模块求值期**执行，且顺序不能变：
 *   1 registerFusedWeapons     往 GAME_CONFIG.WEAPONS 追加融合武器
 *   2 repairWeaponConfigDrift  修正历史上被写坏的属性（如 chainDamage 累积）
 * 它们的副作用直接改 GAME_CONFIG —— 与 config 迁移时 RARITY_WEIGHTS 的模式相同：
 * 数据并非全在字面量里，还有求值期追加。所以本模块必须晚于 globals 注入求值
 * （runtime.ts 的 import 顺序已保证这一点）。
 *
 * 运行时依赖全部收敛到 __deps()（见下），便于换心阶段统一替换。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 收敛而非内联的理由：这些是 legacy 注入的全局（window.*），TS 的 Window
 * 类型里没有它们。包一层既满足类型检查，也把"全局耦合"集中到一个可搜索、
 * 可替换的点。实测把 30+ 处分散引用收成一处。
 */
function __deps(): {
  game: any;
  bulletPatterns: any;
  particles: any;
  factionMods: any;
  frenzy: any;
  grazeOverdrive: any;
  skillManager: any;
  layerBinding: any;
  tryExpandWeaponSlots: any;
  getWeaponSlotCap: any;
  homing: any;
  config: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    game: w.game,
    bulletPatterns: w.BulletPatterns,
    particles: w.ParticleSystem,
    factionMods: w.FACTION_BULLET_MODS,
    frenzy: w.frenzy,
    grazeOverdrive: w.grazeOverdrive,
    skillManager: w._skillManagerRef,
    layerBinding: w.__layerBinding,
    tryExpandWeaponSlots: w.tryExpandWeaponSlots,
    getWeaponSlotCap: w.getWeaponSlotCap,
    homing: w.homingTargets,
    config: w.GAME_CONFIG,
  };
}

// ===== 融合武器注册（由 globals.ts 在 GAME_CONFIG 就位后调用）=====
export function registerFusedWeapons() {
  var W = (__deps().config).WEAPONS;
  if (!W) return;

  if (!W.plagueFlame) {
    W.plagueFlame = {
      id: 'plagueFlame', name: '瘟疫火焰', icon: '☣️', rarity: 'legendary', fused: true,
      description: '穿透毒焰，灼烧并持续中毒',
      pattern: 'plagueFlame', fireRate: 60, damage: 5, bulletSpeed: 400, bulletSize: 6,
      pierceCount: 3, burnDamage: 8, burnDuration: 3000, poisonDamage: 6, poisonDuration: 3500, flameLength: 200,
      bulletColor: '#ccff44', trailColor: '#88cc22',
    };
  }
  if (!W.thunderIce) {
    W.thunderIce = {
      id: 'thunderIce', name: '雷暴冰暴', icon: '🌨️', rarity: 'legendary', fused: true,
      description: '冰冻连锁闪电',
      pattern: 'thunderIce', fireRate: 500, damage: 16, bulletSpeed: 600, bulletSize: 3,
      chainCount: 4, chainRange: 160, slowAmount: 0.5, slowDuration: 2500, shatterDamage: 35, shatterRadius: 90,
      bulletColor: '#aaffff', trailColor: '#66ddff',
    };
  }
  if (!W.deathStorm) {
    W.deathStorm = {
      id: 'deathStorm', name: '死亡风暴', icon: '💀', rarity: 'legendary', fused: true,
      description: '旋转追踪飞刃群',
      pattern: 'deathStorm', fireRate: 600, damage: 15, bulletSpeed: 380, bulletSize: 5,
      missileCount: 4, homingStrength: 0.06, homingRange: 400, spinSpeed: 6, pierceCount: 3,
      bulletColor: '#ddaa44', trailColor: '#aa7722',
    };
  }
  if (!W.singularityBeam) {
    W.singularityBeam = {
      id: 'singularityBeam', name: '奇点投射', icon: '🕳️', rarity: 'legendary', fused: true,
      description: '黑洞光束',
      pattern: 'singularityBeam', fireRate: 500, damage: 10, bulletSpeed: 350, bulletSize: 5,
      wellRadius: 120, wellDuration: 3500, pullForce: 100, wellDamage: 12,
      riftDuration: 3500, riftDamage: 15, riftRadius: 80, executeThreshold: 0.12,
      bulletColor: '#6600aa', trailColor: '#440066',
    };
  }
  if (!W.clusterBomb) {
    W.clusterBomb = {
      id: 'clusterBomb', name: '集束炸弹', icon: '💣', rarity: 'legendary', fused: true,
      description: '引力聚爆火箭',
      pattern: 'clusterBomb', fireRate: 800, damage: 30, bulletSpeed: 300, bulletSize: 7,
      missileCount: 3, explosionRadius: 85, homingStrength: 0.04, homingRange: 350,
      wellRadius: 90, pullForce: 70,
      bulletColor: '#cc6644', trailColor: '#994422',
    };
  }
  if (!W.elementCannon) {
    W.elementCannon = {
      id: 'elementCannon', name: '元素炮', icon: '🌈', rarity: 'legendary', fused: true,
      description: '冰火交替元素弹',
      pattern: 'elementCannon', fireRate: 350, damage: 18, bulletSpeed: 500, bulletSize: 4,
      burnDamage: 7, burnDuration: 2000, slowAmount: 0.4, slowDuration: 2000,
      shatterDamage: 25, shatterRadius: 70,
      bulletColor: '#ff8844', trailColor: '#44aaff',
    };
  }
  if (!W.thunderMissile) {
    W.thunderMissile = {
      id: 'thunderMissile', name: '雷鸣导弹', icon: '⚡', rarity: 'legendary', fused: true,
      description: '闪电连锁追踪导弹',
      pattern: 'thunderMissile', fireRate: 700, damage: 28, bulletSpeed: 320, bulletSize: 6,
      missileCount: 3, homingStrength: 0.05, homingRange: 380, explosionRadius: 75,
      chainCount: 3, chainRange: 140,
      bulletColor: '#ffff66', trailColor: '#ffaa22',
    };
  }
  if (!W.gravityBlade) {
    W.gravityBlade = {
      id: 'gravityBlade', name: '重力飞刃', icon: '🌀', rarity: 'legendary', fused: true,
      description: '引力回旋飞刃',
      pattern: 'gravityBlade', fireRate: 550, damage: 24, bulletSpeed: 380, bulletSize: 5,
      spinSpeed: 7, pierceCount: 4, range: 360, wellRadius: 80, pullForce: 60,
      bulletColor: '#bbaaee', trailColor: '#8866cc',
    };
  }
  if (!W.voidRocket) {
    W.voidRocket = {
      id: 'voidRocket', name: '虚空火箭', icon: '🚀', rarity: 'legendary', fused: true,
      description: '虚空爆炸火箭',
      pattern: 'voidRocket', fireRate: 750, damage: 35, bulletSpeed: 300, bulletSize: 7,
      missileCount: 3, homingStrength: 0.04, homingRange: 350, explosionRadius: 80,
      riftDuration: 3000, riftDamage: 10, riftRadius: 70, executeThreshold: 0.1,
      bulletColor: '#8822cc', trailColor: '#5500aa',
    };
  }
  if (!W.photonNeedle) {
    W.photonNeedle = {
      id: 'photonNeedle', name: '光子针', icon: '💡', rarity: 'legendary', fused: true,
      description: '超高速光子穿透针',
      pattern: 'photonNeedle', fireRate: 90, damage: 5, bulletSpeed: 1400, bulletSize: 1.5,
      bulletCount: 3, pierceCount: 4, beamWidth: 4,
      bulletColor: '#ffffff', trailColor: '#ccccff',
    };
  }

  // ---- 新增融合武器配置 (10种) ----
  if (!W.venomFlame) {
    W.venomFlame = {
      id: 'venomFlame', name: '雷焰喷射', icon: '🔥', rarity: 'legendary', fused: true,
      description: '闪电灼烧火焰',
      pattern: 'venomFlame', fireRate: 55, damage: 6, bulletSpeed: 380, bulletSize: 7,
      flameLength: 200, flameAngle: 35, burnDamage: 8, burnDuration: 2500,
      chainCount: 2, chainRange: 100,
      bulletColor: '#ff8800', trailColor: '#ffaa44',
    };
  }
  if (!W.frostStorm) {
    W.frostStorm = {
      id: 'frostStorm', name: '冰霜风暴', icon: '❄️', rarity: 'legendary', fused: true,
      description: '冰冻旋转飞刃',
      pattern: 'frostStorm', fireRate: 500, damage: 14, bulletSpeed: 420, bulletSize: 5,
      spinSpeed: 7, pierceCount: 3, slowAmount: 0.45, slowDuration: 2500,
      shatterDamage: 30, shatterRadius: 80,
      bulletColor: '#aaddff', trailColor: '#88bbee',
    };
  }
  if (!W.thunderShock) {
    W.thunderShock = {
      id: 'thunderShock', name: '雷霆冲击', icon: '⚡', rarity: 'legendary', fused: true,
      description: '链式电弧波动',
      pattern: 'thunderShock', fireRate: 650, damage: 20, bulletSpeed: 500, bulletSize: 4,
      chainCount: 3, chainRange: 140, waveAmplitude: 3, waveFrequency: 0.05,
      stunDuration: 500,
      bulletColor: '#88ffaa', trailColor: '#44dd88',
    };
  }
  if (!W.holyLight) {
    W.holyLight = {
      id: 'holyLight', name: '圣光洗礼', icon: '✨', rarity: 'legendary', fused: true,
      description: '追踪穿透圣光',
      pattern: 'holyLight', fireRate: 400, damage: 18, bulletSpeed: 600, bulletSize: 4,
      homingStrength: 0.06, homingRange: 400, pierceCount: 3,
      bulletColor: '#ffffcc', trailColor: '#ffeeaa',
    };
  }
  if (!W.shadowNeedle) {
    W.shadowNeedle = {
      id: 'shadowNeedle', name: '暗影飞针', icon: '🌑', rarity: 'legendary', fused: true,
      description: '高速暗影飞针',
      pattern: 'shadowNeedle', fireRate: 100, damage: 6, bulletSpeed: 1000, bulletSize: 2,
      bulletCount: 4, pierceCount: 3, spinSpeed: 6,
      bulletColor: '#8888cc', trailColor: '#6666aa',
    };
  }
  if (!W.electricWave) {
    W.electricWave = {
      id: 'electricWave', name: '电磁波', icon: '🌊', rarity: 'legendary', fused: true,
      description: '电磁波动冲击',
      pattern: 'electricWave', fireRate: 550, damage: 16, bulletSpeed: 480, bulletSize: 4,
      waveAmplitude: 4, waveFrequency: 0.06, chainCount: 2, chainRange: 120,
      bulletColor: '#66ffaa', trailColor: '#44dd88',
    };
  }
  if (!W.napalm) {
    W.napalm = {
      id: 'napalm', name: '凝固汽油弹', icon: '💥', rarity: 'legendary', fused: true,
      description: '燃烧爆炸弹',
      pattern: 'napalm', fireRate: 800, damage: 32, bulletSpeed: 350, bulletSize: 7,
      explosionRadius: 80, burnDamage: 10, burnDuration: 3000, flamePoolRadius: 50,
      bulletColor: '#ff6644', trailColor: '#ff4400',
    };
  }
  if (!W.photonTracker) {
    W.photonTracker = {
      id: 'photonTracker', name: '光子追踪', icon: '🎯', rarity: 'legendary', fused: true,
      description: '自动追踪激光',
      pattern: 'photonTracker', fireRate: 350, damage: 12, bulletSpeed: 800, bulletSize: 3,
      homingStrength: 0.07, homingRange: 450, beamWidth: 4,
      bulletColor: '#ff88ff', trailColor: '#cc66cc',
    };
  }
  if (!W.scatterSatellite) {
    W.scatterSatellite = {
      id: 'scatterSatellite', name: '散射卫星', icon: '🛰️', rarity: 'legendary', fused: true,
      description: '散射浮游炮',
      pattern: 'scatterSatellite', fireRate: 500, damage: 7, bulletSpeed: 450, bulletSize: 3,
      orbitRadius: 75, orbitSpeed: 2.5, orbitCount: 3, bulletCount: 3, spreadAngle: 20,
      bulletColor: '#ddbb88', trailColor: '#bb9966',
    };
  }
  if (!W.piercingExplosive) {
    W.piercingExplosive = {
      id: 'piercingExplosive', name: '穿甲爆弹', icon: '🗡️', rarity: 'legendary', fused: true,
      description: '穿透后爆炸',
      pattern: 'piercingExplosive', fireRate: 750, damage: 25, bulletSpeed: 550, bulletSize: 5,
      pierceCount: 2, explosionRadius: 70, explosionDamage: 20,
      bulletColor: '#ffcccc', trailColor: '#ff8888',
    };
  }

  // ---- 新增融合武器配置 (5种, 融合剂配方产物) ----
  if (!W.infernoVortex) {
    W.infernoVortex = {
      id: 'infernoVortex', name: '炼狱涡旋', icon: '🌪️', rarity: 'legendary', fused: true,
      description: '灼烧回旋冲击波',
      pattern: 'boomerang', fireRate: 700, damage: 24, bulletSpeed: 320, bulletSize: 6,
      range: 380, pierceCount: 2, burnDamage: 10, burnDuration: 3000,
      bulletColor: '#ff8844', trailColor: '#cc4400',
    };
  }
  if (!W.voidRiftBlade) {
    W.voidRiftBlade = {
      id: 'voidRiftBlade', name: '虚空飞刃', icon: '🌀', rarity: 'legendary', fused: true,
      description: '引力吞噬回旋刃',
      pattern: 'gravityBlade', fireRate: 550, damage: 26, bulletSpeed: 380, bulletSize: 5,
      spinSpeed: 7, pierceCount: 4, range: 360, wellRadius: 85, pullForce: 65,
      bulletColor: '#bbaaee', trailColor: '#8866cc',
    };
  }
  if (!W.thunderSpread) {
    W.thunderSpread = {
      id: 'thunderSpread', name: '雷霆散射', icon: '⚡', rarity: 'legendary', fused: true,
      description: '连锁电弧散射弹',
      pattern: 'electricWave', fireRate: 550, damage: 17, bulletSpeed: 480, bulletSize: 4,
      bulletCount: 5, spreadAngle: 25, waveAmplitude: 4, waveFrequency: 0.06,
      chainCount: 3, chainRange: 130,
      bulletColor: '#ffff66', trailColor: '#88ffaa',
    };
  }
  if (!W.laserMissile) {
    W.laserMissile = {
      id: 'laserMissile', name: '雷射导弹', icon: '🚀', rarity: 'legendary', fused: true,
      description: '追踪雷射导弹',
      pattern: 'thunderMissile', fireRate: 700, damage: 28, bulletSpeed: 330, bulletSize: 6,
      missileCount: 3, homingStrength: 0.05, homingRange: 380, explosionRadius: 75,
      bulletColor: '#66ffff', trailColor: '#ffaa22',
    };
  }
  if (!W.frostPierce) {
    W.frostPierce = {
      id: 'frostPierce', name: '冰封穿刃', icon: '🧊', rarity: 'legendary', fused: true,
      description: '冰冻穿透风暴刃',
      pattern: 'frostStorm', fireRate: 550, damage: 18, bulletSpeed: 450, bulletSize: 4,
      pierceCount: 4, slowAmount: 0.45, slowDuration: 2500, shatterDamage: 30, shatterRadius: 80,
      bulletColor: '#aaddff', trailColor: '#ffffff',
    };
  }

  // ---- 新增融合武器配置 (8种, 元素组合扩展) ----
  if (!W.frostLaser) {
    W.frostLaser = {
      id: 'frostLaser', name: '冰霜激光', icon: '❄️', rarity: 'legendary', fused: true,
      description: '极速冻结光束',
      pattern: 'frostCannon', fireRate: 260, damage: 12, bulletSpeed: 800, bulletSize: 4,
      beamWidth: 4, slowAmount: 0.45, slowDuration: 2200,
      bulletColor: '#aaffff', trailColor: '#66ddff',
    };
  }
  if (!W.voidLightning) {
    W.voidLightning = {
      id: 'voidLightning', name: '虚空闪电', icon: '🌩️', rarity: 'legendary', fused: true,
      description: '湮灭连锁电弧',
      pattern: 'plasmaStorm', fireRate: 620, damage: 24, bulletSpeed: 520, bulletSize: 4,
      chainCount: 4, chainRange: 150, explosionRadius: 55, executeThreshold: 0.1,
      bulletColor: '#aa66ff', trailColor: '#5500aa',
    };
  }
  if (!W.holyMissile) {
    W.holyMissile = {
      id: 'holyMissile', name: '圣光导弹', icon: '✨', rarity: 'legendary', fused: true,
      description: '追踪穿透圣光弹',
      pattern: 'holyLight', fireRate: 450, damage: 22, bulletSpeed: 620, bulletSize: 4,
      homingStrength: 0.07, homingRange: 420, pierceCount: 4,
      bulletColor: '#ffffcc', trailColor: '#ffeeaa',
    };
  }
  if (!W.shadowFlame) {
    W.shadowFlame = {
      id: 'shadowFlame', name: '暗影烈焰', icon: '🌑', rarity: 'legendary', fused: true,
      description: '吞噬灼烧暗焰',
      pattern: 'venomFlame', fireRate: 65, damage: 7, bulletSpeed: 400, bulletSize: 7,
      flameLength: 220, pierceCount: 4, burnDamage: 9, burnDuration: 2800,
      bulletColor: '#aa44cc', trailColor: '#660088',
    };
  }
  if (!W.thunderCannon) {
    W.thunderCannon = {
      id: 'thunderCannon', name: '雷暴加农', icon: '☄️', rarity: 'legendary', fused: true,
      description: '连锁爆炸雷霆弹',
      pattern: 'thunderMissile', fireRate: 750, damage: 32, bulletSpeed: 340, bulletSize: 6,
      missileCount: 3, homingStrength: 0.05, explosionRadius: 85, chainCount: 3, chainRange: 140,
      bulletColor: '#ffff66', trailColor: '#ffaa22',
    };
  }
  if (!W.iceGrenade) {
    W.iceGrenade = {
      id: 'iceGrenade', name: '冰霜手雷', icon: '💣', rarity: 'legendary', fused: true,
      description: '冻结爆炸雷阵',
      pattern: 'frostMine', fireRate: 900, damage: 32, bulletSpeed: 320, bulletSize: 6,
      mineCount: 3, explosionRadius: 80, slowAmount: 0.5, slowDuration: 2500,
      bulletColor: '#88ccff', trailColor: '#4488cc',
    };
  }
  if (!W.gravityHoming) {
    W.gravityHoming = {
      id: 'gravityHoming', name: '引力追踪弹', icon: '🌀', rarity: 'legendary', fused: true,
      description: '引力吸引追踪弹',
      pattern: 'gravityMissile', fireRate: 700, damage: 28, bulletSpeed: 360, bulletSize: 6,
      homingStrength: 0.06, explosionRadius: 70, wellRadius: 100, pullForce: 80,
      bulletColor: '#cc99ff', trailColor: '#8844cc',
    };
  }
  if (!W.photonWhip) {
    W.photonWhip = {
      id: 'photonWhip', name: '光子回旋鞭', icon: '💡', rarity: 'legendary', fused: true,
      description: '连锁光子回旋斩',
      pattern: 'thunderBoomerang', fireRate: 620, damage: 24, bulletSpeed: 340, bulletSize: 5,
      range: 380, chainCount: 3, chainRange: 140,
      bulletColor: '#ffffff', trailColor: '#88ccff',
    };
  }

  // ---- 新增常规武器配置 (10种) ----
  if (!W.splitter) {
    W.splitter = {
      id: 'splitter', name: '分裂弹', icon: '🔮', rarity: 'rare', fused: false,
      description: '命中后分裂出追踪碎片',
      pattern: 'splitter', fireRate: 600, damage: 16, bulletSpeed: 420, bulletSize: 5,
      pierceCount: 2,
      bulletColor: '#dd88ff', trailColor: '#9944cc',
    };
  }
  if (!W.bouncer) {
    W.bouncer = {
      id: 'bouncer', name: '弹射弹', icon: '🏓', rarity: 'uncommon', fused: false,
      description: '在敌人之间弹射，伤害递增',
      pattern: 'bouncer', fireRate: 500, damage: 10, bulletSpeed: 500, bulletSize: 4,
      chainCount: 4, chainRange: 150, chainDamageFalloff: -0.15,
      bulletColor: '#44ffcc', trailColor: '#22aa88',
    };
  }
  if (!W.shockRing) {
    W.shockRing = {
      id: 'shockRing', name: '冲击环', icon: '💫', rarity: 'rare', fused: false,
      description: '扩散冲击环推开敌人',
      pattern: 'shockRing', fireRate: 700, damage: 20, bulletSpeed: 300, bulletSize: 3,
      ringCount: 12,
      bulletColor: '#ffffff', trailColor: '#ccccff',
    };
  }
  if (!W.growing) {
    W.growing = {
      id: 'growing', name: '成长弹', icon: '🔴', rarity: 'uncommon', fused: false,
      description: '飞行越远体型越大伤害越高',
      pattern: 'growing', fireRate: 550, damage: 10, bulletSpeed: 350, bulletSize: 3,
      growingScale: 1.6,
      bulletColor: '#ff4444', trailColor: '#cc0000',
    };
  }
  if (!W.warpNeedle) {
    W.warpNeedle = {
      id: 'warpNeedle', name: '跃迁针', icon: '〰️', rarity: 'epic', fused: false,
      description: '跃迁瞬移穿透路径敌人',
      pattern: 'warp', fireRate: 400, damage: 12, bulletSpeed: 600, bulletSize: 2,
      pierceCount: 5,
      bulletColor: '#00ffcc', trailColor: '#008866',
    };
  }
  if (!W.mirrorCannon) {
    W.mirrorCannon = {
      id: 'mirrorCannon', name: '镜像炮', icon: '🪞', rarity: 'rare', fused: false,
      description: '向两侧对称发射弹幕',
      pattern: 'mirror', fireRate: 450, damage: 9, bulletSpeed: 480, bulletSize: 3,
      spreadAngle: 90,
      bulletColor: '#88ddff', trailColor: '#88ddff',
    };
  }
  if (!W.ringNova) {
    W.ringNova = {
      id: 'ringNova', name: '星环碎裂', icon: '💍', rarity: 'epic', fused: false,
      description: '光环扩散后碎裂为追踪碎片',
      pattern: 'ringNova', fireRate: 900, damage: 14, bulletSpeed: 250, bulletSize: 4,
      ringCount: 10, homingStrength: 0.05, homingRange: 350,
      bulletColor: '#ff88dd', trailColor: '#cc44aa',
    };
  }
  if (!W.plasmaWeb) {
    W.plasmaWeb = {
      id: 'plasmaWeb', name: '等离子网', icon: '🕸️', rarity: 'uncommon', fused: false,
      description: '子弹间形成链接构建等离子网',
      pattern: 'plasmaWeb', fireRate: 350, damage: 6, bulletSpeed: 380, bulletSize: 3,
      webCount: 5, chainCount: 3, chainRange: 130,
      bulletColor: '#44ff44', trailColor: '#22aa22',
    };
  }
  if (!W.implosion) {
    W.implosion = {
      id: 'implosion', name: '坍缩星', icon: '💥', rarity: 'legendary', fused: false,
      description: '引力井吸入后坍缩爆炸',
      pattern: 'implosion', fireRate: 1200, damage: 15, bulletSpeed: 200, bulletSize: 10,
      wellRadius: 130, pullForce: 100, explosionRadius: 90, executeThreshold: 0.1,
      bulletColor: '#ff6644', trailColor: '#cc3300',
    };
  }
  if (!W.vitalChain) {
    W.vitalChain = {
      id: 'vitalChain', name: '生命链', icon: '💚', rarity: 'rare', fused: false,
      description: '连锁闪电每次弹射回复生命',
      pattern: 'vitalChain', fireRate: 650, damage: 16, bulletSpeed: 1000, bulletSize: 2,
      chainCount: 5, chainRange: 160, lifestealPercent: 0.1,
      bulletColor: '#44ff88', trailColor: '#22cc44',
    };
  }

  // ---- 新增融合武器配置 (8种, 冰火雷毒光暗组合扩展) ----
  if (!W.sacredFlame) {
    W.sacredFlame = {
      id: 'sacredFlame', name: '圣焰', icon: '🔥', rarity: 'legendary', fused: true,
      description: '圣光灼烧烈焰',
      pattern: 'iceFlame', fireRate: 80, damage: 8, bulletSpeed: 450, bulletSize: 5,
      flameLength: 210, pierceCount: 3, burnDamage: 9, burnDuration: 2600,
      slowAmount: 0.3, slowDuration: 1800,
      bulletColor: '#ffee88', trailColor: '#ffaa44',
    };
  }
  if (!W.frostVoid) {
    W.frostVoid = {
      id: 'frostVoid', name: '虚空冰晶', icon: '🌌', rarity: 'legendary', fused: true,
      description: '冻结湮灭虚空光束',
      pattern: 'frostCannon', fireRate: 300, damage: 14, bulletSpeed: 780, bulletSize: 4,
      beamWidth: 5, slowAmount: 0.5, slowDuration: 2400, executeThreshold: 0.12,
      bulletColor: '#88ddff', trailColor: '#440088',
    };
  }
  if (!W.thunderAcid) {
    W.thunderAcid = {
      id: 'thunderAcid', name: '雷霆酸雨', icon: '☠️', rarity: 'legendary', fused: true,
      description: '连锁腐蚀酸雷',
      pattern: 'plasmaStorm', fireRate: 580, damage: 19, bulletSpeed: 420, bulletSize: 5,
      chainCount: 4, chainRange: 160, explosionRadius: 50,
      poisonDamage: 7, poisonDuration: 3000,
      bulletColor: '#ccff44', trailColor: '#44cc44',
    };
  }
  if (!W.gravityBeam) {
    W.gravityBeam = {
      id: 'gravityBeam', name: '引力光束', icon: '🌀', rarity: 'legendary', fused: true,
      description: '引力牵引光束',
      pattern: 'voidBeam', fireRate: 520, damage: 13, bulletSpeed: 580, bulletSize: 3,
      pierceCount: 5, executeThreshold: 0.12,
      wellRadius: 90, pullForce: 70, wellDamage: 10,
      bulletColor: '#ddbbff', trailColor: '#9966cc',
    };
  }
  if (!W.flameWave) {
    W.flameWave = {
      id: 'flameWave', name: '烈焰波', icon: '🌊', rarity: 'legendary', fused: true,
      description: '灼烧冲击波',
      pattern: 'wave', fireRate: 550, damage: 16, bulletSpeed: 480, bulletSize: 4,
      waveAmplitude: 4, waveFrequency: 0.06, burnDamage: 8, burnDuration: 2500,
      bulletColor: '#ff8844', trailColor: '#44ff88',
    };
  }
  if (!W.iceArc) {
    W.iceArc = {
      id: 'iceArc', name: '冰晶电弧', icon: '⚡', rarity: 'legendary', fused: true,
      description: '冻结连锁电弧',
      pattern: 'thunderIce', fireRate: 480, damage: 15, bulletSpeed: 620, bulletSize: 3,
      chainCount: 4, chainRange: 150, slowAmount: 0.5, slowDuration: 2500,
      shatterDamage: 32, shatterRadius: 85,
      bulletColor: '#aaffff', trailColor: '#88ffff',
    };
  }
  if (!W.venomVoid) {
    W.venomVoid = {
      id: 'venomVoid', name: '剧毒虚空', icon: '☣️', rarity: 'legendary', fused: true,
      description: '吞噬毒爆虚空',
      pattern: 'singularityBeam', fireRate: 480, damage: 9, bulletSpeed: 360, bulletSize: 5,
      wellRadius: 110, wellDuration: 3200, pullForce: 90, wellDamage: 11,
      riftDuration: 3200, riftDamage: 14, riftRadius: 75, executeThreshold: 0.12,
      poisonDamage: 8, poisonDuration: 3200,
      bulletColor: '#88cc44', trailColor: '#440088',
    };
  }
  if (!W.blastShuriken) {
    W.blastShuriken = {
      id: 'blastShuriken', name: '爆裂手里剑', icon: '💥', rarity: 'legendary', fused: true,
      description: '旋转爆炸飞刃',
      pattern: 'deathStorm', fireRate: 620, damage: 18, bulletSpeed: 400, bulletSize: 5,
      missileCount: 4, homingStrength: 0.06, homingRange: 380, spinSpeed: 6, pierceCount: 2,
      explosionRadius: 60, explosionDamage: 15,
      bulletColor: '#ffaa66', trailColor: '#cc4400',
    };
  }
}


// ===== 配置漂移修复（必须在注册之后调用）=====
export function repairWeaponConfigDrift() {
  var W = (__deps().config) && (__deps().config).WEAPONS;
  if (!W) return;
  var caps = { chainDamage: 2.5, pierceCount: 15, bounceCount: 8 };
  for (var id in W) {
    if (!W.hasOwnProperty(id)) continue;
    var w = W[id];
    if (w.chainDamage !== undefined && w.chainDamage > caps.chainDamage) {
      w.chainDamage = Math.min(w.chainDamage, caps.chainDamage);
      if (w.chainCount >= 4) w.chainDamage = 0.5;
    }
    if (w.pierceCount > caps.pierceCount) w.pierceCount = caps.pierceCount;
    if (w.bounceCount > caps.bounceCount) w.bounceCount = caps.bounceCount;
  }
}


// ===== 纯函数：子弹速度解析 =====
export function resolvePlayerBulletSpeed(weaponSpeed: any, stats: any) {
  var b = (__deps().config).BALANCE;
  var base = weaponSpeed || b.PLAYER_BULLET_SPEED_DEFAULT || 520;
  var mod = stats && stats.bulletSpeed;
  if (!mod) return base;
  if (mod >= 80) return mod;
  if (mod < 2) return base * (1 + mod);
  return base * mod;
}

// ===== 武器管理器 =====
export class WeaponManager {
  // 字段在 constructor 里动态赋值（约 30 个），先放行索引签名。
  // 精确声明留给后续按功能收窄；本轮的判据是"行为不变"。
  [k: string]: any;

  /**
   * @param {object} player - 此武器管理器所挂载的 Player 实体
   */
  constructor(player: any) {
    this.player = player;

    var maxWeapon = (__deps().config).BALANCE.MAX_WEAPON_SLOTS || 6;
    var maxPassive = (__deps().config).BALANCE.MAX_PASSIVE_SLOTS || 6;
    this.maxWeaponSlots = maxWeapon;
    this.maxPassiveSlots = maxPassive;

    /** @type {Array<{weaponId:string, level:number, fireTimer:number}>} */
    this.weaponSlots = new Array((__deps().config).BALANCE.MAX_WEAPON_SLOT_TOTAL || 8).fill(null);
    /** @type {Array<{weaponId:string, level:number}>} */
    this.passiveSlots = new Array((__deps().config).BALANCE.MAX_PASSIVE_SLOT_TOTAL || 8).fill(null);
    /** @type {OrbitalDrone[]} 活跃的轨道无人机实体 */
    this.orbitals = [];

    // B6: 快速切换聚焦武器槽(-1 = 无聚焦)
    this.focusedSlot = -1;

    // DPS 追踪: weaponId -> totalDamage
    this._dpsData = {};

    // Lv8 里程碑「终极清屏」的冷却计时(performance.now 时间戳,0 = 从未触发)
    this._lastUltimateClearAt = 0;
  }

  /**
   * 重置 DPS 追踪数据(新对局时调用)。
   */
  resetDpsData() {
    this._dpsData = {};
  }

  /**
   * 记录某武器造成的伤害,用于 DPS 统计面板。
   * @param {string} weaponId
   * @param {number} amount
   */
  recordDamage(weaponId: any, amount: any) {
    if (!this._dpsData[weaponId]) this._dpsData[weaponId] = 0;
    this._dpsData[weaponId] += amount;
  }

  // ============================================================
  //  向后兼容的 GETTER
  // ============================================================

  /**
   * 返回首个已装备的武器 ID,若未装备任何武器则返回 'normal'。
   * @returns {string}
   */
  get currentWeapon() {
    for (var i = 0; i < this.weaponSlots.length; i++) {
      if (this.weaponSlots[i]) return this.weaponSlots[i].weaponId;
    }
    return 'normal';
  }

  // ============================================================
  //  武器槽管理
  // ============================================================

  _initialFireTimer(cfg: any) {
    return 0;
  }

  /**
   * @returns {number} 所有槽位已满时返回 -1
   */
  _findEmptySlot() {
    var cap = (typeof (__deps().getWeaponSlotCap) === 'function')
      ? (__deps().getWeaponSlotCap)()
      : ((__deps().config).BALANCE.MAX_WEAPON_SLOT_TOTAL || 8);
    var limit = Math.min(this.maxWeaponSlots || this.weaponSlots.length, cap);
    if (typeof (__deps().tryExpandWeaponSlots) === 'function' && limit > this.weaponSlots.length) {
      (__deps().tryExpandWeaponSlots)(limit);
    }
    for (var i = 0; i < Math.min(limit, this.weaponSlots.length); i++) {
      if (!this.weaponSlots[i]) return i;
    }
    if (this.weaponSlots.length < cap && typeof (__deps().tryExpandWeaponSlots) === 'function') {
      (__deps().tryExpandWeaponSlots)(this.weaponSlots.length + 1);
      return this.weaponSlots.length - 1;
    }
    return -1;
  }

  /**
   * 将武器分配到第一个空槽位。
   * 若武器已在某槽位中,则返回该槽位索引。
   * @param {string} weaponId - (__deps().config).WEAPONS 中的键
   * @returns {number} 槽位索引,失败则返回 -1
   */
  setWeapon(weaponId: any) {
    var cfg = (__deps().config).WEAPONS[weaponId];
    if (!cfg) return -1;

    // 检查是否已装备
    for (var i = 0; i < this.weaponSlots.length; i++) {
      if (this.weaponSlots[i] && this.weaponSlots[i].weaponId === weaponId) {
        return i;
      }
    }

    var idx = this._findEmptySlot();
    if (idx === -1) return -1;

    this.weaponSlots[idx] = {
      weaponId: weaponId,
      level: 1,
      fireTimer: this._initialFireTimer(cfg)
    };

    // 为轨道型武器设置轨道状态
    if (weaponId === 'orbital' || weaponId === 'teslaOrbital') {
      this._initOrbitals(weaponId);
    }

    return idx;
  }

  /**
   * 将武器分配到指定槽位。
   * 当 weaponId 为 null 时,仅将槽位标记为可用(空)——由
   * SkillManager._assignSlot('weapon') 在槽位扩展时调用。
   * @param {string|null} weaponId
   * @param {number} slotIndex
   * @returns {boolean} 是否成功
   */
  addWeaponToSlot(weaponId: any, slotIndex: any) {
    if (slotIndex < 0 || slotIndex >= this.weaponSlots.length) return false;
    var maxSlots = this.maxWeaponSlots || this.weaponSlots.length;
    if (slotIndex >= maxSlots) return false;

    // null weaponId = 仅将槽位标记为已解锁(空槽)
    if (weaponId === null) {
      this.weaponSlots[slotIndex] = null;
      return true;
    }

    var cfg = (__deps().config).WEAPONS[weaponId];
    if (!cfg) return false;

    this.weaponSlots[slotIndex] = {
      weaponId: weaponId,
      level: 1,
      fireTimer: this._initialFireTimer(cfg)
    };

    if (weaponId === 'orbital' || weaponId === 'teslaOrbital') {
      this._initOrbitals(weaponId);
    }
    return true;
  }

  /**
   * 移除指定槽位索引处的武器。
   * @param {number} slotIndex
   * @returns {boolean} 是否成功
   */
  removeWeaponFromSlot(slotIndex: any) {
    if (slotIndex < 0 || slotIndex >= this.weaponSlots.length) return false;
    var slot = this.weaponSlots[slotIndex];
    if (!slot) return false;

    if (slot.weaponId === 'orbital' || slot.weaponId === 'teslaOrbital') {
      this._cleanupOrbitals();
    }

    this.weaponSlots[slotIndex] = null;
    return true;
  }

  /**
   * 检查某武器是否装备在任意槽位中。
   * @param {string} weaponId
   * @returns {boolean}
   */
  hasWeapon(weaponId: any) {
    for (var i = 0; i < this.weaponSlots.length; i++) {
      if (this.weaponSlots[i] && this.weaponSlots[i].weaponId === weaponId) return true;
    }
    return false;
  }

  /**
   * 获取槽位数据供 UI 显示。
   * 返回含 index, weaponId, level, name, icon, description 的对象数组。
   * @returns {Array<object|null>}
   */
  getSlots() {
    var limit = this.maxWeaponSlots || this.weaponSlots.length;
    var out: any[] = [];
    for (var index = 0; index < limit; index++) {
      var slot = this.weaponSlots[index];
      if (!slot) { out.push(null); continue; }
      var cfg = (__deps().config).WEAPONS[slot.weaponId];
      out.push({
        index: index,
        weaponId: slot.weaponId,
        level: slot.level,
        name: cfg ? cfg.name : slot.weaponId,
        icon: cfg ? (cfg.icon || '🔫') : '🔫',
        description: cfg ? cfg.description : ''
      });
    }
    return out;
  }

  // B6: 快速切换 — 设置/清除聚焦武器槽
  /**
   * 设置聚焦武器槽(0 起始索引,-1 表示清除)。
   * @param {number} slotIndex - 要聚焦的槽位索引,或 -1 取消聚焦
   */
  setFocusedSlot(slotIndex: any) {
    if (slotIndex >= 0 && slotIndex < this.weaponSlots.length && this.weaponSlots[slotIndex]) {
      this.focusedSlot = slotIndex;
    } else {
      this.focusedSlot = -1;
    }
  }

  /**
   * 获取当前聚焦的槽位索引。
   * @returns {number} 未聚焦时返回 -1
   */
  getFocusedSlot() {
    return this.focusedSlot;
  }

  /**
   * 切换某个槽位的聚焦状态(再次按同一数字键取消聚焦)。
   * @param {number} slotIndex
   */
  toggleFocusedSlot(slotIndex: any) {
    if (this.focusedSlot === slotIndex) {
      this.focusedSlot = -1;
    } else {
      this.setFocusedSlot(slotIndex);
    }
  }

  // ============================================================
  //  主更新循环 — 独立迭代所有武器槽
  // ============================================================

  /**
   * 每帧由 player.update() 调用。
   * 为每个武器槽累加开火计时器并独立开火。
   * @param {number} dt - 以秒为单位的增量时间
   */
  update(dt: any) {
    if (this.focusedSlot >= 0 && (!this.weaponSlots[this.focusedSlot] || this.focusedSlot >= (this.maxWeaponSlots || this.weaponSlots.length))) {
      this.focusedSlot = -1;
    }
    var stats = this._getStats();
    var dtMs = dt * 1000;
    var hasOrbital = false;

    for (var i = 0; i < this.weaponSlots.length; i++) {
      if (i >= (this.maxWeaponSlots || this.weaponSlots.length)) break;
      var slot = this.weaponSlots[i];
      if (!slot) continue;

      var cfg = (__deps().config).WEAPONS[slot.weaponId];
      if (!cfg) continue;

      // 轨道武器通过它们自己独立的无人机系统开火
      if (slot.weaponId === 'orbital' || slot.weaponId === 'teslaOrbital') {
        hasOrbital = true;
        continue;
      }

      // 常规武器: 计算此武器的有效射速
      var effectiveFireRate = cfg.fireRate * (stats.attackSpeed || 1);
      if (stats.cooldownReduction && stats.cooldownReduction > 0) {
        effectiveFireRate *= (1 - Math.min(stats.cooldownReduction, 0.9));
      }
      var skillMgr = this._getSkillManager();
      if (skillMgr) {
        effectiveFireRate *= skillMgr.getWeaponFireRateMult(slot.weaponId);
      }
      // 杀潮：连续清场时的射速过载窗口（src/data/frenzy.ts）。
      // 最多 +45%，且断手后自动衰减 —— 放大已有 build，不替代 build。
      if ((__deps().frenzy)) {
        try { effectiveFireRate /= (__deps().frenzy).fireRateMul(); } catch (e) { /* ignore */ }
      }
      // v3.2 过载爆发：激活期间射速 +35%
      if ((__deps().grazeOverdrive)) {
        try {
          var _goFx = (__deps().grazeOverdrive).effects();
          if (_goFx && _goFx.fireRateMultiplier > 1) {
            effectiveFireRate /= _goFx.fireRateMultiplier;
          }
        } catch (e) { /* ignore */ }
      }
      // Focus fire trades some coverage for stronger single-target pressure.
      if (this.focusedSlot === i) effectiveFireRate /= 1.3;
      if (effectiveFireRate < 30) effectiveFireRate = 30;

      // 每个槽位有自己独立的开火计时器
      slot.fireTimer += dtMs;
      // 防止"长时间累积后一帧补射海量子弹"：把计时器夹在合理上限内
      // （最多攒 3 发的时间），这是泄漏保护，不是限速。
      var _maxAccum = effectiveFireRate * 3;
      if (slot.fireTimer > _maxAccum) slot.fireTimer = _maxAccum;

      var shotsThisFrame = 0;
      /*
       * 单帧补射上限从 1 提到 4。
       *
       * 旧实现写死 1：计时器在一帧里攒够 5 发的时间只补 1 发，剩下 4 发的
       * 时间戳就留在 fireTimer 里 —— 下一帧继续攒，再补 1 发…… 稳态下
       * 实际 DPS 被死死压在"每帧 1 发/槽"，射速堆到 30ms 和堆到 90ms
       * 打出来一模一样。这就是用户报的"武器多了/打久了子弹像被吞掉"：
       * 不是弹体没生成，而是**开火请求被计时器吸收**。
       *
       * 提到 4 的理由：高射速 build 一帧需要补 2-3 发才能跟上 240Hz 之下
       * 60fps 的帧宽（16.7ms / 30ms ≈ 0.55 发，配合多重弹也不过 3 发）。
       * 4 足够跟上正常区间；真正的爆发仍由 _canFirePlayerBullet 的
       * 每帧子弹预算（16×5=80）与实体上限兜住，不会失控。
       */
      var maxShots = 4;
      while (slot.fireTimer >= effectiveFireRate && shotsThisFrame < maxShots) {
        if (!this._canFirePlayerBullet()) break;
        slot.fireTimer -= effectiveFireRate;
        this._fireWeapon(slot.weaponId, cfg, stats);
        shotsThisFrame++;
      }
      /*
       * 预算用尽（_canFirePlayerBullet 拒绝）时，把 fireTimer 回拨到
       * "刚好够下一次开火"，而不是让它继续累积。
       *
       * 否则：预算满 → 这一帧不开火 → 计时器攒到 3 发上限 → 下一帧预算
       * 一恢复就要连补 3 发，又立刻撞上限，形成"永久吞弹"的死循环。
       * 回拨之后，射速被削成"预算允许的最大值"，而不是被吞成 0。
       */
      if (slot.fireTimer > effectiveFireRate * 3) slot.fireTimer = effectiveFireRate * 3;
    }

    // 若任意槽位有轨道武器,则更新一次轨道无人机
    if (hasOrbital && this.orbitals.length > 0) {
      this._updateOrbitals(dt, stats);
    }
  }

  // ============================================================
  //  流派子弹修正
  // ============================================================

  /**
   * 获取要应用于每颗发射子弹的流派专属修正。
   * 由 _fireWeapon 调用,根据玩家流派增强子弹。
   * @param {string} factionId
   * @returns {object|null} 修正属性,或 null
   */
  _getFactionBulletModifiers(factionId: any) {
    if ((__deps().factionMods) && (__deps().factionMods)[factionId]) {
      return (__deps().factionMods)[factionId];
    }
    return null;
  }

  _canFirePlayerBullet() {
    // 每帧子弹预算按「真实子弹数」计: 上限 = 每帧基础开火配额 × 5(约 100),
    // 使多重射击/里程碑加成后的额外子弹也计入预算,避免一帧创建海量弹体。
    var base = ((__deps().config).BALANCE && (__deps().config).BALANCE.MAX_PLAYER_BULLETS_PER_FRAME) || 16;
    var cap = base * 5;
    this._bulletsThisFrame = this._bulletsThisFrame || 0;
    return this._bulletsThisFrame < cap;
  }

  /**
   * 本帧还能再发几颗子弹（用于 maxShots 的配额换算）。
   *
   * 为什么需要：maxShots 是按"次开火"计的，而预算按"颗子弹"计的。
   * 一次多弹武器（buckshot 8 发）会瞬间吃掉 8 点预算，于是"允许 4 次
   * 开火"实际可能只能发 1 次。把配额换算成"按剩余预算折算的开火次数"，
   * 才不会出现"射速高的武器把预算一次吃光、别的槽位全被吞"。
   */
  _remainingBulletBudget() {
    var base = ((__deps().config).BALANCE && (__deps().config).BALANCE.MAX_PLAYER_BULLETS_PER_FRAME) || 16;
    var cap = base * 5;
    return Math.max(0, cap - (this._bulletsThisFrame || 0));
  }

  _notePlayerBulletFired(count: any) {
    // count 为该次开火发射的真实子弹数(主弹 + 额外弹);不传时回退为 1。
    this._bulletsThisFrame = (this._bulletsThisFrame || 0) + (count || 1);
  }

  // 在游戏循环帧开始时调用(来自 main.js)
  resetFrameBulletBudget() {
    this._bulletsThisFrame = 0;
  }

  // ============================================================
  //  核心开火 — 每种武器的弹道分发(从旧 fire() 中抽取)
  // ============================================================

  /**
   * 按配置 ID 发射特定武器。
   * @param {string} weaponId
   * @param {object} cfg - 武器配置
   * @param {object} stats - 玩家属性
   */
  _fireWeapon(weaponId: any, cfg: any, stats: any) {
    if (!this._canFirePlayerBullet()) return;
    if (!cfg) {
      cfg = (__deps().config).WEAPONS[weaponId];
      if (!cfg) return;
    }
    if (!stats) stats = this._getStats();

    // 开火期工作配置 — 复用每个实例的临时对象,使这条热路径
    // 永不分配内存。绝不修改 (__deps().config).WEAPONS(chainDamage 曾
    // 累积 → 冻结);baseCfg 保持只读。
    var baseCfg = cfg;
    var fireCfg = this._fireCfg;
    if (!fireCfg) fireCfg = this._fireCfg = {};
    var _k;
    // 丢弃上一个武器定义、而此配置未定义的字段,以免
    // 复用临时对象在不同武器之间泄漏状态。
    for (_k in fireCfg) {
      if (!(_k in baseCfg)) delete fireCfg[_k];
    }
    for (_k in baseCfg) {
      fireCfg[_k] = baseCfg[_k];
    }
    cfg = fireCfg;

    var x = this.player ? this.player.x : 0;
    var y = this.player ? this.player.y : 0;

    // 经属性修正后的数值
    var dmg = (cfg.damage || 1) * (stats.attack || 1);
    var skillMgr = this._getSkillManager();
    if (skillMgr) {
      dmg *= skillMgr.getWeaponDamageMult(weaponId);
    }
    var spd = resolvePlayerBulletSpeed(cfg.bulletSpeed, stats);
    var size = (cfg.bulletSize || 3) * (stats.bulletSize || 1);
    // 流派专属子弹颜色: 武器颜色叠加流派颜色
    var factionColor = (this.player && this.player.factionColor) ? this.player.factionColor : null;
    var color = cfg.bulletColor || factionColor || '#ffffff';
    var trail = cfg.trailColor || color;

    // === 武器特殊属性成长 ===
    // 仅对声明了 special 字段的武器生效: 按武器等级缩放其专属属性。
    // value = (base + perLevel*(lvl-1)) * WEAPON_UPGRADE.specialMult(lvl);
    // 计数属性(连锁/穿透/弹数)取整, 爆炸半径保留小数。
    // 修改的是 fireCfg 临时副本, 不触碰 (__deps().config).WEAPONS。
    // 放在流派修正之前, 使 factionMods 的 Math.max 下限语义保持不变。
    if (skillMgr && cfg.special) {
      var spec = cfg.special;
      var specVal = (spec.base + spec.perLevel * Math.max(0, skillMgr.getWeaponLevel(weaponId) - 1))
        * skillMgr.getWeaponSpecialMult(weaponId);
      if (spec.attr === 'chainCount' || spec.attr === 'pierceCount' || spec.attr === 'bulletCount') {
        specVal = Math.round(specVal);
      }
      cfg[spec.attr] = specVal;
    }

    // === 里程碑加成: Lv3 弹数 +1 ===
    // 读取 WEAPON_UPGRADE.milestoneBonuses 配置,修改 fireCfg 临时副本。
    // 放在特殊属性成长之后,使加成叠加在成长值之上。
    // 弹数加成按弹道分两条路由:
    //   - spread 家族(spread/smartSpread/spreadBeam/photonNeedle/shadowNeedle/
    //     scatterSatellite)以 cfg.bulletCount 分发子弹 → 直接叠加到 bulletCount;
    //   - 其余单发/激光/追踪/穿透/回旋/波/爆炸/火焰等弹道不读取 bulletCount,
    //     加成计入 milestoneExtraBullets,在开火末尾随 _fireExtraBullets 发射,
    //     使「弹道+1」对这类武器也真正可见。
    var msBulletBonus = skillMgr ? skillMgr.getWeaponMilestoneBonus(weaponId, 'bulletCount') : 0;
    var milestoneExtraBullets = 0;
    if (msBulletBonus > 0) {
      var _isSpreadFamily = (cfg.pattern === 'spread' || cfg.pattern === 'smartSpread' ||
        cfg.pattern === 'spreadBeam' || cfg.pattern === 'photonNeedle' ||
        cfg.pattern === 'shadowNeedle' || cfg.pattern === 'scatterSatellite');
      if (_isSpreadFamily) {
        cfg.bulletCount = (cfg.bulletCount || 5) + msBulletBonus;
      } else {
        // 非 spread 家族: 里程碑弹数并入末尾的额外子弹(见 _fireExtraBullets 路由)
        milestoneExtraBullets += msBulletBonus;
      }
    }

    // === 流派子弹修正 ===
    var playerFactionId = (this.player && this.player.factionId) ? this.player.factionId : null;
    var factionMods = this._getFactionBulletModifiers(playerFactionId);
    if (factionMods) {
      if (factionMods.chainCount !== undefined)    cfg.chainCount    = Math.max(cfg.chainCount    || 0, factionMods.chainCount);
      if (factionMods.chainRange !== undefined)    cfg.chainRange    = Math.max(cfg.chainRange    || 0, factionMods.chainRange);
      if (factionMods.chainDamage !== undefined)   cfg.chainDamage   = (baseCfg.chainDamage || 0.5) + (factionMods.chainDamage || 0);
      if (factionMods.slowAmount !== undefined)    cfg.slowAmount    = Math.max(cfg.slowAmount    || 0, factionMods.slowAmount);
      if (factionMods.slowDuration !== undefined)  cfg.slowDuration  = Math.max(cfg.slowDuration  || 0, factionMods.slowDuration);
      if (factionMods.freezeChance !== undefined)  cfg.freezeChance  = Math.max(cfg.freezeChance  || 0, factionMods.freezeChance);
      if (factionMods.burnDamage !== undefined)    cfg.burnDamage    = Math.max(cfg.burnDamage    || 0, factionMods.burnDamage);
      if (factionMods.burnDuration !== undefined)  cfg.burnDuration  = Math.max(cfg.burnDuration  || 0, factionMods.burnDuration);
      if (factionMods.poisonDamage !== undefined)  cfg.poisonDamage  = Math.max(cfg.poisonDamage  || 0, factionMods.poisonDamage);
      if (factionMods.poisonDuration !== undefined) cfg.poisonDuration = Math.max(cfg.poisonDuration || 0, factionMods.poisonDuration);
      if (factionMods.executeThreshold !== undefined) cfg.executeThreshold = factionMods.executeThreshold;
      if (factionMods.pierceCount !== undefined)   cfg.pierceCount   = Math.max(cfg.pierceCount   || 0, factionMods.pierceCount);
      if (factionMods.bounceCount !== undefined)   cfg.bounceCount   = Math.max(cfg.bounceCount   || 0, factionMods.bounceCount);
      if (factionMods.bounceRetention !== undefined) cfg.bounceRetention = factionMods.bounceRetention;
    }
    // 单次开火的子弹上下文 — BulletPatterns._create 将这些注入
    // 每颗玩家子弹。存储于弹道模式单例上(绝不在 window),并在
    // 本次调用结束时清除,因此之后发射其他武器不会
    // 将此状态泄漏到子弹中。
    var _bulletCtx = this._bulletCtx || (this._bulletCtx = {});
    _bulletCtx.factionMods = factionMods;
    _bulletCtx.factionId = playerFactionId;
    _bulletCtx.weaponId = weaponId;
    _bulletCtx.weaponCfg = cfg;
    if ((__deps().bulletPatterns)) (__deps().bulletPatterns)._bulletCtx = _bulletCtx;
    var _patternElements: Record<string, any> = {
      iceShard: 'ice', frostCannon: 'ice', frostMine: 'ice', frostStorm: 'ice',
      frostMissile: 'ice', thunderIce: 'ice', stormBlade: 'ice',
      lightningBolt: 'lightning', chainLightningGun: 'lightning', electricWave: 'lightning',
      lightningGun: 'lightning', arc: 'lightning', teslaField: 'lightning', thunderShock: 'lightning',
      flame: 'fire', flameThrower: 'fire', flamePuddle: 'fire', rocketBarrage: 'fire',
      magmaCannon: 'fire', venomFlame: 'fire', iceFlame: 'fire',
      venomGun: 'poison', acidSplash: 'poison', plagueFlame: 'poison'
    };
    _bulletCtx.element = cfg.element || _patternElements[weaponId] || _patternElements[cfg.pattern] || null;

    // === 随机元素 ===
    var critChance = (stats.critRate || 0) + 0.10;
    var isCrit = Math.random() < critChance;
    if (isCrit) {
      dmg *= (stats.critMult || 2.0);
      size *= 1.5;
      color = '#ffff00';
      trail = '#ffaa00';
    }

    var bulletCount = cfg.bulletCount || 5;

    // 追踪 DPS 统计: 记录此武器的伤害输出
    var trackBullets = bulletCount;
    if (cfg.pattern === 'rocketBarrage') trackBullets = cfg.rocketCount || 5;
    this.recordDamage(weaponId, dmg * trackBullets);

    var homingStrength = cfg.homingStrength || 0.05;
    if (cfg.pattern === 'homing' && Math.random() < 0.05) {
      homingStrength *= 2;
      color = '#ff44ff';
      trail = '#cc22cc';
    }

    var B = (__deps().bulletPatterns);
    // 经典 STG：玩家子弹默认直线向上，仅追踪类武器在弹体上自行拐弯
    var angleUp = -Math.PI / 2;

    switch (cfg.pattern) {

      case 'normal':
        if (B) B.normal(x, y, angleUp, spd, dmg, color, trail);
        break;

      case 'spread':
        if (B) {
          var spreadRad = (cfg.spreadAngle || 25) * (Math.PI / 180);
          B.spreadAimed(x, y, bulletCount, spreadRad, spd, dmg, angleUp, color, trail, 'playerBullet');
        }
        break;

      case 'homing':
        if (B) {
          var nearest = this._findNearestEnemy(x, y, cfg.homingRange || 300);
          B.homing(x, y, spd, dmg, color, trail, nearest, homingStrength);
        }
        break;

      case 'laser':
        if (B) B.laser(x, y, spd, dmg, color, trail);
        break;

      case 'orbital':
        break;

      case 'arc':
        this._fireArc(cfg, x, y, dmg, color, trail);
        break;

      case 'boomerang':
        if (B) B.boomerang(x, y, angleUp, spd, cfg.range || 350, dmg, color, trail);
        break;

      case 'pierce':
        if (B) B.pierce(x, y, angleUp, spd, dmg, cfg.pierceCount || 3, color, trail);
        break;

      case 'explosive':
        if (B) B.explosive(x, y, angleUp, spd, dmg, cfg.explosionRadius || 70, color, trail);
        break;

      case 'wave':
        if (B) B.wave(x, y, angleUp, spd, dmg, cfg.waveAmplitude || 3, cfg.waveFrequency || 0.06, color, trail);
        break;

      case 'gravityWell':
        if (B) B.gravityWell(x, y, angleUp, spd, dmg, cfg.wellRadius || 100, cfg.pullForce || 80, color, trail);
        break;

      case 'voidRift':
        if (B) B.voidRift(x, y, angleUp, spd, dmg, cfg.executeThreshold || 0.1, color, trail);
        break;

      case 'missile':
        if (B) B.missile(x, y, angleUp, spd, dmg, cfg.homingStrength || 0.04, cfg.explosionRadius || 80, color, trail);
        break;

      case 'needle':
        if (B) B.needle(x, y, angleUp, spd, dmg, color, trail);
        break;

      case 'flame':
        if (B) B.flame(x, y, angleUp, spd, dmg, cfg.flameLength || 180, color, trail);
        break;

      case 'shuriken':
        if (B) B.shuriken(x, y, angleUp, spd, dmg, cfg.spinSpeed || 8, cfg.pierceCount || 5, color, trail);
        break;

      case 'lightningBolt':
        if (B) B.lightningBolt(x, y, angleUp, spd, dmg, cfg.chainCount || 4, cfg.chainRange || 150, color, trail);
        break;

      case 'iceShard':
        if (B) B.iceShard(x, y, angleUp, spd, dmg, cfg.slowAmount || 0.4, cfg.slowDuration || 2000, color, trail);
        break;

      case 'rocketBarrage':
        if (B) B.rocketBarrage(x, y, angleUp, spd, dmg, cfg.rocketCount || 5, cfg.explosionRadius || 90, cfg.spreadAngle || 30, color, trail);
        break;

      case 'photonBeam':
        if (B) B.photonBeam(x, y, angleUp, spd, dmg, cfg.beamWidth || 8, color, trail);
        break;

      case 'plasmaGun':
        if (B) B.plasmaGun(x, y, angleUp, spd, dmg, cfg.pierceCount || 2, color, trail);
        break;

      case 'smartSpread':
        if (B) B.smartSpread(x, y, cfg.bulletCount || 5, cfg.spreadAngle || 30, spd, dmg, color, trail, cfg.homingStrength || 0.04, cfg.homingRange || 350, angleUp);
        break;

      case 'teslaOrbital':
        break;

      case 'phantomBlade':
        if (B) B.phantomBlade(x, y, angleUp, spd, cfg.range || 380, dmg, cfg.pierceCount || 4, color, trail);
        break;

      case 'shockwaveWep':
        if (B) B.shockwaveWep(x, y, angleUp, spd, dmg, cfg.waveAmplitude || 4, cfg.waveFrequency || 0.05, cfg.explosionRadius || 55, color, trail);
        break;

      case 'plagueFlame':
        if (B) B.plagueFlame(x, y, angleUp, spd, dmg, cfg.flameLength || 200, cfg.pierceCount || 3, cfg.burnDamage || 8, cfg.poisonDamage || 6, cfg.poisonDuration || 3500, color, trail);
        break;

      case 'thunderIce':
        if (B) B.thunderIce(x, y, angleUp, spd, dmg, cfg.chainCount || 4, cfg.chainRange || 160, cfg.slowAmount || 0.5, cfg.slowDuration || 2500, color, trail);
        break;

      case 'deathStorm':
        if (B) B.deathStorm(x, y, angleUp, spd, dmg, cfg.missileCount || 4, cfg.homingStrength || 0.06, cfg.homingRange || 400, cfg.spinSpeed || 6, cfg.pierceCount || 3, color, trail);
        break;

      case 'singularityBeam':
        if (B) B.singularityBeam(x, y, angleUp, spd, dmg, cfg.wellRadius || 120, cfg.pullForce || 100, cfg.wellDamage || 12, cfg.executeThreshold || 0.12, color, trail);
        break;

      case 'clusterBomb':
        if (B) B.clusterBomb(x, y, angleUp, spd, dmg, cfg.missileCount || 3, cfg.explosionRadius || 85, cfg.homingStrength || 0.04, cfg.wellRadius || 90, cfg.pullForce || 70, color, trail);
        break;

      case 'elementCannon':
        if (B) B.elementCannon(x, y, angleUp, spd, dmg, cfg.burnDamage || 7, cfg.burnDuration || 2000, cfg.slowAmount || 0.4, cfg.slowDuration || 2000, color, trail);
        break;

      case 'thunderMissile':
        if (B) B.thunderMissile(x, y, angleUp, spd, dmg, cfg.missileCount || 3, cfg.homingStrength || 0.05, cfg.explosionRadius || 75, cfg.chainCount || 3, cfg.chainRange || 140, color, trail);
        break;

      case 'gravityBlade':
        if (B) B.gravityBlade(x, y, angleUp, spd, cfg.range || 360, dmg, cfg.spinSpeed || 7, cfg.pierceCount || 4, cfg.wellRadius || 80, cfg.pullForce || 60, color, trail);
        break;

      case 'voidRocket':
        if (B) B.voidRocket(x, y, angleUp, spd, dmg, cfg.missileCount || 3, cfg.homingStrength || 0.04, cfg.explosionRadius || 80, cfg.executeThreshold || 0.1, color, trail);
        break;

      case 'photonNeedle':
        if (B) B.photonNeedle(x, y, angleUp, spd, dmg, cfg.bulletCount || 3, cfg.pierceCount || 4, color, trail);
        break;

      case 'flameThrower':
        if (B) B.flameThrower(x, y, angleUp, spd, dmg, cfg.flameAngle || 50, cfg.flameCount || 5, cfg.burnDamage || 6, cfg.burnDuration || 2000, color, trail);
        break;

      case 'frostCannon':
        if (B) B.frostCannon(x, y, angleUp, spd, dmg, cfg.slowAmount || 0.5, cfg.slowDuration || 3000, color, trail);
        break;

      case 'lightningGun':
        if (B) B.lightningGun(x, y, angleUp, spd, dmg, cfg.chainCount || 5, cfg.chainRange || 200, color, trail);
        break;

      case 'rocketLauncher':
        if (B) B.rocketLauncher(x, y, angleUp, spd, dmg, cfg.explosionRadius || 100, color, trail);
        break;

      case 'mineLayer':
        if (B) B.mineLayer(x, y, angleUp, spd, dmg, cfg.explosionRadius || 80, cfg.mineCount || 3, color, trail);
        break;

      case 'energyWhip':
        if (B) B.energyWhip(x, y, angleUp, spd, dmg, cfg.whipCount || 8, color, trail);
        break;

      case 'sawBlade':
        if (B) B.sawBlade(x, y, angleUp, spd, dmg, cfg.spinSpeed || 12, cfg.pierceCount || 6, color, trail);
        break;

      case 'venomGun':
        if (B) B.venomGun(x, y, angleUp, spd, dmg, cfg.pierceCount || 2, cfg.poisonDamage || 8, cfg.poisonDuration || 3500, color, trail);
        break;

      case 'magnetGun':
        if (B) B.magnetGun(x, y, angleUp, spd, dmg, cfg.wellRadius || 150, cfg.pullForce || 120, color, trail);
        break;

      case 'blackHoleGen':
        if (B) B.blackHoleGen(x, y, angleUp, spd, dmg, cfg.wellRadius || 200, cfg.pullForce || 150, cfg.wellDamage || 15, cfg.executeThreshold || 0.15, color, trail);
        break;

      case 'venomFlame':
        if (B) B.venomFlame(x, y, angleUp, spd, dmg, cfg.flameLength || 200, cfg.pierceCount || 3, cfg.burnDamage || 8, color, trail);
        break;

      case 'frostStorm':
        if (B) B.frostStorm(x, y, angleUp, spd, dmg, cfg.spinSpeed || 7, cfg.pierceCount || 3, cfg.slowAmount || 0.45, cfg.slowDuration || 2500, color, trail);
        break;

      case 'thunderShock':
        if (B) B.thunderShock(x, y, angleUp, spd, dmg, cfg.chainCount || 3, cfg.chainRange || 140, cfg.waveAmplitude || 3, cfg.waveFrequency || 0.05, cfg.stunDuration || 500, color, trail);
        break;

      case 'holyLight':
        if (B) B.holyLight(x, y, angleUp, spd, dmg, cfg.homingStrength || 0.06, cfg.homingRange || 400, cfg.pierceCount || 3, color, trail);
        break;

      case 'shadowNeedle':
        if (B) B.shadowNeedle(x, y, angleUp, spd, dmg, cfg.bulletCount || 4, cfg.pierceCount || 3, cfg.spinSpeed || 6, color, trail);
        break;

      case 'electricWave':
        if (B) B.electricWave(x, y, angleUp, spd, dmg, cfg.waveAmplitude || 4, cfg.waveFrequency || 0.06, cfg.chainCount || 2, cfg.chainRange || 120, color, trail);
        break;

      case 'napalm':
        if (B) B.napalm(x, y, angleUp, spd, dmg, cfg.explosionRadius || 80, cfg.burnDamage || 10, cfg.burnDuration || 3000, cfg.flamePoolRadius || 50, color, trail);
        break;

      case 'photonTracker':
        if (B) B.photonTracker(x, y, angleUp, spd, dmg, cfg.homingStrength || 0.07, cfg.homingRange || 450, cfg.beamWidth || 4, color, trail);
        break;

      case 'scatterSatellite':
        if (B) B.scatterSatellite(x, y, angleUp, spd, dmg, cfg.orbitRadius || 75, cfg.orbitSpeed || 2.5, cfg.orbitCount || 3, cfg.bulletCount || 3, cfg.spreadAngle || 20, color, trail);
        break;

      case 'piercingExplosive':
        if (B) B.piercingExplosive(x, y, angleUp, spd, dmg, cfg.pierceCount || 2, cfg.explosionRadius || 70, cfg.explosionDamage || 20, color, trail);
        break;

      // ============ 光束武器 ============
      case 'beamRifle':
        if (B) B.beamRifle(x, y, angleUp, spd, dmg, cfg.pierceCount || 3, cfg.beamWidth || 3, color, trail);
        break;

      case 'spreadBeam':
        if (B) B.spreadBeam(x, y, angleUp, spd, dmg, cfg.bulletCount || 5, cfg.spreadAngle || 20, color, trail);
        break;

      case 'pulseBeam':
        if (B) B.pulseBeam(x, y, angleUp, spd, dmg, cfg.pulseCount || 3, cfg.pulseInterval || 0.15, color, trail);
        break;

      case 'sniperBeam':
        if (B) B.sniperBeam(x, y, angleUp, spd, dmg, cfg.beamWidth || 2, color, trail);
        break;

      case 'crossBeam':
        if (B) B.crossBeam(x, y, angleUp, spd, dmg, cfg.beamCount || 5, color, trail);
        break;

      // ============ 投射/近战武器 ============
      case 'buckshot':
        if (B) B.buckshot(x, y, angleUp, spd, dmg, cfg.pelletCount || 8, cfg.spreadAngle || 40, color, trail);
        break;

      case 'railgun':
        if (B) B.railgun(x, y, angleUp, spd, dmg, cfg.pierceCount || 10, color, trail);
        break;

      case 'slugRound':
        if (B) B.slugRound(x, y, angleUp, spd, dmg, color, trail);
        break;

      case 'plasmaCutter':
        if (B) B.plasmaCutter(x, y, angleUp, spd, dmg, cfg.cutCount || 3, cfg.cutAngle || 15, color, trail);
        break;

      case 'chainSaw':
        if (B) B.chainSaw(x, y, angleUp, spd, dmg, cfg.sawCount || 5, cfg.sawAngle || 60, cfg.pierceCount || 3, cfg.spinSpeed || 15, color, trail);
        break;

      // ============ 区域/召唤武器 ============
      case 'teslaField':
        if (B) B.teslaField(x, y, angleUp, spd, dmg, cfg.chainCount || 3, cfg.chainRange || 130, cfg.fieldDuration || 3000, color, trail);
        break;

      case 'flamePuddle':
        if (B) B.flamePuddle(x, y, angleUp, spd, dmg, cfg.puddleDuration || 2000, cfg.burnDamage || 6, cfg.burnDuration || 2000, color, trail);
        break;

      case 'frostMine':
        if (B) B.frostMine(x, y, angleUp, spd, dmg, cfg.mineCount || 3, cfg.explosionRadius || 70, cfg.slowAmount || 0.5, cfg.slowDuration || 2500, color, trail);
        break;

      case 'acidSplash':
        if (B) B.acidSplash(x, y, angleUp, spd, dmg, cfg.pierceCount || 1, cfg.poisonDamage || 6, cfg.poisonDuration || 3500, color, trail);
        break;

      case 'droneSwarm':
        if (B) B.droneSwarm(x, y, angleUp, spd, dmg, cfg.droneCount || 4, cfg.homingStrength || 0.06, cfg.homingRange || 350, color, trail);
        break;

      // ============ 特殊/独特武器 ============
      case 'bouncingBullet':
        if (B) B.bouncingBullet(x, y, angleUp, spd, dmg, cfg.bounceCount || 3, color, trail);
        break;

      case 'sonicWave':
        if (B) B.sonicWave(x, y, angleUp, spd, dmg, cfg.waveCount || 7, cfg.spreadAngle || 60, color, trail);
        break;

      case 'phaseBlade':
        if (B) B.phaseBlade(x, y, angleUp, spd, dmg, cfg.pierceCount || 5, cfg.waveAmplitude || 2, cfg.waveFrequency || 0.08, color, trail);
        break;

      case 'lifestealBlade':
        if (B) B.lifestealBlade(x, y, angleUp, spd, dmg, cfg.lifestealPercent || 0.15, color, trail);
        break;

      case 'delayedBomb':
        if (B) B.delayedBomb(x, y, angleUp, spd, dmg, cfg.delayTime || 1.5, cfg.explosionRadius || 120, color, trail);
        break;

      // ============ 混合/融合武器 ============
      case 'iceFlame':
        if (B) B.iceFlame(x, y, angleUp, spd, dmg, cfg.burnDamage || 8, cfg.burnDuration || 2000, cfg.slowAmount || 0.4, cfg.slowDuration || 2000, color, trail);
        break;

      case 'plasmaStorm':
        if (B) B.plasmaStorm(x, y, angleUp, spd, dmg, cfg.chainCount || 4, cfg.chainRange || 160, cfg.explosionRadius || 50, color, trail);
        break;

      case 'voidBeam':
        if (B) B.voidBeam(x, y, angleUp, spd, dmg, cfg.pierceCount || 5, cfg.executeThreshold || 0.12, color, trail);
        break;

      case 'gravityMissile':
        if (B) B.gravityMissile(x, y, angleUp, spd, dmg, cfg.homingStrength || 0.05, cfg.explosionRadius || 70, cfg.wellRadius || 100, cfg.pullForce || 80, color, trail);
        break;

      case 'thunderBoomerang':
        if (B) B.thunderBoomerang(x, y, angleUp, spd, dmg, cfg.range || 350, cfg.chainCount || 3, cfg.chainRange || 140, color, trail);
        break;

      // ============ 新武器弹道(10 种)============
      case 'splitter':
        if (B) B.splitter(x, y, angleUp, spd, dmg, cfg.pierceCount || 2, color, trail);
        break;

      case 'bouncer':
        if (B) B.bouncer(x, y, angleUp, spd, dmg, cfg.chainCount || 4, cfg.chainRange || 150, color, trail);
        break;

      case 'shockRing':
        if (B) B.shockRing(x, y, angleUp, spd, dmg, cfg.ringCount || 12, color, trail);
        break;

      case 'growing':
        if (B) B.growing(x, y, angleUp, spd, dmg, cfg.growingScale || 1.6, color, trail);
        break;

      case 'warp':
        if (B) B.warp(x, y, angleUp, spd, dmg, cfg.pierceCount || 5, color, trail);
        break;

      case 'mirror':
        if (B) B.mirror(x, y, angleUp, spd, dmg, cfg.spreadAngle || 90, color, trail);
        break;

      case 'ringNova':
        if (B) B.ringNova(x, y, angleUp, spd, dmg, cfg.ringCount || 10, cfg.homingStrength || 0.05, cfg.homingRange || 350, color, trail);
        break;

      case 'plasmaWeb':
        if (B) B.plasmaWeb(x, y, angleUp, spd, dmg, cfg.webCount || 5, cfg.chainCount || 3, cfg.chainRange || 130, color, trail);
        break;

      case 'implosion':
        if (B) B.implosion(x, y, angleUp, spd, dmg, cfg.wellRadius || 130, cfg.pullForce || 100, cfg.explosionRadius || 90, cfg.executeThreshold || 0.1, color, trail);
        break;

      case 'vitalChain':
        if (B) B.vitalChain(x, y, angleUp, spd, dmg, cfg.chainCount || 5, cfg.chainRange || 160, cfg.lifestealPercent || 0.1, color, trail);
        break;
    }

    // 属性带来的额外子弹,应用于每把开火的武器
    // multiShot 增益(多重射击道具): 消费 buffManager.activeBuffs 上的
    // multiShot buff,每层 value 追加为可见的离轴额外子弹(弹道+1 真正生效)。
    var extra = (stats.extraBullets || 0) + (stats.bulletCount || 0) + milestoneExtraBullets;
    var bm = (this.player && this.player.buffManager) ? this.player.buffManager : null;
    if (bm && bm.hasBuff('multiShot')) {
      var msBuff = bm.activeBuffs.get('multiShot');
      extra += (msBuff && msBuff.config && msBuff.config.value) || 2;
    }
    if (extra > 0) {
      this._fireExtraBullets(x, y, extra, spd, dmg, color, trail);
    }
    // 按真实子弹数记账(主弹 + 额外弹),使每帧预算精确反映实体数
    this._notePlayerBulletFired(trackBullets + extra);
    // 开火完成 — 释放本次子弹上下文,确保本帧后续
    // (其他武器、技能、敌人)无法读取此武器的数据。
    if ((__deps().bulletPatterns)) (__deps().bulletPatterns)._bulletCtx = null;

    // === 里程碑加成: Lv8 终极清屏 ===
    // 开火时周期性触发一次全屏 AOE(参照 items.js 全屏炸弹实现)。
    if (skillMgr && skillMgr.getWeaponMilestoneBonus(weaponId, 'ultimate')) {
      this._triggerWeaponUltimateClear(dmg);
    }
  }

  /**
   * 旧版开火方法 — 发射首个已装备武器。
   * 为向后兼容保留。
   */
  fire() {
    var firstSlot = null;
    for (var i = 0; i < this.weaponSlots.length; i++) {
      if (this.weaponSlots[i]) {
        firstSlot = this.weaponSlots[i];
        break;
      }
    }
    if (firstSlot) {
      this._fireWeapon(firstSlot.weaponId, null, null);
    }
  }

  // ============================================================
  //  辅助
  // ============================================================

  /**
   * 获取玩家属性对象(安全访问)。
   * @returns {object}
   */
  _getStats() {
    if (this.player && this.player.stats) {
      return this.player.stats;
    }
    return {};
  }

  /**
   * 获取 SkillManager 引用(用于武器升级乘数)。
   * @returns {object|null}
   */
  _getSkillManager() {
    // 通过游戏全局对象访问 SkillManager
    return (__deps().skillManager) || null;
  }

  /**
   * Lv8 里程碑「终极清屏」: 开火时触发一次全屏 AOE。
   * 参照 items.js 全屏炸弹实现: 清除全部敌弹 + 对全场敌人造成
   * 百分比伤害(随本次开火的武器伤害成长)。带固定冷却(1500ms),
   * 避免高频武器每帧清屏破坏平衡。
   * @param {number} dmg - 本次开火的武器伤害,用于加成清屏伤害
   */
  _triggerWeaponUltimateClear(dmg: any) {
    var nowMs = (window.performance && typeof window.performance.now === 'function')
      ? window.performance.now() : Date.now();
    if (nowMs - (this._lastUltimateClearAt || 0) < 1500) return;
    this._lastUltimateClearAt = nowMs;

    var game = (__deps().game);
    if (!(__deps().game)) return;

    // 清屏敌弹
    if ((__deps().game).enemyBullets) {
      var bullets = (__deps().game).enemyBullets.slice();
      for (var i = 0; i < bullets.length; i++) {
        var b = bullets[i];
        if (!b) continue;
        if (typeof b._deactivate === 'function') b._deactivate();
        else b.active = false;
      }
    }

    // 全屏伤害
    if ((__deps().game).enemies) {
      var enemies = (__deps().game).enemies.slice();
      for (var j = 0; j < enemies.length; j++) {
        var e = enemies[j];
        if (!e || !e.active) continue;
        if (typeof e.takeDamage !== 'function') continue;
        var aoeDmg = Math.floor((e.maxHp || 300) * 0.2) + Math.floor((dmg || 10) * 2);
        e.takeDamage(aoeDmg);
      }
    }

    if ((__deps().particles)) {
      if (typeof (__deps().particles).screenFlash === 'function') {
        (__deps().particles).screenFlash('rgba(255,220,80,0.3)', 250);
      }
      if ((__deps().particles).nova && this.player) {
        (__deps().particles).nova(this.player.x, this.player.y, '#ffdd44');
      }
    }
  }

  /**
   * 查找范围内最近的活跃敌人。
   * @param {number} x
   * @param {number} y
   * @param {number} range
   * @returns {object|null}
   */
  _findNearestEnemy(x: any, y: any, range: any) {
    var htm = (__deps().homing);
    if (htm) return htm.findNearestTo(x, y, range);

    var enemies = (__deps().game).enemies;
    if (!enemies) return null;

    var nearest = null;
    var nearestDistSq = Infinity;
    var rangeSq = range * range;

    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var dx = e.x - x;
      var dy = e.y - y;
      var distSq = dx * dx + dy * dy;
      if (distSq < nearestDistSq && distSq < rangeSq) {
        nearestDistSq = distSq;
        nearest = e;
      }
    }
    return nearest;
  }

  /**
   * 以轻微角度偏移发射额外子弹(双持效果)。
   * @param {number} x
   * @param {number} y
   * @param {number} count
   * @param {number} speed
   * @param {number} damage
   * @param {string} color
   * @param {string} trail
   */
  _fireExtraBullets(x: any, y: any, count: any, speed: any, damage: any, color: any, trail: any) {
    var B = (__deps().bulletPatterns);
    if (!B) return;
    var baseAngle = -Math.PI / 2;
    var spreadDeg = 14;
    for (var i = 0; i < count; i++) {
      // 单发额外子弹(count=1)给出固定 10° 离轴偏移,避免与主弹完全重叠不可见;
      // 多发时按 spreadDeg 对称铺开。
      var offset = (count === 1)
        ? 10 * Math.PI / 180
        : (i - (count - 1) / 2) * (spreadDeg * Math.PI / 180);
      B.normal(x, y, baseAngle + offset, speed, damage, color, trail);
    }
  }

  // ============================================================
  //  轨道武器(环绕玩家并自动开火的无人机)
  // ============================================================

  /** 生成轨道无人机实体。当轨道武器被加入槽位时调用。 */
  _initOrbitals(weaponId: any) {
    var cfg = (__deps().config).WEAPONS[weaponId];
    if (!cfg) return;

    this._cleanupOrbitals();
    var count = cfg.orbitCount || 4;
    this.orbitals = [];

    for (var i = 0; i < count; i++) {
      var drone = new OrbitalDrone(this, i, count, cfg, weaponId);
      (__deps().game).addEntity(drone);
      this.orbitals.push(drone);
    }
  }

  /**
   * 更新轨道无人机位置与独立开火计时器。
   * @param {number} dt - 以秒为单位的增量时间
   * @param {object} stats - 玩家属性
   */
  _updateOrbitals(dt: any, stats: any) {
    var dtMs = dt * 1000;
    for (var i = 0; i < this.orbitals.length; i++) {
      var drone = this.orbitals[i];
      if (!drone.active) continue;

      // 环绕位置
      drone.angle += drone.orbitSpeed * dt;
      drone.x = this.player.x + Math.cos(drone.angle) * drone.orbitRadius;
      drone.y = this.player.y + Math.sin(drone.angle) * drone.orbitRadius;

      // 独立开火计时器
      drone.fireTimer += dtMs;
      var droneFireRate = drone.cfg.fireRate * (stats.attackSpeed || 1);
      // 时间流派: 冷却缩减
      if (stats.cooldownReduction && stats.cooldownReduction > 0) {
        droneFireRate *= (1 - Math.min(stats.cooldownReduction, 0.9));
      }
      // 应用武器升级射速乘数
      var skillMgr = this._getSkillManager();
      if (skillMgr) {
        droneFireRate *= skillMgr.getWeaponFireRateMult(drone.weaponId);
      }
      if (droneFireRate < 50) droneFireRate = 50;

      var droneShots = 0;
      while (drone.fireTimer >= droneFireRate && droneShots < 2) {
        drone.fireTimer -= droneFireRate;
        drone._shoot(stats);
        droneShots++;
      }
    }
  }

  /** 清理所有轨道无人机实体。 */
  _cleanupOrbitals() {
    for (var i = 0; i < this.orbitals.length; i++) {
      this.orbitals[i].active = false;
      (__deps().game).removeEntity(this.orbitals[i]);
    }
    this.orbitals.length = 0;
  }

  // ============================================================
  //  电弧武器(即时连锁闪电,无弹道投射物)
  // ============================================================

  /**
   * 扫描最近敌人并向附近敌人连锁闪电。
   * 通过 enemy.takeDamage() 直接造成伤害。
   * @param {object} cfg - 电弧武器配置
   * @param {number} x - 玩家 x
   * @param {number} y - 玩家 y
   * @param {number} damage - 基础伤害(已含属性修正)
   * @param {string} color - 电弧颜色
   * @param {string} _trail - 电弧不使用
   */
  _fireArc(cfg: any, x: any, y: any, damage: any, color: any, _trail: any) {
    if (!(__deps().game) || !(__deps().game).enemies) return;

    var chainRange = cfg.chainRange || 180;
    var chainCount = cfg.chainCount || 3;
    var falloff = cfg.chainDamageFalloff || 0.3;

    // 查找第一个目标(最近的敌人)
    var first = this._findNearestEnemy(x, y, chainRange);
    if (!first) return;

    var hit: any[] = [];
    var visited = new Set();
    var current = first;
    var chainDmg = damage;
    var candidates: any[] = [];

    for (var i = 0; i < chainCount; i++) {
      if (!current) break;
      // 检查是否已命中
      if (visited.has(current)) break;
      visited.add(current);
      hit.push(current);

      // 直接造成伤害
      if (typeof current.takeDamage === 'function') {
        current.takeDamage(chainDmg);
      }

      // 查找下一个连锁目标
      var next = null;
      var nextDistSq = Infinity;
      var rangeSq = chainRange * chainRange;

      // 半径网格查询候选(替代全量扫描;保留原活跃/距离/已命中判断)
      (__deps().game)._getNearbyInRadius(current.x, current.y, chainRange, 'enemy', candidates);
      for (var k = 0; k < candidates.length; k++) {
        var e = candidates[k];
        if (!e.active || visited.has(e)) continue;

        var dx = e.x - current.x;
        var dy = e.y - current.y;
        var distSq = dx * dx + dy * dy;
        if (distSq < nextDistSq && distSq < rangeSq) {
          nextDistSq = distSq;
          next = e;
        }
      }

      current = next;
      chainDmg *= (1 - falloff);
    }

    // 为连锁效果生成视觉效果粒子
    this._spawnArcVisuals(x, y, hit, color);
  }

  /**
   * 在玩家与每个被连锁的敌人之间生成闪电粒子。
   * @param {number} px - 玩家 x
   * @param {number} py - 玩家 y
   * @param {object[]} hit - 被连锁的敌人数组
   * @param {string} color
   */
  _spawnArcVisuals(px: any, py: any, hit: any, color: any) {
    if (hit.length === 0) return;

    // 玩家 → 首个敌人
    this._spawnLightningBolt(px, py, hit[0].x, hit[0].y, color);

    // 被连锁敌人之间
    for (var i = 1; i < hit.length; i++) {
      this._spawnLightningBolt(hit[i - 1].x, hit[i - 1].y, hit[i].x, hit[i].y, color);
    }
  }

  /**
   * 在两点之间生成锯齿状闪电粒子。
   * @param {number} x1
   * @param {number} y1
   * @param {number} x2
   * @param {number} y2
   * @param {string} color
   */
  _spawnLightningBolt(x1: any, y1: any, x2: any, y2: any, color: any) {
    var segments = 5;
    for (var i = 0; i < segments; i++) {
      var t = (i + 0.5) / segments;
      var jitter = 8;
      var mx = x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter;
      var my = y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter;
      // 从池中复用 ArcParticle 实例,而不是每道闪电分配 5 个
      var p = (__deps().game).getFromPool(_arcParticlePool, function (existing: any) {
        var particle = existing || new ArcParticle(mx, my, color);
        particle.x = mx;
        particle.y = my;
        particle.color = color;
        particle.life = 0.25;
        particle.maxLife = 0.25;
        particle.active = true;
        return particle;
      });
      (__deps().game).addEntity(p);
    }
  }
}


/**
 * 环绕无人机 / 电弧粒子 / 其对象池。
 *
 * ⚠️ 这两个是**函数构造器**（function OrbitalDrone(...) { this.x = ... }），
 * 不是 class，且用 `X.prototype = { ... }` 挂方法。TS 对它们要求显式
 * this 标注与可构造签名，否则 `new X()` 会报 "lacks a construct signature"。
 *
 * 处理方式：**整体按 any 声明**，函数体与 prototype 赋值原样保留。
 * 不改写成 class 是刻意的 —— 那会改变原型链结构，而外部按属性访问它们。
 * 本轮判据是"行为不变"，精确建模留给后续。
 */
const OrbitalDrone: any = function (this: any, wm: any, index: any, total: any, cfg: any, weaponId: any) {
  this.wm = wm;                 // 父 WeaponManager
  this.cfg = cfg;               // 轨道武器配置
  this.weaponId = weaponId || 'orbital'; // 这些轨道无人机属于哪把武器

  this.active = true;
  this.category = 'playerBullet'; // 在玩家子弹层绘制
  this.drawLayer = (__deps().layerBinding)      ? (__deps().layerBinding).layerFor(this, 'OrbitalDrone')      : 4;
  this.hitRadius = 4;

  // 环绕状态
  this.angle = (index / total) * Math.PI * 2;
  this.orbitRadius = cfg.orbitRadius || 70;
  this.orbitSpeed = cfg.orbitSpeed || 2.5;

  // 开火状态
  this.fireTimer = 0;

  // 位置(由 _updateOrbitals 设置)
  this.x = 0;
  this.y = 0;
}

OrbitalDrone.prototype = {

  /** 引擎更新回调。环绕与开火由 WeaponManager._updateOrbitals 处理。 */
  update: function (dt: any) {
    // 空操作: 位置与开火由 WeaponManager._updateOrbitals 驱动
  },

  /** 向最近敌人发射子弹,若无敌人则向上发射。 */
  _shoot: function (stats: any) {
    var B = (__deps().bulletPatterns);
    if (!B) return;

    var weaponId = this.weaponId;
    var dmg = (this.cfg.damage || 5) * (stats.attack || 1);
    // 应用武器升级伤害乘数
    var skillMgr = (__deps().skillManager);
    if (skillMgr) {
      dmg *= skillMgr.getWeaponDamageMult(weaponId);
    }
    var spd = resolvePlayerBulletSpeed(this.cfg.bulletSpeed || 500, stats);
    var color = this.cfg.bulletColor || '#88ddff';
    var trail = this.cfg.trailColor || color;

    // 查找范围内最近的敌人
    var enemies = (__deps().game).enemies;
    var nearest = null;
    var nearestDistSq = Infinity;
    var range = 400;
    var rangeSq = range * range;

    if (enemies) {
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        if (!e.active) continue;
        var dx = e.x - this.x;
        var dy = e.y - this.y;
        var dSq = dx * dx + dy * dy;
        if (dSq < nearestDistSq && dSq < rangeSq) {
          nearestDistSq = dSq;
          nearest = e;
        }
      }
    }

    if (nearest) {
      var angle = -Math.PI / 2;
      if (weaponId === 'teslaOrbital') {
        B.lightningBolt(this.x, this.y, angle, spd, dmg, this.cfg.chainCount || 2, this.cfg.chainRange || 120, color, trail);
      } else {
        B.normal(this.x, this.y, angle, spd, dmg, color, trail);
      }
    } else {
      B.normal(this.x, this.y, -Math.PI / 2, spd, dmg, color, trail);
    }
  },

  /** 绘制无人机及其与玩家的系留线。 */
  draw: function (ctx: any) {
    var r = this.cfg.bulletSize || 3;
    var color = this.cfg.bulletColor || '#88ddff';

    // 到玩家的系留线
    var player = this.wm.player;
    if (player) {
      ctx.strokeStyle = 'rgba(136, 221, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(player.x, player.y);
      ctx.lineTo(this.x, this.y);
      ctx.stroke();
    }

    // 无人机主体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
    ctx.fill();

    // 外发光
    ctx.fillStyle = 'rgba(136, 221, 255, 0.35)';
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
};

// ================================================================
//  电弧闪电视觉粒子
// ================================================================

// ArcParticle 实例的可复用池(每段闪电一个)。
// 粒子过期时归还池中;限制上限以防增长。
var _arcParticlePool: any[] = [];

/**
 * 用于连锁闪电视觉的短效粒子。
 * 以 'particle' 类别注册,用于前景绘制分层。
 */
const ArcParticle: any = function (this: any, x: any, y: any, color: any) {
  this.x = x;
  this.y = y;
  this.color = color;

  this.active = true;
  this.life = 0.25;
  this.maxLife = 0.25;
  this.category = 'particle';
  this.drawLayer = (__deps().layerBinding)      ? (__deps().layerBinding).layerFor(this, 'ArcParticle')      : 6;
  this.hitRadius = 0;
}

ArcParticle.prototype = {
  update: function (dt: any) {
    this.life -= dt;
    if (this.life <= 0) {
      this.active = false;
      (__deps().game).removeEntity(this);
      (__deps().game).returnToPool(_arcParticlePool, this, 64);
    }
  },

  draw: function (ctx: any) {
    var alpha = this.life / this.maxLife;
    var size = 2 + Math.random() * 3;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.color;
    ctx.fillRect(this.x - size / 2, this.y - size / 2, size, size);
    ctx.globalAlpha = 1;
  }
};

// ================================================================
//  导出
// ================================================================
