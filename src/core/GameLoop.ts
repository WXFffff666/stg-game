/**
 * GameLoop.ts — 新架构核心：单一 RAF 主循环
 *
 * 供迁移后使用；旧 legacy 使用 window.game，本模块独立。
 *
 * 语义参照 src/legacy/core.js 的 _loop（863-942 行）与 start/stop（265-278 行）：
 * - 显式 start()/stop()/dispose()；isRunning 守卫保证重复 start 无效，
 *   整个游戏任意时刻至多一个待处理 rAF（单 RAF 自链）；
 * - dt 钳制：rawDt 上限 50ms 并换算为秒（对应旧 core.js:905
 *   `Math.min(rawDt, 50) * 0.001`），防止卡顿/切后台后补偿导致死亡螺旋；
 * - update/draw 回调各自 try/catch 隔离，异常经 onError 上报，一次异常不会杀死循环；
 * - dispose() 完整释放：cancelAnimationFrame + 清空回调 + isRunning=false，
 *   解决旧架构 stop() 仅置标志、回调残留的死代码问题。
 */

import { clamp, now } from './Time';

/** 回调执行阶段（用于 onError 区分异常来源） */
export type UpdatePhase = 'update' | 'draw';

/** 帧统计（内部逐帧更新，外部只读语义） */
export interface GameLoopStats {
  /** 已执行帧数（自 start 起累计） */
  frame: number;
  /** 平滑帧率（EMA，新值权重 0.1） */
  fps: number;
  /** 上一帧 update 回调耗时（ms） */
  updateMs: number;
  /** 上一帧 draw 回调耗时（ms） */
  drawMs: number;
}

/** GameLoop 构造选项（也可在构造后直接赋值对应属性） */
export interface GameLoopOptions {
  /** 逻辑更新回调，dt 单位：秒（已钳制 + timeScale 缩放） */
  update?: (dt: number) => void;
  /** 渲染回调 */
  draw?: () => void;
  /** 异常上报回调：update/draw 内抛出的错误都会经此转发 */
  onError?: (error: unknown, phase: UpdatePhase) => void;
}

/** 单一 RAF 主循环：显式生命周期，防叠加，异常隔离 */
export class GameLoop {
  /** 帧统计（内部更新） */
  public readonly stats: GameLoopStats = { frame: 0, fps: 0, updateMs: 0, drawMs: 0 };

  /** 运行中标志：start 的防叠加守卫；stop/dispose 置 false */
  public isRunning = false;

  /** 全局时间缩放（1 = 正常；0 = 冻结，对应旧架构 hitstop 用法） */
  public timeScale = 1;

  /** 逻辑更新回调（dt 单位：秒，已钳制） */
  public update: ((dt: number) => void) | null = null;

  /** 渲染回调 */
  public draw: (() => void) | null = null;

  /** 异常上报回调；未设置时退化为 console.warn（与旧架构语义一致） */
  public onError: ((error: unknown, phase: UpdatePhase) => void) | null = null;

  /** 当前待处理 rAF 句柄；null 表示无待处理帧 */
  private _rafId: number | null = null;

  /** 上一帧时间戳（ms），用于计算 rawDt */
  private _lastTime = 0;

  /** 预绑定的帧回调：只创建一次，避免每帧分配新闭包 */
  private readonly _boundLoop: (timestamp: number) => void;

  constructor(options: GameLoopOptions = {}) {
    if (options.update) this.update = options.update;
    if (options.draw) this.draw = options.draw;
    if (options.onError) this.onError = options.onError;
    this._boundLoop = (timestamp: number) => this._tick(timestamp);
  }

  /**
   * 启动主循环。
   * isRunning 守卫：已在运行时直接 return，绝不叠加第二个 rAF。
   */
  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this._lastTime = now();
    this._rafId = requestAnimationFrame(this._boundLoop);
  }

  /**
   * 停止主循环。
   * 取消待处理 rAF；stop 之后迟到的帧回调因 isRunning=false 直接丢弃。
   */
  stop(): void {
    this.isRunning = false;
    this._cancelRaf();
  }

  /**
   * 销毁主循环（完整释放）。
   * cancelAnimationFrame + 清空全部回调 + isRunning=false，
   * 保证引擎重启/切场景后不残留上一实例的回调引用（旧架构 stop() 的死代码问题）。
   */
  dispose(): void {
    this.stop();
    this.update = null;
    this.draw = null;
    this.onError = null;
  }

  /** 每帧入口：dt 计算 → 统计 → update/draw（各自 try/catch 隔离）→ 单 RAF 自链 */
  private _tick(timestamp: number): void {
    if (!this.isRunning) return; // stop() 后的迟到帧直接丢弃

    const rawDt = timestamp - this._lastTime;
    this._lastTime = timestamp;

    // dt 钳制：[0, 50]ms 并换算为秒，防止死亡螺旋（对应旧 core.js:905 语义）
    const dt = clamp(rawDt, 0, 50) * 0.001 * this.timeScale;

    // 帧率 EMA 平滑（首帧直接取瞬时值）
    if (rawDt > 0) {
      const instantFps = 1000 / rawDt;
      this.stats.fps = this.stats.fps === 0 ? instantFps : this.stats.fps * 0.9 + instantFps * 0.1;
    }
    this.stats.frame++;

    const update = this.update;
    if (update) {
      const t0 = now();
      try {
        update(dt);
      } catch (err) {
        this._reportError(err, 'update');
      }
      this.stats.updateMs = now() - t0;
    }

    const draw = this.draw;
    if (draw) {
      const t0 = now();
      try {
        draw();
      } catch (err) {
        this._reportError(err, 'draw');
      }
      this.stats.drawMs = now() - t0;
    }

    // 单 RAF 自链：仅在本帧末尾申请下一个，保证任意时刻至多一个待处理 rAF
    this._rafId = requestAnimationFrame(this._boundLoop);
  }

  /** 取消待处理 rAF 并清空句柄 */
  private _cancelRaf(): void {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  /** 异常上报：优先 onError，未设置时 console.warn 且不抛出，循环继续 */
  private _reportError(err: unknown, phase: UpdatePhase): void {
    if (this.onError) {
      this.onError(err, phase);
    } else {
      console.warn(`[GameLoop] ${phase} err:`, err);
    }
  }
}

/** 全局单例：全游戏唯一的 RAF 主循环（重启/切场景/暂停恢复复用此实例，禁止再 new） */
export const gameLoop = new GameLoop();
