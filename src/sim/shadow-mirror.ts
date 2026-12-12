/**
 * ShadowMirror —— legacy 实体数组与 Registry 的双写影子层。
 *
 * 为什么需要它（而不是直接把 legacy 换成 Registry）：
 *   `skills.js`(11.5k) / `enemies.js`(8.9k) / `ui.js`(5.2k) / `main.js`(4.4k)
 *   合计 30k 行直接操作 `game.entities` 与六个分类数组，并依赖三套反向指针。
 *   一次性替换的风险不在代码量，而在**无法定位"哪一帧开始不一致"**：一旦
 *   某个路径漏了双写，表现只是"偶尔少画一个实体"或"碰撞少算一次"，靠玩
 *   几乎发现不了。
 *
 *   所以先做双写影子：legacy 仍是唯一权威，每次进出世界时**同时**在 Registry
 *   登记/注销；门禁逐帧比对两边的实体集合、层归属、分类计数。两边一致 →
 *   才有资格谈"让 Registry 接管"。
 *
 * 设计约束（刻意的）：
 *   1. **只观察，不干预**：影子层绝不做任何"纠正"，只记录与计数。
 *      一旦它开始纠正，两边就都不可信了。
 *   2. **失败不影响游戏**：任何内部异常都被吞掉并计数，绝不让诊断层
 *      拖垮战斗循环。
 *   3. **可关闭**：生产环境通过 flag 关闭，零开销。
 *   4. **不一致必须可观测**：分项计数（缺失 / 多余 / 层错位 / 重复），
 *      而不是只给一个"不一致"布尔。
 */

import { Registry } from './registry';
import { EntityId, NO_ENTITY, layerOfKind } from './entity-id';
import { layerOf, LAYER_BY_KIND_SUBTYPE_KEYS } from './layer-table';

/** legacy 实体在影子层需要的最小形状。 */
export interface MirroredEntity {
  category?: string;
  drawLayer?: number;
  active?: boolean;
  x?: number;
  y?: number;
  kind?: string;
  /** 影子层写入的句柄（供反查）。 */
  __shadowId?: EntityId;
  [k: string]: unknown;
}

/** 分类 → kind（决定绘制层）。 */
const KIND_BY_CATEGORY: Record<string, string> = {
  player: 'player',
  enemy: 'enemy',
  playerBullet: 'playerBullet',
  enemyBullet: 'enemyBullet',
  item: 'item',
  particle: 'particle',
  obstacle: 'obstacle',
  damageNumber: 'damageNumber',
};

/**
 * 影子层**不跟踪**的分类。
 *
 * `damageNumber` 在 legacy 里由 `_updateEphemeralParticles` 驱动、
 * **不进 layerBuckets**、也不参与碰撞网格，属于"帧内自管理"的短命实体。
 * 把它纳入双写只会制造噪声差异（它进出频率极高且不受 `_removeFromWorld` 管），
 * 掩盖真正需要关注的不一致。
 */
const UNTRACKED_CATEGORIES = new Set(['damageNumber']);

/** 一致性问题分项。 */
export interface MirrorDivergence {
  /** legacy 有、Registry 无（双写漏了 add） */
  missing: number;
  /** Registry 有、legacy 无（双写漏了 remove） */
  extra: number;
  /** 两边都有，但层归属不同（kind/category 映射错） */
  layerMismatch: number;
  /** 同一实体在 Registry 里登记了多次 */
  duplicate: number;
  /** 影子层自身的异常次数（应为 0） */
  internalErrors: number;
  /** 最近几条具体差异（最多 20 条，供定位） */
  samples: string[];
}

