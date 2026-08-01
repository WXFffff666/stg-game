/**
 * i18n 引擎模块：stat/action/trigger/token 中文化映射 + 格式化函数。
 * 由 bootstrap.ts 在 mass-content-ext 运行前注册，挂载到 window.STG_I18N 供 legacy JS 消费。
 */
export const STAT_ZH: Record<string, string> = {
  'armorPierce': '护甲穿透',
  'arrowPrecision': '箭矢精准',
  'attack': '攻击力',
  'attackSpeed': '攻击速度',
  'axCleaveDamage': '斧刃横扫伤害',
  'axCleaveRadius': '斧刃横扫范围',
  'bearFortify': '熊之坚韧',
  'blindChance': '致盲率',
  'bloodOrbDrop': '血珠掉落',
  'boneArmor': '骨甲',
  'boneSpikeDamage': '骨刺伤害',
  'bounceCount': '弹射次数',
  'bounceRetention': '弹射衰减保留',
  'bowVolleyCount': '弓矢齐射数量',
  'bulletCount': '弹丸数量',
  'bulletRepelChance': '弹幕反弹几率',
  'bulletRepelRadius': '弹幕反弹范围',
  'bulletSize': '弹丸尺寸',
  'bulletSpeed': '弹丸速度',
  'burnDamage': '灼烧伤害',
  'burnDuration': '灼烧时长',
  'chainCount': '连锁次数',
  'chainDamage': '连锁伤害',
  'chainLightningChance': '连锁闪电几率',
  'chaosMultiplier': '混沌倍率',
  'chargeRate': '充能速率',
  'comboMultiplier': '连击倍率',
  'confuseChance': '混乱几率',
  'contractDamage': '契约伤害',
  'cooldownReduction': '冷却缩减',
  'craneDanceChance': '鹤舞几率',
  'critDamage': '暴击伤害',
  'critMult': '暴击伤害',
  'critRate': '暴击率',
  'crystalShardCount': '晶簇碎片数量',
  'crystalShards': '晶簇碎片',
  'daggerBackstabMult': '匕首背刺倍率',
  'daggerCritChance': '匕首暴击几率',
  'damageRedirect': '伤害转移',
  'decayRate': '凋零速率',
  'decaySpread': '凋零扩散',
  'decoyDuration': '诱饵持续时间',
  'defense': '防御',
  'desertScorchDamage': '沙漠灼伤伤害',
  'desertThirstSlow': '荒漠渴求减速',
  'destinyBuffAmount': '命运祝福幅度',
  'destinyBuffChance': '命运祝福几率',
  'dodgeChance': '闪避率',
  'dragonBreathDamage': '龙息伤害',
  'dragonBreathRadius': '龙息范围',
  'dreamConfuseChance': '梦境混乱几率',
  'dreamConfuseDuration': '梦境混乱时长',
  'droneBlock': '无人机格挡',
  'droneDamage': '无人机伤害',
  'droneFireRate': '无人机射速',
  'drones': '无人机数量',
  'dropRate': '掉落率',
  'dropRateBonus': '掉落加成',
  'dustBlindChance': '沙尘致盲几率',
  'dustSlowAmount': '沙尘减速幅度',
  'eagleSwoopDamage': '鹰隼俯冲伤害',
  'eagleSwoopRange': '鹰隼俯冲距离',
  'elementalBonus': '元素伤害加成',
  'explosionBonus': '爆炸伤害加成',
  'explosionRadius': '爆炸范围',
  'fateMarkBonus': '命运印记加成',
  'fateMarkChance': '命运印记几率',
  'fireTrail': '火焰拖尾',
  'forestRegen': '森林再生',
  'forestThornDamage': '森林荆棘伤害',
  'forgeStacksMax': '熔铸层数上限',
  'foxDodgeChance': '灵狐闪避几率',
  'foxTrickDamage': '狐火伤害',
  'freezeChance': '冰冻几率',
  'glassShardChance': '玻璃碎片几率',
  'goldBonus': '金币加成',
  'goldOnHit': '命中金币',
  'gravityRadius': '重力场半径',
  'gravitySlow': '重力减速',
  'guaranteedCrit': '必定暴击',
  'hammerStunChance': '战锤眩晕几率',
  'healAuraAmount': '治疗光环幅度',
  'healAuraRadius': '治疗光环范围',
  'healOnKill': '击杀治疗',
  'hp': '生命值',
  'hpRegen': '生命回复',
  'invincibleTime': '无敌时长',
  'karmaReflect': '业力反弹',
  'karmaStackBonus': '业力层数加成',
  'liesDeceiveChance': '谎言欺骗几率',
  'liesDeceiveDamage': '谎言欺骗伤害',
  'lifesteal': '吸血',
  'lightCharge': '圣光充能',
  'lionAuraDamage': '雄狮光环伤害',
  'lionAuraRadius': '雄狮光环范围',
  'lowHpBonus': '低血量加成',
  'luckBonus': '幸运加成',
  'magicBurstDamage': '魔力爆发伤害',
  'magicCharge': '魔力充能',
  'magmaPoolDamage': '熔岩池伤害',
  'magmaPoolRadius': '熔岩池范围',
  'markBonus': '印记加成',
  'markChance': '印记几率',
  'maxContracts': '契约上限',
  'maxHp': '最大生命值',
  'maxSouls': '灵魂上限',
  'maxStarCharge': '星能上限',
  'minionCount': '仆从数量',
  'minionDamage': '仆从伤害',
  'momentumRate': '动量速率',
  'mountainDefense': '山岳防御',
  'necroCurseDamage': '亡者诅咒伤害',
  'nightmareFearChance': '梦魇恐惧几率',
  'nightmareFearDuration': '梦魇恐惧时长',
  'oceanCurrentSlow': '洋流减速',
  'oceanDepthDamage': '深渊伤害',
  'orderRuneCount': '秩序符文数量',
  'orderRuneDamage': '秩序符文伤害',
  'overheal': '过量治疗',
  'phoenixFireDamage': '凤凰火焰伤害',
  'pickupRange': '拾取范围',
  'pierceCount': '穿透次数',
  'poisonDamage': '毒素伤害',
  'poisonDuration': '毒素时长',
  'poisonWeaken': '毒素虚弱',
  'randomEffectChance': '随机效果几率',
  'reflectDamage': '反弹伤害',
  'regenRate': '回复速率',
  'repairRate': '修理速率',
  'reviveCount': '复活次数',
  'ricochet': '弹射',
  'riverFlowBonus': '河流涌动加成',
  'riverFlowStack': '河流涌动层数',
  'robotDamage': '机械伤害',
  'runeDrop': '符文掉落',
  'runeDuration': '符文时长',
  'runeEffect': '符文效果',
  'scanRange': '扫描范围',
  'scoreMultiplier': '得分倍率',
  'shadowMeld': '暗影隐匿',
  'shardDamage': '碎片伤害',
  'shatterDamage': '碎裂伤害',
  'shieldAmount': '护盾值',
  'shieldReflect': '护盾反弹',
  'shieldRegen': '护盾回复',
  'shrapnelCount': '破片数量',
  'shroudRadius': '迷雾半径',
  'silkSnareChance': '蛛丝陷阱几率',
  'silkSnareDuration': '蛛丝陷阱时长',
  'skillBoost': '技能强化',
  'sleepChance': '沉睡几率',
  'slowAmount': '减速幅度',
  'slowChance': '减速几率',
  'snakeVenomDamage': '蛇毒伤害',
  'snakeVenomDuration': '蛇毒时长',
  'sonicDamage': '音波伤害',
  'sonicRadius': '音波范围',
  'soulBonus': '灵魂加成',
  'spearPierceCount': '长矛穿透次数',
  'speed': '移动速度',
  'spreadMult': '散射倍率',
  'stealthDuration': '潜行时长',
  'steamPressure': '蒸汽压力',
  'swordComboCount': '剑术连击次数',
  'tigerPounceDamage': '猛虎扑击伤害',
  'tigerPounceRange': '猛虎扑击距离',
  'timeSlowAmount': '时间减缓幅度',
  'trueDamageBonus': '真实伤害加成',
  'trueSightChance': '真实视野几率',
  'tundraFrostChance': '冻原霜冻几率',
  'tundraFrostDuration': '冻原霜冻时长',
  'voidExecuteChance': '虚空斩杀几率',
  'voidExecuteThreshold': '虚空斩杀阈值',
  'weakPointBonus': '弱点伤害加成',
  'weakPointChance': '弱点命中几率',
  'whipChainCount': '长鞭连锁次数',
  'windPushForce': '风压推力',
  'windWallRadius': '风墙范围',
  'wolfPackAttack': '狼群攻击',
  'wolfPackRadius': '狼群范围',
  'xpMultiplier': '经验加成',
};

