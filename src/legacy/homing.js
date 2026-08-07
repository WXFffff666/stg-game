/**
 * 共享追踪目标管理器——每个时间间隔全局搜索一次,所有追踪弹复用搜索结果。
 * 可用时使用碰撞网格进行 O(1) 邻近查询。
 *
 * 反向寻敌场(seek-field / flow-field, T18):
 *   - 敌方侧写场: 由 tick() 节流重建(≤ 1 次/2 帧),代价 O(敌人数 × 9);
 *   - 子弹侧 O(1) 读: 目标失效时按所在格读吸引向量转向,不再逐弹每帧全扫;
 *   - 场数据为预分配 Float32Array(gridCols × gridRows × 2),零每帧分配;
 *   - 敌人全灭/场空 → 场清零,子弹保持直线飞行(调用方降频回退 findNearestTo)。
 */
class HomingTargetManager {
  constructor() {
    this._timer = 0;
    this._interval = 10; // 搜索间隔帧数
    this._target = null;
    this._searchX = 0;
    this._searchY = 0;

    // --- seek-field(T18): 预分配,零每帧分配 ---
    this.gridCols = 12;  // 覆盖 600×900 → 每格 50×50px
    this.gridRows = 18;
    this._field = new Float32Array(this.gridCols * this.gridRows * 2); // [vx, vy] per cell
    this._cellW = 50;
    this._cellH = 50;
    this._fieldAcc = 0;
    this._fieldInterval = 2; // 场重建节流: ≤ 1 次/2 帧
    this._fieldOut = { x: 0, y: 0 }; // fieldVectorAt 无 out 时的 scratch
  }

  /**
   * 每帧从游戏循环调用一次(在子弹更新之前)。
   * 同时驱动 seek-field 节流重建(≤1 次/2 帧)。
   * @param {number} dt - 增量秒数
   * @param {number} px - 玩家 x
   * @param {number} py - 玩家 y
   */
  tick(dt, px, py) {
    // 活跃追踪弹门控(T49): 每帧一次提前退出扫描(≤200 子弹, 远低于场重建的
    // O(敌×9)+216 sqrt); 无敌人时场无用, 直接跳过扫描.
    var g = window.game;
    this._hasHoming = false;
    if (g && g.enemies && g.enemies.length > 0 && g.playerBullets) {
      for (var i = 0; i < g.playerBullets.length; i++) {
        var b = g.playerBullets[i];
        if (b.active && b.homingStrength > 0) { this._hasHoming = true; break; }
      }
    }

    this._fieldAcc++;
    if (this._hasHoming && this._fieldAcc >= this._fieldInterval) {
      this._fieldAcc = 0;
      this.rebuildField(g && g.enemies ? g.enemies : null);
    }

    this._timer++;
    if (!this._hasHoming || this._timer < this._interval) return;
    this._timer = 0;
    this._searchX = px;
    this._searchY = py;
    this._target = this._findNearest(px, py);
  }

  /**
   * 重建反向寻敌场(T18): 每个活跃敌人向其所在格 + 1 格邻域写入
   * 指向敌人的单位向量;多敌叠加后逐格归一(取平均方向)。
   * 代价 O(敌人数 × 9);敌人全灭/场空 → 场清零(子弹直线飞行)。
   * @param {Array|null} enemies - 敌人数组(可为空/未初始化)
   */
  rebuildField(enemies) {
    var field = this._field;
    field.fill(0);
    if (!enemies || enemies.length === 0) return;

    var g = window.game;
    if (g && g.width && g.height) {
      this._cellW = g.width / this.gridCols;
      this._cellH = g.height / this.gridRows;
    }
    var cellW = this._cellW, cellH = this._cellH;
    var cols = this.gridCols, rows = this.gridRows;

    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.active) continue;
      var cx = Math.floor(e.x / cellW);
      var cy = Math.floor(e.y / cellH);
      if (cx < 0) cx = 0; else if (cx >= cols) cx = cols - 1;
      if (cy < 0) cy = 0; else if (cy >= rows) cy = rows - 1;

