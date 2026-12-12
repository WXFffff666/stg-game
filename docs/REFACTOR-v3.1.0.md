# 重构与玩法扩展报告（v3.1.0）

> 仓库：`D:\Works\stg-game`　｜　日期：2026-12-12
> 所有数字为真实浏览器实测（Chrome headless + CDP），非估算。

---

## 0. 一句话总结

你报的四个问题（黑屏卡死 / 痕迹不回收 / 隐形敌人 / 越跑越慢）是**同一组机械缺陷**，已全部修复并有门禁锁死；随后完成了三件结构性工作：**难度曲线收成单一事实源**、**入口 chunk 从 1327 KB 降到 8 KB**、**杀潮手感层落地**；另外补齐了 **22 个扩展敌人的专属轮廓**。

| 维度 | 修复前 | 现在 |
|---|---|---|
| 黑屏（注入故障） | 3/9 格纯黑，其余实体全停画，不可恢复 | 只该实体隔离，画面正常，连续故障自愈重建 |
| 桶孤儿 / 重复 / 索引错位 | 20 / 147 / 156 | **0 / 0 / 0** |
| overdraw（单实体单帧绘制次数） | 最多 17 次（5.2×） | **1 次（1.0×）** |
| 敌弹峰值 | 179（越界，上限 150） | **150（= 上限）** |
| 子弹池空闲 | 从 286 掉到 **0**（抽干） | **稳定 353** |
| 入口 chunk | 1327 KB / gzip 315 KB | **8.2 KB / gzip 3.4 KB** |
| 可执行门禁 | 40 个，其中 4 个长期红 | **46 个，0 红** + 4 个真机门禁 |
| 扩展敌人轮廓 | 22 个共用 1 个 `default` 分支 | **22 个专属矢量轮廓** |
| 难度曲线 | 12 旋钮乘在 5 个文件 + 3 段内联 if-else | **1 个纯函数，29 条断言锁死** |
| 割草手感 | 无（只有连击分数倍率） | **杀潮层：射速最多 +45% + 击杀爆裂** |

---

## 1. 四个症状的根因与修复（已在上一轮交付，此处仅索引）

详细逐行分析见 [FIX-REPORT-v3.1.0-p0.md](FIX-REPORT-v3.1.0-p0.md)。摘要：

| 症状 | 根因 | 修复 |
|---|---|---|
| 黑屏且无法移动 | `Math.floor(NaN)` 使碰撞网格两道钳制全放行 → `grid[NaN]` 抛错；抛错点在实体更新循环**之前** → `player.update()` 一次不执行；`try/catch` 吞成 warn → 每帧死在同一处 | `_cellIndex()` 单一折算入口，非有限坐标直接跳过 |
| 痕迹不回收 | 摘除时重读 `drawLayer`（池复用会改写它）→ 查错桶 → `indexOf` = -1 → 条目永不摘除 | 入桶快照 `_layerBucket`，摘除只用快照 |
| 隐形敌人 | 层号判定在入桶/摘除/绘制三处各写一套 | `_normalizeLayer()` 三处共用 |
| 越跑越慢 | 桶孤儿被当活实体每帧绘制 + 800 上限驱逐只 `list.pop()` → 幽灵实体 | 统一 `_removeFromWorld()` 单一出口 |

---

## 2. 难度曲线：12 个旋钮收成 1 个纯函数

### 2.1 问题

难度被乘在 5 个地方：

```
config DIFFICULTY_INTERVAL / MAX_DIFFICULTY / LATE_DIFFICULTY_SCALE …
BALANCE  EARLY_PHASE_END / EARLY_HP_MULTIPLIER / MID_PHASE_END / BOSS_* …
main.js  3 段 if-else（前/中/后期）
main.js  无尽 30 波缩放 + 50 波追加
main.js  Boss 递增
```

结果：**无法回答"第 20 分钟该有多难"**，也无法测试 —— 只能靠玩。

### 2.2 方案

新增 `src/data/difficulty.ts`，把整局难度收成一个纯函数：

```ts
computeDifficulty({ gameTimeMs, score, waveNumber, bossKills }) → {
  difficulty, hpMultiplier, xpMultiplier, dropMultiplier, bossHpMultiplier, phase
}
```

- 无副作用、无 DOM、无 `Math.random` → 可单测、可回归快照
- 四个相位：`warmup`（0-5min）/ `standard`（5-15）/ `hardening`（15-30）/ `endless`（30 波+）
- 与旧实现**数值等价**（门禁逐条比对），所以已发布的平衡手感不变
- `main.js` 只留一行调用；纯函数未注入时保留旧内联逻辑作回退，避免整局卡在难度 0

### 2.3 门禁

`tools/verify-difficulty.mjs` — 29 条断言，覆盖：

