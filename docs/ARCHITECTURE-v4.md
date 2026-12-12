# ARCHITECTURE-v4：星域战机（Star Domain STG）目标架构与重构路线

> 版本：v4 目标架构（面向 v3.0.1 现状）
> 编写日期：2026-12-12
> 输入证据：`README.md`、`docs/REFACTOR-AUDIT.md`、`docs/REFACTOR-LOG.md`、`docs/homing-benchmark.md`、`DIAGNOSIS-stg-v3.0.1.md`、`src/main.ts`、`src/core/*`、`src/pools/*`、`src/entities/Entity.ts`、`src/adapters/*`、`src/engine/bootstrap.ts`、`src/legacy/*`（22 文件 / 54,989 行）、`dist/` 产物、`tools/*.mjs`（64 个）
> 本文只定义架构与路线，不改任何 `src/` 代码。所有文件行号以本次实测磁盘内容为准。
> 部署目标：Cloudflare 纯静态（无 Node 服务端运行时）。

---

## 0. 结论摘要：十一条决策

| # | 决策 | 一句话理由 |
|---|---|---|
| D1 | 按**环**纵向切，不按 legacy 模块横向切 | legacy 之间 0 条 import、1,759 处 `window.*`，按模块切会造出 22 个适配器 |
| D2 | 五环 = 内容 / 模拟 / 渲染 / 场景 / 存档，依赖只允许单向 | 新层 TS 共 9,673 行，**6,592 行（68%）不在运行时路径上**；只有 `DeviceProfile`/`PoolRegistry`/`season-pass` 真接上了 |
| D3 | 实体身份改为**句柄（slot+generation）**，不再用对象引用做注册表键 | 三套反向指针 `_arrayIdx`/`_catIdx`/`_layerIdx` 是黑屏与幽灵实体的共同根因 |
| D4 | `drawLayer` 由 `kind` **派生**，不可写 | 入桶钳制 / 移除用当前值 / 绘制用原值，三处判据分裂 |
| D5 | 池改为**租约制**：拒绝即返回 0，调用方必须显式处理 | 当前超容量静默丢弃（`core.js:520-524` → 120 秒丢 1,820 个敌人） |
| D6 | 模拟**定步长 60Hz + 有界追帧（≤3）+ 单实体异常隔离** | 现在任一实体抛错就整帧 `_update` 提前返回（黑屏 + 不可移动） |
| D7 | 渲染读**快照**，不读活对象；按样式批处理，禁止逐实体 `save/restore` | 当前同实体单帧最多被画 17 次（overdraw 5.2x） |
| D8 | 内容 = **4 张注册表 + 27 个内核 + 11 个特例 + 1 条 Modifier 通道**，替代 372 个行为 `switch` case（其中 11 个已是死分支） | 203 技能 action / 81 武器 pattern / 88 敌人行为 case，实测可归并到 27 个内核（§6.1） |
| D9 | 场景 = **SceneStack（会话级）+ Arena（局内级）** 两层 | 20 个 DOM 屏靠 `display:flex/none` 手工切换，状态散在 5 个全局布尔 |
| D10 | 存档 = **全局 schemaVersion + 显式迁移链 + 提交点写入** | 现在 18 个 key、7 个互不相干的 `_VERSION`、1 个无版本号，无法安全演进 |
| D11 | 部署留在 **Pages**；内容切为独立 hash chunk；加**字节预算门禁** | CF 限额是 20,000 文件 / 25 MiB 单文件，不是瓶颈；瓶颈是首帧字节与解析 |

**一句话**：v3.0.1 的问题不是"缺新引擎"，而是**新引擎已经写完了模型、却一行都没接上**。从 `src/main.ts` 走 import 图，可达 35 个模块，其中 TS 只有 13 个（3,081 行）；另外 20 个 TS 模块（6,592 行）连 Rollup 都看不到，只服务 `tsc --noEmit` 和 grep 型 verify。真正跑的还是 54,989 行全局耦合的 legacy。所以架构工作的第一件事不是"继续写新引擎"，而是**先定义环、再定契约、删掉误导读者的空壳、最后整体换心**。

---

## 1. 现状测量（决定架构的事实）

### 1.1 双轨的真实比例

| 维度 | legacy | 新层 | 结论 |
|---|---|---|---|
| 代码量 | 22 文件 / 54,989 行 | `src/**/*.ts` 9,673 行（其中 `src/data` 5,245） | 新层占 15% |
| import 边 | **0** 条（`^\s*(import\|export)\s` 全仓 0 命中） | 正常 ESM | legacy 无静态依赖图 |
| 全局引用 | 1,759 处 `window.*`，81 个不同全局名，`GAME_CONFIG` 裸引用 360 处 | — | 耦合靠运行时字符串 |
| 打进产物 | 是（`assets/index-*.js` 1,308.0 KB → 313.8 KB gzip） | **部分** | 见 1.2 |

### 1.2 "新引擎层"实际是空壳（关键发现）

在 `dist/assets/index-*.js` 中逐串探测：

| 模块 | 探测串 | 结果 |
|---|---|---|
| `src/core/GameLoop.ts` | `_boundLoop` | **不在产物中** |
| `src/core/Renderer.ts` | `GradientCache` / `drawLayered` / `LayerId` | **不在产物中** |
| `src/core/EventBus.ts` | 无引用方 | **不在产物中** |
| `src/entities/Entity.ts` | `resetForReuse` / `poolToken` / `DRAW_LAYER_LABELS` | **不在产物中** |
| `src/core/DeviceProfile.ts` | `deviceProfile` | 在产物中（`main.ts:6` 唯一接线） |
| `src/pools/ObjectPool.ts` / `PoolRegistry.ts` | `poolRegistry` | 在产物中（`main.ts:7`）；`ObjectPool` 仅被 `PoolRegistry` 的类型引用带进来，无实际池实例 |
| `src/data/*`（5,245 行） | `机械迁移` / `PLASMA_GUN` | **不在产物中**（无运行时导入方） |
| `src/adapters/*` | `installGlobal` | **不在产物中**（全仓 0 个导入方，`game-config.ts:28` 仍是注释掉的 TODO） |

**用可达性做交叉验证（从 `src/main.ts` 走 import 图）**：

```
可达：35 个模块 —— 其中 TS 仅 13 个 / 3,081 行，其余 22 个全是 src/legacy/*.js
不可达：20 个模块 —— 全部是 TS / 6,592 行
   src/adapters/{index,game-config}.ts
   src/core/{EventBus,GameLoop,Renderer,Time}.ts
   src/data/*（13 个文件）
   src/entities/Entity.ts
```

**架构含义**：新层 TS 共 9,673 行，其中 **6,592 行（68%）不在任何运行时路径上**；真正接进游戏的只有 `DeviceProfile`（设备分级）、`PoolRegistry`（给 F2 面板读统计）、`season-pass`（独立功能）。所以 v3 的"重构一半"更准确的描述是：**已经写完了新架构的模型，但一行都没接上**。继续往里加代码，只是在扩大这个平行世界。这是必须在 v4 里被显式终结的状态。

### 1.3 耦合入度（决定拆除顺序的唯一依据）

对 `src/legacy/*.js` 做全局名定义/引用统计（跨文件引用才算消费者）：

```
全局名            定义于              消费者文件数   总引用
game              core.js                  14        445
ParticleSystem    particles.js             11        412
GAME_CONFIG       config.js                11         55
ui                ui.js                     7        107
SkillManager      skills.js                 1          6
WeaponManager     weapons.js                1          6
handleEnemyKilled main.js                   1          6
（另有 60 个全局消费者 ≤ 1）
```

**结论**：81 个全局里有 60 个只被 0~1 个文件消费，看起来"很容易切"，但**切它们毫无收益**——真正的耦合面是 4 个超级全局（`game` / `ParticleSystem` / `GAME_CONFIG` / `ui`，合计 1,019 处引用）。按模块迁移会反复撞这 4 个，最后还是要在同一处重写。**这是 D1 的全部理由。**

### 1.4 实体注册表的三套反向指针（黑屏与幽灵的总根因）

| 指针 | 写入点 | 移除点 | 失效条件 |
|---|---|---|---|
| `_arrayIdx` | `core.js:304`、`1112` | `core.js:1091-1103` | `addEntity` 置 `null`（`301-306`）→ 同帧复用时 flush 找不到 |
| `_catIdx` | `core.js:403-410` | `core.js:435-447` | 800 上限驱逐不修（`351-375`）→ 幽灵留分类数组 |
| `_layerIdx` | `core.js:419` | `core.js:451-469` | 移除用**当前** `drawLayer` 找**入桶时**的桶 → 必然 -1 → 条目永久滞留 |

`_draw`（`core.js:1228-1235`）按桶遍历且**不去重**，所以滞留条目 = 重复绘制。`DIAGNOSIS-stg-v3.0.1.md` 已经量化：7200 帧后 `桶条目/实体 = 3.30x`，overdraw `5.20x`，单实体单帧最多绘制 17 次。

**架构含义**：这不是三个 bug，是"同一份归属信息被三个可变字段分别近似"。任何补丁（记录 `_layerAt`、`addEntity` 先摘除、`_draw` 去重）都是给错误模型打补丁。v4 必须让**归属只有一份**。

### 1.5 绘制层语义有 4 个互相矛盾的版本

| 来源 | 层2 | 层3 | 层4 | 层5 |
|---|---|---|---|---|
| `core.js:1216-1222` 注释 | 敌人子弹 | 敌人 | 玩家子弹 | 玩家 |
| `src/core/Renderer.ts:27-36` `Layers` | enemyBullets | playerBullets | player | enemies |
| `src/entities/Entity.ts:68-77` `LABELS` | 敌人子弹 | 玩家子弹或敌人 | 玩家 | 敌人 |
| **运行时实际赋值** | `Destructible`(enemies.js:7761) | `Enemy`(enemies.js:168) | `playerBullet`(bullets.js:53) / `WingmanDrone`(items.js:1166) | `Player`(player.js:1565) / `enemyBullet`(bullets.js:53) / `Obstacle`(obstacles.js:79) |

运行时把**玩家、敌方子弹、障碍物放在同一层 5**，z 序由数组顺序决定 → 会抖。`verify-bulletcaps.mjs` 断言的"敌弹 5 高于玩家 4"在源码里并不成立。

### 1.6 内容规模 vs 内核数量（内容管线的全部依据）

| 内容 | 数量 | 对应 `switch` case | 实际参数签名数 | 单次使用占比 |
|---|---|---|---|---|
| 技能 | 442 条（config）/ 189 个不同 action / 226 次使用 | `skills.js` 203 个 `case` | — | 166 个 action 只用 1 次；Top-10 占 15%，Top-60 占 43% |
| 武器 | 65 基础 + 扩展 | `weapons.js` 81 个 `case` / 61 个 pattern | **20 种**参数签名 | 61 个 pattern 中 57 个只用 1 次 |
| 敌人行为 | 39 个 `ai` 值 + 16 个 `movementPattern` + 5 个 `aiBehavior` + 22 个 `specialAttack` | `enemies.js` **88** 个 `case`（45+16+5+22） | — | `aiBehavior` 5 个与 `movementPattern` **完全重名**，是同一概念的两次实现 |
| 敌人美术 | 59 基础 + 33 扩展 = 92 | 59 个 `case` | — | **33 个扩展敌人无 case，全部落到 `default: _drawFighter`** |
| 流派 | 88 | — | — | — |

**这张表是 v4 内容管线的地基**：189 个 action 不是 189 种行为，是**14 个效果原语 × 参数**；61 个 pattern 不是 61 种弹道，是 **20 种参数签名**；88 个敌人行为 case 里有 5 个是重名重复。**372 个行为 case 可归并为 27 个内核 + 8 个必须保留的特例**（推导见 §6.1）。

同时暴露一个现存缺陷：`mass-content-ext.ts` 往 `cfg.ENEMIES` 注册了 33 个新敌人（`ext_nen_*` 22 个、`boss_ext_*` 8 个、`boss_final_*` 3 个），并写进 `cfg.WAVES.enemyPool`（`mass-content-ext.ts:437/576/746/781`）——**它们会真的刷出来，但没有任何专属美术**。这解释了"敌人美术不够"的一部分体感。

