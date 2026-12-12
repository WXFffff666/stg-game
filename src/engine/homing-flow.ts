/**
 * 共享追踪目标管理器 + 反向寻敌场（flow-field）。
 *
 * TS 化说明（v3.1.3）：原先在 src/legacy/homing.js。选它的理由与已有的四个
 * 迁移不同 —— 它不是纯数据，而是**一个有独立数学内容的算法模块**：
 *   - 每个时间间隔全局搜索一次目标，所有追踪弹复用结果（O(1) 读）
 *   - 反向寻敌场：敌人向所在格 + 1 格邻域写入指向自己的单位向量，
 *     多敌叠加后逐格归一，子弹按所在格读场转向，避免逐弹全扫
 *
 * 这类模块迁移的收益最大：算法可以脱离运行时被单测（向量方向、归一化、
 * 边界钳制、多敌平均），而不仅仅是"换个扩展名"。原有的零每帧分配特性
 * （预分配 Float32Array + out 参数）必须保留。
 *
 * 性能契约（迁移后必须仍然成立，由门禁 verify-homing-flow.mjs 锁）：
 *   1. 场数据是预分配 Float32Array，重建时不分配新数组
 *   2. `fieldVectorAt` 接受 out 参数，不省略时不产生新对象
 *   3. 无追踪弹时整帧直接退出（不重建场、不搜索目标）
 *
 * 与 legacy 的边界：仍读 `window.game` 取敌人数组与网格；仍挂
 * `window.HomingTargetManager` / `window.homingTargets` 供 legacy 访问。
 */

import { stgWindow } from '../data/legacy-bridge';

/** 最小可用的敌人形状。 */
interface EnemyLike {
  active: boolean;
  x: number;
  y: number;
  category?: string;
}

/** 最小可用的 game 形状（只声明本模块读到的字段）。 */
interface GameLike {
  enemies?: EnemyLike[];
  playerBullets?: Array<{ active: boolean; homingStrength?: number }>;
  width?: number;
  height?: number;
  gridCols?: number;
  gridRows?: number;
  gridCellW?: number;
  gridCellH?: number;
  _getNearbyEntities?: (col: number, row: number) => EnemyLike[];
}

/** 二维向量输出（调用方可预分配复用）。 */
export interface Vec2 {
  x: number;
  y: number;
}

const DEFAULT_GRID_COLS = 12;
const DEFAULT_GRID_ROWS = 18;

export class HomingTargetManager {
  private _timer = 0;
  private _interval = 10; // 搜索间隔帧数
  private _target: EnemyLike | null = null;

  // --- seek-field：预分配，零每帧分配 ---
  readonly gridCols: number;
  readonly gridRows: number;
  private readonly _field: Float32Array;
  private _cellW: number;
  private _cellH: number;
  private _fieldAcc = 0;
  private _fieldInterval = 2; // 场重建节流：≤ 1 次/2 帧
  private readonly _fieldOut: Vec2 = { x: 0, y: 0 };
  private _hasHoming = false;

  constructor(cols = DEFAULT_GRID_COLS, rows = DEFAULT_GRID_ROWS) {
    this.gridCols = cols;
    this.gridRows = rows;
    this._field = new Float32Array(cols * rows * 2); // [vx, vy] per cell
    this._cellW = 50;
    this._cellH = 50;
  }

  private game(): GameLike | undefined {
    return stgWindow().game as unknown as GameLike | undefined;
  }

  /** 每帧从游戏循环调用一次（在子弹更新之前）。同时驱动场节流重建。 */
  tick(dt: number, px: number, py: number): void {
    void dt;
    const g = this.game();

    // 活跃追踪弹门控：每帧一次提前退出扫描。无追踪弹时不建场、不搜索。
    this._hasHoming = false;
    if (g && g.enemies && g.enemies.length > 0 && g.playerBullets) {
      for (const b of g.playerBullets) {
        if (b.active && (b.homingStrength ?? 0) > 0) {
          this._hasHoming = true;
          break;
        }
      }
    }

    this._fieldAcc++;
    if (this._hasHoming && this._fieldAcc >= this._fieldInterval) {
      this._fieldAcc = 0;
      this.rebuildField(g?.enemies ?? null);
    }

    this._timer++;
    if (!this._hasHoming || this._timer < this._interval) return;
    this._timer = 0;
    const nearest = this.findNearestTo(px, py, 600);
    this._target = nearest;
  }