      for (var r = cy - 1; r <= cy + 1; r++) {
        if (r < 0 || r >= rows) continue;
        for (var c = cx - 1; c <= cx + 1; c++) {
          if (c < 0 || c >= cols) continue;
          var dx = e.x - (c + 0.5) * cellW;
          var dy = e.y - (r + 0.5) * cellH;
          var len = Math.sqrt(dx * dx + dy * dy) || 1;
          var idx = (r * cols + c) * 2;
          field[idx] += dx / len;
          field[idx + 1] += dy / len;
        }
      }
    }

    // 逐格归一: 多敌叠加取平均方向
    var total = cols * rows * 2;
    for (var j = 0; j < total; j += 2) {
      var vx = field[j], vy = field[j + 1];
      var l = Math.sqrt(vx * vx + vy * vy);
      if (l > 0) { field[j] = vx / l; field[j + 1] = vy / l; }
    }
  }

  /**
   * O(1) 读场(T18): 返回 (x, y) 所在格的吸引向量(单位长度或零)。
   * 写入 out(调用方预分配的 {x,y})并返回之;out 省略时写内部 scratch。
   * 场空/敌人全灭 → 返回零向量,调用方保持直线飞行。
   * @param {number} x - 查询 x
   * @param {number} y - 查询 y
   * @param {Object} [out] - 预分配输出 {x, y}
   * @returns {Object} 输出向量引用
   */
  fieldVectorAt(x, y, out) {
    var cols = this.gridCols, rows = this.gridRows;
    var c = Math.floor(x / this._cellW);
    var r = Math.floor(y / this._cellH);
    if (c < 0) c = 0; else if (c >= cols) c = cols - 1;
    if (r < 0) r = 0; else if (r >= rows) r = rows - 1;
    var idx = (r * cols + c) * 2;
    var vx = this._field[idx];
    var vy = this._field[idx + 1];
    if (out) { out.x = vx; out.y = vy; return out; }
    this._fieldOut.x = vx;
    this._fieldOut.y = vy;
    return this._fieldOut;
  }

  getTarget() {
    if (this._target && this._target.active) return this._target;
    return null;
  }

  /**
   * 查找离某点最近的敌人(用于单发子弹的偏移搜索)。
   */
  findNearestTo(x, y, maxRange) {
    var g = window.game;
    if (!g || !g.enemies) return null;
    maxRange = maxRange || 500;
    var maxR2 = maxRange * maxRange;
    var best = null;
    var bestD = maxR2;

    if (g._buildCollisionGrid && g.gridCols) {
      var col = Math.floor(x / g.gridCellW);
      var row = Math.floor(y / g.gridCellH);
      var nearby = g._getNearbyEntities ? g._getNearbyEntities(col, row) : [];
      for (var i = 0; i < nearby.length; i++) {
        var e = nearby[i];
        if (!e.active || e.category !== 'enemy') continue;
        var dx = e.x - x, dy = e.y - y;
        var d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = e; }
      }
      if (best) return best;
    }

    var limit = Math.min(g.enemies.length, 30);
    for (var j = 0; j < limit; j++) {
      var en = g.enemies[j];
      if (!en.active) continue;
      var dx2 = en.x - x, dy2 = en.y - y;
      var d2 = dx2 * dx2 + dy2 * dy2;
      if (d2 < bestD) { bestD = d2; best = en; }
    }
    return best;
  }

  _findNearest(x, y) {
    return this.findNearestTo(x, y, 600);
  }

  reset() {
    this._timer = 0;
    this._target = null;
    this._fieldAcc = 0;
    this._field.fill(0);
  }
}

window.HomingTargetManager = HomingTargetManager;
window.homingTargets = new HomingTargetManager();
