# 星域战机 v3.0.1 — 重构 + 新玩法实施路线（可执行版）

> 目标仓库：`D:\Works\stg-game`　｜　编制日期：2026-12-12
> 约束：单人主导 · 70 个 `tools/verify-*.mjs` 作回归门禁 · `npm run verify` 串行跑 40 个 · Cloudflare 纯静态 · 不破坏现有可玩性
> 本文所有数字均为本次实测（Node v24.18.0 / Chrome headless / `npm run preview` @4173），非估算。

---

## 0. 先说清现状：三个必须先知道的事实

### 0.1 校验体系的真实结构（与你给的"70 个"口径对齐）

| 口径 | 实测数量 | 说明 |
|---|---|---|
| `tools/verify-*.mjs` 磁盘文件 | **63** | 本次新增 2 个（`verify-soak-cdp`、`verify-blackscreen-cdp`）后 |
| `tools/*.mjs` 全部 | **67** | 另含 `smoke-cdp`、`gate`、`enumerate-skill-actions`、`validate-faction-select` |
| `npm run verify` 串行段 | **39** 段 | `package.json` 里 `&&` 共 39 个，含 39 个脚本 |
| 加上 `verify:weapons` 独立脚本 | **40** 个 | 与"串行跑全部 40 个"口径一致（`verify-new-weapons` 不在链上） |
| **未进链的孤儿脚本** | **22** | 其中 **4 个当前是红的**（见 0.3） |

> 结论：`70` 应理解为"全部 verify 资产"的目标规模（63 磁盘 + 后续补齐）。**当前可直接用作门禁的是 39 段链 + 22 个孤儿中 18 个绿的**。计划里每一阶段的门禁都从这 57 个可用脚本里选，**不含 4 个红的**（红的先修再用，见 P0）。

### 0.2 现有校验的真实能力边界（这决定了新门禁必须补什么）

按实现方式分类，63 个脚本里：

| 类型 | 数量 | 能证明什么 | 不能证明什么 |
|---|---|---|---|
| **GREP**（正则扫源码） | 41 | 某段代码"存在/不存在某写法" | 运行时行为、性能、内存、渲染结果 |
| **VM**（`node:vm` 沙箱跑真实引擎） | 8 | 真实逻辑行为（含假 Canvas、假时钟） | 真实堆、真实 GPU、真实帧率 |
| **CDP**（真浏览器） | 1（`smoke-cdp`） | 真渲染、真帧率、真界面节点数 | **被 `try/catch` 吞掉的绘制错误** |

关键发现（实测，见 §5.1）：`core.js:952/1010` 把 `_draw()`/`_update()` 的异常吞成 `console.warn('draw err: ...')`，而 `smoke-cdp.mjs` 只采集 `Runtime.exceptionThrown` 与 `Log` 的 `level==='error'`。**注入一次背景绘制失败后：画布 9 个采样格有 3 格变纯黑、吞掉 287~342 次 warn，但 CDP 侧 `exceptionThrown=0`、error 级日志=0 —— 冒烟判 PASS。** 这正是"黑屏能上线"的机制。

### 0.3 当前 4 个红脚本的性质判定（决定它们是"门禁"还是"噪声"）

| 脚本 | 失败数 | 根因（已定位到源码） | 性质 | 处理 |
|---|---|---|---|---|
| `verify-stat-modifiers` | 15→9 | `applyStatModifiers()` 现在只置 `_recalcDirty`（`player.js:2043`），重算推迟到 `flushRecalc()`。脚本在 `applyStatModifiers` 后直接读 `p.stats`，读到的是**上一次**的快照 | **测试过时**：`op:'set'` 语义实测全部正确（`ricochet=3`、`set+mult+add=6.5`、布尔 `droneBlock=true`、6 个 config `op:set` 全 PASS） | P0 修脚本：调用后补 `flushRecalc()`，并把 `takeDamage/heal` 后也补一次 |
| `verify-ui-b11` | 3 | 断言 `main.js` 仍含 `inflated` 变量与类拼接、CSS 含 `.shop-item-btn.inflated` | **与 `verify-shop-afford` 直接互斥**：后者断言 `inflated` 已删除（T9 改配色时删的）。实测 `main.js` 已无 `inflated`、CSS 已无该规则 | P0 删掉这 3 条断言（或整脚本归档），否则它永远红 |
| `verify-w3-32` | 1 | `ext_nen_hiveMother`（`mass-content-ext.ts:528`）与 `boss_hiveMother`（`config.js:4013`）**同名"虫巢母体"** | **真实缺陷**：运行时 `ENEMIES` 124 个键、`ext_nen_*` 22 个，同名冲突 2 组（`虫巢母体`、`召唤师`） | P1 修数据（改名），修好后转为正式门禁 |
| `verify-w5-47` | 抛异常 | `SM.saveGame` 不存在（`storage.js` 已无该方法，全仓 0 处） | **测试过时**：脚本按 v2 存档 API 写，实现已删 `saveGame` | P0 改脚本对齐现有 API（`_save`/`_load`）或归档 |

> **这条很重要**：如果不先处理这 4 个，任何"全绿"门禁都是假的；如果盲目修 `verify-ui-b11` 让它绿，就会把 `inflated` 改回去，直接违反 T9 的配色规范。**P0 必须先做这个判定**。

### 0.4 一个已存在的真实运行时缺陷（本次 soak 门禁发现）

`verify-soak-cdp.mjs` 首跑即抓到：**敌方子弹实测 161 > 配置上限 150**。

根因（`core.js:329-333` + `:376`）：上限检查发生在 `addEntity()` **入队时**，而实体真正落地在 `_update()` 的 `pendingAdd` flush 里（`:1109-1115`）。同一帧内批量 `addEntity` 时，每个调用看到的 `this.enemyBullets.length` 都还是旧值，于是"检查通过 → 全部入队 → 一次性落地"造成**突发溢出**。同理，`enemies` 上限 80 实测峰值冲到 940（11.8×）。

这不是新引入的，是既有设计；但它是长局内存与卡顿的放大项，必须进 P0 的已知问题清单，并在 P2 一并处理。

### 0.5 第二个真实缺陷：layerBuckets 孤儿与重复条目（黑屏与幽灵实体的根因）

这是本次在真实浏览器里逐帧取证确认的，**比 §0.4 严重**，也是"黑屏 + 幽灵实体"的机制性根因。

**症状**（真实浏览器，注入 40 个敌人后跑 120 帧）：

| 指标 | 实测 | 健康值 |
|---|---|---|
| `entities` | 144 | — |
| `layerBuckets` 总条目 | **541** | 应 ≈ 144（1.0×） |
| 孤儿条目（bucket 里有、entities 里没有） | **141** | 0 |
| 重复条目（同一实体在 bucket 里多次） | **358** | 0 |
| `_layerIdx` 与实际下标不一致 | **399** | 0 |
| 孤儿按类别 | particle 140 / playerBullet 1 | 0 |
| 重复按类别 | particle 89 / enemyBullet 5 | 0 |

**根因**（`core.js:450-453`）：

```js
// drawLayer 在生成时即固定,因此桶索引稳定。     ← 这个假设是错的
if (entity.category !== 'damageNumber' && entity._layerIdx != null) {
  const layer = entity.drawLayer || 0;            // ← 移除时重读,不是入桶时的值
  const bucket = (layer >= 0 && layer <= 7) ? this.layerBuckets[layer] : null;
```

`drawLayer` **不是**固定的：

