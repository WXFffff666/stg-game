/**
 * 游戏运行时入口 —— 首帧之后才加载的那一半。
 *
 * 为什么单独一个模块：legacy 模块之间靠 window 全局按**严格顺序**初始化
 * （config 必须最先，它设置 window.GAME_CONFIG），所以这串副作用 import
 * 只能在同一个 chunk 内按顺序执行，不能用 `await import()` 逐个拉 ——
 * 那样每个 legacy 文件都会被当成独立模块，而它们是没有 export 的 IIFE 脚本，
 * TypeScript 会报 "File is not a module"。
 *
 * 拆分收益：入口 chunk 只保留加载屏 + 设备检测 + 错误处理，浏览器可以先
 * 画出首屏，再并行拉取这个 runtime chunk。实测入口从 1327 KB 降到 ~10 KB。
 */

// Legacy modules — config MUST be first (sets window.GAME_CONFIG)

// ---- 已 TS 化的模块（v3.1.1）----
// 这些模块原先在 legacy/ 下，现已迁到 src/data/ 并带类型与单测。
// 迁移判断依据：零每帧调用、无 canvas 交互、不产生实体，属于叶子逻辑。
// ⚠️ 第一行必须是 globals：它完成 GAME_CONFIG / __storageCore 等全局注入。
// ES 模块的 import 按**声明顺序**求值，所以 globals 的顶层代码一定先于
// 下面所有 legacy import 执行 —— 这是解决"legacy 求值期读不到配置"的
// 唯一可靠手段（动态 import 与"写在文件顶部"两种做法都实测失败）。
// 详见 src/app/globals.ts 的头注释。
import './globals';

import { codex, CodexProgressManager } from '../data/codex';
import { UpgradeTrack } from '../data/upgrade-track';
import { FACTION_BULLET_MODS } from '../data/faction-weapon-mods';
import { FactionTalents, FACTION_TALENT_DATA } from '../data/faction-talents';
import { HomingTargetManager, homingTargets } from '../engine/homing-flow';
import { Obstacle, ObstacleSpawner, obstacleSpawner, OBSTACLE_DEFS } from '../engine/obstacles';
import { AudioManager, audio } from '../engine/audio';
import { Registry } from '../sim/registry';
import { shadowMirror } from '../sim/shadow-mirror';
import { layerBinding, LayerBinding } from '../sim/layer-binding';
import { VersionedStore, checksumEntries, checksumUpgrades, encodeJson, decodeJson } from '../data/versioned-store';
import { Particle, ParticleSystem } from '../engine/particles';
import { WeaponLoadoutStore, SaveSlotStore } from '../data/weapon-loadout';
import { GAME_CONFIG, mulberry32 } from '../data/game-config';
import { createSafeStorage, crc32, encodePayload, decodePayload } from '../data/storage-core';

// ====================================================================
//  全局注入（**必须在任何 legacy 模块求值之前完成**）
//
//  legacy 模块里有 298 处 `GAME_CONFIG` 裸标识符引用，其中一部分在模块
//  求值期执行。它们读的是 window.GAME_CONFIG，所以这里必须先注入。
// ====================================================================

// 配置表：legacy 全部调用方按 window.GAME_CONFIG 访问。
// 这是最早需要的一项 —— 见文件末尾 loadLegacyModules 的注释。
// 全局注入已由 ./globals 完成（见该文件头注释）。
// 这里保留必须在 legacy 定义**之后**才能挂的导出面。

UpgradeTrack.reset();
// codex 单例在构造时已读取 GAME_CONFIG；此处只为显式保留引用，避免 tree-shake 误删。
void codex;

// ---- 仍在 legacy/ 的模块（后续批次迁移）----
//
// ⚠️ 这里用**静态 import**，并且顺序敏感（config 的注入在下方，见说明）。
//
// 为什么不用动态 import（试过，走不通）：
//   Vite 无法静态分析 `import(variable)` —— 加 `@vite-ignore` 会按原样请求
//   `/legacy/xxx.js`（404，源码不在 public 里）；不加则报"Failed to fetch
//   dynamically imported module"。必须字面量才能被打包。
//
// 那 GAME_CONFIG 的时序怎么解决？
//   静态 import 全部提升，所以本文件顶部的 `window.GAME_CONFIG = ...` 会晚于
//   这些模块求值。解法是在**每个 legacy 模块顶部**加一行垫片，把
//   window.GAME_CONFIG 取成模块级变量：
//       var GAME_CONFIG = window.GAME_CONFIG;
//   这样模块内所有裸标识符引用都指向同一个对象，与注入时机无关。
//   垫片由 tools/add-config-shim.mjs 批量添加，并由
//   verify-config-global.mjs 断言"每个用到 GAME_CONFIG 的 legacy 模块都有垫片"。
import '../legacy/faction-effects.js';
import '../legacy/core.js';
import '../legacy/storage.js';
import '../legacy/enemies.js';
import '../legacy/skills.js';
import '../legacy/ui.js';
import '../legacy/main.js';
import '../legacy/secondary-factions.js'; // T36: 多流派附加系统(挂在 window.SecondaryFactionSystem)

import { bootstrapEngine } from '../engine/bootstrap';
import { initSeasonPass } from '../features/season-pass';
import { registerLegacyPoolAdapters } from '../engine/pool-adapters';

/**
 * 在 legacy 全部就位之后应用引擎补丁并初始化赛季通行证。
 *
 * 顺序不能提前：bootstrapEngine 会读 GAME_CONFIG 与 weaponManager，
 * 并把难度曲线挂到 window 供 legacy main.js 每帧调用。
 */
export function startGameRuntime(): void {
  bootstrapEngine();
  initSeasonPass();

  /*
   * 注册 legacy 池桥接（v3.1.25 修的断链）。
   *
   * 必须在这里而不是 globals.ts：注册要读 window.game，而 window.game 由
   * legacy core.js 在求值期创建 —— 那时 globals 早就执行完了。
   * 本函数在所有 legacy import 之后调用，是唯一"game 一定已就绪"的时机。
   *
   * 为什么之前一直没注册：window.poolRegistry 从未赋值，桥接函数也从未被
   * 调用，于是性能面板永远走回退分支，整个桥接层是死代码。三处都写好了、
   * 就差这一行接线，且没有任何地方报错 —— 这类断链只能靠"追一遍调用链"发现。
   */
  try {
    const ok = registerLegacyPoolAdapters();
    if (!ok) {
      console.warn('[runtime] legacy 池桥接未注册（window.game 或 poolRegistry 未就绪）');
    }
  } catch (e) {
    // 桥接失败不阻止游戏启动：性能面板会走回退分支，游戏本身不受影响
    console.warn('[runtime] legacy 池桥接抛错:', e);
  }
}