### 1.7 难度曲线被 12 个独立旋钮乘了 5 个文件

| 旋钮 | 位置 |
|---|---|
| `hpScale = min((1+diff*0.06)², cap)` | `enemies.js:137-138` |
| `× game.hpMultiplier` | `enemies.js:140` |
| `× (1+(enemyLevel-1)*0.08)` | `enemies.js:141` |
| `damage × (1+diff*0.04) × (1+(enemyLevel-1)*0.05)` | `enemies.js:145` |
| Boss `Math.pow(1+wave*0.06,2) × 1.35 × bossHpMultiplier` | `enemies.js:7285-7288` |
| 中 Boss `Math.pow(1+wave*0.05,1.8)` | `enemies.js:7330` |
| `_applyEndlessEnemyModifiers`（`_hasRegen`/`_isVolatile`，30 波后概率挂） | `main.js:236-250` |
| `postWave30DiffScale` / `postWave50HpScale` / `postWave30SpawnAccel` | `config ENDLESS_MODE`，又被 `mass-content-ext.ts:915-919` 覆写 |
| `DIFFICULTY_EARLY_RATE/MID_RATE/LATE_RATE`、`LATE_DIFFICULTY_SCALE`、`EARLY_HP_MULTIPLIER` | `BALANCE` |
| `DIFFICULTY.enemyHpMult`、`DIFFICULTY_MODES.multipliers.enemyHp` | `data/modes.ts` |
| `CHALLENGES.rules.hpMultiplier/enemyHpMultiplier` | `data/modes.ts` |
| `spawnInterval = base/(1+diff*0.05)`、`_getMaxEnemiesOnScreen` = base+wave/4 封顶 32 | `enemies.js:6581`、`enemies.js` cap 段 |

**这就是"割草爽游但要保留难度曲线"做不出来的原因**：曲线不是一个函数，是 12 个乘法点。任何一次调参都会和另外 11 个互相干扰，无法回答"第 40 波应该多硬"。

补两条更要紧的：

1. `DIFFICULTY`（3 级，`config.js:3716-3734`，字段 `enemyHpMult`/`enemyDamageMult`/`spawnRateMult`）**在全仓没有任何读取点** —— `grep DIFFICULTY\.` 与 `DIFFICULTY_MODES\.` 在 `src/` 下 0 命中。也就是说"普通/困难/地狱"这套定义是**纯死数据**；真正影响难度的是 `game.hpMultiplier`（12 处读写）与 `DIFFICULTY_MODES`（同样 0 读取）。
2. `_applyChallengeRules`（`main.js:265-308`）只认 11 个规则键（`weaponSlots` / `hpMultiplier` / `attackMultiplier` / `speedMultiplier` / `defense` / `regenPerSec` / `timeScale` / `enemyHpMultiplier` / `enemyCountMultiplier` / `dropRateMultiplier` / `xpMultiplier`），而 `CHALLENGES` 数据里实际用到 **20 个键**。**9 个键永远不会生效**：`maxWeaponSlots`、`skillEffectBonus`、`noWeapons`、`passiveDamageBonus`、`hpMult`、`damageMult`、`enemyBulletMult`、`playerSpeedMult`、`randomizeEvery`。

即 `one_weapon`（单武器）、`pacifist`（不能射击）、`glass_cannon`（50% 生命 200% 伤害）、`bullet_hell`（3 倍子弹）、`chaos`（每 60 秒随机）这 5 个挑战模式**在运行时是空壳**——选它和选普通没有区别（除了 `one_weapon` 至少还有 `weaponSlots` 那半条）。

所以"难度"在代码里有 **4 套字段命名、2 套数据集、1 套完全不被读取、9 个挑战规则键无效**。这是 §6.4 把"内容-行为对应关系"做成构建期校验的最强动机：**这类"数据写了但没人读"的缺陷，靠 grep 型 verify 永远抓不到，只有 schema 校验能抓。**

### 1.8 死分支清单（迁移前必须先标注）

有些能力在代码里存在、在 verify 里被断言、在文档里被宣传，但**内容永远触发不到**：

| 位置 | 死分支 | 证据 |
|---|---|---|
| `_applyMovementPattern` | `tracking`、`randomWalk`、`spiral`、`vFormation`、`uFormation`、`aggressive`、`charger`、`orbiter`、`flee`、`support`（**10 / 16**） | 遍历 `ENEMIES` + `mass-content-ext` 的 `movementPattern`，实际只出现 `sineWave/zigzag/figure8/diveBomb/linear/circular` |
| `_applyAIBehavior` | `charger`、`orbiter`、`flee`、`support`（**4 / 5**） | 全仓只有 `berserker` 的 `aiBehavior: 'aggressive'`（`config.js:3062`） |
| `_executeAI` | `spiral`（**1 / 45**） | 无任何 `ENEMIES.ai === 'spiral'` |
| `specialAttack` | 顶层字段 0 引用，仅 `phases[].specialAttack` 有 19 个 | 唯一入口是阶段切换 |
| `weapons.js` pattern | 61 个中 57 个只被 1 把武器使用 | 参数签名只有 20 种 → 其余是命名皮肤 |

**架构含义**：迁移工作量应基于"可达分支"而不是"代码行数"。同时这些死分支的存在说明**内容与行为的对应关系没有任何自动校验**——这正是 §6.4 构建期校验要解决的问题（`gate-content` 会断言"每个 kernel/分支至少被 1 条内容引用，否则报错或要求显式 `@allow-dead`"）。

### 1.9 上限在"入队时"检查，"落地时"不再校验（突发溢出）

`addEntity`（`core.js:301-377`）在**入队**时检查上限：

```js
if (cat === 'enemy' && this.enemies.length >= limits.enemies) { reject(); return; }   // :328
```

但实体真正进入 `enemies` 是在 `_update` 的 flush（`core.js:1109-1116`）。同一帧内批量 `addEntity` 时，每个调用读到的 `this.enemies.length` 都是**旧值**，于是"逐个检查通过 → 全部入队 → 一次性落地"造成突发溢出。

`agent-3` 的 soak 已实测到：敌弹峰值 **161 > 配置 150**，敌人峰值冲到 **940（11.8× 于 80 上限）**。

**架构含义**：这不是"检查写错了"，而是**预算被放在错误的层**。上限是"世界容量"的属性，检查却放在"调用方请求"的入口。§3.4 的租约制把这个顺序倒过来：`lease()` 直接递增已用量并判断，落地顺序无关，所以**突发不可能发生**——不需要"落地时二次校验"这种补丁。

### 1.10 门禁的规模与质量

- `tools/` 磁盘 **64** 个 `.mjs`，`npm run verify` 链 **39** 个，**25 个游离在链外**（含 `verify-perf-gating`、`verify-stat-modifiers`、`verify-reactions`、`verify-overkill-splash` 等）。其中 `verify-stat-modifiers`、`verify-ui-b11`、`verify-w3-32`、`verify-w5-47` 四个处于**长期红/抛异常**状态，且其中 `verify-ui-b11` 与 `verify-shop-afford` 的断言**互相矛盾**（前者要求 `inflated` 类存在，后者要求它已删除）。所以在 v3.0.1 的语境下，"全绿"并不等于正确——需要先做一次"哪些断言仍然代表意图"的清算。
- 主干断言仍是 grep/正则，无法拦性能与行为退化（AUDIT 第 3 节已自认）。
- 新增的 `bench-soak.mjs`（agent-3 产出）是第一个**行为量化**工具，v4 必须把它升级为门禁而不是旁证。
- **`tsc --noEmit` 通过 ≠ 代码在生产运行**：§1.2 的 20 个不可达模块全部参与类型检查，也都"绿"，但一行都不执行。类型检查给出的是"模型自洽"，不是"系统可用"。

---

## 2. 五环分层：边界与依赖方向

### 2.1 环的定义与所有权

```
┌──────────────────────────────────────────────────────────────┐
│  环外：宿主 Shell（index.html + src/shell）                    │
│  DOM 骨架 / canvas 元素 / 可见性 / 指针事件 / 音频解锁 /          │
│  SW 注册 / 全局错误边界。无游戏规则。                            │
└───────────────────────────┬──────────────────────────────────┘
                            │ 只依赖 R4
┌───────────────────────────▼──────────────────────────────────┐
│  R4 场景（Scene）                                              │
│  SceneStack（会话级）· Arena（局内级）· InputRouter · 暂停仲裁   │
└───┬───────────────┬───────────────┬───────────────┬──────────┘
    │               │               │               │
    ▼               ▼               ▼               ▼
┌────────┐   ┌────────────┐   ┌──────────┐   ┌──────────────┐
│ R2 模拟 │   │ R3 渲染    │   │ R5 存档  │   │ R1 内容      │
│ Sim    │   │ Render     │   │ Save     │   │ Content      │
└───┬────┘   └──────┬─────┘   └────┬─────┘   └──────┬───────┘
    │               │              │                │
    └───────────────┴──────────────┴────────────────┘
                            │ 全部只读依赖
                     ┌──────▼───────┐
                     │ R1 内容（叶子）│
                     └──────────────┘
```

| 环 | 拥有 | 明确不拥有 |
|---|---|---|
| **R1 内容** | 敌人/武器/技能/流派/场景/波次的**定义**与**行为描述符**；id 命名空间；校验 schema；版本号 | 任何函数副作用、`Math.random`、时间、DOM |
| **R2 模拟** | 实体注册表与池、空间索引、定步长时间、战斗裁决、刷怪导演、威胁模型、经济结算 | canvas、DOM、`localStorage`、`Date.now`、直接 `Math.random`（用注入的 `Rng`） |
| **R3 渲染** | 快照投影、批处理、渐变/字形缓存、美术描述符→路径、层序 | 写任何模拟状态、读活实体字段（只读快照） |
| **R4 场景** | SceneStack、Arena 计划、输入路由、暂停/降速仲裁、UI 挂载 | 直接改实体、直接写档 |
| **R5 存档** | `schemaVersion`、迁移链、提交点、校验、容错降级 | 持有运行时对象引用（只收普通数据快照） |

### 2.2 依赖方向（硬规则）

```
R1  ←  R2
R1  ←  R3
R1  ←  R4  →  R2, R3, R5
R1  ←  R5
R1  ←  R0(Shell)
禁止：R1 → 任何；R2 → R3/R4/R5；R3 → R2 的写 API；R5 → R2/R4 的运行时类型
```

**强制手段（三道，缺一不可）**：

1. **目录即边界**：`src/content`、`src/sim`、`src/render`、`src/scene`、`src/save`、`src/shell`。禁止 `src/<ring>` 之外出现这三者互相 import 的路径。
2. **`dependency-cruiser` 规则**（devDependency，不进产物）：
   ```js
   // .dependency-cruiser.cjs（节选）
   forbidden: [
     { name: 'content-is-leaf', severity: 'error',
       from: { path: '^src/content' }, to: { pathNot: '^src/content' } },
     { name: 'sim-no-ui', severity: 'error',
       from: { path: '^src/sim' }, to: { path: '^src/(render|scene|save|shell)' } },
     { name: 'render-no-sim-write', severity: 'error',
       from: { path: '^src/render' }, to: { path: '^src/sim/(world|entities|director)' } },
     { name: 'no-legacy', severity: 'error',
       from: { path: '^src/(content|sim|render|scene|save)' }, to: { path: '^src/legacy' } },
   ]
   ```
3. **运行时守卫（dev only）**：`src/contracts/assert.ts` 导出 `assertRing(ring, api)`；各环的对外导出对象在 `import.meta.env.DEV` 下包一层冻结代理，越过边界的调用直接抛错并打到 `console.error`。生产构建下整段被 `define` 常量消除，零成本。

### 2.3 为什么是这五环（而不是六边形/洋葱的教科书画法）

