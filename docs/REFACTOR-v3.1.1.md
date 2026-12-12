# 双轨拆除首批 + 多场景交互（v3.1.1）

> 仓库：`D:\Works\stg-game`　｜　日期：2026-12-12
> 所有数字为真实浏览器实测（Chrome headless + CDP），非估算。

---

## 0. 本轮做了什么

上一轮（v3.1.0）解决了四类运行时缺陷并做了难度曲线/首帧/手感，但遗留两块明确未做：

| 遗留项 | 本轮状态 |
|---|---|
| legacy 双轨拆除（2 万行 JS 承担实际逻辑，新层 68% TS 一行没接上运行时） | **已开刀**：首批 2 个叶子模块迁到 TS 并接入，双向门禁锁死"迁移=行为不变" |
| 多场景交互（`SCENES.LEVEL_UP`/`LEADERBOARD` 有 0 次 `setScene` 使用，靠旁路布尔撑着） | **已完成**：SceneStack + 6 个 Arena 场景，真机验证旁路布尔降为投影 |

---

## 1. legacy 双轨拆除：首批迁移

### 1.1 为什么只迁 2 个，而不是全迁

先做了一次耦合度盘点（`window.*` 引用数 + 全局数）：

| 模块 | 行数 | window 引用 | 全局数 | 判断 |
|---|---|---|---|---|
| skills.js | 11526 | 602 | 23 | 深耦合，最后做 |
| enemies.js | 8859 | 230 | 19 | 深耦合 |
| ui.js | 5188 | 165 | 26 | 深耦合（DOM 密集） |
| main.js | 4390 | 379 | 62 | 最深耦合（62 个全局） |
| **faction-talents.js** | 3622 | **2** | **1** | 纯数据，可早迁 |
| **codex.js** | 126 | 15 | 3 | **叶子逻辑，零每帧调用** |
| **upgrade-track.js** | 125 | 6 | 5 | **叶子逻辑，零每帧调用** |
| faction-weapon-mods.js | 142 | 1 | 1 | 纯数据，可早迁 |

迁移门槛定得很硬：**零每帧调用 + 无 canvas 交互 + 不产生实体**。这批只有 `codex` 与 `upgrade-track` 完全满足。

为什么不全迁：直接把 5.5 万行搬进 TS 目录，等于把类型检查当装饰 —— 深耦合模块里的 `window.X` 会全变成 `any`，只是换了扩展名。先迁移叶子、建立**迁移契约 + 门禁模式**，再把模式套到深耦合模块上，才是可控的路径。

### 1.2 迁移的两个模块

**`src/legacy/codex.js` → `src/data/codex.ts`**

- 从静态类改为「可注入依赖的实例 + 全局单例」，因为原实现的 `localStorage` / `ui.showToast` 全取自全局，无法测
- 保留 `CodexProgressManager` 静态式调用面（12 处 legacy 调用点零改动）
- 新增 `counts()`（UI 需要但原先没有）

**`src/legacy/upgrade-track.js` → `src/data/upgrade-track.ts`**

- 从 `var UpgradeTrack = {...}` 对象字面量改为 class 实例，字段真正私有
- 新增 `snapshot()`（门禁与 UI 只读快照）
- `_milestoneBonus()` / `_displayName()` 把散落 3 处的 `GAME_CONFIG` 读取收成 2 个方法

**边界文件 `src/data/legacy-bridge.ts`**：集中声明 legacy 全局的类型（全部 optional，因为加载顺序决定它们可能暂时不存在）。没有它，每个调用点都要 `(window as any)`，类型检查形同虚设。

### 1.3 迁移的合法性靠门禁保证

新增 `tools/verify-codex-upgrade.mjs` — **40+ 条行为断言**，不测实现细节，只测对外可观察行为：

- Codex：首次/重复 discover 返回值、分类隔离、存储损坏回落、无存储不崩、toast 只在首次、名字解析优先级、`discoveredAt` 用注入时钟、空 id 拒绝
- UpgradeTrack：逐级 increment、只在 3/5/8 触发里程碑、加成写入 `weaponSlots`、显示名解析、融合就绪判定、reset 清空、snapshot 结构

