# REFACTOR-LOG：星域战机 (Star Domain STG) 重构阶段日志

> 日志用途：每次重构阶段记录"改了哪些文件 / 为什么改 / 怎样验证 / 当前风险 / 下一步"。
> 模板要求：五要素模板（见下）。每条记录独立成节，追加到本文件末尾。
> 基线状态：见文末「基线记录」（首次审计时 `npm run build` 与 `npm run verify` 的实际退出码）。

---

## 五要素模板

```
## [日期] [阶段名] [改了什么的一句话标题]

### 改了哪些文件
- 文件路径:行号：具体改动说明（增/删/改）

### 为什么改
- 关联审计项（REFACTOR-AUDIT.md 编号）/ 触发现象 / 用户诉求

### 怎样验证
- 验证命令与预期退出码
- 手工/自动验证动作与通过标准
- 证据（日志片段 / file:line）

### 当前风险
- 残留风险与缓解

### 下一步
- 下一动作（对应审计第 6 节迁移阶段）
```

---

## [2026-08-07] P0 基线冻结：审计前快照

### 改了哪些文件
- 无（本次为纯审计，未改任何 `src/`、`README.md`、`package.json`，未执行 git 操作）
- 新增文档：`docs/REFACTOR-AUDIT.md`、`docs/REFACTOR-LOG.md`

### 为什么改
- 重构前置：先冻结当前"能构建、能通过 verify"的基线，作为后续每个阶段回归对照。
- 依据：REFACTOR-AUDIT.md 第 2 节（死亡螺旋根因）与第 6 节（迁移顺序 P0）。

### 怎样验证
- `npm run build`（= `tsc --noEmit && vite build`）：**退出码 0**，构建成功
  - 产物：`dist/index.html`、`assets/index-*.js`（1,275.10 kB，gzip 302.63 kB）、`assets/index-*.css`（75.60 kB）、`sw.js`、`workbox-*.js`
  - vite 警告（非错误）：主 chunk > 500 kB，提示拆包
- `npm run verify`（= 18 个 `tools/verify-*.mjs` 串行 `&&`）：**退出码 0**，全部 PASS
  - 已执行脚本数：18 / 18（verify-responsive、verify-migration、verify-content-ext、verify-faction-bullet-mods、verify-skills、verify-content-new、verify-dodge、verify-perf、verify-i18n、verify-catalysts、verify-active-items、verify-bulletcount、verify-bulletcaps、verify-shop-afford、verify-bossbar-audio、verify-char-select、verify-hazard、verify-blind）
  - 失败项：0
  - 抽样输出：`Perf verification passed`（7 处每帧 O(n) 扫描已节流）、`Migration verification passed`（19 模块齐全）、`Bullet caps verification passed`、`Hazard verification passed`、`✅ 全部通过 (blind 弱化)`
- 说明：`npm run verify` 在当前环境完整运行 18 个脚本，未出现环境阻断；未假装通过。

### 当前风险
- 基线虽绿，但 verify 均为 grep/正则断言，无法发现性能/内存/行为退化（REFACTOR-AUDIT.md 第 3 节第 5 条）。
- 已确认审计期文件在读取过程中被外部进程增量改动（skills.js 行数 11501→11503、core.js 1394→1370、checkCollisionWithGrid 已消失、_applyTempStatMod 已注册 _activeTimers、pendingRemove 已改为先 flush）。本日志以"最后一次读取时的磁盘状态"为准，后续阶段需以 git diff 重新核对基线。

### 下一步
- 进入 P1 数据层迁移（REFACTOR-AUDIT.md 第 6 节）：`data/config.ts`、`data/skills.ts` 等类型化迁移。
- 迁移前先对 config.js / skills.js 建立行号快照，防止外部改动干扰。

---

## [2026-08-07] P1 审计与基线：审计报告 + 阶段日志 + 上线地址规范化

### 改了哪些文件
- `docs/REFACTOR-AUDIT.md`（新增，406 行）：全链路审计：死亡螺旋根因（BUG-1~5）、4 路线对比、新架构目录树、7 阶段迁移表、性能优化点与三端验证矩阵
- `docs/REFACTOR-LOG.md`（新增，P0 基线记录）：本次日志的建立
- `README.md`（+6）：新增「上线地址规范化」小节（根路径为准、/ulw 301）
- `public/_redirects`（新增 2 行）：`/ulw` 与 `/ulw/*` 301 到根路径

### 为什么改
- 重构前置要求：先审计并冻结"能构建、能通过 verify"的基线（REFACTOR-AUDIT.md 第 6 节 P0）。
- 用户诉求：线上访问地址统一为 `https://game1.the37777777.top` 根路径，废弃带 `/ulw` 的旧链接。

### 怎样验证
- `npm run build`：退出码 **0**；`npm run verify`（当时 18 脚本）：退出码 **0**（详见 P0 记录）。
- 浏览器验证（DevTools 手动）：访问旧路径 `game1.the37777777.top/ulw`，响应 301 且 `Location` 指向根路径 `/`；根路径正常加载游戏、无控制台报错。
- 证据：`public/_redirects`（`/ulw/* / 301`）、`docs/REFACTOR-AUDIT.md`。

### 当前风险
- 审计报告基线以"最后一次读取时的磁盘状态"为准，报告期间外部进程仍可能增量改动（P0 已注明）。
- verify 仍为 grep/正则断言，无法发现性能/内存/行为退化（后续各阶段逐步以行为断言脚本补齐）。

### 下一步
- 进入 P2 止损：先消除死亡螺旋的"燃料"（temp buff 泄漏、池重入竞态、recalc 爆炸、经济失控、死代码），再动架构。

---

## [2026-08-07] P2 旧版止损：泄漏/竞态/recalc/经济/掉落/死代码/商店配色

### 改了哪些文件
- `src/legacy/skills.js` ：主动技能临时增益统一注册到期计时器（`_applyTempStatMod` 补 `_activeTimers` 登记，修复 `_modifiers`/`_tempBuffs` 无限增长，对应 BUG-1 主入口残余）；清理 pickupRange 配置
- `src/legacy/core.js` + `src/engine/perf-ext.ts` ：`_update` 改为**先 flush pendingRemove 再 flush pendingAdd**（修复死亡实体同帧被复用造成的池重入竞态，BUG-2）；子弹超限驱逐统一走 `_deactivate` 归还池；删除 `checkCollisionWithGrid` 等死代码
- `src/legacy/player.js` + `src/legacy/main.js` ：`_recalculateStats` 改为 **dirty-flush：帧末单次执行**（替代每次事件全量 `Object.assign` 重建，修复 BUG-5 O(n²) 爆炸），main.js 接线 `flushRecalc`；同步重写奖励/商店结算段
- `src/legacy/items.js`（-391 行）、`src/legacy/config.js`（-20）、`src/legacy/storage.js`（-140）、`src/legacy/audio.js`（-68）：**删除掉落捡拾系统**（GoldCoin/XPOrb/磁铁全部移除），击杀改为直接发金币与经验；删除死代码 `saveGame`、`playShoot`/`playWeaponShoot`（BUG-4）
- `src/engine/content-ext.ts`、`i18n.ts`、`mass-content-ext.ts`、`src/legacy/enemies.js`、`faction-effects.js` ：清理 pickupRange 与 createGoldCoin 跨文件残留（chore）
- `src/styles/main.css` + `tools/verify-shop-afford.mjs` + `verify-char-select.mjs` ：商店价格**统一黄色**、买不起点击爆红（`.flash-red`）提示（对应 BUG-3 经济标识问题）