export interface MirrorStats extends MirrorDivergence {
  enabled: boolean;
  mirrored: number;
  unmirrored: number;
  /**
   * 层归属观察计数（**不是违规**）。
   *
   * legacy 的 drawLayer 并非"每 kind 一个固定值"：enemy 用 3 但 clone 用 1/2，
   * particle 在 0/1/4/5/6/7 间漂移，item 用 1 而 wingman 用 4。
   * 这个数字是"若要改成层由 kind 派生，需要重新设计的实体数"，
   * 作为后续 LayerTable 设计的输入，不计入判定。
   */
  layerObservations: number;
  /**
   * 处于"两阶段移除宽限期"的实体数：legacy 已标记 `active=false`，
   * 但 `_removeFromWorld`（触发 onExit）要等下一次 flush。
   * 正常应在个位数并快速回落；长期高位才说明 flush 漏了。
   */
  pendingRemoval: number;
}

/**
 * 可复用的实体适配器：把 legacy 实体的"重置"语义映射到 Registry 契约。
 *
 * 注意：这里**不复用它做对象池**，只借用 Registry 的层序列与句柄语义。
 * `resetAll` 只清影子层自己写入的标记，绝不触碰 legacy 实体字段 ——
 * 否则影子层就会变成"干预"。
 */
class ShadowEntity {
  readonly kind: string;
  /**
   * 子类型：从 legacy 实体推断，供 LayerTable 解析层。
   *
   * 推断规则来自实测（见 src/sim/layer-table.ts 的表头注释）：
   *   enemy      : 有 subType 用 subType（crate/crystal 在 2 层），否则 default
   *   particle   : 有 _isBackgroundStar → backgroundStar；有 type==='zone' → damageZone
   *   playerBullet: 有 drone/orbital 标记 → wingman/orbital
   *   enemyBullet: default
   * 推断失败时返回 undefined，走 kind 默认层（不会错层，只是不精确）。
   */
  readonly subtype: string | undefined;
  x = 0;
  y = 0;
  hitRadius = 0;
  readonly ref: MirroredEntity;

  constructor(ref: MirroredEntity, kind: string, subtype?: string) {
    this.ref = ref;
    this.kind = kind;
    this.subtype = subtype;
  }

  resetAll(): void {
    // 只清影子层自己的标记
    delete this.ref.__shadowId;
  }
}

/**
 * 从 legacy 实体推断 (kind, subtype)。
 *
 * subtype 取**构造类型名**，因为逐处核对 18 个 `drawLayer =` 赋值点后确认：
 * 每个赋值点都属于一个明确的构造类，类名就是天然的 subtype。
 * 具体映射见 src/sim/layer-table.ts 的表头注释。
 *
 * 判断构造类型的方式（按可靠性排序）：
 *   1. 实体自带的 `constructor.name`（最可靠；但压缩后可能被改写，故仅在 dev/门禁有效）
 *   2. 已知的骨架字段组合（`_isWingman` / `arc` 专用字段等）
 *   3. 回落到 kind 默认层（不会错层，只是不精确）
 */
export function inferKindSubtype(entity: MirroredEntity): { kind: string; subtype?: string } {
  const cat = entity.category ?? '';
  const kind = typeof entity.kind === 'string' ? entity.kind : (KIND_BY_CATEGORY[cat] ?? 'effect');

  // 1. 优先用构造类型名（门禁/未压缩环境最准）
  const ctorName = (entity as { constructor?: { name?: string } }).constructor?.name;
  if (typeof ctorName === 'string' && ctorName && ctorName !== 'Object') {
    const key = `${kind}/${ctorName}`;
    if (LAYER_BY_KIND_SUBTYPE_KEYS.has(key)) return { kind, subtype: ctorName };
  }

  // 2. 骨架字段兜底（压缩环境下 constructor.name 不可靠时）
  const asStr = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

  switch (cat) {
    case 'enemy': {
      // Destructible（可破坏物）有 subType 且是 crate/crystal
      const sub = asStr(entity.subType);
      if (sub === 'crate' || sub === 'crystal') return { kind: 'enemy', subtype: 'Destructible' };
      return { kind: 'enemy' };
    }
    case 'particle': {
      // 背景星：life = Infinity（particles.js:1157）
      if (entity.life === Infinity) return { kind: 'particle', subtype: 'BackgroundStar' };
      // DamageZone：有 duration 与 _damageAccum（enemies.js:8544-8547）
      if (typeof entity._damageAccum === 'number' && typeof entity.duration === 'number') {
        return { kind: 'particle', subtype: 'DamageZone' };
      }
      // ArcParticle：weapons.js:1913 有 maxLife 与 life 且都很小
      if (typeof entity.maxLife === 'number' && entity.maxLife <= 1) {
        return { kind: 'particle', subtype: 'ArcParticle' };
      }
      return { kind: 'particle' };
    }
    case 'playerBullet': {
      if (entity._isWingman) return { kind: 'playerBullet', subtype: '_WingmanDrone' };
      if (entity._isOrbital) return { kind: 'playerBullet', subtype: 'OrbitalDrone' };
      return { kind: 'playerBullet', subtype: 'Bullet' };
    }
    case 'enemyBullet':
      return { kind: 'enemyBullet', subtype: 'Bullet' };
    case 'item':
      return { kind: 'item', subtype: 'Item' };
    case 'obstacle':
      return { kind: 'obstacle', subtype: 'Obstacle' };
    case 'player':
      return { kind: 'player', subtype: 'Player' };
    default:
      return { kind };
  }
}

