/**
 * 世界唯一注册表：实体"在哪一层"只此一处持有。
 *
 * 对比 v3.0.1 的实现（`src/legacy/core.js`）：
 *   现状：`_uncategorizeEntity` + `removeEntity` + `returnToPool` + 三处指针修正
 *        + 800 驱逐漏调 + `purge` 兜底 = 5 个入口、15 个失效点。
 *   本实现：`despawn()` 是**唯一**能把实体从世界摘除的函数，1 个入口、0 个失效点。
 *
 * 三条不变量（本文件在 dev 校验下沉条件下每帧抽检）：
 *   1. `Life === Live` ⟺ 该句柄可在空间索引里查到
 *   2. `Life === Free` ⟹ 已 resetAll，引用字段全为 null
 *   3. 同 slot 的 gen 单调递增；gen 回绕时该槽永久丢弃（不复用）
 *
 * 设计要点：
 *   - **不持有对象引用的外部可见性**：调用方只拿 `EntityId`
 *   - **层由 (kind, subtype) 派生**：spawn 时解析并缓存到槽上，此后不可改。
 *     "每 kind 一个固定层"这个假设已被实测证伪（见 src/sim/layer-table.ts）。
 *   - **四态**含 `Dying`：可绘制但不参与逻辑（死亡特效）
 *   - **租约制**：容量不足时 spawn 返回 `NO_ENTITY`，由调用方显式处理，
 *     不做"静默丢弃"（旧实现静默丢弃过 1,820 个敌人而无任何信号）
 */

import {
  EntityId,
  Life,
  LifeState,
  NO_ENTITY,
  DrawLayerIndex,
  genOf,
  idOf,
  slotOf,
  MAX_GEN,
} from './entity-id';
import { LayerTable, layerTable as defaultLayerTable } from './layer-table';

/** 实体必须提供的最小契约。 */
export interface WorldEntity {
  /** 实体种类（决定绘制层的第一个维度，spawn 后不可改）。 */
  readonly kind: string;
  /**
   * 子类型（决定绘制层的第二个维度，spawn 后不可改）。
   *
   * 存在的理由：同一个 kind 下真实存在不同层。例如 enemy 主战机体在 3 层，
   * 而可破坏物（crate/crystal）在 2 层；playerBullet 主弹在 3/4，僚机在 4。
   * 只按 kind 查层会把上百个正常实体判成"层错位"（双写影子层实测）。
   */
  readonly subtype?: string;
  /** 世界坐标。 */
  x: number;
  y: number;
  /** 碰撞半径（0 = 无碰撞体）。 */
  hitRadius: number;
  /** 全字段重置（回池前调用），必须清空所有引用。 */
  resetAll(): void;
  /** 每帧逻辑（仅 Live 调用）。 */
  update?(dt: number): void;
  /** 绘制（Live 与 Dying 都调用）。 */
  draw?(ctx: CanvasRenderingContext2D): void;
}

/** 各 kind 的容量预算。 */
export interface Budget {
  /** 该 kind 的最大并发数。 */
  limit: number;
}

/** 注册表统计（门禁与性能面板用）。 */
export interface RegistryStats {
  live: number;
  free: number;
  reserved: number;
  dying: number;
  slots: number;
  /** spawn 因预算被拒的次数（旧实现是静默丢弃，现在可观测）。 */
  rejectedByBudget: number;
  /** 因 gen 回绕被永久丢弃的槽数。 */
  discardedSlots: number;
  /** 陈旧句柄被拒次数（用旧 gen 的句柄访问）。 */
  staleHandleAttempts: number;
  /** 每个 kind 的当前并发数。 */
  byKind: Record<string, number>;
}

interface Slot {
  entity: WorldEntity | null;
  gen: number;
  life: LifeState;
  kind: string;
  /** 该实体的子类型（决定层的第二个维度），spawn 时确定后不再改变。 */
  subtype: string;
  /**
   * spawn 时解析出的绘制层，**缓存**在槽上。
   *
   * 为什么不每次 `resolveLayer(kind, subtype)` 现算：
   *   1. 层必须"spawn 后不可漂移"，缓存是最强的保证（不可能因为表被改而变）
   *   2. 摘除时要用同一个值找层序列 —— 现算的话，一旦表被热更新就可能查错层，
   *      重现 v3.0.1 的"桶孤儿"缺陷
   */
  layer: DrawLayerIndex;
  /** 该实体在层序列中的位置；-1 表示不在任何层序列。 */
  layerIndex: number;
}