  /**
   * 重建反向寻敌场：每个活跃敌人向其所在格 + 1 格邻域写入指向自己的
   * 单位向量；多敌叠加后逐格归一（取平均方向）。
   *
   * 代价 O(敌人数 × 9)。敌人全灭 → 场清零（子弹保持直线飞行）。
   */
  rebuildField(enemies: EnemyLike[] | null): void {
    const field = this._field;
    field.fill(0);
    if (!enemies || enemies.length === 0) return;

    const g = this.game();
    if (g && g.width && g.height) {
      this._cellW = g.width / this.gridCols;
      this._cellH = g.height / this.gridRows;
    }
    // 防止零尺寸导致除零（Infinity/NaN 会污染整场）
    if (!isFinite(this._cellW) || this._cellW <= 0) this._cellW = 50;
    if (!isFinite(this._cellH) || this._cellH <= 0) this._cellH = 50;

    const cellW = this._cellW;
    const cellH = this._cellH;
    const cols = this.gridCols;
    const rows = this.gridRows;

    for (const e of enemies) {
      if (!e || !e.active) continue;
      if (!isFinite(e.x) || !isFinite(e.y)) continue; // NaN 坐标不得污染场
      let cx = Math.floor(e.x / cellW);
      let cy = Math.floor(e.y / cellH);
      if (!isFinite(cx) || !isFinite(cy)) continue;
      if (cx < 0) cx = 0; else if (cx >= cols) cx = cols - 1;
      if (cy < 0) cy = 0; else if (cy >= rows) cy = rows - 1;

      for (let r = cy - 1; r <= cy + 1; r++) {
        if (r < 0 || r >= rows) continue;
        for (let c = cx - 1; c <= cx + 1; c++) {
          if (c < 0 || c >= cols) continue;
          const dx = e.x - (c + 0.5) * cellW;
          const dy = e.y - (r + 0.5) * cellH;
          const len = Math.sqrt(dx * dx + dy * dy) || 1;
          const idx = (r * cols + c) * 2;
          field[idx] += dx / len;
          field[idx + 1] += dy / len;
        }
      }
    }

    // 逐格归一：多敌叠加取平均方向
    const total = cols * rows * 2;
    for (let j = 0; j < total; j += 2) {
      const vx = field[j];
      const vy = field[j + 1];
      const l = Math.sqrt(vx * vx + vy * vy);
      if (l > 0) {
        field[j] = vx / l;
        field[j + 1] = vy / l;
      }
    }
  }

  /**
   * O(1) 读场：返回 (x, y) 所在格的吸引向量（单位长度或零）。
   * 传入 out 时写 out 并返回它（零分配）；省略时写内部 scratch。
   */
  fieldVectorAt(x: number, y: number, out?: Vec2): Vec2 {
    const cols = this.gridCols;
    const rows = this.gridRows;
    let c = Math.floor(x / this._cellW);
    let r = Math.floor(y / this._cellH);
    if (!isFinite(c)) c = 0;
    if (!isFinite(r)) r = 0;
    if (c < 0) c = 0; else if (c >= cols) c = cols - 1;
    if (r < 0) r = 0; else if (r >= rows) r = rows - 1;
    const idx = (r * cols + c) * 2;
    const vx = this._field[idx];
    const vy = this._field[idx + 1];
    if (out) { out.x = vx; out.y = vy; return out; }
    this._fieldOut.x = vx;
    this._fieldOut.y = vy;
    return this._fieldOut;
  }

  getTarget(): EnemyLike | null {
    if (this._target && this._target.active) return this._target;
    return null;
  }

  /** 查找离某点最近的敌人（用于单发子弹的偏移搜索）。 */
  findNearestTo(x: number, y: number, maxRange?: number): EnemyLike | null {
    const g = this.game();
    if (!g || !g.enemies) return null;
    const range = maxRange || 500;
    const maxR2 = range * range;
    let best: EnemyLike | null = null;
    let bestD = maxR2;

    // 优先走碰撞网格（O(1) 邻近查询）
    if (g._getNearbyEntities && g.gridCols) {
      const col = Math.floor(x / (g.gridCellW || 1));
      const row = Math.floor(y / (g.gridCellH || 1));
      let nearby: EnemyLike[] = [];
      try {
        nearby = g._getNearbyEntities(col, row) || [];
      } catch {
        nearby = [];
      }
      for (const e of nearby) {
        if (!e || !e.active || e.category !== 'enemy') continue;
        const dx = e.x - x;
        const dy = e.y - y;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = e; }
      }
      if (best) return best;
    }

    // 回退：线性扫描前 30 个（保持原实现的兜底语义）
    const limit = Math.min(g.enemies.length, 30);
    for (let j = 0; j < limit; j++) {
      const en = g.enemies[j];
      if (!en || !en.active) continue;
      const dx2 = en.x - x;
      const dy2 = en.y - y;
      const d2 = dx2 * dx2 + dy2 * dy2;
      if (d2 < bestD) { bestD = d2; best = en; }
    }
    return best;
  }

  reset(): void {
    this._timer = 0;
    this._target = null;
    this._fieldAcc = 0;
    this._hasHoming = false;
    this._field.fill(0);
  }

  // ---- 只读诊断（门禁与性能面板用）----
  /** 当前是否检测到活跃追踪弹。 */
  get hasHoming(): boolean { return this._hasHoming; }
  /** 场内非零向量格数（诊断用）。 */
  nonZeroCells(): number {
    let n = 0;
    for (let i = 0; i < this._field.length; i += 2) {
      if (this._field[i] !== 0 || this._field[i + 1] !== 0) n++;
    }
    return n;
  }
  /** 场数据引用（门禁断言"预分配、不重建数组"用）。 */
  get fieldBuffer(): Float32Array { return this._field; }
}

/** 全局单例（legacy 通过 window.homingTargets 访问）。 */
export const homingTargets = new HomingTargetManager();