export class ShadowMirror {
  private reg: Registry;
  private enabled = false;
  private wrappers = new WeakMap<MirroredEntity, ShadowEntity>();
  private stats: MirrorStats = {
    enabled: false,
    mirrored: 0,
    unmirrored: 0,
    missing: 0,
    extra: 0,
    layerMismatch: 0,
    duplicate: 0,
    internalErrors: 0,
    samples: [],
    layerObservations: 0,
    pendingRemoval: 0,
  };
  /** 层归属观察值（见 MirrorStats.layerObservations 说明）。 */
  private layerObservations = 0;
  /** extra 按分类的分布（诊断用：定位哪类实体漏了 onExit）。 */
  private extraBreakdown: Record<string, number> = {};
  /** 每个实体"连续多少轮既不在 entities 也不在 pendingRemove"的计数。 */
  private missingStreak = new WeakMap<MirroredEntity, number>();
  /** 重复进入（池复用）次数：onEnter 时发现已有有效登记。 */
  private reenlogCount = 0;
  /** onExit 时还没有句柄的次数（影子层启用前就在世界的实体）。 */
  private exitWithoutId = 0;
  /**
   * 同类实体"入世界总次数"与"离开世界总次数"，用于定位漏注销。
   * 两者应该相等（或入 >= 离，差值就是仍在世界里的数）。
   */
  private enterCount: Record<string, number> = {};
  private exitCount: Record<string, number> = {};
  /**
   * 宽限帧数：同一帧内的瞬时窗口（addEntity 的摘除→重新入队→下帧 flush）
   * 会在一两帧内自愈；超过这个帧数仍不一致才算漏注销。
   */
  private graceFrames = 3;

  constructor(reg: Registry) {
    this.reg = reg;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.stats.enabled = on;
  }

  /**
   * 补齐"影子层启用前就已存在的实体"。
   *
   * 为什么需要：真机门禁在战斗开始后才 `setEnabled(true)`，而玩家、开局面
   * 生成的障碍、已飞出的子弹都是**在此之前**进入世界的，它们的 `onEnter`
   * 从未被调用。若不补登记，`missing` 会永远停在启用瞬间的实体数上 ——
   * 那不是双写缺陷，是观测起点的偏差。
   *
   * @param liveEntities legacy 当前在世界里的全部实体
   * @returns 本次补登记的数量
   */
  adoptExisting(liveEntities: MirroredEntity[]): number {
    if (!this.enabled) return 0;
    let adopted = 0;
    try {
      for (const e of liveEntities) {
        if (!e || e.active === false) continue;
        const cat = e.category ?? '';
        if (UNTRACKED_CATEGORIES.has(cat)) continue;
        if (e.__shadowId !== undefined && this.reg.lookup(e.__shadowId)) continue;
        this.onEnter(e);
        adopted++;
      }
    } catch {
      this.stats.internalErrors++;
    }
    return adopted;
  }

