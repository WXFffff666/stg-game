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
  'core.js',
  'enemies.js',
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
  { from: 'config.js', to: 'src/data/game-config.ts', globalName: 'GAME_CONFIG' },
  { from: 'bullets.js', to: 'src/engine/bullets.ts', globalName: 'BulletPatterns' },
  { from: 'weapons.js', to: 'src/engine/weapons.ts', globalName: 'WeaponManager' },
  { from: 'items.js', to: 'src/engine/items.ts', globalName: 'ItemSpawner' },
  { from: 'player.js', to: 'src/engine/player.ts', globalName: 'Player' },
  { from: 'pool-adapters.js', to: 'src/engine/pool-adapters.ts', globalName: 'registerLegacyPoolAdapters' },
  { from: 'secondary-factions.js', to: 'src/engine/secondary-factions.ts', globalName: 'SecondaryFactionSystem' },
  { from: 'faction-effects.js', to: 'src/engine/faction-effects.ts', globalName: 'FactionEffects' },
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
// 已迁移模块必须在**入口侧**被导入，并挂回 window（legacy 调用方按全局访问）。
//
// v3.1.19 起全局注入搬到了 src/app/globals.ts（它必须是 runtime 的第一个
// import，否则注入晚于 legacy 求值）。所以这两个文件**任一**包含即可 ——
// 硬编码只查 runtime.ts 会把正确接线判成失败。
{
  const globalsPath2 = path.join(root, 'src/app/globals.ts');
  const globalsTs = fs.existsSync(globalsPath2) ? fs.readFileSync(globalsPath2, 'utf8') : '';
  const wiring = runtimeTs + '\n' + globalsTs;

  for (const m of MIGRATED_MODULES) {
    const relFromApp = path.relative(path.join(root, 'src', 'app'), m.to)
      .replace(/\\/g, '/')
      .replace(/\.ts$/, '');
    const spec = relFromApp.startsWith('.') ? relFromApp : './' + relFromApp;
    if (!wiring.includes(`'${spec}'`)) {
      fail(`runtime.ts / globals.ts 均未导入 ${spec}（${m.from} 已迁移）`);
    }
    if (!wiring.includes(m.globalName)) {
      fail(`未把 ${m.globalName} 挂回 window（legacy 调用方会拿到 undefined）`);
    }
  }
}
// main.ts 必须保留到 runtime 的动态 import，否则游戏体永远不会加载
if (!mainTs.includes(`import('./app/runtime')`)) fail('src/main.ts missing dynamic import of ./app/runtime');
if (!runtimeTs.includes('initSeasonPass')) fail('src/app/runtime.ts missing initSeasonPass');
if (!runtimeTs.includes('bootstrapEngine')) fail('src/app/runtime.ts missing bootstrapEngine');
// 顺序契约：GAME_CONFIG 必须在所有 legacy 模块求值**之前**注入。
//
// v3.1.19 起 config 迁到 src/data/game-config.ts，注入点也搬到了
// src/app/globals.ts。ES 模块的 import 按**声明顺序**求值，所以只要
// `import './globals'` 是 runtime.ts 的第一个 import，注入就一定先执行。
//
// 这里断言这条不变量（它是"legacy 求值期读不到配置"的唯一防线）：
//   1 runtime.ts 有 import './globals'
//   2 它出现在第一个 legacy import 之前
//   3 globals.ts 里确实注入了 window.GAME_CONFIG
{
  const globalsIdx = runtimeTs.indexOf(`import './globals'`);
  const firstLegacyIdx = runtimeTs.search(/import\s+['"]\.\.\/legacy\//);

  if (globalsIdx < 0) {
    fail("runtime.ts 缺少 `import './globals'`（GAME_CONFIG 注入将晚于 legacy 求值）");
  } else if (firstLegacyIdx >= 0 && globalsIdx > firstLegacyIdx) {
    fail("runtime.ts 中 `import './globals'` 必须排在所有 legacy import 之前");
  } else {
    ok("runtime.ts 中 `import './globals'` 先于所有 legacy import（注入顺序正确）");
  }

  const globalsPath = path.join(root, 'src/app/globals.ts');
  const globalsTs = fs.existsSync(globalsPath) ? fs.readFileSync(globalsPath, 'utf8') : '';
  if (!globalsTs) {
    fail('src/app/globals.ts 不存在');
  } else if (!/w\.GAME_CONFIG\s*=\s*GAME_CONFIG/.test(globalsTs)) {
    fail('globals.ts 未注入 window.GAME_CONFIG');
  } else {
    ok('globals.ts 注入 window.GAME_CONFIG');
  }

  // globals 不得 import legacy（否则前功尽弃）
  if (/from\s+['"]\.\.\/legacy\//.test(globalsTs)) {
    fail('globals.ts 不得 import legacy 模块（会破坏注入顺序）');
  } else {
    ok('globals.ts 不 import legacy 模块');
  }
}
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