- **六边形（Ports & Adapters）**：本项目的外部机制只有 3 个（Canvas 2D、WebAudio、localStorage），而且都在同一进程内、无网络、无服务端。给 3 个机制套端口层，收益是"可单测"，成本是每条绘制调用多一层间接 —— 对一个每帧 10k 次 draw call 的弹幕游戏，这层间接是不可接受的。**取舍：只对 R5 存档和 R2 的 `Rng`/`Clock` 做端口（这两个真的要替换/单测），渲染不套端口。**
- **纯洋葱（Domain 在内层）**：本项目的"领域"不是业务规则，是**实时数值与空间关系**。把 `Vec2`、`SpatialIndex`、`Pool` 当基础设施推到外层，会让内层无法表达碰撞 —— 这是概念倒置。**取舍：五环按"变化频率"分层，不按"抽象层级"分层。** 变化最快的（美术、内容、场景）在外，变化最慢的（实体/池/时间）在内。
- **微服务/事件驱动**：无服务端，全部在单线程内，跨环用同步调用 + 每帧一次的快照交接，事件总线只用于**跨会话边界**（存档提交、成就解锁、结算），不用于逐帧。

---

## 3. 实体与池：统一生命周期契约

### 3.1 身份：句柄替代对象引用

```ts
// src/sim/entity/id.ts
export type EntityId = number & { readonly __entityId: unique symbol };

/** 20 bit slot | 12 bit generation（上限 1,048,576 槽位，4,096 次复用轮转） */
export const enum IdBits { Slot = 20, Gen = 12 }
export const idOf = (slot: number, gen: number): EntityId =>
  (((gen & 0xfff) << IdBits.Slot) | (slot & 0xfffff)) as EntityId;
export const slotOf = (id: EntityId): number => id & 0xfffff;
export const genOf  = (id: EntityId): number => (id >>> IdBits.Slot) & 0xfff;
export const NO_ENTITY = 0 as EntityId;   // slot 0 + gen 0 保留为"无"
```

**规则**：任何跨帧保存、任何注册表、任何事件载荷里出现实体，一律是 `EntityId`，绝不是对象引用。

理由（三条，全部有现场证据）：
1. 对象引用无法检测"已被池复用" —— 当前 `_layerIdx=null` 后旧条目仍指向对象，于是被画的还是同一个对象（`DIAGNOSIS` §2.1 路径 B）。
2. 对象引用无法表达"已归还但句柄还在" —— 当前 `_deactivate()` 后子弹仍在 `playerBullets` 里直到 flush（`bullets.js:1021-1031`）。
3. 对象引用让"从 8 个桶 + 7 个分类数组移除"变成 15 次查找；句柄让归属只有 1 个位置。

### 3.2 世界唯一注册表

```ts
// src/sim/world/Registry.ts —— 只此一处持有"实体在哪一层"
export class Registry {
  private slots: (Entity | undefined)[] = [];
  private gens: Uint16Array = new Uint16Array(0);
  private free: number[] = [];
  private live = 0;

  /** 每类实体每层的绘制层由 kind 派生，不可写 */
  readonly layerOf: Uint8Array;      // kindId → layer(0..7)
  private byLayer: Int32Array[];     // layer → 本地 slot 序列（非对象引用）

  spawn(kindId: number, budget: Budget): EntityId { /* 见 3.4 */ }
  despawn(id: EntityId): void { /* 单点移除：清 slots / layer 序列 / 空间格 */ }
  alive(id: EntityId): Entity | undefined { /* gen 校验后才返回 */ }
}
```

**关键设计**：`layer` 从 `kindId` 查表（`layerOf[kindId]`），`kindId` 在 spawn 时写入且**不可变**（`readonly` 在类型层，dev 下用 `Object.defineProperty` 锁死）。`Registry.despawn` 是**唯一**能把实体从世界摘除的函数，它同时做四件事：

```ts
despawn(id) {
  const slot = slotOf(id);
  const e = this.slots[slot];
  if (!e || this.gens[slot] !== genOf(id)) { devAlert('stale-handle', id); return; }
  this.removeFromLayer(e.kindId, slot);   // 1. 层序列（用 kind 派生层，无从漂移）
  this.grid.remove(slot, e.x, e.y);       // 2. 空间索引
  this.bumpGen(slot);                     // 3. generation++
  e.resetAll();                           // 4. schema 驱动的全字段重置
  this.free.push(slot);                   // 5. 入空闲栈
  this.live--;
}
```

对比现状：现在是 `_uncategorizeEntity` + `removeEntity` + `returnToPool` + 三处指针修正 + 800 驱逐漏调 + `purge` 兜底，共 5 个入口 15 个失效点。v4 是 1 个入口 0 个失效点。

### 3.3 生命周期：四态，dev 下强校验

```ts
export const enum Life { Free = 0, Reserved = 1, Live = 2, Dying = 3 }
```

| 状态 | 在注册表 | 参与 update | 参与碰撞 | 参与绘制 | 可 lease |
|---|---|---|---|---|---|
| `Free` | 否（在空闲栈） | 否 | 否 | 否 | 是 |
| `Reserved` | 是（占槽，不在层序列） | 否 | 否 | 否 | 否 |
| `Live` | 是，在层序列 | 是 | 是 | 是 | 否 |
| `Dying` | 是，**仍在层序列** | **否** | 否 | **是**（死亡特效/淡出） | 否 |

三条不变量（dev 构建下每帧 O(1) 抽检，生产构建零成本）：
1. `Life === Live` ⟺ `id` 可在空间索引中查到。
2. `Life === Free` ⟹ `resetAll()` 后所有数值字段 ∈ {0, 哨兵}，所有引用字段 === null。
3. 同一 `slot` 的 `gen` 单调递增，且 `gen` 回绕时该 slot 不允许再被复用（直接丢弃并计数）。

`Dying` 是新增态，**解决一个现存矛盾**：`DIAGNOSIS` §3.4 描述的"看得见但打不死、还能撞你"的幽灵，本质是想画死亡特效又不想让它参与逻辑，而当前只能靠 `active=false`（等于全关）或 `active=true`（等于还在打）。四态把它拆开。

### 3.4 池：租约制 + 预算在获取处

```ts
// src/sim/pool/Pool.ts
export interface Budget { readonly cap: number; used: number; refused: number; }

export class Pool<K extends EntityKind> {
  constructor(
    readonly kind: K,
    private readonly factory: () => Entity,
    private readonly budget: Budget,
  ) {}

  /** 取不到就返回 NO_ENTITY，绝不静默降级 */
  lease(): EntityId {
    if (this.budget.used >= this.budget.cap) { this.budget.refused++; return NO_ENTITY; }
    this.budget.used++;
    return this.registry.spawn(this.kind);       // Reserved
  }
  release(id: EntityId): void { /* 校验 gen → Dying → 帧末 Free */ }
}
```

强制调用方处理拒绝：

```ts
const id = pools.bullet.lease();
if (id === NO_ENTITY) return;                    // 显式；TS 会强制你写
```

对比现状：

| 项 | v3.0.1 | v4 |
|---|---|---|
| 超容量 | `returnToPool` 静默丢弃（`core.js:520-524`）→ 7200 帧丢 1,820 个 Enemy | `lease` 返回 `NO_ENTITY`，`refused` 计数 |
| 容量与预分配 | 三处不一致（子弹 400/600、粒子 250/300、敌人 80/120） | 单一 `Budget`，`cap` 来自 `DeviceProfile` 档位 |
| 上限位置 | `addEntity` 事后拒绝（`core.js:308-348`，6 个 if + 800 驱逐） | 获取处（一处） |
| 双重释放 | 无检测（legacy `ObjectPool` 裸数组） | gen 校验，dev 抛错 / prod 计数 |

### 3.5 `resetAll()` 的完整性靠结构断言，不靠自律

```ts
// src/sim/entity/reset.gen.ts —— 由 schema 生成，不手写
export const RESET_SPEC: Record<EntityKind, { numeric: string[]; refs: string[] }> = { ... };
```

```ts
// tools/verify-reset-completeness.mjs（新门禁，替代"记得清 _hazards"这类人工 checklist）
for (const kind of KINDS) {
  const e = spawn(kind);
  // 制造脏数据：所有数值写 12345.67，所有引用写哨兵对象
  dirty(e);
  e.resetAll();
  for (const f of RESET_SPEC[kind].numeric) assert(e[f] === 0 || e[f] === RESET_SPEC[kind].sentinel[f], `${kind}.${f} 未重置`);
  for (const f of RESET_SPEC[kind].refs) assert(e[f] === null, `${kind}.${f} 引用未清空`);
}
```

这一条直接对应 `DIAGNOSIS` §2.5 的 P1-2（`Enemy.setup` 没清 `_hazards` / `_hitBy` / `_hitFrame`）：**靠人记会漏，靠 schema 生成不会漏**。

---

## 4. 模拟环：定步长、韧性与预算

### 4.1 时间模型

```ts
// src/sim/clock/SimClock.ts
const FIXED_DT = 1 / 60;
const MAX_CATCHUP = 3;            // 单帧最多追 3 步（50ms），超出丢弃并计数

export class SimClock {
  paused = false;
  timeScale = 1;                  // 技能慢动作 / hitstop 用
  private acc = 0;
  private droppedSteps = 0;

  advance(rawMs: number, step: (dt: number) => void): number {
    if (this.paused) return 0;
    const scaled = Math.min(rawMs, 50) * this.timeScale;   // 与 legacy 的 50ms 钳制一致
    this.acc += scaled;
    let steps = 0;
    while (this.acc >= FIXED_DT * 1000 && steps < MAX_CATCHUP) {
      step(FIXED_DT);
      this.acc -= FIXED_DT * 1000;
      steps++;
    }
    if (this.acc >= FIXED_DT * 1000) {                       // 追不上：丢弃余量
      this.droppedSteps++;
      this.acc = 0;
    }
    return steps;
  }
}
```

**取舍**：定步长会牺牲"极端低端机上的平滑"（一步 16.67ms 走完，100ms 一帧时只走 3 步 = 画面变慢）。这是**故意的**：变慢可玩、变快（追帧）会穿透碰撞。而且它让**回放/每日挑战/平衡仿真**第一次成为可能（相同输入 + 相同 seed = 相同结果），这是 v3 完全做不到的（`Math.random` 357 处调用点，靠 monkey-patch 全局覆盖）。

`Math.random` 迁移策略：`Sim` 内所有随机改走注入的 `Rng`（mulberry32，与 `main.js:121-130` 现有实现同算法，保证历史种子行为可比）。**渲染环允许 `Math.random`（纯视觉抖动），但必须在 `render/` 目录下**——由 dep-cruise 规则钉死。

### 4.2 帧内阶段（固定顺序，不可插入）

```
01  input.sample()            指针/按键 → 意图（Intent），不直接改实体
02  registry.flushSpawn()     Reserved → Live（按层序列排序，O(n)）
03  registry.flushDespawn()   Dying → Free（先于 spawn，杜绝同帧复用竞态）
04  grid.rebuild()            只重建"移动过"的格（脏格位掩码）
05  ai.step(dt)               每实体 1 次内核调用
06  weapons.step(dt)          发射 → lease 子弹
07  projectiles.step(dt)      运动内核
08  collision.broad()         网格 → 候选对
09  collision.narrow()        圆/圆、圆/矩形；结果写 Impact 队列，不在遍历中改世界
10  impact.resolve()          伤害/AOE/连锁，队列消费（限深 8，防递归爆栈）
11  director.step(dt)         波次/威胁模型/Arena 切换
12  economy.settle()          金币/经验/掉落直给
13  snapshot.build()          写 SoA 快照（双缓冲，写 buffer B，swap）
14  diagnostics.sample()      dev + 采样式（1/30 帧）
```

**关键改动 vs 现状**：`impact.resolve` 只消费队列，不在碰撞遍历里直接 `takeDamage` → 连锁击杀。现在 `handleEnemyKilled` 递归调自己（`main.js:3853` 的 `_depth > 12` 守卫就是为这个打补丁），而递归中又遍历 `game.enemies`（`3861`、`3888`）→ 复杂度不可预测。队列化后深度是显式参数，超深直接丢弃并计数。

### 4.3 韧性：单实体异常不得杀死整帧

```ts
for (let i = liveEntities.length - 1; i >= 0; i--) {
  const id = liveEntities[i];
  const e = registry.alive(id);
  if (!e) continue;
  try { kernels[e.kind](e, ctx, dt); }
  catch (err) { quarantine(id, err); }     // 移出世界 + 计数 + 记首个 stack
}
```

