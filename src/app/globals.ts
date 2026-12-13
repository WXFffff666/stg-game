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
 * 约束（改动前务必读）：
 *   - 本模块**不得** import 任何 legacy 文件，否则前功尽弃
 *   - 本模块**不得** import 依赖 legacy 的模块（如 engine/bootstrap）
 *   - 只能 import 纯 TS 的数据层模块（config / storage-core 等）
 */

import { GAME_CONFIG, mulberry32 } from '../data/game-config';
import { createSafeStorage, crc32, encodePayload, decodePayload } from '../data/storage-core';
import { VersionedStore, checksumEntries, checksumUpgrades, encodeJson, decodeJson } from '../data/versioned-store';
import { WeaponLoadoutStore, SaveSlotStore } from '../data/weapon-loadout';
import { Particle, ParticleSystem } from '../engine/particles';
import { Bullet, BulletPatterns } from '../engine/bullets';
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
// 子弹：legacy 按 window.Bullet 构造（池工厂 `new Bullet()`），
// 按 window.BulletPatterns 取弹道生成器。
w.Bullet = Bullet;
w.BulletPatterns = BulletPatterns;
w.AudioManager = AudioManager;
w.audio = audio;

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