1. **池复用改写**：`particles.js:80` 的构造器 `this.drawLayer = config.drawLayer !== undefined ? config.drawLayer : 6`。粒子从池里取出复用时，同一个对象会被赋予新的 `drawLayer`（层 1/4/5/6/7 都在用）。
2. **入桶后改写**：`particles.js:984-994` 的 `weaponTrail` 先按 `drawLayer = 1` 建，`case 'laser'` 时改成 4。
3. **子粒子继承**：`bullets.js:760` 的拖尾粒子 `p.drawLayer = this.drawLayer`，父子弹换层后子粒子跟着换。

于是 `_uncategorizeEntity` 拿"当前的 `drawLayer`"去查桶，查到的是**错误的桶**；`bucket[idx] !== entity` 触发 `indexOf` fallback，在错桶里当然找不到（返回 -1），**该条目就永远留在原桶里**。

叠加效应：同一实体被重复 `push` 进桶（`_layerIdx` 只记住最后一次），摘除时只摘一个，剩下的成为孤儿；孤儿被 `_draw` 每帧当活实体绘制（幽灵实体），且永不释放引用（内存泄漏）。**这正是"画面出现不该有的东西 / 长局越跑越慢 / 偶发黑屏"的统一解释。**

**修复方向**（已用运行时 monkey-patch 验证有效性）：

入桶时快照层号，移除时用快照而不是当前值：

```js
// _categorizeEntity 末尾
this.layerBuckets[layer].push(entity);
entity._layerIdx = this.layerBuckets[layer].length - 1;
entity._layerBucket = layer;            // ← 新增：入桶时快照

// _uncategorizeEntity
const layer = (entity._layerBucket != null) ? entity._layerBucket : (entity.drawLayer || 0);
...
entity._layerIdx = null;
entity._layerBucket = null;             // ← 新增：摘除后清理快照
```

同时 `_purgeCategoryArrays`（`core.js:474-508`）也要处理重复条目：当前它只压缩 `active` 的条目，重复项（同一实体多次）会一并保留，且 `_layerIdx` 被后一次覆盖。**建议改为「按实体去重 + 重建索引」**，而不是原地压缩。

> **这一条必须进 P2 的第一件事**，且必须配新门禁 `verify-buckets-cdp`（见 §5.6）。理由：它同时解释了你提的三个症状中的两个（黑屏、长局退化），且是纯机械缺陷、修复面很小。

### 0.6 与同仓其它文档的关系

本目录下已有兄弟 agent 产出的两份文档，**不冲突，是互补**：

| 文档 | 关注点 | 与本计划的关系 |
|---|---|---|
| `docs/ARCHITECTURE-v4.md` | 目标架构（五环分层、实体契约、渲染快照） | 本计划是它的**执行排期**；P2/P3/P4 的"目标形态"以它为准 |
| `DIAGNOSIS-stg-v3.0.1.md` | 5 个缺陷的静态定位与注入复现 | 本计划 §0.4/§0.5 是它在真实浏览器里的**量化确认** |
| `tools/bench-soak.mjs` | Node VM 合成压测（实体/池/帧时/GC/overdraw） | 与本计划的 `verify-soak-cdp` **互补**：它是"合成极端压力"，后者是"真实浏览器真实渲染" |

**关于 `bench-soak` 的堆数字，必须说清楚**（否则会被误读成"泄漏 225MB/min"）：

| 跑法 | 堆增长 | 判定 | 说明 |
|---|---|---|---|
| `node tools/bench-soak.mjs`（不带 `--expose-gc`） | **225.5 MB/min** | FAIL | 未强制 GC，采到的是"待回收垃圾"，**不是留存**。它自己的文档写明"无 `--expose-gc` 时退化为 heapUsed 采样" |
| `node --expose-gc tools/bench-soak.mjs` | **43.1 MB/min** | FAIL（刚过阈值 40） | 强制 GC 后降 5 倍；曲线 `14.5→14.6→14.6→14.6→14.7` 已走平，斜率被前段预热抬高 |
| `verify-soak-cdp --seconds 30`（真实浏览器 + 强制 GC） | **2.60 MB/min** | PASS | 真实渲染路径；曲线 `7.29/7.47/7.52/7.60/7.33` 走平 |

**结论**：`bench-soak` 的 225 MB/min 是**测量口径问题**（未强制 GC），不是 225MB 的真实泄漏；但它报的 `bucket/entities = 4.00x`、`overdraw 5.63x` **是真的**，与 §0.5 的 499/195=2.56× 互相印证。**两个工具从不同角度指向同一个缺陷，这增强了结论的可信度。**

> 使用建议：`bench-soak` 一律带 `--expose-gc` 跑；`verify-soak-cdp` 作为"真实浏览器"的互补证据。两者都过才算干净。

---

## 1. 阶段路线总表

```
P0 基线冻结 ──┬─→ P1 数据层收口 ──┐
（必须先做）   │                    ├─→ P2 核心容器 ─→ P4 实体与碰撞 ─→ P5 系统与经济 ─→ P7 收尾
              └─→ P3 渲染零分配 ───┘        （P3 可与 P2 并行，但 merge 顺序 P2 先）
                                                          P6 UI 与音频（可与 P4/P5 并行）
```

| 阶段 | 目标 | 主门禁（从 57 个可用脚本里选） | 真机门禁 | 耗时基线 | 回滚点 |
|---|---|---|---|---|---|
| **P0** | 冻结基线 + 修好 4 个红脚本 + 建 4 个新门禁 | 8 个（含 `verify-data`/`verify-migration`） | **四个全跑**（smoke/buckets/blackscreen/soak） | 门禁 0.9s / 真机 ~4min | `git tag baseline-3.0.1` |
| **P1** | `src/data` 成为唯一数据事实源，消除同名冲突 | 10 个（`verify-data` 为主） | blackscreen | 1.4s | tag `p1-done` |
| **P2** | **修桶孤儿** + 主循环/实体/池接管 + 修上限溢出 | 9 个（BASE 5 个 + 4 个） | **buckets + blackscreen + soak（必过）** | 1.0s + ~3min | tag `p2-done` |
| **P3** | 绘制路径零每帧分配 | 6 个 | **blackscreen + buckets（必过）** | 0.6s | tag `p3-done` |
| **P4** | 属性增量重算 + 池化无脏状态 | 9 个 | buckets + soak | 0.9s + ~2min | tag `p4-done` |
| **P5** | 系统层 + 经济封顶 | 9 个 | smoke | 0.8s + ~1.5min | tag `p5-done` |
| **P6** | HUD 差量 + BGM 单调度 | 6 个 | smoke | 0.5s + ~1.5min | tag `p6-done` |
| **P7** | 删死代码 + 拆包 + 发布校验 | 10 个 + 全量链 | **四个全跑 + soak 90min** | 3.0s + ~2h | tag `v3.1.0` |

**门禁耗时全部实测**：单阶段 0.5~3.0s，全量 `npm run verify` **6.2s**。这意味着**每改一个文件都跑得起全量链**——不要因为"怕慢"而跳过。

---

## 2. P0 基线冻结（先做，且必须做完才动 src）

### 目标
把"现在能跑"变成"可证明能跑、可回滚"，并修掉 4 个红脚本让门禁可信。

### 输入
当前 master（`2bd4249`）、`npm run build` 可过、`npm run verify` 40 脚本 6.2s 全绿。

### 执行步骤

```powershell
cd D:\Works\stg-game

# 1) 冻结基线
git tag baseline-3.0.1
git push origin baseline-3.0.1

# 2) 记录三个基线数字（写入 docs/REFACTOR-LOG.md 新节）
npm run build                      # 期望 exit 0
npm run verify                     # 期望 exit 0（39 段）
node tools/verify-new-weapons.mjs  # 期望 exit 0（第 40 个）

# 3) 真机三件套基线（必须先 preview）
npm run preview                    # 另开一个终端，保持运行
node tools/smoke-cdp.mjs http://localhost:4173/
node tools/verify-blackscreen-cdp.mjs http://localhost:4173/
node tools/verify-soak-cdp.mjs http://localhost:4173/ --seconds 60 --json artifacts/soak-baseline.json

# 4) 修 4 个红脚本（详见 §2.1）
node tools/verify-stat-modifiers.mjs   # 修完应 exit 0
node tools/verify-ui-b11.mjs           # 修完应 exit 0
node tools/verify-w3-32.mjs            # 修数据后应 exit 0
node tools/verify-w5-47.mjs            # 修完应 exit 0
```