`tools/verify-migration.mjs` 升级为**双向断言**：

- 已迁移模块必须存在于新路径
- **旧文件必须已删除**（双份实现会发散）
- `runtime.ts` 必须从 `src/data/` 导入并把全局挂回 `window`
- 新增顺序契约：`config.js` 必须排在 `core.js` 之前

### 1.4 迁移踩到的真实坑

两个校验脚本原先读 `src/legacy/upgrade-track.js` 的源码文本做正则断言。文件迁走后它们会直接 ENOENT。修法不是删断言，而是：

- `verify-w2-25-26.mjs`：改用**真实 TS 编译器转译 + 迷你 CommonJS 加载**（与构建产物一致），仍执行真实的 `_checkMilestone` 并断言 toast 文案
- `verify-weapon-special.mjs`：改读 TS 源，正则适配新写法

---

## 2. 多场景交互：SceneStack + Arena

### 2.1 问题的真实形态

`SCENES` 里定义了 6 个场景，但 `LEVEL_UP` 和 `LEADERBOARD` **从未被 `setScene` 使用**。升级界面和商店是靠这些撑着的：

```
window._isLevelingUp     ← 被 main.js 5 处输入守卫 + skills.js 5 处流程控制读取
window._isWaveShopOpen   ← 同上
```

后果不是"代码难看"，而是三个具体故障模式：

1. **无法回答"现在在哪个界面"**：多个布尔可以同时为真
2. **暂停判定散落**：`pauseShow = game.isPaused && scene===gameplay && !_isLevelingUp && !_isWaveShopOpen` —— 加一个界面就要再插一个布尔
3. **无守卫**：可以从结算界面直接跳进战斗，残局实体不会被清

### 2.2 方案：栈 + 声明 + 投影

`src/data/scene-stack.ts`：

```ts
class SceneStack {
  enter(id)   // overlay → 压栈；非 overlay → 重置整栈
  back()      // 弹栈顶覆盖层；栈底不可弹
  get paused  // 栈中任意场景要求暂停即暂停
  canEnter()  // 查询转换合法性
  syncFromLegacy()   // 单向吸收 game.scene
  projectToLegacy()  // 把旁路布尔降级为投影
}
```

三个关键设计：

**① 每个场景声明自己的语义**（`SCENE_SPECS`）：是否暂停、是否覆盖层、对应 DOM 根、显示名。新增界面只加一条声明，不改任何调用方。

**② 转换表是权威**（`SCENE_TRANSITIONS`）：明确拒绝的典型错误写在表里 ——

- `gameplay → menu`（不能一局静默消失，必须经 pause 或 gameOver）
- `gameOver → gameplay`（必须先回 menu 重建状态）
- `levelUp → gameOver`（结算前必须先回战斗）

非法转换被拒绝并**记录原因**，门禁断言 `rejections` 为空。

**③ 旁路布尔降为投影**：`projectToLegacy()` 由 SceneStack 单向写入 `_isLevelingUp` / `_isWaveShopOpen`。它们从"独立状态"变成"视图"，结构上不可能同时为真。

刻意**没做**的事：没有替换 `game.setScene()`（200+ 处调用）。改法是在 `skills.js` 的 4 处升级出口收敛成 `_exitLevelUpScene()` 单出口，`main.js` 的商店开/关各一处接 `enter`/`back`，其余保持不动。风险最小、收益完整。

### 2.3 Arena：局内多场景

`enemies.js` 里已有一个 `EventManager`（四类硬编码事件随机触发）。问题不是"没有事件"，而是：

- 事件池硬编码，加一类要改 `enemies.js`
- 间隔 `120-240s` 纯随机，节奏不可控（可能连出两个，也可能 10 分钟没有）
- 所有事件都在同一块画布上叠加，**没有"换场景"**

`src/data/arena.ts` 用纯函数替代：