- 相位边界（`earlyPhaseEnd-1` 仍是 warmup，`earlyPhaseEnd` 进入 standard）
- 与旧实现等价（warmup 难度 = base-1、HP×0.8、XP×1.2、掉落×1.5）
- 单调性（0→60 分钟难度不降）
- 有界性（难度 ≤120、HP ≤6、Boss ≤5.0，含 1e12 极值输入）
- 非法输入不产生 NaN
- BALANCE 覆盖生效、缺字段保留默认

---

## 3. 首帧成本：入口 chunk 1327 KB → 8 KB

### 3.1 真正的瓶颈不是 Cloudflare

CF Pages 限额是 20000 文件 / 单文件 25 MiB。产物只有 14 个文件、最大 1.3 MB —— **远未触及**。

真瓶颈是：**浏览器必须先下载并解析整个 1.3 MB，才看得到菜单**。而 Vite 的「chunk > 500 kB」警告连续 6 个版本没人管。

### 3.2 方案与约束

legacy 模块之间靠 `window` 全局按**严格顺序**初始化（`config` 必须最先，它设置 `window.GAME_CONFIG`）。所以：

- ❌ 不能按模块名 `manualChunks` 拆 —— 初始化顺序会失效（`GAME_CONFIG undefined`）
- ✅ 把**整串** legacy 初始化搬进 `src/app/runtime.ts` 这一个 chunk，由 `main.ts` 动态 `import()`

```
dist/assets/index-*.js      8.2 KB   ← 加载屏 + 设备检测 + 错误处理
dist/assets/runtime-*.js  1323.3 KB  ← 游戏体（并行拉取）
dist/assets/index-*.css     79.7 KB
```

启动失败时不再白屏：`.catch` 会隐藏加载屏、显示错误屏并提示"资源加载失败，请刷新重试"。

### 3.3 门禁

`tools/verify-bundle-budget.mjs` — **超预算构建失败**（不是警告，警告被无视过 6 个版本）：

| 项 | 预算 | 当前 |
|---|---|---|
| 入口 chunk gzip | ≤ 30 KB | **3.4 KB** |
| 单 chunk gzip | ≤ 400 KB | 313.3 KB |
| CSS gzip | ≤ 40 KB | 14.2 KB |
| 总 gzip | ≤ 420 KB | 345.0 KB |

附带锁定：无文件触及 CF 25 MiB 单文件上限。

同时更新 `verify-migration.mjs`：断言目标从 `main.ts` 改为 `runtime.ts`，并新增**顺序契约断言**（`config.js` 必须排在 `core.js` 之前）。

---

## 4. 杀潮（Frenzy）—— 割草手感层

### 4.1 设计取舍

要把游戏做成「纯割草爽玩但保留难度」，关键在于：**爽感应该来自节奏，而不是来自数值**。

所以杀潮只做两件事：

1. **射速过载窗口**：连续击杀把蓄能推高，射速最多 +45%
2. **击杀爆裂**：进入 hot/blazing 后，击杀会把伤害溅到周围（半径最多 70px，伤害为目标最大生命的 18%）

绝对上限刻意压得很低 —— 它**放大已有 build，不替代 build**。这样难度曲线仍然有效，不会变成无脑爽。

用「衰减」而非「计分」来约束：

- 击杀后 1.6 秒宽限期内不衰减（避免杀完立刻掉档的手感断裂）
- 之后每秒掉 9 点，断手后压力自然回到基线
- 三档阈值：warm 24% / hot 52% / blazing 80%

### 4.2 实现

- `src/data/frenzy.ts` — 纯函数（`applyKill` / `tickFrenzy`），不修改入参
- `src/engine/bootstrap.ts` — 单向注入 `window.frenzy`，接口刻意做窄（`onKill`/`tick`/`getState`/`fireRateMul`/`blast`/`reset`）
- `src/legacy/main.js` — 击杀处 `onKill`，每帧 `tick`；爆裂用**独立半径查询 buffer**（`_frenzyBlastBuf`），因为 `handleEnemyKilled` 可能在 `_enemyNearbyBuf` 仍在遍历时被调用
- `src/legacy/weapons.js` — 有效射速 `/= fireRateMul()`

### 4.3 爆裂的递归守卫

爆裂会杀死周围敌人，而"敌人被杀"又会触发爆裂 → 无限链。

修法：每个敌人只引爆一次（`_frenzyBlastDone`），且爆裂目标集合排除已引爆过的。一次性局部守卫，不需要全局状态。

### 4.4 门禁

| 门禁 | 类型 | 锁什么 |
|---|---|---|
| `verify-frenzy.mjs` | 纯函数单测 | 30 条：档位/上限/单调性/纯函数性/非法输入/BALANCE 覆盖 |
| `verify-frenzy-cdp.mjs` | 真机接线 | 走真实 UI 进战斗、真实击杀 40 个敌机、**行为验证**射速接线 |