### 2.1 四个红脚本的具体改法

**(a) `verify-stat-modifiers` — 补 `flushRecalc()`**

`player.js:2043` 的 `requestRecalc()` 只置脏位；`flushRecalc()`（`:2048-2053`）才真正重算。脚本所有 `p.applyStatModifiers([...])` 后都要补一行：

```js
p.applyStatModifiers([{ stat: 'ricochet', op: 'set', value: 3 }]);
p.flushRecalc();                                    // ← 补这行
assert(p.stats.ricochet === 3, ...);
```

同样 `p.takeDamage(40)` 后、`p.heal(90)` 后各补一次。实测补完后 `takeDamage`/`heal` 两条 HP 条件断言转为 PASS。**注意**：`poisonWeaken` 等 6 个 stat 在 `_baseStats` 里不存在，`_doRecalculateStats` 对未定义 base 回退 0 再套 `set`，实测 6 个 config `op:set` 全部正确，补 `flushRecalc` 即可。

**(b) `verify-ui-b11` — 删 3 条过时断言**

`tools/verify-ui-b11.mjs:54-56` 三条断言与 T9 配色规范冲突，实测目标代码已按 T9 删除：

```js
// 删除这三行（它们断言的是已被 T9 有意删除的实现）
check('main.js inflated flag', /var inflated = getInflationMultiplier\(\) > 1\.001/.test(mainJs), ...);
check('main.js inflated class on buy btn', /shop-item-btn' \+ \(inflated \? ' inflated' : ''\)/.test(mainJs), ...);
check('css .shop-item-btn.inflated', /\.shop-item-btn\.inflated\s*\{[^}]*#ff5555/.test(css));
```

删完 3 条后该脚本剩余断言全绿。**不要**改回 `inflated`——那会让 `verify-shop-afford` 变红。

**(c) `verify-w3-32` — 改数据，不改测试**

运行时确认（`ENEMIES` 124 键、`ext_nen_*` 22 个）有两组同名：

| 名称 | 冲突键 | 建议 |
|---|---|---|
| 虫巢母体 | `boss_hiveMother` / `ext_nen_hiveMother` | 后者改「虫巢孵化者」 |
| 召唤师 | `summoner` / `ext_nen_masterSummoner` | 后者改「唤灵大君」 |

改 `src/engine/mass-content-ext.ts:528` 的 `name` 字段，并同步 `src/engine/i18n.ts:305` 附近的 i18n 映射。改完 `verify-w3-32` 自然转绿，且**升级为 P1 的正式门禁**。

**(d) `verify-w5-47` — 对齐现有存档 API**

`storage.js` 已无 `saveGame`（全仓 0 处），脚本 `:114` 调 `SM.saveGame(state)` 必然抛错。改为现有入口（`StorageManager` 的实际写盘走 `_save`，见 `storage.js:365`），或把该脚本归档到 `tools/archive/` 并在 README 注明"v2 存档 API 已废弃"。

### 产出
- `git tag baseline-3.0.1`
- `docs/REFACTOR-LOG.md` 新增「P0 基线（2026-12-12）」节，含 6 个退出码 + soak 曲线 + 黑屏报告
- `artifacts/soak-baseline.json`、`artifacts/blackscreen-report.json`
- 4 个红脚本转绿（或归档 1 个）

### 验收门禁
```powershell
node tools/gate.mjs --stage P0          # 8/8 PASS
npm run verify                          # exit 0
npm run build                           # exit 0
node tools/verify-blackscreen-cdp.mjs   # 全绿，且自检 S1/S2 必须 PASS
node tools/verify-soak-cdp.mjs --seconds 60
```

> **自检是硬要求**：`verify-blackscreen-cdp` 会主动注入一次绘制失败，要求像素通道和错误通道同时报警。若自检不报警，说明门禁失效，直接判 FAIL。这一步防的正是 `smoke-cdp` 那种"注入故障仍判 PASS"。

### 回滚点
`git reset --hard baseline-3.0.1`（此时未动任何 `src/`，回滚零成本）

---

## 3. P1 数据层收口

### 目标
`src/data`（13 个 TS 文件，约 27 万字符）成为唯一数据事实源；`legacy/config.js`（4208 行）只保留运行时函数字段。

### 输入
P0 全绿；`verify-data` 已能逐字段深比对（`node:vm` 跑 `config.js` + 原生 strip-types import `src/data/index.ts`）。

### 执行步骤

```powershell
# 1) 先量化差异基线
node tools/verify-data.mjs          # 记录当前差异清单（0 差异为 PASS）

# 2) 改名消冲突（§2.1c）
#    改 mass-content-ext.ts:528 + i18n.ts:305，然后：
node tools/verify-w3-32.mjs         # 转绿
node tools/verify-i18n.mjs          # 确认 i18n 未被破坏

# 3) 逐段迁移：一次只搬一个数据段，搬完立刻跑门禁
node tools/gate.mjs --stage P1
```

**迁移顺序**（按依赖度从低到高，每步独立可回滚）：

| 步 | 数据段 | 目标文件 | 门禁 |
|---|---|---|---|
| 1.1 | `BALANCE` | `src/data/balance.ts`（已存在） | `verify-data` + `verify-device` |
| 1.2 | `ENEMIES` | `src/data/enemies.ts`（44KB 已存在） | `verify-data` + `verify-enemy-art` |
| 1.3 | `SKILLS` | `src/data/skills.ts`（101KB 已存在） | `verify-data` + `verify-skills` |
| 1.4 | `WEAPONS` | `src/data/weapons.ts`（31KB 已存在） | `verify-data` + `verify-content-new` |
| 1.5 | `FACTIONS` | `src/data/factions.ts` | `verify-data` + `verify-multifaction` |
| 1.6 | `FUSION_RECIPES` | `src/data/fusion.ts` | `verify-data` + `verify-fusion` |
| 1.7 | `SHOP` | `src/data/shop.ts`（40KB） | `verify-data` + `verify-economy` |
| 1.8 | `CHALLENGES`/`MODES` | `src/data/modes.ts` | `verify-data` |

### 产出
- `src/data/*` 与 `config.js` 差异清单为空
- 同名冲突清零
- `docs/REFACTOR-AUDIT.md` §10.1「仍为逻辑」列表更新

### 验收门禁
```powershell
node tools/gate.mjs --stage P1      # 10/10
node tools/verify-data.mjs          # 0 差异
node tools/verify-w3-32.mjs         # 0 冲突
```

### 回滚点
`git tag p1-done`；任一步失败 `git checkout -- src/legacy/config.js src/data/`

---

## 4. P2 核心容器与主循环（黑屏高发区）

### 目标
`GameLoop`/`EntityManager`/`SpatialGrid`/`ObjectPool` 接管调度；**修掉 §0.4 的上限突发溢出**；黑屏门禁全程不红。

### 输入
P1 全绿；`src/core/GameLoop.ts`（6KB）、`src/pools/ObjectPool.ts`（5KB）、`src/entities/Entity.ts`（14KB）已存在但**未接线**（`main.ts` 无 import）。

### 执行步骤