| Arena | 改变的玩法维度 |
|---|---|
| 🌌 星云漂流 | 敌人变软、经验×2 → 攒 build 的喘息窗 |
| ☄️ 碎石带 | 敌人更硬更密、掉落×1.6 → 逼走位与清场效率 |
| ⚡ 离子风暴 | 敌弹速×1.55 → 逼拉开距离 |
| 🕳️ 引力井 | 时间×0.78 + 敌人变肉 → 逼打持久 |
| 💎 打捞场 | 掉落×2.2 但敌人×1.8 → 风险/收益选择 |
| 🌑 灯火管制 | 时间×1.22 + 受伤×2 → 高压纯技术段 |

每个都带 `backgroundTint`，所以"换场景"是可见的，不只是一个 buff。

节奏：首次 90s，冷却 150s 起随时间收敛到 65s，同一事件 240s 内不重复，按 `minElapsedMs` 渐进入池（0/60/120/180/240/300 秒）。

### 2.4 Arena 踩到的时序坑

门禁抓到：首次触发发生在 `89900ms`，而 `firstDelayMs` 是 `90000ms` —— **提前了一整帧**。

根因是先扣 `dt` 再判断：

```js
state.cooldownMs = Math.max(0, state.cooldownMs - dt);
if (state.cooldownMs > 0) return ...;   // 0 已经过期了
```

当 `dt` 跨越零点时，触发时刻早于真正到期。修法是先算 `nextCooldown`，只有 `> 0` 才写回并返回，否则把冷却推到 0 且在本帧触发。

修完后的断言：

```
OK: 触发帧累计时间 ≥ firstDelayMs（90000 ≥ 90000）
OK: 触发不晚于 firstDelayMs + 一帧（偏差 0ms < 100ms）
```

---

## 3. 门禁体系

| | v3.1.0 | v3.1.1 |
|---|---|---|
| 静态门禁 | 46 个 | **49 个** |
| 真机门禁 | 5 个 | **6 个** |
| 长期红 | 0 | **0** |

新增：

| 门禁 | 类型 | 覆盖率 |
|---|---|---|
| `verify-codex-upgrade.mjs` | 纯函数 | 40+ 条：两个迁移模块的行为契约 |
| `verify-scene-stack.mjs` | 纯函数 | 30+ 条：栈语义、转换表、互斥投影、可达性 |
| `verify-scene-stack-cdp.mjs` | 真机 | 升级/商店真实流程 + 互斥 + 无非法转换 |
| `verify-arena.mjs` | 纯函数 | 30+ 条：节奏时序、权重分布、渐进入池、纯函数性 |

`verify-arena` 有一条断言值得单独说：**"每个 Arena 至少改变一个玩法维度且有场景色调"**。它防的是"加了一堆事件但全是纯数值装饰"——那是内容膨胀而非玩法扩展。

---

## 4. 回路执行记录

按你的要求，两轮完整回路：

### 回路一（v3.1.0 收尾验证）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | 成功 |
| `npm run verify`（46 个） | exit 0 |
| `npm run verify:weapons` | exit 0 |
| smoke / buckets / blackscreen / frenzy / soak | 5/5 PASS |

### 回路二（本轮扩展后）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | 成功 |
| `npm run verify`（49 个） | exit 0 |
| `npm run verify:weapons` | exit 0 |
| smoke / buckets / blackscreen / frenzy / scene-stack / soak | **6/6 PASS** |
| bundle budget | 入口 3.4 KB / 总 347.9 KB ≤ 420 KB |

两轮之间没有出现回归。

---

## 5. 下一阶段

| 项 | 说明 | 前置条件 |
|---|---|---|
| 第二批迁移：`faction-weapon-mods` / `faction-talents` | 都是纯数据（window 引用 1-2 个），按本轮模式可平迁 | 无 |
| 深耦合模块迁移：`bullets` / `weapons` / `player` | window 引用 11-41，仍可控 | 先建立实体句柄契约（ARCHITECTURE-v4 §3.1） |
| `skills` / `enemies` / `main` | 最深耦合（379-602 处 window） | 必须先完成实体与内容注册表重构 |
| runtime chunk 按环再拆 | 现 313 KB gzip 在菜单后加载 | legacy 全面 TS 化后，`window` 顺序契约才可解 |
| Arena 视觉接线 | 目前只接了 hp/xp 倍率与播报 | 需渲染层读 `backgroundTint` |
