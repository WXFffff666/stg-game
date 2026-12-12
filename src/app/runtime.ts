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
import '../legacy/config.js';

// ---- 已 TS 化的模块（v3.1.1）----
// 这些模块原先在 legacy/ 下，现已迁到 src/data/ 并带类型与单测。
// 迁移判断依据：零每帧调用、无 canvas 交互、不产生实体，属于叶子逻辑。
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
import { createSafeStorage, crc32, encodePayload, decodePayload } from '../data/storage-core';

// 存储底座必须在 legacy/storage.js 之前就位：它的 8 个管理器在模块求值时
// 就通过 window.__storageCore 取 _safeStorage 与 _crc32。
(window as unknown as { __storageCore: unknown }).__storageCore = {
  safeStorage: createSafeStorage(),
  crc32,
  encodePayload,
  decodePayload,
};

// 版本化存储包装（8 个管理器共享的「版本 + base64 + 校验和」逻辑）。
// 与 __storageCore 同样必须延迟解析（见 storage.js 里的 _getStore 注释）。
// legacy 取不到时回落到各自的内联历史实现，行为不变。
(window as unknown as { __versionedStore: unknown }).__versionedStore = {
  VersionedStore,
  checksumEntries,
  checksumUpgrades,
  encodeJson,
  decodeJson,
};
// 武器配置与存档槽（裸 JSON 格式，刻意不走 VersionedStore 包装）
(window as unknown as { __weaponLoadout: unknown }).__weaponLoadout = {
  WeaponLoadoutStore,
  SaveSlotStore,
};

// 导出面必须与 legacy 版本完全一致：调用方按 window.* 访问。
(window as unknown as { CodexProgressManager: typeof CodexProgressManager }).CodexProgressManager =
  CodexProgressManager;
(window as unknown as { UpgradeTrack: typeof UpgradeTrack }).UpgradeTrack = UpgradeTrack;
(window as unknown as { FACTION_BULLET_MODS: typeof FACTION_BULLET_MODS }).FACTION_BULLET_MODS =
  FACTION_BULLET_MODS;
(window as unknown as { FactionTalents: typeof FactionTalents }).FactionTalents = FactionTalents;
// 天赋数据表也暴露出来：外部工具（门禁、调试面板）需要枚举 faction id，
// 而 FactionTalents 只提供 getBranches(id)，没有列 id 的入口。
(window as unknown as { FACTION_TALENT_DATA: typeof FACTION_TALENT_DATA }).FACTION_TALENT_DATA =
  FACTION_TALENT_DATA;
(window as unknown as { HomingTargetManager: typeof HomingTargetManager }).HomingTargetManager =
  HomingTargetManager;
(window as unknown as { homingTargets: typeof homingTargets }).homingTargets = homingTargets;
// 障碍物：legacy 调用方（enemies.js WaveSpawner）按全局访问
(window as unknown as { Obstacle: typeof Obstacle }).Obstacle = Obstacle;
(window as unknown as { ObstacleSpawner: typeof obstacleSpawner }).ObstacleSpawner = obstacleSpawner;
(window as unknown as { OBSTACLE_DEFS: typeof OBSTACLE_DEFS }).OBSTACLE_DEFS = OBSTACLE_DEFS;
// 保留类引用以便调用方 `new window.ObstacleSpawner.constructor()` 之类的场景
void ObstacleSpawner;
// 音频：legacy 全部调用方按 window.audio 访问
(window as unknown as { AudioManager: typeof AudioManager }).AudioManager = AudioManager;
(window as unknown as { audio: typeof audio }).audio = audio;
// 实体注册表（句柄化）：新世界的唯一生命周期入口。
// 当前 legacy 仍在用对象数组 + 三套反向指针；此注册表先并行存在，
// 供新代码与门禁使用，后续按 docs/ARCHITECTURE-v4.md §9 整体换心。
(window as unknown as { simRegistry: Registry }).simRegistry = new Registry();
(window as unknown as { SimRegistry: typeof Registry }).SimRegistry = Registry;
// 双写影子层：legacy 仍是权威，Registry 并行登记；门禁逐帧比对两者。
// 默认**关闭**（生产零开销）；真机门禁通过 ?shadow=1 或 window.__shadowMirror.setEnabled(true) 打开。
(window as unknown as { __shadowMirror: typeof shadowMirror }).__shadowMirror = shadowMirror;
if (typeof location !== 'undefined' && /[?&]shadow=1/.test(location.search)) {
  shadowMirror.setEnabled(true);
}
// 层绑定：legacy 各构造器通过它从 LayerTable 取层，消除散落的 drawLayer 字面量。
// 必须在 legacy 模块（config 之后、其它之前）就位 —— legacy 在模块求值期构建
// 少量单例（如 Particle 原型），构造器会读它。
(window as unknown as { __layerBinding: LayerBinding }).__layerBinding = layerBinding;
// 粒子系统：legacy 全部调用方按 window.ParticleSystem / window.Particle 访问。
// core.js 的引用都带 `window.ParticleSystem &&` 守卫且发生在运行时（不是模块求值期），
// 所以这里注入即可，不需要调整 legacy 的导入顺序。
(window as unknown as { ParticleSystem: typeof ParticleSystem }).ParticleSystem = ParticleSystem;
(window as unknown as { Particle: typeof Particle }).Particle = Particle;
UpgradeTrack.reset();
// codex 单例在构造时已读取 GAME_CONFIG；此处只为显式保留引用，避免 tree-shake 误删。
void codex;

// ---- 仍在 legacy/ 的模块（后续批次迁移）----
import '../legacy/faction-effects.js';
import '../legacy/core.js';
import '../legacy/pool-adapters.js'; // T40: legacy 池 -> 新架构 poolRegistry 的桥接(依赖 core.js 的 window.game)
import '../legacy/storage.js';
import '../legacy/player.js';
import '../legacy/bullets.js';
import '../legacy/weapons.js';
import '../legacy/enemies.js';
import '../legacy/items.js';
import '../legacy/skills.js';
import '../legacy/ui.js';
import '../legacy/main.js';
import '../legacy/secondary-factions.js'; // T36: 多流派附加系统(挂在 window.SecondaryFactionSystem)

import { bootstrapEngine } from '../engine/bootstrap';
import { initSeasonPass } from '../features/season-pass';

/**
 * 在 legacy 全部就位之后应用引擎补丁并初始化赛季通行证。
 *
 * 顺序不能提前：bootstrapEngine 会读 GAME_CONFIG 与 weaponManager，
 * 并把难度曲线挂到 window 供 legacy main.js 每帧调用。
 */
export function startGameRuntime(): void {
  bootstrapEngine();
  initSeasonPass();
}
