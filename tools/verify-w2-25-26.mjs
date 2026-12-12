/**
 * W2-25 / W2-26 verification script.
 *
 * Checks:
 *  1. config.js source: ACHIEVEMENTS / CHARACTERS / ELITE_AFFIXES / BOSSES each occur exactly once;
 *     FACTIONS.crystal occurs exactly once (and is the "晶能流" definition).
 *  2. skills.js source: FACTION_SYSTEM crystal / dream keys each occur exactly once.
 *  3. Loaded GAME_CONFIG runtime values: CHARACTERS has fortress (not ironWall),
 *     ACHIEVEMENTS[0] is 'firstKill', ELITE_AFFIXES has split/harden (not splitter/hardened),
 *     BOSSES has boss_tank, META_SHOP has iceShard (no iceCrystal) pointing at an existing weapon.
 *  4. UpgradeTrack._checkMilestone resolves a real display name for typed calls
 *     ('weapons' / 'skills'), i.e. the milestone toast shows the weapon/skill name,
 *     not the raw id.
 *
 * Run: node tools/verify-w2-25-26.mjs
 * Exit code 0 = all checks green.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const src = join(root, 'src', 'legacy');

const failures = [];
function check(name, cond, detail) {
  if (cond) console.log(`  PASS  ${name}`);
  else { failures.push(name); console.log(`  FAIL  ${name}  ${detail || ''}`); }
}

// ---------- 1/2. Source-level uniqueness ----------
const configSrc = readFileSync(join(src, 'config.js'), 'utf8');
const skillsSrc = readFileSync(join(src, 'skills.js'), 'utf8');

function count(text, re) { return (text.match(re) || []).length; }

console.log('[source] config.js top-level duplicate keys');
for (const key of ['ACHIEVEMENTS', 'CHARACTERS', 'ELITE_AFFIXES', 'BOSSES']) {
  check(`config.js '${key}' appears exactly once`, count(configSrc, new RegExp(`^  ${key}:`, 'm')) === 1);
}
check("config.js 'FACTIONS.crystal' appears exactly once", count(configSrc, /^    crystal: \{/m) === 1);
check("config.js FACTIONS.crystal is '晶能流' (later definition kept)",
  configSrc.match(/^    crystal: \{[\s\S]*?name: '([^']+)'/m)?.[1] === '💎 晶能流');

console.log('[source] skills.js FACTION_SYSTEM duplicate keys');
check("skills.js 'crystal' key appears exactly once", count(skillsSrc, /^  crystal: \{/m) === 1);
check("skills.js 'dream' key appears exactly once", count(skillsSrc, /^  dream: \{/m) === 1);

console.log('[source] no old id references survive');
const eliteAffixBlock = configSrc.match(/  ELITE_AFFIXES: \{([\s\S]*?)\n  \},/)?.[1] || '';
for (const oldId of ['ach_first_blood', 'ironWall', 'iceCrystal', 'splitter', 'hardened']) {
  check(`no ELITE_AFFIXES/ACHIEVEMENTS/CHARACTERS/META_SHOP ref to '${oldId}'`, !new RegExp(oldId).test(eliteAffixBlock));
}
check('no ach_first_blood/ironWall/iceCrystal in config.js', !/ach_first_blood|ironWall|iceCrystal/.test(configSrc));
// cy_*/dm_* were the OLD FACTION_SYSTEM exclusive-skill ids — they must be gone from skills.js;
// their standalone skill definitions may remain in config.js SKILLS pool (out of scope).
for (const oldId of ['cy_shatter', 'cy_refract', 'cy_prism', 'dm_sleep', 'dm_nightmare', 'dm_illusion']) {
  check(`skills.js no old FACTION_SYSTEM skill ref '${oldId}'`, !new RegExp(oldId).test(skillsSrc));
}

// ---------- 3. Runtime GAME_CONFIG ----------
const sandbox = { console };
sandbox.window = sandbox;
runInContext(configSrc, createContext(sandbox));
const GAME_CONFIG = sandbox.GAME_CONFIG;