```ts
function quarantine(id: EntityId, err: unknown) {
  const e = registry.alive(id);
  diag.entityFaults++;
  if (!diag.firstFault) diag.firstFault = { kind: e?.kind, stack: (err as Error)?.stack, frame: diag.frame };
  if (e) registry.despawn(id);             // 单点摘除，不留幽灵
}
```

**这是黑屏免疫的定义**：`DIAGNOSIS` §1 的崩溃链是"一个 `x=NaN` 的敌人 → `_buildCollisionGrid` 抛错 → `_update` 返回 → 玩家永不更新 → 已清屏未画实体"。v4 里：
- `x=NaN` 在 `Reserved → Live` 的守卫就被拦（`if (!Number.isFinite(e.x)) reject`），根本进不了世界；
- 即使进了世界，异常被 `quarantine` 吃掉，本帧其余实体照常更新、照常绘制；
- 连续 N 帧 `entityFaults` 超阈值 → `SimClock.paused = true` + 发 `sim:degraded` 事件 → 场景环切到 `error` 覆盖层（**不是黑屏，是带原因和"重开"按钮的界面**）。

### 4.4 预算：把"长局退化"变成构造上不可能

| 预算 | 上限来源 | 强制点 | 现状对照 |
|---|---|---|---|
| 敌人 | `DeviceProfile.tier` → 18/26/32 | `pools.enemy.lease` | `_getMaxEnemiesOnScreen` 事后算（`enemies.js` cap 段） |
| 玩家子弹 | 90/150/200 | `pools.bullet.lease` | `perf-ext.ts:92-104` 队首驱逐 |
| 敌方子弹 | 60/100/150（下限 60） | 同上 | `core.js:330-334` |
| 粒子 | 80/150/250 | `pools.particle.lease` | `particles.js:115-120` + `MAX_PARTICLES` |
| 伤害数字 | 30/48 | `pools.text.lease` | `core.js:337-348` |
| 总实体 | 400/600/800 | `Registry.spawn` 全局计数 | `core.js:351-375`（800 驱逐，漏清理） |
| 每帧 draw call | 按档位 2.5k/4k/6k | `render.batch` 计数，超限跳过装饰层 | 无 |
| 每帧新对象 | 0（稳态） | dev 下用 `Object.allocCount` 采样断言 | 现状：每帧 `Object.assign` / 渐变 / 闭包 |

**"长局退化"的判定从体感变成门禁**：

```
后 50% 帧时 P99 ÷ 前 50% 帧时 P99 ≤ 1.15
overdraw ≤ 1.05
桶条目/实体（v4 中是 layer 序列/实体）≤ 1.00
稳态 new 对象/帧 ≤ 0.5
```

`bench-soak.mjs` 已经能量这些数（agent-3 产出），v4 把它从"旁证工具"提为 `npm run gate` 的必过项。

---

## 5. 渲染环：快照投影 + 批处理 + 美术即数据

### 5.1 只读快照（R3 不碰活实体）

```ts
// src/sim/snapshot/Snapshot.ts —— 双缓冲 SoA，每帧末尾 swap
export interface Snapshot {
  n: number;
  kind: Uint16Array;     // → 内容层查 art/材质
  x: Float32Array; y: Float32Array;
  r: Float32Array;       // 半径（绘制用，非碰撞）
  rot: Float32Array; alpha: Float32Array;
  tint: Uint32Array;     // 0xRRGGBB
  layer: Uint8Array;     // 由 kind 派生，模拟侧写入
  order: Uint16Array;    // 层内稳定序
}
```

渲染器只做一件事：**按 layer 分组 → 按 (kind, tint, alpha 桶) 合批 → 一次 path 出图**。

```ts
// src/render/CanvasRenderer.ts
draw(snap: Snapshot, budget: RenderBudget) {
  ctx.setTransform(transform.a, 0, 0, transform.d, transform.e, transform.f);
  clearFrame();                                  // 一次 fillRect（设备像素）
  backdrop.draw(ctx);                            // 预渲染位图平移，零分配
  for (let layer = 0; layer < 8; layer++) {
    for (const batch of this.batches[layer]) {   // batches 复用，不每帧新建
      batch.emit(ctx, snap, budget);             // 同类同色 → 一条 path
    }
  }
}
```

**对比现状（有据）**：
- `bullets.js:281-399` 每颗子弹一次 `ctx.save()` + 15 个分支 + `restore()`；`bullets.js` 全文件 `save` 1 次 / `restore` 16 次（15 个早退分支各 `restore`）——这个不对称本身就是脆弱点：新增一个早退分支忘了 `restore`，整帧的变换就串味。
- `enemies.js` 59 个 `case` 各自 `save/restore`（27/27 配对，是本项目里最干净的模块），但同屏 30 个敌人 = 30 次状态栈操作。
- 全局 `globalAlpha =` 写入 **103 处**，没有统一出口。

v4 的规则：**渲染器是唯一能写 `ctx` 的地方**，且写入必须经 `setFill/setAlpha/setComposite/setTransform` 四个带缓存比对的方法。美术内核只能返回路径指令，不能碰 `ctx`：

```ts
// src/content/art/types.ts
export type PathOp =
  | { op: 'move'; x: number; y: number }
  | { op: 'line'; x: number; y: number }
  | { op: 'arc'; x: number; y: number; r: number; a0: number; a1: number }
  | { op: 'poly'; pts: number[] }              // 扁平化，避免数组套数组
  | { op: 'stroke'; w: number; color: number }
  | { op: 'fill'; color: number };
```

`PathOp` 在**构建期**预烘成 `Float32Array`（`art.gen.ts`），运行时零解析、零分配。

### 5.2 "更多敌人美术"的架构承诺

现状：92 个敌人类型，59 个有专属 `case`，**33 个落 `default: _drawFighter`**（`enemies.js:3737`）——这 33 个正是 `mass-content-ext.ts` 注册的 `ext_nen_*`（22）/ `boss_ext_*`（8）/ `boss_final_*`（3），会真的刷出来。

v4 的做法：**美术不是 case，是内容条目**。

```ts
// src/content/art/enemies.ts（片段）
export const ART = {
  ext_nen_voidHunter: art({
    hull:   hull({ nose: 14, shoulder: 9, tail: 6, sweep: 0.42 }),
    wings:  wing({ span: 12, dihedral: -0.2, split: 2 }),
    core:   glow({ at: [0, 2], r: 3.2, color: 0xaa44ff, pulse: 0.15 }),
    engine: trail({ n: 2, at: [-3, 9], len: 10, color: 0x8844cc }),
  }),
  // ...
} satisfies Record<EnemyId, Art>;
```

- 新增敌人 = 加一条 `ENEMIES` 定义 + 一条 `ART` 条目，**零代码**。
- 92 个敌人可由 4 个 `hull` × 5 个 `wing` × 6 个 `core` × 4 个 `trail` 组合出 480 种形态，且不会互相雷同（当前的 `_drawFighter` 复用就是雷同的来源）。
- 门禁：`verify-art-coverage.mjs` 断言 `ENEMIES` 的每个 id 在 `ART` 里都有条目，且任意两两的 `PathOp` 指纹不同（现有 `verify-enemy-art` 的判据可复用）。

### 5.3 层语义的唯一版本

```ts
// src/sim/snapshot/layers.ts —— 唯一权威
export const LAYER = {
  BACKDROP: 0,   // 星图/视差
  GROUND:   1,   // 地面特效、危险区、物品
  EBULLET:  2,   // 敌方弹幕
  PBULLET:  3,   // 玩家弹幕
  ACTOR:    4,   // 玩家 + 僚机
  HOSTILE:  5,   // 敌人 + 障碍物
  FX:       6,   // 粒子/命中特效
  TEXT:     7,   // 伤害数字/飘字
} as const;
```

与运行时实际赋值对齐（`Enemy=3` 改为 `5`、`Obstacle=5` 保持 `5`、`Player=5` 改为 `4`、`enemyBullet=5` 改为 `2`）。**这是一次有意的视觉变化**：现状玩家与敌弹同层会抖，改后敌弹永远在玩家下层之上、玩家之下，读图更清晰。`verify-bulletcaps.mjs` 的断言需同步重写（当前断言描述的是错的语义）。

---

## 6. 内容环：4 张注册表 + 27 个内核 + 11 个特例

### 6.1 为什么可以归并（实测证据）

先把现状的 case 数点清（`enemies.js` 实测）：

| 分发点 | case 数 | 内容 |
|---|---|---|
`_executeAI`（905-2035） | 45 | 38 个基础 `ai` + 7 个扩展 Boss 阶段 |
`_applyMovementPattern`（2035-2218） | 16 | `linear/sineWave/circular/figure8/diveBomb/tracking/randomWalk/zigzag/spiral/vFormation/uFormation/aggressive/charger/orbiter/flee/support` |
`_applyAIBehavior`（2219-2300） | 5 | 与上面**重名重复**的 `aggressive/charger/orbiter/flee/support` |
`specialAttack`（约 2640-2700 分发） | 22 | `charge/diveBomb/meteorRain/stealth/teleportStrike/voidZone/riftSlash/blackHoleCollapse/groundSlam/missileBarrage/shadowClone/shadowFrenzy/swarmSummon/toxicFog/hiveExplosion/timeWarp/timeRewind/timeEnd/fireElement/iceElement/thunderElement/fireBreath` |

其余三处：

| 分发点 | case 数 | 归并证据 |
|---|---|---|
`skills.js` `_applyEffect` | 203 | 189 个不同 action 中 **166 个只用 1 次**；Top-10 占 15% 使用量，Top-60 占 43%。语义集中在"半径伤害 / 位移 / 斩杀 / 链式 / 吸血 / 地面持续"六类 |
`weapons.js` 发射分发 | 81 | 61 个 pattern **只有 20 种参数签名**：19 个是纯 `bulletSize`、10 个 `pierceCount`、7 个 `explosionRadius`、5 个 `chainCount`、4 个 `beamWidth`。pattern 名主要是**命名皮肤** |
`enemies.js` 词缀 effect | 13 | 已经是 `data/enemies.ts:ELITE_AFFIXES` 里的 `{stat, op, value}` 数据 |

**归并结论（诚实版，不做过度承诺）**：

先做一个"内容实际用到了多少"的判定（比"有多少 case"更关键）：

| 分发点 | case 数 | 内容实际可达 | 说明 |
|---|---|---|---|
`_executeAI` | 45 | **44** | 仅 `spiral` 无任何 `ENEMIES.ai` 引用（含扩展） |
`_applyMovementPattern` | 16 | **6** | 用了 `sineWave/zigzag/figure8/diveBomb/linear/circular`；`tracking/randomWalk/spiral/vFormation/uFormation/aggressive/charger/orbiter/flee/support` **10 个是死分支** |
`_applyAIBehavior` | 5 | **1** | 内容里只有 `berserker` 用 `aggressive`；`charger/orbiter/flee/support` 从未被引用 |
`specialAttack`（阶段内） | 22 | **19 个**被 `phases[].specialAttack` 引用（顶层的 0 个） | `meteorRain/teleportStrike/riftSlash 之外` 与 3 个元素型各 1 次 |

**这是 §9 里"不能按模块切"的第二重证据**：`enemies.js` 的 88 个行为 case 里，**11 个是生产环境永远不会执行的分支**，却都在 `tsc` 与 verify 里被当作"现有能力"维护。迁移前必须先把它们标出来——否则会花时间给死代码写 adapter。

| 层 | 内核 | 覆盖 | 保留为特例 |
|---|---|---|---|
| 移动 | **6** 个参数化 kernel：`straight`（`linear`/`randomWalk`）、`sine`（`sineWave`/`figure8`/`zigzag`/`spiral`/`vFormation`/`uFormation` 由 `harmonics` 参数表达）、`homing`（`tracking`/`follow`）、`orbit`（`orbiter`/`circular`）、`dash`（`charger`/`diveBomb`/`kamikaze`）、`flee`（`flee`/`support`） | 覆盖全部 16 个 movementPattern 语义 | **8** 个确有独立机制的保留：`mirror`（反射）、`magnet`（拉拽玩家）、`time`（时间重绕）、`devourer`（吃怪成长）、`parasite`（附着）、`boss_timeLord`（阶段时间轴）、`laserTower`（站桩锁定）、`boss_hiveMother`（持续孵化） |
| 发射 | **5** 个 `Emitter`：`aimed`、`radial`（`ring`/`spiral`）、`fan`、`beam`、`summon` | 22 个 `specialAttack` 中 19 个可由这 5 个 + 参数表达 | 3 个需世界级副作用：`shadowClone`（复制自身）、`timeRewind`（回滚位置）、`blackHoleCollapse`（持续改场） |
| 效果 | **14** 个 `EffectOp`：`damageArea`、`damageLine`、`chain`、`execute`、`dot`、`zone`、`buff`、`debuff`、`dash`、`shield`、`summon`、`drain`、`reflect`、`rewind` | 189 个 skill action | 超规格的走 `composite(ops[])`，不新增 case |
| 词缀/天赋/流派被动/Arena 环境 | **0** 个新内核 | 全部走 `Modifier = {stat, op, value}` 单一通道 | — |