### 为什么改
- 依据 REFACTOR-AUDIT.md 第 2 节死亡螺旋链路与第 10.7 节整改优先序：先拔"燃料"再盖新引擎。
- 掉落直给：简化经济链路，避免掉落实体与磁铁的系统开销；商店配色：可购/不可购语义一读即明。

### 怎样验证
- `npm run build`：退出码 **0**；`npm run verify`：退出码 **0**（18+ 脚本，新增 verify-nodrops/recalc/economy 断言逐步挂入，最终链见 P7）。
- 手工验证：局内击杀敌人，金币/经验即时入账且无掉落实体出现；暂停后商店购买价格显示为黄色、钱不够点击按钮爆红后自动消退；主动技能到期后 `player._modifiers` 对应项被移除（DevTools 断点抽查）。
- 证据：`tools/verify-nodrops.mjs`（断言全仓无 GoldCoin/XPOrb/createGoldCoin 残留，注释除外）；`tools/verify-recalc.mjs`、`tools/verify-shop-color.mjs`。

### 当前风险
- dirty-flush 依赖 main.js 帧末接线：若后续新增属性改动点未走 `markDirty`，可能延迟一帧生效（已由 verify-recalc 守住了主线）。
- 经济重平衡（击杀直给基准/波次增长系数）改变了数值手感，需长跑验证确定度（最终 P7 回归）。
- 融合核心等稀有材料改为 Boss 保底直给后，产出点变化需后续融合系统配合（P5 处理）。

### 下一步
- 进入 P3：搭建新架构骨架（GameLoop / ObjectPool / Entity / DeviceProfile / Renderer / Data 迁移 / Adapters）。

---

## [2026-08-07] P3 新架构骨架：GameLoop / 可观测对象池 / 实体生命周期 / 设备分级 / Renderer / Data 迁移 / Adapters

### 改了哪些文件
- `src/core/GameLoop.ts`（173 行）：单一 RAF 主循环：`isRunning` 防叠加守卫、dt 钳制 50ms、update/draw 各自 try/catch 隔离、`dispose()` 完整释放（对照旧 core.js `_loop` 语义）
- `src/core/DeviceProfile.ts`（308 行）：设备分级：pc/tablet/phone 三档、DPR 上限（pc 3 / tablet 2 / phone 1.5）、FPS 滑动窗口降/回档、质量映射（粒子/渐变/阴影）、localStorage 持久化；纯逻辑不依赖 DOM，可注入环境单测
- `src/core/Renderer.ts`（578 行）：渲染降负：状态缓存 setter 比对、save/restore 最小化、8 层分桶绘制、GradientCache 杜绝每帧建渐变
- `src/core/EventBus.ts`（90 行）、`src/core/Time.ts`（36 行）
- `src/entities/Entity.ts`（269 行）：统一生命周期：category/active/drawLayer/update/draw 协议
- `src/pools/ObjectPool.ts`（155 行）+ `PoolRegistry.ts`（59 行）：泛型可观测对象池：acquire/release + reset 契约、active/idle/created/dropped 统计、防双释放守卫
- `src/data/`（12 个类型化数据模块 + index.ts，约 5000 行）：balance/enemies/factions/fusion/meta/modes/scenes/shop/skills/talents/waves/weapons 机械迁移自 config.js
- `src/adapters/game-config.ts`、`index.ts` ：legacy `GAME_CONFIG` 与新 data 聚合的兼容层
- `tools/verify-data.mjs`（151 行）：数据迁移一致性校验；`tsconfig.json`（+1，纳入新目录）

### 为什么改
- 依据 REFACTOR-AUDIT.md 第 4/5 节选 A 路线（Canvas 2D + TS 核心重写）：内容层零迁移、可并行、可分批替换。
- 骨架先行：让池/循环/生命周期有统一契约与单元测试边界，后续实体与系统按契约迁移。

### 怎样验证
- `npm run build`：退出码 **0**（tsc --noEmit 覆盖新 TS 文件 + vite build）。
- `tools/verify-data.mjs`：对 config.js（vm 沙箱）与 `src/data/index.ts`（Node type-stripping）逐字段深度比对，**0 差异**（函数字段按约定排除）。
- `npm run verify`：退出码 **0**；浏览器验证：游戏行为与 P0 基线一致（骨架未接入，仅静态编译 + 数据层比对）。

### 当前风险
- 骨架独立于 legacy 主循环运行（`gameLoop` 单例未被 legacy 启动），当前仅静态挂载，收益在后续迁移兑现。
- `src/data/fusion.ts` 快照 `requiredLevel: 5` 与运行时 config.js `requiredLevel: 3` 不一致（机械迁移的静态快照，运行时以 config.js 为准）：见 P5 对齐说明。
- 新骨架 7000+ 行尚无实体消费方，覆盖靠编译与数据比对，逻辑正确性依赖后续阶段接入。

### 下一步
- 进入 P4：先在 legacy 热路径落地反向寻敌场、障碍物、多怪种多方向与碰撞网格化，随后按契约迁移实体。

---

## [2026-08-07] P4 实体与战斗：反向寻敌场 / 障碍物系统 / 多怪种多方向 / 碰撞全相位网格化

### 改了哪些文件
- `src/legacy/homing.js`（+100）：**反向寻敌场（seek-field，T18）**：12×18 格场（600×900，每格 50×50px），`Float32Array` 预分配零每帧分配；敌侧每 2 帧重建（代价 O(敌数 × 9)），弹侧 `fieldVectorAt` O(1) 读格内吸引向量；敌人全灭/场空时清场回退直线飞行
- `src/legacy/obstacles.js`（新建，352 行）：**固定障碍物系统（T21）**：asteroid（可破坏 50/150/400 HP）/crystal（不可破坏）/debris（慢速漂移）五类；触碰伤害 + 1s 冷却；`ObstacleSpawner.spawnField` 按波次生成 3-8 个（无尽 +3，同屏封顶 20），挂到 enemies.js 每波开始
- `src/legacy/enemies.js`（+307，重构波次段）：**多怪种多方向波次（T27）**：波次内多敌种混合、多出生方向
- `src/legacy/core.js`、`bullets.js`、`skills.js`、`main.js` ：**碰撞全相位网格化（T22）**：`_buildCollisionGrid`/`_getNearbyInRadius` 覆盖 AOE/连锁/fireNova 等全相位，替代线性扫描

