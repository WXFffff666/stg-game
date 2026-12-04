# REFACTOR-AUDIT：星域战机 (Star Domain STG) 重构审计报告

> 审计日期：2026-08-07
> 审计对象：`D:\Works\stg-game`（仓库根）
> 代码规模：`src/legacy/` 19 个 JS 文件约 4.5 万行；`src/engine/` 6 个 TS 补丁模块；`src/features/` 1 个 TS 功能模块
> 基线：`npm run build` 退出码 0，`npm run verify` 退出码 0（18 个 verify 脚本全部 PASS，详见 REFACTOR-LOG.md）
> 本文档仅审计与建议，不改任何 `src/` 代码。所有 file:line 以本次审计时磁盘实际内容为准。

---

## 目录

1. [当前架构图](#1-当前架构图)
2. [根本原因：死亡螺旋全链路（含 file:line 证据）](#2-根本原因死亡螺旋全链路含-fileline-证据)
3. [旧架构为什么不适合继续堆功能](#3-旧架构为什么不适合继续堆功能)
4. [推荐的最终技术路线（选 A：Canvas 2D + TS 核心重写）](#4-推荐的最终技术路线选-acanvas-2d--ts-核心重写)
5. [新架构目录树](#5-新架构目录树)
6. [迁移顺序（7 阶段）](#6-迁移顺序7-阶段)
7. [关键性能优化点](#7-关键性能优化点)
8. [如何验证 PC/手机/平板稳定](#8-如何验证-pc手机平板稳定)
9. [部署到 Cloudflare Pages 的注意事项](#9-部署到-cloudflare-pages-的注意事项)
10. [附录：审计事实清单](#10-附录审计事实清单)

---

## 1. 当前架构图

```
index.html (DOM 壳 + #boss-bar/#pause-overlay 等 HUD 容器)
   └── src/main.ts (入口，顺序 import)
         ├── styles/main.css, season-pass.css
         ├── engine/ bootstrap.ts (启动时 4 个 applyXxx 补丁 + 3 个 patchXxx)
         │     ├── balance.ts        (运行时改 GAME_CONFIG.BALANCE)
         │     ├── content-ext.ts    (扩展内容)
         │     ├── mass-content-ext.ts
         │     ├── i18n.ts
         │     └── perf-ext.ts       (飘字预算/子弹回收/移动端)
         ├── features/season-pass.ts
         └── legacy/ 19 个全局脚本（按依赖序 import，全部挂 window.*）
               config.js → codex.js → faction-* → homing.js → upgrade-track.js
               → core.js → storage.js → audio.js → particles.js → player.js
               → bullets.js → weapons.js → enemies.js → items.js → skills.js
               → ui.js → main.js

运行时数据流（全局对象，非依赖注入）：
  window.game (Game 单例, core.js)
      ├── entities[] / pendingAdd[] / pendingRemove[]   (core.js:166-167)
      ├── collisionGrid[] 16×24                         (core.js:589-600, config.js:108-109)
      ├── layerBuckets[0..7]                            (core.js:1151-1158)
      ├── bulletPool / particlePool / enemyPool / itemPool (core.js:533-563)
      └── 主循环 _loop = 单一 requestAnimationFrame       (core.js:863-942)
  window.player (Player, player.js) — _modifiers / _stats / _baseStats
  window.skillManager (SkillManager, skills.js) — _activeTimers / _tempBuffs / _modifiers
  window.ui (UI, ui.js) — 每 3 帧 updateHUD (core.js:927-931)
  window.audio (Audio, audio.js) — Web Audio API + setTimeout 自链 BGM
  window.homingTargets (HomingTargetManager, homing.js) — 每 10 帧共享寻敌
```

**架构要点：**
- 单一 RAF 主循环在 core.js:863 `_loop`，hitstop 冻结分支 870-885、恢复斜坡 887-897、dt 钳制 905、低性能检测 908-910、`_update` 913-914、HUD 降频 927-931、`_draw` 940。
- 实体数组用"追加式 pendingAdd/pendingRemove"缓冲 + `_arrayIdx` 反向指针（core.js:1013-1046）。
- 空间网格 16×24 已在 core.js:589-750 实现（`_buildCollisionGrid` 607-650、`_getNearbyEntities` 658-676、`_getNearbyInRadius` 688-709）。
- HUD 是 DOM，由 ui.js:1731-1893 每 3 帧无条件整刷。
- 引擎补丁（engine/*.ts）通过 `window.setInterval` 轮询探测 + 函数替换的方式"补丁" legacy 全局对象，见 bootstrap.ts:22-31、perf-ext.ts:10-29。

---

## 2. 根本原因：死亡螺旋全链路（含 file:line 证据）

> 注意：本次审计读取磁盘实际内容时发现，代码自审计任务给定行号以来有增量改动（例如 skills.js 的 `_applyTempStatMod` 现在会在 10521-10525 注册 `_activeTimers`，core.js 的 pendingRemove 已改为先于 pendingAdd flush 见 1013-1046）。下面每条按"现状 + 证据行号"如实记录，若与旧认知有出入会显式标注。

### 2.1 四个输入性缺陷（可独立触发，也互相放大）

**BUG-1 temp buff 泄漏（对象/数组无限增长）**
- 现状：skills.js:10494-10526 `_applyTempStatMod` 现在同时 push `_tempBuffs`（10506-10510）、push `player._modifiers`（10513-10516）、并注册 `_activeTimers`（10521-10525）。即主入口已接入 timer 到期清理（`_removeTempBuffs` 10575、`_activeTimers` 递减循环 2439-2446）。
- 但仍有第二入口未接定时器：skills.js:10533-10569 `_registerTempTimer` 收集 `fx.duration === undefined` 的效果（10539），把这些"本来永久"的 mod 补标 `_tempId` 并注册 timer。它只在 `_fireConditional` 走到 `skill.duration` 分支时调用（2641-2648）。若某技能带 `duration` 但效果同时含 `stat` + 独立 `duration`，两条路径都可能把同一批 mod 当临时处理（10542-10556），存在**重复标记/重复回收**风险：同一个 `_tempId` 可能进 `_tempBuffs` 两次（10506 与 10550），`_removeTempBuffs` 会遍历 `_tempBuffs` 按 id 清理，通常无害但数组抖动。
- 更直接的泄漏残余：`_tempBuffs` 与 `_modifiers` 的清理只发生在 timer 到期（2442-2444），一旦 `_activeTimers` 因 `remaining` 为 `undefined`（某些调用点未传 duration）而永不归零，`NaN <= 0` 为 false，timer 永不到期 → 泄漏。本次审计在 17 个调用点中确认多数传了 `duration`（4463/4464/4841/5534/6331/6332/7034/7564/8221/9746/9940/9964/10060/10108/10109/10290），但 `_doOverdrive` 3814 处依赖 `duration = duration || 6000`（3809-3810）兜底。
- 结论：主入口已修复，但"条件技能双入口 + 未定义 duration 兜底"仍是剩余风险点。死亡螺旋的燃料是 `_modifiers[stat]` 数组无限 push 后 `_recalculateStats` 每次全量遍历（见 BUG-5）。

**BUG-2 池重入竞态（对象池 + 数组顺序）**
- 现状：core.js:1013-1046 `_update` 开头**已改为先 flush pendingRemove（1018-1037）再 flush pendingAdd（1039-1046）**，注释 1015-1017 明确说明这是针对 BUG-2（死亡实体 returnToPool 后被同帧新发射子弹复用）的顺序修复。任务给定行号（1042-1069 pendingAdd 先于 pendingRemove）对应的是旧顺序，现已调换。
- 残余：perf-ext.ts:92-104 `patchBulletRecycle` 的驱逐路径（玩家子弹超上限时 `while (g.playerBullets.length >= lim)` 从队首 `playerBullets[0]` 驱逐，96-102 行调用 `old._deactivate()`）。`_deactivate` 内 bullets.js:1021-1031 执行 `removeEntity` + `returnToPool`。队首驱逐 + `_arrayIdx` 交换删除（core.js:1025-1032）组合下，若驱逐发生在帧中 `_update` 之外（例如 `_fireWeapon` 同步发射时），被驱逐子弹的 `_arrayIdx` 可能尚未刷新，下一次 `_update` 的 fallback `indexOf`（1022-1023）会退化 O(n)。不会永久泄漏，但属于每次超限时的抖动成本。
- bullets.js:1030 `_deactivate` 的 `returnToPool(window.game.bulletPool, this, 600)` 是同步归还，配合 core.js:503-507 `returnToPool` 只在 `pool.length < maxSize` 时入池，池有界。

**BUG-3 经济失控（事件频率爆炸）**
- main.js:1014-1025 `IN_RUN_SHOP_ITEMS`：
  - 固定价：attackPower 50 / maxHp 40 / moveSpeed 45 / fireRate 60 / critChance 70 / pickupRange 35（1015-1020），与波次/时长/收入完全解耦。
  - 复合叠乘：fireRate `{ stat: 'attackSpeed', op: 'multiply', value: -level * 0.12 }`（1018），maxLevel 8，即 8 级叠乘 `-0.96`。attackSpeed 进入武器开火率（ui.js:1839 `effRate = fCfg.fireRate * (stats.attackSpeed || 1)`），玩家能买到接近 0 的射击间隔。
  - 叠加多路倍率：ui.js:1840-1846 再乘 `cooldownReduction` 与 `skillManager.getWeaponFireRateMult(wId)`，三路叠乘无上限。射速 ×25 意味着开火/事件频率 ×25，是事件系统（`_fireConditional`、active 技能、特效、粒子）的放大器。

**BUG-4 死代码（维护噪音 + 误导）**
- core.js 旧 `checkCollisionWithGrid`：本次审计在 core.js 中已找不到该方法（磁盘 1370 行，findstr 全仓 0 命中），说明已被删除或改名。当前碰撞入口为 `checkCollision(a,b)`（core.js:1297）配合网格查询 `_getNearbyInRadius`（688-709）。
- storage.js:184 `saveGame`：定义存在，**全仓无调用者**（grep 仅命中定义行 184 与自身 console.warn 203），死代码。
- main.js:411 `drawBossHealthBar`：定义存在，main.js:408 注释明确"Boss 血条现在通过 DOM (#boss-bar)渲染"，函数体 411-429+ 无调用者，死代码。
- audio.js:198 `playShoot`：定义存在；audio.js:683 在 `playWeaponShoot` 的 default 分支里调用它。而 `playWeaponShoot`（audio.js:629）全仓无调用者。即 `playWeaponShoot → playShoot` 整条链死代码（仅被自身内部引用），`playShoot` 没有其他调用者。

**BUG-5 recalc 爆炸（每事件全量重建）**
- player.js:2034 `_recalculateStats`：每次从 `Object.assign({}, this._baseStats)`（2036）克隆一份新对象，然后遍历 `this._modifiers` 全部 stat（2043-2079），每个 stat 内再遍历所有 mods（2050-2063）。`Object.assign` 每调用分配一个新 stats 对象。
- 调用频率：player.js:2249 `takeDamage` 存活时必调、2268 `heal` 有实际恢复时必调，另有 1886/1937/1987/2000/2014/4101/9725/10517/10600 共 9+ 处调用点（grep 确认）。skills.js 中 `_applyTempStatMod`（10517）、`_registerTempTimer` 到期（10600）也触发。
- 复杂度：O(总 mods) 每次调用 × 高频事件。结合 BUG-1（mods 无限增长）与 BUG-3（事件频率爆炸），总开销是 O(mods × events)，即死亡螺旋的核心 O(n²) 部分。

### 2.2 BGM 嘟嘟音（setTimeout 自链的偶发回响）

- audio.js:380-514 `startBGM` / `_scheduleBassPulse` / `_scheduleArp` / `_scheduleMelody` / `stopBGM`。
- 三条 `setTimeout` 自链：435（bass pulse，500ms）、466（arp，4000ms）、490（melody，4000ms）。
- `stopBGM`（493-514）置 `_bgmRunning = false` 并在 400ms 后 stop 所有 `_bgmNodes`。但已排队的 `setTimeout` 回调仍会在未来触发一次 `_schedule*`；回调首行检查 `if (!this._bgmRunning) return;`（425/439/470）所以正常是安全退出。
- 问题：主线程阻塞时（死亡螺旋）`setTimeout` 回调**延迟**执行而非丢弃。主线程恢复的瞬间，积累的多个回调可能在同一 tick 连续创建 OscillatorNode（452-462/477-487），叠加持续 bassOsc（399-407）→ 用户听到"嘟嘟嘟嘟"。主线程完全饿死时 `setTimeout` 无法回调 → 音乐消失。这两个现象与"卡顿期嘟嘟声 / 卡死时无声"的用户报告一致。

### 2.3 低性能模式是事后触发

- core.js:738-770 `_checkLowPerformance`：`LOW_FPS_THRESHOLD=30`（config.js:112）、`LOW_FPS_DURATION=3000`（113）、`LOW_FPS_CHECK_INTERVAL=500`（114）。必须连续低帧 3 秒才 `_enableLowPerfMode`（766-769）。
- 手机端已经掉了 3 秒帧率（可能已造成明显卡顿、错过弹幕）才降质，属于"灾难已发生后的止损"，不是预防。手机端在 `_initPools`（core.js:518-530）与 perf-ext.ts:10-29 才提前降质。

### 2.4 死亡螺旋链路（合并图）

```
BUG-3 经济失控（射速×25）
   └─→ 开火/事件频率爆炸
         └─→ 每事件 _recalculateStats（BUG-5）—— O(mods) 全量重建，Object.assign 每调用分配
               └─→ BUG-1 mods 增长 + 事件频率 → O(mods × events) 主线程持续变慢
                     └─→ dt 钳制 50ms（core.js:905）掩盖不了累积滞后
                           └─→ FPS < 30 持续 3s → 低性能模式（core.js:766-769，太晚）
                                 └─→ 主线程饿死 → BGM setTimeout 回调延迟批量触发
                                       └─→ "嘟嘟嘟嘟"（audio.js:435/466/490）
                                       └─→ 完全饿死 → 音乐消失
```

**一句话结论**：这不是单一 bug，是"无界增长（mods/频率）× 每次全量重建（recalc）× 事后降级（低性能模式）× 异步自链（BGM）"四层耦合形成的死亡螺旋。任何单点修复都会被其他三点放大。

---

## 3. 旧架构为什么不适合继续堆功能

1. **全局状态蔓延，无法裁剪**
   - 19 个 legacy JS 全部挂在 `window.*` 上，通过全局单例互相引用（game/player/skillManager/ui/audio/homingTargets）。主循环（core.js:863-942）一步到位调用 `_update` 中所有系统，任何系统要降频/跳过都必须改 `_update` 本体。
   - 例：HUD 想降频只能靠 core.js:930 的 `_hudFrame % 3` 魔法数；技能想节流只能靠局部累加器（verify-perf.mjs 逐个列举了 7 处每帧 O(n) 扫描的节流累加器），没有统一的调度层。

2. **引擎补丁用"轮询 + 替换"维持生存**
   - bootstrap.ts:22-31 在 legacy 模块加载后逐项补丁；perf-ext.ts 的每个 patch 都是 `setInterval(() => tryPatch(), 100)`（25-28/66-69/110-113）等待全局对象出现再替换方法。这类补丁是脆弱的时间依赖：一旦 legacy 初始化顺序或命名变化，补丁静默失效。balance.ts 直接改 `cfg.BALANCE` 共享对象，无类型、无校验。

3. **每帧分配与字符串拼接无约束**
   - skills.js 现存 28 处 `createRadialGradient`（审计计数；旧认知 40+，已减少），firePillar 的 draw 每帧创建渐变（4598-4602）。main.js:365 每帧 `createLinearGradient` + 120 颗星的 fillRect（373-386，每帧 120 次 fill + alpha 计算）。这些不是"池化/缓存"而是逐帧堆 GC。
   - ui.js HUD 每 3 帧 20+ 次无条件 DOM 写（见 7.4），字符串/模板拼接不可追踪。

4. **扩展即复制粘贴**
   - 100+ 技能、50+ 武器、40 种敌人 AI 都是 config.js 数据 + skills.js/weapons.js/enemies.js 里的巨型 switch/分支（skills.js `_applyEffect` 190 种 action case、weapons.js 61 种 pattern case）。加一个技能要同时动 config + skills + i18n + faction-mods + verify 脚本（verify 链 18 个脚本本身就是这种架构的补偿）。

5. **没有单元测试边界，只有 grep 型 verify**
   - `npm run verify` 是 18 个 `tools/verify-*.mjs` 的 grep/正则断言（例如 verify-perf.mjs 检查"无每帧 Math.sqrt"）。它们能拦住"回归到某行号"，但拦不住性能、内存与行为退化。一旦核心重写，这套 verify 全部失效，必须以新架构的 profiling/单元测试替代。

---

## 4. 推荐的最终技术路线（选 A：Canvas 2D + TS 核心重写）

### 四路线对比

| 维度 | **A. Canvas 2D + TS 核心重写**（推荐） | B. 批量精灵渲染 | C. PixiJS | D. Phaser |
|---|---|---|---|---|
| 内容迁移 | 零内容迁移（数据/config/skills/weapons 原样复用） | 需美术出图集（弹幕帧/粒子/图标） | 需重写绘制层 + 兼容 PIXI.Graphics | 全量重写（框架 API 重做） |
| 重写量 | 核心循环+实体+渲染 1-1.5 万行 TS | 渲染层重写 3-5 千行 + 美术资源 | 3-4 万行（同步迁移全部内容） | 全重写 + 框架绑定 |
| 性能 | 手写池 + 预渲染位图可到 60fps 手机 | 高（合成少）但受图集约束 | 高，但 `PIXI.Graphics` 画大量小形状不快（正是本项目弹幕形态） | 中高，引擎自身开销固定 |
| 弹幕几何复杂度 | 完全可控（自绘圆/线/弧最省） | 中 | 几何 shape 多时反而退化 | 中 |
| 依赖 | 0 新依赖（现用 Canvas 2D） | 无 | +3 万行 runtime | 大 runtime |
| 学习/调试成本 | 最低，掌握现有绘制 API | 中 | 中高 | 中高 |
| 与现有 codebase 契合 | 最高：复用 config/skills/weapons 数据层 | 中 | 低 | 低 |
| 死亡螺旋消除 | 直接（新循环/池/调度一次到位） | 只解决渲染部分 | 只解决渲染部分 | 只解决渲染部分 |

**结论：选 A。** 理由：
1. 本项目痛点是"循环调度 + 无界增长 + 全量重建"，不是绘制层。A 方案直接重建调度与数据流，渲染层继续用 Canvas 2D（已能承载 120 星 + 28 处渐变，瓶颈在每帧分配而非 Canvas 本身）。
2. 内容量 200+ 技能/50+ 武器/87 流派全部是纯数据，A 方案可**零迁移**复用（这是 C/D 做不到的，也是 A 的最大红利）。
3. 手机端 Canvas 2D 预渲染（离屏缓存渐变/星图）即可达标，无需引入 GPU 框架。
4. 风险最低：可分阶段替换，legacy 与 new core 可并行运行。

---

## 5. 新架构目录树

```
src/
├── main.ts                  # 入口：样式 + 新 core 启动 + 补丁层
├── core/
│   ├── Game.ts              # 游戏容器：场景/暂停/时间缩放/主循环调度
│   ├── Loop.ts              # 单一 RAF 调度器（阶段化：fixed-step + render + late）
│   ├── Time.ts              # dt 钳制/打击停顿/时间缩放
│   ├── Entity.ts            # 实体基类 + _arrayIdx/_catIdx 反向指针
│   ├── EntityManager.ts     # 数组池 + pendingAdd/Remove 顺序保证（继承现有修复）
│   ├── SpatialGrid.ts       # 16×24 网格（迁移 core.js:589-750）
│   └── ObjectPool.ts        # 有界池（迁移 core.js:494-507）
├── entities/
│   ├── Player.ts            # 迁移 player.js 属性系统（stats/modifiers 重算 → 增量更新）
│   ├── Bullet.ts            # 迁移 bullets.js
│   ├── Enemy.ts             # 迁移 enemies.js
│   ├── Item.ts              # 迁移 items.js
│   └── Particle.ts          # 迁移 particles.js
├── systems/
│   ├── SkillSystem.ts       # 迁移 skills.js（效果表驱动，替代 190 个 case）
│   ├── WeaponSystem.ts      # 迁移 weapons.js（pattern 表驱动）
│   ├── HomingSystem.ts      # 迁移 homing.js + 反向寻敌场（见 7.5）
│   ├── CollisionSystem.ts   # 网格碰撞（替代 main.js 3284/3316 线性扫描）
│   ├── WaveSpawner.ts       # 迁移 enemies.js waveSpawner
│   ├── ShopSystem.ts        # 迁移 main.js 商店（修复 BUG-3 经济）
│   ├── UpgradeSystem.ts     # 迁移 upgrade-track.js
│   ├── AudioSystem.ts       # 迁移 audio.js，BGM 改 AudioScheduledSourceNode 单次调度（去 setTimeout 自链）
│   └── EffectSystem.ts      # 临时 buff 生命周期（timer 注册/到期清理，修复 BUG-1 残余）
├── pools/
│   ├── BulletPool.ts
│   ├── ParticlePool.ts
│   ├── EnemyPool.ts
│   └── DamageNumberPool.ts
├── data/
│   ├── config.ts            # 迁移 config.js（类型化）
│   ├── skills.ts            # 迁移 SKILLS（含 faction/mass 扩展合并）
│   ├── weapons.ts           # 迁移 WEAPONS
│   ├── enemies.ts           # 迁移 ENEMIES
│   ├── factions.ts          # 迁移 FACTION_* 三件套
│   └── i18n.ts              # 迁移 engine/i18n.ts
├── ui/
│   ├── Hud.ts               # 迁移 ui.js updateHUD（脏标记 + 差量 DOM 更新，见 7.4）
│   ├── Menu.ts              # 迁移 ui.js 菜单面板
│   └── HudResources.ts      # 资源/金币/经验差量更新
└── utils/
    ├── rng.ts               # 可复现随机（每日挑战 seed）
    ├── math.ts
    ├── storage.ts           # 迁移 storage.js（删死代码 saveGame，见 2.1 BUG-4）
    ├── draw.ts              # 预渲染渐变/位图缓存（替代每帧 createRadialGradient）
    └── perf.ts              # 帧统计/低性能判定（预判式，见 7.6）
```

设计原则：
- 数据层（data/）与逻辑层（systems/）分离，内容扩展不再改逻辑。
- 所有系统经 `Loop.ts` 的调度表注册（`onUpdate(dt)` / `onFixedUpdate()` / `onRender(ctx)`），支持按设备降频，替代现有累加器魔法数。
- 对象生命周期由 `EntityManager` + 池统一管理，驱逐统一走池归还路径（修复 perf-ext.ts 92-104 的队首驱逐抖动）。
- UI 层差量更新（脏标记），彻底替代每 3 帧整刷。

---

## 6. 迁移顺序（7 阶段）

每个阶段都以"可构建、可玩、verify 可通过"为验收门。legacy 与 new core 并行：新系统就位后，legacy 对应模块从 main.ts import 链移除。

| 阶段 | 内容 | 迁移源 | 验收标准 |
|---|---|---|---|
| **P0 冻结基线** | 记录 build/verify 退出码（本文档 REFACTOR-LOG.md）；给核心文件行号快照 | 全部 | build=0 / verify=0，游戏可玩 |
| **P1 数据层迁移** | `data/config.ts`、`data/skills.ts`、`data/weapons.ts`、`data/enemies.ts`、`data/factions.ts` 类型化迁移；补 runtime 校验替代 18 个 verify 脚本的 grep 断言 | config.js + engine/content-ext + mass-content-ext + i18n | new data 加载后 legacy 行为不变；verify 脚本对新数据仍 PASS |
| **P2 核心容器** | `core/Game` + `Loop` + `Time` + `EntityManager` + `SpatialGrid` + `ObjectPool` | core.js（循环/实体/网格/池） | 空场景 60fps；池归还/驱逐路径有单元测试 |
| **P3 渲染与视觉** | `utils/draw`（渐变/星图预渲染）+ `entities/Particle` + `DamageNumberPool` | particles.js + main.js 365-387 + skills.js 28 处渐变 | 屏幕 120 星/28 渐变全部缓存；无每帧 createRadialGradient |
| **P4 实体与碰撞** | `Player`（属性增量重算，替代 Object.assign 全量）+ `Bullet` + `Enemy` + `CollisionSystem`（替换 main.js 3284/3316 线性扫描与 skills.js fireNova/firePillar 全量扫敌） | player.js + bullets.js + enemies.js + main.js 碰撞段 | 碰撞走网格；recalc 改增量；敌弹 50/敌身 30 上限取消改为网格局部查询 |
| **P5 系统层** | `SkillSystem`（效果表驱动）+ `WeaponSystem` + `HomingSystem`（反向寻敌场）+ `WaveSpawner` + `ShopSystem`（重做经济）+ `UpgradeSystem` | skills.js + weapons.js + homing.js + main.js 商店 + upgrade-track.js | 修复 BUG-3 经济（价格动态、叠乘上限）；事件频率可观测 |
| **P6 UI 与音频** | `ui/Hud` 脏标记差量更新 + `AudioSystem`（BGM 单次调度，去 setTimeout 自链） | ui.js + audio.js | HUD 无每 3 帧整刷；BGM 无"嘟嘟"、无 stop 后残留回调 |
| **P7 收尾** | 删全部死代码（storage.js saveGame、main.js drawBossHealthBar、audio.js playShoot/playWeaponShoot）；旧 verify 替换为单元测试 + profiling 门禁；移除 engine/ 轮询补丁 | 全仓 | build=0；verify 退出码 0 且脚本为"行为断言 + 性能门禁"而非 grep |

---

## 7. 关键性能优化点

### 7.1 有界对象池 + 统一归还路径（修复 BUG-2 残余）
- 现有：core.js:494-507 `getFromPool/returnToPool` 有界；bullets.js:1030 `_deactivate` 归还。perf-ext.ts:92-104 驱逐走 `_deactivate`，但 `playerBullets[0]` 队首驱逐 + `_arrayIdx` 交换删除存在抖动。
- 改法：驱逐改用"最后写入位置游标 + 从池未使用槽位取新实例"，并确保驱逐永远同步归还池；`_update` 中先 remove 后 add 的顺序修复保留（core.js:1013-1046 已是正确顺序）。

### 7.2 增量属性系统（修复 BUG-5 recalc 爆炸）
- 现状：player.js:2036 `Object.assign({}, this._baseStats)` 全量克隆 + 2034-2079 全量遍历。
- 改法：维护"派生属性缓存 + 脏位"。`add/multiply/set` 变更只标记 `_dirty[stat] = true`，`get stats` 惰性重算仅受影响 stat；条件修饰（lowHp/highHp）只在 HP 变化时重估（现状 player.js:2249/2268 每次 takeDamage/heal 都全量，改为只在跨过 30%/70% 阈值时重算）。目标：recalc 从 O(mods) 每事件降到 O(1) 摊销。

### 7.3 渲染零分配（替代每帧渐变/星图）
- main.js:365-387：`createLinearGradient` + 120 星 `fillRect` 每帧。改法：离屏 Canvas 预渲染静态星图一层 + 半透明动态星一层（预渲染 2-3 帧后仅平移绘制）。
- skills.js 28 处 `createRadialGradient`（含 firePillar 4598）：按"颜色 + 半径"字典缓存 `CanvasGradient`，或离屏位图。

### 7.4 HUD 差量更新（主体已落地，仍有热路径分配）
- 当前 `core.js` 每 3 帧（低性能每 5 帧）调 `UIManager.updateHUD()`；HP、分数、等级、经验、击杀、时间、金币和武器槽静态字段均有缓存，只在显示值变化时更新 DOM。
- Boss 与普通敌人数扫描合并为每 30 次 HUD tick 扫描一次，技能栏按技能数量/栈数签名决定是否重建，武器槽 `getSlots()` 结果按槽位签名复用。
- 剩余成本：每个 HUD tick 仍遍历已学技能计算轻量签名和刷新主动技能冷却；`updateBuffBar()` 已复用条目/快照数组，以整数百分比签名跳过未变化的 DOM 同步，但仍遍历活跃增益并拼接签名。商店/状态等子面板也有按需读取路径。
- 连击计时器曾在每个 HUD tick 重置，现已改为转入 idle 时只安排一次淡出，并由 `verify-loop` 假时钟行为断言覆盖。
- HP 颜色与低血量警告改为分段缓存（同段不写 `classList`）；武器冷却百分比抽成 `_weaponCooldownPct()` 方法，每 tick 复用一份有效射速 `Map`，不再为每个槽位重复查询技能射速乘数，也不再每 tick 新建闭包。
- 武器冷却遮罩由 `_syncWeaponCooldowns()` 增量维护：缓存 overlay 节点、仅在整数百分比变化时写 `style.height`、就绪时移除。修复了两个可见性缺陷——重建时 `remove()` 删除遮罩、静态签名命中时直接 `return`，使冷却动画实际上从未显示。
- 背景星空底色渐变改为按画布高度缓存（`_getBackgroundGradient`），`resize` 后重建，消除每帧 `CanvasGradient` 分配。
- 波次 HUD 接线修复：`WaveSpawner` 现挂到 `window.waveSpawner`（UI 读取）与 `game._waveSpawner`（精英词缀读取）。此前两处引用均未赋值，波次公告/进度条恒为 0、词缀系统从不触发。
- 精英词缀权重修复：`_applyAffixes()` 原用 `sort(() => Math.random() - 0.5)` 等概率打乱，配置里的 `weight`（10 到 5）从未被读取，稀有度设计完全落空。现改为加权无放回抽取，与 `_pickEnemyTypes` 同一算法；实测高权重出现率为低权重的 1.91 倍，分布偏差 1.06pp。
- 词缀系统本身已核验：13 个 effect 都真实改写运行时字段（`tank` HP ×2、`berserker` 射速 ×2 等），池化复用有完整 reset 不残留状态，带词缀 update 无异常。
- 词缀指示器改为语义分形：`_drawAffixIndicators()` 原为 13 种词缀共用 3px 圆点，`berserker` 与 `lifesteal` 同为红色、`shield` 与 `tank` 同为蓝紫，玩家无法从外形判断应对方式。现按威胁语义分 9 类形状，且可辨识度断言改为「剔除名称文字后仍唯一」——第一版判据因名称不同而放过了 `heal`/`regen` 同形同色的问题，改判据后捕获并拆分为群体治愈/自身回血/吸血三形。
- 指示器绘制状态隔离：原结尾硬写 `ctx.globalAlpha = 1`，会覆盖其后 Boss 阶段光环的透明度；对隐身敌人则反向暴露（本体半透明、标记全亮）。现用 `save()/restore()` 隔离并让指示器透明度跟随实体 `alpha`，动画相位改用 `moveTimer` 而非每帧 `Date.now()`。
- 长局证据补齐：`verify-endless-load.mjs` 驱动真实 `Game._update()` + `WaveSpawner` 仿真到 60 波（可 `--waves 120`），断言阵列受上限约束、池收敛、难度/HP 封顶、每波帧成本与帧耗时无膨胀。
- 下一步：减少重复冷却/属性查询，保留可见冷却环所需更新频率，避免为减少 DOM 写入造成反馈延迟。

### 7.5 反向寻敌场（flow-field）方案（用户提出）

现状热路径：
- bullets.js:126-141 每颗追踪弹每帧 `window.homingTargets.getTarget() || findNearestTo(...)`（130），`findNearestTo`（homing.js:37-68）先查网格 `_getNearbyEntities`（45-57）失败再线性扫 `enemies` 前 30 个（59-66）。子弹多时逐弹网格查询 → 每帧成本 = 弹数 × 邻居数。
- homing.js:20-27 `tick` 每 10 帧共享一个全局目标，但 `findNearestTo` 是**逐弹**调用（130 行），没有被 `tick` 共享。

**反向寻敌场（seek-field）方案**：
- 敌侧写场：每 2-3 帧（约 40-60ms）遍历**敌人**，把敌人位置写进 12×18 格的场（`seekField[row][col]` 存"离该格最近的敌人 id/距离/方向"或直接存指向最近敌人的梯度），复用现有 16×24 网格（core.js:589-600）缩采样到 12×18。
- 弹侧 O(1) 读：子弹每帧按自己的格子读 `seekField[myRow][myCol]`，得到最近敌人引用，无需逐弹扫描。目标失效（敌人死亡）时回退到共享 `homingTargets.getTarget()`（homing.js:29-32）。
- 收益：逐弹 O(邻居数) → O(1)；重建成本从"弹数 × 邻居"降为"敌数 × 1"（每 2-3 帧一次）。
- 配套：keep `_getNearbyInRadius`（core.js:688-709）供 AOE/连锁技能用（verify-perf.mjs 已确认 8 处调用方）。

### 7.6 预判式低性能模式（替代事后 3s 降级）
- 现状 core.js:766-769：连续 3 秒 <30fps 才降级。
- 改法：`FrameBudget` 记录每帧各系统耗时占比；当"预测帧预算超限"（例如单帧 update 段 >12ms 持续 6 帧）即阶梯降级（先 HUD 再特效再弹幕密度），并在 `_initPools`（core.js:518-530）与首帧就按 `devicePixelRatio`/内存预算定档，而非等故障发生。

### 7.7 手机端放大问题清单（结合现有缓解与残余）
- 现有缓解：index.html:5 `maximum-scale=1.0, user-scalable=no, viewport-fit=cover`；main.css:27 `touch-action:none; -webkit-touch-callout:none`；main.css:38/854/947 `touch-action: manipulation`。
- 残余：
  1. core.js:1116 与 1198 `const dpr = window.devicePixelRatio || 1` **无上限**。高分屏（DPR 3+）画布为 3 倍像素，`_draw` 每层全屏绘制成本 ×9（像素数）。改法：`dpr = Math.min(window.devicePixelRatio || 1, 2)`，或按 FPS 动态降 DPR。
  2. 320px 窄屏下 HUD 与技能栏 DOM 溢出（verify-responsive 第 10 项确认 main.js:2167-2168 教程高亮用裸 px 定位是历史问题，现已改为 gameScale 定位）。
  3. `.toggle`（main.css:2106）基础高度 24px（verify-responsive 第 5 项提示"当前基础 height:24px @main.css:1966"），低于 44px 触控目标建议。注意 verify 脚本判断 1257 行的媒体块高度 28px 达标，基础态仍偏小。

---

## 8. 如何验证 PC/手机/平板稳定

### 8.1 构建与静态门禁（每次提交）
1. `npm run build`（tsc --noEmit + vite build）必须退出码 0。
2. `npm run verify`（18 个脚本）必须退出码 0；**同时**要求 verify 脚本从"grep 断言"逐步替换为行为断言（见 P7）。

### 8.2 自动化性能门禁（新加，替代 grep 型性能检查）
- 在 `tools/` 增加 `verify-perf-threshold.mjs`（或 vitest benchmark）：用 Puppeteer/Playwright 加载 `dist/`，脚本化：空场景、100 弹、300 弹、Boss 战 4 个场景，断言 P90 帧间隔 < 22ms（≈45fps），`performance.memory` 增长 < 阈值（跑 90 秒无泄漏）。
- 断言点与本文档 file:line 对应：无每帧 `createRadialGradient`/`createLinearGradient`、`_modifiers` 总长在 90 秒后不超 2 倍峰值、`_activeTimers` 长度归零。

### 8.3 三端矩阵（真机 + 模拟）
| 设备 | 验证点 | 通过标准 |
|---|---|---|
| PC Chrome/Edge | 高分屏 DPR 2-3、宽屏 1920×1080 | 常驻 60fps；无滚动/溢出 |
| 手机（iPhone + 中端 Android） | DPR 2-3、320-430px 宽、触摸滑动、双击不放大 | 游戏内 60fps；`user-scalable=no` 生效（index.html:5）；无"嘟嘟"BGM；低性能模式**首帧定档**而非 3s 后降级 |
| 平板（iPad / 安卓平板） | 768-1024px 宽、横竖屏切换、分屏 | 无安全区遮挡（`viewport-fit=cover` 生效）；`_onResize`（core.js:1173-1211）在方向变化时重算网格/星图不闪烁 |
| 长时稳定性 | 每端 90 分钟挂机 + 密集操作 | 无卡死、无内存线性增长、BGM 不消失 |

### 8.4 手动回归清单（发布前）
- 波次 1→Boss、无尽 20 分钟、融合/商店/天赋三选一各一次、暂停/恢复/切后台回来（visibilitychange，bootstrap.ts:33-39 已重置 lastTime）、结算/分享/赛季通行证、每日挑战（seed 可复现）。

---

## 9. 部署到 Cloudflare Pages 的注意事项

1. **必须部署 `dist/`，不是仓库根**。README 已注明：若控制台出现 `main.ts` MIME 为 `video/mp2t`，说明部署了源码而非构建产物。
2. **构建设置**：
   | 项 | 值 |
   |---|---|
   | Framework preset | Vite（或 None） |
   | Build command | `npm ci && npm run build` |
   | Build output directory | `dist` |
   | Environment variable | `NODE_VERSION=20` |
   - 本项目 `wrangler.toml` 已设 `pages_build_output_dir = "dist"`（本地 wrangler 部署用）；本地预览 `npm run preview` 或 `npx wrangler pages dev dist`。
3. **单包体积告警**：本次 build 主 JS `assets/index-*.js` 1,275 kB（gzip 302.63 kB），vite 已提示"chunks larger than 500 kB"。CF Pages 无体积硬门槛，但建议在 P1-P3 用 `manualChunks`/`dynamic import` 拆包（config/enemies/core/main 已声明分包意图）。重构完成前可接受，重构后必须拆。
4. **PWA 与缓存头**：`public/_headers` + `vite-plugin-pwa` 生成的 `dist/sw.js` 已配置。注意 `index.html:8` 有 `Cache-Control: no-cache, no-store`，发布后 CF CDN 缓存行为以 `_headers` 为准；若更新未生效，先清 CF 缓存。
5. **`_redirects`**：旧路径 `.../ulw` 与 `.../ulw/*` 需 301 到根路径（README 已说明）。上传前确认 `public/_redirects` 在 `dist/` 内。
6. **自定义域名**：`game1.the37777777.top` 绑定 stg-game 项目本身，而非带子路径项目。绑定后走 HTTPS。
7. **部署后冒烟**：`npm run build` 后先 `npm run preview` 本地过一遍三端矩阵（第 8 节），再推生产。构建产物中若出现 404（如 `kaspersky-labs.com`）为杀毒插件注入，可忽略（README 排查表）。

---

## 10. 附录：审计事实清单

### 10.1 哪些模块已现代化 / 仍旧逻辑
**已现代化（TS / 新架构）**：
- `src/main.ts`（入口）、`src/loading.ts`
- `src/engine/`：bootstrap.ts、balance.ts、content-ext.ts、mass-content-ext.ts、i18n.ts、perf-ext.ts（补丁层，但本身是 TS）
- `src/features/season-pass.ts`
- `tools/*.mjs` 验证脚本、`vite.config.ts`、`wrangler.toml`

**仍旧逻辑（legacy JS，19 模块，约 4.5 万行）**：
config.js、codex.js、faction-effects.js、faction-talents.js、faction-weapon-mods.js、homing.js、upgrade-track.js、core.js、storage.js、audio.js、particles.js、player.js、bullets.js、weapons.js、enemies.js、items.js、skills.js、ui.js、main.js

### 10.2 主循环现状（单一 RAF）
- 单一 RAF：core.js:863 `_loop`，941 自续 `requestAnimationFrame(this._loop)`；hitstop 分支 882-883 也是同一 loop 自续。
- `start()` core.js:265-270，`stop()` core.js:272-278。
- **stop() 是死代码**：全仓 grep `game.stop(` / `.stop()` 除 audio.js:510 的 `node.stop()`（WebAudio 节点）外 0 命中。游戏从未调用 `Game.stop()`（暂停走 `pause()/resume()` 280-292，场景切换走 `setScene` 294-298）。
- 循环内阶段：freeze 判定（870-885）→ resume 斜坡（887-897）→ dt 钳制（905）→ 低性能检测（908-910）→ `_update`（913-914，含 HUD 降频 927-931）→ `_draw`（940）→ 自续（941）。

### 10.3 对象池现状
- core.js:494-501 `getFromPool`、503-507 `returnToPool`（有界：`pool.length < maxSize` 才入池）。
- `_initPools`（core.js:514-530+）：bulletPool/particlePool/enemyPool/itemPool；手机端缩容（520-530：玩家弹 90/敌弹 60/粒子缩小）。
- bullets.js:1021-1031 `_deactivate`：清引用 → `removeEntity` → `returnToPool(..., 600)`。
- perf-ext.ts:92-104：玩家子弹超上限时队首驱逐，优先 `_deactivate`（96-102）。

### 10.4 泄漏风险清单
| # | 风险 | 证据 | 状态 |
|---|---|---|---|
| L1 | `_tempBuffs`/`_modifiers` 在 timer 未到期或 duration 未定义时不清理 | skills.js:10494-10526、10533-10569、2442-2444 | 部分缓解（主入口已注册 timer），残余：双入口重复标记 + duration undefined 兜底 |
| L2 | 队首驱逐 + `_arrayIdx` 交换删除抖动，fallback `indexOf` O(n) | perf-ext.ts:92-104、core.js:1022-1023 | 低危（不泄漏，抖动） |
| L3 | 每帧创建 CanvasGradient 对象 | main.js:365、skills.js 28 处（4598 等） | GC 压力非引用泄漏 |
| L4 | `_recalculateStats` 每调用 `Object.assign` 分配新 stats 对象 | player.js:2036 | GC 压力，频率高 |
| L5 | BGM `setTimeout` 自链在主线程阻塞时堆积回调 | audio.js:435/466/490 | 有 `_bgmRunning` 守卫（425/439/470），残留"嘟嘟" |
| L6 | `perf-ext` 轮询 `setInterval` 常驻（最多 80 次 × 100ms） | perf-ext.ts:25-28/66-69/110-113 | 无害但脏 |
| L7 | `_dmgCellTimes` 键表每 30s 清理，非实时 | perf-ext.ts:72-80 | 已缓解 |

### 10.5 手机端放大/布局问题清单
| # | 问题 | 证据 | 状态 |
|---|---|---|---|
| M1 | DPR 无上限 → 高像素画布成本 ×9 | core.js:1116/1198 | 未解决，建议 clamp 到 2 |
| M2 | viewport 缩放禁用已配置 | index.html:5 | 已解决 |
| M3 | `.toggle` 基础高度 24px 触控偏小 | main.css:2106（基础）vs 1257（≥481px 28px） | 基础态偏低 |
| M4 | 教程高亮裸 px 定位（历史）已改 gameScale | verify-responsive #10、main.js 定位段 | 已解决 |
| M5 | 菜单全屏滚动嵌套（历史）已改 flex 布局 | main.css:414-465 | 已解决 |
| M6 | 320px 下流派卡片重叠（历史）已改 auto-fill | verify-char-select #3-4、main.css | 已解决 |

### 10.6 "看起来已优化但仍积累对象"清单
| # | 表面优化 | 真实开销 | 证据 |
|---|---|---|---|
| S1 | `_nearbyScratch` 复用缓冲 | 每次 `_getNearbyEntities` 仍 push 引用，旧引用靠 `length=0` 清；`_getNearbyInRadius` 用调用方 out 缓冲 | core.js:659-675、688-709 |
| S2 | 共享寻敌 `homingTargets` | `tick` 只共享全局目标；`findNearestTo` 仍逐弹调用 | homing.js:20-27、bullets.js:130 |
| S3 | HUD 降频每 3 帧 | 主要数值字段有差量缓存，敌人扫描降为每 30 次 tick；活跃增益栏复用快照并按整数百分比做差量同步；HP 颜色/低血量警告按段缓存；武器冷却按整数百分比增量同步并缓存 overlay 节点。仍有增益 Map 遍历与签名拼接 | `UIManager.updateHUD/updateBuffBar/_syncWeaponCooldowns` |
| S4 | `_hitTargets` Set 复用 | 每次 `clear()` 复用，但 Set 扩容过留内存 | bullets.js:120-123 |
| S5 | scratch 条件效果数组 | `_condScratchByChance/_condScratchGuaranteed` 复用，`length=0` 清理 | skills.js:2606-2609 |
| S6 | 渐变色缓存（enemies） | 仅 enemies.js 17 处按类型缓存；skills.js 28 处未缓存 | verify-perf.mjs 确认 enemies 已缓存，skills 未 |
| S7 | `_purgeCategoryArrays` 每 60 帧 | 只清非活跃，`_arrayIdx` 需重建 | core.js:1076-1081/1056 |

### 10.7 重构最优先入口
按"性价比 × 死亡螺旋贡献"排序：
1. **BUG-5 recalc 爆炸**（player.js:2034 增量重算）—— 死亡螺旋核心 O(n²)，改动局部、收益最大。
2. **BUG-3 经济失控**（main.js:1014-1025 动态价 + 叠乘上限）—— 事件频率爆炸的源头，数据层改动即可。
3. **BUG-1 残余**（skills.js 双入口 temp buff 去重 + duration 兜底）—— 无界增长燃料。
4. **BUG-2 残余**（perf-ext.ts:92-104 驱逐路径统一）—— 池抖动。
5. **7.4 HUD 剩余遍历**（`updateBuffBar`、主动技能冷却刷新）—— 减少重复 Map/属性查询，降低长局每帧成本（HP/低血量/武器冷却已收口，增益栏与技能冷却仍待处理）。
6. **7.3 渲染零分配**（main.js:365 + skills.js 28 渐变）—— GC 压力（星空底色渐变已缓存，skills.js 28 处待处理）。
7. **7.5 反向寻敌场**（bullets.js:126-141 + homing.js）—— 弹幕上限场景的增量优化。
8. **2.2 BGM**（audio.js 380-514 去 setTimeout 自链）—— 消除"嘟嘟"，低成本。

> 全部整改建议的最终落点见第 6 节 7 阶段迁移表；本文档不修改任何 `src/` 代码。

### 10.8 难度曲线实测（2026-12-04）

对「词缀生效后是否需要重做平衡」做了量化，结论是**不需要**，并纠正此前「词缀让难度明显变硬」的判断：

| 项 | 实测值 |
|---|---|
| 词缀覆盖率 | 29–31%（配置 `baseChance: 0.3`，各波稳定） |
| `tank` 对 HP | ×2.00（设计值） |
| `berserker` 对射速 | ×2（设计值） |
| 词缀对全场平均 HP 的期望提升 | ≈ +4%（`tank` 约 4% 覆盖率），实测被 `enemyLevel` 的 ±24% 随机波动淹没 |
| 真正的难度主导项 | `hpScale = (1 + diff×0.06)²`：难度 100 → **49×** HP；敌机伤害 `(1 + diff×0.04)` → 约 5× |

即词缀提供的是「个体威胁差异」（该不该优先集火、能不能靠近），难度曲线的量级由既有 `diff` 曲线决定。因此「按词缀触发率重校准」这一待办项关闭。

### 10.9 浏览器高负载压测基线（2026-12-04）

`npm run smoke` 的 40 秒压测（真实 Enemy + 真实 addEntity 注入，同屏上限 90）：

| 指标 | 结果 |
|---|---|
| 注入敌机 | 7510 |
| 峰值同屏敌机 / 总实体 | 85 / 584 |
| 中位帧率 / 5% 分位 | 132 FPS / 106 FPS |
| 敌机池 / 粒子池 / 子弹池 | 120 / 115 / 345（均未扩张） |
| 运行期未捕获异常 | 0 |

注意：生产环境的同屏上限由 `_getMaxEnemiesOnScreen` 决定（桌面 15 + 波次加成，封顶 32），远低于压测的 90，因此该数据证明的是「即使显著超过生产上限也不崩」。

### 10.10 为何不能按模块 manualChunks 拆包

legacy 的 20 个模块之间**没有任何 import 语句**，全部通过 `window.GAME_CONFIG`、`window.game` 等全局通信。上一轮扫描确认：`config.js` 是唯一在顶层执行 `GAME_CONFIG` 赋值的模块，其余模块都在函数体内按需读取。Rollup 看不到这些隐形依赖边，一旦分到不同 chunk，`GAME_CONFIG` 初始化与消费的先后顺序就不再受控——这正是 `vite.config.ts` 中那条「Do NOT manualChunk legacy modules」注释的由来。

要减包必须先做「把 window 依赖改成显式 import」的重构，属于独立课题，不宜与玩法迭代混做。

### 10.11 非战斗界面真机渲染基线（2026-12-04）

六个界面首次在浏览器中被实际打开并计数（此前从未覆盖）：

| 界面 | 节点 | 文字量 | 备注 |
|---|---|---|---|
| 图鉴 | 115 | 6158 字 | 武器/技能/流派/敌人/首领五个页签 |
| 商店 | 6 | 178 字 | 消耗品分类 |
| 赛季通行证 | 17 | 992 字 | 等级与奖励列表 |
| 排行榜 | 1 | 4 字 | 新环境无记录 → 「暂无记录」 |
| 设置 | 8 | 101 字 | 8 个设置项 / 7 个控件 |
| 背包 | 12 | 343 字 | 空背包态 |

验证口径是「实际渲染出的节点数与文字量」，而不是「元素是否存在」。这些界面全部动态生成，静态断言证明不了渲染结果。

三个测试自身缺陷在此期间被修掉（均非游戏缺陷）：`querySelector` 对静态列表只取首个节点导致设置项被少算；背包用内部 `_renderBackpack()` 而非真实入口 `toggleBackpack()`；界面探测会暂停游戏，使后续压测注入的敌人堆在 `pendingAdd` 里空转。最后一条最危险——压测表面通过实则什么都没压到，现已改为压测前强制恢复战斗状态并验证实体管线通畅。