即：**88 个敌人行为 case → 6 locomotion + 5 emitter = 11 个内核 + 11 个特例（8 移动 + 3 世界级副作用）**；
**81 个武器 pattern case → 复用同一套 5 emitter + 6 locomotion，0 个新内核**（61 个 pattern 的 20 种参数签名正好落在这 11 个上）；
**203 个技能 action case → 14 个 EffectOp**（超规格的走 `composite(ops[])` 组合，不新增 case）；
**13 个词缀 + 天赋 + 流派被动 + Arena 环境 → 0 个新内核**（全部走 `Modifier` 通道）。

**总计 372 个行为 case → 6 locomotion + 5 emitter + 14 EffectOp = 25 个行为内核，加 2 个结构组合子（`composite` / `phaseTable`）= 27 个内核；另有 11 个必须保留的特例（8 移动 + 3 世界级副作用）+ 1 条 `Modifier` 通道。**

其中 `phaseTable` 是必要的：Boss 的阶段切换不是效果，是"按 HP 阈值换 emitter 与 cadence"，如果硬塞进 EffectOp 会得到一个只被 Boss 用的巨参数 op——那只是 switch 换了名字。

这个数字远小于 372 个 case 的现状，代价是承认 **11 个机制确实需要专用代码**。诚实地保留它们，比硬塞进参数化框架然后在参数里写 `if (id === 'mirror')` 更好——后者只是把 switch 挪了个位置。

同理，那 166 个"只用一次"的 skill action 不会被逐个翻译成 op：它们会被**重新表达**为 `EffectOp[]`（通常是 1-3 个 op 的组合），这必然会丢失一些"只此一处"的细节。**取舍：丢失细节换可组合性，但保留每条技能的手感数值**，并用 `verify-content-parity.mjs`（新）对比 v3 与 v4 在每个 action 上的 `damage × radius × cadence` 三元组，偏差 > 5% 必须显式批准。这是唯一能让"442 条技能不缩水"落地的办法。

### 6.2 四张注册表

```ts
// src/content/registry.ts
export interface Registry<T> {
  get(id: string): T;
  has(id: string): boolean;
  ids(): IterableIterator<string>;
  /** 构建期填充，运行时只读 */
  freeze(): void;
}

export const R = {
  enemies:  reg<EnemyDef>(),    // 92
  weapons:  reg<WeaponDef>(),   // 65 + 扩展
  skills:   reg<SkillDef>(),    // 442
  factions: reg<FactionDef>(),  // 88
  arenas:   reg<ArenaDef>(),    // 新增
  waves:    reg<WavePlan>(),    // 12 套
  arts:     reg<Art>(),         // 92 + 弹道/粒子
  ops:      reg<EffectOp>(),    // 14
  emits:    reg<EmitKernel>(),  // 6
  motions:  reg<MotionKernel>(),// 6
  locos:    reg<Locomotion>(),  // 8
  emitters: reg<Emitter>(),     // 5
} as const;
```

### 6.3 行为描述符（内容即程序，但不是代码）

```ts
// 敌人：一个定义同时描述"怎么动 / 怎么打 / 死了给什么"
export interface EnemyDef {
  id: EnemyId;
  name: string;
  tier: 'chaff' | 'line' | 'elite' | 'boss' | 'midboss';
  stats: { hp: number; speed: number; damage: number; armor?: number; radius: number };
  locomotion: { kernel: LocoId; params: Record<string, number> };
  emitter?: { kernel: EmitId; params: EmitParams; cadence: number; telegraph?: number };
  phases?: Array<{ hpPct: number; emitter: EmitId; params: EmitParams; cadence: number }>;
  modifiers?: ModifierRef[];        // 复用词缀通道
  onDeath?: EffectOpRef[];          // 分裂/爆炸/掉落
  tags: Tag[];                      // ['flying','armored','swarm'] —— 供技能 selector 用
  codex: { descKey: string };
}

// 武器：发射描述 + 弹道描述 + 命中效果，三段解耦
export interface WeaponDef {
  id: WeaponId;
  stats: { damage: number; cadence: number; projectileSpeed: number; projectileSize: number };
  emit:   { kernel: EmitId; params: { count: number; spread: number; jitter: number; sequence?: 'burst'|'fan'|'ring' } };
  motion: { kernel: MotionId; params: { homing?: number; pierce?: number; waveAmp?: number; boomerang?: number; orbit?: number } };
  impact: { ops: EffectOpRef[]; radius?: number; chain?: { count: number; range: number } };
  special?: { attr: keyof Stats; base: number; perLevel: number };
  upgradeTiers: number[];           // [3,5,8] 里程碑
  factionMods?: Record<FactionId, Partial<WeaponDef['impact']>>;
}

// 技能：触发器 + 效果列表（效果列表就是"程序"）
export interface SkillDef {
  id: SkillId;
  faction: FactionId | 'any';
  type: 'passive' | 'active' | 'conditional';
  rarity: Rarity;
  trigger?: TriggerId;              // 14 个触发器
  cooldown?: number;
  duration?: number;
  effects: EffectOpRef[];           // 复用的原语
  selector?: SelectorDef;           // 'nearest' | 'radius' | 'cone' | 'all-in-layer' + 参数
}
```

**关键取舍**：内容用 TS 模块（`export const`）而不是 JSON。
- 支持 `satisfies` 的编译期校验（typo 立即报错）；
- 支持常量折叠（`hull({...})` 在构建期展开成 `Float32Array`）；
- Vite 天然 hash 化，版本偏移不可能。

代价：改内容要重新构建。**接受**——这是个游戏，内容与代码同版本发布本来就是常态；纯静态部署也没有 CMS 需求。

### 6.4 构建期内容编译

```
src/content/**/*.ts
   │  tsc（satisfies 校验）
   ▼
tools/build-content.mjs
   │  1. 交叉引用校验（fusion 的 ingredient/result 必须存在；waves 的 enemy 必须存在；ART 必须全覆盖）
   │  2. 循环引用检测（fusion 图；faction → skill → faction）
   │  3. 数值区间校验（damage > 0、cadence ≥ 16ms、spread ∈ [0, 360]）
   │  4. 预烘 PathOp → Float32Array；预烘 wave 计划的阈值表
   ▼
src/content/content.gen.ts（单一聚合导出，被动态 import 切成独立 chunk）
```

**校验从"39 个 grep 脚本"变成"1 个构建步骤 + N 个 schema"**。`verify-data.mjs` 的历史使命结束（它比对的两份快照从此只有一份）。

### 6.5 威胁模型：把 12 个旋钮收成 1 个函数

```ts
// src/sim/director/ThreatModel.ts
export interface ThreatInput {
  wave: number; difficulty: number; playerLevel: number;
  mode: RunMode; challenge?: ChallengeId; arena: ArenaId;
}
export interface ThreatOutput {
  hpMul: number; dmgMul: number; speedMul: number;
  density: number;        // 每秒期望生成数
  onScreenCap: number;
  eliteChance: number; affixChance: number;
}

/** 单一函数，唯一真源。所有历史旋钮作为"输入映射"折叠进这里 */
export function threatAt(i: ThreatInput): ThreatOutput { ... }
```

配套：`tools/balance-audit.mjs`（headless 跑 60 波，输出 `Power/Threat` 带）。目标带 `[0.85, 1.15]`，Boss 波允许锯齿尖峰到 1.6。

**"割草爽游 + 保留难度曲线"在这里被定义清楚**：
- `Power(wave)` = 玩家 DPS × 生存时间（由内容 + 成长曲线算出，可仿真）；
- `Threat(wave)` = `hpMul × density × enemyDps`；
- 全程维持 `Threat/Power ≈ 1.0` → 爽（不卡），但每 10 波用 `reset` 把比值拉回 0.85 再爬升 → 有曲线。
- 这个比值是**可测的**，不是调参玄学。

---

## 7. 场景环：SceneStack + Arena

### 7.1 两层场景

| 层 | 生命周期 | 承载 | 状态保留 |
|---|---|---|---|
| **SceneStack**（会话级） | 一次页面会话 | 菜单 / 图鉴 / 商店 / 设置 / 选人 / 天赋 / 对局 / 暂停 / 升级三选一 / 结算 | 页面级（不保留对局） |
| **Arena**（局内级） | 一次对局 | 战场：边界、视差、危险场、障碍档、刷怪偏好、环境音 | 完整保留（分数/等级/装备/流派） |

现状只有前者，而且不是栈——是 **20 个 DOM 屏/覆盖层**（`menu/char-select/character-select/talent/game-over/leaderboard/howto/codex/season-pass/settings/backpack/fusion/challenge/meta-shop/status-panel` + `pause/countdown/tutorial/level-up/perf-panel`）靠 `ui.showScreen(id)` / `ui.hideAllScreens()`（`ui.js:169-182`，用 `.menu-screen` 类名 `querySelectorAll`）手工 `display:flex/none`。

而且那个"场景枚举"本身就是残缺的：`SCENES` 定义了 6 个值，实测使用次数是

```
GAMEPLAY 17 / MENU 3 / GAME_OVER 1 / CHARACTER_SELECT 1
LEVEL_UP 0 / LEADERBOARD 0
```

`LEVEL_UP` 与 `LEADERBOARD` **从未被 `setScene()` 使用**——升级三选一和排行榜都只是"游戏仍在 `GAMEPLAY` 场景时盖上去的 DOM 层"。这就是为什么"暂停时能不能开背包"这类问题要靠 `_isLevelingUp` / `_isWaveShopOpen` 这类全局布尔来判断：**场景状态根本没有被建模，只能靠旁路标志位猜**。

后者（Arena）完全不存在：`config.js` 里 `arena|biome|stage` 只有 2 处命中，且都不是"战场环境"的意思。

### 7.2 SceneStack：声明式图 + 守卫表

```ts
// src/scene/graph.ts
export interface SceneNode {
  id: SceneId;
  kind: 'stage' | 'page' | 'overlay';
  suspend: 'freeze' | 'slow' | 'none';   // 对 SimClock 的作用
  modal: boolean;                        // 是否吃满输入
  mounts: string[];                      // DOM 组件 id
  canEnter?: (ctx: SceneCtx) => boolean;
  onEnter?: (ctx: SceneCtx) => void;
  onExit?:  (ctx: SceneCtx) => void;
}

export class SceneStack {
  private stack: SceneNode[] = [];
  push(id: SceneId): boolean { if (!this.top()?.canEnter?.(ctx)) return false; /* ... */ }
  pop(): boolean { /* ... */ }
  replace(id: SceneId): boolean { /* ... */ }
  top(): SceneNode | undefined { return this.stack[this.stack.length - 1]; }
}
```

**现状的 5 个全局布尔被完全吸收**：

| 现状 | 位点 | v4 |
|---|---|---|
| `window._isLevelingUp` | 10 处读写 | `stack.has('levelUp')` |
| `window._isWaveShopOpen` | 13 处读写 | `stack.has('waveShop')` |
| `window._shopState.open` | 8 处 | `stack.top().id === 'waveShop'` |
| `game.isPaused` | 3 处写 + `pause()/resume()` 7/16 处 | `SimClock.paused`，只由 `suspend` 声明驱动 |
| `_canOpenGamePanel()`（`main.js:612-621`） | 1 处集中判断 + 6 处调用 | `SceneNode.canEnter` 守卫表 |

