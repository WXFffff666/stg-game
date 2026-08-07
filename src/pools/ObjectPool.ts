/**
 * 可观测对象池模块
 * =================
 * 新架构骨架：泛型、严格 TS、可观测统计、无 DOM 依赖（单元可测）。
 *
 * 对比旧实现（src/legacy/core.js:18-52 的 pop/push 池）：
 * - 旧池：裸数组 + 预分配，无统计、无 reset 契约、无防双释放。
 * - 新池：acquire/release + reset 契约 + active/idle/created 统计 + 双释放守卫。
 *
 * 契约约定：
 * 1. acquire 返回的对象，状态必定已由 reset 清理过
 *    （release 时调用一次 reset，acquire 时再兜底调用一次，杜绝"半死不活"对象）。
 * 2. 超容量归还：对象直接丢弃（不入池），dropped 计数 +1。
 * 3. 同一对象重复 release 抛错（Set 守卫）。
 * 4. 同帧归还安全：release 只做 reset + 入池，不操作外部数组；
 *    池重入竞态（如一帧内先释放后复取）由调用方 flush 顺序保证，本类不承诺。
 */

/** 对象池统计快照。 */
export interface ObjectPoolStats {
  /** 池名称。 */
  name: string;
  /** 活跃对象数：已 acquire 尚未 release。 */
  active: number;
  /** 空闲对象数：池内可复用。 */
  idle: number;
  /** 累计新建数：factory 被调用的次数。 */
  created: number;
  /** 容量：空闲队列上限。 */
  capacity: number;
  /** 累计丢弃数：因超容量或 clear 被丢弃的对象。 */
  dropped: number;
}

/**
 * 泛型可观测对象池。
 *
 * @typeParam T - 池管理的对象类型。
 */
export class ObjectPool<T> {
  /** 池名称，供调试面板识别。 */
  private readonly _name: string;
  /** 新建对象工厂：仅在池空时调用。 */
  private readonly _factory: () => T;
  /** 重置回调：归还/取出时清空对象状态。 */
  private readonly _reset: (obj: T) => void;
  /** 空闲队列容量上限。 */
  private readonly _capacity: number;

  /** 空闲对象栈（LIFO 复用）。 */
  private readonly _idle: T[] = [];
  /** 已入池对象集合：O(1) 防双释放检查。 */
  private readonly _released: Set<T> = new Set();
  /** 活跃对象集合：统计 active 数量 + 校验归还来源。 */
  private readonly _active: Set<T> = new Set();

  /** 累计通过 factory 新建的对象数。 */
  private _created = 0;
  /** 累计丢弃（超容量 / clear）的对象数。 */
  private _dropped = 0;

  /**
   * @param name     池名称（须唯一，供调试面板展示）。
   * @param factory  新建对象工厂：factory() => 新对象。
   * @param reset    重置回调：reset(obj) 将对象状态清空为"出厂态"。
   * @param capacity 空闲队列容量上限（>= 0；0 表示归还即丢弃）。
   */
  constructor(
    name: string,
    factory: () => T,
    reset: (obj: T) => void,
    capacity: number
  ) {
    if (!Number.isFinite(capacity) || capacity < 0) {
      throw new Error(`[ObjectPool] 非法容量 ${capacity}: ${name}`);
    }
    this._name = name;
    this._factory = factory;
    this._reset = reset;
    this._capacity = Math.floor(capacity);
  }

  /** 池名称。 */
  get name(): string {
    return this._name;
  }

  /**
   * 从池中取一个对象。
   * 池空时通过 factory 新建并计入 created。
   * 返回前兜底调用一次 reset，保证对象状态干净（旧字段不残留）。
   */
  acquire(): T {
    let obj: T;
    if (this._idle.length > 0) {
      obj = this._idle.pop()!;
      this._released.delete(obj);
    } else {
      obj = this._factory();
      this._created++;
    }
    // 兜底 reset：release 已 reset 过，此处再清一次防御异常路径
    this._reset(obj);
    this._active.add(obj);
    return obj;
  }

  /**
   * 将对象归还池中。
   * 先 reset 清空状态，再入空闲栈；空闲栈满则丢弃对象并计入 dropped。
   *
   * @throws 同一对象重复归还（防双释放），或归还从未 acquire 过的对象。
   */
  release(obj: T): void {
    if (this._released.has(obj)) {
      throw new Error(`[ObjectPool] 重复归还对象: ${this._name}`);
    }
    if (!this._active.has(obj)) {
      throw new Error(`[ObjectPool] 归还未取出的对象: ${this._name}`);
    }
    // 契约核心：归还即重置，杜绝"半死不活"对象
    this._reset(obj);
    this._active.delete(obj);
    if (this._idle.length >= this._capacity) {
      this._dropped++;
      return; // 超容量：丢弃，不入池
    }
    this._idle.push(obj);
    this._released.add(obj);
  }

  /**
   * 当前统计快照：active / idle / created / capacity / name / dropped。
   */
  stats(): ObjectPoolStats {
    return {
      name: this._name,
      active: this._active.size,
      idle: this._idle.length,
      created: this._created,
      capacity: this._capacity,
      dropped: this._dropped,
    };
  }

  /**
   * 清空全部空闲对象（按丢弃计数，dropped 累加）。
   * 活跃对象不受影响；供 PoolRegistry.resetAll 等全局重置场景使用。
   */
  clear(): void {
    this._dropped += this._idle.length;
    this._idle.length = 0;
    this._released.clear();
  }
}