console.log('[runtime] GAME_CONFIG');
check('CHARACTERS has fortress', !!(GAME_CONFIG.CHARACTERS && GAME_CONFIG.CHARACTERS.fortress));
check('CHARACTERS no ironWall', !(GAME_CONFIG.CHARACTERS && GAME_CONFIG.CHARACTERS.ironWall));
check('ACHIEVEMENTS[0].id === firstKill', Array.isArray(GAME_CONFIG.ACHIEVEMENTS) && GAME_CONFIG.ACHIEVEMENTS[0].id === 'firstKill');
check('ELITE_AFFIXES has split/harden', !!(GAME_CONFIG.ELITE_AFFIXES?.split) && !!(GAME_CONFIG.ELITE_AFFIXES?.harden));
check('ELITE_AFFIXES no splitter/hardened', !GAME_CONFIG.ELITE_AFFIXES?.splitter && !GAME_CONFIG.ELITE_AFFIXES?.hardened);
check('BOSSES has boss_tank', !!(GAME_CONFIG.BOSSES && GAME_CONFIG.BOSSES.boss_tank));
check('FACTIONS.crystal name is 晶能流', GAME_CONFIG.FACTIONS?.crystal?.name === '💎 晶能流');

const metaWeapon = GAME_CONFIG.META_SHOP?.weapons;
check('META_SHOP has iceShard', !!(metaWeapon && metaWeapon.iceShard));
check('META_SHOP no iceCrystal', !metaWeapon || !metaWeapon.iceCrystal);
check('META_SHOP iceShard.weaponId exists in WEAPONS', !!(metaWeapon?.iceShard && GAME_CONFIG.WEAPONS?.[metaWeapon.iceShard.weaponId]));
// Every META_SHOP weapon must reference an existing WEAPONS entry
const badRefs = Object.values(metaWeapon || {}).filter((w) => w && w.weaponId && !GAME_CONFIG.WEAPONS?.[w.weaponId]);
check('every META_SHOP weapon references an existing weapon', badRefs.length === 0, `broken: ${badRefs.map((w) => w.id).join(',')}`);

// ---------- 4. UpgradeTrack milestone name resolution ----------
//
// v3.1.1: upgrade-track 已从 legacy/upgrade-track.js 迁到 src/data/upgrade-track.ts。
// 这里改为用真实 TS 编译器转译后装载 —— 与构建产物一致，且不再依赖 legacy 全局脚本形态。
const utTsPath = join(root, 'src/data/upgrade-track.ts');
const utBridgeTsPath = join(root, 'src/data/legacy-bridge.ts');
const utSrc = ts.transpileModule(
  readFileSync(utTsPath, 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }, fileName: 'upgrade-track.ts' },
).outputText;
// legacy-bridge 只有类型 + 一个 window 收窄函数，转译后极小
const bridgeSrc = ts.transpileModule(
  readFileSync(utBridgeTsPath, 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }, fileName: 'legacy-bridge.ts' },
).outputText;

const ut = { console, GAME_CONFIG };
ut.window = ut;
ut.ui = { showToast(msg) { ut._lastToast = msg; } };
ut.eventBus = { emit() {} };
// 迷你 CommonJS：先装 bridge，再装 upgrade-track（后者 require 前者）
const utModules = {};
function utRequire(id) {
  const key = id.replace(/^.*\//, '');
  if (utModules[key]) return utModules[key].exports;
  const mod = { exports: {} };
  utModules[key] = mod;
  const source = key === 'legacy-bridge.js' || key === 'legacy-bridge' ? bridgeSrc : utSrc;
  const fn = new Function('module', 'exports', 'require', 'window', 'console', 'GAME_CONFIG',
    source + '\n;return module.exports;');
  mod.exports = fn.call(ut, mod, mod.exports, utRequire, ut, console, GAME_CONFIG) || mod.exports;
  return mod.exports;
}
const { UpgradeTrack } = utRequire('./upgrade-track');

console.log('[runtime] UpgradeTrack._checkMilestone name resolution');
const weaponId = 'iceShard';
const weaponName = GAME_CONFIG.WEAPONS[weaponId].name;
UpgradeTrack._checkMilestone('weapons', weaponId, 3);
check(`weapon milestone shows real name '${weaponName}'`, (ut._lastToast || '').includes(weaponName));
check(`weapon milestone does not show raw id '${weaponId}'`, !(ut._lastToast || '').includes(weaponId));

const skillId = GAME_CONFIG.SKILLS[0].id;
const skillName = GAME_CONFIG.SKILLS[0].name;
UpgradeTrack._checkMilestone('skills', skillId, 5);
check(`skill milestone shows real name '${skillName}'`, (ut._lastToast || '').includes(skillName));
check(`skill milestone does not show raw id '${skillId}'`, !(ut._lastToast || '').includes(skillId));

UpgradeTrack._checkMilestone('factions', 'chaos', 8);
check('faction milestone labeled 流派', (ut._lastToast || '').includes('流派'));

console.log('\n=======================================');
if (failures.length) {
  console.log(`RESULT: ${failures.length} FAILED — ${failures.join(', ')}`);
  process.exit(1);
}
console.log('RESULT: ALL CHECKS PASSED');
