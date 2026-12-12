/**
 * v2 migration verification — run before build/CI.
 * Usage: node tools/verify-migration.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

const LEGACY_FILES = [
  'faction-effects.js', 'config.js', 'core.js', 'storage.js',
  'player.js', 'bullets.js', 'weapons.js', 'enemies.js', 'items.js',
  'skills.js', 'ui.js', 'main.js',
];

// 已 TS 化（从 legacy/ 迁出）的模块 → 它们现在应该在的位置。
// 迁移是单向的：出现在这里就必须存在于新路径、且必须已从 legacy/ 删除。
const MIGRATED_MODULES = [
  { from: 'codex.js', to: 'src/data/codex.ts', globalName: 'CodexProgressManager' },
  { from: 'upgrade-track.js', to: 'src/data/upgrade-track.ts', globalName: 'UpgradeTrack' },
  { from: 'faction-weapon-mods.js', to: 'src/data/faction-weapon-mods.ts', globalName: 'FACTION_BULLET_MODS' },
  { from: 'faction-talents.js', to: 'src/data/faction-talents.ts', globalName: 'FactionTalents' },
  { from: 'homing.js', to: 'src/engine/homing-flow.ts', globalName: 'homingTargets' },
  { from: 'obstacles.js', to: 'src/engine/obstacles.ts', globalName: 'ObstacleSpawner' },
  { from: 'audio.js', to: 'src/engine/audio.ts', globalName: 'audio' },
  { from: 'particles.js', to: 'src/engine/particles.ts', globalName: 'ParticleSystem' },
];

const REQUIRED_DOM_IDS = [
  'loading-screen', 'error-screen', 'game-container', 'game-canvas', 'hud', 'menu-screen',
  'btn-start', 'btn-season-pass', 'season-pass-screen', 'pause-overlay', 'game-over',
  'level-up', 'skill-choices', 'ui-overlay', 'version-info', 'tutorial-overlay',
  'countdown-overlay', 'in-run-shop', 'talent-screen', 'codex-screen', 'settings-screen',
];

let errors = 0;

function fail(msg) {
  console.error('FAIL:', msg);
  errors++;
}

function ok(msg) {
  console.log('OK:', msg);
}

// 1. Legacy modules present
for (const f of LEGACY_FILES) {
  const p = path.join(root, 'src/legacy', f);
  if (!fs.existsSync(p)) fail(`missing src/legacy/${f}`);
}
if (errors === 0) ok(`all ${LEGACY_FILES.length} legacy modules present`);

// 1b. 已 TS 化的模块：新路径存在 + 旧路径已删除 + 全局导出面仍在
for (const m of MIGRATED_MODULES) {
  if (!fs.existsSync(path.join(root, m.to))) {
    fail(`migrated module missing: ${m.to}`);
    continue;
  }
  if (fs.existsSync(path.join(root, 'src/legacy', m.from))) {
    fail(`src/legacy/${m.from} 仍存在 —— 迁移后必须删除旧文件，否则双份实现会发散`);
  }
  ok(`migrated ${m.from} → ${m.to}`);
}

// 2. No duplicate js/ tree (v1 removed)
const oldJs = path.join(root, 'js');
if (fs.existsSync(oldJs)) {
  fail('obsolete js/ directory still exists — remove it (use src/legacy/ only)');
}

// 3. No root sw.js (vite-plugin-pwa generates dist/sw.js)
if (fs.existsSync(path.join(root, 'sw.js'))) {
  fail('obsolete root sw.js still exists');
}

// 4. 运行时入口 (src/app/runtime.ts) imports all legacy modules
//
// 历史: 这串 import 原本在 src/main.ts。为了把首帧成本从入口 chunk 里移出，
// legacy 初始化序列整体搬到了 src/app/runtime.ts（由 main.ts 动态 import）。
// 断言目标随之改为 runtime.ts —— 它才是"legacy 全部装进来"的那个文件。
const runtimeTs = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');
const mainTs = fs.readFileSync(path.join(root, 'src/main.ts'), 'utf8');
for (const f of LEGACY_FILES) {
  if (!runtimeTs.includes(`../legacy/${f}`)) {
    fail(`src/app/runtime.ts missing import for legacy/${f}`);
  }
}
// 已迁移模块必须在 runtime.ts 里被导入，并挂回 window（legacy 调用方按全局访问）。
// 导入路径由迁移目标位置推导（不写死 ../data/）—— homing 迁到了 src/engine/。
for (const m of MIGRATED_MODULES) {
  const relFromApp = path.relative(path.join(root, 'src', 'app'), m.to)
    .replace(/\\/g, '/')
    .replace(/\.ts$/, '');
  const spec = relFromApp.startsWith('.') ? relFromApp : './' + relFromApp;
  if (!runtimeTs.includes(`'${spec}'`)) {
    fail(`src/app/runtime.ts missing import of ${spec} (${m.from} 已迁移)`);
  }
  if (!runtimeTs.includes(m.globalName)) {
    fail(`src/app/runtime.ts 未把 ${m.globalName} 挂回 window（legacy 调用方会拿到 undefined）`);
  }
}
// main.ts 必须保留到 runtime 的动态 import，否则游戏体永远不会加载
if (!mainTs.includes(`import('./app/runtime')`)) fail('src/main.ts missing dynamic import of ./app/runtime');
if (!runtimeTs.includes('initSeasonPass')) fail('src/app/runtime.ts missing initSeasonPass');
if (!runtimeTs.includes('bootstrapEngine')) fail('src/app/runtime.ts missing bootstrapEngine');
// 顺序契约：config 必须排在所有其它 legacy 之前（它设置 window.GAME_CONFIG）
const cfgIdx = runtimeTs.indexOf(`../legacy/config.js`);
const coreIdx = runtimeTs.indexOf(`../legacy/core.js`);
if (cfgIdx < 0 || coreIdx < 0) fail('runtime.ts 缺少 config.js 或 core.js');
else if (cfgIdx > coreIdx) fail('runtime.ts 中 config.js 必须排在 core.js 之前（GAME_CONFIG 初始化顺序）');
else ok('runtime.ts 中 config.js 先于 core.js（初始化顺序正确）');
ok('runtime.ts imports complete');

// 5. Season pass hook in legacy main
const legacyMain = fs.readFileSync(path.join(root, 'src/legacy/main.js'), 'utf8');
if (!legacyMain.includes('SeasonPassManager.onRunComplete')) {
  fail('src/legacy/main.js missing SeasonPassManager.onRunComplete hook');
} else {
  ok('season pass settlement hook present');
}

// 6. index.html DOM ids
const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
for (const id of REQUIRED_DOM_IDS) {
  if (!indexHtml.includes(`id="${id}"`)) {
    fail(`index.html missing #${id}`);
  }
}
if (!indexHtml.includes('src/main.ts')) fail('index.html missing Vite entry script');
ok('index.html required DOM ids present');

// 7. public assets
for (const f of ['manifest.json', 'icon.svg', '_headers']) {
  if (!fs.existsSync(path.join(root, 'public', f))) {
    fail(`missing public/${f}`);
  }
}
ok('public PWA assets present');

// 8. UIManager ui-overlay helper
const uiJs = fs.readFileSync(path.join(root, 'src/legacy/ui.js'), 'utf8');
if (!uiJs.includes('_getUiOverlay')) {
  fail('ui.js missing _getUiOverlay helper');
} else {
  ok('ui-overlay helper present');
}

console.log(errors ? `\n${errors} verification error(s)` : '\nMigration verification passed');
process.exit(errors ? 1 : 0);
