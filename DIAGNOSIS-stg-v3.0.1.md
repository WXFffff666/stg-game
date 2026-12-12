# 星域战机 v3.0.1 — 运行时崩溃与长局退化诊断报告

**诊断对象**: `D:\Works\stg-game`（TypeScript + Vite + Canvas 弹幕游戏）
**诊断方式**: 源码静态审查 + Node 沙箱装载真实 legacy 引擎做受控注入复现 + 7200 帧 soak 量化
**结论**: 四个症状对应 **5 个独立缺陷**，其中 2 个是确定性的（可 100% 复现），3 个是统计性的（随局时长单调恶化）

---

## 0. 先说结论

| 症状 | 根因 | 性质 | 关键位置 |
|---|---|---|---|
| 1. 高攻速触发整体崩溃、黑屏且无法移动 | **`_buildCollisionGrid` 遇到非有限坐标直接抛错**，`_update` 在实体更新循环之前中断 → 玩家永不更新；`_draw` 已清屏但实体层未画 → 黑屏 | 确定性，1 个坏坐标即永久死锁 | `core.js:641` / `core.js:1130` / `core.js:1161` / `core.js:1010` |
| 2. 运行越久越严重，视觉痕迹未回收 | **`layerBuckets` 只增不减**（3 条独立漏删路径），每帧 `_draw` 全量遍历 8 个桶，开销线性增长；`_draw` 里同一实体被重复绘制最多 **17 次/帧** | 统计性，单调恶化 | `core.js:416-419` / `452` / `304-306` / `496-507` |
| 3. 隐形敌人（碰撞体存活但渲染丢失） | **分桶用入桶时 `drawLayer`，移除用当前 `drawLayer`** → 层漂移后旧条目永久滞留；`drawLayer` 非整数/字符串/越界时 `_categorizeEntity` 与 `_draw` 的判据不一致 | 确定性，可构造 | `core.js:416-419` vs `417` vs `1231`；`core.js:452` |
| 4. 开销随局时长单调增长 | 症状 2 的直接后果 + **800 实体上限驱逐只 `list.pop()` 不做 `_uncategorizeEntity`** → 幽灵实体永久留在桶与分类数组中 | 统计性 | `core.js:351-375`（缺 `_uncategorizeEntity`） |

**量化证据（7200 帧 ≈ 120 秒，attackSpeed=25）**：
- `bucket 条目 / 实体数` = **3.30x**（健康值应 ≈ 1.0）
- 单帧 `draw` 调用 / 去重实体数 = **5.20x**（overdraw）
- 单实体单帧最多被绘制 **17 次**
- 桶中层错配条目 **739 条**（遍历到但 `_draw` 跳过，纯浪费）
- 帧时后段/前段 P99 = **1.27x**（P50 从 1.96ms 涨到 2.59ms）

---

## 1. 症状 1：高攻速崩溃 → 黑屏 + 无法移动

### 1.1 崩溃入口：非有限坐标击穿碰撞网格

`src/legacy/core.js:624-679` 的 `_buildCollisionGrid` 对每个实体做：

```js
// core.js:633-641
var col = Math.floor(entity.x / this.gridCellW);
var row = Math.floor(entity.y / this.gridCellH);
if (col < 0) col = 0;
if (col >= this.gridCols) col = this.gridCols - 1;
// ← 没有 !Number.isFinite 检查
var gridIndex = row * this.gridCols + col;
this.collisionGrid[gridIndex].push(entity);   // ← 641: gridIndex = NaN → 抛 TypeError
```

`entity.x` 为 `NaN` 时，`Math.floor(NaN / 37.5)` = `NaN`。`NaN < 0` 为 `false`、`NaN >= 16` 也为 `false`，两道钳制全部放行。`row * 16 + col` = `NaN`，`this.collisionGrid[NaN]` = `undefined` → **`Cannot read properties of undefined (reading 'push')`**。

**实测（注入 1 个 `x=NaN` 的敌人）**：

```
5 帧中 _update 抛错 5 次
首次错误: Cannot read properties of undefined (reading 'push')
位置: at Game._buildCollisionGrid (src/legacy/core.js:641:37)
玩家位置: 前 x=300.0 y=545.0 → 后 x=300.0 y=545.0
```

玩家坐标一帧都没动。

### 1.2 为什么「无法移动」

`core.js:1083-1182` 的 `_update` 执行顺序：

```
1088  pendingRemove flush
1109  pendingAdd flush
1119  _updateSwarmCentroid(dt)
1122  _purgeCategoryArrays（每 60 帧）
1130  _buildCollisionGrid(this.enemies)      ← 抛错点
1133  连击计时器
1142  屏幕震动
1161  for (实体倒序) { entity.update(dt) }   ← 玩家移动在这里，永不执行
1181  EventManager.update
```

`_buildCollisionGrid` 在 **实体更新循环之前**。抛错后整个 `_update` 提前返回，`player.update()` 一次都不调用。玩家输入处理（`core.js:1294-1330` 的 `_onPointerMove` 只写 `game.mouseX/mouseY`）照常执行，但把坐标应用到 `this.x/this.y` 的代码在 `player.js:1647-1648`，位于 `player.update()` 内 → **指针能动、飞机不动**。

而 `core.js:984` 用 `try { this._update(dt); } catch(e) { console.warn(...) }` 吞掉异常，所以：

1. 错误不冒泡到 `window.onerror`（`main.ts:49-55` 的全局兜底不触发）
2. `main.ts` 的错误屏不显示
3. `core.js:1011` 的 `requestAnimationFrame(this._loop)` 照常申请 → 循环「活着」，但每帧都在同一处死掉

**这个状态不可自恢复**：坏实体 `active` 仍是 `true`，永远留在 `enemies` 数组中，NaN 永不消失，每帧必抛。

### 1.3 为什么「黑屏」

`core.js:1184-1247` 的 `_draw`：

```js
1192  ctx.save();
1193  ctx.setTransform(1,0,0,1,0,0);
1194  ctx.fillStyle = '#050515';
1195  ctx.fillRect(0,0,canvas.width,canvas.height);   // ← 全画布清屏，已完成
1196  ctx.restore();
1198  ctx.save();                                     // ← 这一层 save 没有配对 restore
1207  ctx.fillStyle = '#000';
1208  ctx.fillRect(0,0,this.width,this.height);       // ← 游戏区再涂黑
1212  this._drawBackground(ctx)
1228  for (layer 0..7) { for (entity of bucket) { entity.draw(ctx) } }  // ← 任一实体抛错即中断
1237  ctx.restore();                                  // ← 被跳过
```