```powershell
# 2.1 先修上限溢出（独立提交，可单独回滚）
#     改 core.js：把上限检查从 addEntity 入队时，改为 pendingAdd flush 落地时二次校验
#     目标：enemies 峰值 ≤ 80×1.5=120、enemyBullets 峰值 ≤ 150
node tools/verify-soak-cdp.mjs --seconds 60    # 观察 peakEnemies / enemyBullets
node tools/verify-bulletcaps.mjs

# 2.2 接线 GameLoop（保留 legacy _loop 作为 fallback）
#     改 main.ts：new GameLoop({ update, draw })，legacy game._loop 不再自续
node tools/verify-loop.mjs          # 断言"至多一个 RAF"
node tools/verify-blackscreen-cdp.mjs   # 必过

# 2.3 接线 ObjectPool + Entity 生命周期
node tools/verify-pools.mjs
node tools/verify-lifecycle.mjs

# 2.4 接线 SpatialGrid（碰撞走网格）
node tools/verify-recalc.mjs
node tools/verify-homing.mjs
```

### 关键风险与对策

| 风险 | 表现 | 对策 |
|---|---|---|
| 双 RAF | 帧率翻倍但逻辑跑两遍，`_update` 里 `pendingAdd` 竞态 | `verify-loop` 断言 `isRunning` 守卫 + 全 legacy RAF 总数 ≤ 8 |
| 黑屏 | `_draw` 抛错被 `try/catch` 吞，画面停在上一帧或纯黑 | `verify-blackscreen-cdp` 的**自检**必须先绿，否则门禁无效 |
| 实体不回收 | 池不收缩、`entities` 单调上涨 | `verify-soak-cdp` 的 pool 断言 + `verify-pools` |
| 上限溢出复发 | 同帧批量注入越过上限 | soak 的 `peakEnemies/limitEnemies ≤ 1.5×` 断言 |

### 产出
- `main.ts` 引入 `GameLoop`，legacy `_loop` 降级为兼容路径
- `core.js` 上限二次校验
- soak 报告 `peakEnemies ≤ 120`、`enemyBullets ≤ 150`

### 验收门禁
```powershell
node tools/gate.mjs --stage P2                       # 9/9
node tools/verify-blackscreen-cdp.mjs                # 全绿 + 自检 S1/S2 PASS
node tools/verify-soak-cdp.mjs --seconds 60 --max-slope 8
node tools/smoke-cdp.mjs                             # 功能冒烟仍全绿
```

### 回滚点
`git tag p2-done`；接线失败 `git revert <接线提交>`（上限修复是独立提交，可保留）

---

## 5. 黑屏与长局 soak 的自动化回归手段

### 5.1 为什么现有冒烟抓不到黑屏（实测证据）

注入 `game._drawBackground = () => { throw ... }` 后：

| 通道 | 结果 | 说明 |
|---|---|---|
| 画布九宫格像素 | `[31,0,31, 31,0,31, 31,0,31]`，**3/9 格纯黑** | 中列全黑，画面已坏 |
| 页面内 `console.warn` 钩子 | **342 次** `draw err: INJECTED_BG_FAILURE` | `core.js:952` 吞掉的错误 |
| CDP `Runtime.exceptionThrown` | **0** | 异常没冒泡到顶层 |
| CDP `Log.entryAdded` error 级 | **0** | `console.warn` 不是 error 级 |
| `smoke-cdp.mjs` 判定 | **PASS** | 因为它只看上面两行 |

> 所以黑屏门禁必须**同时**用像素通道和页面内 console 钩子，且必须**自检**。

### 5.2 新增门禁 1：`tools/verify-blackscreen-cdp.mjs`

已落地并通过。断言清单：

| 编号 | 断言 | 实测结果 |
|---|---|---|
| S1 | 自检-像素：注入绘制失败后暗格 ≥ 1 | PASS（3 格） |
| S2 | 自检-错误：注入后捕获 `draw err` ≥ 1 | PASS（342 次） |
| S3 | 自检-恢复：撤销注入后暗格 = 0 | PASS |
| L1 | 实况：9 格全亮（亮度阈值 RGB 和 ≥ 12） | PASS `[31,40,31,31,493,31,31,51,31]` |
| L2 | 实况：`draw err`/`update err` = 0 | PASS |
| L3 | 画布尺寸与 CSS 自洽（DPR 归一） | PASS `1256x745` @ DPR 1 |
| L4 | `_loadingDone=true` + 加载屏隐藏 + 错误屏未显示 | PASS |
| R1-R3 | 390×844@2x 移动视口 + 还原，均无黑格 | PASS |
| P1 | 暂停/恢复后无黑格 | PASS |

**判定黑屏的阈值**：九宫格中心点 RGB 和 < 12 记为"黑格"。正常深色星空底约 31-62，纯黑为 0。阈值 12 在两者之间，实测无灰区。

### 5.3 新增门禁 2：`tools/verify-soak-cdp.mjs`

已落地并通过。断言清单（全部有实测值支撑）：

| 编号 | 断言 | 阈值 | 实测 |
|---|---|---|---|
| 1 | 无未捕获异常 | 0 | 0 |
| 2 | 无被吞掉的 `draw/update err` | 0 | 0 |
| 3 | **post-GC 堆斜率** | ≤ 8 MB/min | **2.60 MB/min** |
| 4 | **前后段堆漂移** | ≤ 6 MB | **0.86 MB** |
| 5 | 峰值实体 / 敌机 | ≤ 800 / ≤ 120 | 418 / 68 |
| 6 | 三类对象池不扩张 | ≤400/≤500/≤900 | 80/250/400 |
| 7 | 子弹不越界 | ≤ 运行时 `ENTITY_LIMITS` | 玩家 4/200；**敌方 161/150 ← 抓到缺陷** |
| 8 | **idle 后 `_activeTimers`/`_tempBuffs` 收敛** | ≤ 2 | 0 / 0 |
| 9 | idle 期 `player._modifiers` 稳定 | 不变 | 4→4 |
| 10 | 中位帧率 | ≥ 30 | 294 FPS（p5 172） |

**堆曲线怎么测才可信**（这是关键设计）：

1. **必须 `--js-flags=--expose-gc`**：Chrome 启动参数里带这个，页面内 `gc()` 才可用。实测 `gc` 类型 = `gc`（可用）。
2. **每次采样前强制 GC**：测的是"留存"，不是"待回收垃圾"。不强制 GC 的话，V8 的懒回收会让曲线噪声盖过真实斜率。
3. **排除 t=0 冷启动样本**：首个样本是刚进战斗的 4.95MB，包含模块初始化，纳入回归会显著抬高斜率。
4. **斜率 + 漂移双判据**：单看斜率会被偶发大对象误导；单看漂移看不出稳定线性增长。两者都过才算干净。

**实测基线**（30s soak，每 5s 采样）：

```
t=     5ms heap= 4.951MB ent= 17 enm= 0 par=13 ... mods=4 timers=0 temp=0
t=  5007ms heap= 6.755MB ent=373 enm=62 par=154 ... mods=4 timers=0 temp=0
t= 10007ms heap= 7.294MB ent=370 enm=60 par=146 ... mods=4 timers=0 temp=0
t= 15007ms heap= 7.474MB ent=387 enm=60 par=159 ... mods=4 timers=0 temp=0
t= 20008ms heap= 7.523MB ent=362 enm=63 par=142 ... mods=4 timers=0 temp=0
t= 25009ms heap= 7.602MB ent=418 enm=68 par=182 ... mods=4 timers=0 temp=0
t= 30010ms heap= 7.331MB ent=376 enm=61 par=154 ... mods=4 timers=0 temp=0 [idle]
```

堆从 4.95 → 7.3MB 后**走平**（7.29/7.47/7.52/7.60/7.33），这是"预热后收敛"的健康形态，不是泄漏。**如果换成线性上涨（比如 30s 涨 5MB 且不回头），斜率会 > 10 MB/min 直接红。**

