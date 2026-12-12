/**
 * 实体身份：句柄（slot + generation）。
 *
 * 为什么放弃"用对象引用做注册表键"（本项目三处真实的失效模式）：
 *   1. 对象引用无法检测"已被池复用" —— 实体归还后旧条目仍指向同一对象，
 *      于是被画的还是它（这正是"痕迹不回收 / 幽灵实体"的机制）。
 *   2. 对象引用无法表达"已归还但句柄还在" —— 子弹 `_deactivate()` 后
 *      仍留在分类数组里直到 flush。
 *   3. 对象引用让"从 8 个绘制桶 + 7 个分类数组移除"变成最多 15 次查找；
 *      句柄让归属只有 1 个位置。
 *
 * 编码：`20 bit slot | 12 bit gen`
 *   - slot 上限 1,048,576（远超实际同屏实体数）
 *   - gen 12 bit = 4096 次复用轮转；回绕时不复用该槽（丢弃并计数），
 *     从结构上排除"旧句柄命中新实体"
 *   - `NO_ENTITY = 0`（slot 0 + gen 0）保留为"无"
 *
 * 纯函数 + 常量，无副作用，可直接单测。
 */

/** 句柄类型（品牌化，防止与普通 number 混用）。 */
export type EntityId = number & { readonly __entityId: unique symbol };

/** 位宽。 */
export const SLOT_BITS = 20;
export const GEN_BITS = 12;
export const SLOT_MASK = (1 << SLOT_BITS) - 1;      // 0xFFFFF
export const GEN_MASK = (1 << GEN_BITS) - 1;        // 0xFFF
export const MAX_SLOTS = SLOT_MASK + 1;             // 1_048_576
export const MAX_GEN = GEN_MASK;                    // 4095

/** "无实体"。 */
export const NO_ENTITY = 0 as EntityId;

/** 组装句柄。 */
export function idOf(slot: number, gen: number): EntityId {
  const s = slot & SLOT_MASK;
  const g = gen & GEN_MASK;
  return (((g << SLOT_BITS) | s) >>> 0) as EntityId;
}

/** 取 slot。 */
export function slotOf(id: EntityId): number {
  return (id as number) & SLOT_MASK;
}

/** 取 generation。 */
export function genOf(id: EntityId): number {
  return ((id as number) >>> SLOT_BITS) & GEN_MASK;
}

/** 是否是有效句柄（非 NO_ENTITY 且位域合法）。 */
export function isValidId(id: EntityId): boolean {
  if (!Number.isInteger(id)) return false;
  if ((id as number) <= 0) return false;
  // slot 0 保留：只有 gen>0 时 slot 0 才可用
  const s = slotOf(id);
  const g = genOf(id);
  if (s === 0 && g === 0) return false;
  return true;
}

/** 便于日志/门禁输出。 */
export function idToString(id: EntityId): string {
  if (id === NO_ENTITY) return 'NO_ENTITY';
  return `E(${slotOf(id)}:g${genOf(id)})`;
}

/**
 * 生命周期四态。
 *
 * `Dying` 是相对 v3.0.1 新增的一态，解决一个现存矛盾：
 * "看得见但打不死、还能撞你"的幽灵实体，本质是既想画死亡特效、又不想让它
 * 参与逻辑，而旧实现只有 `active` 一个开关（要么全关、要么还在打）。
 */
export const Life = {
  Free: 0,
  Reserved: 1,
  Live: 2,
  Dying: 3,
} as const;

export type LifeState = typeof Life[keyof typeof Life];

export const LIFE_NAMES: Record<LifeState, string> = {
  [Life.Free]: 'Free',
  [Life.Reserved]: 'Reserved',
  [Life.Live]: 'Live',
  [Life.Dying]: 'Dying',
};

/**
 * 绘制层由 `kindId` 派生，不可写。
 *
 * 旧实现的 `drawLayer` 是实例字段，于是"入桶钳制 / 移除读当前值 / 绘制比原值"
 * 三处判据分裂，导致隐形实体与桶孤儿。这里把层固定成 kind 的属性：
 * 一个实体在 spawn 时就确定了层，之后**没有任何路径能改它**。
 */
export type DrawLayerIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * kind → 层 的默认映射（**已废弃，仅保留向后兼容**）。
 *
 * ⚠️ 单一事实源现在是 `src/sim/layer-table.ts` 的 `LAYER_DEFAULT_BY_KIND`
 * （按 (kind, subtype) 派生，见该文件表头）。这里保留旧名是为了不破坏
 * 既有 import；两者数值必须一致，由 tools/verify-layer-table.mjs 断言。
 *
 * 历史修正：`enemy` 曾是 4，实测主战敌机用 3（enemies.js:175），已改正。
 */
export const DEFAULT_LAYER_BY_KIND: Readonly<Record<string, DrawLayerIndex>> = {
  backgroundParticle: 0,
  item: 1,
  enemyBullet: 5,
  playerBullet: 3,
  enemy: 3,
  player: 5,
  particle: 6,
  effect: 6,
  obstacle: 5,
  damageNumber: 7,
};

/** 取某 kind 的默认绘制层（向后兼容包装；新代码请用 layer-table 的 layerOf）。 */
export function layerOfKind(kind: string): DrawLayerIndex {
  const v = DEFAULT_LAYER_BY_KIND[kind];
  return v === undefined ? 6 : v;
}
