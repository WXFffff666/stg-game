/**
 * globals.ts —— 全局注入的**最早执行点**。
 *
 * 为什么需要单独一个模块（这是本项目最反直觉的一处约束）：
 *
 *   legacy 模块（13 个，298 处裸标识符引用）在**模块求值期**就要读
 *   `GAME_CONFIG`（例如 weapons.js 顶层的 `repairWeaponConfigDrift` IIFE）。
 *
 *   而 ES 模块的**静态 import 全部提升**到模块体之前执行。所以无论把
 *   `window.GAME_CONFIG = ...` 写在 runtime.ts 的第几行，只要 runtime.ts 里
 *   还有 legacy 的静态 import，注入就永远晚于它们求值。
 *
 *   试过的两种错法（都实测失败，记录以免重犯）：
 *     1 写在 runtime.ts 顶部 → `ReferenceError: GAME_CONFIG is not defined`
 *     2 改成动态 import（`await import(variable)`）→ Vite 无法静态分析，
 *       加 @vite-ignore 会按原样请求 /legacy/xxx.js（404）；
 *       不加则报 "Failed to fetch dynamically imported module"
 *
 *   正解：让**这个模块**成为 runtime.ts 的**第一个 import**。
 *   ES 规范保证 import 按声明顺序求值，所以本模块的顶层代码一定先于
 *   后面所有 legacy import 执行。注入完成后再轮到 legacy 求值。
 *
 * ⚠️⚠️ 2026-12-13 补充（v3.1.21 踩到）：
 *   **本模块自己 import 的模块，其求值期副作用同样早于本模块的顶层代码。**
 *
 *   weapons.ts 顶部有 registerFusedWeapons IIFE，它在模块求值期读
 *   GAME_CONFIG.WEAPONS。而本模块 `import { WeaponManager } from
 *   '../engine/weapons'` 是在**文件头**，于是 weapons 先求值 → 那时
 *   `w.GAME_CONFIG` 还没赋值 → `Cannot read properties of undefined (reading 'WEAPONS')`
 *   → 整个 runtime 加载失败，游戏白屏。
 *
 *   所以：**任何带"求值期读全局"副作用的模块，不能在本文件顶部 import。**
 *   必须改成本文件顶层的 `import()`（动态，运行时求值），放在注入之后。
 *   下面第 3 节就是这么做的。
 *
 * 约束（改动前务必读）：
 *   - 本模块**不得**静态 import 任何 legacy 文件
 *   - 本模块**不得**静态 import 带"求值期读全局"副作用的引擎模块
 *     （weapons 就是例子：它顶部有两个 IIFE）
 *   - 只能静态 import 纯数据层模块（config / storage-core / versioned-store 等）
 */

import { GAME_CONFIG, mulberry32 } from '../data/game-config';
import { createSafeStorage, crc32, encodePayload, decodePayload } from '../data/storage-core';
import { VersionedStore, checksumEntries, checksumUpgrades, encodeJson, decodeJson } from '../data/versioned-store';
import { WeaponLoadoutStore, SaveSlotStore } from '../data/weapon-loadout';
import { Particle, ParticleSystem } from '../engine/particles';
import { Bullet, BulletPatterns } from '../engine/bullets';
// weapons 的两个"求值期副作用"已改成显式导出函数（registerFusedWeapons /
// repairWeaponConfigDrift）。所以这里可以安全地静态 import —— 它们不再在
// 模块求值期读 GAME_CONFIG，而是等下面的注入完成后由本文件显式调用。
import { WeaponManager, registerFusedWeapons, repairWeaponConfigDrift } from '../engine/weapons';
import { BuffManager, Item, ItemSpawner, ActiveItemManager, createItem } from '../engine/items';
import { Player, ShipDesigns } from '../engine/player';
import { registerLegacyPoolAdapters } from '../engine/pool-adapters';
import { SecondaryFactionSystemInstance } from '../engine/secondary-factions';
import { FactionEffects, initFactionEffects } from '../engine/faction-effects';
import {
  LeaderboardManager,
  UpgradeManager,
  AchievementManager,
  StatsManager,
  UnlockManager,
  SettingsManager,
} from '../data/storage-managers';
import { poolRegistry, PoolRegistry } from '../pools/PoolRegistry';
import { Registry } from '../sim/registry';
import { shadowMirror } from '../sim/shadow-mirror';
import { layerBinding, LayerBinding } from '../sim/layer-binding';
// 其余已迁移模块：legacy 调用方按 window.* 访问，全部在此挂载。
import { codex, CodexProgressManager } from '../data/codex';
import { UpgradeTrack } from '../data/upgrade-track';
import { FACTION_BULLET_MODS } from '../data/faction-weapon-mods';
import { FactionTalents, FACTION_TALENT_DATA } from '../data/faction-talents';
import { HomingTargetManager, homingTargets } from '../engine/homing-flow';
import { Obstacle, ObstacleSpawner, obstacleSpawner, OBSTACLE_DEFS } from '../engine/obstacles';
import { AudioManager, audio } from '../engine/audio';