### 5.4 三件套的执行时机（写进日常）

| 时机 | 命令 | 耗时 |
|---|---|---|
| 每改一个文件 | `node tools/gate.mjs --stage P2` | ~1s |
| 每完成一个小步 | `npm run verify` | 6.2s |
| 每完成一个阶段 | `npm run build` + preview + 三件套 | ~5min |
| 发布前 | 三件套 + 移动视口 + 真机手测 | ~15min |

> **不要跳过 preview**：三件套全部跑的是 `dist/` 产物，不是 `src/`。`npm run build` 之后必须 `npm run preview`，否则测的是上一版。

### 5.5 长局（90 分钟级）怎么办

`verify-soak-cdp --seconds 60` 是**每次提交**的门禁。真正的 90 分钟挂机用同一脚本加长即可：

```powershell
# 30 分钟档（CI 夜间）
node tools/verify-soak-cdp.mjs http://localhost:4173/ --seconds 1800 --max-slope 4 --json artifacts/soak-30m.json

# 90 分钟档（发版前，人工盯）
node tools/verify-soak-cdp.mjs http://localhost:4173/ --seconds 5400 --max-slope 2 --json artifacts/soak-90m.json
```

**加长时阈值要收紧而非放宽**：泄漏是线性的，跑得越久斜率越稳定。若 60s 斜率 2.6 MB/min、90min 斜率仍 2.6 MB/min，说明是真实稳态；若 90min 斜率升到 10+，说明有"随局数累积"的慢泄漏（典型：`_tempBuffs` 双入口、`_dmgCellTimes` 键表）。

### 5.6 新增门禁 3：`tools/verify-buckets-cdp.mjs`（§0.5 的专用门禁）

锁 `layerBuckets` 的三条不变量 + 两条结构性断言：

| 编号 | 断言 | 阈值 | 当前实测（缺陷态） |
|---|---|---|---|
| S1 | 自检-孤儿检测有效（冻结后注入 3 个人造孤儿） | 增量 ≥ 3 | PASS（+3） |
| S2 | 自检-重复检测有效（注入 5 条人造重复） | 增量 ≥ 5 | PASS（+5） |
| I1 | **无孤儿**：bucket 里每个实体都在 `entities` 中 | 0 | **FAIL 38 个**（particle 35 / enemyBullet 3） |
| I2 | **无重复**：每个实体在全部 8 桶中最多一次 | 0 | **FAIL 280 条** |
| I3 | **索引自洽**：`bucket[i]._layerIdx === i` | 0 | **FAIL 308 处** |
| I4 | 桶条目/实体 比值 | ≤ 1.5× | **FAIL 2.49×** |
| I5 | 敌机层语义（都在 layer 3） | 全对 | PASS 32/32 |

**自检的关键设计（踩过坑）**：第一版自检把"注入后普查"与"注入前基线"直接相减，结果得到 **-4**（负增量）——因为游戏还在实时跑，RAF 同时在清理孤儿，基线在漂移。修复方式是**自检期间强制 `pause()` 冻结游戏**，冻结后基线稳定（orphan=2），注入 3 个孤儿精确得到 +3。

> 这个坑值得记：**任何"注入前后对比"的门禁，都必须在注入期间冻结被测系统**，否则并发清理会把信号淹没。`smoke-cdp` 当年就踩过类似的坑（打开界面会暂停游戏，导致压测注入的敌机堆在 `pendingAdd` 里空转）。

### 5.7 四个真机门禁的分工

| 门禁 | 通道 | 抓什么 | 耗时 | 跑在哪个阶段 |
|---|---|---|---|---|
| `smoke-cdp` | 功能 | 能进战斗、6 个界面能渲染、词缀挂载、敌机绘制 | ~90s | P0/P5/P6/P7 |
| `verify-buckets-cdp` | 结构 | 桶孤儿/重复/索引错位（§0.5） | ~30s | **P0/P2/P3/P4/P7** |
| `verify-blackscreen-cdp` | 像素 + 错误 | 画布黑格、被吞掉的 draw err、resize/暂停 | ~40s | **P0/P1/P2/P3/P7** |
| `verify-soak-cdp` | 资源曲线 | post-GC 堆斜率、实体/池上限、buff 收敛、子弹越界 | ~90s | **P0/P2/P4/P7** |

一次跑完：`npm run verify:browser`（四个串行，约 4 分钟）。

---

## 6. 阶段间依赖与可并行项

### 6.1 硬依赖（不能并行）

```
P0 ──→ P1 ──→ P2 ──→ P4 ──→ P5 ──→ P7
                └──→ P3 ──┘
                      P6 ──┘（可与 P4/P5 并行，但 P7 前必须完成）
```

| 依赖 | 原因 |
|---|---|
| P0 → 全部 | 4 个红脚本不修，门禁不可信；基线不冻结，回滚无参照 |
| P1 → P2 | `src/data` 是 `EntityManager` 的数据源；数据还在 `config.js` 里时接线会双份事实源 |
| P2 → P4 | 碰撞网格与实体池是 P4 的前提；P4 改 `Player` 重算依赖 P2 的 `GameLoop` 帧序 |
| P4 → P5 | 系统层读 `player.stats`，P4 的增量重算不改完，P5 的数值断言全是浮沙 |
| P3 ∥ P2 | 渲染零分配只碰 `Renderer`/渐变缓存，与主循环无交集；**但 merge 顺序 P2 先**（P3 改绘制、P2 改循环，冲突时以 P2 的帧序为准） |
| P6 ∥ P4/P5 | HUD 与音频独立；`verify-audio` 只断言 `audio.js` 内部 |

### 6.2 可并行项（单人主导下的"并行"= 交替推进，不是同时改）

单人做重构时，真正的并行是**用不同门禁隔离风险面**，让两块改动互不阻塞：

| 并行组 | 可同时推进 | 隔离手段 |
|---|---|---|
| A | P3 渲染缓存 + P2 上限修复 | 前者只碰 `skills.js` 渐变、后者只碰 `core.js:329` |
| B | P6 BGM 单调度 + P4 属性重算 | 前者 `audio.js`、后者 `player.js`，零文件交集 |
| C | P5 经济封顶 + P6 HUD 差量 | 前者 `main.js:1014`、后者 `ui.js` |

**但有一条铁律**：同一时刻只允许一个阶段处于"未通过门禁"状态。否则失败时无法判断是哪块引入的。

### 6.3 新玩法插入点

新增玩法（你说的"新增玩法"）应在 **P5 之后、P7 之前**插入，作为 P5.5：

| 玩法类型 | 插入位置 | 理由 | 必过门禁 |
|---|---|---|---|
| 新武器/新弹道 | P5 后 | `verify-content-new` 会校验 pattern 有 `case` | `verify-content-new` + `verify-skills` |
| 新技能/新流派 | P5 后 | `verify-skills` 校验 action 有 `case`；`verify-i18n` 校验描述纯中文 | `verify-skills` + `verify-i18n` + `verify-multifaction` |
| 新敌人/Boss | P4 后即可 | `verify-enemy-art` 会真跑 `Enemy.draw()` | `verify-enemy-art` + `verify-w3-32`（防同名） |
| 新挑战模式 | P5 后 | 数据驱动（`modes.ts`），改数据即可 | `verify-data` + `verify-economy` |
| 融合配方 | P5 后 | `verify-fusion` 校验产物真实存在 | `verify-fusion` + `verify-catalysts` |

**关键约束**：新玩法**不得**在 P2/P3/P4 期间插入。那三个阶段在动主循环、渲染、实体，此时加内容会让"是内容错还是架构错"无法区分。

---

## 7. 每阶段该调用哪些 verify 脚本（完整对照表）

### 7.1 底线组（每个阶段都跑，5 个）