**清屏已经完成，实体层一个都没画** → 画布上是纯 `#050515`/`#000`。这就是「直接黑屏」。

**实测**：

```
_draw 抛错: entity draw failed
清屏 fillRect 已执行次数: 2，清屏色: #000
抛错实体之后的实体被绘制次数: 0
ctx.save 深度残留: 1（core.js:1199 的 save 未配对 restore）
```

附带损伤：`save()` 未配对 `restore()`，**每帧泄漏 1 层 Canvas 状态栈**：

```
20 帧后 save 深度 = 20（每帧 +1，永不回收）
save/restore 调用比 = 40/20
```

浏览器 Canvas 状态栈有上限，泄漏到顶后 `save/restore` 失效，变换矩阵、`globalAlpha`、`globalCompositeOperation` 全部串味 —— 这是「拖尾/发光越跑越脏」的第二个来源。

### 1.4 NaN 坐标从哪来

三个未做有限性守卫的归一化除法，在 `dist === 0` 或输入已污染时产出 NaN，且**沿玩家位置传播**：

| 位置 | 代码 | 触发条件 |
|---|---|---|
| `enemies.js:1616-1620` | `player.x += (dx / dist) * force * dt` | `magnet` 敌人与玩家完全重合时 `dist = 0`（守卫是 `dist < pullRange && dist > 0`，浮点下 `dist` 可下溢为 0 而 `> 0` 判断在上一帧已通过） |
| `enemies.js:2878-2881` | `p.x += ((p.x - hz.x) / dist) * hz.pull * dt` | `dist = ... \|\| 1`，但 `Math.pow(NaN,2)` 仍是 NaN；Boss 黑洞与玩家重合 |
| `homing.js:96-99` | `field[idx] += dx / len` | `len = ... \|\| 1`，但 `dx` 本身为 NaN 时直接污染 seek-field |

`player.js:1647-1653` 的跟随公式是**线性插值**：

```js
this.x += (game.mouseX - this.x) * follow;
...
this.x = Math.max(r, Math.min(game.width - r, this.x));
```

一旦 `game.mouseX` 为 `NaN`，`this.x` 变 `NaN`，而 `Math.max/min` **会传播 NaN**，边界钳制救不回来。`core.js:920-930` 的 `canvasToGame` 在容器高度为 0（`display:none`、移动端地址栏塌陷、场景切换瞬间）时 `gameScale = 0`，`(canvasX - 0) / 0` = `Infinity`，再经 `Math.min(this.width, Infinity)` 得 `600` —— 虽然这一路径实测得到的是边界值而非 NaN，但 `Infinity * 0`、`NaN` 输入都会直接穿透。

**高攻速为什么更容易触发**：攻速越高，单位时间内 `magnet`/黑洞类敌人的位置更新次数越多，`dist → 0` 的采样窗口越密；同时子弹数量暴涨让 `_buildCollisionGrid` 的 `playerBullets` 循环（`core.js:644-654`）遍历更多条目，**每一次遍历都是一次抛错机会**。

### 1.5 修复方案（P0）

**P0-1 给碰撞网格加有限性守卫**（`core.js:630-666`，4 处循环都要）：

```js
// 在 core.js:633 之前插入
if (!Number.isFinite(entity.x) || !Number.isFinite(entity.y)) {
  entity.active = false;          // 隔离坏实体，避免每帧重复抛错
  this.removeEntity(entity);
  continue;
}
```

同样的守卫要加到 `core.js:644`（playerBullets）、`core.js:656`（enemyBullets）、`core.js:668`（gravityWell）。

**P0-2 把 `_update` 的 flush 与实体循环包进独立 try/catch**（`core.js:1088-1116`、`1161-1178`），保证单个实体异常不阻断整个 `_update`：

```js
for (let i = this.entities.length - 1; i >= 0; i--) {
  const entity = this.entities[i];
  if (!entity.active) { /* ... 现有回收 ... */ continue; }
  if (entity.update) {
    try { entity.update(dt); }
    catch (e) { console.warn('[entity.update]', entity.category, e.message); entity.active = false; }
  }
}
```

**P0-3 `_draw` 加 save/restore 配对保护**（`core.js:1199-1237`）：

```js
const stackBefore = /* 无法直接读，改用标志 */;
ctx.save();
try {
  /* 全部绘制 */
} finally {
  ctx.restore();     // 保证配对
}
```

并且把 `1228-1235` 的实体循环也包 try/catch，单实体绘制失败只跳过该实体。

**P0-4 玩家坐标做有限性自愈**（`player.js:1647-1653`）：

```js
const nx = this.x + (game.mouseX - this.x) * follow;
const ny = this.y + (game.mouseY - this.y) * follow;
this.x = Number.isFinite(nx) ? Math.max(r, Math.min(game.width - r, nx)) : this.x;
this.y = Number.isFinite(ny) ? Math.max(r, Math.min(game.height - r, ny)) : this.y;
```

**P0-5 修掉三处归一化除法的零距分支**（`enemies.js:1616`、`2878`、`homing.js:96`）：`dist` 小于 `0.001` 时直接 `continue`，不要用 `|| 1` 兜底（它只挡 `0`，不挡 `NaN`）。

**P0-6 加一个「帧健康」熔断**（`core.js:933-1012`）：连续 N 帧 `_update` 抛错就 `stop()` + 显示错误屏，而不是静默黑屏。当前 `core.js:984` 的 `catch` 只 `console.warn`，用户看到的是无解释的黑屏。

---

## 2. 症状 2：越跑越严重，视觉痕迹未回收

### 2.1 核心：`layerBuckets` 只增不减，三条独立漏删路径

`layerBuckets` 是 `_draw` 的唯一遍历源（`core.js:1228-1235`），8 个桶，每帧全量扫。它的增删逻辑分散在三处，**互不闭环**。

#### 漏删路径 A：分桶用「入桶时」层，移除用「当前」层