**守卫表取代散落判断的收益**：现状"ESC 同时关融合表和暂停菜单"、"波次商店弹窗开着时工具栏行为异常"这类 bug，根因是 `_canOpenGamePanel` 的返回值还要**顺带修状态**（`main.js:617-619` 在判断函数里写 `_isWaveShopOpen = false`）。v4 的 `canEnter` 是纯函数，副作用全在 `onEnter/onExit`。

### 7.3 输入路由：作用域栈，不是全局监听

```ts
// src/scene/InputRouter.ts
export class InputRouter {
  private scopes: InputScope[] = [];     // 与 SceneStack 同步 push/pop
  handle(ev: KeyEvent | PointerEvent) {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      if (this.scopes[i].handles(ev.type)) { this.scopes[i].on(ev); return; }
    }
  }
}
```

现状：`document.addEventListener('keydown', ...)` 在 `main.js:671` 一处大 switch（`i`/`c`/`f`/`b`/`q`/`e`/`7`/`8`/`9`/`1`-`6`/`F2`/`P`/`ESC` 全在一个函数里，中间夹着 3 个状态标志的读取与修正）。v4 里每个场景声明自己吃哪些键，`ESC` 永远由栈顶处理。

### 7.4 Arena：局内多场景交互

```ts
// src/content/arenas.ts
export interface ArenaDef {
  id: ArenaId;
  name: string;
  bounds: { w: number; h: number };            // 允许非 600×900
  backdrop: { layers: ParallaxLayer[]; base: number };  // 视差层，预渲染位图
  hazards: HazardDef[];                        // 环境规则
  obstacles: { profile: ObstacleProfileId; density: number };
  spawn: { entryEdges: Edge[]; compositionBias: Record<EnemyId, number> };
  ambient: { bgmTrack: string; tint: number; fog?: number };
}

export interface HazardDef {
  id: string;
  kind: 'gravity' | 'drag' | 'ion' | 'heat' | 'dark';
  region: { type: 'full' | 'circle' | 'band'; params: number[] };
  strength: number;
  affects: ('player' | 'enemy' | 'projectile' | 'both')[];
}
```

**"多场景交互"的具体含义（三条）**：

1. **Arena 改规则，不改代码**：`hazards` 通过同一个 `Modifier` 通道进入模拟（与技能、词缀、天赋共用 `{stat, op, value}`）。所以"引力场让敌弹下坠"和"某技能让敌弹减速"是同一套机制，叠加关系天然正确。
2. **Arena 切换保留对局状态**：`ZoneDirector` 按 `ArenaPlan` 在波次边界切场（例：1-10 波 `nebula` → 11-20 波 `asteroidBelt` → 21-30 波 `voidRift`），切换时分数/等级/装备/连击不断，只有环境和刷怪偏好变。
3. **Arena 与内容交互**：`EnemyDef.tags` 与 `HazardDef.affects` 用同一套 tag 词汇表，敌人可以声明 `immuneTo: ['gravity']`。

**取舍：不引入"关卡编辑器"**。Arena 是数据，手写 TS 足够；编辑器是产品需求不是架构需求，加了会拖死构建。

### 7.5 状态机（对局的子状态）

```
run
 ├─ playing ⇄ paused          （SceneStack 的 overlay 驱动）
 ├─ playing → levelUp         （升级三选一，suspend=freeze）
 ├─ playing → waveShop        （波次商店，suspend=freeze）
 ├─ playing → arenaTransition （切场，suspend=slow 0.35，保留视觉连续性）
 ├─ playing → gameOver        （不可逆，只能 replace('menu')）
 └─ any → error               （SimClock 熔断 / 未捕获异常）
```

`arenaTransition` 用 `suspend: 'slow'` 而不是 `freeze`，是为了让切场时玩家仍能感觉自己在飞（割草爽游的连续性要求）。这是**声明式 suspend 档位存在的理由**。

---

## 8. 存档环：版本化 schema 与提交点

### 8.1 现状问题

8 个 Manager 各有 `_KEY`（`storage.js:114/142/316/471/700/811/947/1051`）与 **7 个各自独立的 `_VERSION`**（`:115/143/317/472/701/812/948`，`WeaponLoadoutManager` 连版本号都没有），另有 **10** 个散落 key（`stg_meta_purchases`、`stg_shop_purchases`、`stg_personal_bests`、`stg_active_consumables`、`stg_tutorial_done`、`stg_last_active`、`stg_effects_quality`、`stg_season_pass_v1`、`DailyRun_*`、`stg_loadout_*`）。合计 **18 个 key、7 个互不相干的版本号 + 1 个无版本号**。

- **没有全局版本**：无法知道"这份档是哪个游戏版本写的"。
- **没有迁移链**：每个 Manager 各自判 `_VERSION`，缺失字段靠 `|| default` 兜底 → 新字段加进来时老档静默拿默认值，玩家感知是"我的进度没了"。
- **写入时机散**：结算/购买/领取分别写，中途崩就半写状态。

### 8.2 v4 schema

```ts
// src/save/schema.ts
export const SAVE_VERSION = 4;

export interface SaveV4 {
  v: 4;
  profile:  { createdAt: number; tutorialDone: boolean; settings: Settings };
  meta:     { starCoins: number; purchases: Record<string, number>; unlocks: string[] };
  records:  { best: Record<RecordKey, number>; leaderboard: Entry[] };
  loadout:  Record<CharacterId, WeaponId[]>;
  season:   { id: string; xp: number; claimed: number[] };
  stats:    { runs: number; kills: number; bossKills: number; playMs: number };
  /** 局内不落档：一局要么完整提交，要么完全不写 */
}

export type Migration = (prev: unknown) => unknown;
export const MIGRATIONS: Record<number, Migration> = {
  1: v1to2, 2: v2to3, 3: v3to4,
};
```

```ts
// src/save/SaveService.ts
export class SaveService {
  /** 唯一写入入口：读 → 迁移 → 校验 → 写；失败回滚到备份 */
  commit(mutator: (s: SaveV4) => void): CommitResult {
    const cur = this.load();                  // 已迁移 + 已校验
    const next = structuredClone(cur);
    mutator(next);
    if (!validate(next)) return { ok: false, reason: 'schema' };
    this.backup(cur);                         // 写 stg_save_bak
    localStorage.setItem(KEY, JSON.stringify(next));
    return { ok: true, version: SAVE_VERSION };
  }
}
```

**提交点（唯一允许写档的时刻）**：
1. 对局结束（`run → gameOver` 的 `onEnter`）；
2. 元商店/赛季奖励领取成功；
3. 设置变更（节流 500ms）；
4. 卸载前（`pagehide`，只 flush 已挂起的变更）。

**局内不写档**。现状 `storage.js` 的 `saveGame` 已经是死代码（`REFACTOR-AUDIT` BUG-4），v4 直接把这条路封死——这同时消除了"局内写 localStorage 卡一帧"这个隐藏抖动源。

**容错**：`localStorage` 不可用（隐私模式/配额满）时降级为内存 Map，并**在 UI 上明示"本次进度不会保存"**（现状只有 `try/catch` 静默）。

**取舍：不迁移到 IndexedDB**。存档总量 < 200KB（排行榜 100 条 × 200B + 记录 + 设置），localStorage 的同步 API 在 4 个提交点各一次完全可接受；IndexedDB 的异步性会把"结算时写档"变成一段难测的异步状态机。**除非存档超过 1MB 或需要存回放，不换。**

---

## 9. legacy 双轨拆除路径

### 9.1 核心策略：一次换心，不分模块

**明确否掉的方案**：把 22 个 legacy 模块逐个改写成 TS。
理由（全部有数据）：0 条 import 边、81 个全局、4 个超级全局占 1,019 处引用。逐个改写等于每改一个都造一个适配器，适配器之间还会互相复活旧全局 —— 这正是 v3 已经踩过的坑（`adapters/index.ts` 写好了 26 行映射表、27 个待迁项，全仓 0 个导入方；`pool-adapters.js` 只能做只读视图）。**继续按模块切，只会得到第 23 个 legacy 文件。**

**采用的方案**：端口冻结 → 按环替换 → 双版本同构建 A/B 一版 → 删旧。

### 9.2 七阶段（每阶段都是可发布状态）

| 阶段 | 内容 | 关键产出 | 验收门 |
|---|---|---|---|
| **P0 止血（1-2 天）** | 只改 legacy，把 `DIAGNOSIS` 的 P0-1/9/10/11 落下去：碰撞网格有限性守卫、`_draw` 去重、`drawLayer` 统一合法化、`pendingAdd` finally | 无黑屏、overdraw → 1.0x | `verify-frame-resilience.mjs`（注入式 5 用例）+ soak 门禁 `overdraw ≤ 1.05` |
| **P1 端口冻结（3 天）** | 新建 `src/contracts/`：`WorldPort`、`ContentPort`、`RenderPort`、`SavePort`、`AudioPort`、`InputPort`、`FlowPort`。legacy 侧实现这些端口（薄适配，不搬逻辑） | 新代码从此只认端口 | `dep-cruise` 零违规；`contracts/` 不含任一 legacy 导入 |
| **P2 内容单一真源（5 天）** | `src/data` 成为唯一真源；删 `config.js`；`content-ext` / `mass-content-ext` 从"运行时 `Object.assign` 打补丁"改为**构建期合并** | `src/content/` 完整，`content.gen.ts` 生成 | `build-content.mjs` 校验全绿；游戏行为与 P0 基线逐项比对（用录制的 seed 回放） |
| **P3 换心：模拟 + 渲染（2-3 周）** | `src/sim` + `src/render` 落地；`core.js` 的 `_loop`/`_update`/`_draw`/实体注册表/池/网格全部下线 | `sim=v2` 默认开启 | soak 门禁全绿 + 三端真机 + 与 P2 的 60 波难度曲线差异 < 3% |
| **P4 场景与 UI（1-2 周）** | `SceneStack` + `InputRouter` + 20 个屏组件化；`ui.js`（5,187 行）下线 | 无 `display:flex/none` 手工切换 | 6 个非战斗界面在 smoke 里节点数/文字量 ≥ 现状（沿用 `smoke-cdp.mjs` 判据） |
| **P5 存档与音频（3-5 天）** | `SaveService` + `AudioSystem`（BGM 前瞻调度已是 v3 成果，搬过去即可） | 存档 v4 + 迁移链 | 用 v3 真实档跑迁移，进度不丢 |
| **P6 收尾（2-3 天）** | 删 `src/legacy/`（54,989 行）、`src/adapters/`、`src/engine/` 的轮询补丁（`bootstrap.ts:71-76` 的 `setInterval` × 同 `perf-ext.ts` 三处）、`src/core/*` 与 `src/entities/*` 的死代码；删 25 个游离 verify 脚本 | 单轨 | `grep -r "window\." src/` 只剩 shell 的 debug 入口 |

#### P2 的一个隐藏工作量：`config.js` 的 21 个函数字段

`src/data/*` 的机械迁移**明确排除了函数字段**（`data/index.ts:5` 的注释、`verify-data.mjs` 的"预期函数排除"），实测散落如下：

```
effectDesc       × 6      （config.js:3636-3679）
statMod          × 3      （config.js:3638-3656）
costFormula      × 6
calc*: function  × 5      （config.js:4071-4072 起）
starCoinFormula  × 1
合计 21 个函数字段
```

这些是**数据里的行为**——它们决定"升级卡上写什么字"和"敌人血量怎么算"。P2 必须把它们迁进 `src/content/`，而不是留在 legacy。这也是 §6.5 收编难度曲线的一个入口：`calcHp` / `calcDamage` 应当消失，职责移交 `ThreatModel`。

#### P1 之前要先做的"减法"

在冻结端口之前，**先删 6,592 行不可达 TS**：
- `src/data/*`（5,245 行）：不删，但**暂停增长**——P2 会重构它，现在改它是浪费。
- `src/core/{GameLoop,Renderer,EventBus,Time}.ts`（**877** 行）：**必须删**。它们的语义已被本文件 §4/§5 完全覆盖且更正确（`GameLoop` 缺定步长、`Renderer` 缺批处理与快照）。留着会让 P3 的实现者误以为"已有基础可以复用"，从而把错误的模型带进新代码。
- `src/entities/Entity.ts`（270 行）：**必须删**。它的三态（active/alive/destroyed）正是 §3.3 要废除的模型。
- `src/adapters/*`（**201** 行）：**必须删**。端口方案（P1）取代它。

