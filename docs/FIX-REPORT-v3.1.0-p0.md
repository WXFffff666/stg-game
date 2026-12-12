# 修复报告 — 黑屏 / 幽灵实体 / 长局退化（v3.0.1 → v3.1.0-p0）

> 仓库：`D:\Works\stg-game`　｜　编译日期：2026-12-12
> 本文所有数字均为真实浏览器实测（Chrome headless，`npm run preview`，CDP 门禁），非估算。

---

## 0. 一句话结论

你报的四个症状是**同一组机械缺陷**的四种表现，全部集中在 `src/legacy/core.js` 的实体注册表：

| 症状 | 根因 | 状态 |
|---|---|---|
| 黑屏且无法移动 | 碰撞网格对 `NaN` 无守卫 → 抛错点在实体更新循环**之前** → `player.update()` 一次不执行 | ✅ 已修 |
| 子弹/粒子痕迹不回收、越跑越脏 | `layerBuckets` 移除时重读 `drawLayer`（池复用会改写它）→ 查错桶 → `indexOf` 返回 -1 → 条目永不摘除 | ✅ 已修 |
| 隐形敌人 | 层号判定在入桶/摘除/绘制三处各写一套，`drawLayer=8\|-1\|'4'` 会静默隐形 | ✅ 已修 |
| 开销随局时长单调增长 | 桶孤儿被当活实体每帧绘制（overdraw 最高 5.2×）+ 池被抽干后反复新建对象 | ✅ 已修 |

外加一个**此前无人发现、但更致命**的问题：上限检查在"入队时"做，"落地时"不校验，同帧批量注入会突发溢出（实测敌弹 161 > 上限 150、敌人 940 vs 80）。

---

## 1. 修复前后实测对比

### 1.1 桶一致性（`tools/verify-buckets-cdp.mjs`）

| 指标 | 修复前 | 修复后 | 健康值 |
|---|---|---|---|
| 孤儿条目（bucket 有、entities 无） | **20 → 141**（不同负载） | **0** | 0 |
| 重复条目（同一实体多次 push） | **147 → 358** | **0** | 0 |
| `_layerIdx` 错位 | **156 → 399** | **0** | 0 |
| 桶条目/实体 | **2.2× → 3.76×** | **0.97×** | ≤ 1.5× |
| 单实体最多被绘制次数 | **17** | **1** | 1 |

### 1.2 长局 soak（`tools/verify-soak-cdp.mjs --seconds 60`）

| 指标 | 修复前 | 修复后 | 阈值 |
|---|---|---|---|
| 堆斜率 | 1.35 MB/min | **1.46 MB/min** | ≤ 8 |
| 峰值实体 | 422 | 419 | ≤ 800 |
| 敌方子弹峰值 | **179（越界）** | **150（= 上限）** | ≤ 150 |
| 子弹池空闲数 | **从 286 掉到 0** | **353（稳定）** | 不枯竭 |
| idle 期临时修正收敛 | 4→4→5（未收敛） | **恒为 0** | 0 |
| 中位帧率 | 303 FPS | 233~286 FPS（同屏上限更高时） | ≥ 30 |

### 1.3 黑屏（`tools/verify-blackscreen-cdp.mjs`）

修复前后实况均 PASS（说明常态下不黑），但**注入故障后的行为完全不同**：

| 场景 | 修复前 | 修复后 |
|---|---|---|
| 注入 1 个 `x=NaN` 敌人 | 5/5 帧抛错，玩家坐标 300→300 纹丝不动（永久冻结） | 该实体被拦在入场前，游戏继续 |
| 注入 1 个绘制必抛错的实体 | 3/9 采样格纯黑，异常冒到帧级被 warn 吞掉，**其余实体全部停画** | 只该实体被隔离停用，其余照常绘制，画面暗格 0 |
| 连续 30 帧系统级故障 | 永久黑屏不可恢复 | 画布状态灾难恢复 + 世界重建，游戏可继续 |

### 1.4 门禁体系

| 项 | 修复前 | 修复后 |
|---|---|---|
| `npm run verify` 段数 | 39 段 + `verify:weapons` = 40 | **43 段 + weapons = 44** |
| 长期红脚本 | **4 个**（且其中 2 个互斥） | **0 个** |
| 真机门禁 | 1 个（`smoke-cdp`，抓不到黑屏） | **4 个**（smoke / buckets / blackscreen / soak） |

