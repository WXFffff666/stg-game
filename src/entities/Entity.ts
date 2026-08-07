/**
 * 统一实体基类 —— 新架构实体系统骨架（src/entities/）。
 *
 * 本类定义 STG 中所有场景实体（玩家、敌人、子弹、粒子、物品、特效、飘字）
 * 的统一生命周期契约、公共字段与对象池协议。
 * 语义对齐旧核心（src/legacy/core.js 的实体数组/分层绘制、bullets.js 的
 * setup() 全量重置模式），但以强类型 + 显式状态机重写，作为 v3 实体系统的基础。
 * 本类不依赖 DOM（不访问 window/document），仅依赖标准类型。
 *
 * ════════════════════════════════════════════════════════════
 * 三态生命周期（active / alive / destroyed）
 * ════════════════════════════════════════════════════════════
 * active    —— 是否参与更新与绘制。false = 不更新、不绘制，但仍留在所属
 *              系统的数组中等待帧末回收（与旧 core.js 的 active 语义一致）。
 * alive     —— 对敌人/玩家等生物：是否存活（血 > 0）。对子弹/粒子等无生命
 *              实体：是 active 的别名或独立标记（约定见下）。
 * destroyed —— 已释放，不可再复用。为 true 的实例不得再被任何系统使用，
 *              只能在对象池中休眠，等待下一次 onSpawn()。
 *
 * alive 约定：
 *   - 生物类（玩家/敌人）：alive = 血 > 0，由子类在扣血逻辑中维护；
 *     血 ≤ 0 即死亡 → 置 alive = false 并调用 deactivate()。
 *   - 无生命类（子弹/粒子/特效）：alive 与 active 同步翻转（本基类的
 *     deactivate()/release() 已保证），子类一般无需单独维护；
 *     如需独立标记（如"已命中但仍在飞行"），可直接写该字段。
 *
 * ════════════════════════════════════════════════════════════
 * 生命周期流转（统一约定，所有实体必须遵循）
 * ════════════════════════════════════════════════════════════
 *   [池取用 / 手动创建]
 *        │  onSpawn()               —— 取用时重置（内部调用 resetForReuse()）
 *        ▼
 *   active = alive = true, destroyed = false
 *        │  系统每帧：仅对 active 的实体调用 update(dt) / draw(ctx)
 *        ▼
 *   （死亡 / 离屏 / 超时 / 手动清除）→ deactivate()：active = false
 *        │  实体仍留在所属系统的数组中，等待回收
 *        ▼
 *   系统帧末收集：遍历并移除 active === false 的实体
 *        │  数组移除必须经由所属系统的 remove 方法处理；
 *        │  禁止只做数组删除而保留引用链（内存泄漏防护）
 *        ▼
 *   release() —— 统一出口：状态清空 + 归还对象池
 *        │  resetForReuse() 清空全部状态与引用 → onRelease() 回池 → poolToken 清空
 *        ▼
 *   池中休眠：destroyed = true，不参与任何系统，不持有任何引用
 *        │  再次被取用 → 回到顶部 onSpawn()
 *        ▼
 *   （循环复用）
 *
 * 状态重置模式对齐旧 bullets.js 的 setup()：resetForReuse() 必须重写所有字段，
 * 绝不依赖上一次生命周期的残留值——这是"不能只从数组删掉但保留引用链"
 * 这一内存防护要求的落地：release 时全部引用清空，池中对象零泄漏。
 *
 * ════════════════════════════════════════════════════════════
 * 绘制层级（drawLayer，与旧 8 层语义对齐）
 * ════════════════════════════════════════════════════════════
 *   0 背景粒子      1 物品      2 敌人子弹      3 玩家子弹或敌人
 *   4 玩家          5 敌人      6 特效          7 飘字
 * 绘制顺序 0 → 7，数字越大越靠上层。子系统应按 drawLayer 分桶，
 * 与旧 core.js 的 layerBuckets 语义一致。
 */