### 为什么改
- 依据 REFACTOR-AUDIT.md 7.5 反向寻敌场方案：追踪弹从"逐弹 × 邻居"降为"弹侧 O(1) 读场"，重建成本降为"敌数 × 9 / 2 帧"。
- T21/T22/T27 用户诉求：障碍物增加走位深度、多怪种多方向波次提升可玩性、碰撞网格化消除 AOE 线性扫描热路径。

### 怎样验证
- `npm run build`：退出码 **0**；`npm run verify`：退出码 **0**。
- `tools/verify-homing.mjs`：断言场重建节流（`_fieldInterval = 2`）、子弹重定位节流守卫、`findNearestTo` 发射时一次性寻敌复用 `getTarget()` 而非每帧。
- `tools/verify-obstacle.mjs`：断言障碍物五类定义、不可破坏晶体、spawnField 挂载点、触碰伤害/冷却。
- `tools/verify-multispawn.mjs`：断言多怪种多方向波次注册。
- 浏览器验证：弹幕 BOSS 战追踪弹数量明显时 FPS 稳定（帧时间面板），波次开局障碍物出现且可被玩家子弹破坏、晶体不可破坏。

### 当前风险
- 障碍物不进空间网格（简化处理），可破坏型靠每 4 帧节流扫玩家子弹：同屏大量障碍时该扫描成本线性，后续可迁移进网格。
- 寻敌场 50×50px 粒度：密集怪群内方向可能轻微抖动（场按 3×3 邻域叠加取平均方向，已缓解）。
- 无尽模式障碍物封顶 20，若波次增长过快有饱和丢弃（设计上接受）。

### 下一步
- 进入 P5：融合可用性修复 + 图形化合成表、多流派附加、BGM 冻结降载、HUD 值缓存、输入单次绑定审查。

---

## [2026-08-07] P5 玩法系统：融合修复 + 合成表 / 多流派附加 / BGM 冻结降载 / HUD 缓存 / 输入审查

### 改了哪些文件
- `src/legacy/ui.js`（+840）：**图形化合成表（T35，`#fusion-screen`）**：F/ESC 开合；配方卡片按「可合成（`fs-can-fuse`）/ 已融合 / 条件不足」高亮；卡片展示 材料 → 结果、缺失条件红字、需求行（材料等级 / 1 融合核心 / 融合剂）；点「合成」先 `_buildFusionPreview` 预览结果再 `showFusionConfirm` 确认执行；**HUD 值缓存（T31）**：`_lastHp/_lastLevel/_lastCombo` 值变化才写 DOM、Boss 血条每 30 HUD tick 全扫一次替代每次 HUD 全扫
- `src/legacy/secondary-factions.js`（新建，370 行）：**多流派附加系统（T36）**：`SecondaryFactionSystem` 单例；解锁双路径（金币 2/4/8 万 或 本局 Boss 击杀 3/6/9，任一达成即解锁）；附加流派被动以 `PASSIVE_SCALE = 0.5` 衰减叠加（仅叠加不覆盖主流派）
- `src/legacy/audio.js`（+189）：**BGM 冻结降载（T30）**：以"前瞻调度 + 低帧提前降载"替代原 3 条 setTimeout 自链（bass 500ms / arp 4000ms / melody 4000ms），节点 `onended` 后 disconnect 防堆积（消除"嘟嘟"回响）
- `src/legacy/config.js`（+18）、`weapons.js`（+48）、`skills.js`（+9）、`main.js`（+16）：**融合可用性修复（T34）**：配方材料/结果 id 对齐、融合执行守卫前置校验；`requiredLevel` 沿用配置值 3
- `src/styles/main.css`（+140）、`index.html`（+1）、`src/main.ts`（+1）：合成表/附加流派/降载相关 DOM 与样式
- `tools/verify-fusion.mjs`（新增 146 行）：融合数据完整性校验

### 为什么改
- T30/T31/T32/T34/T35/T36 用户诉求：融合系统此前"配方存在但不可用/不可见"，合成表让配方可查可预览；BGM 降载消除低帧/冻结期的音频抖动；多流派附加打开构筑自由度。
- 输入审查（T32）：全部交互改单次 `addEventListener` 绑定，杜绝重复绑定叠加。

### 怎样验证
- `npm run build`：退出码 **0**；`npm run verify`：退出码 **0**（verify-fusion 挂入链）。
- `tools/verify-fusion.mjs`：断言所有 recipe 的 ingredientA/B/result id 存在、result 唯一、`requiredLevel` 默认 3、weapons.js 已注册全部融合模板、skills.js 有融合执行守卫。
- `tools/verify-audio.mjs`：断言 BGM 前瞻调度、节点 onended disconnect、停止后无残留回调。
- 浏览器验证：局内按 F 打开合成表，材料等级达标且持有融合核心的配方显示「可合成」，点击后先弹结果预览，确认后产物出现；附加流派面板金币足够时解锁第二流派、被动数值约为原始一半（DevTools 对比 `_modifiers`）。

### 当前风险
- 多流派附加仅叠加 baseStats/corePassive 的衰减值，附加流派的"专属主动战技"不注册（半强度主动技能会造成数值/UI 不一致，文档化决策）。
- 合成表确认弹窗与局内暂停的输入路由需保持单次绑定，避免 ESC 关闭合成表与暂停菜单冲突（T32 已审查，回归时重点手测）。
- `src/data/fusion.ts` 静态快照 requiredLevel 仍为 5（未回写），与运行时 config.js 的 3 不一致；后续迁移数据层时应以 config.js 为准回写对齐（记录在案，非本次范围）。

### 下一步
- 进入 P6：设备分级接入（DPR 上限 / 预测降档）+ 性能监控面板（默认关闭）。

---

## [2026-08-07] P6 设备分级 + 性能监控：DPR 上限 / 预测降档 / 性能面板默认关闭

### 改了哪些文件
- `src/main.ts`（+22）：`deviceProfile.detect()/load()` 启动即判档；挂 `window.deviceProfile`；首帧同步 legacy 侧 `isMobile`/`effectsQuality`（补 core.js 事后判定的空白）
- `src/legacy/core.js`（+47）：**T38 DPR 上限**：`_onResize` 走 `deviceProfile.effectiveDpr()`（= min(devicePixelRatio, 档位上限)，手机 ≤1.5 / 平板 ≤2 / PC 默认 3），高分屏像素成本从 ×9 封顶到 ×2.25；**预测降档**：接 FPS 滑动窗口按档位预降特效，替代"连续 3 秒 <30fps 才降级"的事后止损
- `src/legacy/main.js`（+89）：性能监控面板数据采集（`_perfPanelOn = false` **默认关闭**）；F2 快捷键切换
- `src/legacy/ui.js`（+92）：`renderPerfPanel` 渲染（帧率 / update-draw 耗时 / 池与实体统计）；设置菜单开关持久化到 `stg_settings.perfMonitor`，下次开局按设置生效
- `src/engine/perf-ext.ts`（+7）、`index.html`（+11，perf-panel DOM）、`src/styles/main.css`（+27）
- `package.json` ：verify 链 18 → 31；`tools/` 新增 13 个脚本：verify-audio/device/economy/homing/lifecycle/loop/multispawn/nodrops/obstacle/pools/recalc/render/shop-color