---

## 2. 逐项修复说明

### 2.1 碰撞网格 NaN 守卫（黑屏根因）

**文件**：`src/legacy/core.js`

```js
// 新增唯一入口
_cellIndex(x, y) {
  if (!isFinite(x) || !isFinite(y)) return -1;   // NaN / Infinity 直接判死
  let col = Math.floor(x / this.gridCellW);
  let row = Math.floor(y / this.gridCellH);
  if (!isFinite(col) || !isFinite(row)) return -1;
  ...钳制...
  return row * this.gridCols + col;
}
```

`_buildCollisionGrid` 的三段（敌人 / 玩家子弹 / 敌方子弹 / 重力井）全部改用 `_cellIndex()`，返回 -1 就跳过。

**为什么这是黑屏的真正原因**：原代码 `Math.floor(NaN/37.5) = NaN`，而 `NaN < 0` 与 `NaN >= 16` **都是 false**，两道钳制全部放行 → `collisionGrid[NaN]` 是 `undefined` → `.push()` 抛 TypeError。抛错点在 `_buildCollisionGrid`，它在实体更新循环（`for (let i = this.entities.length - 1; ...)`）**之前**执行，所以：

1. `player.update()` 一次都不调用 → 指针能动、飞机不动
2. `_loop` 的 `try/catch` 把异常吞成 `console.warn` → 循环"活着"
3. 每帧都死在同一行 → **不可自恢复**

同时 `_getNearbyInRadius` 与 `_getNearbyForEntity` 也补了坐标守卫（它们同样会 `grid[NaN]` 崩）。

### 2.2 桶孤儿 / 重复 / 索引错位（痕迹不回收 + 幽灵实体 + 越跑越慢）

**根因**（原 `core.js:450-453`）：

```js
// drawLayer 在生成时即固定,因此桶索引稳定。   ← 这个假设是错的
const layer = entity.drawLayer || 0;           // 移除时重读，不是入桶时的值
```

`drawLayer` **不是**固定的，有三条改写路径：

1. **池复用改写**：`particles.js:80` 构造器每次都按新 config 重设 `drawLayer`
2. **入桶后改写**：`particles.js:984` 的 `weaponTrail`，`case 'laser'` 时从 1 改 4
3. **子粒子继承**：`bullets.js:760` 拖尾粒子 `p.drawLayer = this.drawLayer`

于是摘除时拿"当前 drawLayer"去查桶 → 查到错的桶 → `indexOf` 返回 -1 → **条目永远留在原桶**。孤儿被 `_draw` 当活实体绘制（这就是"画面出现不该有的东西"），且永不释放引用（这就是"越跑越慢"）。

**修复**：入桶时快照层号，摘除只用快照。

```js
// 入桶
entity._layerIdx = bucket.length - 1;
entity._layerBucket = layer;          // ← 快照

// 摘除（唯一入口 _detachFromBucket）
let layer = entity._layerBucket;      // ← 用快照，不读当前 drawLayer
...快照层查不到时全域扫一遍兜底...
entity._layerIdx = null;
entity._layerBucket = null;
```

`_purgeCategoryArrays` 的桶清理从"原地压缩"改为**按实体去重 + 重建索引**，并清空被丢弃条目的反向指针。

### 2.3 层号三处分裂（隐形敌人）

**修复**：新增唯一合法化函数，入桶 / 摘除 / 绘制三处共用。

```js
_normalizeLayer(layer) {
  var n = typeof layer === 'number' ? layer : Number(layer);
  if (!isFinite(n)) return 0;    // NaN / Infinity / undefined / 非数字串
  n = n | 0;                     // 截断小数: 4.9 -> 4
  if (n < 0) return 0;
  if (n > 7) return 7;
  return n;
}
```

绘制侧原本用 `(entity.drawLayer || 0) === layer` 比对原值，现在用 `_normalizeLayer(entity.drawLayer) !== layer`。

### 2.4 单一出口 `_removeFromWorld`（消除幽灵实体）

原来"实体离开世界"有 **5 条路径**，每条各写一遍摘除逻辑，共 15 个失效点。最典型的是 `addEntity` 里 800 上限驱逐：