/** 绘制层级：与旧核心 8 层语义对齐的合法取值 */
export type DrawLayer = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** 绘制层级编号 → 语义标签（供文档、调试与排序使用） */
export const DRAW_LAYER_LABELS: Readonly<Record<DrawLayer, string>> = {
  0: '背景粒子',
  1: '物品',
  2: '敌人子弹',
  3: '玩家子弹或敌人',
  4: '玩家',
  5: '敌人',
  6: '特效',
  7: '飘字',
};

/**
 * 统一实体基类（抽象）。
 *
 * 注意：构造函数不执行任何出生逻辑——新实例创建后即处于"池中休眠"态
 * （destroyed = true），必须经 onSpawn() 才可进入世界。这也使全新实例
 * 可以直接作为对象池的预分配对象使用。
 */
export abstract class Entity {
  // ════════════════════════════════════════════════════════════
  // 生命周期状态（公共可读；写入约定见各字段注释）
  // ════════════════════════════════════════════════════════════

  /**
   * 是否参与更新与绘制。
   * - true：系统每帧对其调用 update() / draw()，并参与碰撞。
   * - false：不更新、不绘制，但仍留在所属系统的数组中，等待帧末回收。
   * 写入者：onSpawn() / deactivate() / release()；子类不应直接翻转。
   */
  active: boolean = false;

  /**
   * 是否存活。
   * - 生物类（玩家/敌人）：alive = 血 > 0，由子类在扣血逻辑中维护。
   * - 无生命类（子弹/粒子）：与 active 同步（基类保证），子类无需维护。
   * 写入者：onSpawn() / deactivate() / release() / 子类扣血逻辑。
   */
  alive: boolean = false;

  /**
   * 是否已释放（不可再复用）。
   * - true：处于池中休眠态，不得被任何系统更新/绘制/碰撞。
   * - false：处于世界中（出生后、释放前）。
   * 写入者：仅 onSpawn()（置 false）与 release()（置 true）。
   */
  destroyed: boolean = true;

  // ════════════════════════════════════════════════════════════
  // 运动与碰撞（子类在 resetForReuse() 中重写）
  // ════════════════════════════════════════════════════════════

  /** 世界坐标 X（游戏坐标，非屏幕像素）。 */
  x: number = 0;

  /** 世界坐标 Y（游戏坐标，非屏幕像素）。 */
  y: number = 0;

  /** 速度 X（单位/秒，update(dt) 中按 dt 积分）。 */
  vx: number = 0;

  /** 速度 Y（单位/秒，update(dt) 中按 dt 积分）。 */
  vy: number = 0;

  /** 碰撞半径（像素）。0 = 无碰撞体（纯视觉实体）。 */
  hitRadius: number = 0;

  // ════════════════════════════════════════════════════════════
  // 分类与绘制
  // ════════════════════════════════════════════════════════════

  /**
   * 实体分类标签（字符串便于扩展）。
   * 约定取值：'player' | 'enemy' | 'playerBullet' | 'enemyBullet' |
   *          'item' | 'particle' | 'effect' | 'text'（子类可用更细粒度值）。
   * 供碰撞分组、音效/计分路由与调试使用。
   */
  category: string = '';

  /**
   * 绘制层级（0-7，与旧 8 层语义对齐，见文件头表格）。
   * 数字越大越靠上层。子类必须在 resetForReuse() 中按自身类型设置。
   */
  drawLayer: DrawLayer = 0;

  // ════════════════════════════════════════════════════════════
  // 对象池契约
  // ════════════════════════════════════════════════════════════

  /**
   * 对象池令牌（可选）。
   * 由所属对象池在取用时写入；子类在 onRelease() 中凭此令牌把自身
   * 归还给池。非池化（GC 回收）实体的实例无需令牌，保持 undefined。
   * release() 在归还完成后会将其清空，防止池中残留引用链。
   */
  poolToken?: unknown;

  // ════════════════════════════════════════════════════════════
  // 抽象契约
  // ════════════════════════════════════════════════════════════