合计删除 **1,348 行**（不含 `src/data` 的 5,245 行）。

**这一步的收益不是省代码，是消除误导。** 一个新人看到 `src/core/Renderer.ts` 有 579 行、注释详尽，会合理地认为渲染层"已经写好了"。这是 v3 最大的认知负债。

### 9.3 为什么 P3 必须一次做完（不能按实体类型分批）

实体语义是**整体**的：
- `Registry` 的归属唯一性、`SimClock` 的定步长、`Pool` 的租约、`impact` 队列 —— 这四者互为前提。
- 只换子弹不换敌人 → 敌人仍用 `active` + 三指针，两套注册表要互相同步 = 第 23 个适配器。
- 只换模拟不换渲染 → 渲染要同时读"活对象"和"快照"，`_draw` 的分支会翻倍。

**可以并行的**：`src/scene`（只碰 DOM）与 `src/save`（只碰数据）与 P3 完全独立，可由另一条线并行推进。这是唯一合理的并行切分。

### 9.4 双版本同构建 A/B（一个版本窗口）

P3 落地时保留 `sim=v1 | v2` 开关（URL `?sim=v1` 或 `localStorage`），同一份构建同时包含两套。**只保留一个发布周期**，用途是：
- 真机上让两个版本各跑 30 分钟，对比帧时间分布；
- 若是 v2 有回归，玩家可以自助切回（比回滚部署快）。

一个周期后强制删除 v1 分支——**否则 `?sim=v1` 会变成第二个 legacy**。这是对 v3 "并行双轨"教训的直接回应：**并行是迁移手段，不是稳态**。

### 9.5 每个阶段的回滚点

| 阶段 | 回滚方式 | 代价 |
|---|---|---|
| P0 | `git revert` 单 commit | 0 |
| P1 | 删 `src/contracts/`（无运行时导入） | 0 |
| P2 | 保留 `config.js.orig` 分支；`verify-data` 反向比对 | 小 |
| P3 | `?sim=v1` 开关 | 0（一个周期内） |
| P4 | 屏组件与被删 DOM 并存一个周期 | 小 |
| P5 | 存档双写（v3 + v4 各一份）一个周期 | 小 |
| P6 | 分支保留 30 天 | 0 |

---

## 10. Cloudflare 静态部署：构建拓扑与资源预算

### 10.1 平台约束（实测文档）

| 项 | 限额 | 本项目占用 | 是否瓶颈 |
|---|---|---|---|
| 单站点文件数 | 20,000（Free）/ 100,000（付费，需 `PAGES_WRANGLER_MAJOR_VERSION=4`） | ~12 | 否 |
| 单文件体积 | 25 MiB | 1.31 MB | 否 |
| `_headers` 规则数 | 100 | 6 组 | 否 |
| `_redirects` 静态规则 | 2,000 | 2 | 否 |
| 构建超时 | 20 min | ~1.4 s | 否 |

**结论：CF 的硬限额全部不是约束。真正的约束是「首帧字节数」和「解析/求值时间」。** 所以预算要按"到首帧可交互"来定，不按平台限额定。

### 10.2 构建拓扑（按环分 chunk）

```
dist/
├── index.html                  ~9 KB   内联：CSS 关键路径 + loading 骨架
├── assets/
│   ├── shell.[hash].js         ≤ 25 KB gzip   bootstrap + 场景栈骨架 + 错误边界
│   ├── content.[hash].js       ≤ 70 KB gzip   内容聚合（~92 敌 + 65 武器 + 442 技能 + 88 流派 + 12 Arena）
│   ├── sim.[hash].js           ≤ 55 KB gzip   实体/池/网格/裁决/导演
│   ├── render.[hash].js        ≤ 30 KB gzip   批处理/缓存/美术内核
│   ├── ui.[hash].js            ≤ 45 KB gzip   20 个屏组件（按需动态 import）
│   └── index.[hash].css        ≤ 18 KB gzip
├── sw.js / workbox-*.js
└── icon-*.png / manifest.json
```

**首帧前必须加载**：`shell` + `content` + `sim` + `render` = **≤ 180 KB gzip**。
**首帧后按需**：`ui` 的菜单/图鉴/商店等（进对应场景时才 import）。

对照现状：单 chunk **313.8 KB gzip**，且必须先解析完 54,989 行 legacy 才能显示菜单。

**取舍：为什么不做更细的拆分（每敌人一个 chunk）？**
- HTTP/2 下 6 个 chunk 与 60 个 chunk 的握手成本差异在边缘 CDN 上可忽略，但 **Rollup 的模块边界开销与预加载决策复杂度**会上升一个数量级；
- 6 个 chunk 对应 6 个环，**边界与架构一致**，出问题时能立刻定位是哪个环的字节涨了。这是"可解释性 > 极致粒度"的取舍。

**拆分的技术前提（v3 做不到的原因必须记住）**：`REFACTOR-AUDIT` §10.10 说得很准——legacy 之间 0 条 import，Rollup 看不到 `GAME_CONFIG` 的初始化顺序，所以 `manualChunks` 会破坏初始化。**v4 能做拆分的前提，正是 P2 让内容成为显式 import 的单一真源。** 换句话说：`manualChunks` 不是构建配置问题，是架构问题的症状。只有 P2 完成后才允许动 chunk 配置。

### 10.3 Vite 配置目标

```ts
// vite.config.ts（v4 目标）
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsInlineLimit: 2048,
    sourcemap: false,                       // 生产不带（省 60% 体积）；错误上报靠 stack 符号化离线做
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/src/content/')) return 'content';
          if (id.includes('/src/sim/')) return 'sim';
          if (id.includes('/src/render/')) return 'render';
          if (id.includes('/src/scene/') || id.includes('/src/ui/')) return 'ui';
          if (id.includes('/src/shell/')) return 'shell';
        },
      },
    },
  },
  plugins: [VitePWA({
    registerType: 'autoUpdate',
    manifest: false,
    workbox: {
      globPatterns: ['**/*.{js,css,html,svg,png,json}'],
      navigateFallback: null,               // ← 关键：SW 不劫持导航
      runtimeCaching: [{
        urlPattern: /\/assets\/.*\.(js|css)$/,
        handler: 'CacheFirst',
        options: { cacheName: 'assets-v1', expiration: { maxEntries: 60 } },
      }],
    },
  })],
});
```

**`navigateFallback: null` 是一个必须的修正**：现状 `navigateFallback: 'index.html'` 会在 SW 层直接返回 `index.html`，把服务器的 301 掩盖掉——这就是 `main.ts:34-36` 和 `index.html:4-11` 两处客户端 `/ulw` 重定向存在的原因（两处重复的 shim）。去掉 `navigateFallback` 后：
- `/ulw` 由 `_redirects` 在边缘 301，客户端不需要任何 shim；
- 可以删掉 `main.ts:34-36` 与 `index.html:4-11` 两块代码；
- 顺带消除"SW 缓存了旧 index.html 导致新版不生效"的一整类问题。

### 10.4 预算门禁

```js
// tools/gate-budget.mjs（新增，挂进 npm run gate）
const BUDGET = {
  'shell': 25, 'content': 70, 'sim': 55, 'render': 30, 'ui': 45, 'index.css': 18,   // KB gzip
  'firstPaintTotal': 180,     // shell + content + sim + render
  'indexHtml': 12,
};
```

超预算 → **构建失败**，不是警告。理由：v3 的 "chunks larger than 500 kB" 警告响了 6 个版本没人管（1,275 → 1,308 KB），因为警告不阻断。

### 10.5 PWA 与缓存策略

| 资源 | 头 | 理由 |
|---|---|---|
| `/assets/*` | `immutable, max-age=31536000` | 内容 hash 变了就是新 URL |
| `/index.html` | `no-cache, no-store` | 保证拿到新 shell |
| `/sw.js`、`/workbox-*.js` | `no-store` | 否则更新永不生效 |
| `/manifest.json` | `max-age=3600` | 低频变更 |

**版本偏移（version skew）**：因为 `content` 走 `import()` 且 URL 带 hash，shell 拿到的 content 一定是与它同构建的版本。SW 不做导航回退后，也不存在"旧 shell + 新 content"。**这条从"靠人记得清缓存"变成结构性不可能**。

### 10.6 Pages 还是 Workers？（决策，不是选项）

**留在 Pages。** 理由：
1. 现状 `wrangler.toml` 已是 Pages（`pages_build_output_dir`），`_headers`/`_redirects` 语义 Pages 原生支持，切 Workers 要重写为 `assets` 配置并处理 `not_found_handling`，收益为零（本项目真的只需要静态文件）。
2. 排行榜目前是 localStorage 本地榜（`storage.js:142` `stg_leaderboard`）。**没有服务端需求**。
3. 一旦引入 Worker，就引入了"运行时版本"这个新维度（compat date、冷启动、日志），与"纯静态"的运维模型不同。**在真的需要全局排行榜之前，不引入。**

**为将来留的口子**：`LeaderboardPort` 现在就是接口，本地实现是 `LocalLeaderboard`；若将来上全局榜，只需新增 `RemoteLeaderboard` 适配器 + 一个 Worker，其余代码零改动。

---

## 11. ADR 清单

### ADR-001：按环纵向切，废除按模块迁移
- **状态**：Accepted
- **背景**：legacy 22 文件 0 条 import、81 个全局、4 个超级全局占 1,019 处引用；v3 的按模块迁移已产出 4,400 行未被 bundle 的死代码与 1 个只读适配器。
- **决策**：迁移单位是"环"（内容/模拟/渲染/场景/存档），不是"文件"。
- **后果**：单阶段跨度大（P3 2-3 周），但适配器数量从 O(22) 降到 O(1)；代价是 P3 期间必须保住 `?sim=v1` 开关一个周期。

### ADR-002：实体身份用句柄，不用对象引用
- **状态**：Accepted
- **背景**：三套反向指针（`_arrayIdx`/`_catIdx`/`_layerIdx`）产生 3 条独立漏删路径，7200 帧后桶条目 3.30x、overdraw 5.20x。
- **决策**：`EntityId = slot(20b) | gen(12b)`；所有注册表与事件只存 id。
- **后果**：每次访问多一次 `gen` 校验（约 1 次比较 + 1 次数组读），换来"失效引用可检测"。为省这次开销的替代方案（裸 slot）会让 stale handle 静默命中新实体，不可接受。

### ADR-003：定步长 60Hz + 有界追帧
- **状态**：Accepted
- **背景**：`Math.random` 357 处调用点、时间靠 `rawDt` 直传，导致回放/每日挑战不可复现、低帧时物理穿透。
- **决策**：`FIXED_DT = 1/60`，`MAX_CATCHUP = 3`，超出丢弃并计数。
- **后果**：极低端机上画面会变慢（不追帧），换取确定性与不穿透。副作用红利：每日挑战和平衡仿真第一次可信。

### ADR-004：渲染读快照，不读活实体
- **状态**：Accepted
- **背景**：`_draw` 遍历桶且不去重；同实体单帧最多 17 次绘制；`bullets.js` 的 save/restore 不对称（1 vs 16）。
- **决策**：模拟末尾写 SoA 双缓冲快照，渲染只读快照并合批。
- **后果**：多一次 O(n) 拷贝（约 500 实体 × 8 字段）；换来渲染不可能改状态、overdraw 结构上 ≤ 1、批处理成为可能。

### ADR-005：内容用 TS 模块而非 JSON，构建期预烘
- **状态**：Accepted
- **背景**：内容规模 92 敌 + 65 武器 + 442 技能 + 88 流派，且 33 个敌人当前无美术。
- **决策**：`export const` + `satisfies`；`build-content.mjs` 做交叉引用/循环/区间校验并预烘 `PathOp`。
- **后果**：改内容要重建；换来编译期 typo 检查 + 零运行时解析 + Vite 自动 hash。

### ADR-006：场景双层（SceneStack + Arena）
- **状态**：Accepted
- **背景**：20 个 DOM 屏靠 `display` 手工切；5 个全局布尔散落 40+ 处；无局内环境概念。
- **决策**：会话级用栈式状态机 + 声明式守卫；局内环境用内容化的 `ArenaDef` + `ZoneDirector`。
- **后果**：`suspend: 'freeze'|'slow'|'none'` 成为显式契约；不再有"某个界面忘了 pause"的 bug 类别。