```js
// 原代码：只 list.pop()，不做 _uncategorizeEntity
list.pop();
// → 实体离开更新循环，但仍留在 enemies/particles 与 layerBuckets 中
// → 撞得到、打不死、不动，且被 _draw 当活实体每帧绘制
```

**修复**：统一到 `_removeFromWorld(entity)`，覆盖 entities 数组 / 分类数组 / 绘制层桶三处，幂等。所有路径（`pendingRemove` flush、`_update` 的 inactive 清理、`addEntity` 的重复添加、上限驱逐）全部改走它。驱逐时还会 `active = false` 并计数。

`addEntity` 开头也改为"先摘干净再重置指针"——顺序反了就会失去定位依据，这是同一个孤儿问题的另一个入口。

### 2.5 上限"落地不校验"导致突发溢出

```js
// 原代码：只在入队时检查
if (cat === 'enemyBullet' && this.enemyBullets.length >= enemyCap) { reject(); return; }
...
this.pendingAdd.push(entity);   // 同帧 100 次调用，每次看到的都是旧长度

// 落地时（_update 的 flush）
for (const entity of this.pendingAdd) { this.entities.push(entity); ... }  // 无校验
```

实测敌弹 161 > 上限 150、敌人 940 vs 80 上限（11.8×）。

**修复**：`flush pendingAdd` 时按类别实时计数二次校验。同时新增 `_rejectEntity(entity, cat)`——**拒绝必须等于回池**。

这里踩过一个坑值得记下来：我第一版把 `entity.active = false` 放在调用 `_deactivate()` 之前，而 `Bullet._deactivate()` 开头是 `if (!this.active) return;` —— 回池整个被跳过。结果 soak 显示子弹池空闲数从 286 一路掉到 0，每次发射都要新建对象。修好后回到 353 稳定。

### 2.6 绘制异常单实体隔离（黑屏免疫）

```js
for (let layer = 0; layer <= 7; layer++) {
  const bucket = this.layerBuckets[layer];
  for (let bi = 0; bi < bucket.length; bi++) {
    const entity = bucket[bi];
    if (!entity || !entity.active || !entity.draw) continue;
    if (this._normalizeLayer(entity.drawLayer) !== layer) continue;
    if (seen.has(entity)) continue;            // 去重
    seen.add(entity);
    try {
      entity.draw(ctx);
    } catch (err) {
      this._quarantineEntity(entity, err, 'draw');
      // 画布状态拉回基准，避免后续实体画在错变换上
      ctx.setTransform(baseT.a, ...); ctx.globalAlpha = 1; ...
    }
  }
}
```

关键点：**一帧内同一实体只画一次**（`seen` Set 复用，不逐帧分配）。修复前单实体单帧最多被画 17 次。

`_quarantineEntity` 会停用 + 摘除 + 计数，并在异常持续时把告警**升级为 `console.error`**——这样 CDP 门禁能看见（历史上全被 `console.warn` 吞掉，这就是黑屏能上线的原因）。

### 2.7 帧级自愈（不再永久冻结）

实体级异常被隔离后，还能冒到帧级的都是系统级故障。现在：

- 连续 3 帧失败 → `console.warn`
- 第 4 帧 → `console.error`（门禁可见）
- 连续 30 帧 → `_recoverFromFrameFailure()`：画布变换/绘制属性灾难恢复 + 清空世界重建，并触发可选回调 `onFrameRecovered(phase)`

宁可清空世界，也比整局卡死强。

---

## 3. 四个长期红脚本的处理

`npm run verify` 里 39 段有 4 个脚本长期红，性质各不相同。**不先处理它们，任何"全绿"都是假的**。

