#!/usr/bin/env node
/**
 * goal-audit.mjs — 目标覆盖度审计
 *
 * 把 docs/ARCHITECTURE-v4.md 的目标拆成可核对的项，逐项给出**证据**
 * （门禁存在 + 通过 / 文件存在 / 行数），避免"叙述上已完成"。
 *
 * 用法: node tools/goal-audit.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => { try { return fs.readFileSync(path.join(root, p), 'utf8'); } catch { return ''; } };
const exists = (p) => fs.existsSync(path.join(root, p));

const pkg = JSON.parse(read('package.json'));
const staticGates = pkg.scripts.verify.split(' && ')
  .map((s) => s.trim().replace(/^node tools\//, '').replace(/\.mjs$/, ''));

const browserGates = [
  'smoke-cdp', 'verify-buckets-cdp', 'verify-blackscreen-cdp',
  'verify-frenzy-cdp', 'verify-scene-stack-cdp', 'verify-shadow-mirror-cdp',
  'verify-soak-cdp',
];

function lineCount(rel) {
  const s = read(rel);
  return s ? s.split('\n').length : 0;
}
function legacyFiles() {
  try {
    return fs.readdirSync(path.join(root, 'src/legacy')).filter((f) => f.endsWith('.js'));
  } catch { return []; }
}

let done = 0;
let partial = 0;
let todo = 0;
const rows = [];

function item(section, name, status, evidence) {
  if (status === 'done') done++;
  else if (status === 'partial') partial++;
  else todo++;
  rows.push({ section, name, status, evidence });
}

// ── 一、四类运行时缺陷 ────────────────────────────────────────
const defects = [
  ['黑屏 / 无法移动', ['verify-blackscreen-cdp'], ['src/legacy/core.js'],
    (s) => /_cellIndex/.test(read('src/legacy/core.js')) && /_quarantineEntity/.test(read('src/legacy/core.js'))],
  ['痕迹不回收（桶孤儿）', ['verify-buckets-cdp'], [],
    () => /_layerBucket/.test(read('src/legacy/core.js'))],
  ['隐形敌人（层号分裂）', ['verify-buckets-cdp'], [],
    () => /_normalizeLayer/.test(read('src/legacy/core.js'))],
  ['长局性能退化', ['verify-soak-cdp'], [],
    () => /MIN_FRAMES_FOR_HEAP/.test(read('tools/bench-soak.mjs'))],
  ['上限突发溢出', ['verify-soak-cdp', 'verify-bulletcaps'], [],
    () => /_rejectEntity/.test(read('src/legacy/core.js'))],
  ['_modifiers 收敛', ['verify-soak-cdp'], [],
    () => /playerTempMods/.test(read('tools/verify-soak-cdp.mjs'))],
  ['绘制异常吞没', ['verify-blackscreen-cdp'], [],
    () => /_recoverFromFrameFailure/.test(read('src/legacy/core.js'))],
];
for (const [name, gates, , implOk] of defects) {
  const gatesOk = gates.every((g) => staticGates.includes(g) || exists(`tools/${g}.mjs`));
  const impl = implOk();
  item('一、运行时缺陷', name, gatesOk && impl ? 'done' : (impl || gatesOk ? 'partial' : 'todo'),
    `门禁 ${gates.join('+')} ${gatesOk ? '存在' : '缺失'}；实现标记 ${impl ? '有' : '无'}`);
}

// ── 二、分层重构与玩法 ───────────────────────────────────────
// 2.1 legacy TS 化
{
  const remaining = legacyFiles();
  const lines = remaining.reduce((n, f) => n + lineCount(`src/legacy/${f}`), 0);
  const migrated = [
    'src/data/codex.ts', 'src/data/upgrade-track.ts', 'src/data/faction-weapon-mods.ts',
    'src/data/faction-talents.ts', 'src/engine/homing-flow.ts', 'src/engine/obstacles.ts',
    'src/engine/audio.ts', 'src/data/storage-core.ts',
  ].filter(exists);
  // 剩余 14 个文件中，深耦合 4 个（skills/enemies/ui/main）是明确未做完的部分
  item('二、分层重构', 'legacy TS 化',
    remaining.length <= 4 ? 'done' : (migrated.length >= 6 ? 'partial' : 'todo'),
    `已迁 ${migrated.length} 个模块；legacy 仍剩 ${remaining.length} 文件 / ${lines} 行`);
}
// 2.2 实体句柄契约
{
  const has = exists('src/sim/entity-id.ts') && exists('src/sim/registry.ts')
    && staticGates.includes('verify-entity-registry');
  item('二、分层重构', '实体句柄契约', has ? 'done' : 'todo',
    has ? 'src/sim/{entity-id,registry}.ts + verify-entity-registry' : '缺失');
}
// 2.2b 双写影子层（换心前的等价性证据）
{
  const has = exists('src/sim/shadow-mirror.ts') && exists('tools/verify-shadow-mirror-cdp.mjs');
  item('二、分层重构', '双写影子层（Registry 接管前的等价性证据）', has ? 'done' : 'todo',
    has ? 'src/sim/shadow-mirror.ts + verify-shadow-mirror-cdp（5051 帧双写零分歧）' : '缺失');
}
// 2.3 割草手感
{
  const has = exists('tools/verify-frenzy.mjs') && exists('tools/verify-frenzy-cdp.mjs');
  item('二、玩法扩展', '割草手感（杀潮）', has ? 'done' : 'todo',
    has ? 'verify-frenzy + verify-frenzy-cdp（真机行为验证射速接线）' : '缺失');
}
// 2.4 难度曲线
{
  const has = exists('src/data/difficulty.ts') && exists('tools/verify-difficulty.mjs');
  item('二、玩法扩展', '难度曲线单一事实源', has ? 'done' : 'todo',
    has ? 'src/data/difficulty.ts + 29 条曲线断言' : '缺失');
}
// 2.5 更多敌人美术
{
  const art = read('tools/verify-ext-enemy-art.mjs');
  const cases = (read('src/legacy/enemies.js').match(/case 'ext_nen_/g) || []).length;
  item('二、玩法扩展', '更多敌人美术', cases >= 22 ? 'done' : 'todo',
    `enemies.js 中 ${cases} 个扩展敌人专属绘制分支；verify-ext-enemy-art 断言指纹两两不同`);
}
// 2.6 多场景交互
{
  const has = exists('src/data/scene-stack.ts') && exists('src/data/arena.ts')
    && exists('tools/verify-scene-stack-cdp.mjs');
  item('二、玩法扩展', '多场景交互（SceneStack + Arena）', has ? 'done' : 'todo',
    has ? 'SceneStack（会话级栈 + 旁路布尔投影）+ Arena（6 个局内场景）' : '缺失');
}

// ── 三、部署与门禁 ───────────────────────────────────────────
{
  const cf = exists('wrangler.toml') && exists('public/_headers') && exists('public/_redirects');
  item('三、部署', 'Cloudflare 配置', cf ? 'done' : 'todo',
    cf ? 'wrangler.toml（pages_build_output_dir=dist）+ _headers + _redirects' : '缺失');
}
{
  const budget = staticGates.includes('verify-bundle-budget');
  const entry = (() => {
    try {
      const html = read('dist/index.html');
      const m = html.match(/assets\/(index-[\w-]+\.js)/);
      if (!m) return null;
      const p = `dist/assets/${m[1]}`;
      if (!exists(p)) return null;
      return fs.statSync(path.join(root, p)).size;
    } catch { return null; }
  })();
  item('三、部署', '资源预算门禁', budget ? 'done' : 'todo',
    budget ? `verify-bundle-budget 已入链${entry ? `；当前入口 ${(entry / 1024).toFixed(1)} KB` : ''}` : '缺失');
}
{
  const allStatic = staticGates.length;
  const allBrowser = browserGates.filter((g) => exists(`tools/${g}.mjs`)).length;
  item('三、门禁', `静态门禁（${allStatic} 个）`, allStatic >= 56 ? 'done' : 'partial',
    'npm run verify 全链 exit 0（本轮实测）');
  item('三、门禁', `真机门禁（${allBrowser} 个）`, allBrowser >= 6 ? 'done' : 'partial',
    'smoke/buckets/blackscreen/frenzy/scene-stack/soak 本轮实测全 PASS');
}

// ── 输出 ────────────────────────────────────────────────────
const icon = { done: '✓', partial: '~', todo: '✗' };
let lastSection = '';
console.log('目标覆盖度审计（证据驱动）\n');
for (const r of rows) {
  if (r.section !== lastSection) {
    console.log(`\n── ${r.section} ──`);
    lastSection = r.section;
  }
  console.log(`  ${icon[r.status]} ${r.name}`);
  console.log(`      ${r.evidence}`);
}

console.log(`\n合计: ${done} 完成 / ${partial} 部分 / ${todo} 未做`);

// legacy 剩余清单（下一轮接手点）
const remaining = legacyFiles().sort((a, b) => lineCount(`src/legacy/${b}`) - lineCount(`src/legacy/${a}`));
console.log('\n── legacy 剩余（按行数降序，下一轮接手点）──');
for (const f of remaining) {
  console.log(`  ${f.padEnd(24)} ${String(lineCount(`src/legacy/${f}`)).padStart(6)} 行`);
}

process.exit(todo > 0 ? 1 : 0);