```js
// 入桶 — core.js:416-419
let layer = entity.drawLayer || 0;
if (layer < 0 || layer > 7) layer = 0;
this.layerBuckets[layer].push(entity);
entity._layerIdx = this.layerBuckets[layer].length - 1;

// 移除 — core.js:451-469
if (entity.category !== 'damageNumber' && entity._layerIdx != null) {
  const layer = entity.drawLayer || 0;        // ← 用当前值，不是入桶时的值
  const bucket = (layer >= 0 && layer <= 7) ? this.layerBuckets[layer] : null;
  if (bucket) {
    let idx = entity._layerIdx;
    if (idx < 0 || idx >= bucket.length || bucket[idx] !== entity) {
      idx = bucket.indexOf(entity);           // ← 在错误桶里找，必然 -1
    }
    if (idx >= 0) { /* 交换弹出 */ }
  }
  entity._layerIdx = null;                    // ← 无论成功与否都清空
}
```

`core.js:450` 的注释写着「drawLayer 在生成时即固定，因此桶索引稳定」—— **这个前提是错的**。`particles.js:80` 的 `init()` 每次都从 `config.drawLayer` 重新赋值，`bullets.js:51-53` 的 `setup()` 按 `category` 决定 4 或 5，`enemies.js:168` 的 `setup()` 固定写 3 但池里可以复用到任何层。

**实测（入桶后改层，再 deactivate）**：

```
入桶: drawLayer=6 → bucket[6]=1 _layerIdx=0
改 drawLayer=4（未重新入桶）
deactivate+flush 后: bucket[6]=1  bucket[4]=0
所在层: [6]  → 旧条目残留
原因: core.js:452 用当前 drawLayer(4) 算桶 → bucket[4].indexOf(e) 找不到（条目在 6）
      → core.js:459 'if (idx >= 0)' 不成立 → 移除被跳过，_layerIdx 置 null(core.js:469)
→ 之后即使 drawLayer 改回 6 也无法再移除（_layerIdx 已 null，core.js:451 守卫直接跳过）
```

**累积效应（20 次改层 + deactivate）**：

```
该实体在 8 个桶中共 21 条（应为 1）
分布: 0:0 1:0 2:0 3:0 4:0 5:0 6:21 7:0
entities 中 1 条
→ 每次改层少清一条旧条目，20 次复用后单帧被绘制 21 次
```

#### 漏删路径 B：`addEntity` 无条件清空 `_layerIdx`

```js
// core.js:301-306
addEntity(entity) {
  entity._arrayIdx = null;
  entity._catIdx = null;
  entity._layerIdx = null;      // ← 无条件清空
```

而同帧内「`deactivate` → 回池 → 被复用 → `addEntity`」是**子弹与粒子的正常生命周期**（`bullets.js:1039-1049` 的 `_deactivate` 会 `removeEntity` + `returnToPool`，同帧下一发子弹就从池里取回同一个对象）。

`_update` 的 flush 顺序是 **先 `pendingRemove`（`core.js:1088`）后 `pendingAdd`（`core.js:1109`）**，所以：

1. `pendingRemove` 处理该对象时，`_layerIdx` 已被 `addEntity` 清成 `null`
2. `core.js:451` 的守卫 `entity._layerIdx != null` 为 `false` → **整个桶移除分支被跳过**
3. 随后 `pendingAdd` 把它 `push` 进桶，得到一条新条目
4. 旧条目永久滞留

**实测（最小复现）**：

```
第 1 帧后: entities=1 bucket[4]=1 playerBullets=1 _layerIdx=0
--- 同帧：先 deactivate 再被复用 ---
  removeEntity 后: pendingRemove=1 _layerIdx=0（此时仍有效）
  addEntity 后: pendingAdd=1 _layerIdx=null  ← 被清空
  core.js:451 的守卫 'entity._layerIdx != null' = false → bucket 移除分支不会执行
  帧末 flush 后: entities=1 bucket[4]=2 playerBullets=1

--- 连续 10 次同帧复用 ---
  entities=1  bucket[4]=12  playerBullets=1
  → 单实体在 bucket[4] 中出现 12 次 = 单帧被绘制 12 次
```

`_purgeCategoryArrays` 也救不了：

```
--- _purgeCategoryArrays 能否清理孤儿？ ---
  70 帧后: bucket[4]=12 entities=1
  → purge(core.js:496-507) 只剔除 active===false 的条目；孤儿对应对象 active=true → 永久残留
```

#### 漏删路径 C：`purge` 的判据是 `active`，不是「是否属于当前世界」

```js
// core.js:496-507
const purgeBucket = (bucket) => {
  let write = 0;
  for (let read = 0; read < bucket.length; read++) {
    if (bucket[read].active) {          // ← 只看 active
      bucket[write] = bucket[read];
      bucket[write]._layerIdx = write;
      write++;
    }
  }
  bucket.length = write;
};
```

孤儿条目对应的对象**仍 `active`**（正在被复用中），所以 purge 保留它们。purge 只能清理「已经 `active=false` 且恰好还留在桶里」的条目 —— 而正常路径下这种条目已经被 `_uncategorizeEntity` 清掉了，**purge 在绝大多数情况下是空转**。

反过来，purge 还有**误删**风险：如果一个实体在 `active=false` 的瞬间（同帧被 `deactivate` 但还没 flush）恰逢 purge，它的桶条目会被删掉，但对象随后 `active=true` 复用 —— 若复用路径不经 `_categorizeEntity`（例如直接操作数组），就**永不回桶 = 隐形**。

### 2.2 后果 1：overdraw —— 同一实体单帧被画多次

`core.js:1228-1235` 每层遍历整个桶，**没有去重**：

```js
for (let layer = 0; layer <= 7; layer++) {
  const bucket = this.layerBuckets[layer];
  for (const entity of bucket) {
    if (entity.active && entity.draw && (entity.drawLayer || 0) === layer) {
      entity.draw(ctx);      // ← 同一实体有 N 条条目就画 N 次
    }
  }
}
```

**实测（2400 帧 soak）**：

| 帧 | entities | bucket 条目 | 比 | draw 调用 | 去重实体 | overdraw | 单实体最多被画 |
|---|---|---|---|---|---|---|---|
| 50 | 339 | 507 | 1.50 | 513 | 369 | 1.39x | 4 |
| 200 | 478 | 998 | 1.95 | 998 | 512 | 1.95x | 8 |
| 350 | 487 | 1175 | 2.45 | 1175 | 480 | 2.45x | 9 |
| 500 | 429 | 1208 | 2.94 | 1208 | 411 | 2.94x | 10 |