| 脚本 | 原失败 | 根因 | 处理 |
|---|---|---|---|
| `verify-stat-modifiers` | 5 项 | **测试过时**：`applyStatModifiers` 现在只置 `_recalcDirty`，重算推迟到帧末 `flushRecalc()`（`main.js:3112` 每帧调用）。脚本仍按同步语义断言 | 补 `settle(p)` helper + 新增一条"apply 只置脏位、flush 才重算"的语义契约断言 |
| `verify-ui-b11` | 3 项 | **与 `verify-shop-afford` 直接互斥**：本脚本要求保留 `inflated` 常驻标红，后者要求已删除（T9 配色规范改的） | 以现行实现为准，改为校验"已移除 inflated + 买不起走 flash-red 爆红反馈"，两条脚本语义现在一致 |
| `verify-w3-32` | 1 项 | **真实缺陷**：`ext_nen_hiveMother`（孵化母巢）与 `boss_hiveMother` 同名"虫巢母体"；`ext_nen_masterSummoner` 与 `summoner` 同名"召唤师"。HUD/击杀提示里玩家分不清 | 扩展敌人改名：虫巢母体→**孵化母巢**，召唤师→**唤灵师** |
| `verify-w5-47` | 抛异常 | **测试过时**：`StorageManager.saveGame/loadGame` 在 commit `613a899`「清理死代码(saveGame/playShoot)」中已删除 | 按现行 API 重写：CRC32 向量 / LeaderboardManager 写读+三重防护（版本/编码/校验和）/ 篡改拒绝 / 同名取高分 / 降序裁剪 / UpgradeManager 往返+不下溢 / clearSave·hasSave 闭环 / localStorage 抛错时降级不抛异常 |

四个脚本现已全部纳入 `npm run verify` 主链（39 → **43 段**，加 `verify:weapons` 共 44 个）。

---

## 4. 现在的门禁怎么用

```powershell
# 静态逻辑门禁（44 个脚本，约 8s）
npm run verify && npm run verify:weapons

# 真机门禁（必须先把 dist 跑起来）
npm run build
npm run preview                 # 另一终端保持运行，记下端口
npm run verify:browser -- http://localhost:4173/
```

四个真机门禁的分工：

| 门禁 | 锁什么 | 自检 | 当前 |
|---|---|---|---|
| `smoke-cdp` | 九个界面能渲染、无未捕获异常 | — | PASS |
| `verify-buckets-cdp` | 桶三不变量：无孤儿 / 无重复 / 索引自洽 / 膨胀 ≤1.5× / 敌机层语义 | 注入 5 重复 + 3 孤儿要求检出 | PASS |
| `verify-blackscreen-cdp` | 像素九宫格 + 被吞掉的 draw 错误双通道 | 注入绘制故障要求报警 | PASS |
| `verify-soak-cdp` | post-GC 堆斜率 / 实体与池曲线 / 上限越界 / 临时修正收敛 / 帧率 | — | PASS |

**为什么必须像素 + 钩子双通道**：`core.js` 把 `_draw()`/`_update()` 异常吞成 `console.warn`，而 CDP 的 `Runtime.exceptionThrown` 与 `Log` 的 `error` 级都看不到 warn。实测注入一次背景绘制失败后：画布 3/9 格纯黑、吞掉 342 次 warn，但 `exceptionThrown=0`、error 日志=0 —— **旧冒烟判 PASS**。这就是黑屏能上线的机制。

---

## 5. 已知未做（下一阶段）

| 项 | 说明 |
|---|---|
| legacy 双轨拆除 | `src/legacy/` 仍 21 个 JS 文件约 5.5 万行承担实际逻辑；`src/core/{GameLoop,Renderer,EventBus}` 等 20 个 TS 文件（6592 行，占新层 68%）**一行都没接上运行时**。方案见 `docs/ARCHITECTURE-v4.md` |
| 单 chunk 1312 KB | 首帧要先解析 5.5 万行才显示菜单。CF 文件数/单文件限额不是瓶颈，**这是**。目标按环拆 6 个 chunk、首帧 ≤180 KB gzip、超预算构建失败 |
| `_modifiers` 语义 | 临时修正已收敛（实测恒 0），但 `skills.js:10931` 注释承认"天赋重置不撤销已生效修正"。需要 tagging 全链路 |
| 难度曲线 | 12 个独立旋钮乘在 5 个文件里，需收成 1 个函数 |

---

## 6. 改了哪些文件

```
src/legacy/core.js                     ← 主要修复（+约 320 行，含 6 个新增私有方法）
src/engine/mass-content-ext.ts          ← 2 处敌人改名
tools/verify-stat-modifiers.mjs         ← 适配异步重算语义
tools/verify-ui-b11.mjs                 ← 解除与 shop-afford 的互斥
tools/verify-w5-47.mjs                  ← 按现行存档 API 重写
tools/verify-soak-cdp.mjs               ← 断言口径修正（临时修正而非全部修正）
package.json                            ← verify 链 39→43 段，新增 verify:corpus
```

未改动任何玩法数值、渲染风格或 UI 布局。
