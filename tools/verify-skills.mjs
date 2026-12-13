/**
 * 技能配置完整性校验 (W5-48)
 * 断言:
 *   1. config.js SKILLS 数组 + mass-content-ext.ts effects 的 action 全部在 skills.js _applyEffect 有 case
 *   2. config.js SKILLS + mass-content-ext 的 stat op 全部 ∈ {set, add, multiply}
 *   3. FUSION_RECIPES(weapons + skills)的 result 均存在(武器=WEAPONS 配置/W.* 注册;技能=SKILLS id)
 * Usage: node tools/verify-skills.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(root, p), 'utf8'); }
  catch { return ''; }
};

const configSrc = read('src/data/game-config.ts');
const skillsSrc = read('src/legacy/skills.js');
const massExt = read('src/engine/mass-content-ext.ts');
const weaponsSrc = read('src/engine/weapons.ts');

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

const VALID_OPS = new Set(['set', 'add', 'multiply']);

// --- 1. 提取 _applyEffect 的 case 集合 ---
function extractSwitchCases(src) {
  const cases = new Set();
  const fnStart = src.indexOf('_applyEffect(fx, x, y, skill) {');
  if (fnStart === -1) return cases;
  const fnBlock = src.slice(fnStart);
  const fnEnd = fnBlock.indexOf('  // =======');
  const body = fnEnd === -1 ? fnBlock : fnBlock.slice(0, fnEnd);
  const re = /case\s+['"]([A-Za-z0-9_]+)['"]\s*:/g;
  let m;
  while ((m = re.exec(body)) !== null) cases.add(m[1]);
  return cases;
}
const actionCases = extractSwitchCases(skillsSrc);
if (actionCases.size === 0) fail('skills.js 未提取到 _applyEffect case');

// --- 2. 提取 SKILLS 数组块 ---
function extractBlock(src, key) {
  const start = src.indexOf(`${key}: [`); // "SKILLS: ["
  if (start === -1) return '';
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === '[') depth++;
    else if (c === ']') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
}
const skillsBlock = extractBlock(configSrc, 'SKILLS');
if (!skillsBlock) fail('config.js 未找到 SKILLS 数组');

// 收集块内的 action 与 op(word 边界,避免匹配 faction:/trigger:)
function collectFx(block) {
  const actions = [];
  const ops = [];
  let m;
  const reA = /(^|[^a-zA-Z])action\s*:\s*'([A-Za-z0-9_]+)'/g;
  while ((m = reA.exec(block)) !== null) actions.push(m[2]);
  const reO = /(^|[^a-zA-Z])op\s*:\s*'([A-Za-z0-9_]+)'/g;
  while ((m = reO.exec(block)) !== null) ops.push(m[2]);
  return { actions: [...new Set(actions)], ops: [...new Set(ops)] };
}

// --- 3. 断言 1:SKILLS + mass-ext 的 action 全部有 case ---
{
  const cfgFx = collectFx(skillsBlock);
  const extFx = collectFx(massExt);
  const allActions = [...new Set([...cfgFx.actions, ...extFx.actions])];
  const missing = allActions.filter((a) => !actionCases.has(a));
  if (missing.length) fail(`config/mass action 无 case: ${missing.join(', ')}`);
  else ok(`全部 ${allActions.length} 种 action 在 _applyEffect 有 case`);
}

// --- 4. 断言 2:op 类型 ∈ {set, add, multiply} ---
{
  const cfgFx = collectFx(skillsBlock);
  const extFx = collectFx(massExt);
  const allOps = [...new Set([...cfgFx.ops, ...extFx.ops])];
  const bad = allOps.filter((o) => !VALID_OPS.has(o));
  if (bad.length) fail(`op 类型非法(期望 set/add/multiply): ${bad.join(', ')}`);
  else ok(`全部 op 类型合法: ${[...VALID_OPS].join(', ')}`);
}

// --- 5. 断言 3:FUSION_RECIPES result 均存在 ---
{
  // WEAPONS id 集合(仅顶层武器对象)
  const wStart = configSrc.indexOf('WEAPONS: {');
  const wBlock = configSrc.slice(wStart, wStart + 90000);
  const wEnd = wBlock.indexOf('\n  FACTION_SIGNATURE_WEAPONS:');
  const wb = wEnd > -1 ? wBlock.slice(0, wEnd) : wBlock;
  const weaponIds = new Set([...wb.matchAll(/\n\s{4}(\w+): \{/g)].map((m) => m[1]));
  // weapons.js W.* 注册的融合武器
  const wDefs = new Set([...weaponsSrc.matchAll(/W\.(\w+)\s*=\s*\{/g)].map((m) => m[1]));
  // 武器 pattern 集合(作为 result 的兜底:result 也可能就是 pattern 名)
  const wPatterns = new Set([...wb.matchAll(/pattern\s*:\s*'([^']+)'/g)].map((m) => m[1]));

  // SKILLS id 集合(用于技能融合 result)
  const skillIds = new Set([...skillsBlock.matchAll(/\bid\s*:\s*'([A-Za-z0-9_]+)'/g)].map((m) => m[1]));

  // 提取 FUSION_RECIPES 内 weapons / skills 数组
  const frStart = configSrc.indexOf('FUSION_RECIPES: {');
  let recipeBlock = '';
  if (frStart === -1) fail('config.js 未找到 FUSION_RECIPES');
  else {
    let depth = 0;
    for (let i = frStart; i < configSrc.length; i++) {
      const c = configSrc[i];
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) { recipeBlock = configSrc.slice(frStart, i + 1); break; } }
    }
  }

  if (recipeBlock) {
    const weaponArr = extractBlock(recipeBlock, 'weapons'); // "weapons: ["
    const skillArr = extractBlock(recipeBlock, 'skills');   // "skills: ["
    const wResults = weaponArr ? [...new Set([...weaponArr.matchAll(/\bresult\s*:\s*'([^']+)'/g)].map((m) => m[1]))] : [];
    const sResults = skillArr ? [...new Set([...skillArr.matchAll(/\bresult\s*:\s*'([^']+)'/g)].map((m) => m[1]))] : [];
    if (!weaponArr) fail('FUSION_RECIPES 未找到 weapons 数组');
    if (!skillArr) fail('FUSION_RECIPES 未找到 skills 数组');

    const missW = wResults.filter((r) => !weaponIds.has(r) && !wDefs.has(r) && !wPatterns.has(r));
    if (missW.length) fail(`武器融合 result 不存在: ${missW.join(', ')}`);
    else ok(`${wResults.length} 个武器融合 result 均存在`);

    const missS = sResults.filter((r) => !skillIds.has(r));
    if (missS.length) fail(`技能融合 result 不存在(不在 SKILLS): ${missS.join(', ')}`);
    else ok(`${sResults.length} 个技能融合 result 均存在`);
  }
}

console.log(errors ? `\n${errors} skill verification error(s)` : '\nSkill verification passed');
process.exit(errors ? 1 : 0);
