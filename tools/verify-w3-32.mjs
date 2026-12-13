/**
 * W3-32 verification script.
 *
 * Asserts the 10 named enemies added in mass-content-ext.ts (ext_nen_*):
 *   - exactly 10 enemies, each with a unique Chinese name (no collisions with
 *     existing ENEMIES in config.js)
 *   - every `ai` has a real behavioral branch in enemies.js `switch (this.ai)`
 *   - every `movementPattern` has a real branch in enemies.js
 *     `switch (this.movementPattern)`
 *   - every enemy is registered in WAVES.enemyPool with { weight, minWave }
 *   - every enemy carries the full stat set (hp/damage/speed/score/xp/size/
 *     color/fireRate/bulletSpeed/bulletDamage/bulletColor/dropRate)
 *
 * Run: node tools/verify-w3-32.mjs
 * Exit code 0 = all checks green.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const extSrc = readFileSync(join(root, 'src', 'engine', 'mass-content-ext.ts'), 'utf8');
const enemiesSrc = readFileSync(join(root, 'src', 'legacy', 'enemies.js'), 'utf8');
const configSrc = readFileSync(join(root, 'src', 'data', 'game-config.ts'), 'utf8');

const failures = [];
function check(name, cond, detail) {
  if (cond) console.log(`  PASS  ${name}`);
  else { failures.push(name); console.log(`  FAIL  ${name}  ${detail || ''}`); }
}

// ---------- Extract NAMED_ENEMIES block from mass-content-ext ----------
const namedMatch = extSrc.match(/const NAMED_ENEMIES:[\s\S]*?= \[([\s\S]*?)\n  \];/);
if (!namedMatch) {
  console.log('  FAIL  NAMED_ENEMIES block not found in mass-content-ext.ts');
  process.exit(1);
}
const block = namedMatch[1];
const entries = block.split(/\n\s*\/\/\s|(?=\n\s*\{)/).filter((s) => s.trim().startsWith('{'));
const enemies = [];
let buf = '';
for (const chunk of block.split('\n')) {
  if (chunk.trim().startsWith('{')) buf = chunk;
  else buf += '\n' + chunk;
  if (buf.trim().endsWith('},') || buf.trim().endsWith('},')) {
    // naive brace counter to find complete objects
    let depth = 0;
    for (const c of buf) { if (c === '{') depth++; if (c === '}') depth--; }
    if (depth === 0) {
      const id = buf.match(/id:\s*'([^']+)'/);
      const name = buf.match(/name:\s*'([^']+)'/);
      const ai = buf.match(/ai:\s*'([^']+)'/);
      const mov = buf.match(/movementPattern:\s*'([^']+)'/);
      if (id && name && ai && mov) {
        enemies.push({ id: id[1], name: name[1], ai: ai[1], mov: mov[1], raw: buf });
      }
      buf = '';
    }
  }
}
console.log(`[ext] extracted NAMED_ENEMIES: ${enemies.length}`);
for (const e of enemies) console.log(`  ${e.id}  ${e.name}  ai=${e.ai}  movement=${e.mov}`);

// ---------- 1. Exactly 10, unique ids/names ----------
check('exactly 10 named enemies', enemies.length === 10, `got ${enemies.length}`);
const ids = enemies.map((e) => e.id);
const names = enemies.map((e) => e.name);
check('ids unique', new Set(ids).size === ids.length);
check('names unique', new Set(names).size === names.length);

// ---------- 2. No name collisions with existing ENEMIES in config.js ----------
const configStart = configSrc.lastIndexOf('ENEMIES:');
const configObj = configSrc.indexOf('{', configStart);
let depth = 0, inStr = false, configEnd = -1;
for (let j = configObj; j < configSrc.length; j++) {
  const c = configSrc[j];
  if (inStr) { if (c === '\\') { j++; continue; } if (c === '"') inStr = false; continue; }
  if (c === '"') { inStr = true; continue; }
  if (c === '{') depth++;
  if (c === '}') { depth--; if (depth === 0) { configEnd = j; break; } }
}
const configEnemies = configSrc.slice(configObj, configEnd + 1);
const existingNames = [...configEnemies.matchAll(/name:\s*'([^']+)'/g)].map((m) => m[1]);
const collisions = names.filter((n) => existingNames.includes(n));
check('no name collision with existing ENEMIES', collisions.length === 0, `collide: ${collisions.join(', ')}`);

// ---------- 3. AI / movement branches exist in enemies.js ----------
function regionCases(src, startMark, endMark) {
  const start = src.indexOf(startMark);
  const end = src.indexOf(endMark, start);
  if (start < 0 || end < 0) return [];
  return [...src.slice(start, end).matchAll(/case '([^']+)':/g)].map((x) => x[1]);
}
const aiCases = new Set(regionCases(enemiesSrc, 'switch (this.ai)', '_applyMovementPattern('));
const movCases = new Set(regionCases(enemiesSrc, 'switch (this.movementPattern)', '_applyAIBehavior('));

function caseBodyLines(src, regionStart, regionEnd, label) {
  const start = src.indexOf(regionStart);
  const end = src.indexOf(regionEnd, start);
  const region = src.slice(start, end);
  const m = region.match(new RegExp(`case '${label}':([\\s\\S]*?)(?=\\n\\s*case |\\n\\s*})`));
  if (!m) return 0;
  return m[1].trim().split('\n').length;
}

const missingAI = enemies.filter((e) => !aiCases.has(e.ai));
const missingMov = enemies.filter((e) => !movCases.has(e.mov));
check('all 10 ais have a case in enemies.js', missingAI.length === 0, `missing: ${missingAI.map((e) => e.ai).join(', ')}`);
check('all 10 movements have a case in enemies.js', missingMov.length === 0, `missing: ${missingMov.map((e) => e.mov).join(', ')}`);

for (const e of enemies) {
  const aiLines = caseBodyLines(enemiesSrc, 'switch (this.ai)', '_applyMovementPattern(', e.ai);
  check(`ai '${e.ai}' (${e.name}) body implemented (${aiLines} lines)`, aiLines > 2, `body=${aiLines}`);
  const movLines = caseBodyLines(enemiesSrc, 'switch (this.movementPattern)', '_applyAIBehavior(', e.mov);
  check(`movement '${e.mov}' (${e.name}) body implemented (${movLines} lines)`, movLines > 2, `body=${movLines}`);
}

// ---------- 4. enemyPool registration ----------
// Registration happens in a single loop over NAMED_ENEMIES:
//   for (const e of NAMED_ENEMIES) {
//     ...
//     cfg.WAVES.enemyPool[id] = { weight, minWave };
//   }
const poolLoop = /for \(const e of NAMED_ENEMIES\)[\s\S]*?cfg\.WAVES\.enemyPool\[id\] = \{ weight, minWave \};/;
check('pool loop registers enemyPool[id] = { weight, minWave }', poolLoop.test(extSrc));
const REQUIRED_STATS = ['hp', 'damage', 'speed', 'score', 'xp', 'size', 'color', 'fireRate', 'bulletSpeed', 'bulletDamage', 'bulletColor', 'dropRate'];
for (const e of enemies) {
  const w = e.raw.match(/weight:\s*(\d+)/);
  const mw = e.raw.match(/minWave:\s*(\d+)/);
  check(`enemyPool weight/minWave defined for ${e.id}`, !!w && !!mw, w && mw ? `weight=${w[1]} minWave=${mw[1]}` : 'missing');
  if (w) check(`enemyPool weight valid for ${e.id}`, Number(w[1]) > 0);
  if (mw) check(`enemyPool minWave valid for ${e.id}`, Number(mw[1]) >= 1);
  const missingStats = REQUIRED_STATS.filter((s) => !new RegExp(`${s}:`).test(e.raw));
  check(`stats complete for ${e.name} (${e.id})`, missingStats.length === 0, `missing: ${missingStats.join(', ')}`);
}

console.log('\n=======================================');
if (failures.length) {
  console.log(`RESULT: ${failures.length} FAILED — ${failures.join(', ')}`);
  process.exit(1);
}
console.log('RESULT: ALL CHECKS PASSED');
