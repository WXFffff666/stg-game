/**
 * 运行时内容扩展：新武器、二级融合、通用技能
 */
export function applyContentExtension(): void {
  const cfg = (window as StgWindow).GAME_CONFIG;
  if (!cfg || (window as StgWindow)._contentExtApplied) return;
  (window as StgWindow)._contentExtApplied = true;

  Object.assign(cfg.WEAPONS, {
    pulseRifle: {
      id: 'pulseRifle', name: '脉冲步枪', icon: '💠', rarity: 'rare',
      description: '三连发能量脉冲，稳定输出',
      pattern: 'normal', fireRate: 180, damage: 11, bulletSpeed: 720, bulletSize: 4,
      bulletCount: 3, spreadAngle: 6, bulletColor: '#66ccff', trailColor: '#3388cc',
    },
    starBurst: {
      id: 'starBurst', name: '星爆散射', icon: '✴️', rarity: 'rare',
      description: '星形散射弹幕覆盖扇区',
      pattern: 'spread', fireRate: 420, damage: 7, bulletSpeed: 500, bulletSize: 3,
      bulletCount: 7, spreadAngle: 42, bulletColor: '#ffdd66', trailColor: '#cc9900',
    },
    coilGun: {
      id: 'coilGun', name: '线圈炮', icon: '🔗', rarity: 'epic',
      description: '电磁线圈加速穿甲弹',
      pattern: 'pierce', fireRate: 320, damage: 18, bulletSpeed: 880, bulletSize: 4,
      pierceCount: 5, bulletColor: '#aaddff', trailColor: '#6699cc',
    },
    prismLaser: {
      id: 'prismLaser', name: '棱镜激光', icon: '🔷', rarity: 'epic',
      description: '棱镜折射双束激光',
      pattern: 'laser', fireRate: 90, damage: 7, bulletSpeed: 1200, bulletSize: 3,
      bulletCount: 2, spreadAngle: 8, bulletColor: '#88ffff', trailColor: '#44cccc',
    },
    novaMine: {
      id: 'novaMine', name: '新星地雷', icon: '💫', rarity: 'rare',
      description: '新星爆炸地雷，范围灼烧',
      pattern: 'mineLayer', fireRate: 450, damage: 28, bulletSpeed: 180, bulletSize: 5,
      explosionRadius: 95, mineCount: 4, bulletColor: '#ffaa44', trailColor: '#ff6600',
    },
    // ---- 二级融合武器 (融合武器 + 融合武器) ----
    omegaPlasma: {
      id: 'omegaPlasma', name: '欧米伽等离子', icon: '🌌', rarity: 'legendary', fused: true, fusionTier: 2,
      description: '等离子机枪 + 智能散射 = 追踪等离子风暴',
      pattern: 'plasmaGun', fireRate: 70, damage: 9, bulletSpeed: 950, bulletSize: 3.5,
      pierceCount: 3, homingStrength: 0.03, homingRange: 320, bulletColor: '#ff66ff', trailColor: '#cc22cc',
    },
    hyperTesla: {
      id: 'hyperTesla', name: '超高压特斯拉', icon: '⚡', rarity: 'legendary', fused: true, fusionTier: 2,
      description: '特斯拉浮游炮 + 连锁闪电 = 环绕雷暴',
      pattern: 'teslaOrbital', fireRate: 280, damage: 12, bulletSpeed: 650, bulletSize: 3,
      orbitRadius: 90, orbitSpeed: 3.2, orbitCount: 5, chainCount: 4, chainRange: 160,
      bulletColor: '#aaffff', trailColor: '#44ddff',
    },
    glacialPhantom: {
      id: 'glacialPhantom', name: '冰川幻影', icon: '❄️', rarity: 'legendary', fused: true, fusionTier: 2,
      description: '幻影之刃 + 冰霜导弹 = 冰冻回旋刃群',
      pattern: 'phantomBlade', fireRate: 400, damage: 38, bulletSpeed: 450, bulletSize: 6,
      pierceCount: 6, returnSpeed: 600, range: 420, slowAmount: 0.35, bulletColor: '#aaeeff', trailColor: '#66bbdd',
    },
    volcanicStorm: {
      id: 'volcanicStorm', name: '火山风暴', icon: '🌋', rarity: 'legendary', fused: true, fusionTier: 2,
      description: '熔岩炮 + 震荡波 = 熔岩冲击波',
      pattern: 'shockwaveWep', fireRate: 550, damage: 35, bulletSpeed: 400, bulletSize: 6,
      explosionRadius: 85, waveAmplitude: 6, bulletsPerWave: 5, burnDamage: 12,
      bulletColor: '#ff5522', trailColor: '#cc2200',
    },
    voidNova: {
      id: 'voidNova', name: '虚空新星', icon: '🕳️', rarity: 'legendary', fused: true, fusionTier: 2,
      description: '死灵光束 + 虚空火箭 = 引力新星爆发',
      pattern: 'rocketBarrage', fireRate: 900, damage: 55, bulletSpeed: 280, bulletSize: 10,
      rocketCount: 3, explosionRadius: 120, pullForce: 80, bulletColor: '#8844cc', trailColor: '#440088',
    },
    // ---- W3-30: 20 把新武器 (复用现有 pattern, 数值参照同稀有度) ----
    starMarrow: {
      id: 'starMarrow', name: '星髓增殖炮', icon: '🌱', rarity: 'common',
      description: '弹体随飞行距离持续膨胀，越远体积与命中范围越大',
      pattern: 'growing', fireRate: 480, damage: 7, bulletSpeed: 400, bulletSize: 3,
      growingScale: 1.6, bulletColor: '#ffcc66', trailColor: '#cc9900',
    },
    fissileCore: {
      id: 'fissileCore', name: '裂变核心', icon: '🧬', rarity: 'common',
      description: '穿透弹命中后分裂出追踪碎片',
      pattern: 'splitter', fireRate: 500, damage: 10, bulletSpeed: 420, bulletSize: 5,
      pierceCount: 2, bulletColor: '#dd88ff', trailColor: '#aa44cc',
    },
    chainBouncer: {
      id: 'chainBouncer', name: '弹链枪', icon: '🏓', rarity: 'uncommon',
      description: '弹体在敌群间弹射，伤害逐次递增',
      pattern: 'bouncer', fireRate: 480, damage: 12, bulletSpeed: 460, bulletSize: 4,
      chainCount: 4, chainRange: 150, bulletColor: '#66ffcc', trailColor: '#22cc88',
    },
    photonDrizzle: {
      id: 'photonDrizzle', name: '光子针雨', icon: '💡', rarity: 'uncommon',
      description: '超高速光子针连射，穿透敌阵',
      pattern: 'photonNeedle', fireRate: 100, damage: 4, bulletSpeed: 1000, bulletSize: 1.5,
      bulletCount: 3, pierceCount: 4, bulletColor: '#ffeeaa', trailColor: '#ccbb66',
    },
    venomBreath: {
      id: 'venomBreath', name: '毒炎吐息', icon: '☠️', rarity: 'uncommon',
      description: '喷射毒焰，灼烧并腐蚀敌人',
      pattern: 'venomFlame', fireRate: 70, damage: 5, bulletSpeed: 380, bulletSize: 7,
      flameLength: 200, pierceCount: 2, burnDamage: 7, bulletColor: '#88ff44', trailColor: '#44cc00',
    },
    pulseShockRing: {
      id: 'pulseShockRing', name: '脉冲冲击环', icon: '💫', rarity: 'rare',
      description: '扩散冲击环，推开并击退四周敌人',
      pattern: 'shockRing', fireRate: 650, damage: 16, bulletSpeed: 300, bulletSize: 3,
      ringCount: 12, bulletColor: '#aaffff', trailColor: '#44aaaa',
    },
    weaveWeb: {
      id: 'weaveWeb', name: '电织网', icon: '🕸️', rarity: 'rare',
      description: '子弹间交织成等离子链网，连锁电击',
      pattern: 'plasmaWeb', fireRate: 380, damage: 8, bulletSpeed: 400, bulletSize: 3,
      webCount: 5, chainCount: 3, chainRange: 130, bulletColor: '#66ff66', trailColor: '#22aa22',
    },
    lifeShackle: {
      id: 'lifeShackle', name: '生命链锁', icon: '💚', rarity: 'rare',
      description: '连锁闪电每次弹射汲取生命值',
      pattern: 'vitalChain', fireRate: 620, damage: 14, bulletSpeed: 1000, bulletSize: 2,
      chainCount: 5, chainRange: 160, lifestealPercent: 0.1, bulletColor: '#44ff88', trailColor: '#22cc44',
    },
    elementSwap: {
      id: 'elementSwap', name: '元素转换炮', icon: '🌈', rarity: 'rare',
      description: '冰火元素交替，减速与灼烧并存',
      pattern: 'elementCannon', fireRate: 350, damage: 16, bulletSpeed: 500, bulletSize: 4,
      burnDamage: 8, burnDuration: 2000, slowAmount: 0.4, slowDuration: 2000,
      bulletColor: '#ff8844', trailColor: '#44aaff',
    },
    gravityRingBlade: {
      id: 'gravityRingBlade', name: '引力环刃', icon: '🌀', rarity: 'rare',
      description: '回旋飞刃拖拽敌人，附带引力牵引',
      pattern: 'gravityBlade', fireRate: 520, damage: 22, bulletSpeed: 400, bulletSize: 5,
      spinSpeed: 7, pierceCount: 4, range: 360, wellRadius: 80, pullForce: 60,
      bulletColor: '#bbaaee', trailColor: '#8866cc',
    },
    frostBladeStorm: {
      id: 'frostBladeStorm', name: '霜刃风暴', icon: '❄️', rarity: 'rare',
      description: '冰冻旋转飞刃，减速大片敌人',
      pattern: 'frostStorm', fireRate: 480, damage: 12, bulletSpeed: 420, bulletSize: 5,
      spinSpeed: 7, pierceCount: 3, slowAmount: 0.45, slowDuration: 2500,
      bulletColor: '#aaddff', trailColor: '#88bbee',
    },
    holyTriad: {
      id: 'holyTriad', name: '圣辉三连光', icon: '✨', rarity: 'rare',
      description: '三束追踪圣光，穿透并追击敌人',
      pattern: 'holyLight', fireRate: 420, damage: 15, bulletSpeed: 600, bulletSize: 4,
      homingStrength: 0.06, homingRange: 400, pierceCount: 3, bulletColor: '#ffffcc', trailColor: '#ffeeaa',
    },
    shatterNova: {
      id: 'shatterNova', name: '碎裂星环', icon: '💍', rarity: 'epic',
      description: '光环扩散后碎裂为追踪弹片',
      pattern: 'ringNova', fireRate: 900, damage: 15, bulletSpeed: 260, bulletSize: 4,
      ringCount: 12, homingStrength: 0.05, homingRange: 350, bulletColor: '#ff88dd', trailColor: '#cc44aa',
    },
    singularityRay: {
      id: 'singularityRay', name: '奇点光束', icon: '🕳️', rarity: 'epic',
      description: '黑洞牵引光束，斩杀低血量敌人',
      pattern: 'singularityBeam', fireRate: 520, damage: 11, bulletSpeed: 350, bulletSize: 5,
      wellRadius: 120, pullForce: 100, wellDamage: 12, executeThreshold: 0.12,
      bulletColor: '#6600aa', trailColor: '#440066',
    },
    implosiveCluster: {
      id: 'implosiveCluster', name: '聚爆飞弹', icon: '💣', rarity: 'epic',
      description: '聚爆火箭牵引敌人并范围爆炸',
      pattern: 'clusterBomb', fireRate: 800, damage: 30, bulletSpeed: 300, bulletSize: 7,
      missileCount: 3, explosionRadius: 85, homingStrength: 0.04, wellRadius: 90, pullForce: 70,
      bulletColor: '#cc6644', trailColor: '#994422',
    },
    thunderChainMissile: {
      id: 'thunderChainMissile', name: '雷霆导链', icon: '⚡', rarity: 'epic',
      description: '追踪导弹命中后溅射连锁闪电',
      pattern: 'thunderMissile', fireRate: 720, damage: 26, bulletSpeed: 320, bulletSize: 6,
      missileCount: 3, homingStrength: 0.05, explosionRadius: 75, chainCount: 3, chainRange: 140,
      bulletColor: '#ffff66', trailColor: '#ffaa22',
    },
    voidAnnihilator: {
      id: 'voidAnnihilator', name: '虚空湮灭箭', icon: '🚀', rarity: 'epic',
      description: '虚空火箭爆炸后斩杀低血量敌人',
      pattern: 'voidRocket', fireRate: 760, damage: 34, bulletSpeed: 300, bulletSize: 7,
      missileCount: 3, homingStrength: 0.04, explosionRadius: 80, executeThreshold: 0.1,
      bulletColor: '#8822cc', trailColor: '#5500aa',
    },
    piercingShell: {
      id: 'piercingShell', name: '穿爆榴弹', icon: '🗡️', rarity: 'epic',
      description: '弹体贯穿敌群后爆炸，范围伤害',
      pattern: 'piercingExplosive', fireRate: 700, damage: 22, bulletSpeed: 550, bulletSize: 5,
      pierceCount: 2, explosionRadius: 70, explosionDamage: 18,
      bulletColor: '#ffcccc', trailColor: '#ff8888',
    },
    collapseCannon: {
      id: 'collapseCannon', name: '坍缩炮', icon: '💥', rarity: 'legendary',
      description: '引力井吞吸敌人后坍缩爆炸，斩杀低血量',
      pattern: 'implosion', fireRate: 1150, damage: 16, bulletSpeed: 210, bulletSize: 10,
      wellRadius: 135, pullForce: 110, explosionRadius: 95, executeThreshold: 0.12,
      bulletColor: '#ff6644', trailColor: '#cc3300',
    },
    huntBladeStorm: {
      id: 'huntBladeStorm', name: '猎刃风暴', icon: '💀', rarity: 'legendary',
      description: '旋转追踪飞刃群，撕碎敌阵',
      pattern: 'deathStorm', fireRate: 620, damage: 16, bulletSpeed: 380, bulletSize: 5,
      missileCount: 4, homingStrength: 0.06, homingRange: 400, spinSpeed: 6, pierceCount: 3,
      bulletColor: '#ddaa44', trailColor: '#aa7722',
    },
  });

  const fr = cfg.FUSION_RECIPES;
  if (fr?.weapons) {
    fr.tier2RequiredLevel = 5;
    fr.weapons.push(
      { id: 'w_omegaPlasma', ingredientA: 'plasmaGun', ingredientB: 'smartSpread', result: 'omegaPlasma', tier: 2,
        name: '欧米伽等离子', icon: '🌌', description: '等离子机枪 + 智能散射' },
      { id: 'w_hyperTesla', ingredientA: 'teslaOrbital', ingredientB: 'chainLightningGun', result: 'hyperTesla', tier: 2,
        name: '超高压特斯拉', icon: '⚡', description: '特斯拉浮游炮 + 超级连锁闪电' },
      { id: 'w_glacialPhantom', ingredientA: 'phantomBlade', ingredientB: 'frostMissile', result: 'glacialPhantom', tier: 2,
        name: '冰川幻影', icon: '❄️', description: '幻影之刃 + 冰霜导弹' },
      { id: 'w_volcanicStorm', ingredientA: 'magmaCannon', ingredientB: 'shockwave', result: 'volcanicStorm', tier: 2,
        name: '火山风暴', icon: '🌋', description: '熔岩炮 + 震荡波' },
      { id: 'w_voidNova', ingredientA: 'necroBeam', ingredientB: 'voidRocket', result: 'voidNova', tier: 2,
        name: '虚空新星', icon: '🕳️', description: '死灵光束 + 虚空火箭' },
      { id: 'w_stormPlasma', ingredientA: 'stormBlade', ingredientB: 'plasmaGun', result: 'omegaPlasma', tier: 2,
        name: '风暴等离子', icon: '🌀', description: '风暴之刃 + 等离子机枪（同归欧米伽）' },
    );
  }

  if (Array.isArray(cfg.SKILLS)) {
    cfg.SKILLS.push(
      { id: 'gx_overcharge', name: '过载充能', type: 'passive', rarity: 'rare',
        description: '攻击力+8%，射速+5%', icon: '⚡',
        effects: [{ stat: 'attack', op: 'multiply', value: 0.08 }, { stat: 'attackSpeed', op: 'multiply', value: 0.05 }] },
      { id: 'gx_bulwark2', name: '钢铁意志', type: 'passive', rarity: 'rare',
        description: '最大生命+12%，受伤减免+3%', icon: '🛡️',
        effects: [{ stat: 'hp', op: 'multiply', value: 0.12 }, { stat: 'defense', op: 'add', value: 0.03 }] },
      { id: 'gx_swift2', name: '疾风步', type: 'passive', rarity: 'uncommon',
        description: '移速+8%，拾取范围+20', icon: '💨',
        effects: [{ stat: 'speed', op: 'multiply', value: 0.08 }, { stat: 'pickupRange', op: 'add', value: 20 }] },
      { id: 'gx_crit2', name: '致命精准', type: 'passive', rarity: 'epic',
        description: '暴击率+6%，暴击伤害+15%', icon: '💥',
        effects: [{ stat: 'critRate', op: 'add', value: 0.06 }, { stat: 'critDamage', op: 'multiply', value: 0.15 }] },
      { id: 'gx_xp2', name: '博学', type: 'passive', rarity: 'uncommon',
        description: '经验获取+10%', icon: '📚',
        effects: [{ stat: 'xpMultiplier', op: 'multiply', value: 0.1 }] },
      { id: 'gx_fusionMastery', name: '融合精通', type: 'passive', rarity: 'legendary',
        description: '融合武器伤害+12%', icon: '🔮',
        effects: [{ stat: 'fusionDamage', op: 'multiply', value: 0.12 }] },
    );
  }
}

interface StgWindow extends Window {
  GAME_CONFIG?: {
    WEAPONS: Record<string, unknown>;
    SKILLS: unknown[];
    FUSION_RECIPES?: { weapons: unknown[]; tier2RequiredLevel?: number };
  };
  _contentExtApplied?: boolean;
}

declare const window: StgWindow;