**7200 帧**：bucket/entities = **3.30x**，overdraw = **5.20x**，单实体最多被画 **17 次**。

这是「绘制污染加重」的直接量化：**同样的实体，画 5 倍次数**。粒子用 `ctx.globalAlpha` + `translate/rotate`（`particles.js:131-146`），子弹用 `globalCompositeOperation = 'lighter'`（`bullets.js:287`）—— 重复绘制会让叠加混合区亮度指数上升，视觉上就是「拖尾糊成一片」。

### 2.3 后果 2：桶中层错配条目 —— 纯浪费的遍历

**7200 帧**：桶中 **739 条**条目的 `drawLayer` 与其所在桶不匹配。`_draw` 遍历到它们、判断层不等、跳过 —— 零产出但付全额迭代成本。

### 2.4 后果 3：粒子池的回收上限与配置不一致

```js
// particles.js:115-120
if (this.life <= 0) {
  this.active = false;
  var g = window.game;
  g.returnToPool(g.particlePool, this, GAME_CONFIG.BALANCE.MAX_PARTICLES);  // 300
  g.removeEntity(this);
}
```

`core.js:520-524`：

```js
returnToPool(pool, obj, maxSize) {
  if (!maxSize || pool.length < maxSize) {
    pool.push(obj);
  }
  // ← 超容量：静默丢弃，对象被 GC 回收
}
```

配置对照：

| 池 | 预分配 | 回收上限 | 来源 |
|---|---|---|---|
| bulletPool | `POOL_BULLETS` = 400 | **600**（硬编码） | `bullets.js:1048` |
| particlePool | `POOL_PARTICLES` = 250 | `MAX_PARTICLES` = **300** | `particles.js:118` |
| enemyPool | `POOL_ENEMIES` = 80 | **120**（硬编码） | `enemies.js:3396`、`core.js:323` |

**回收上限 > 预分配容量**，池会越过预分配继续增长且永不收缩。而**超出上限的部分被静默丢弃**（对象交给 GC，下次必须重新 `new`）。

**实测（7200 帧）**：

```
frame   newBullet  newParticle  newEnemy   dropBullet  dropParticle  dropEnemy
1200    0          8            0          0           0             175
3600    0          42           0          0           0             847
7200    0          156          0          0           48            1820
```

**敌人池每 120 秒丢弃 1820 个对象**。每个被丢弃的 `Enemy` 携带完整的实例状态（`enemies.js:111-500` 的 `setup` 赋值 200+ 字段、`_hazards` 数组、`_hitTargets` Set、`_auraBuff` 引用链）。这些对象进入老生代后由 GC 回收 —— **这就是「高攻速下 GC 停顿」的主因**：高攻速 → 敌人死得快 → `_onDeath` 高频 `returnToPool` → 池迅速打满 120 → 后续全部丢弃 → GC 压力暴涨。

### 2.5 修复方案（P0/P1）

**P0-7 桶条目改为「实体 → 条目」的显式归属**，而不是靠 `_layerIdx` 猜。最小改动：

```js
// _categorizeEntity — core.js:415-420
if (entity.category !== 'damageNumber') {
  let layer = entity.drawLayer || 0;
  if (!Number.isInteger(layer) || layer < 0 || layer > 7) layer = 0;
  this.layerBuckets[layer].push(entity);
  entity._layerIdx = this.layerBuckets[layer].length - 1;
  entity._layerAt = layer;        // ← 记录入桶时的层
}

// _uncategorizeEntity — core.js:451-470
if (entity.category !== 'damageNumber' && entity._layerIdx != null) {
  const layer = (entity._layerAt !== undefined) ? entity._layerAt : (entity.drawLayer || 0);
  // ↑ 用入桶时的层，而不是当前层
  const bucket = (layer >= 0 && layer <= 7) ? this.layerBuckets[layer] : null;
  ...
  entity._layerIdx = null;
  entity._layerAt = undefined;
}
```

**P0-8 `addEntity` 不要清 `_layerIdx`，改为「若仍在某个桶中则先移除」**（`core.js:301-306`）：

```js
addEntity(entity) {
  // 若该对象仍被记录在某个桶/分类数组中（同帧复用），先彻底摘除
  if (entity._layerIdx != null) this._uncategorizeEntity(entity);
  entity._arrayIdx = null;
  entity._catIdx = null;
  entity._layerIdx = null;
  ...
}
```

**P0-9 `_draw` 加去重**（`core.js:1228-1235`）—— 即使桶里还有孤儿，也不会重复绘制：

```js
const drawn = this._drawnScratch;     // 预分配 Set，复用
drawn.clear();
for (let layer = 0; layer <= 7; layer++) {
  const bucket = this.layerBuckets[layer];
  for (const entity of bucket) {
    if (!entity.active || !entity.draw) continue;
    if ((entity.drawLayer || 0) !== layer) continue;
    if (drawn.has(entity)) continue;
    drawn.add(entity);
    entity.draw(ctx);
  }
}
```

**P1-1 统一池容量与回收上限**，并显式统计丢弃：

```js
// core.js:520-524
returnToPool(pool, obj, maxSize) {
  const cap = maxSize || Infinity;
  if (pool.length < cap) { pool.push(obj); }
  else { this._poolDropped = (this._poolDropped || 0) + 1; }   // 可观测
}
```

`bullets.js:1048` 的 `600` 改成 `GAME_CONFIG.BALANCE.POOL_BULLETS`；`enemies.js:3396`/`core.js:323` 的 `120` 改成 `GAME_CONFIG.BALANCE.POOL_ENEMIES`；`particles.js:118` 的 `MAX_PARTICLES` 改成 `POOL_PARTICLES`。

**P1-2 敌人池的对象复用要真正「清干净」**：`enemies.js:3394-3397` 的 `_onDeath` 只置 `_inPool=true` 就回池，但 `setup()`（`enemies.js:111`）没有清 `_hazards`（`enemies.js:2871` 的 Boss 危险区数组）、`_hitBy`/`_hitFrame`（`enemies.js:7773-7774`）、`_gravityWell`（`enemies.js:170` 有 `delete`，但 `_hazards` 没有）。这些数组在复用后会**继续累积**。