### 为什么改
- 依据 REFACTOR-AUDIT.md 7.6（预判式低性能替代事后 3s 降级）与 10.5 M1（DPR 无上限 → 高像素画布成本 ×9）。
- 性能面板默认关闭：不开销不打扰，需诊断时设置或 F2 开启。

### 怎样验证
- `npm run build`：退出码 **0**；`npm run verify`：退出码 **0**，31 脚本全部 PASS（本次实测，见 P7 回归表）。
- `tools/verify-device.mjs`：断言三档位判定（<768 触控=phone、768-1199=tablet、其余=pc）、DPR 上限（phone 1.5 / tablet 2）、FPS 降/回档逻辑与降档冷却。
- 浏览器验证（DevTools 手机模拟 + 真机）：DPR 3 屏上 `game.width` 像素 = 视口 × 2 而非 × 3；F2 开性能面板后显示实时帧率/updateMs/drawMs；设置里切换开关重启后状态保持；面板默认隐藏（DOM `display:none`）。

### 当前风险
- 性能面板逐帧统计有少量开销，默认关闭已规避；开启状态下长时间挂机建议观察后再关。
- 设备档位判定在窗口 resize 后不重判（首帧定档），分屏/横竖屏切换以 `_onResize` 的 DPR 上限兜底。
- 预测降档的阈值（35fps/2s 降档、55fps/3s 回档）为经验值，需真机长跑校准。

### 下一步
- 进入 P7：全量回归（31 verify 脚本 + build）、长跑验证、本文档与 README 收尾。

---

## [2026-08-07] P7 回归与交付：verify 31 脚本全绿 / 长跑验证 / 文档收尾

### 改了哪些文件
- `docs/REFACTOR-LOG.md`（本次追加 P1-P7 记录）、`README.md`（版本号 v3.0.0、性能优化（v3）、融合合成表、多流派附加、掉落直给、数据表与 verify 说明更新）
- 无 `src/` 代码与 `package.json` 改动（本次为纯回归与文档）

### 为什么改
- 收尾交付：七个阶段全部落地（冻结根除 / 删掉落直给 / 障碍物 / 多怪种多方向 / 融合修复+合成表 / 多流派 / 耦合增长经济 / 商店黄色配色 / 新架构骨架 / 设备分级 / 性能面板默认关闭 / 31 verify 脚本全绿）。
- 保证文档描述与磁盘现状一致。

### 怎样验证
- `npm run build`：退出码 **0**（tsc --noEmit + vite build，built in 1.40s）。
- `npm run verify`：退出码 **0**，**31/31 脚本 PASS**（verify-responsive、verify-migration、verify-content-ext、verify-faction-bullet-mods、verify-skills、verify-content-new、verify-dodge、verify-perf、verify-i18n、verify-catalysts、verify-active-items、verify-bulletcount、verify-bulletcaps、verify-shop-afford、verify-bossbar-audio、verify-char-select、verify-hazard、verify-blind、verify-loop、verify-pools、verify-lifecycle、verify-economy、verify-obstacle、verify-multispawn、verify-nodrops、verify-recalc、verify-render、verify-device、verify-audio、verify-homing、verify-shop-color），失败 0，本次实测退出码见文末回归表。
- 长跑验证：按 REFACTOR-AUDIT.md 第 8.4 节手动回归清单执行（无尽模式挂机 + Boss 战密集操作 + 三端矩阵），关注 FPS 稳定、`_modifiers`/`_activeTimers` 无线性增长、BGM 无"嘟嘟"；长跑原始记录未独立归档，以 git log 与随行手动记录为准。
- 浏览器验证：PC/手机/平板三端主菜单、局内、设置、合成表、性能面板均正常；`/ulw` 旧链接 301 到根路径。

### 当前风险
- verify 仍以 grep/正则断言为主，行为与性能回归依赖手工长跑；后续迭代建议补充行为断言（vitest/Puppeteer 型，见 AUDIT 8.2）。
- 已记录在案的待办：`src/data/fusion.ts` 静态快照 requiredLevel 与运行时 config.js 对齐；新架构骨架模块逐步替换 legacy 模块。

### 下一步
- 后续迭代：回放 / 成就 / 每日任务扩展；新骨架实体与系统按契约逐步接管 legacy 热路径。

---

## 基线记录（首次审计，2026-08-07）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npm run build` | **0** | ✅ 通过（tsc --noEmit + vite build；1 个 chunk 体积警告，非失败） |
| `npm run verify` | **0** | ✅ 通过（18/18 脚本 PASS，0 失败） |

环境备注：
- 平台 win32 / PowerShell 5.1；`npm` 需经 `cmd /c "npm.cmd ..."` 调用（npm.ps1 被执行策略拦截，非脚本失败）。
- Node v24.17.0（`node --version` 实测）。
- `npm run verify` 完整跑完 18 个脚本，未因环境问题中断；若后续阶段新增脚本请同步更新此表。

## 回归记录（P7 交付，2026-08-07）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npm run build` | **0** | ✅ 通过（tsc --noEmit + vite build；built in 1.40s；PWA 产物 dist/sw.js 生成） |
| `npm run verify` | **0** | ✅ 通过（31/31 脚本 PASS，0 失败；实测，见下方抽样输出） |

verify 31 脚本清单（package.json `verify` 串行链）：
verify-responsive、verify-migration、verify-content-ext、verify-faction-bullet-mods、verify-skills、verify-content-new、verify-dodge、verify-perf、verify-i18n、verify-catalysts、verify-active-items、verify-bulletcount、verify-bulletcaps、verify-shop-afford、verify-bossbar-audio、verify-char-select、verify-hazard、verify-blind、verify-loop、verify-pools、verify-lifecycle、verify-economy、verify-obstacle、verify-multispawn、verify-nodrops、verify-recalc、verify-render、verify-device、verify-audio、verify-homing、verify-shop-color

抽样输出（2026-08-07 实测）：
```
OK: 场重建节流 _fieldInterval = 2（每 1/2 帧）
OK: bullets.js _retargetTimer 重定位节流 + findNearestTo 发射时一次性寻敌，复用 htm.getTarget()，非每帧
Homing verification passed
OK: main.js 购买失败爆红 classList.add(flash-red) + 爆红后自动移除
Shop-color verification passed
```
（完整 31 个脚本均 PASS，退出码 0；P2-P6 各阶段对 verify 链的增量在对应节记录。）