const w = window as unknown as Record<string, unknown>;

// ====================================================================
//  1. 配置表（**最先**，legacy 求值期就要用）
// ====================================================================
w.GAME_CONFIG = GAME_CONFIG;
w.mulberry32 = mulberry32;

// ====================================================================
//  2. 存储底座（legacy/storage.js 求值期取 __storageCore）
// ====================================================================
w.__storageCore = {
  safeStorage: createSafeStorage(),
  crc32,
  encodePayload,
  decodePayload,
};

w.__versionedStore = {
  VersionedStore,
  checksumEntries,
  checksumUpgrades,
  encodeJson,
  decodeJson,
};

/*
 * 6 个存储管理器（v3.1.27）。
 *
 * storage.js 现在是纯门面：它从这里取实现，再挂回 window.X 全局名。
 * 为什么走 __storageManagers 而不是直接在 storage.js 里 import：
 * storage.js 仍是 legacy 脚本（无 import 能力），而它的求值期就要把
 * window.X 挂好 —— 所以由本模块先注入，storage.js 求值时直接取。
 *
 * 必须在 legacy/storage.js 求值之前完成 —— 本模块是 runtime 的第一个
 * import，早于所有 legacy，所以时机正确。
 */
w.__storageManagers = {
  LeaderboardManager,
  UpgradeManager,
  AchievementManager,
  StatsManager,
  UnlockManager,
  SettingsManager,
};

// 武器配置与存档槽（裸 JSON 格式，刻意不走 VersionedStore 包装）
w.__weaponLoadout = {
  WeaponLoadoutStore,
  SaveSlotStore,
};

// ====================================================================
//  3. 引擎层模块
// ====================================================================
w.ParticleSystem = ParticleSystem;
w.Particle = Particle;
// v5.5 统一飘字桥接：将 FloatingText.spawn 直接委托至对象池化的 ParticleSystem.damageNumber
w.FloatingText = {
  spawn(x: any, y: any, text: any, opts?: any) {
    if (!ParticleSystem || typeof ParticleSystem.damageNumber !== 'function') return;
    const color = (opts && opts.color) ? opts.color : '#ffffff';
    const isCrit = !!(opts && (opts.isCrit || (typeof opts.fontSize === 'number' && opts.fontSize >= 16)));
    ParticleSystem.damageNumber(x, y, text, color, isCrit, false);
  },
};
w.AudioManager = AudioManager;
w.audio = audio;
w.Bullet = Bullet;
w.BulletPatterns = BulletPatterns;
w.WeaponManager = WeaponManager;
// 掉落物 / 增益 / 主动道具（legacy 按 window.X 构造与调用）
w.BuffManager = BuffManager;
w.Item = Item;
w.ItemSpawner = ItemSpawner;
w.ActiveItemManager = ActiveItemManager;
w.createItem = createItem;
// 玩家实体与飞船美术表（legacy 按 window.Player 构造、按 window.ShipDesigns 取外观）
w.Player = Player;
w.ShipDesigns = ShipDesigns;