### ADR-007：存档 v4 全局版本 + 迁移链，局内不写档
- **状态**：Accepted
- **背景**：8 个 Manager 各有 `_VERSION`，无全局版本；写入点散落。
- **决策**：单一 `SaveV4` + `MIGRATIONS` 链 + 4 个提交点。
- **后果**：老档需要写 3 段迁移代码；换来"加字段不丢进度"。

### ADR-008：部署留在 Pages，内容独立 chunk，预算门禁阻断构建
- **状态**：Accepted
- **背景**：CF 硬限额远未触及；真瓶颈是 313.8 KB gzip 单 chunk 与必须先解析 54,989 行 legacy。
- **决策**：6 chunk 按环拆；首帧 ≤ 180 KB gzip；超预算构建失败；`navigateFallback: null`。
- **后果**：暂时无法用 Workers 的能力（无服务端）；换来零服务端运维与不可能出现的版本偏移。

---

## 12. 这套架构会长在哪（以及怎么发现长歪了）

### 12.1 明确的失败信号（出现任一即说明架构被绕过）

| 信号 | 检测方式 | 含义 |
|---|---|---|
| `src/sim` 出现 `document` / `localStorage` / `Math.random` | dep-cruise + grep 门禁 | 边界破了 |
| `src/render` 出现对 `Entity` 的可变引用 | TS 类型（`Readonly<Snapshot>`）+ dep-cruise | 渲染开始改状态 |
| `content` 出现函数副作用 | `build-content.mjs` 检测 `function` 字段 | 内容不再是纯数据 |
| 新增 `window.X` 全局 | `verify-globals.mjs` 断言全局名集合只减不增 | 回到全局耦合 |
| `switch (pattern)` / `switch (action)` 再次出现 | grep 门禁：`case '` 总数上限 | 内容管线被绕过 |
| bundle 里出现两个 `SimClock` / 两个 `Registry` | 构建后扫描重复符号 | 双轨复发 |
| 首帧字节 > 180 KB | `gate-budget.mjs` | 拆包退化 |

### 12.2 三个最容易走歪的地方（提前说明）

1. **"先修 legacy 再说"的无限循环**：P0 是止血，不是终点。P0 完成后 overdraw 会降到 1.0x，体感问题会"看起来解决了"，于是 P1-P3 被无限推迟。**防线：P0 的验收门里就包含"P1 的 contracts 目录已建且 dep-cruise 零违规"** —— 把下一步的起点写进上一步的完成定义。
2. **"顺手重构"式的 P3 拆分**：P3 期间一定会有人提议"先把子弹系统换掉，风险小"。这会立刻产生两套注册表。**防线：`Registry` 一旦落地，`legacy` 的 `core.js` 实体管理代码必须在同一个 PR 内删除，不允许共存。**
3. **美术变成新的 switch**：`ART` 表如果被写成 `if (id === 'x') ... else if ...`，就等于把 33 个 `default` 分支换成 92 个分支。**防线：`ART` 的类型是 `Record<EnemyId, Art>`，`Art` 里只有 `hull/wing/core/trail` 四个组合器，没有 `custom: () => void` 这个逃逸口。**

### 12.3 与现有工作的接口

- **P0 止血**：直接采用 `DIAGNOSIS-stg-v3.0.1.md` 的 P0-1/3/4/5/9/10/11/12（本文件 §1.4/1.5 的架构解释与之一致，不重复其代码）。
- **性能门禁**：采用 `tools/bench-soak.mjs` + `tools/soak-baseline.json` 作为基线，把 §4.4 的四个阈值写进 `npm run gate`。
- **性能档位**：`src/core/DeviceProfile.ts` 是当前唯一被正确接线的"新层"模块，v4 直接沿用（`tier` / `maxDpr` / `qualityTier` 三个能力正好对应 §4.4 的 `Budget` 与 §5 的 `RenderBudget`）。
- **池统计**：`pool-adapters.js` 的只读视图思路保留，但 v4 里 `PoolRegistry` 直接就是真源，不再需要视图。

### 12.4 与 `docs/REFACTOR-PLAN-v3.1.md` 的关系（两份文档不冲突，但取向不同）

工作区里同时存在 `docs/REFACTOR-PLAN-v3.1.md`（增量路线：P0 基线 → P1 数据 → P2 核心容器 → … → P7）。两者的关系必须说清楚，否则会被当成两套互相竞争的方案：

| 维度 | REFACTOR-PLAN-v3.1 | 本文件 ARCHITECTURE-v4 |
|---|---|---|
| 时间尺度 | 2-3 周，交付 v3.1.0 | 6-9 周，交付 v4.0 |
| 迁移单位 | 阶段（P0-P7），每阶段改若干文件 | 环（内容/模拟/渲染/场景/存档），一次换心 |
| 对 `GameLoop` 的态度 | **接线复用**（`new GameLoop({update,draw})`，legacy `_loop` 降级为 fallback） | **删除**（缺定步长，语义不足） |
| 对 `Entity` 的态度 | **接线复用**（三态 active/alive/destroyed） | **删除**（三态是幽灵实体的根源） |
| 上限溢出 | 在 `pendingAdd` flush 时**二次校验** | 预算移到 `lease()`，结构上消除 |
| 门禁 | 保留 39+ 脚本 + 新增 3 个 CDP 门禁 | 收敛为 11 个门禁 |

**明确的取舍**：两条路线在 P0/P1 上**完全一致**（都要先止血、先把数据收口），分歧点在 P2。

- 如果目标是**尽快上一个更稳的 v3.1**（例如近期要发布/要止住用户投诉），走 REFACTOR-PLAN-v3.1 是对的：它的每一步都能独立发布，代价是 `GameLoop`/`Entity` 会被接上去、然后在 v4 里再拆掉——**这是明确的沉没成本，约 3-5 天**。
- 如果目标是**一次解决架构问题**（用户的原话是"彻底重构"），则不应接线 `GameLoop`/`Entity`：它们的模型已被本文件 §3/§4 判定为需要废除。接上去只会让 v4 多一轮拆除。

**建议的实际路径（合并两者优点）**：
1. 采用 v3.1 的 **P0（基线冻结 + 修 4 个红脚本 + 3 个 CDP 门禁）** —— 这部分两边都必需；
2. 采用 v3.1 的 **P1（数据层收口 + 消同名冲突）** —— 与本文件 P2 同目标；
3. 跳过 v3.1 的 P2「接线 GameLoop/Entity」这个具体做法，改为**只做上限溢出修复**（独立提交、可单独回滚），然后直接进本文件的 P1（端口冻结）→ P3（换心）。

这样 v3.1 的价值（止血 + 门禁 + 数据收口）全部保留，而它的沉没成本（接线将被删除的两个模块）被避开。

---

## 附录 A：目标目录树

```
src/
├── shell/                     # 环外宿主
│   ├── boot.ts                #   入口编排：content → sim → render → scene
│   ├── dom.ts                 #   screen 骨架构建（替代 index.html 的 20 个 div）
│   ├── errors.ts              #   全局错误边界 → error 覆盖层（永不黑屏）
│   ├── visibility.ts          #   pagehide/visibilitychange（替代 bootstrap.ts:33-39 的补丁）
│   └── sw.ts                  #   SW 注册与更新提示
├── contracts/                 # 端口冻结（P1 产出）
│   ├── world.port.ts  content.port.ts  render.port.ts
│   ├── save.port.ts   audio.port.ts    input.port.ts  flow.port.ts
│   └── assert.ts              #   dev-only 环守卫
├── content/                   # R1（叶子）
│   ├── schema.ts   ids.ts   registry.ts   tags.ts
│   ├── enemies/    weapons/  skills/      factions/
│   ├── arenas/     waves/    arts/
│   ├── ops/                   #   14 个 EffectOp
│   ├── kernels/               #   6 emit / 6 motion / 8 loco / 5 emitter
│   ├── content.gen.ts         #   构建产物（勿手改）
│   └── index.ts               #   聚合导出（动态 import 边界）
├── sim/                       # R2
│   ├── clock/SimClock.ts  rng.ts
│   ├── entity/{id,Registry,Budget,kind}.ts   entity/reset.gen.ts
│   ├── pool/Pool.ts
│   ├── space/{SpatialGrid,Query}.ts
│   ├── world/{World,facade}.ts
│   ├── phase/*.ts             #   §4.2 的 14 个阶段
│   ├── director/{ZoneDirector,ThreatModel,WavePlan}.ts
│   ├── combat/{Impact,Queue,Chain}.ts
│   ├── economy/*.ts
│   ├── snapshot/Snapshot.ts
│   └── diagnostics.ts
├── render/                    # R3
│   ├── CanvasRenderer.ts  batches/*.ts
│   ├── caches/{Gradient,Glyph,Atlas}.ts
│   ├── backdrop/Parallax.ts
│   └── art/{compiler,executor}.ts
├── scene/                     # R4
│   ├── graph.ts  SceneStack.ts  InputRouter.ts  guards.ts
│   └── zones/Arena.ts  zones/ZoneDirector.ts
├── save/                      # R5
│   ├── schema.ts  migrations/*.ts  SaveService.ts  ports.ts
└── ui/                        # R4 的视图层（按场景动态 import）
    ├── screens/{menu,codex,shop,settings,charSelect,talent,challenge,seasonPass,leaderboard}/
    ├── hud/  overlays/  fusion/  backPack/
    └── components/{button,card,toast,toggle}.ts
```

**行数预算**（防"新层又变成 54,989 行"）：

| 环 | 目标行数 | 备注 |
|---|---|---|
| content | ≤ 8,000 | 其中 `content.gen.ts` 约 3,000 是生成物 |
| sim | ≤ 12,000 | 含 14 阶段 + 27 内核的调用侧 |
| render | ≤ 3,500 | |
| scene | ≤ 3,000 | |
| save | ≤ 1,200 | 含 3 段迁移 |
| ui | ≤ 9,000 | 20 屏，均摊 450 行 |
| shell | ≤ 800 | |
| **合计** | **≤ 37,500** | 对比 legacy 54,989，且无全局耦合 |

## 附录 B：门禁清单（`npm run gate` 组成）

| 门禁 | 类型 | 断言 | 替代谁 |
|---|---|---|---|
| `gate-budget` | 构建 | 6 chunk + 首帧 ≤ 阈值 | 无（新增） |
| `gate-rings` | 静态 | dep-cruise 零违规 | `verify-migration` |
| `gate-content` | 构建 | schema/交叉引用/循环/区间/ART 全覆盖 | `verify-data`、`verify-fusion`、`verify-content-*`、`verify-art-coverage`（新） |
| `gate-kernels` | 静态 | `switch (pattern\|action\|ai)` 的 `case` 总数 ≤ 40；且每个内核至少被 1 条内容引用 | `verify-skills`、`verify-new-weapons` |
| `gate-reset` | 行为 | 全 kind 重置完整性（§3.5） | `verify-pools`、`verify-lifecycle` |
| `gate-soak` | 行为 | overdraw ≤ 1.05 / 退化比 ≤ 1.15 / new 对象 ≤ 0.5/帧 / 池 dropped → 0 | `bench-soak` + `verify-endless-load` |
| `gate-resilience` | 行为 | 注入 5 用例不崩、不幽灵、不漏 save | 无（新增，对应 `DIAGNOSIS` §5.4） |
| `gate-difficulty` | 行为 | 60 波 Threat/Power 落在带内 | 无（新增） |
| `gate-scene` | 行为 | 20 屏全可达、守卫表无死锁、ESC 路由唯一 | `verify-*-ui`、`verify-responsive` 的一部分 |
| `gate-save` | 行为 | v1→v4 迁移不丢字段、损坏档降级 | 无（新增） |
| `gate-globals` | 静态 | `window.X` 全局名集合只减不增 | 无（新增） |

从 39 个 grep 脚本 → 11 个门禁（其中 5 个是行为断言）。**游离的 25 个脚本在 P6 一并删除**——它们中有 19 个断言的是即将不存在的文件行号。

---

*本文件是架构决策记录，不含实现代码。实现按 §9.2 的 P0→P6 推进，每阶段的验收门以附录 B 为准。*