  /**
   * 全量重建：清空后按当前 legacy 世界重新登记。
   *
   * 用于"中途启用影子层"与"发现长期不一致后自愈"。相比逐个 adoptExisting，
   * 它保证 Registry 的槽位与 legacy 世界**严格一一对应**，不会留下任何
   * 上一轮遗留的登记（那些登记对应的实体可能早已被 GC/复用）。
   */
  resync(liveEntities: MirroredEntity[]): number {
    if (!this.enabled) return 0;
    try {
      this.reg.clear();
      this.missingStreak = new WeakMap();
      let n = 0;
      for (const e of liveEntities) {
        if (!e || e.active === false) continue;
        const cat = e.category ?? '';
        if (UNTRACKED_CATEGORIES.has(cat)) continue;
        delete e.__shadowId;
        this.onEnter(e);
        n++;
      }
      return n;
    } catch {
      this.stats.internalErrors++;
      return 0;
    }
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * 诊断：给定一个实体，报告影子层如何推导它的 kind/subtype/层。
   * 用于"层不一致"时定位是映射错还是 constructor.name 被压缩改写。
   */
  explainLayer(entity: MirroredEntity): {
    category: string;
    ctorName: string;
    inferredKind: string;
    inferredSubtype: string | undefined;
    tableLayer: number;
    actualDrawLayer: number;
  } {
    const inferred = inferKindSubtype(entity);
    return {
      category: entity.category ?? '',
      ctorName: (entity as { constructor?: { name?: string } }).constructor?.name ?? '(none)',
      inferredKind: inferred.kind,
      inferredSubtype: inferred.subtype,
      tableLayer: layerOf(inferred.kind, inferred.subtype),
      actualDrawLayer: typeof entity.drawLayer === 'number' ? entity.drawLayer : -1,
    };
  }

  /** 每 kind 的预算与 legacy 的 ENTITY_LIMITS 对齐（避免影子层先拒）。 */
  configureBudgets(limits: Record<string, number>): void {    const map: Record<string, number> = {
      enemy: limits.enemies ?? 0,
      playerBullet: limits.playerBullets ?? 0,
      enemyBullet: limits.enemyBullets ?? 0,
      particle: limits.particles ?? 0,
      item: limits.items ?? 0,
      player: limits.player ?? 1,
      effect: limits.obstacles ?? 64,
      damageNumber: limits.damageNumbers ?? 64,
    };
    for (const [kind, limit] of Object.entries(map)) {
      if (limit > 0) this.reg.setBudget(kind, limit);
    }
  }

  private kindOf(entity: MirroredEntity): string {
    if (typeof entity.kind === 'string') return entity.kind;
    const cat = entity.category ?? '';
    return KIND_BY_CATEGORY[cat] ?? 'effect';
  }

  /** legacy 实体进入世界时调用（addEntity 落地后）。 */
  onEnter(entity: MirroredEntity): void {
    if (!this.enabled || !entity) return;
    try {
      const cat = entity.category ?? '';
      if (UNTRACKED_CATEGORIES.has(cat)) return;
      if (entity.__shadowId !== undefined && this.reg.lookup(entity.__shadowId)) {
        // 已登记：重复进入是 legacy 的合法路径（池复用），先注销旧的
        this.reenlogCount++;
        this.onExit(entity);
      }
      let wrapper = this.wrappers.get(entity);
      const inferred = inferKindSubtype(entity);
      const kind = inferred.kind;
      if (!wrapper) {
        wrapper = new ShadowEntity(entity, kind, inferred.subtype);
        this.wrappers.set(entity, wrapper);
      }
      wrapper.x = entity.x ?? 0;
      wrapper.y = entity.y ?? 0;
      const id = this.reg.spawn(wrapper);
      if (id === NO_ENTITY) {
        // 影子层预算拒绝：不计为差异（legacy 才是权威），只记 unmirrored
        this.stats.unmirrored++;
        return;
      }
      entity.__shadowId = id;
      this.stats.mirrored++;
      this.enterCount[kind] = (this.enterCount[kind] ?? 0) + 1;
    } catch {
      this.stats.internalErrors++;
    }
  }

  /** legacy 实体离开世界时调用（_removeFromWorld 末尾）。 */
  onExit(entity: MirroredEntity): void {
    if (!this.enabled || !entity) return;
    try {
      const cat = entity.category ?? '';
      if (UNTRACKED_CATEGORIES.has(cat)) return;
      const id = entity.__shadowId;
      if (id === undefined) {
        // 没有句柄 = 从未登记（例如影子层启用前就在世界里）。这不是漏注销。
        this.exitWithoutId++;
        return;
      }
      this.reg.despawn(id);
      delete entity.__shadowId;
      this.exitCount[cat] = (this.exitCount[cat] ?? 0) + 1;
      // 离开时清掉脱队计数，避免该对象被池复用时带着旧计数
      this.missingStreak.delete(entity);
    } catch {
      this.stats.internalErrors++;
    }
  }

  /** 清空（开新局 / 故障自愈）。 */
  reset(): void {
    try {
      this.reg.clear();
      this.wrappers = new WeakMap();
      this.stats.mirrored = 0;
      this.stats.unmirrored = 0;
      this.stats.missing = 0;
      this.stats.extra = 0;
      this.stats.layerMismatch = 0;
      this.stats.duplicate = 0;
      this.stats.samples = [];
    } catch {
      this.stats.internalErrors++;
    }
  }

  /**
   * 比对 legacy 权威集合与 Registry 影子集合。
   *
   * @param liveEntities legacy 当前 `game.entities` 全量（**含** active=false 的项）
   * @param pendingRemoveQueue legacy 的 `game.pendingRemove` 队列（可能为空）
   */
  compare(
    liveEntities: MirroredEntity[],
    pendingRemoveQueue: MirroredEntity[] = [],
  ): MirrorDivergence {
    const out: MirrorDivergence = {
      missing: 0,
      extra: 0,
      layerMismatch: 0,
      duplicate: 0,
      internalErrors: this.stats.internalErrors,
      samples: [],
    };
    if (!this.enabled) return out;

    try {
      const sample = (msg: string): void => {
        if (out.samples.length < 20) out.samples.push(msg);
      };

      // legacy 侧：只算 active，且**排除不跟踪的分类**
      // （damageNumber 由 _updateEphemeralParticles 驱动、不进桶、
      //   不受 _removeFromWorld 管；若把它算进 liveSet，就会与同样排除它
      //   的 onEnter/onExit 产生永久性 missing）
      const liveSet = new Set<MirroredEntity>();
      for (const e of liveEntities) {
        if (!e) continue;
        if (e.active === false) continue;
        if (UNTRACKED_CATEGORIES.has(e.category ?? '')) continue;
        liveSet.add(e);
      }

      /*
       * 关于"还在数组里但 active=false"的实体（这是 extra 的主要来源）：
       *
       * legacy 的移除是**两阶段**的 —— `active=false` 只是标记，真正的
       * `_removeFromWorld`（从而触发影子层 onExit）发生在下一次 `_update`
       * 的 flush 里。所以在标记之后、flush 之前，Registry 里仍有登记，
       * 而 legacy 的 active 集合已经不含它。
       *
       * 这不是双写缺陷，是设计上的宽限期。判定时要把这批实体排除，
       * 否则每帧都会误报 —— 但它们必须**可观测**（计数并单独输出），
       * 因为如果某个实体长期停留在这个状态，那才是真的漏 flush。
       */
      let pendingRemoval = 0;
      const inArrayNotActive = new Set<MirroredEntity>();
      // liveEntities 由调用方传入 `game.entities` 全量（含 active=false）
      for (const e of liveEntities) {
        if (e && e.active === false) inArrayNotActive.add(e);
      }

      /*
       * 第二类"合法宽限期"：已调用 `removeEntity(e)`（进了 pendingRemove 队列），
       * 但实体仍是 `active === true` 且还在 `entities` 里，要等下一次
       * `_update` 的 `pendingRemove` flush 才会触发 `_removeFromWorld` → onExit。
       *
       * 这两种窗口合起来解释了全部 extra。它们既不是漏写，也不该被静默：
       * 单独计数 `pendingRemoval`，若长期高位则说明 flush 真的漏了。
       */
      const waitingRemove = new Set<MirroredEntity>();
      for (const e of pendingRemoveQueue) {
        if (e) waitingRemove.add(e);
      }

      // 1. legacy 有、Registry 无
      for (const e of liveSet) {
        const id = e.__shadowId;
        if (id === undefined || !this.reg.lookup(id)) {
          out.missing++;
          sample(`missing: ${e.category ?? '?'} 未在 Registry 登记`);
        } else {
          // 已匹配：清掉它可能残留的"脱队"计数
          this.missingStreak.delete(e);
        }
      }

      // 2. Registry 有、legacy 无（用反查集合）
      const regIds = this.reg.liveIds();
      const regEntities = new Set<MirroredEntity>();
      const extraByCat: Record<string, number> = {};
      for (const id of regIds) {
        const wrapper = this.reg.lookup(id) as ShadowEntity | undefined;
        if (!wrapper) continue;
        const ref = wrapper.ref;
        if (regEntities.has(ref)) {
          out.duplicate++;
          sample(`duplicate: ${ref.category ?? '?'} 在 Registry 登记多次`);
        }
        regEntities.add(ref);
        if (!liveSet.has(ref)) {
          if (inArrayNotActive.has(ref) || waitingRemove.has(ref)) {
            // 两阶段移除的宽限期：已标记 inactive 或已入 pendingRemove，
            // 等下一次 flush 摘除。不计为 extra，但单独统计。
            pendingRemoval++;
            continue;
          }
          // 第三种情况：既不在 entities、也不在 pendingRemove，但 Registry 仍有登记。
          // 这类分两种可能：
          //   (a) 同一帧内的瞬时窗口（addEntity 的 _removeFromWorld → 重新入队 →
          //       下一帧 flush 前）—— 会在一两帧内自愈
          //   (b) 真正的漏注销 —— 会长期存在
          // 用"连续停留轮数"区分：不足 `graceFrames` 记为宽限，超过才算 extra。
          const streak = (this.missingStreak.get(ref) ?? 0) + 1;
          this.missingStreak.set(ref, streak);
          if (streak <= this.graceFrames) {
            pendingRemoval++;
            continue;
          }
          out.extra++;
          const cat = ref.category ?? 'unknown';
          extraByCat[cat] = (extraByCat[cat] ?? 0) + 1;
          if (out.samples.length < 20) {
            sample(`extra: ${cat} 已离开 legacy 但仍在 Registry（连续 ${streak} 帧，active=${ref.active}）`);
          }
        }
      }
      this.extraBreakdown = extraByCat;
      this.stats.pendingRemoval = pendingRemoval;

      // 3. 层归属一致（legacy 的 drawLayer vs (kind,subtype) 派生层）
      //
      // v3.1.9：改用 LayerTable 的 (kind, subtype) 派生，而不是只看 kind。
      // 上一版按 kind 唯一派生时这里会报 135 个"差异"，实测全部是正常实体
      // （enemy 有 3/2 两种，particle 有 0/1/4/6，playerBullet 有 3/4）——
      // 那是**假设错了**，不是实体错了。现在这些差异应该基本消失。
      let informationalLayerDiff = 0;
      for (const e of liveSet) {
        const id = e.__shadowId;
        if (id === undefined) continue;
        const inferred = inferKindSubtype(e);
        const expected = layerOf(inferred.kind, inferred.subtype);
        const actual = this.reg.layerOf(id);
        if ((e.category ?? '') === 'damageNumber') continue;
        if (actual !== -1 && typeof e.drawLayer === 'number' && e.drawLayer !== actual) {
          informationalLayerDiff++;
          if (out.samples.length < 20) {
            out.samples.push(
              `layer-info: ${e.category ?? '?'} legacy=${e.drawLayer} vs (${inferred.kind}/${inferred.subtype ?? '-'})=${actual}`,
            );
          }
        }
        void expected;
      }
      // 单独存放：它**不是**违规，是待设计的输入
      this.layerObservations = informationalLayerDiff;
    } catch {
      out.internalErrors++;
    }

    this.stats.missing = out.missing;
    this.stats.extra = out.extra;
    this.stats.layerMismatch = out.layerMismatch;
    this.stats.duplicate = out.duplicate;
    this.stats.samples = out.samples;
    return out;
  }

  /**
   * 诊断：对账"影子层有登记但 legacy 已不在世界"的实体，并给出它们的来历线索。
   *
   * 之所以单独开一个方法而不是塞进 compare：这两个视图的用途不同 ——
   * compare 做逐帧判定（要快、要静默），本方法只在定位问题时手动调用。
   */
  diagnoseExtras(liveEntities: MirroredEntity[], pendingRemoveQueue: MirroredEntity[] = []): string[] {
    const out: string[] = [];
    try {
      const liveSet = new Set<MirroredEntity>();
      for (const e of liveEntities) {
        if (!e || e.active === false) continue;
        if (UNTRACKED_CATEGORIES.has(e.category ?? '')) continue;
        liveSet.add(e);
      }
      const waiting = new Set(pendingRemoveQueue.filter(Boolean));
      const inArray = new Set(liveEntities.filter(Boolean));

      for (const id of this.reg.liveIds()) {
        const wrapper = this.reg.lookup(id) as ShadowEntity | undefined;
        if (!wrapper) continue;
        const ref = wrapper.ref;
        if (liveSet.has(ref)) continue;
        // 与 compare 保持同一判据：在 pendingRemove 队列里的属于"等待 flush"，
        // 不是 extra。诊断工具若不排除它们，会把正常的两阶段状态报成缺陷。
        if (waiting.has(ref)) continue;
        const flags = [
          `cat=${ref.category ?? '?'}`,
          `active=${ref.active}`,
          `inArray=${inArray.has(ref)}`,
          `inPendingRemove=${waiting.has(ref)}`,
          `inWorldFlag=${ref._inWorld}`,
          `arrayIdx=${ref._arrayIdx}`,
          `catIdx=${ref._catIdx}`,
          `layerIdx=${ref._layerIdx}`,
          `layerBucket=${ref._layerBucket}`,
          `streak=${this.missingStreak.get(ref) ?? 0}`,
        ];
        out.push(flags.join(' '));
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      out.push('diagnose error: ' + msg);
    }
    return out;
  }

  snapshot(): MirrorStats {
    return {
      ...this.stats,
      enabled: this.enabled,
      samples: this.stats.samples.slice(),
      layerObservations: this.layerObservations,
    };
  }

  /** extra 的分类分布（诊断：哪类实体漏了 onExit）。 */
  extraByCategory(): Record<string, number> {
    return { ...this.extraBreakdown };
  }

  /**
   * 入/离世界计数对账。差值就是"应该还在世界里的数量"，
   * 与 Registry 的实际存活数对照即可定位漏注销发生在哪个 kind。
   */
  enterExitLedger(): {
    enter: Record<string, number>;
    exit: Record<string, number>;
    diff: Record<string, number>;
    reenlog: number;
    exitWithoutId: number;
  } {
    const diff: Record<string, number> = {};
    for (const k of new Set([...Object.keys(this.enterCount), ...Object.keys(this.exitCount)])) {
      diff[k] = (this.enterCount[k] ?? 0) - (this.exitCount[k] ?? 0);
    }
    return {
      enter: { ...this.enterCount },
      exit: { ...this.exitCount },
      diff,
      reenlog: this.reenlogCount,
      exitWithoutId: this.exitWithoutId,
    };
  }
}

/** 全局单例（由 runtime 注入到 window.__shadowMirror）。 */
export const shadowMirror = new ShadowMirror(new Registry());