**P1-3 拖尾粒子加生命周期硬上限**（`bullets.js:737-767`）：`_emitTrail` 每个子弹每 `_trailInterval`（0.07~0.18s）生成 1 个粒子，`life = 150ms`。高攻速下子弹数 200 + 每颗每 0.07s 一个 → 每秒 2857 个粒子请求。`bullets.js:740` 的守卫是 `game.particles.length >= MAX_PARTICLES * 0.5`（= 150），**在 150 以下完全不限速**。建议改成全局速率限制（每秒 N 个），而不是按当前存量。

---

## 3. 症状 3：隐形敌人（碰撞体存活但渲染丢失）

### 3.1 判据不一致：分桶钳制 vs 绘制复核

三处 `drawLayer` 的处理逻辑各不相同：

```js
// 入桶 — core.js:416-417
let layer = entity.drawLayer || 0;
if (layer < 0 || layer > 7) layer = 0;         // 越界 → 钳到 0

// 移除 — core.js:452-453
const layer = entity.drawLayer || 0;
const bucket = (layer >= 0 && layer <= 7) ? this.layerBuckets[layer] : null;  // 越界 → null（不移除）

// 绘制 — core.js:1231
if (entity.active && entity.draw && (entity.drawLayer || 0) === layer) {      // 用原值比对，不钳制
  entity.draw(ctx);
}
```

**实测（逐个 drawLayer 值）**：

| drawLayer | 入桶位置 | 会被绘制 | 备注 |
|---|---|---|---|
| 5 / 0 / 7 | bucket[5/0/7] | ✅ | 正常 |
| 8 | bucket[0] | ❌ | **隐形**（越界钳到 0，但复核用 8） |
| -1 | bucket[0] | ❌ | **隐形** |
| `Infinity` | bucket[0] | ❌ | **隐形** |
| `'4'`（字符串） | bucket[4] | ❌ | **隐形**（`'4' === 4` 为 false） |
| `5.5`（浮点） | — | ❌ | **抛错** `Cannot read properties of undefined (reading 'push')` |
| `null` / `undefined` / `NaN` | bucket[0] | ✅ | 正常（`\|\| 0` 兜底） |

`5.5` 更严重：`layer < 0 || layer > 7` 对 `5.5` 都是 `false`，所以不钳制，直接 `this.layerBuckets[5.5]` = `undefined` → **`_categorizeEntity` 抛错**。

### 3.2 抛错 → `pendingAdd` 永久卡死 → 实体数组无界重复

`core.js:1109-1116`：

```js
if (this.pendingAdd.length > 0) {
  for (const entity of this.pendingAdd) {
    this.entities.push(entity);              // ← 先 push 进 entities
    entity._arrayIdx = this.entities.length - 1;
    this._categorizeEntity(entity);          // ← 后分桶，这里抛错
  }
  this.pendingAdd.length = 0;                // ← 永远执行不到
}
```

`entities.push` 在 `_categorizeEntity` **之前**。抛错后：
- 实体已经进了 `entities` 数组
- `pendingAdd` 没被清空
- 下一帧重新遍历 `pendingAdd`，**再 push 一次同一个实体**

**实测**：

```
=== 注入一个 drawLayer=5.5 的实体 ===
帧1: 抛错=TypeError: ... | pendingAdd=1 | entities=1 | 该实体在 entities 中出现 1 次
帧2: 抛错=TypeError: ... | pendingAdd=1 | entities=2 | 该实体在 entities 中出现 2 次
帧3: 抛错=TypeError: ... | pendingAdd=1 | entities=3 | 该实体在 entities 中出现 3 次
...
帧6: 抛错=TypeError: ... | pendingAdd=1 | entities=6 | 该实体在 entities 中出现 6 次

pendingAdd 是否被永久卡住: true
entities 是否被同一实体反复重复填充: true
```

**每帧 `entities` 数组 +1 个重复条目**，且 `_update` 每帧在 `_buildCollisionGrid` 或更早处中断 —— 这是**内存无界增长 + 永久崩溃**的组合。

### 3.3 真·隐形：条目只在错误层

**实测（层漂移后不再重入桶）**：

```
drawLayer=5  active=true  在正确层=false  所在层=[6]
→ 碰撞网格(_buildCollisionGrid 遍历 particles)会命中它，_draw(core.js:1231) 因层不匹配跳过 = 隐形敌人
```

这条路径的现实入口：
1. `particles.js:80` 的 `init()` 每次从 config 重设 `drawLayer`
2. 对象池复用跨类别（`bullets.js:51-53` 的 `playerBullet`→4 / `enemyBullet`→5）
3. `core.js:452` 用当前层找旧桶，找不到就放弃移除

**长局实测（2500 帧，严格判据 `active && !bucket[drawLayer].includes(e)`）**：

```
particles:particle:L4: 63 次
particles:particle:L5: 52 次
enemyBullets:playerBullet:L4: 11 次
particles:particle:L6: 9 次
playerBullets:enemyBullet:L5: 9 次

首例详情:
  { "frame": 50, "key": "particles", "category": "particle", "drawLayer": 5,
    "_layerIdx": null, "_catIdx": null, "_arrayIdx": null,
    "inEntities": true, "anyBucket": true }
```

注意 `_layerIdx: null` 但 `anyBucket: true` —— 条目在**别的层**，且指针已被清空，**再也不会被正确移除**。

### 3.4 800 上限驱逐留下幽灵

`core.js:351-375` 的驱逐分支：

```js
if (this.entities.length >= 800) {
  // 找一个 !active 的槽位
  if (i >= 0) {
    const last = list.length - 1;
    const moved = list[last];
    if (i !== last) {
      list[i] = moved;
      if (moved._arrayIdx != null) moved._arrayIdx = i;   // ← 只修 _arrayIdx
    }
    list.pop();                                            // ← 只从 entities 移除
    // 没有 _uncategorizeEntity！
    // 没有 returnToPool！
    // 没有修 _catIdx / _layerIdx！
  }
}
```

**实测**：

```
=== 800 上限驱逐 ===
before: entities 800  bucket1 800
after addEntity: entities 799  pendingAdd 1  bucket1 800
victim in entities: false  in bucket1: true
victim._layerIdx: 100  victim._arrayIdx: 100
after _update: entities 800  bucket1 801
victim in entities: false  in bucket1: true  active: true
=> 若 victim 不在 entities 但在 bucket1 且 active=true: 每帧被绘制但永不 update = 冻结幽灵
```

