/**
 * EventBus.ts — 新架构核心：类型化事件总线
 *
 * 供迁移后使用；旧 legacy 使用 window.game，本模块独立。
 *
 * 性能约定（本模块为高频事件场景设计）：
 * - off 使用数组 splice 就地删除，不做每帧 filter 分配；
 * - emit 先取数组快照再迭代，遍历中增删监听器不会影响当前分发；
 * - on 返回解绑函数，配合 off 双通道使用。
 */

/** 事件名 → 载荷类型 的映射表约束（Events 的键即事件名） */
export type EventMap = Record<string, unknown>;

/** 事件处理器：接收该事件的载荷 */
export type EventHandler<T> = (payload: T) => void;

/**
 * 类型化事件总线。
 * 用法：`new EventBus<{ score: number; gameover: void }>()`，
 * 事件名与载荷在编译期强校验。
 */
export class EventBus<Events extends EventMap = EventMap> {
  /** 事件名 → 处理器数组（按注册顺序分发） */
  private _handlers: { [K in keyof Events]?: EventHandler<Events[K]>[] } = {};

  /**
   * 注册监听器。
   * @param event 事件名（Events 的键）
   * @param handler 处理器
   * @returns 解绑函数（等价于调用 off(event, handler)）
   */
  on<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): () => void {
    let list = this._handlers[event];
    if (!list) {
      list = [];
      this._handlers[event] = list;
    }
    list.push(handler);
    return () => this.off(event, handler);
  }

  /**
   * 注册一次性监听器：首次触发后自动移除。
   * @param event 事件名（Events 的键）
   * @param handler 处理器
   * @returns 解绑函数（可在触发前手动取消）
   */
  once<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): () => void {
    const wrapped: EventHandler<Events[K]> = (payload) => {
      this.off(event, wrapped);
      handler(payload);
    };
    return this.on(event, wrapped);
  }

  /**
   * 移除监听器。
   * 用 indexOf + splice 就地删除，不产生 filter 中间数组分配。
   * 未注册过或已移除时静默忽略。
   */
  off<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): void {
    const list = this._handlers[event];
    if (!list) return;
    const index = list.indexOf(handler);
    if (index >= 0) list.splice(index, 1);
    if (list.length === 0) delete this._handlers[event];
  }

  /**
   * 派发事件。
   * 迭代的是处理器数组快照：分发过程中 on/off 的变更只影响下一次派发，
   * 不会破坏当前一轮分发（防遍历中修改）。
   * @param event 事件名（Events 的键）
   * @param payload 事件载荷
   */
  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const list = this._handlers[event];
    if (!list || list.length === 0) return;
    const snapshot = list.slice();
    for (const handler of snapshot) {
      handler(payload);
    }
  }

  /** 清空全部事件的监听器（系统销毁/场景切换时调用） */
  clear(): void {
    this._handlers = {};
  }
}