export const ACTION_ZH: Record<string, string> = {
  'shockwave': '冲击波',
  'lightning': '闪电',
  'timeSlow': '时间减缓',
  'invincible': '无敌',
  'nova': '新星',
  'heal': '治疗',
  'burstFire': '爆发射击',
  'frostNova': '冰霜新星',
  'fireNova': '火焰新星',
  'overdrive': '过载',
  'execute': '斩杀',
  'blackHole': '黑洞',
  'tornado': '龙卷风',
  'voidRift': '虚空裂隙',
  'inferno': '炼狱喷发',
  'hailstorm': '冰雹风暴',
  'chainLightning': '连锁闪电',
  'thunderclap': '雷霆轰击',
  'holyNova': '圣光新星',
  'shadowStrike': '暗影突袭',
  'nightfall': '夜幕降临',
  'poisonSpread': '毒素扩散',
  'healingWard': '治疗结界',
  'counterStrike': '反击',
  'shieldBurst': '护盾爆裂',
  'explosion': '爆炸',
  'meteorShower': '流星陨落',
  'starBurst': '星辉爆裂',
  'bulletStorm': '弹幕风暴',
  'vampiricShield': '吸血护盾',
  'whirlwind': '旋风',
  'toxicNova': '剧毒新星',
  'summonTurret': '召唤炮台',
  'orbitalStrike': '轨道打击',
  'rewind': '时光回溯',
  'gravityCrush': '引力坍缩',
  'singularity': '奇点',
  'plague': '瘟疫',
  'plagueBlizzard': '凋零风暴',
  'runeChain': '符文连锁',
  'glacierBreak': '冰山倾覆',
  'voidStrike': '虚空斩击',
  'voidSphere': '虚空之球',
  'midas': '点石成金',
  'enrage': '狂怒',
  'bloodNova': '血月新星',
  'venomStrike': '剧毒打击',
  'runeExplosion': '符文爆炸',
  'earthquake': '地震',
  'megatonSlam': '泰坦重击',
  'venomBite': '毒针撕咬',
};

