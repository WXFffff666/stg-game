/**
 * 数据段 GAME_CONFIG.FUSION_RECIPES — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 融合配方（武器 / 技能通用）。 */
interface FusionRecipeConfig {
  id: string;
  ingredientA: string;
  ingredientB: string;
  result: string;
  name: string;
  icon: string;
  description: string;
  colorA: string;
  colorB: string;
  catalyst?: string;
  [key: string]: unknown;
}

/** 融合配方表。 */
interface FusionRecipesConfig {
  weapons: FusionRecipeConfig[];
  skills: FusionRecipeConfig[];
  requiredLevel: number;
  [key: string]: unknown;
}
export const FUSION_RECIPES = {

    weapons: [
      { id: 'w_plasma', ingredientA: 'laser', ingredientB: 'normal', result: 'plasmaGun',
        name: '等离子机枪', icon: '🔮', description: '攻速流 + 激光炮 = 高射速穿透等离子弹',
        colorA: '#00ffff', colorB: '#ffff00' },
      { id: 'w_smart', ingredientA: 'spread', ingredientB: 'homing', result: 'smartSpread',
        name: '智能散射', icon: '🌟', description: '散射弹 + 追踪弹 = 自动追踪扇形弹幕',
        colorA: '#ff8844', colorB: '#ff44ff' },
      { id: 'w_tesla', ingredientA: 'orbital', ingredientB: 'arc', result: 'teslaOrbital',
        name: '特斯拉浮游炮', icon: '⚡', description: '浮游炮 + 电弧链 = 链式闪电环绕浮游炮',
        colorA: '#88ddff', colorB: '#88ffff' },
      { id: 'w_phantom', ingredientA: 'boomerang', ingredientB: 'pierce', result: 'phantomBlade',
        name: '幻影之刃', icon: '👻', description: '回旋镖 + 穿甲弹 = 穿透回旋幻影飞刃',
        colorA: '#ff9944', colorB: '#ffffff' },
      { id: 'w_shockwave', ingredientA: 'explosive', ingredientB: 'wave', result: 'shockwave',
        name: '震荡波', icon: '🌊', description: '爆破弹 + 波动炮 = 范围爆炸波动冲击',
        colorA: '#ff4444', colorB: '#44ff88' },
      { id: 'w_plagueFlame', ingredientA: 'flame', ingredientB: 'needle', result: 'plagueFlame',
        name: '瘟疫火焰', icon: '☣️', description: '火焰喷射 + 针弹 = 持续灼烧穿透火焰',
        colorA: '#ff6600', colorB: '#aaffff' },
      { id: 'w_thunderIce', ingredientA: 'iceShard', ingredientB: 'lightningBolt', result: 'thunderIce',
        name: '雷暴冰暴', icon: '🌨️', description: '冰晶 + 雷电 = 冰冻连锁闪电',
        colorA: '#88ddff', colorB: '#ffff44' },
      { id: 'w_deathStorm', ingredientA: 'shuriken', ingredientB: 'missile', result: 'deathStorm',
        name: '死亡风暴', icon: '💀', description: '手里剑 + 导弹群 = 旋转追踪飞刃群',
        colorA: '#aaaacc', colorB: '#ff6622' },
      { id: 'w_singularityBeam', ingredientA: 'voidRift', ingredientB: 'photonBeam', result: 'singularityBeam',
        name: '奇点投射', icon: '🕳️', description: '虚空裂隙 + 光子束 = 黑洞光束',
        colorA: '#440088', colorB: '#ffffff' },
      { id: 'w_clusterBomb', ingredientA: 'gravityWell', ingredientB: 'rocketBarrage', result: 'clusterBomb',
        name: '集束炸弹', icon: '💣', description: '重力井 + 火箭弹幕 = 引力聚爆火箭',
        colorA: '#9966cc', colorB: '#ff4444' },
      { id: 'w_elementCannon', ingredientA: 'flame', ingredientB: 'iceShard', result: 'elementCannon',
        name: '元素炮', icon: '🌈', description: '火焰喷射 + 冰晶 = 冰火交替元素弹',
        colorA: '#ff6600', colorB: '#88ddff' },
      { id: 'w_thunderMissile', ingredientA: 'lightningBolt', ingredientB: 'missile', result: 'thunderMissile',
        name: '雷鸣导弹', icon: '⚡', description: '雷电 + 导弹群 = 闪电连锁追踪导弹',
        colorA: '#ffff44', colorB: '#ff6622' },
      { id: 'w_gravityBlade', ingredientA: 'shuriken', ingredientB: 'gravityWell', result: 'gravityBlade',
        name: '重力飞刃', icon: '🌀', description: '手里剑 + 重力井 = 引力回旋飞刃',
        colorA: '#aaaacc', colorB: '#9966cc' },
      { id: 'w_voidRocket', ingredientA: 'voidRift', ingredientB: 'rocketBarrage', result: 'voidRocket',
        name: '虚空火箭', icon: '🚀', description: '虚空裂隙 + 火箭弹幕 = 虚空爆炸火箭',
        colorA: '#440088', colorB: '#ff4444' },
      { id: 'w_photonNeedle', ingredientA: 'photonBeam', ingredientB: 'needle', result: 'photonNeedle',
        name: '光子针', icon: '💡', description: '光子束 + 针弹 = 超高速光子穿透针',
        colorA: '#ffffff', colorB: '#aaffff' },

      // ---- 新增融合配方 (10种) ----
      { id: 'w_venomFlame', ingredientA: 'flame', ingredientB: 'lightningBolt', result: 'venomFlame',
        name: '雷焰喷射', icon: '🔥', description: '火焰喷射 + 雷电 = 闪电灼烧火焰',
        colorA: '#ff6600', colorB: '#ffff44' },
      { id: 'w_frostStorm', ingredientA: 'iceShard', ingredientB: 'shuriken', result: 'frostStorm',
        name: '冰霜风暴', icon: '❄️', description: '冰晶 + 手里剑 = 冰冻旋转飞刃',
        colorA: '#88ddff', colorB: '#aaaacc' },
      { id: 'w_thunderShock', ingredientA: 'arc', ingredientB: 'wave', result: 'thunderShock',
        name: '雷霆冲击', icon: '⚡', description: '电弧链 + 波动炮 = 链式电弧波动',
        colorA: '#88ffff', colorB: '#44ff88' },
      { id: 'w_holyLight', ingredientA: 'homing', ingredientB: 'pierce', result: 'holyLight',
        name: '圣光洗礼', icon: '✨', description: '追踪弹 + 穿甲弹 = 追踪穿透圣光',
        colorA: '#ff44ff', colorB: '#ffffff' },
      { id: 'w_shadowNeedle', ingredientA: 'shuriken', ingredientB: 'needle', result: 'shadowNeedle',
        name: '暗影飞针', icon: '🌑', description: '手里剑 + 针弹 = 高速暗影飞针',
        colorA: '#aaaacc', colorB: '#aaffff' },
      { id: 'w_electricWave', ingredientA: 'wave', ingredientB: 'lightningBolt', result: 'electricWave',
        name: '电磁波', icon: '🌊', description: '波动炮 + 雷电 = 电磁波动冲击',
        colorA: '#44ff88', colorB: '#ffff44' },
      { id: 'w_napalm', ingredientA: 'explosive', ingredientB: 'flame', result: 'napalm',
        name: '凝固汽油弹', icon: '💥', description: '爆破弹 + 火焰喷射 = 燃烧爆炸弹',
        colorA: '#ff4444', colorB: '#ff6600' },
      { id: 'w_photonTracker', ingredientA: 'homing', ingredientB: 'laser', result: 'photonTracker',
        name: '光子追踪', icon: '🎯', description: '追踪弹 + 激光炮 = 自动追踪激光',
        colorA: '#ff44ff', colorB: '#00ffff' },
      { id: 'w_scatterSatellite', ingredientA: 'spread', ingredientB: 'orbital', result: 'scatterSatellite',
        name: '散射卫星', icon: '🛰️', description: '散射弹 + 浮游炮 = 散射浮游炮',
        colorA: '#ff8844', colorB: '#88ddff' },
      { id: 'w_piercingExplosive', ingredientA: 'pierce', ingredientB: 'explosive', result: 'piercingExplosive',
        name: '穿甲爆弹', icon: '🗡️', description: '穿甲弹 + 爆破弹 = 穿透后爆炸',
        colorA: '#ffffff', colorB: '#ff4444' },

      // ---- 新增武器融合配方 (5种) ----
      { id: 'w_magmaCannon', ingredientA: 'flame', ingredientB: 'explosive', result: 'magmaCannon',
        name: '熔岩炮', icon: '🌋', description: '火焰 + 爆破 = 灼烧爆炸熔岩弹',
        colorA: '#ff6600', colorB: '#ff4444' },
      { id: 'w_stormBlade', ingredientA: 'shuriken', ingredientB: 'iceShard', result: 'stormBlade',
        name: '风暴之刃', icon: '🌪️', description: '手里剑 + 冰晶 = 冰冻旋转风暴刃',
        colorA: '#aaaacc', colorB: '#88ddff' },
      { id: 'w_necroBeam', ingredientA: 'voidRift', ingredientB: 'needle', result: 'necroBeam',
        name: '死灵光束', icon: '💀', description: '虚空裂隙 + 针弹 = 吸血斩杀光束',
        colorA: '#440088', colorB: '#aaffff' },
      { id: 'w_chainLightningGun', ingredientA: 'lightningBolt', ingredientB: 'arc', result: 'chainLightningGun',
        name: '超级连锁闪电', icon: '⚡', description: '雷电 + 电弧链 = 强化连锁闪电',
        colorA: '#ffff44', colorB: '#88ffff' },
      { id: 'w_frostMissile', ingredientA: 'iceShard', ingredientB: 'missile', result: 'frostMissile',
        name: '冰霜导弹', icon: '🧊', description: '冰晶 + 导弹群 = 追踪冰冻导弹',
        colorA: '#88ddff', colorB: '#ff6622' },

      // ---- 新增融合剂配方 (5种) 额外消耗融合剂 ----
      { id: 'w_infernoVortex', ingredientA: 'flame', ingredientB: 'boomerang', result: 'infernoVortex',
        name: '炼狱涡旋', icon: '🌪️', description: '火焰 + 回旋镖 = 灼烧回旋冲击波', catalyst: 'catalystFire',
        colorA: '#ff6600', colorB: '#ff9944' },
      { id: 'w_voidRiftBlade', ingredientA: 'voidRift', ingredientB: 'shuriken', result: 'voidRiftBlade',
        name: '虚空飞刃', icon: '🌀', description: '虚空裂隙 + 手里剑 = 引力吞噬回旋刃', catalyst: 'catalystVoid',
        colorA: '#440088', colorB: '#aaaacc' },
      { id: 'w_thunderSpread', ingredientA: 'lightningBolt', ingredientB: 'spread', result: 'thunderSpread',
        name: '雷霆散射', icon: '⚡', description: '雷电 + 散射弹 = 连锁电弧散射弹', catalyst: 'catalystFire',
        colorA: '#ffff44', colorB: '#ff8844' },
      { id: 'w_laserMissile', ingredientA: 'laser', ingredientB: 'missile', result: 'laserMissile',
        name: '雷射导弹', icon: '🚀', description: '激光 + 导弹群 = 追踪雷射导弹', catalyst: 'catalystVoid',
        colorA: '#00ffff', colorB: '#ff6622' },
      { id: 'w_frostPierce', ingredientA: 'iceShard', ingredientB: 'pierce', result: 'frostPierce',
        name: '冰封穿刃', icon: '🧊', description: '冰晶 + 穿甲弹 = 冰冻穿透风暴刃', catalyst: 'catalystFire',
        colorA: '#88ddff', colorB: '#ffffff' },
    ],
    skills: [
      { id: 's_plagueBlizzard', ingredientA: 'ps_venom', ingredientB: 'ic_blizzard', result: 'fusion_plagueBlizzard',
        name: '瘟疫冰暴', icon: '🧊', description: '剧毒 + 暴风雪 = 减速+持续伤害区域',
        colorA: '#55cc44', colorB: '#66ddff' },
      { id: 's_stormFire', ingredientA: 'el_burn', ingredientB: 'th_thunderStorm', result: 'fusion_stormFire',
        name: '风暴烈焰', icon: '🌋', description: '灼烧 + 雷暴 = 连锁灼烧闪电',
        colorA: '#ff6600', colorB: '#ffff00' },
      { id: 's_vampiricShield', ingredientA: 'sh_bigger', ingredientB: 'ls_vampire', result: 'fusion_vampiricShield',
        name: '吸血护盾', icon: '🛡️', description: '护盾强化 + 吸血鬼 = 命中回血护盾',
        colorA: '#4488ff', colorB: '#ff3366' },
      { id: 's_voidGravity', ingredientA: 'gv_singularity', ingredientB: 'vd_voidRift', result: 'fusion_voidGravity',
        name: '虚空引力', icon: '🕳️', description: '奇点 + 虚空裂隙 = 引力吞噬黑洞',
        colorA: '#9966cc', colorB: '#440088' },

      // ---- 新增技能融合配方 (5种) ----
      { id: 's_shadowPoison', ingredientA: 'sd_ambush', ingredientB: 'ps_venom', result: 'fusion_shadowPoison',
        name: '暗影剧毒', icon: '🕷️', description: '暗影伏击 + 剧毒 = 隐身施放毒云',
        colorA: '#7755aa', colorB: '#55cc44' },
      { id: 's_frostLightning', ingredientA: 'ic_freeze', ingredientB: 'th_charged', result: 'fusion_frostLightning',
        name: '冰霜雷暴', icon: '🌨️', description: '冰冻 + 充能 = 冻结+雷暴连击',
        colorA: '#66ddff', colorB: '#ffff00' },
      { id: 's_burningVitality', ingredientA: 'el_burn', ingredientB: 'ls_vampire', result: 'fusion_burningVitality',
        name: '燃烧生机', icon: '🔥', description: '灼烧 + 吸血鬼 = 火焰吸血地狱',
        colorA: '#ff6600', colorB: '#ff3366' },
      { id: 's_voidShield', ingredientA: 'vd_voidTouch', ingredientB: 'sh_bigger', result: 'fusion_voidShield',
        name: '虚空护盾', icon: '🛡️', description: '虚空触碰 + 护盾强化 = 虚空吸收护盾',
        colorA: '#8844cc', colorB: '#4488ff' },
      { id: 's_timeGravity', ingredientA: 'tm_haste', ingredientB: 'gv_weight', result: 'fusion_timeGravity',
        name: '时空重力', icon: '⏳', description: '加速 + 重力增幅 = 时间减速+冲击波',
        colorA: '#88ccff', colorB: '#9966cc' },

      // ---- 新增融合剂配方 (1种) 额外消耗融合剂 ----
      { id: 's_ghostVenom', ingredientA: 'sd_ambush', ingredientB: 'vd_voidTouch', result: 'fusion_ghostVenom',
        name: '幽灵剧毒', icon: '🕷️', description: '暗影伏击 + 虚空触碰 = 隐身施放毒云', catalyst: 'catalystVoid',
        colorA: '#7755aa', colorB: '#8844cc' },
    ],
    // 两种材料都必须达到此等级才能融合
    requiredLevel: 3,
  
} satisfies FusionRecipesConfig;
