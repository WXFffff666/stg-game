/**
 * 全局对象池注册表模块
 * =====================
 * 集中登记所有 ObjectPool，供调试面板统计与全局重置。
 * 无 DOM 依赖，单元可测。
 */

import { ObjectPool } from './ObjectPool';

/**
 * 对象池注册表。
 * 全局单例 poolRegistry 供各模块共享；
 * 也可 new 独立实例做单元测试隔离（不污染全局状态）。
 */
export class PoolRegistry {
  /** 名称 -> 池 的映射（Map 保持注册顺序）。 */
  private readonly _pools: Map<string, ObjectPool<unknown>> = new Map();

  /**
   * 注册一个对象池。
   *
   * @throws 名称重复时抛错，避免静默覆盖导致统计错乱。
   */
  registerPool(pool: ObjectPool<unknown>): void {
    if (this._pools.has(pool.name)) {
      throw new Error(`[PoolRegistry] 池名重复: ${pool.name}`);
    }
    this._pools.set(pool.name, pool);
  }

  /**
   * 按名称取池。
   *
   * @returns 未注册时返回 undefined。
   */
  getPool(name: string): ObjectPool<unknown> | undefined {
    return this._pools.get(name);
  }

  /**
   * 列出全部已注册池（保持注册顺序）。
   */
  listPools(): ObjectPool<unknown>[] {
    return Array.from(this._pools.values());
  }

  /**
   * 全局重置：清空所有池的空闲对象。
   * 活跃对象由调用方自行处置（先 release 再清空）。
   */
  resetAll(): void {
    for (const pool of this._pools.values()) {
      pool.clear();
    }
  }
}

/** 全局单例：调试面板与各业务模块共享。 */
export const poolRegistry = new PoolRegistry();