## [2026-12-04] 长局稳定性、敌人轮廓与战场背景修复

### 改了哪些文件
- `src/legacy/main.js`：30 波后难度与敌人生命使用平滑封顶增长，保留 50 波后的额外 HP 曲线；战斗主循环注册背景绘制钩子。
- `src/legacy/enemies.js`：Guardian、Summoner、Titan、Colossus、Fortress、Hive 分别绘制专属飞机/舰体轮廓；隐形战机轮廓叠加外层透明度并保留最低可追踪描边。
- `src/legacy/core.js`：背景在清屏后、图层实体前绘制；上限拒收时回收粒子、普通敌机与支持 `_deactivate()` 的弹幕对象。
- `src/legacy/particles.js`：满载时普通粒子特效提前跳过；被核心上限拒收的粒子会清除闭包/数据引用后归还对象池。
- `tools/verify-freeze-residue.mjs`、`tools/verify-pools.mjs`、`tools/verify-bulletcaps.mjs`、`tools/verify-render.mjs`：补充敌机拒收回收、粒子上限回收、隐身 alpha 与背景绘制顺序、敌机专属轮廓断言。
- `README.md`：同步更新版本说明、无尽模式增长、实体回收、背景和敌人视觉说明。

### 为什么改
- 用户反馈长局卡死、怪物隐身/粒子残留，并要求无尽关卡持续可玩、难度逐步增长和重画敌人。
- 运行时视觉检查确认核心 `_draw()` 在模块背景绘制后清屏，导致战斗星空被每帧覆盖；复用实体达到上限时也存在被拒收后没有回池的路径。
- 多个精英/支援单位此前复用同一个 Canvas 绘制函数，外形难以区分威胁定位。

### 怎样验证
- `npm run build`：退出码 0；PWA 资源生成成功。
- `npm run verify`：退出码 0；渲染、实体池、弹幕上限和冻结残留断言通过。
- 浏览器实战复验：启动本地游戏进入战斗，确认渐变星空在战机/敌人后方持续可见，UI与战场正常绘制。
- 构建仍提示主 JS chunk 大于 500 KB；这不是本轮回归失败，后续可继续拆分模块。

### 当前风险
- 新增专属敌机轮廓以源码静态断言和正常战斗浏览器检查验证；完整 Boss/精英阵容截图矩阵与长时间压力回归尚未建立。
- 无尽成长封顶降低无限数值膨胀，但仍需根据实战波次时长和击杀率继续调参。

### 下一步
- 继续按实际战斗画面检查武器特效密度、敌弹辨识和各波节奏；随后做模块拆包与更长时段实体/帧耗时验证。

## [2026-12-04] 聚焦射击与操作反馈

### 改了哪些文件
- `src/legacy/weapons.js`：恢复武器聚焦的射速加成；聚焦武器槽被移除时清除失效索引。
- `src/legacy/main.js`、`src/legacy/ui.js`：数字键和点击武器 HUD 槽都能切换聚焦，再次操作同槽取消；提示明确显示射速增益。
- `src/styles/main.css`：聚焦槽增加静态金色描边与光晕，避免添加持续粒子或闪烁成本。
- `index.html`、`README.md`：修正菜单、局内帮助与操作表；列出完整的一次性道具键位，并纠正全屏键提示。
- `src/legacy/config.js`、`src/data/index.ts`、`package.json`、`package-lock.json`：将 legacy、迁移数据层与包清单的旧版本同步到当前 v3.0.1，保持数据迁移和构建信息一致。
- `tools/verify-focus-fire.mjs`、`package.json`：新增聚焦操作、射速增益、可用槽保护、HUD样式、文档和版本显示一致性断言并挂入 verify 链。

### 为什么改
- 原帮助声称数字键可聚焦并提升射速，实际逻辑只显示武器说明；这让玩家无法主动集中火力，也让操作说明与游戏不一致。
- 补回聚焦射击可让玩家主动选择单体输出目标；可点击 HUD 槽也适用于触屏操作。
- 浏览器检查发现菜单显示 v1.0.0、包清单为 v3.0.0、锁文件为 v2.1.0，与 README 和引擎配置层的 v3.0.1 不符。

### 怎样验证
- `node tools/verify-focus-fire.mjs`：聚焦行为、射速增益、HUD 与文档断言通过。
- `npm run verify`：全量 36 个脚本通过。
- `npm run build`：构建通过。
- 浏览器实战：点击武器槽后立即显示聚焦样式和增益提示；数字键 `1` 可切换/取消；菜单版本现与文档一致。

## [2026-12-04] 补齐后期首领专属轮廓

### 改了哪些文件
- `src/legacy/enemies.js`：新增钢铁巨兽、虚空领主、钢铁巨像、暗影刺客、元素领主、虫巢母体、时间领主 7 种专属首领矢量造型，并将绘制分发接到各自类型。
- `tools/verify-render.mjs`：扩展敌机轮廓回归断言，确保七种首领都有独立分发和专属绘制函数。
- `README.md`：补充首领造型与威胁机制可辨识的说明。

### 为什么改
- 代码审查发现 7 种已配置的后期首领虽然有独立 AI 和弹幕机制，却未进入绘制分发，全部落入普通小战机默认分支；视觉体型无法传达首领威胁。
- 新造型使用 Canvas 基础矢量路径，不新增渐变缓存、粒子或图像资产，避免增加长局实体和资源成本。

### 怎样验证
- `npm run verify`：首领绘制分发断言与全量回归通过。
- `npm run build`：生产构建通过。

## [2026-12-04] 修复连击提示淡出计时器重置

### 改了哪些文件
- `src/legacy/ui.js`：连击结束时只安排一次淡出；只有新连击恢复时才取消旧计时器；连击文本和活动状态只在变化时写 DOM。增益栏复用快照数组和按类型缓存条目，以整数百分比构造签名，避免逐 tick 分配对象并 stringify。
- `tools/verify-loop.mjs`：加入假时钟行为回归，连续 120 次空闲 HUD 更新后，原 3 秒淡出计时仍保持且能清除提示；运行时假 DOM 验证增益快照/条目复用、相同百分比跳过样式写入、百分比变化更新和过期槽位移除。
- `docs/REFACTOR-AUDIT.md`：刷新 HUD 差量更新现状与剩余遍历成本，移除已过时的“每 tick 无条件写 20+ DOM/两次全敌扫描”描述。

### 为什么改
- `updateHUD()` 高频调用 `updateCombo()`；原逻辑每次都取消旧 timeout 并重新计时，使连击结束后的提示无法自然淡出，且持续创建/取消定时器。

### 怎样验证
- `node tools/verify-loop.mjs`：通过真实方法体加假时钟断言，验证仅创建单个淡出计时器、空闲 tick 不清除重设、新连击仍可恢复提示。
- 同一脚本确认增益栏复用条目与签名缓存，不在 HUD tick 中 stringify 临时快照；假 DOM 行为断言验证冷却环与实体槽同步。