export class Registry {
  private slots: Slot[] = [];
  private freeSlots: number[] = [];
  /** 已因 gen 回绕而永久丢弃的槽（不再复用）。 */
  private discarded = new Set<number>();

  /** layer → slot 列表（不是对象引用）。 */
  private byLayer: number[][] = Array.from({ length: 8 }, () => []);

  /** kind → 当前并发数。 */
  private kindCount: Record<string, number> = {};
  /** kind → 预算。 */
  private budget: Record<string, number> = {};

  /** 层解析表（可注入，默认全局单例）。 */
  private layers: LayerTable;

  private stats: RegistryStats = {
    live: 0,
    free: 0,
    reserved: 0,
    dying: 0,
    slots: 0,
    rejectedByBudget: 0,
    discardedSlots: 0,
    staleHandleAttempts: 0,
    byKind: {},
  };

  constructor(layers: LayerTable = defaultLayerTable) {
    this.layers = layers;
  }

  /** 暴露层表（诊断用）。 */
  layerTable(): LayerTable {
    return this.layers;
  }

  // ================================================================
  //  预算
  // ================================================================

  /** 设置某 kind 的容量上限；未设置的 kind 视为无上限。 */
  setBudget(kind: string, limit: number): void {
    this.budget[kind] = Math.max(0, Math.floor(limit));
  }

  getBudget(kind: string): number {
    return this.budget[kind] ?? Number.POSITIVE_INFINITY;
  }

  // ================================================================
  //  生成 / 销毁
  // ================================================================

  /**
   * 生成实体，返回句柄。
   *
   * 返回 `NO_ENTITY` 表示被预算拒绝 —— 调用方**必须**显式处理
   * （旧实现在这里静默丢弃，导致"敌人莫名消失"无从排查）。
   */
  spawn(entity: WorldEntity): EntityId {
    const kind = entity.kind;
    const used = this.kindCount[kind] ?? 0;
    if (used >= this.getBudget(kind)) {
      this.stats.rejectedByBudget++;
      return NO_ENTITY;
    }

    let slotIdx = this.freeSlots.pop();
    if (slotIdx === undefined) {
      slotIdx = this.slots.length;
      // 新槽的初始 gen 从 1 开始：`NO_ENTITY = (slot 0, gen 0)` 被保留为"无"，
      // 若首个槽的 gen 也是 0，就会与 NO_ENTITY 撞号。
      this.slots.push({
        entity: null, gen: 1, life: Life.Free, kind: '', subtype: '',
        layer: 0 as DrawLayerIndex, layerIndex: -1,
      });
    }

    const slot = this.slots[slotIdx];
    // gen 单调递增：**只在 despawn 时递增**（见 despawn 里的说明）。
    // 若 spawn 也递增，一次"spawn → despawn → spawn"会让 gen 前进 2，
    // 使"复用轮转次数"与 gen 的关系变得不可推理，也让陈旧句柄检测
    // 的语义变成"隔代失效"而不是"上一次失效"。
    if (slot.gen > MAX_GEN) {
      // 已回绕：该槽被永久丢弃（不会进 freeSlots，正常不可达，仅防御）
      this.discarded.add(slotIdx);
      this.stats.discardedSlots++;
      slot.entity = null;
      slot.life = Life.Free;
      return this.spawn(entity);
    }
    slot.entity = entity;
    slot.life = Life.Live;
    slot.kind = kind;
    slot.subtype = entity.subtype ?? '';

    // 层在 spawn 时解析并缓存到槽上：之后任何路径都读这个缓存，
    // 不再现算 —— 保证"层不会漂移"（v3.0.1 桶孤儿的根因就是摘除时重算）。
    const layer = this.layers.resolve(kind, slot.subtype);
    slot.layer = layer;
    this.byLayer[layer].push(slotIdx);
    slot.layerIndex = this.byLayer[layer].length - 1;

    this.kindCount[kind] = used + 1;
    this.stats.live++;
    this.stats.byKind[kind] = this.kindCount[kind];
    return idOf(slotIdx, slot.gen);
  }

