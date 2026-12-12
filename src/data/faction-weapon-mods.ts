/**
 * 每个流派在发射武器时的子弹修正表（纯数据）。
 *
 * TS 化说明（v3.1.2）：原先在 src/legacy/faction-weapon-mods.js，是
 * `window.FACTION_BULLET_MODS = {...}` 一行纯字面量。选它的理由与
 * codex / upgrade-track 一致：**纯数据、零每帧调用、无 canvas 交互**。
 *
 * 但纯数据迁移有它自己的风险 —— 手抄 70 个流派的字段极易错位，而且
 * 错了不会报错，只会让某个流派静默失效。所以这里做了两件事：
 *   1. 用 `BulletMod` 接口约束**允许的字段名**：拼错字段名是编译错误，
 *      而不是运行时静默失效（原来 `{ factionCritBouns: 0.1 }` 能一路通过）。
 *   2. 迁移时用脚本逐字段比对旧表，门禁 verify-faction-mods-parity 再独立
 *      重算一次（解析旧 .js 文本 → 与新 TS 表深比对），保证零漂移。
 *
 * 字段消费方（不在此处改变任何语义）：
 *   - 弹道 mod：weapons.js `_fireWeapon` / bullets.js `_create`
 *   - 玩家 stat：player.js / faction-effects.js / main.js 读 stats
 *   - 空 entry（mirror / darkGold / tech / chaos / crystal / fox / phantom）：
 *     效果全在 faction-effects.js 的 HANDLERS 里实现，此处保留空对象占位，
 *     **不能删** —— 删了会让 `FACTION_BULLET_MODS[id]` 变 undefined。
 */

/** 单条流派的子弹/属性修正。全部字段可选；未出现的字段不生效。 */
export interface BulletMod {
  /** 暴击加成（加法）。 */
  factionCritBonus?: number;
  /** 击退力度。 */
  knockbackForce?: number;
  /** 处决阈值（血量比例低于此值直接击杀）。 */
  executeThreshold?: number;
  /** 虚空处决阈值（部分流派双阈值，与 executeThreshold 并存）。 */
  voidExecuteThreshold?: number;
  /** 连锁次数。 */
  chainCount?: number;
  /** 连锁范围（像素）。 */
  chainRange?: number;
  /** 连锁伤害衰减比例。 */
  chainDamage?: number;
  /** 灼烧伤害。 */
  burnDamage?: number;
  /** 灼烧持续（毫秒）。 */
  burnDuration?: number;
  /** 中毒伤害。 */
  poisonDamage?: number;
  /** 中毒持续（毫秒）。 */
  poisonDuration?: number;
  /** 吸血比例。 */
  lifesteal?: number;
  /** 命中治疗量。 */
  healOnHit?: number;
  /** 减速比例。 */
  slowAmount?: number;
  /** 减速持续（毫秒）。 */
  slowDuration?: number;
  /** 冻结概率。 */
  freezeChance?: number;
  /** 穿甲次数。 */
  pierceCount?: number;
  /** 反弹次数。 */
  bounceCount?: number;
  /** 反弹伤害保留比例。 */
  bounceRetention?: number;
  /** 引力拉扯力。 */
  gravityPull?: number;
  /** 弹幕斥力概率。 */
  bulletRepelChance?: number;
  /** 低血加成。 */
  lowHpBonus?: number;
  /** 掉落率加成。 */
  dropRateBonus?: number;
  /** 音波伤害。 */
  sonicDamage?: number;
  /** 充能速率。 */
  chargeRate?: number;
  /** 减速光环强度。 */
  slowAura?: number;
  /** 睡眠概率。 */
  sleepChance?: number;
  /** 致盲概率。 */
  blindChance?: number;
  /** 龙卷风概率。 */
  tornadoChance?: number;
  /**
   * 闪避概率（玩家 stat，不是弹道 mod）。
   *
   * ⚠️ 注意：疾风流（extFac_wind）**不能**再带这个字段。它历史上的
   * dodgeChance 修正在提交 6ccce62「dodge invincibility exploit」中被
   * **有意删除** —— 那是修一个闪避无敌漏洞，不是遗漏。迁移时我一度把它
   * "补"回去，被 parity 门禁（取最新版本比对）拦下。
   *
   * 本接口保留该字段名是因为其它地方仍在用它：player.js:1931 会把它
   * 累加进 _baseStats.dodgeChance。
   */
  dodgeChance?: number;
}

/** 流派 id → 修正表。 */
export type FactionBulletModTable = Record<string, BulletMod>;