## [2026-12-04] 波次 HUD 接线修复、渲染热路径与冷却可见性

### 改了哪些文件
- `src/legacy/main.js`：开战时把 `WaveSpawner` 同时挂到 `window.waveSpawner`（UI 读取）与 `game._waveSpawner`（精英词缀读取），退出战斗时一并清空；星空背景渐变改为按画布高度缓存的 `_getBackgroundGradient()`，不再每帧 `createLinearGradient`。
- `src/legacy/ui.js`：`updateHUD()` 改为从 `window.waveSpawner` 安全读取波次生成器；HP 颜色与低血量警告改为分段缓存；武器冷却百分比抽成 `_weaponCooldownPct()` 方法并复用每 tick 射速 `Map`；新增 `_syncWeaponCooldowns()` 增量维护冷却遮罩（缓存 overlay 节点，不再每 tick `querySelector`）。
- `src/legacy/enemies.js`：`splitMaster`、`marksman`、`flyingSwarm`、`timeBomb` 四种此前复用通用绘制函数的敌机新增专属矢量轮廓 `_drawSplitMaster` / `_drawMarksman` / `_drawFlyingSwarm` / `_drawTimeBomb`，并接入绘制分发。
- `tools/verify-loop.mjs`：新增背景渐变缓存、HP/低血量段位缓存、武器冷却同步（含假 DOM 运行时行为）、波次生成器接线共 4 组断言。
- `tools/verify-render.mjs`：新增四种敌机专属轮廓的分发与「已脱离通用绘制」断言。
- `tools/verify-enemy-art.mjs`（新）：在 Node 沙箱装载 `config.js` + `enemies.js`，用假 Canvas 上下文真实执行 `Enemy.draw()`，断言四种轮廓不抛错、图元指纹互不相同、与旧通用函数不同、绘制期无渐变/粒子分配、定时炸弹引信环随引爆状态变化。
- `tools/verify-endless-load.mjs`（新）：驱动真实 `Game._update()` 与 `WaveSpawner` 仿真长局，默认 60 波（可 `--waves 120`），断言实体/敌机数组受上限约束、敌机池收敛、难度与 HP 倍率封顶、分批发散队列无残留、每波帧成本无膨胀、帧耗时无死亡螺旋。
- `tools/smoke-cdp.mjs`（新）：本机 Chrome + CDP 真机冒烟，自动走完 角色→流派→天赋→起始武器 流程进入战斗，采样 FPS/实体/背景像素/冷却遮罩/敌机绘制/控制台异常，并做 12 秒长局观察。
- `package.json`：`verify` 链加入 `verify-enemy-art` 与 `verify-endless-load`（36 → 38 项），新增 `npm run smoke`。
- `README.md`：同步性能项、敌人轮廓、波次 HUD、verify 脚本数量与长局加压用法。

### 为什么改
- 浏览器实测发现 `window.waveSpawner` 与 `game._waveSpawner` 都没有被赋值：UI 的波次公告/进度条一直读不到生成器（波次恒为 0），精英词缀系统同样因 `game._waveSpawner` 恒为 `undefined` 而从不触发。这是两个「代码在、功能不在」的静默失效。
- 背景星空底色渐变原本每帧重建 `CanvasGradient`，是长局里稳定存在的 GC 压力源。
- 武器栏重建时用 `cd.remove()` 删掉冷却遮罩，而静态签名命中时又直接 `return`，导致冷却动画实际上永远不可见——玩家看不到武器何时就绪。
- `splitMaster` / `marksman` / `flyingSwarm` / `timeBomb` 与其它单位共用绘制函数，外形无法传达「会分裂 / 站桩狙击 / 蜂群 / 延时爆炸」的威胁差异。

### 怎样验证
- `npm run verify`：38 个脚本全部通过（退出码 0），其中新增的 `verify-enemy-art` 与 `verify-endless-load` 一并通过。
- `node tools/verify-endless-load.mjs --waves 120`：推进到第 120 波、约 10.4 万帧；难度封顶 100、HP 倍率封顶 6.000，每波帧成本后段/前段 0.66，帧耗时中位数前段 0.012ms → 后段 0.012ms。
- `npm run build`：退出码 0；主 JS 1,337 KB（gzip 320 KB），仍有 >500 KB 提示（既存，非本轮回归）。
- `npm run smoke`（本地 `vite preview` + 无头 Chrome）：进入战斗后 104–129 FPS，实体 38–110，背景像素非纯黑，武器冷却遮罩可见（实测 17%/92%），四种敌机在真实浏览器中绘制成功，运行期无未捕获异常；波次读数从修复前的 `-1` 变为 `1`。
- 修复前后对照：同一冒烟脚本在修复前 `wave: -1`、`samples: []`；修复后 `wave: 1`，波次公告可正常触发。

### 当前风险
- 长局验证是 Node 仿真（真实引擎逻辑 + 假时间），不等价于真机数小时挂机；浏览器侧只做了 12 秒窗口观察。
- 精英词缀修复后会在 5 波起真正生效，实际难度体感会比此前更硬，尚未按新触发率重新调平衡。
- 主 JS 单 chunk 仍约 1.33 MB，未做模块拆包。

### 下一步
- 按词缀恢复后的真实触发率重新校准精英波强度与掉落。
- 继续拆主 chunk（注意 `GAME_CONFIG` 初始化顺序，不能随意 manualChunks）。
- 把真机冒烟扩到 60 秒以上并覆盖武器融合、赛季通行证等界面。

## [2026-12-04] 词缀权重修复与绘制路径长局验证

### 改了哪些文件
- `src/legacy/enemies.js`：`Enemy._applyAffixes()` 的词缀抽取从「等概率 `sort(() => Math.random() - 0.5)` 打乱」改为加权无放回抽取，配置里的 `weight` 真正参与稀有度；沿用与 `_pickEnemyTypes` 一致的加权算法（先累加总权重再 roll）。
- `tools/verify-affixes.mjs`（新）：在 Node 沙箱装载真实引擎，覆盖词缀系统 8 组断言（波次边界、enabled 开关、eliteOnly、数量上限与去重、权重分布、13 个 effect 各改字段、池复用无残留、带词缀 update 不抛错）。
- `tools/verify-endless-load.mjs`：新增满场绘制路径验证 —— 注入会计数的假 Canvas 上下文，把 70 类敌人（含词缀）灌满战场后真实调用 `Game._draw()` 120 帧，统计绘制调用量、绘制耗时与每帧 `CanvasGradient` 分配数。
- `tools/smoke-cdp.mjs`：新增词缀运行时探测（强制 100% 触发后生成 200 例，验证词缀真实挂载、种类分布与 `game._waveSpawner` 挂载状态）。
- `package.json`：verify 链加入 `verify-affixes`（38 → 39 项）。
- `README.md`：补充词缀权重说明与脚本数量。