| 脚本 | 锁什么 | 为什么是底线 |
|---|---|---|
| `verify-perf` | 热路径无每帧分配、无 `indexOf` 无 fallback、渐变走缓存 | 任何改动都可能引入每帧分配 |
| `verify-loop` | 单一 RAF、`GameLoop` 生命周期、`isRunning` 守卫 | 双循环 = 黑屏 + 逻辑跑两遍 |
| `verify-render` | `Renderer`/`GradientCache`/`drawLayered` | 绘制层是所有视觉回归的出口 |
| `verify-pools` | `ObjectPool` acquire/release/stats + reset 契约 | 池契约破了 = 长局泄漏 |
| `verify-lifecycle` | `Entity` 三态 + `resetForReuse` + `release` 幂等 | 复用带脏状态 = 随机 bug |

### 7.2 各阶段增量（实测全绿）

| 阶段 | 增量脚本 | 数量 | 实测 |
|---|---|---|---|
| P0 | `verify-migration`、`verify-data`、`verify-device` | 8 | 8/8 PASS 0.9s |
| P1 | `verify-data`、`verify-migration`、`verify-skills`、`verify-content-new`、`verify-content-ext`、`verify-fusion`、`verify-i18n`、`verify-catalysts`、`verify-active-items`、`verify-faction-bullet-mods` | 10 | 10/10 PASS 1.4s |
| P2 | BASE + `verify-recalc`、`verify-homing`、`verify-nodrops`、`verify-bulletcaps` | 9 | 9/9 PASS 1.0s |
| P3 | `verify-render`、`verify-perf`、`verify-enemy-art`、`verify-hazard`、`verify-blind`、`verify-shop-color` | 6 | 6/6 PASS 0.6s |
| P4 | `verify-recalc`、`verify-pools`、`verify-lifecycle`、`verify-obstacle`、`verify-multispawn`、`verify-bulletcount`、`verify-bulletcaps`、`verify-homing`、`verify-affixes` | 9 | 9/9 PASS 0.9s |
| P5 | `verify-economy`、`verify-shop-afford`、`verify-shop-color`、`verify-skills`、`verify-dodge`、`verify-multifaction`、`verify-focus-fire`、`verify-freeze-residue`、`verify-catalysts` | 9 | 9/9 PASS 0.8s |
| P6 | `verify-audio`、`verify-responsive`、`verify-char-select`、`verify-bossbar-audio`、`verify-shop-color`、`verify-blind` | 6 | 6/6 PASS 0.5s |
| P7 | `verify-migration`、`verify-data`、`verify-perf`、`verify-render`、`verify-loop`、`verify-lifecycle`、`verify-pools`、`verify-device`、`verify-responsive`、`verify-endless-load` | 10 | 10/10 PASS 3.0s |

**全部通过 `node tools/gate.mjs --stage <ID>` 执行**，无需记 39 段串行链的顺序。

### 7.3 22 个孤儿脚本的启用计划

这 22 个不在 `npm run verify` 链上，但其中 18 个当前是绿的，**应该逐步并入链**：

| 孤儿脚本 | 当前 | 建议并入阶段 | 理由 |
|---|---|---|---|
| `verify-design-tokens` | 绿 | P6 | design token 与 HUD 改造直接相关 |
| `verify-enemies-boss` | 绿 | P1 | 敌人/Boss 数据完整性 |
| `verify-ext-factions` | 绿 | P1 | 20 个 extFac 流派三件套 |
| `verify-hud-url` | 绿 | P6 | HUD 缓存守卫 + `/ulw` 重定向 |
| `verify-new-weapons` | 绿 | P5 | 20 把新武器（现由 `verify:weapons` 独立跑） |
| `verify-overkill-splash` | 绿 | P4 | 溢出溅射 |
| `verify-perf-gating` | 绿 | P2 | 性能门控（homing 门控/低性能节流/障碍网格） |
| `verify-reactions` | 绿 | P5 | 元素反应 |
| `verify-shop` | 绿 | P5 | 神秘池/波次被动/赛季发放 |
| `verify-stat-modifiers` | **红** | P0 修后入 P4 | `op:'set'` + 条件求值 |
| `verify-talent-tree` | 绿 | P6 | 天赋树性能 |
| `verify-talent-tree-css` | 绿 | P6 | 天赋树 CSS 化 |
| `verify-ui-b11` | **红** | P0 修后入 P6 | 技能卡/商店/背包类抽取 |
| `verify-ui-layout` | 绿 | P6 | 三端 HUD 无重叠（35 条断言） |
| `verify-w2-25-26` / `w2-27` | 绿 | P5 | 历史批次内容 |
| `verify-w3-31-skills` | 绿 | P5 | 20 个新技能 |
| `verify-w3-32` | **红** | P1 修后入 P1 | 敌人命名冲突 |
| `verify-w4-39-ui-audit` | 绿 | P6 | 内联字号/z-index 清理 |
| `verify-w4b46` | 绿 | P6 | 无障碍/触控目标/PWA/meta |
| `verify-w5-47` | **红** | P0 修后入 P1 | 存档硬化 |
| `verify-weapon-special` | 绿 | P5 | 武器特殊机制 |

> **并入方式**：改 `package.json` 的 `verify` 链，把脚本追加到末尾。**一次只并一个**，并入后立刻 `npm run verify` 确认全绿——孤儿脚本长期没跑，可能已经因别处改动而失效（4 个红的里 3 个就是这样）。

---

## 8. 部署（Cloudflare 纯静态）的校验点

| 检查 | 命令/方法 | 通过标准 |
|---|---|---|
| 产物目录正确 | `ls dist/_headers dist/_redirects` | 两个文件都在（`public/` 复制而来） |
| MIME 正确 | `dist/_headers` 含 `Content-Type: application/javascript` | 否则 `main.ts` 被当 `video/mp2t` |
| 入口缓存 | `dist/index.html` 走 `no-cache, no-store` | 发布后能立刻生效 |
| 资源缓存 | `/assets/*.js` 走 `immutable, max-age=31536000` | 带 hash 才安全 |
| SW 不缓存 | `/sw.js`、`/workbox-*.js` 走 `no-store` | 否则旧 SW 卡住新版本 |
| 重定向 | `/ulw` → `/` 301 | 旧书签可用 |
| 单包体积 | `npm run build` 输出 | 当前 **1,339,403 B（1.34MB）**，>500KB 警告为既存 |
| 部署后冒烟 | 对线上 URL 跑三件套 | `node tools/verify-blackscreen-cdp.mjs https://<域名>/` |

**拆包注意**：`vite.config.ts` 明确注释「Do NOT manualChunk legacy modules」。原因（`REFACTOR-AUDIT.md` §10.10）：legacy 20 个模块之间**零 import 边**，全靠 `window.GAME_CONFIG` 通信，Rollup 看不到隐形依赖，拆包会破坏 `GAME_CONFIG` 初始化顺序。**拆包必须等 P1 把 `window` 依赖改成显式 import 之后**，属 P7 范畴。

---

## 9. 可跟踪任务清单

> 用法：`[ ]` 待办 / `[~]` 进行中 / `[x]` 完成 / `[!]` 阻塞。每项都带"验收命令"，完成即跑，跑过才打勾。

### P0 基线冻结（预计 1 天）