export const FACTION_BULLET_MODS: FactionBulletModTable = {
  // ===== 核心 10 个 =====
  attackSpeed:  { factionCritBonus: 0.04 },
  counter:      { knockbackForce: 45 },
  crit:         { factionCritBonus: 0.12, executeThreshold: 0.08 },
  summon:       { chainCount: 1, chainRange: 90 },
  elemental:    { burnDamage: 6, burnDuration: 2500 },
  lifesteal:    { lifesteal: 0.04 },
  shield:       { knockbackForce: 35, healOnHit: 1 },
  poison:       { poisonDamage: 8, poisonDuration: 3500 },
  ice:          { slowAmount: 0.35, slowDuration: 2200, freezeChance: 0.06 },
  barrage:      { pierceCount: 1 },

  // ===== 扩展 =====
  gravity:      { gravityPull: 35, slowAmount: 0.2, slowDuration: 1500 },
  void:         { executeThreshold: 0.12, voidExecuteThreshold: 0.12 },
  thunder:      { chainCount: 3, chainRange: 140, chainDamage: 0.45 },
  wind:         { knockbackForce: 90 },
  shadow:       { factionCritBonus: 0.05 },
  holy:         { healOnHit: 3 },
  blood:        { lifesteal: 0.06, lowHpBonus: 0.08 },
  magnet:       { bulletRepelChance: 0.08, gravityPull: 25 },
  mirror:       {},
  time:         { slowAmount: 0.25, slowDuration: 1800, slowAura: 0.08 },
  fury:         { lowHpBonus: 0.1, factionCritBonus: 0.06 },
  luck:         { factionCritBonus: 0.05, dropRateBonus: 0.05 },
  sonic:        { sonicDamage: 0.12, knockbackForce: 50 },
  minion:       { lifesteal: 0.02, healOnHit: 1 },
  data:         { factionCritBonus: 0.08 },
  nature:       { healOnHit: 2 },
  psychic:      { factionCritBonus: 0.06 },
  explosive:    { burnDamage: 4, burnDuration: 2000 },
  mech:         { pierceCount: 1, chainCount: 1, chainRange: 100 },
  rune:         { chainCount: 1, chainRange: 110 },
  star:         { chargeRate: 0.6, factionCritBonus: 0.04 },
  darkGold:     {},
  storm:        { tornadoChance: 0.1, knockbackForce: 70 },
  soul:         { lifesteal: 0.03 },
  genesis:      { factionCritBonus: 0.03 },
  tech:         {},
  chaos:        {},

  // ===== 元素/自然主题 =====
  light:        { burnDamage: 4, burnDuration: 2000, healOnHit: 1 },
  dark:         { factionCritBonus: 0.07 },
  lava:         { burnDamage: 9, burnDuration: 3000 },
  steam:        { slowAmount: 0.15, slowDuration: 1500, knockbackForce: 40 },
  dust:         { blindChance: 0.08, slowAmount: 0.12, slowDuration: 2000 },
  metal:        { pierceCount: 2 },
  glass:        { factionCritBonus: 0.1 },
  silk:         { slowAmount: 0.3, slowDuration: 2200, sleepChance: 0.04 },
  bone:         { pierceCount: 1 },
  crystal:      {},
  tundra:       { slowAmount: 0.4, slowDuration: 2500, freezeChance: 0.1 },
  desert:       { burnDamage: 5, burnDuration: 2500, slowAmount: 0.1, slowDuration: 1500 },
  forest:       { healOnHit: 1, poisonDamage: 3, poisonDuration: 2000 },
  mountain:     { knockbackForce: 60 },
  river:        { slowAmount: 0.18, slowDuration: 1800 },
  ocean:        { slowAmount: 0.22, slowDuration: 2000, poisonDamage: 4, poisonDuration: 2500 },
  phoenix:      { burnDamage: 8, burnDuration: 2800, healOnHit: 2 },
  dragon:       { burnDamage: 10, burnDuration: 3000, knockbackForce: 55 },

  // ===== 武器风格流派 =====
  arrow:        { pierceCount: 1, factionCritBonus: 0.1 },
  spear:        { pierceCount: 2 },
  hammer:       { knockbackForce: 100 },
  whip:         { chainCount: 1, chainRange: 130, slowAmount: 0.2, slowDuration: 1500 },
  sword:        { factionCritBonus: 0.06, pierceCount: 1 },
  ax:           { knockbackForce: 75 },
  dagger:       { factionCritBonus: 0.12 },
  staff:        { burnDamage: 5, burnDuration: 2000, slowAmount: 0.15, slowDuration: 1500 },
  bow:          { pierceCount: 1, factionCritBonus: 0.08 },

  // ===== 野兽流派 =====
  wolf:         { factionCritBonus: 0.05 },
  bear:         { knockbackForce: 80 },
  eagle:        { factionCritBonus: 0.09, pierceCount: 1 },
  snake:        { poisonDamage: 7, poisonDuration: 3000 },
  lion:         { knockbackForce: 65, factionCritBonus: 0.05 },
  tiger:        { factionCritBonus: 0.08, knockbackForce: 55 },
  fox:          {},
  crane:        { healOnHit: 1 },

  // ===== 神秘流派 =====
  dream:        { sleepChance: 0.06 },
  nightmare:    { sleepChance: 0.05, blindChance: 0.08 },
  fate:         { executeThreshold: 0.06 },
  destiny:      { factionCritBonus: 0.05, healOnHit: 1 },
  karma:        { lifesteal: 0.03 },
  order:        { pierceCount: 1, factionCritBonus: 0.04 },
  truth:        { pierceCount: 2, executeThreshold: 0.05 },
  lies:         { blindChance: 0.1 },

  // ===== 特色 =====
  phantom:      {},
  chain:        { chainCount: 4, chainRange: 160, chainDamage: 0.5 },
  decay:        { poisonDamage: 6, poisonDuration: 4000 },
  momentum:     { knockbackForce: 45, factionCritBonus: 0.04 },
  pact:         { lifesteal: 0.02 },
  forge:        { burnDamage: 3, burnDuration: 2000 },
  rebound:      { bounceCount: 2, bounceRetention: 0.65 },
  shroud:       { blindChance: 0.12 },

  // ===== 批量内容扩展流派(20 个)— 弹道/玩家 stat mods,效果在 faction-effects.js HANDLERS 实现 =====
  extFac_blaze:   { burnDamage: 7, burnDuration: 2800 },
  extFac_frost:   { slowAmount: 0.35, slowDuration: 2200, freezeChance: 0.08 },
  extFac_storm:   { chainCount: 3, chainRange: 150, chainDamage: 0.45 },
  extFac_void:    { executeThreshold: 0.12, voidExecuteThreshold: 0.12 },
  extFac_holy:    { healOnHit: 3 },
  extFac_shadow:  { factionCritBonus: 0.08 },
  extFac_nature:  { healOnHit: 2, lifesteal: 0.03 },
  extFac_steel:   { pierceCount: 1, knockbackForce: 50 },
  extFac_chaos:   {},
  extFac_crystal: { factionCritBonus: 0.06, pierceCount: 1 },
  extFac_blood:   { lifesteal: 0.06, lowHpBonus: 0.08 },
  extFac_wind:    { knockbackForce: 85 },
  extFac_poison:  { poisonDamage: 8, poisonDuration: 3500 },
  extFac_mech:    { pierceCount: 1, chainCount: 1, chainRange: 100 },
  extFac_star:    { chargeRate: 0.6, factionCritBonus: 0.04 },
  extFac_time:    { slowAmount: 0.25, slowDuration: 1800, slowAura: 0.08 },
  extFac_gravity: { gravityPull: 35, slowAmount: 0.2, slowDuration: 1500 },
  extFac_sonic:   { sonicDamage: 0.12, knockbackForce: 50 },
  extFac_plague:  { poisonDamage: 7, poisonDuration: 4000 },
  extFac_rune:    { chainCount: 1, chainRange: 110 },
};

/** 合法字段名集合（供门禁检查"有没有拼错的字段"）。 */
export const BULLET_MOD_FIELDS: ReadonlySet<string> = new Set<keyof BulletMod>([
  'factionCritBonus', 'knockbackForce', 'executeThreshold', 'voidExecuteThreshold',
  'chainCount', 'chainRange', 'chainDamage', 'burnDamage', 'burnDuration',
  'poisonDamage', 'poisonDuration', 'lifesteal', 'healOnHit', 'slowAmount',
  'slowDuration', 'freezeChance', 'pierceCount', 'bounceCount', 'bounceRetention',
  'gravityPull', 'bulletRepelChance', 'lowHpBonus', 'dropRateBonus', 'sonicDamage',
  'chargeRate', 'slowAura', 'sleepChance', 'blindChance', 'tornadoChance', 'dodgeChance',
]);

/** 取某流派的修正（缺失时返回空对象，避免调用方到处判空）。 */
export function factionBulletMod(factionId: string): BulletMod {
  return FACTION_BULLET_MODS[factionId] ?? {};
}