export const TRIGGER_ZH: Record<string, string> = {
  'onKill': '击杀时',
  'onHit': '命中时',
  'onCrit': '暴击时',
  'onDodge': '闪避时',
  'onPickup': '拾取时',
  'onLowHp': '低血量时',
  'onBlind': '致盲时',
  'onAttack': '攻击时',
  'onDecoyDestroy': '诱饵被毁时',
  'onKillFrozen': '击杀冻结时',
  'onLethalDamage': '致命伤害时',
  'onLevelUp': '升级时',
  'onMaxCharge': '充能满时',
  'onRuneTrigger': '符文触发时',
  'onStealthEnd': '潜行结束时',
};

/** 敌人 AI 行为中文化映射(图鉴"行为"展示用)。 */
export const AI_ZH: Record<string, string> = {
  'chaos': '混沌',
  'weaver': '织网者',
  'teleporter': '瞬移者',
  'kamikaze': '自杀式',
  'charger': '冲锋者',
  'spawner': '召唤者',
  'sniper': '狙击手',
  'follow': '跟随者',
  'sniperElite': '精英狙击',
  'tank': '坦克',
  'shielder': '护盾者',
  'splitter': '分裂者',
  'healer': '治疗者',
  'boss': '首领',
  'cross': '十字移动',
  'straight': '直线冲锋',
  'aimed': '瞄准射击',
  'swarmer': '蜂群',
  'invisible': '隐形',
  'splitMaster': '分裂大师',
  'parasite': '寄生',
  'devourer': '吞噬者',
  'laserTower': '激光炮台',
  'ghost': '幽灵',
  'phantom': '幻影',
  'mirror': '镜像',
  'magnet': '磁力',
  'time': '时间掌控',
  'voidEnemy': '虚空之敌',
  'boss_guardian': '守护首领',
  'boss_summoner': '召唤首领',
  'boss_dragon': '龙形首领',
  'boss_phantom': '幻影首领',
  // W4-39: 主题新敌人 + 扩展 BOSS
  'soulVampire': '吸血蝙蝠',
  'auraBearer': '光环使者',
  'berserkWolf': '狂暴狼',
  'teleportDemon': '传送魔',
  'boss_tank': '钢铁巨兽',
  'boss_void': '虚空领主',
  'boss_steelColossus': '钢铁巨像',
  'boss_shadowAssassin': '暗影刺客',
  'boss_elementLord': '元素领主',
  'boss_hiveMother': '虫巢母体',
  'boss_timeLord': '时间领主',
};