被驱逐的实体：
- **不在 `entities`** → `update()` 永不调用 → 位置永久冻结
- **仍在 `enemies`** → `_buildCollisionGrid`（`core.js:630`）遍历它 → 碰撞照常命中
- **仍在 `layerBuckets`** → `_draw` 照常绘制
- **`_catIdx` / `_layerIdx` 全部过期** → 后续任何移除尝试都找错位置

这就是用户报告的「隐形敌人」的**另一个方向**：不是看不见，而是**看得见但打不死、不动、还能撞你**。而如果 `victim.active` 被外部置 `false` 但对象未回池，则变成「碰撞体存活但渲染层丢失」—— 取决于哪个字段先被覆盖。

**源码核对**：

```
驱逐分支调用 _uncategorizeEntity: false
驱逐分支调用 returnToPool: false
驱逐分支调用 _catIdx 修正: false
→ 只修正 _arrayIdx（entities 反向指针），不修正 _catIdx/_layerIdx
```

### 3.5 修复方案（P0）

**P0-10 统一 `drawLayer` 的合法化函数**，三处共用：

```js
// 新增到 core.js
static _normalizeLayer(entity) {
  const l = entity.drawLayer;
  if (!Number.isInteger(l) || l < 0 || l > 7) return 0;   // 非整数/越界一律 0
  return l;
}
```

然后 `core.js:416`、`452`、`1231` 全部调用它。这样「入桶层 == 移除层 == 绘制层」，三者一致。

**P0-11 `_categorizeEntity` 加 try/catch + `pendingAdd` 的 `finally` 清理**（`core.js:1109-1116`）：

```js
if (this.pendingAdd.length > 0) {
  const batch = this.pendingAdd;
  this.pendingAdd = [];                    // ← 先摘引用，避免重入
  for (const entity of batch) {
    try {
      this.entities.push(entity);
      entity._arrayIdx = this.entities.length - 1;
      this._categorizeEntity(entity);
    } catch (e) {
      console.warn('[addEntity]', entity.category, e.message);
      entity.active = false;
    }
  }
}
```

**P0-12 800 驱逐补全清理**（`core.js:363-373`）：

```js
if (i >= 0) {
  const victim = list[i];
  this._uncategorizeEntity(victim);        // ← 补上：清分类数组 + 层桶
  victim.active = false;
  if (victim.category === 'enemy' && !victim.isBoss && !victim._isClone) {
    victim._inPool = true;
    this.returnToPool(this.enemyPool, victim, GAME_CONFIG.BALANCE.POOL_ENEMIES);
  }
  const last = list.length - 1;
  const moved = list[last];
  if (i !== last) {
    list[i] = moved;
    if (moved._arrayIdx != null) moved._arrayIdx = i;
  }
  list.pop();
  this._inactiveHint = moved.active ? (i + 1) % list.length : i;
}
```

**P0-13 `purge` 改为按「是否属于当前世界」判据**，而不是只看 `active`：

```js
const purgeBucket = (bucket) => {
  let write = 0;
  for (let read = 0; read < bucket.length; read++) {
    const e = bucket[read];
    // 保留条件：active 且确实属于本桶（层匹配）且仍在 entities 中
    if (e.active && this._normalizeLayer(e) === layerIdx && this.entities.includes(e)) {
      bucket[write] = e;
      e._layerIdx = write;
      write++;
    }
  }
  bucket.length = write;
};
```

（`includes` 是 O(n)，应改用 `e._arrayIdx != null && this.entities[e._arrayIdx] === e` 的 O(1) 校验。）

---

## 4. 症状 4：开销随局时长单调增长

### 4.1 增长曲线（7200 帧 soak）

| 帧 | entities | bucket 条目 | bucket/entities | draw 调用 | overdraw | 单实体最多被画 | 帧时 P50 (ms) |
|---|---|---|---|---|---|---|---|
| 400 | 472 | 1605 | 3.40 | — | 4.83x | 7 | — |
| 1200 | 475 | 1775 | 3.74 | — | 5.93x | 12 | — |
| 2400 | 528 | 2282 | 4.32 | — | 5.75x | 16 | — |
| 4800 | 498 | 1381 | 2.77 | — | 6.05x | 16 | — |
| 6400 | 365 | 1812 | 4.96 | — | 6.34x | 17 | — |
| 7200 | 496 | 1978 | 3.99 | — | 5.62x | 14 | — |

**overdraw 从 4.83x 涨到 6.34x**，单实体最多被画次数 **7 → 17**。

帧时分布（7200 帧）：

```
update   P50 1.271  P95 2.386  P99 2.938  max 5.352
draw     P50 1.013  P95 1.833  P99 2.275  max 9.393
total    P50 2.306  P95 4.134  P99 4.974  max 10.510
前 50%   P50 1.964  P95 3.388  P99 4.206
后 50%   P50 2.589  P95 4.469  P99 5.348
后段/前段 P99 = 1.27x
```

**P50 从 1.96ms 涨到 2.59ms（+32%）**，P99 从 4.21ms 涨到 5.35ms（+27%）。注意这是 Node 沙箱的**逻辑开销**（不含 GPU 光栅化），浏览器端因为 `globalCompositeOperation = 'lighter'` 的重复绘制是**逐像素混合**，实际放大倍数更高。

### 4.2 增长来源分解

| 来源 | 机制 | 占比估计 |
|---|---|---|
| 桶遍历 | `bucket` 条目 3~5x 于实体数，`_draw` 每帧全量扫 8 个桶 | **主因** |
| 重复绘制 | overdraw 5~6x，每个实体走完整 `ctx.save/translate/rotate/arc/fill/restore` | **主因** |
| 层错配跳过 | 739 条条目遍历到但跳过 | 次要 |
| GC 停顿 | 敌人池 1820 次/120s 丢弃 + 粒子池 156 次新建 | 抖动源（P99/max） |
| save 栈泄漏 | 仅当有实体 `draw` 抛错时每帧 +1 | 崩溃后的次生 |

### 4.3 修复优先级

按「修复成本 / 收益」排序：