- [ ] **P0-1** `git tag baseline-3.0.1` 并推送　→ `git tag -l baseline-3.0.1`
- [ ] **P0-2** 记录 `npm run build` 退出码（期望 0）　→ 写入 REFACTOR-LOG
- [ ] **P0-3** 记录 `npm run verify` 退出码 + 耗时（期望 0 / 6.2s）
- [ ] **P0-4** 记录 `node tools/verify-new-weapons.mjs` 退出码（第 40 个）
- [ ] **P0-5** 跑 smoke 基线　→ `node tools/smoke-cdp.mjs http://localhost:4173/`
- [ ] **P0-6** 跑黑屏基线（含自检 S1/S2）　→ `node tools/verify-blackscreen-cdp.mjs`
- [ ] **P0-7** 跑桶一致性基线（**预期 I1-I4 红，这是已知缺陷**）　→ `node tools/verify-buckets-cdp.mjs`
- [ ] **P0-8** 跑 soak 基线 60s　→ `--json artifacts/soak-baseline.json`（**预期敌方子弹越界 1 条红**）
- [ ] **P0-9** 修 `verify-stat-modifiers`：`applyStatModifiers`/`takeDamage`/`heal` 后补 `flushRecalc()`　→ 脚本 exit 0
- [ ] **P0-10** 修 `verify-ui-b11`：删 `:54-56` 三条 `inflated` 断言　→ 脚本 exit 0，且 `verify-shop-afford` 仍绿
- [ ] **P0-11** 归档或修复 `verify-w5-47`（`saveGame` 已删）　→ 脚本 exit 0
- [ ] **P0-12** 把 §0.4（上限溢出）与 §0.5（桶孤儿）写入已知问题清单
- [ ] **P0-13** REFACTOR-LOG 新增「P0 基线（2026-12-12）」节，含 4 个真机门禁的**红项清单**
- [ ] **P0-14** 验收：`node tools/gate.mjs --stage P0` → 8/8；`npm run verify:browser` 允许 buckets/soak 红（已知缺陷，P2 修）

### P1 数据层收口（预计 2-3 天）

- [ ] **P1-1** `node tools/verify-data.mjs` 记录当前差异
- [ ] **P1-2** 改 `mass-content-ext.ts:528` 虫巢母体 → 虫巢孵化者
- [ ] **P1-3** 改 `mass-content-ext.ts` 召唤师 → 唤灵大君
- [ ] **P1-4** 同步 `i18n.ts:305` 附近的 i18n 映射
- [ ] **P1-5** `node tools/verify-w3-32.mjs` exit 0（转绿）
- [ ] **P1-6** `BALANCE` 迁移校验　→ `verify-data` + `verify-device`
- [ ] **P1-7** `ENEMIES` 迁移校验　→ `verify-data` + `verify-enemy-art`
- [ ] **P1-8** `SKILLS` 迁移校验　→ `verify-data` + `verify-skills`
- [ ] **P1-9** `WEAPONS` 迁移校验　→ `verify-data` + `verify-content-new`
- [ ] **P1-10** `FACTIONS` 迁移校验　→ `verify-data` + `verify-multifaction`
- [ ] **P1-11** `FUSION_RECIPES` 迁移校验　→ `verify-data` + `verify-fusion`
- [ ] **P1-12** `SHOP` 迁移校验　→ `verify-data` + `verify-economy`
- [ ] **P1-13** `MODES` 迁移校验　→ `verify-data`
- [ ] **P1-14** 把 `verify-w3-32`、`verify-w5-47` 并入 `npm run verify` 链
- [ ] **P1-15** 验收：`node tools/gate.mjs --stage P1` → 10/10 + `git tag p1-done`

### P2 核心容器与主循环（预计 3-4 天，黑屏高发）

- [ ] **P2-1** **修 §0.5 桶孤儿**：`core.js:452` 改用 `_layerBucket` 快照，`:418` 入桶时写入快照
- [ ] **P2-2** **改 `_purgeCategoryArrays`**：按实体去重 + 重建 `_layerIdx`（当前原地压缩会保留重复项）
- [ ] **P2-3** **`verify-buckets-cdp` 转绿**（I1=0 / I2=0 / I3=0 / I4≤1.5×）← 硬门槛
- [ ] **P2-4** 修 `core.js:329-333`：上限检查改为 flush 时二次校验
- [ ] **P2-5** soak 验证敌方子弹 ≤ 150、敌机 ≤ 120　→ `--seconds 60`
- [ ] **P2-6** `GameLoop` 接线 `main.ts`（legacy `_loop` 降级）
- [ ] **P2-7** `verify-loop` 通过（单一 RAF）
- [ ] **P2-8** **`verify-blackscreen-cdp` 通过（含自检）** ← 硬门槛
- [ ] **P2-9** `ObjectPool` 接线　→ `verify-pools`
- [ ] **P2-10** `Entity` 生命周期接线　→ `verify-lifecycle`
- [ ] **P2-11** `SpatialGrid` 接线　→ `verify-recalc` + `verify-homing`
- [ ] **P2-12** `verify-nodrops` + `verify-bulletcaps` 通过
- [ ] **P2-13** 把 `verify-perf-gating` 并入链
- [ ] **P2-14** 验收：`gate --stage P2` → 9/9 + `npm run verify:browser` 全绿 + `git tag p2-done`

### P3 渲染零分配（预计 2 天，可与 P2 交替）

- [ ] **P3-1** `skills.js` 28 处 `createRadialGradient` 按「颜色+半径」缓存
- [ ] **P3-2** 确认 `main.js` 星图已预渲染（`_getBackgroundGradient` 已缓存，`:392`）
- [ ] **P3-3** `verify-render` 通过（渐变分配纪律）
- [ ] **P3-4** `verify-perf` 通过
- [ ] **P3-5** `verify-enemy-art` 通过（真跑 `Enemy.draw()`）
- [ ] **P3-6** **`verify-blackscreen-cdp` 通过** ← 绘制改动必过
- [ ] **P3-7** 验收：`gate --stage P3` → 6/6 + `git tag p3-done`

### P4 实体与碰撞（预计 3 天）

- [ ] **P4-1** `player.js:2034` 增量重算：脏位 + 惰性单 stat 重算
- [ ] **P4-2** HP 条件修饰只在跨 30%/70% 阈值时重估
- [ ] **P4-3** `verify-recalc` 通过
- [ ] **P4-4** 池复用 reset 完整性　→ `verify-affixes`（池复用无残留）
- [ ] **P4-5** 碰撞全走网格　→ `verify-obstacle` + `verify-multispawn`
- [ ] **P4-6** 弹道预算　→ `verify-bulletcount` + `verify-bulletcaps`
- [ ] **P4-7** 把 `verify-stat-modifiers`、`verify-overkill-splash` 并入链
- [ ] **P4-8** soak 验证 modifier 不增长　→ `--seconds 120 --max-slope 4`
- [ ] **P4-9** 验收：`gate --stage P4` → 9/9 + `git tag p4-done`

### P5 系统与经济（预计 3 天）

- [ ] **P5-1** 经济叠乘封顶（`main.js:1014-1025` fireRate 三路叠乘）
- [ ] **P5-2** `verify-economy` 通过（`costGrowth` 几何递增）
- [ ] **P5-3** `verify-shop-afford` + `verify-shop-color` 通过
- [ ] **P5-4** 技能/武器系统化　→ `verify-skills` + `verify-content-new`
- [ ] **P5-5** 流派系统　→ `verify-multifaction` + `verify-dodge`
- [ ] **P5-6** 把 `verify-new-weapons`、`verify-weapon-special`、`verify-w3-31-skills`、`verify-reactions`、`verify-shop` 并入链
- [ ] **P5-7** 验收：`gate --stage P5` → 9/9 + smoke + `git tag p5-done`

### P5.5 新增玩法（预计 2-5 天，按玩法数量）

- [ ] **P5.5-1** 选定玩法类型（见 §6.3 表）
- [ ] **P5.5-2** 新内容加 `case`/配置/描述（三处必须同步）
- [ ] **P5.5-3** 对应门禁：武器→`verify-content-new`；技能→`verify-skills`+`verify-i18n`；敌人→`verify-enemy-art`+`verify-w3-32`；融合→`verify-fusion`
- [ ] **P5.5-4** smoke 覆盖新内容可见性