export const TOKEN_ZH: Record<string, string> = {
  'HP': '生命',
  'Boss': '首领',
  'px': '像素',
  'Lv.': '级',
  'XP': '经验',
  'Wave': '波次',
  'Seed': '种子',
  'ON': '开启',
  'Debuff': '减益',
  'DMG': '伤害',
};

/** buff/debuff type → 中文(buff 图标 tooltip 显示)。 */
export const BUFF_ZH: Record<string, string> = {
  'poison': '中毒',
  'speedDown': '减速',
  'damageDown': '减伤',
  'blind': '致盲',
  'curse': '诅咒',
  'reverseControl': '逆控',
};

/** 数值格式化：整数不带小数点，浮点保留最多 2 位。 */
function fmtNum(v: number): string {
  const n = Math.round(v * 100) / 100;
  return String(n);
}

/**
 * stat 格式化，按 op 语义：
 * - add:value<1 显示 +N%(乘 100)，value>=1 显示 +N(弹丸数量/拾取范围等整数 stat)
 * - multiply:value>=1 显示 ×N；0<value<1 显示 +N%(加成)；value<0 显示 -N%(减少)
 * - set:显示 =N
 */
export function fmtStat(stat: string, op: string, value: number): string {
  const name = STAT_ZH[stat] ?? stat;
  let suffix: string;
  switch (op) {
    case 'multiply':
      if (value >= 1) suffix = `×${fmtNum(value)}`;
      else if (value < 0) suffix = `-${fmtNum(-value * 100)}%`;
      else suffix = `+${fmtNum(value * 100)}%`;
      break;
    case 'set':
      suffix = `=${fmtNum(value)}`;
      break;
    case 'add':
    default:
      suffix =
        Math.abs(value) < 1
          ? `${value < 0 ? '-' : '+'}${fmtNum(Math.abs(value) * 100)}%`
          : `${value < 0 ? '-' : '+'}${fmtNum(Math.abs(value))}`;
      break;
  }
  return `${name}${suffix}`;
}

const ACTION_FIELDS: ReadonlyArray<readonly [string, string]> = [
  ['damage', '伤害'],
  ['radius', '半径'],
  ['count', '数量'],
  ['amount', '幅度'],
  ['duration', '持续时间'],
  ['chainCount', '连锁'],
  ['bulletCount', '弹丸'],
  ['shieldAmount', '护盾'],
  ['healAmount', '治疗'],
  ['healPerSec', '每秒治疗'],
  ['poisonDamage', '毒素伤害'],
  ['burnDamage', '灼烧伤害'],
  ['slowAmount', '减速'],
  ['pullForce', '引力'],
  ['fallRadius', '坠落半径'],
  ['freezeDuration', '冰冻时长'],
  ['burnDuration', '灼烧时长'],
  ['poisonDuration', '毒素时长'],
  ['stunDuration', '眩晕时长'],
];