/*
 * 池注册表 —— 这是本轮发现的一处**断链**（v3.1.25）。
 *
 * src/pools/PoolRegistry.ts 早就实现了 PoolRegistry 与单例 poolRegistry，
 * src/legacy/pool-adapters.js 也实现了把 legacy 池包装后注册进去的桥接，
 * main.js 与 ui.js 的性能面板都会优先读 window.poolRegistry.listPools()。
 *
 * 但 **window.poolRegistry 从来没有被赋值**，而 registerLegacyPoolAdapters()
 * 也**从来没有被调用** —— 于是整条链路是死的：性能面板永远走回退分支，
 * 桥接层是纯粹的死代码。这类"三边都写好了、就差一行接线"的断链最难发现，
 * 因为没有任何一处报错。
 *
 * ⚠️ 这里只挂 registry，**不调注册**：注册需要 window.game，而 window.game
 * 由 legacy core.js 在求值期创建 —— core.js 晚于本模块执行。
 * 实际注册在 runtime.ts 的 startGameRuntime 里（legacy 全部就位之后）。
 */
w.poolRegistry = poolRegistry;
w.PoolRegistry = PoolRegistry;

/*
 * 附加流派系统单例。
 *
 * legacy 侧按 window.SecondaryFactionSystem 访问。迁移后模块导出的名字是
 * SecondaryFactionSystemInstance（避开与内部构造器同名），这里挂回 legacy
 * 期望的全局名，调用方无感。
 */
w.SecondaryFactionSystem = SecondaryFactionSystemInstance;

/*
 * 流派效果处理器。
 *
 * 原文件末尾有"自动接线"（if (window.eventBus) wireEvents()），依赖 eventBus
 * 已就绪 —— 是求值期副作用，时序不可控。迁移后改成显式调用。
 *
 * 接线失败不阻止游戏启动（效果层没接上时各流派的命中/击杀特效不触发，
 * 但战斗本身照常跑），只在控制台留痕。
 */
w.FactionEffects = FactionEffects;
try {
  if (!initFactionEffects()) {
    console.warn('[globals] FactionEffects 事件接线未完成（eventBus 未就绪？）');
  }
} catch (e) {
  console.warn('[globals] FactionEffects 初始化抛错:', e);
}

/*
 * weapons 的两步初始化 —— **必须在 GAME_CONFIG 注入之后显式调用**。
 *
 * 这两步原本是 weapons.js 顶部的 IIFE，在模块求值期执行。迁移成 ES 模块后
 * 那条路径走不通：weapons.ts 被 import 时，模块体会先于本文件的顶层代码
 * 执行，此时 window.GAME_CONFIG 还没赋值 —— 实测直接白屏
 * （Cannot read properties of undefined (reading 'WEAPONS')）。
 *
 * 改成显式函数调用后，时机完全由这里控制。顺序不能反：
 *   1 先注册融合武器（往 GAME_CONFIG.WEAPONS 追加）
 *   2 再修复漂移（要处理上一步可能引入的字段）
 */
registerFusedWeapons();
repairWeaponConfigDrift();

// ====================================================================
//  4. 内容/数据层模块（legacy 全部按 window.* 访问）
// ====================================================================
w.CodexProgressManager = CodexProgressManager;
w.UpgradeTrack = UpgradeTrack;
w.FACTION_BULLET_MODS = FACTION_BULLET_MODS;
w.FactionTalents = FactionTalents;
// 天赋数据表也暴露：外部工具（门禁、调试面板）需要枚举 faction id，
// 而 FactionTalents 只提供 getBranches(id)，没有列 id 的入口。
w.FACTION_TALENT_DATA = FACTION_TALENT_DATA;
w.HomingTargetManager = HomingTargetManager;
w.homingTargets = homingTargets;
w.Obstacle = Obstacle;
w.ObstacleSpawner = obstacleSpawner;
w.OBSTACLE_DEFS = OBSTACLE_DEFS;

// ====================================================================
//  5. 仿真层（句柄化 / 双写影子 / 层绑定）
// ====================================================================
w.simRegistry = new Registry();
w.SimRegistry = Registry;
w.__shadowMirror = shadowMirror;
if (typeof location !== 'undefined' && /[?&]shadow=1/.test(location.search)) {
  shadowMirror.setEnabled(true);
}
w.__layerBinding = layerBinding;
w.LayerBinding = LayerBinding;

/** 导出供诊断/门禁确认注入已完成（不是必需的运行时依赖）。 */
export const GLOBALS_READY = true;