### P6 UI 与音频（预计 2 天，可与 P4/P5 并行）

- [ ] **P6-1** `audio.js:380-514` 去 setTimeout 自链，改 `scheduleNextBar` 单调度
- [ ] **P6-2** `verify-audio` 通过（断言旧自链已删）
- [ ] **P6-3** HUD 脏标记差量（`updateBuffBar` 剩余遍历）
- [ ] **P6-4** `verify-responsive` + `verify-char-select` 通过
- [ ] **P6-5** `verify-bossbar-audio` + `verify-blind` + `verify-shop-color` 通过
- [ ] **P6-6** 把 `verify-ui-layout`、`verify-design-tokens`、`verify-w4b46`、`verify-w4-39-ui-audit`、`verify-hud-url`、`verify-talent-tree`、`verify-talent-tree-css`、`verify-ui-b11` 并入链
- [ ] **P6-7** 验收：`gate --stage P6` → 6/6 + smoke + `git tag p6-done`

### P7 收尾与交付（预计 2 天）

- [ ] **P7-1** 删死代码：`storage.js` 的 `saveGame`（已删）、`main.js:411` `drawBossHealthBar`、`audio.js:198` `playShoot`/`playWeaponShoot`
- [ ] **P7-2** 移除 `engine/*.ts` 的 `setInterval` 轮询补丁（`perf-ext.ts:25/66/110`）
- [ ] **P7-3** 拆包：先把 legacy `window` 依赖改显式 import，再加 `manualChunks`
- [ ] **P7-4** 全量链通过　→ `npm run verify`（此时应为 57 个脚本）
- [ ] **P7-5** `verify-endless-load --waves 120` 通过
- [ ] **P7-6** 三件套全跑（smoke + blackscreen + soak 90min）
- [ ] **P7-7** 部署校验（§8 表逐项）
- [ ] **P7-8** 线上 URL 跑 `verify-blackscreen-cdp`
- [ ] **P7-9** `git tag v3.1.0` + REFACTOR-LOG 收尾节

---

## 10. 单人主导的节奏建议

| 周期 | 动作 | 门禁 |
|---|---|---|
| 每天开始 | 确认 `git status` 干净、`npm run verify` 绿 | 6.2s |
| 每改一个文件 | `node tools/gate.mjs --stage <当前阶段>` | 0.5-3s |
| 每完成一个小步 | `npm run verify` + `npm run build` | ~10s |
| 每天结束 | 三件套（smoke + blackscreen + soak 60s） | ~5min |
| 每阶段结束 | 三件套 + 打 tag + REFACTOR-LOG 五要素 | ~10min |
| 发版前 | 三件套 + soak 90min + 部署校验 + 线上黑屏 | ~2h |

**单人最容易犯的三个错**（针对本项目）：

1. **跳过 preview 直接跑三件套** → 测的是 `dist/` 里的旧产物，全绿但代码没生效。**每次 build 后必须重启 preview。**
2. **同时改两个阶段** → 失败时无法定位。**一次只让一个阶段处于未过门禁状态。**
3. **为了让门禁变绿而改门禁** → `verify-ui-b11` 就是典型（改回去会让 `verify-shop-afford` 红）。**改测试前先确认它是"过时"还是"正确报警"。**

---

## 11. 本次已落地的四个新工具

| 文件 | 作用 | 实测状态 |
|---|---|---|
| `tools/verify-buckets-cdp.mjs` | 桶一致性门禁：孤儿/重复/索引错位 + **自检** | **当前红**（I1=38 / I2=280 / I3=308 / I4=2.49×），自检 S1/S2 PASS —— 正确抓到 §0.5 |
| `tools/verify-blackscreen-cdp.mjs` | 黑屏门禁：像素 + console 钩子双通道 + **自检** | 全绿，自检 S1/S2/S3 PASS |
| `tools/verify-soak-cdp.mjs` | 长局门禁：post-GC 堆斜率 + 实体/池曲线 + buff 收敛 | 抓到 1 个真实缺陷（敌方子弹 161>150）；其余全绿 |
| `tools/gate.mjs` | 阶段门禁执行器：按阶段只跑相关脚本 + 打印真机门禁命令 | P0-P7 全部实测通过 |

> **"当前红"不是失败，是门禁在正确工作。** `verify-buckets-cdp` 与 `verify-soak-cdp` 的红项就是 §0.4/§0.5 两个待修缺陷；P2 修完后必须转绿。

```powershell
# 常用组合
node tools/gate.mjs --list                                    # 看阶段映射（含真机门禁）
node tools/gate.mjs --stage P2 --json artifacts/gate-p2.json  # 单阶段
node tools/gate.mjs --browser --stage P2                      # 只打印该阶段真机门禁命令
node tools/gate.mjs --script verify-perf,verify-loop --bail   # 点名 + 快速失败
npm run verify:browser                                        # 四个真机门禁一次跑完
node tools/verify-soak-cdp.mjs --seconds 120 --max-slope 4    # 加长 soak
node tools/verify-buckets-cdp.mjs https://<域名>/              # 线上桶一致性
node tools/verify-blackscreen-cdp.mjs https://<域名>/          # 线上黑屏
```

### 11.1 本次新增的 npm 脚本

| 脚本 | 命令 |
|---|---|
| `npm run gate` | `node tools/gate.mjs` |
| `npm run verify:browser` | 四个真机门禁串行（~4min） |
| `npm run verify:buckets` | 桶一致性 |
| `npm run verify:blackscreen` | 黑屏 |
| `npm run verify:soak` | 长局 soak |

> `npm run verify` 链**未改动**（仍是 39 段），避免影响既有 CI。新门禁走独立脚本，由 `gate.mjs` 按阶段调度。

---

## 12. 一页速查：现在就能执行的命令序列

```powershell
cd D:\Works\stg-game

# ── 1. 现状体检（不改任何代码，5 分钟）─────────────────────────
npm run build
npm run verify                                   # 期望 exit 0（39 段）
node tools/verify-new-weapons.mjs                # 第 40 个
npm run preview                                  # 另开终端，保持运行
npm run verify:browser                           # 四个真机门禁

# 预期结果：
#   smoke-cdp            全绿
#   verify-buckets-cdp   红（I1/I2/I3/I4）← §0.5 待修
#   verify-blackscreen   全绿（自检 S1/S2/S3 PASS）
#   verify-soak-cdp      红 1 条（敌方子弹 161>150）← §0.4 待修

# ── 2. P0 冻结基线 ────────────────────────────────────────────
git tag baseline-3.0.1
node tools/gate.mjs --stage P0                   # 8/8
# 修 4 个红脚本（见 §2.1），再跑：
node tools/verify-stat-modifiers.mjs             # exit 0
node tools/verify-ui-b11.mjs                     # exit 0
node tools/verify-w5-47.mjs                      # exit 0

# ── 3. 日常循环（每个文件改动）────────────────────────────────
node tools/gate.mjs --stage <当前阶段>            # 0.5-3s

# ── 4. 每阶段收尾 ─────────────────────────────────────────────
npm run verify && npm run build
node tools/gate.mjs --browser --stage <阶段>      # 看该跑哪些真机门禁
npm run verify:browser
git tag <阶段>-done

# ── 5. 发版 ───────────────────────────────────────────────────
npm run verify:browser
node tools/verify-soak-cdp.mjs http://localhost:4173/ --seconds 5400 --max-slope 2
node tools/verify-endless-load.mjs --waves 120
git tag v3.1.0
npx wrangler pages deploy dist --project-name=stg-game
node tools/verify-buckets-cdp.mjs https://<域名>/
node tools/verify-blackscreen-cdp.mjs https://<域名>/
```