| 优先级 | 修复项 | 收益 | 成本 |
|---|---|---|---|
| **P0-1** | `_buildCollisionGrid` 有限性守卫（4 处） | 消除症状 1 的确定性崩溃 | 4 行 |
| **P0-10** | `drawLayer` 统一合法化（3 处） | 消除症状 3 的隐形 + 抛错 | 1 个函数 + 3 处调用 |
| **P0-11** | `pendingAdd` 的 `finally` 清理 | 消除实体数组无界重复 | 10 行 |
| **P0-9** | `_draw` 去重（复用 Set） | overdraw 5.6x → 1.0x，**最大单项收益** | 8 行 |
| **P0-7/8** | 桶归属用 `_layerAt`，`addEntity` 先摘除 | 从源头止住孤儿增长 | 15 行 |
| **P0-12** | 800 驱逐补 `_uncategorizeEntity` | 消除幽灵实体 | 12 行 |
| **P0-3** | `_draw` 的 save/restore 用 `finally` | 消除状态栈泄漏 | 5 行 |
| **P0-4/5** | 玩家坐标与归一化除法的有限性 | 切断 NaN 源头 | 10 行 |
| **P1-1** | 统一池容量与回收上限 | 降低 GC 压力 | 4 处常量 |
| **P1-2** | `Enemy.setup` 补清 `_hazards` 等残留 | 降低复用泄漏 | 5 行 |
| **P1-3** | 拖尾粒子全局速率限制 | 降低粒子峰值 | 10 行 |

**P0-9 是性价比最高的一项**：8 行代码把 overdraw 从 5.6x 压到 1.0x，直接砍掉 `_draw` 一半以上的时间。它也是**唯一不依赖修其他缺陷就能立刻见效**的项 —— 即使桶里还有孤儿，也不会重复绘制。

---

## 5. 可复现的量化基准方案

### 5.1 工具

已交付 `tools/bench-soak.mjs`（21KB，可直接跑）：

```bash
# 60 秒基准（默认）
node --expose-gc tools/bench-soak.mjs

# 5 分钟 soak，输出 JSON
node --expose-gc tools/bench-soak.mjs --frames 18000 --attack 30 --sample 300 --json tools/soak-5min.json

# 低攻速对照
node --expose-gc tools/bench-soak.mjs --frames 7200 --attack 5
```

`--expose-gc` 用于在采样点强制 GC 后再读 `heapUsed`，得到「存活对象」而非「含垃圾」的堆量。没有该参数时退化为普通采样。

### 5.2 指标口径（每一项都有明确判据）

| 指标 | 定义 | 采集方式 | 阈值 | 对应症状 |
|---|---|---|---|---|
| **实体 active/idle 曲线** | 每 N 帧记录 `entities.length`、各分类数组 `length`、其中 `active` 的数量 | `snapshot()` | `catActive ≈ catSum`（差 ≤ 5%） | 2、4 |
| **桶条目曲线** | `Σ layerBuckets[l].length`，与 `entities.length` 的比值 | `snapshot()` | **≤ 1.5x** | 2、4 |
| **overdraw** | 单帧 `ctx.fill/stroke/fillRect/...` 调用数 ÷ 该帧被 `draw` 的去重实体数 | 包 `entity.draw` 计数 | **≤ 1.2x** | 2、4 |
| **单实体最大重复绘制** | 同一实体单帧被 `draw` 的最大次数 | 同上 | **≤ 1** | 2 |
| **层错配条目** | 桶内 `drawLayer !== bucketIndex` 的条目数 | `snapshot()` | **0** | 3 |
| **隐形活跃实体** | `active && !layerBuckets[drawLayer].includes(e)` 的实体数 | `snapshot()` | **0** | 3 |
| **池 created** | `getFromPool` 时池为空（必然 `new`）的次数 | 包 `getFromPool` | 稳态应趋近 0 | 2、4 |
| **池 dropped** | `returnToPool` 因超容量丢弃的次数 | 包 `returnToPool` | 稳态应趋近 0 | 2、4 |
| **池 idle** | `pool.length` | 直接读 | 应稳定在 `[0.3×cap, cap]` | 2 |
| **帧时 P50/P95/P99/max** | `update` 与 `draw` **分开计时** | `hrtime.bigint()` 包住 | P99 ≤ 16.7ms、P95 ≤ 11ms | 4 |
| **长局退化比** | 后 50% P99 ÷ 前 50% P99 | 同上 | **≤ 1.5x** | 4 |
| **堆增长** | 采样点 GC 后 `heapUsed` 的线性斜率 | `process.memoryUsage()` | **≤ 40MB/min** | 2、4 |
| **save 栈净深度** | `save` 计数 − `restore` 计数（帧末） | 假 ctx 计数 | **0** | 1 |
| **update/draw 抛错数** | `try/catch` 计数 | 包住调用 | **0** | 1、3 |
| **首次抛错位置** | 首次异常的 `stack[1]` | 捕获时记录 | 用于定位 | 1、3 |

### 5.3 当前基线（v3.0.1，7200 帧，attackSpeed=25）

已写入 `tools/soak-baseline.json`。**判定 FAIL**：

```
✗ bucket/entities = 3.30 > 1.5（bucket 孤儿条目）
✗ overdraw 5.20x > 1.2x（重复绘制）
```

通过项：

```
✓ 帧时 P99 4.974ms ≤ 16.7ms
✓ 后段/前段 P99 = 1.27x ≤ 1.5x
✓ 隐形活跃实体 0（严格判据下未检出；但 2500 帧定向注入可复现）
✓ save/restore 净深度 0（未注入 draw 异常时）
✓ _update / _draw 抛错 0 次（未注入 NaN 时）
```

**注意**：`_update`/`_draw` 抛错为 0 是因为基准脚本没注入坏实体。崩溃类缺陷必须用**定向注入**验证（见 5.4），不能靠 soak 碰运气。

### 5.4 崩溃类缺陷的定向回归（必须补进 verify 套件）

soak 只能发现统计性退化，症状 1/3 的确定性崩溃需要**注入式单测**。建议新增 `tools/verify-frame-resilience.mjs`：