`verify-frenzy-cdp` 的射速验证经过一次迭代：最初用源码字符串匹配，在压缩产物上必然误判（函数名被改写）；改为**行为对比**——同一 120 帧窗口内统计发射数：

```
idle:    fire×1     发射 2 发
blazing: fire×1.45  发射 18 发
```

9 倍差距，确认倍率真的接到了开火路径。这也是唯一能证明"接线成立"的方式。

---

## 5. 22 个扩展敌人的专属轮廓

### 5.1 问题

`Enemy.draw()` 的 `switch` 覆盖 60+ 个类型，但 22 个 `ext_nen_*` 全部落到：

```js
default: this._drawFighter(ctx, color, false); break;
```

同屏 8~12 个敌人，玩家看到的都是同一架飞机，只靠颜色区分 —— 既不能靠轮廓识别威胁（哪个是狙击手？哪个会自爆？），也让"更多敌人"在观感上不成立。

### 5.2 方案

为每个扩展敌人写专属绘制函数，全部**纯矢量**（不创建 `CanvasGradient`，无逐帧分配），用 `this.size` 归一化：

| 敌人 | 轮廓语义 |
|---|---|
| 虚空猎手 | 长吻狙击舰 + 瞄准环 |
| 幽影织网者 | 六足蛛形躯干 |
| 湮灭使徒 | 自爆球核 + 四向引信臂 + 警告三角 |
| 相位突袭者 | 三层错位破碎棱形（读作相位） |
| 磁暴冲锋者 | 双弧磁场 + 尖锐撞针 |
| 孵化母巢 | 六孔巢体 + 中心核 |
| 铁壁重装 | 方正双层装甲 + 铆钉 + 侧向推进器 |
| 晶盾卫士 | 六边形护罩 + 内部水晶 |
| 裂变孢子 | 三瓣孢子 + 裂纹 |
| 圣光疗愈者 | 双层光环 + 十字 + 四向光刺 |
| 影蝶 | 贝塞尔双翼（随 moveTimer 扇动） |
| 晶刺虫 | 八向放射棱刺 |
| 怨灵灯 | 提灯 + 鬼火 + 三缕尾焰 |
| 分裂蛛 | 八足 + 头胸腹双段 |
| 噬魂蝠 | 锯齿翼 + 尖耳 + 獠牙 |
| 钢甲龟 | 三层同心甲板 + 六向分割 |
| 唤灵师 | 核心菱形 + 三颗环绕召唤球 |
| 狂暴狼 | 狼首楔形 + 鬃毛 + 双耳（狂怒时鬃毛变长变红） |
| 幽灵刺客 | 斗篷 + 残影 + 幽光双瞳 |
| 传送魔 | 阿基米德螺旋旋涡 + 四向箭头 |
| 治愈蝶 | 四瓣翼（上下两对） |
| 光环使者 | 三层同心光环 + 中心柱 |

部分轮廓会读取战斗状态（狂暴狼低血变红、湮灭使徒脉动、孵化母巢蠕动），所以玩家能从外形读出威胁。

### 5.3 门禁

`tools/verify-ext-enemy-art.mjs` — 在 Node 沙箱里用假 Canvas **真实执行** `Enemy.draw()`：

- draw switch 覆盖全部 22 个 case
- 22/22 绘制不抛错、无渐变、已脱离 `default`
- **22 个指纹两两不同**（不是同一张图）
- 与通用 `_drawFighter` 指纹不同
- 图元数量足够（不是空绘制）— 这条抓到我最初两个轮廓过于简单（8/10 个图元），退回补了细节
- 随 `size` 缩放
- 模板 `type === id`（否则分发落到 default）
- 模板字段完整（缺字段会让 `Enemy.setup` 算出 NaN）

---

## 6. 门禁体系现状

### 6.1 静态逻辑门禁：46 个，全绿

```powershell
npm run verify          # 45 段 + verify:weapons = 46 个，约 9s
```

修复前后的变化：

| | 修复前 | 现在 |
|---|---|---|
| 链上脚本 | 39 段（+1 = 40） | **45 段（+1 = 46）** |
| 长期红 | 4 个 | **0 个** |
| 新增 | — | `verify-difficulty` / `verify-frenzy` / `verify-ext-enemy-art` / `verify-bundle-budget` |

### 6.2 真机门禁：5 个

```powershell
npm run build
npm run preview                     # 另一终端保持运行
npm run verify:browser -- http://localhost:4173/
```

