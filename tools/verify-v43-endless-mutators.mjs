import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from 'esbuild';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. Runtime bundle & behavior verification of ENDLESS_MUTATORS & resolveEndlessMutator
const res = await build({
  entryPoints: [path.join(root, 'src/data/anomalies.ts')],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
});
const code = res.outputFiles[0].text;
const mod = { exports: {} };
vm.runInNewContext(code, { module: mod, exports: mod.exports });

const { ENDLESS_MUTATORS, resolveEndlessMutator } = mod.exports;
assert.ok(Array.isArray(ENDLESS_MUTATORS), 'ENDLESS_MUTATORS must be an array');
assert.equal(ENDLESS_MUTATORS.length, 4, 'ENDLESS_MUTATORS must have 4 mutators');
const ids = new Set(ENDLESS_MUTATORS.map((m) => m.id));
assert.equal(ids.size, 4, 'ENDLESS_MUTATORS ids must be unique');
for (const m of ENDLESS_MUTATORS) {
  assert.ok(m.name && m.icon && m.color && m.effectText, `mutator ${m.id} missing metadata`);
  assert.equal(typeof m.shatterBonus, 'number', `mutator ${m.id} missing shatterBonus`);
  assert.equal(typeof m.armorPenBonus, 'number', `mutator ${m.id} missing armorPenBonus`);
  assert.equal(typeof m.bossDamageBonus, 'number', `mutator ${m.id} missing bossDamageBonus`);
  assert.equal(typeof m.skillCooldownMult, 'number', `mutator ${m.id} missing skillCooldownMult`);
  assert.equal(typeof m.scoreMult, 'number', `mutator ${m.id} missing scoreMult`);
}

assert.equal(resolveEndlessMutator(1, false), null, 'standard wave 1 should have no mutator');
assert.equal(resolveEndlessMutator(19, false), null, 'standard wave 19 should have no mutator');
const std20 = resolveEndlessMutator(20, false);
assert.ok(std20 && std20.id, 'standard wave 20 should activate a mutator');

assert.equal(resolveEndlessMutator(9, true), null, 'endless wave 9 should have no mutator');
const end10 = resolveEndlessMutator(10, true);
const end14 = resolveEndlessMutator(14, true);
const end15 = resolveEndlessMutator(15, true);
assert.ok(end10 && end15, 'endless wave 10 and 15 should activate mutators');
assert.equal(end10.id, end14.id, 'mutator should stay stable within 5-wave block');
assert.notEqual(end10.id, end15.id, 'mutator should rotate every 5 waves');

// 2. bootstrap.ts exports
const bootSrc = read('src/engine/bootstrap.ts');
assert.match(bootSrc, /ENDLESS_MUTATORS/, 'bootstrap.ts must expose ENDLESS_MUTATORS');
assert.match(bootSrc, /resolveEndlessMutator/, 'bootstrap.ts must expose resolveEndlessMutator');

// 3. main.js wiring
const mainSrc = read('src/legacy/main.js');
assert.match(mainSrc, /resolveEndlessMutator/, 'main.js must call resolveEndlessMutator');
assert.match(mainSrc, /window\._activeMutator\s*=\s*_mut/, 'main.js must assign window._activeMutator');
assert.match(mainSrc, /异变词缀激活/, 'main.js must announce mutator activation');
assert.match(mainSrc, /shatterBonus/, 'main.js must apply mutator shatterBonus');
assert.match(mainSrc, /armorPenBonus/, 'main.js must apply mutator armorPenBonus');
assert.match(mainSrc, /bossDamageBonus/, 'main.js must apply mutator bossDamageBonus');

// 4. skills.js StatusEngine routing for shock & blind
const skillsSrc = read('src/legacy/skills.js');
assert.match(skillsSrc, /StatusEngine\.applyShock/, 'skills.js must route shock through StatusEngine.applyShock');
assert.match(skillsSrc, /StatusEngine\.applyBlind/, 'skills.js must route blind through StatusEngine.applyBlind');

// 5. ui.js rich character description & mutator HUD/overview display
const uiSrc = read('src/legacy/ui.js');
assert.match(uiSrc, /desc\.innerHTML\s*=\s*this\._formatRichDesc\(char\.description\)/, 'ui.js must highlight character descriptions');
assert.match(uiSrc, /var mut = window\._activeMutator;[\s\S]*parts\.push\(mut\.icon \+ mut\.name\)/, 'ui.js must show mutator in HUD tactical strip');
assert.match(uiSrc, /<span>星域异变<\/span>/, 'ui.js must show mutator in tactical overview card');

console.log('verify-v43-endless-mutators: OK (4 mutators, rotation verified, bootstrap/main/skills/ui wired)');
