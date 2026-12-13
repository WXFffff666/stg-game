/**
 * Talent-tree performance & data fix verification (W4-38).
 *
 * Verifies:
 *   1. config.js declares exactly ONE `TALENTS: {` (the dead duplicate at
 *      ~line 2410 was removed; the live array-branches definition survives).
 *   2. ui.js renders the talent tree via per-branch cached DOM
 *      (`_buildTalentTree` once per branch) and only updates affected state
 *      on click (`_updateTalentTreeStates`), with no per-node innerHTML
 *      rebuild inside the build/update functions.
 *   3. main.css hover description is an absolutely-positioned tooltip that
 *      does not shift layout (no display:none->block flow shift).
 *
 * Run: node tools/verify-talent-tree.mjs
 * Exit code 0 = all checks green.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const configSrc = readFileSync(join(root, 'src', 'data', 'game-config.ts'), 'utf8');
const uiSrc = readFileSync(join(root, 'src', 'legacy', 'ui.js'), 'utf8');
const cssSrc = readFileSync(join(root, 'src', 'styles', 'main.css'), 'utf8');

const failures = [];
function check(name, cond, detail) {
  if (cond) console.log(`  PASS  ${name}`);
  else { failures.push(name); console.log(`  FAIL  ${name}  ${detail || ''}`); }
}

// ---------- 1. Only one TALENTS definition ----------
const talentDecls = [...configSrc.matchAll(/^\s*TALENTS\s*:\s*\{/gm)];
check(
  'config.js has exactly one TALENTS: { definition',
  talentDecls.length === 1,
  `found ${talentDecls.length} (lines: ${talentDecls.map((m) => configSrc.slice(0, m.index).split('\n').length).join(', ')})`
);

// Live definition must use an array `branches:` (the surviving one).
const liveIdx = configSrc.lastIndexOf('TALENTS:');
const liveBlock = configSrc.slice(liveIdx, liveIdx + 400);
check(
  'surviving TALENTS uses array branches (live definition)',
  /branches\s*:\s*\[/.test(liveBlock),
  'expected branches: [ ... ] after last TALENTS: {'
);

// ---------- 2. Incremental render (no per-click innerHTML rebuild) ----------
check(
  'ui.js has _buildTalentTree (cached per-branch DOM)',
  /_buildTalentTree\s*\(/.test(uiSrc)
);
check(
  'ui.js has _updateTalentTreeStates (incremental state refresh)',
  /_updateTalentTreeStates\s*\(/.test(uiSrc)
);

// The node click handler must call the incremental updater, not a full re-render.
check(
  'node click handler uses _updateTalentTreeStates (no full rebuild on click)',
  /self\._updateTalentTreeStates\(\);[\s\S]{0,120}self\._updateTalentPointsDisplay\(\);/.test(uiSrc)
);

// No innerHTML rebuild inside the build/update functions (only the branch
// swap in _renderTalentTree may clear the container, and only once per branch).
function functionBody(src, name) {
  // Match the method definition (signature directly followed by `{`),
  // not earlier call sites like `this._buildTalentTree(branchId);`.
  const start = src.search(new RegExp(`\\b${name}\\([^;]*?\\)\\s*\\{`));
  if (start < 0) return '';
  const open = src.indexOf('{', start);
  let depth = 0, i = open;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) break; }
  }
  return src.slice(open, i + 1);
}
const buildBody = functionBody(uiSrc, '_buildTalentTree');
const updateBody = functionBody(uiSrc, '_updateTalentTreeStates');
check(
  '_buildTalentTree has no innerHTML usage',
  !buildBody.includes('innerHTML'),
  'build should only create/append elements'
);
check(
  '_updateTalentTreeStates has no innerHTML usage',
  !updateBody.includes('innerHTML'),
  'state update should only touch class/style/textContent'
);

// ---------- 3. Hover description is an absolute tooltip ----------
const descBlock = cssSrc.match(/\.talent-node-desc\s*\{[\s\S]*?\}/);
check(
  '.talent-node-desc uses position: absolute (no layout shift on hover)',
  !!descBlock && /position\s*:\s*absolute/.test(descBlock[0]),
  'expected position: absolute in .talent-node-desc'
);
check(
  '.talent-node is positioned (anchor for tooltip/badges)',
  /\.talent-node\s*\{[\s\S]*?position\s*:\s*relative/.test(cssSrc)
);

// ---------- Summary ----------
console.log('');
if (failures.length === 0) {
  console.log('ALL CHECKS PASSED');
  process.exit(0);
} else {
  console.log(`${failures.length} CHECK(S) FAILED: ${failures.join(', ')}`);
  process.exit(1);
}