  /**
   * 清空全部玩法状态以供复用（抽象，子类必须实现）。
   * 要求：重写本类所有字段（x/y/vx/vy/hitRadius/category/drawLayer）
   * 以及子类自身的一切状态与引用（目标引用、计时器、特效状态等），
   * 对齐旧 bullets.js setup() 的全量重置模式——绝不依赖上次生命周期的残留值。
   * 注意：本方法只清空玩法状态，不触碰 active/alive/destroyed
   * （这三个生命周期标记由 onSpawn()/deactivate()/release() 统一管理）。
   */
  abstract resetForReuse(): void;

  /**
   * 每帧逻辑（抽象，子类必须实现）。
   * @param dt 帧间隔（秒）。移动 = x += vx * dt，计时/寿命判定也在此完成。
   * 系统仅在 active === true 时调用本方法（与旧 core.js 一致）。
   * 在 update 内发生死亡/离屏/超时时应调用 deactivate()，等待帧末回收。
   */
  abstract update(dt: number): void;

  // ════════════════════════════════════════════════════════════
  // 生命周期操作
  // ════════════════════════════════════════════════════════════

  /**
   * 池取用时的初始化入口（spawn）。
   * 对象池 getFromPool() 取出实例后、加入系统数组前必须调用本方法；
   * 非池化实体在创建后也应立即手动调用。
   * 基类实现：resetForReuse() 清空状态 → destroyed = false → active = true
   * → alive = true。子类可覆写并在 super.onSpawn() 之后追加出生逻辑
   * （如设置初始坐标、按血初始化 alive）。
   */
  onSpawn(): void {
    this.resetForReuse();
    this.destroyed = false;
    this.active = true;
    this.alive = true;
  }

  /**
   * 绘制（可覆写，基类为空实现 + active 防御检查）。
   * @param ctx 画布 2D 上下文（仅类型依赖，来自 lib.dom 标准类型）。
   * 系统仅在 active === true 时调用本方法；基类检查仅为防御，
   * 覆写时如未调用 super.draw(ctx)，请自行决定是否重复检查。
   */
  draw(ctx: CanvasRenderingContext2D): void {
    if (!this.active) return;
    void ctx;
  }

  /**
   * 标准退场过渡：标记为"不再参与更新与绘制"（死亡 / 离屏 / 超时 / 清除）。
   * 置 active = false，并按 alive 约定将 alive 同步置 false。
   * 调用后实体仍留在所属系统数组中，由系统帧末收集统一移除并调用 release()。
   * 如需 active=true 而 alive=false（或反之）的中间态（如死亡动画继续绘制），
   * 可直接写字段，本方法只是标准的合流出口。
   */
  deactivate(): void {
    this.active = false;
    this.alive = false;
  }

  /**
   * 统一释放出口（回池 + 状态重置）。
   * 生命周期流转中的最后一步，由系统的帧末收集逻辑调用。
   *
   * 职责边界（重要）：
   * - 本方法只负责【池归还】与【状态清空】；
   * - 所属系统数组中的移除，必须由调用方通过所属系统的 remove 方法完成
   *   （如 system.remove(entity)），本方法不做数组操作。
   *
   * 基类实现：
   *   1. 幂等守卫：destroyed 已为 true 时直接返回（防止重复回池损坏池）。
   *   2. active = alive = false，destroyed = true（标记不可复用）。
   *   3. resetForReuse() 清空全部状态与引用（池中零残留引用链）。
   *   4. onRelease() 归还对象池（子类钩子，凭 poolToken）。
   *   5. 清空 poolToken。
   */
  release(): void {
    if (this.destroyed) return;
    this.active = false;
    this.alive = false;
    this.destroyed = true;
    this.resetForReuse();
    this.onRelease();
    this.poolToken = undefined;
  }

  /**
   * 子类钩子：将自身归还对象池（release() 内部调用）。
   * 无池子类（随 GC 回收的临时实体）保持空实现即可。
   * 有池子类示例：
   * ```ts
   * protected onRelease(): void {
   *   if (this.poolToken === undefined) return;
   *   PoolRegistry.return(this.poolToken, this); // 借令牌把自身还回池
   * }
   * ```
   * 注意：本方法执行时 poolToken 尚未清空（release() 在归还完成后才清空）。
   */
  protected onRelease(): void {
    // 基类空实现：非池化实体无需归还。
  }
}