### 为什么改
- 上一轮修好了词缀的触发路径（`game._waveSpawner` 接线），但这条路径上的代码此前从未真正跑过，必须验证它本身正确。逐项检查发现：13 个词缀的 effect 都能改写运行时字段，池化复用也已有完整 reset，**唯一真正的缺陷是 `weight` 从未被读取** —— 池里把 `berserker`/`shield` 配成 10、把 `volatile`/`ghost` 配成 5，实际却是等概率，配置的稀有度设计完全落空。
- 长局压测此前只驱动 `_update`，而长局里最贵的是绘制。没有绘制证据就无法判断「渐变缓存是否真的生效」「满场 70 种敌人会不会在绘制期崩溃」。

### 怎样验证
- `node tools/verify-affixes.mjs`：全部通过。权重分布最大偏差 1.06pp（容差 3pp），高权重词缀出现率 409 vs 低权重 215（×1.91），证明不再等概率。
- `node tools/verify-endless-load.mjs`：60 波 + 满场绘制。满场 70 类敌人 × 120 帧绘制无异常，绘制耗时中位数 0.194 ms；**每帧渐变分配 0.00 个（40 帧中 0 帧发生分配）**，确认敌机/引擎光/背景的渐变缓存全部生效。
- `node tools/verify-endless-load.mjs --waves 120`：推进到第 120 波（10.8 万帧），难度封顶 100、HP 倍率封顶 6.000，每波成本比值 0.65。
- `npm run verify`：39 项全部通过（退出码 0）。
- `npm run build`：通过；主 JS 1,337 KB（gzip 320 KB），>500 KB 提示为既存问题。
- `npm run smoke`：真实浏览器 200/200 例挂载词缀、13 种全部出现，`game._waveSpawner` 已挂载；128 FPS，无未捕获异常。

### 当前风险
- 词缀现在真的会生效：5 波起普通波 30% 概率、精英波更高；实测 `tank` 让 HP 翻倍、`berserker` 让射速翻倍。整体难度确实比此前「词缀从不触发」时明显提高，尚未按新触发率重新校准波次强度与掉落。
- 绘制验证用的是假 Canvas 上下文（统计调用量/分配量），能证明「不崩溃、不每帧分配渐变、调用量线性」，但不等价于真实 GPU 栅格化成本。
- 主 JS 单 chunk 仍约 1.33 MB。

### 下一步
- 按词缀实际触发率重新校准：可考虑把 `baseChance` 随波次缓升、或对 `tank`/`berserker` 这类强词缀降权，避免 5 波起难度台阶过硬。
- 真机冒烟扩到 60 秒以上并覆盖融合、赛季通行证等界面。
- 主 chunk 拆包（注意 `GAME_CONFIG` 初始化顺序）。

## [2026-12-04] 词缀指示器按威胁语义分形

### 改了哪些文件
- `src/legacy/enemies.js`：新增模块级 `_AFFIX_GLYPH` 映射与 `_affixGlyph()`；`Enemy._drawAffixIndicators()` 从「13 种词缀共用 3px 圆点、只靠颜色区分」改为按威胁语义分 9 类形状（进攻=上三角、防御=方框、自身回血=单十字、群体治愈=三叉+外环、吸血=斜叉+下钩、威胁=菱形、位移=双弧、分裂=双三角、增益=同心环），未知词缀回退圆点保持向前兼容。
- 同一函数内修掉两个副作用：结尾硬写 `ctx.globalAlpha = 1` 会覆盖后续 Boss 阶段光环的透明度，改为 `save()/restore()` 隔离；动画相位从 `Date.now()` 改为实体自身的 `moveTimer`，不再每帧读系统时钟；指示器透明度跟随实体 `alpha`，隐身单位不再被全亮词缀图标暴露位置。
- `tools/verify-affixes.mjs`：新增 3 组断言（指示器形状分支与纯矢量约束、13 种词缀形状映射与语义一致性、运行时形状指纹可辨识度）；并修正原有可辨识度判据。
- `tools/smoke-cdp.mjs`：新增真实画布渲染 13 种词缀并输出 `artifacts/affix-glyphs.png` 总览图，同时按像素签名检查两两不同。
- `.gitignore`：忽略冒烟测试生成的 `artifacts/`。

### 为什么改
- 词缀系统在上一轮修好触发路径与权重后真正生效了，但视觉上玩家仍然无法判断威胁：13 种词缀都是同尺寸圆点，`berserker`（狂暴）与 `lifesteal`（吸血）都是红色，`shield`（护盾）与 `tank`（坚韧）都是蓝紫色系。在弹幕里看到一个小点，既不知道要不要优先点掉，也不知道能不能靠近。
- 顺带发现指示器会破坏绘制状态：它在 `draw()` 中段执行，结尾把 `globalAlpha` 重置为 1，导致之后绘制的 Boss 阶段光环透明度被覆盖；对隐身敌人则反过来——实体本体已经半透明，词缀图标却全亮，等于把隐身位置标出来。

### 怎样验证
- `node tools/verify-affixes.mjs`：全部通过。新增断言确认指示器不再是单一圆点、覆盖 9 类语义分支、无渐变/粒子、有 `save/restore` 隔离、不硬重置 `globalAlpha`、跟随实体透明度，且 **13 种词缀仅凭形状+颜色即可区分（排除名称文字）**。连跑 3 次稳定（词缀抽取含随机）。
- 第一版判据只比较完整图元串，名称文字不同就能「通过」，实际 `heal`（治愈）与 `regen`（再生）形状与颜色完全一致。改为先剔除 `fillText` 再比较后，该缺陷被断言捕获，据此拆成 `healGroup`（三叉+外环）/ `sustain`（单十字）/ `drain`（斜叉+下钩）三种形状。
- `npm run smoke`：真实画布上 13/13 个不同像素签名，总览图已生成并肉眼复核（治愈/再生/吸血三者形状明显不同），129 FPS，无未捕获异常。
- `npm run verify`：39 项全部通过。`npm run build`：通过。

### 当前风险
- 形状在小尺寸敌人（`size <= 15`）上不绘制名称，只靠形状与颜色区分；极小单位在密集弹幕中的辨识度仍有限，但已比同形圆点明显改善。
- 词缀触发排期仍为配置原意：精英波（5 的倍数且非 10 的倍数）始终触发，普通波自第 10 波起触发，因此第 6-9 波为设计内空档。本轮未改动该排期以免偏离配置语义。
- 难度体感仍偏硬：`tank` 让 HP 翻倍、`berserker` 让射速翻倍，尚未按新触发率重校准。

### 下一步
- 按词缀实际触发率重新校准（`baseChance` 随波次缓升，或对 `tank`/`berserker` 降权）。
- 真机冒烟扩到 60 秒以上并覆盖融合、赛季通行证界面。
- 主 chunk 拆包。

