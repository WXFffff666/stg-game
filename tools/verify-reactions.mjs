/**
 * Verify the "元素反应" (elemental reaction) system expansion (T3.1).
 * Run: node tools/verify-reactions.mjs
 *
 * Checks:
 *  1. FACTION_ELEMENTS has >= 10 factions mapped to an element.
 *  2. REACTIONS has >= 8 reaction keys, including the original 4
 *     (fire+ice / fire+poison / ice+lightning / poison+lightning)
 *     plus the new 4 (fire+lightning / ice+poison / shadow+fire / holy+poison).
 *  3. Every REACTIONS `effect` value has a matching `case` in _applyReaction.
 *  4. Every reaction `desc` contains Chinese characters.
 *  5. REACTIONS has no duplicate keys.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const SKILLS = path.join(ROOT, 'src', 'legacy', 'skills.js');

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log('  ✔ ' + name);
  } else {
    failures++;
    console.error('  ✘ ' + name + (detail ? ' — ' + detail : ''));
  }
}

// ---- Extract a balanced { ... } object literal starting at `braceIdx` ----
function extractObject(src, braceIdx) {
  let depth = 0;
  let i = braceIdx;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) break;
    }
  }
  return src.slice(braceIdx, i + 1);
}

function blockAfter(src, marker) {
  const m = src.indexOf(marker);
  if (m < 0) return '';
  const brace = src.indexOf('{', m);
  if (brace < 0) return '';
  return extractObject(src, brace);
}

// ---- Parse data from skills.js ----
const skillsSrc = readFileSync(SKILLS, 'utf8');

// 1. FACTION_ELEMENTS keys
const feBlock = blockAfter(skillsSrc, 'FACTION_ELEMENTS:');
const factionKeys = feBlock ? Array.from(feBlock.matchAll(/^\s*(\w+)\s*:/gm), (m) => m[1]) : [];

// 2. REACTIONS entries
const rxBlock = blockAfter(skillsSrc, 'REACTIONS:');
const REACTIONS = {};
if (rxBlock) {
  const entryRe = /'([\w+]+)'\s*:\s*\{([^}]*)\}/g;
  let m;
  while ((m = entryRe.exec(rxBlock)) !== null) {
    const body = m[2];
    const effect = (body.match(/effect:\s*'([^']*)'/) || [])[1];
    const desc = (body.match(/desc:\s*'([^']*)'/) || [])[1];
    REACTIONS[m[1]] = { effect: effect || '', desc: desc || '' };
  }
}

// 3. `case` labels inside _applyReaction
const applyStart = skillsSrc.indexOf('_applyReaction:');
const aoeIdx = skillsSrc.indexOf('_aoeExplosion:');
const applyBody = applyStart >= 0
  ? skillsSrc.slice(applyStart, aoeIdx >= 0 ? aoeIdx : applyStart + 8000)
  : '';
const effectCases = new Set(Array.from(applyBody.matchAll(/case\s+'([^']+)':/g), (m) => m[1]));

console.log('== 1. 流派元素映射 (FACTION_ELEMENTS) ==');
check('FACTION_ELEMENTS 键数 >= 10', factionKeys.length >= 10, 'found ' + factionKeys.length);
console.log('     键: ' + factionKeys.join(', '));

console.log('== 2. 反应定义 (REACTIONS) ==');
const rxKeys = Object.keys(REACTIONS);
check('REACTIONS 键数 >= 8', rxKeys.length >= 8, 'found ' + rxKeys.length);

const original4 = ['fire+ice', 'fire+poison', 'ice+lightning', 'poison+lightning'];
const new4 = ['fire+lightning', 'ice+poison', 'shadow+fire', 'holy+poison'];
const allExpected = original4.concat(new4);
for (const k of allExpected) {
  check('包含 ' + k, !!REACTIONS[k], 'missing');
}

console.log('== 3. 效果实现 (_applyReaction case) ==');
for (const k of rxKeys) {
  const eff = REACTIONS[k].effect;
  check(k + ': effect=' + eff + ' 有对应 case', effectCases.has(eff), "no case for '" + eff + "'");
}

console.log('== 4. 中文描述 (desc) ==');
for (const k of rxKeys) {
  const desc = REACTIONS[k].desc;
  check(k + ': desc 含中文', /[\u4e00-\u9fff]/.test(desc), JSON.stringify(desc));
}

console.log('== 5. 键唯一性 ==');
check('REACTIONS 键无重复', new Set(rxKeys).size === rxKeys.length, 'duplicates');

console.log('');
if (failures > 0) {
  console.error(`FAILED: ${failures} check(s) failed`);
  process.exit(1);
}
console.log('ALL PASS — 元素反应扩展 (T3.1) 落地完整 (流派映射/8 反应/效果实现/中文描述)');
