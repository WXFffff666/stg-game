/**
 * W2-27 verification script.
 *
 * Guarantees every AI listed in mass-content-ext.ts ENEMY_AIS and every
 * movement listed in MOVEMENTS has a real behavioral branch in enemies.js:
 *   - `switch (this.ai)` must contain a `case '<ai>':` with a body > 2 lines
 *   - `switch (this.movementPattern)` must contain a `case '<movement>':` with a body > 2 lines
 *
 * Also verifies the specific fixes for 'sniper' (stationary sniper: dive to
 * targetY, hold, aim at player, windup then fire) and 'figure8' (Lissajous 2:1
 * figure-8 pattern while descending).
 *
 * Run: node tools/verify-w2-27.mjs
 * Exit code 0 = all checks green.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const enemiesSrc = readFileSync(join(root, 'src', 'legacy', 'enemies.js'), 'utf8');
const extSrc = readFileSync(join(root, 'src', 'engine', 'mass-content-ext.ts'), 'utf8');

const failures = [];
function check(name, cond, detail) {
  if (cond) console.log(`  PASS  ${name}`);
  else { failures.push(name); console.log(`  FAIL  ${name}  ${detail || ''}`); }
}

// ---------- Extract declared AI / movement lists from mass-content-ext ----------
function extractArray(body, name) {
  const re = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\] as const;`);
  const m = body.match(re);
  if (!m) return [];
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}
const ENEMY_AIS = extractArray(extSrc, 'ENEMY_AIS');
const MOVEMENTS = extractArray(extSrc, 'MOVEMENTS');
console.log(`[ext] declared ENEMY_AIS (${ENEMY_AIS.length}): ${ENEMY_AIS.join(', ')}`);
console.log(`[ext] declared MOVEMENTS (${MOVEMENTS.length}): ${MOVEMENTS.join(', ')}`);

// ---------- Extract case labels from enemies.js switch regions ----------
function regionCases(src, startMark, endMark) {
  const start = src.indexOf(startMark);
  const end = src.indexOf(endMark, start);
  if (start < 0 || end < 0) return [];
  return [...src.slice(start, end).matchAll(/case '([^']+)':/g)].map((x) => x[1]);
}
const aiCases = new Set(regionCases(enemiesSrc, 'switch (this.ai)', '_applyMovementPattern('));
const movCases = new Set(regionCases(enemiesSrc, 'switch (this.movementPattern)', '_applyAIBehavior('));
console.log(`[enemies] AI cases (${aiCases.size}): ${[...aiCases].join(', ')}`);
console.log(`[enemies] movement cases (${movCases.size}): ${[...movCases].join(', ')}`);

// ---------- 1. No missing branches ----------
const missingAI = ENEMY_AIS.filter((a) => !aiCases.has(a));
const missingMov = MOVEMENTS.filter((m) => !movCases.has(m));
check('every ENEMY_AIS has an ai case', missingAI.length === 0, `missing: ${missingAI.join(', ')}`);
check('every MOVEMENTS has a movement case', missingMov.length === 0, `missing: ${missingMov.join(', ')}`);

// ---------- 2. Each present case has a real body (> 2 lines) ----------
function caseBodyLines(src, regionStart, regionEnd, label) {
  const start = src.indexOf(regionStart);
  const end = src.indexOf(regionEnd, start);
  const region = src.slice(start, end);
  const m = region.match(new RegExp(`case '${label}':([\\s\\S]*?)(?=\\n\\s*case |\\n\\s*})`));
  if (!m) return 0;
  return m[1].trim().split('\n').length;
}
for (const a of ENEMY_AIS) {
  const n = caseBodyLines(enemiesSrc, 'switch (this.ai)', '_applyMovementPattern(', a);
  check(`ai '${a}' case body has real implementation (${n} lines)`, n > 2, `body=${n} lines`);
}
for (const m of MOVEMENTS) {
  const n = caseBodyLines(enemiesSrc, 'switch (this.movementPattern)', '_applyAIBehavior(', m);
  check(`movement '${m}' case body has real implementation (${n} lines)`, n > 2, `body=${n} lines`);
}

// ---------- 3. Specific W2-27 behaviors ----------
check("ai 'sniper' references targetY (stationary hold)", /case 'sniper':[\s\S]{0,1200}targetY/.test(enemiesSrc));
check("ai 'sniper' tracks player (aim at player)", /case 'sniper':[\s\S]{0,1600}player\.x/.test(enemiesSrc));
check("ai 'sniper' has a windup (前摇) before firing", /case 'sniper':[\s\S]{0,1600}_sniperCharge/.test(enemiesSrc));
check("movement 'figure8' uses Lissajous 2:1 math (sin + sin*2)", /case 'figure8':[\s\S]{0,600}Math\.sin\([\s\S]{0,300}Math\.sin\([^)]*\* 2\)/.test(enemiesSrc));

console.log('\n=======================================');
if (failures.length) {
  console.log(`RESULT: ${failures.length} FAILED — ${failures.join(', ')}`);
  process.exit(1);
}
console.log('RESULT: ALL CHECKS PASSED');