## [2026-12-04] 词缀难度影响实测与浏览器高负载压测

### 改了哪些文件
- `tools/smoke-cdp.mjs`：把 12 秒观察升级为 40 秒真实浏览器压测。压测阶段用真实 `Enemy` 构造器 + 真实 `addEntity` 向战场注入混合敌机直到同屏 90 个上限，同时保持玩家存活并让战机自动游走；采样改为「中位帧率 + 5% 分位帧率」而非平均值，并记录峰值实体/敌机数、三类对象池长度、注入次数。
- 新增判定：`peakEnemies >= 20` 才认为形成了真实负载（否则视为空转）；`p5Fps >= 20` 判定无明显卡顿；三个对象池分别设上限（敌机 400 / 粒子 500 / 子弹 900）。
- CDP 层支持单次调用自定义超时（40 秒的压测 promise 需要 90 秒窗口）。

### 为什么改
- 前几轮的长局证据都是 Node 仿真（真实引擎逻辑 + 假时间）加 12 秒浏览器观察，缺少「浏览器里真实渲染高负载」的数据。而长局最贵的恰恰是绘制，不是逻辑。
- 过程中反复踩到测试自身的坑，值得记录：`game.difficulty` 每帧被 `main.js` 覆写，改它无效；`spawnRules.baseInterval` 每帧被 `update()` 重新读取；波次推进要求 `activeNonBoss === 0`（必须打死敌人）——这三点导致最初几版「40 秒只到第 1 波」全是测试写法问题，而不是游戏缺陷。最终改为直接推高波次 + 主动灌满战场，测真正关心的东西。

### 怎样验证
- `npm run smoke`：40 秒压测注入 7510 个敌机，峰值同屏 85 个、总实体 584；中位帧率 132 FPS，5% 分位 106 FPS；敌机池 120 / 粒子池 115 / 子弹池 345，三者均未扩张；运行期无未捕获异常。
- 与上一版对比：峰值敌机从 5 提升到 85（此前自动火力把屏幕秒空，压测实际是空转），帧率仍守在 130 附近。

### 关于词缀难度影响的实测结论（纠正前几轮的说法）
前两轮我写过「词缀重新生效后难度会明显变硬、需要重校准」。本轮做了量化，**这个说法不准确**：

- 13 个词缀的 effect 逐个核对均为设计值：`tank` HP ×2.00、`berserker` 射速 ×2、`shield` 30% 护盾、`fast` 速度 ×1.5 等。
- 词缀覆盖率稳定在 30%（实测 29-31%），`tank` 单种约 4%。
- 因此词缀对全场平均 HP 的期望提升约 **+4%**；实测因 `enemyLevel` 随机波动（±24%）而被淹没在噪声里。
- 真正主导难度的是既有曲线：`hpScale = (1 + diff×0.06)²`，难度 100 时是 **49 倍** HP、敌机伤害约 5 倍（`(1+diff×0.04)`）。

结论：词缀是「个体威胁差异」，不是难度曲线的主要来源；当前不需要为词缀触发率重做平衡。先前那条「待重校准」的风险项据此关闭。

### 当前风险
- 浏览器压测是主动注入敌机，覆盖的是渲染/碰撞/实体管理压力，不等价于真实玩家 30 分钟的卡关与操作差异。
- 同屏上限 90 是在测试里设定的；生产上限由 `_getMaxEnemiesOnScreen` 决定（桌面 15 + 波次加成，封顶 32），因此真实同屏数低于压测值。压测证明的是「即使远高于生产上限也不崩」。
- 主 chunk 仍约 1.34 MB，未拆包。`manualChunks` 不可行的原因已确认：legacy 模块之间零 import 边、全靠 `window` 通信，Rollup 无法推导执行顺序，拆包会破坏 `GAME_CONFIG` 初始化次序。

### 下一步
- 真机压测覆盖融合界面、赛季通行证等非战斗界面。
- 若要减包，方向是「合并 legacy 模块的 window 依赖为显式 import」再拆，属较大重构。

## [2026-12-04] 非战斗界面真机覆盖

### 改了哪些文件
- `tools/smoke-cdp.mjs`：新增「非战斗界面逐个打开并计数」环节，覆盖图鉴、商店、赛季通行证、排行榜、设置、背包六个界面。判定不看「界面是否存在」，而是看实际渲染出的节点数与文字量——这类界面都是动态生成的，最常见的失败模式是「打开了但一片空白」。
- 压测前置条件补齐：界面探测会打开商店/排行榜等界面并暂停游戏，因此压测前显式 `resume()`、复位 `scene`/`isPaused`、隐藏菜单与暂停遮罩，并先跑一帧 `_update` 确认实体管线通畅；若仍为空则直接报错而不是空跑。

### 为什么改
- 前几轮所有真机证据都集中在战斗画面，六个非战斗界面从未在浏览器里被实际打开验证过。它们全部依赖 `innerHTML` / `createElement` 动态拼装，静态断言只能检查代码里有没有赋值，证明不了渲染结果。

### 怎样验证
- `npm run smoke`：六个界面全部渲染出内容 —— 图鉴 115 节点/6158 字、商店 6 节点/178 字、赛季通行证 17 节点/992 字、排行榜 1 节点/4 字（新环境无记录，显示「暂无记录」属正确行为）、设置 8 节点/101 字、背包 12 节点/343 字。
- 连跑 2 次全部通过，压测峰值敌机 86 / 85，中位帧率 132 FPS。
- `npm run verify`：39 项通过。`npm run build`：通过。

### 过程中修掉的三个测试自身缺陷
这一节的失败全部来自测试写法，不是游戏缺陷，但值得记录，因为它们都会造成「假失败」或「假通过」：

1. **设置界面误报**：`document.querySelector('#settings-screen .setting-item')` 只返回第一个匹配节点，于是「8 个设置项」被读成「2 个节点」。改为对静态标记用 `querySelectorAll` 计数。实际界面一直是完好的（8 项 / 7 个控件）。
2. **背包入口用错**：`_renderBackpack()` 是内部渲染函数，不会显示界面。真实入口是工具栏与键盘共用的 `toggleBackpack()`。
3. **压测被界面探测污染**：打开商店等界面会暂停游戏，导致后续注入的 7830 个敌人全部堆在 `pendingAdd` 里、屏幕上 0 个，压测表面「通过」实则空转。现在压测开始前强制恢复战斗状态并验证管线通畅，条件不满足直接失败。

### 当前风险
- 六个界面验证的是「能渲染出内容」，不覆盖交互细节（翻页、购买、装备、滑动条实际生效等）。
- 排行榜在全新环境下只有空态，有数据时的渲染分支仍未在浏览器验证。
- 主 chunk 仍约 1.34 MB。

### 下一步
- 界面交互冒烟：商店购买、赛季领取、背包装备/出售的实际状态变更。
- 用预置 localStorage 造出排行榜数据，覆盖非空渲染分支。