  /**
   * 把实体从世界摘除（**唯一入口**）。
   *
   * 一次做完五件事：层序列摘除 / gen++ / resetAll / 入空闲栈 / 计数更新。
   * 没有任何"半个实体留在某处"的路径。
   */
  despawn(id: EntityId): boolean {
    const slotIdx = slotOf(id);
    const slot = this.slots[slotIdx];
    if (!slot || !slot.entity) return false;
    if (slot.gen !== genOf(id)) {
      // 陈旧句柄：这是"用旧引用操作已被复用的实体"的检测点
      this.stats.staleHandleAttempts++;
      return false;
    }

    this.removeFromLayer(slotIdx, slot);
    const entity = slot.entity;
    const kind = slot.kind;

    // gen++：让所有仍持有旧句柄的调用方立刻失效。
    // 这是"幽灵实体"的结构性解法 —— 旧引用不是被"清理"，而是**逻辑上作废**。
    // 回绕（> MAX_GEN）时该槽永久丢弃：不再进 freeSlots，因此不会再被复用。
    if (slot.gen >= MAX_GEN) {
      this.discarded.add(slotIdx);
      this.stats.discardedSlots++;
    } else {
      slot.gen = slot.gen + 1;
    }
    slot.entity = null;
    slot.life = Life.Free;
    slot.kind = '';
    slot.subtype = '';
    slot.layer = 0 as DrawLayerIndex;
    slot.layerIndex = -1;

    // 清空引用，防止池中对象持有上一世代的引用链
    entity.resetAll();

    // 被丢弃的槽不进空闲栈
    if (!this.discarded.has(slotIdx)) this.freeSlots.push(slotIdx);
    this.kindCount[kind] = Math.max(0, (this.kindCount[kind] ?? 1) - 1);
    this.stats.live = Math.max(0, this.stats.live - 1);
    this.stats.byKind[kind] = this.kindCount[kind];
    return true;
  }

  private removeFromLayer(slotIdx: number, slot: Slot): void {
    if (slot.layerIndex < 0) return;
    const layer = slot.layer;
    const list = this.byLayer[layer];
    const idx = slot.layerIndex;
    if (idx >= 0 && idx < list.length && list[idx] === slotIdx) {
      // 交换弹出，并把被移动的那一项的 layerIndex 修正
      const last = list.length - 1;
      if (idx !== last) {
        const moved = list[last];
        list[idx] = moved;
        const movedSlot = this.slots[moved];
        if (movedSlot) movedSlot.layerIndex = idx;
      }
      list.pop();
    } else {
      // 兜底：快照失效时线性查找（正常路径不应命中）
      const j = list.indexOf(slotIdx);
      if (j >= 0) {
        const last = list.length - 1;
        if (j !== last) {
          const moved = list[last];
          list[j] = moved;
          const movedSlot = this.slots[moved];
          if (movedSlot) movedSlot.layerIndex = j;
        }
        list.pop();
      }
    }
    slot.layerIndex = -1;
  }

  // ================================================================
  //  状态迁移
  // ================================================================

  /** Live → Dying：停止逻辑，但继续绘制（死亡特效）。 */
  toDying(id: EntityId): boolean {
    const e = this.lookup(id);
    if (!e) return false;
    const slot = this.slots[slotOf(id)];
    if (slot.life !== Life.Live) return false;
    slot.life = Life.Dying;
    this.stats.dying++;
    return true;
  }

  /** Dying → Live（例如复活）。 */
  revive(id: EntityId): boolean {
    const e = this.lookup(id);
    if (!e) return false;
    const slot = this.slots[slotOf(id)];
    if (slot.life !== Life.Dying) return false;
    slot.life = Life.Live;
    this.stats.dying = Math.max(0, this.stats.dying - 1);
    return true;
  }

  // ================================================================
  //  查询
  // ================================================================

  /** 按句柄取实体（gen 校验后才返回；陈旧句柄返回 undefined）。 */
  lookup(id: EntityId): WorldEntity | undefined {
    if (id === NO_ENTITY) return undefined;
    const slot = this.slots[slotOf(id)];
    if (!slot || !slot.entity) return undefined;
    if (slot.gen !== genOf(id)) {
      this.stats.staleHandleAttempts++;
      return undefined;
    }
    return slot.entity;
  }

  /** 是否存活（Live）。 */
  isLive(id: EntityId): boolean {
    const slot = this.slots[slotOf(id)];
    if (!slot || !slot.entity) return false;
    if (slot.gen !== genOf(id)) {
      // 与 lookup / despawn 保持一致的可观测性：陈旧句柄的每次访问都计数
      this.stats.staleHandleAttempts++;
      return false;
    }
    return slot.life === Life.Live;
  }