/** action 格式化，如 释放冲击波（伤害50，半径220）。持续时间类字段附加 ms 单位。 */
export function fmtAction(fx: Record<string, unknown>): string {
  const raw = String(fx.action);
  const name = ACTION_ZH[raw] ?? raw;
  const parts: string[] = [];
  for (const [key, label] of ACTION_FIELDS) {
    const v = fx[key];
    if (typeof v !== 'number' || v === 0) continue;
    let lbl = label;
    if (key === 'amount') {
      if (raw === 'heal' || raw === 'healingWard') lbl = '恢复';
      else if (raw === 'timeSlow') lbl = '减缓';
    }
    if (raw === 'timeSlow' && key === 'amount') {
      parts.push(`${lbl}${fmtNum(v * 100)}%`);
      continue;
    }
    parts.push(/Duration/i.test(key) ? `${lbl}${fmtNum(v)}ms` : `${lbl}${fmtNum(v)}`);
  }
  return parts.length ? `释放${name}（${parts.join('，')}）` : `释放${name}`;
}

/** trigger 格式化，如 击杀时触发。 */
export function fmtTrigger(t: string): string {
  return `${TRIGGER_ZH[t] ?? t}触发`;
}

const PATTERN_ZH: Record<string, string> = {
  normal: '高频能量脉冲贯穿敌阵',
  spread: '扇形散射覆盖前方',
  homing: '制导弹头自动追踪目标',
  pierce: '贯穿弹道横扫敌群',
  laser: '激光切割一线扫射',
  arc: '弧形弹道包抄侧翼',
  missile: '制导导弹精准打击',
  explosive: '爆裂弹头范围轰炸',
  wave: '波形冲击波推进',
  needle: '针形连射压制敌阵',
  flame: '烈焰喷射焚毁敌群',
  iceShard: '冰晶碎片散射冻结',
  lightningBolt: '闪电弹跳跃传导',
  shuriken: '回旋飞刃切割敌阵',
  rocketLauncher: '火箭阵列倾泻火力',
  beamRifle: '光束步枪精准点射',
  smartSpread: '智能扇弹追踪弱点',
  plasmaGun: '等离子环蓄能轰击',
  frostCannon: '霜冻炮弹减速敌人',
  lightningGun: '电磁炮弹连锁电击',
  mineLayer: '地雷布设封锁区域',
  energyWhip: '能量长鞭抽打敌群',
  sawBlade: '锯齿飞轮回旋切割',
  venomGun: '剧毒喷射腐蚀敌群',
  magnetGun: '引力弹吸附聚怪',
};

/** 武器格式化，如 星尘脉冲 — 高频能量脉冲贯穿敌阵。i 为武器序号(可省略)。 */
export function fmtWeapon(name: string, pattern: string, i?: number): string {
  const desc = PATTERN_ZH[pattern] ?? '标准弹道持续输出';
  return i !== undefined && i > 0 ? `${name}#${i + 1} — ${desc}` : `${name} — ${desc}`;
}

export interface StgI18n {
  STAT_ZH: Record<string, string>;
  ACTION_ZH: Record<string, string>;
  TRIGGER_ZH: Record<string, string>;
  AI_ZH: Record<string, string>;
  TOKEN_ZH: Record<string, string>;
  BUFF_ZH: Record<string, string>;
  fmtStat: typeof fmtStat;
  fmtAction: typeof fmtAction;
  fmtTrigger: typeof fmtTrigger;
  fmtWeapon: typeof fmtWeapon;
}

/** 注册 i18n 到 window.STG_I18N，供 legacy JS 与后续内容生成消费。 */
export function registerI18n(): void {
  (window as StgWindow).STG_I18N = {
    STAT_ZH,
    ACTION_ZH,
    TRIGGER_ZH,
    AI_ZH,
    TOKEN_ZH,
    BUFF_ZH,
    fmtStat,
    fmtAction,
    fmtTrigger,
    fmtWeapon,
  };
}

interface StgWindow extends Window {
  STG_I18N?: StgI18n;
}

declare const window: StgWindow;