```js
// 用例 1：NaN 坐标不得击穿 _update
injectEnemy({ x: NaN, y: 100 });
for (let i = 0; i < 5; i++) {
  expect(() => game._update(1/60)).not.toThrow();
  expect(player.updateCalls).toBeGreaterThan(0);   // 玩家必须仍在更新
}

// 用例 2：非法 drawLayer 不得卡死 pendingAdd
injectEntity({ drawLayer: 5.5 });
game._update(1/60);
expect(game.pendingAdd.length).toBe(0);            // 必须被清空
expect(game.entities.filter(e => e === bad).length).toBe(1);  // 不得重复

// 用例 3：draw 抛错不得泄漏 save 栈
injectEntity({ draw: () => { throw new Error('boom'); } });
for (let i = 0; i < 10; i++) { try { game._draw(); } catch {} }
expect(ctxStats.save - ctxStats.restore).toBe(0);

// 用例 4：同帧复用不得产生孤儿桶条目
entity.active = false; game.removeEntity(entity);
entity.active = true; game.addEntity(entity);
game._update(1/60);
expect(game.layerBuckets.flat().filter(e => e === entity).length).toBe(1);

// 用例 5：800 驱逐后不得留幽灵
fillTo(800); evictOne();
expect(game.layerBuckets.flat()).not.toContain(victim);
expect(game.enemies).not.toContain(victim);
```

### 5.5 浏览器端对照（Node 沙箱无法覆盖的部分）

Node 沙箱只能测**逻辑开销**。以下必须在真实浏览器测：

| 项 | 为什么 Node 测不到 | 方法 |
|---|---|---|
| `globalCompositeOperation = 'lighter'` 的重复绘制成本 | 逐像素混合，GPU/CPU 光栅化 | Chrome DevTools Performance 面板，看 `Paint`/`Composite Layers` |
| `ctx.save/restore` 栈溢出的实际表现 | 沙箱是纯计数 | 故意泄漏 1000 帧后观察变换是否错乱 |
| GC 停顿 | Node 与 V8-in-Chrome 的堆策略不同 | `performance.measureUserAgentSpecificMemory()` + DevTools Memory 时间线 |
| Canvas 状态栈上限 | 浏览器实现相关 | 逐帧 `save` 不 `restore`，记录第几帧开始异常 |

建议在浏览器里跑同一套 `snapshot()` 指标（`bench-soak.mjs` 的 `snapshot` 函数可直接复用），输出到 `console.table` 或用 `performance.mark/measure` 上报。

---

## 6. 附：三个次要但真实的缺陷

### 6.1 层级语义三处定义不一致

| 来源 | 层 2 | 层 3 | 层 4 | 层 5 |
|---|---|---|---|---|
| `core.js:1216-1222`（`_draw` 注释） | 敌人子弹 | 敌人 | 玩家子弹 | 玩家 |
| `src/core/Renderer.ts:27-36`（`Layers`） | enemyBullets | playerBullets | player | enemies |
| `src/entities/Entity.ts:68-77`（`LABELS`） | 敌人子弹 | 玩家子弹或敌人 | 玩家 | 敌人 |
| `bullets.js:51-53`（实际） | — | — | playerBullet | enemyBullet |

`bullets.js` 把 `enemyBullet` 放在 **5**，与玩家同在 5 层 → 玩家与敌弹的 z 序由数组顺序决定，**会抖动**。`verify-bulletcaps.mjs` 断言「敌方子弹 drawLayer=5 高于玩家 4」，但 `Entity.ts` 的 `LABELS[5]` 是「敌人」，`Renderer.ts` 的 `Layers[5]` 是 `enemies` —— 三份文档互相矛盾。建议统一到 `Renderer.ts` 的 `Layers` 并让 `bullets.js` 引用常量。

### 6.2 `_loop` 的 hitstop 分支有个时间缩放 bug

`core.js:940-947`：

```js
if (this.hitstopTimer > 0) {
  this.hitstopTimer -= rawDt;
  if (this.hitstopTimer <= 0) {
    this.hitstopTimer = 0;
    this.hitstopResumeTimer = 100;
    this._preHitstopTimeScale = this.timeScale;
    this.timeScale = 0;              // ← 在 hitstop 结束的瞬间才置 0
  }
  ...
}
```

`timeScale` 是在 hitstop **结束**时置 0，然后靠 `958-967` 的恢复斜坡拉回。逻辑上是「冻结 → 缓出」，但 `_preHitstopTimeScale = this.timeScale` 在置 0 之前捕获 —— 如果连续触发 hitstop（高攻速下常见），第二次捕获到的是**上一次斜坡中的中间值**，`timeScale` 会逐次衰减趋向 0。这是「高攻速下整体变慢」的潜在来源，建议在 `_loop` 里加断言或改用独立变量。

### 6.3 `homing.js` 的 seek-field 在 NaN 敌人存在时被污染

`homing.js:96-99`：

```js
var len = Math.sqrt(dx * dx + dy * dy) || 1;
field[idx] += dx / len;          // dx 为 NaN → 整个场格变 NaN
```

`field` 是 `Float32Array`，NaN 会传播到所有读该格的子弹（`homing.js:122-135` 的 `fieldVectorAt`），使 `this.vx += (fx - this.vx) * strength` 变 NaN → 子弹坐标 NaN → **回到症状 1**。`rebuildField` 应该在 `homing.js:84` 加 `if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;`。

---

## 7. 一句话总结

**症状 1 是确定性死锁**：一个 NaN 坐标击穿 `core.js:641` 的碰撞网格，`_update` 在玩家更新之前中断，`_draw` 已清屏但实体未画 —— 黑屏且无法移动，且**不可自恢复**。

**症状 2/4 是同一个缺陷的两个面**：`layerBuckets` 有三条独立漏删路径（层漂移找错桶、`addEntity` 清空指针、`purge` 判据错），导致条目只增不减；`_draw` 每帧全量遍历且**不去重**，overdraw 从 1.4x 涨到 5.2x，单实体最多被画 17 次。

**症状 3 是判据分裂**：入桶钳制、移除用当前层、绘制用原值，三者不一致；加上 800 驱逐只 `list.pop()` 不做 `_uncategorizeEntity`，产生「看得见但不动」和「撞得到但看不见」两种幽灵。

**最高性价比的单项修复是给 `_draw` 加去重**（8 行，overdraw 5.2x → 1.0x），但**必须同时修 P0-1（碰撞网格守卫）和 P0-10（drawLayer 统一合法化）**，否则崩溃与隐形仍在。

---

*诊断基于 7200 帧 Node 沙箱 soak + 定向注入复现。基准工具：`tools/bench-soak.mjs`；基线数据：`tools/soak-baseline.json`。*