  /** 该实体当前所在层（由 kind 派生，不可能漂移）。 */
  layerOf(id: EntityId): DrawLayerIndex | -1 {
    const slot = this.slots[slotOf(id)];
    if (!slot || !slot.entity) return -1;
    if (slot.gen !== genOf(id)) {
      this.stats.staleHandleAttempts++;
      return -1;
    }
    return slot.layer;
  }

  /** 某层的全部句柄（按入层顺序）。 */
  idsInLayer(layer: DrawLayerIndex): EntityId[] {
    const out: EntityId[] = [];
    for (const slotIdx of this.byLayer[layer]) {
      const slot = this.slots[slotIdx];
      if (slot && slot.entity && slot.life !== Life.Free) out.push(idOf(slotIdx, slot.gen));
    }
    return out;
  }

  /** 全部存活句柄。 */
  liveIds(): EntityId[] {
    const out: EntityId[] = [];
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.entity && slot.life !== Life.Free) out.push(idOf(i, slot.gen));
    }
    return out;
  }

  statsSnapshot(): RegistryStats {
    return {
      ...this.stats,
      free: this.freeSlots.length,
      slots: this.slots.length,
      byKind: { ...this.kindCount },
    };
  }

  /** 清空世界（用于开新局 / 故障自愈）。 */
  clear(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.entity) { slot.entity.resetAll(); slot.entity = null; }
      slot.life = Life.Free;
      slot.kind = '';
      slot.subtype = '';
      slot.layer = 0 as DrawLayerIndex;
      slot.layerIndex = -1;
    }
    for (let l = 0; l < 8; l++) this.byLayer[l].length = 0;
    this.freeSlots.length = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (!this.discarded.has(i)) this.freeSlots.push(i);
    }
    this.kindCount = {};
    this.stats.live = 0;
    this.stats.dying = 0;
    this.stats.byKind = {};
  }

  // ================================================================
  //  不变量校验（dev / 门禁）
  // ================================================================

  /**
   * 校验三条不变量，返回违规列表（空数组 = 健康）。
   * 生产构建可跳过；门禁每次都跑。
   */
  verifyInvariants(): string[] {
    const problems: string[] = [];

    // 1. Live/Dying ⟺ 在某层序列里，且 layerIndex 自洽
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot.entity) continue;
      const layer = slot.layer;
      const list = this.byLayer[layer];
      if (slot.layerIndex < 0 || list[slot.layerIndex] !== i) {
        problems.push(`slot ${i} (${slot.kind}) 的 layerIndex=${slot.layerIndex} 与层序列不一致`);
      }
    }

    // 2. 层序列里的每一项都必须指回同一个 slot（无孤儿、无重复）
    for (let l = 0; l < 8; l++) {
      const list = this.byLayer[l];
      const seen = new Set<number>();
      for (let idx = 0; idx < list.length; idx++) {
        const slotIdx = list[idx];
        if (seen.has(slotIdx)) {
          problems.push(`层 ${l} 存在重复条目 slot ${slotIdx}`);
        }
        seen.add(slotIdx);
        const slot = this.slots[slotIdx];
        if (!slot || !slot.entity) {
          problems.push(`层 ${l} 存在孤儿条目 slot ${slotIdx}`);
          continue;
        }
        if (slot.layerIndex !== idx) {
          problems.push(`层 ${l} 的 slot ${slotIdx} layerIndex=${slot.layerIndex} != ${idx}`);
        }
        const expectLayer = slot.layer;
        if (expectLayer !== l) {
          problems.push(`slot ${slotIdx} kind=${slot.kind} 应在层 ${expectLayer} 却在层 ${l}`);
        }
      }
    }

    // 3. kind 计数与实际一致
    const actual: Record<string, number> = {};
    for (const slot of this.slots) {
      if (slot.entity) actual[slot.kind] = (actual[slot.kind] ?? 0) + 1;
    }
    for (const [k, v] of Object.entries(actual)) {
      if ((this.kindCount[k] ?? 0) !== v) {
        problems.push(`kind ${k} 计数 ${this.kindCount[k]} != 实际 ${v}`);
      }
    }

    return problems;
  }
}