| 门禁 | 锁什么 | 自检 |
|---|---|---|
| `smoke-cdp` | 九个界面能渲染、无未捕获异常 | — |
| `verify-buckets-cdp` | 桶三不变量 + 膨胀 ≤1.5× + 敌机层语义 | 注入 5 重复 + 3 孤儿要求检出 |
| `verify-blackscreen-cdp` | 像素九宫格 + 被吞掉的 draw 错误双通道 | 注入绘制故障要求报警 |
| `verify-frenzy-cdp` | 杀潮真实接线 + 行为验证射速 | 走真实击杀路径 |
| `verify-soak-cdp` | post-GC 堆斜率 + 实体与池曲线 + 上限 + 临时修正收敛 | — |

---

## 7. 改了哪些文件

```
新增
  src/data/difficulty.ts              难度曲线纯函数
  src/data/frenzy.ts                  杀潮纯函数
  src/app/runtime.ts                  游戏体入口（从 main.ts 拆出）
  tools/verify-difficulty.mjs         29 条曲线断言
  tools/verify-frenzy.mjs             30 条手感断言
  tools/verify-frenzy-cdp.mjs         真机接线 + 行为验证
  tools/verify-ext-enemy-art.mjs      22 轮廓两两不同
  tools/verify-bundle-budget.mjs      首帧预算硬门禁
  docs/FIX-REPORT-v3.1.0-p0.md        缺陷报告
  docs/REFACTOR-v3.1.0.md             本文

修改
  src/legacy/core.js                  实体注册表修复（上一轮）+ 本轮无改动
  src/legacy/main.js                  难度调用收口 + 杀潮接线 + 爆裂守卫
  src/legacy/weapons.js               射速倍率接线
  src/legacy/enemies.js               22 个专属绘制函数 + switch 分发
  src/engine/mass-content-ext.ts      2 处敌人改名（消除同名）
  src/engine/bootstrap.ts             注入难度曲线 + 杀潮
  src/main.ts                         首帧瘦身
  vite.config.ts                      构建拓扑说明 + 稳定文件名
  package.json                        门禁链 39→45 段
  tools/verify-migration.mjs          断言目标改为 runtime.ts + 顺序契约
  tools/verify-content-ext.mjs        无尽缩放断言改为检查纯函数
  tools/verify-stat-modifiers.mjs     适配异步重算语义
  tools/verify-ui-b11.mjs             解除与 shop-afford 的互斥
  tools/verify-w5-47.mjs              按现行存档 API 重写
  tools/verify-soak-cdp.mjs           临时修正断言口径
```

---

## 8. 还没做（下一阶段，按优先级）

| 项 | 为什么重要 | 建议做法 |
|---|---|---|
| **legacy 双轨拆除** | `src/legacy/` 仍 21 个 JS 约 5.5 万行承担实际逻辑；`src/core/{GameLoop,Renderer,EventBus}` 等 20 个 TS（6592 行，占新层 68%）**一行都没接上运行时** | 见 `docs/ARCHITECTURE-v4.md` §9 七阶段换心；关键前提是实体句柄化 |
| **多场景交互** | 你提到想做多场景；当前 `SCENES.LEVEL_UP`/`LEADERBOARD` 有 0 次 `setScene` 使用，场景状态从未建模，靠 `_isLevelingUp` 这类旁路布尔 | 按 ARCHITECTURE-v4 §7 做 SceneStack + Arena（局内多场景状态机） |
| **runtime chunk 再拆** | 现在 313 KB gzip 在菜单之后加载，但换 build 时仍会重下 | 按环拆（内容/模拟/渲染），前提是 legacy 先 TS 化，否则 `window` 全局顺序契约会破 |
| **`_modifiers` 全链路 tagging** | 临时修正已收敛（实测恒 0），但 `skills.js:10931` 注释承认"天赋重置不撤销已生效修正" | 给每个 mod 打 `source` 标签，重置于来源而非对象引用 |
| **内容规模** | 87 流派 / 200+ 技能 / 50+ 武器的平衡只能靠玩 | 用 `difficulty.ts` + `frenzy.ts` 的模式，把平衡关键量都做成可断言的纯函数 |

---

## 9. 怎么验证现在是对的

```powershell
cd D:\Works\stg-game

# 1. 类型 + 构建
npx tsc --noEmit
npm run build

# 2. 静态门禁（46 个，约 9s）
npm run verify
npm run verify:weapons

# 3. 真机门禁（需先起 preview）
npm run preview                                   # 另一终端
npm run verify:browser -- http://localhost:4173/  # 五个全绿才算通过
npm run verify:soak -- http://localhost:4173/ --seconds 60
```

预期：全部 exit 0；入口 chunk gzip ≤ 30 KB；soak 堆斜率 ≤ 8 MB/min；桶孤儿/重复/索引错位全 0。
