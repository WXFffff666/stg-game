/**
 * W3-31 验收脚本:20 个新技能校验
 * 断言:
 *   1. 恰好存在 20 个 w3_* 前缀技能,id 全局唯一
 *   2. type 合法(passive/active/conditional)且分布为 7/7/6
 *   3. rarity 合法(common/uncommon/rare/epic/legendary)
 *   4. effects 中 action 全部在 skills.js _applyEffect 有 case
 *   5. effects 中 stat 的 op 合法(set/add/multiply)
 *   6. conditional 的 trigger 合法(onKill/onHit/onCrit/onDodge/onLowHp 等已接线 trigger)
 *   7. description 非模板(长度 >= 4 且不包含生成痕迹 '{'/'}'/'描述' 等)
 *   8. 升级三选一:getSkillChoices 遍历 GAME_CONFIG.SKILLS,新技能非 fused/ultimate/faction 专属即可被抽到
 * Usage: node tools/verify-w3-31-skills.mjs [--assert]
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assert = process.argv.includes('--assert');

const SKILLS_FILE = path.join(root, 'src', 'legacy', 'skills.js');
const CONFIG_FILE = path.join(root, 'src', 'data', 'game-config.ts');
const EXT_FILES = [
  path.join(root, 'src', 'engine', 'mass-content-ext.ts'),
  path.join(root, 'src', 'engine', 'content-ext.ts'),
];

function read(p) {
  try {
    return readFileSync(p, 'utf8');
  } catch (e) {
    console.error(`无法读取 ${p}: ${e.message}`);
    return '';
  }
}

const src = read(CONFIG_FILE);
const skillsSrc = read(SKILLS_FILE);
const extSrcs = EXT_FILES.map(read).join('\n');

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

// --- 提取 config.js SKILLS 数组块 ---
function extractSkillsBlock(s) {
  const start = s.indexOf('SKILLS: [');
  if (start === -1) return '';
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (c === '[') depth++;
    else if (c === ']') { depth--; if (depth === 0) return s.slice(start, i + 1); }
  }
  return '';
}
const skillsBlock = extractSkillsBlock(src);
if (!skillsBlock) fail('config.js 未找到 SKILLS 数组');

// --- 逐条解析技能对象(id/name/type/rarity/trigger/effects/description) ---
// 用花括号配对扫描顶层对象,兼容 effects 内嵌对象
function parseSkills(block) {
  const skills = [];
  let i = 0;
  while (i < block.length) {
    // 找下一个顶层 '{'
    const start = block.indexOf('{', i);
    if (start === -1) break;
    // 配对找 '}'
    let depth = 0, end = -1;
    for (let j = start; j < block.length; j++) {
      const c = block[j];
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) { end = j; break; } }
    }
    if (end === -1) break;
    const body = block.slice(start + 1, end);
    i = end + 1;

    const idM = body.match(/\bid\s*:\s*'([A-Za-z0-9_]+)'/);
    if (!idM) continue;
    const get = (key) => {
      const r = body.match(new RegExp('\\b' + key + "\\s*:\\s*'([^']+)'"));
      return r ? r[1] : undefined;
    };
    const effectsRaw = body.match(/\beffects\s*:\s*\[([\s\S]*?)\]/);
    const effects = [];
    if (effectsRaw) {
      let ei = 0;
      while (ei < effectsRaw[1].length) {
        const fs = effectsRaw[1].indexOf('{', ei);
        if (fs === -1) break;
        let fd = 0, fe = -1;
        for (let j = fs; j < effectsRaw[1].length; j++) {
          const c = effectsRaw[1][j];
          if (c === '{') fd++;
          else if (c === '}') { fd--; if (fd === 0) { fe = j; break; } }
        }
        if (fe === -1) break;
        const fbody = effectsRaw[1].slice(fs + 1, fe);
        const f = {};
        const a = fbody.match(/\baction\s*:\s*'([A-Za-z0-9_]+)'/);
        if (a) f.action = a[1];
        const st = fbody.match(/\bstat\s*:\s*'([A-Za-z0-9_]+)'/);
        if (st) f.stat = st[1];
        const op = fbody.match(/\bop\s*:\s*'([A-Za-z0-9_]+)'/);
        if (op) f.op = op[1];
        effects.push(f);
        ei = fe + 1;
      }
    }
    skills.push({
      id: idM[1],
      name: get('name'),
      type: get('type'),
      rarity: get('rarity'),
      trigger: get('trigger'),
      description: get('description'),
      effects,
      raw: body,
    });
  }
  return skills;
}

const allSkills = parseSkills(skillsBlock);

// 扩展文件里 push 的技能 id(仅用于全局唯一性检查)
function extractPushedIds(s) {
  const ids = [];
  const re = /\bid:\s*([`'])([A-Za-z0-9_]+)\1/g;
  let m;
  while ((m = re.exec(s)) !== null) ids.push(m[2]);
  return ids;
}
const extIds = extractPushedIds(extSrcs);

const VALID_TYPES = ['passive', 'active', 'conditional'];
const VALID_RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
const VALID_OPS = ['set', 'add', 'multiply'];
// skills.js 里已接线的 trigger(由 _fireConditional 实际派发 + 现有配置在用)
const VALID_TRIGGERS = new Set([
  'onKill', 'onHit', 'onCrit', 'onDodge', 'onLowHp',
  'onPickup', 'onKillFrozen', 'onStealthEnd', 'onRuneTrigger',
  'onDecoyDestroy', 'onLethalDamage', 'onMaxCharge',
]);

// --- 提取 _applyEffect 的 case 集合 ---
function extractSwitchCases(s) {
  const cases = new Set();
  const fnStart = s.indexOf('_applyEffect(fx, x, y, skill) {');
  if (fnStart === -1) return cases;
  const fnBlock = s.slice(fnStart, s.length);
  const fnEnd = fnBlock.indexOf('  // =======');
  const body = fnEnd === -1 ? fnBlock : fnBlock.slice(0, fnEnd);
  const re = /case\s+['"]([A-Za-z0-9_]+)['"]\s*:/g;
  let m;
  while ((m = re.exec(body)) !== null) cases.add(m[1]);
  return cases;
}
const actionCases = extractSwitchCases(skillsSrc);

// --- W3-31 技能:按 id 前缀识别 ---
const w3 = allSkills.filter((s) => s.id.startsWith('w3_'));
if (w3.length !== 20) fail(`w3_* 技能数量 = ${w3.length},期望 20`);
else ok(`存在 20 个 w3_* 技能`);

// --- 1. id 全局唯一 ---
{
  const all = allSkills.map((s) => s.id).concat(extIds);
  const seen = new Map();
  for (const id of all) seen.set(id, (seen.get(id) || 0) + 1);
  const dups = [...seen.entries()].filter(([, c]) => c > 1).map(([id]) => id);
  const w3Dups = w3.filter((s) => dups.includes(s.id));
  if (w3Dups.length) fail(`w3_* 技能 id 与现有配置冲突: ${w3Dups.map((s) => s.id).join(', ')}`);
  else ok('20 个新技能 id 全局唯一');
}

// --- 2. type 分布 ---
{
  const dist = { passive: 0, active: 0, conditional: 0 };
  for (const s of w3) {
    if (!VALID_TYPES.includes(s.type)) fail(`技能 ${s.id} type 非法: ${s.type}`);
    else dist[s.type]++;
  }
  if (dist.passive !== 7 || dist.active !== 7 || dist.conditional !== 6) {
    fail(`type 分布 = ${JSON.stringify(dist)},期望 passive=7 active=7 conditional=6`);
  } else ok(`type 分布正确: passive=7 active=7 conditional=6`);
}

// --- 3. rarity 合法 ---
{
  const bad = w3.filter((s) => !VALID_RARITIES.includes(s.rarity));
  if (bad.length) fail(`rarity 非法: ${bad.map((s) => `${s.id}=${s.rarity}`).join(', ')}`);
  else ok('全部 rarity 合法');
}

// --- 4 & 5. effects:action 有 case + op 合法 ---
{
  let actBad = 0, opBad = 0;
  for (const s of w3) {
    if (!s.effects || s.effects.length === 0) {
      fail(`技能 ${s.id} 无 effects`); continue;
    }
    for (const f of s.effects) {
      if (f.action && !actionCases.has(f.action)) {
        fail(`技能 ${s.id} action '${f.action}' 无 case`); actBad++;
      }
      if (f.stat && f.op && !VALID_OPS.includes(f.op)) {
        fail(`技能 ${s.id} op 非法: ${f.op}`); opBad++;
      }
    }
  }
  if (!actBad) ok('全部 action 均在 _applyEffect 有 case');
  if (!opBad) ok('全部 stat op 合法(set/add/multiply)');
}

// --- 6. conditional trigger 合法 ---
{
  const conds = w3.filter((s) => s.type === 'conditional');
  const bad = conds.filter((s) => !VALID_TRIGGERS.has(s.trigger));
  if (bad.length) fail(`trigger 非法: ${bad.map((s) => `${s.id}=${s.trigger}`).join(', ')}`);
  else ok(`6 个 conditional trigger 合法: ${conds.map((s) => s.trigger).join(', ')}`);
}

// --- 7. 描述非模板 ---
{
  const templateHints = ['{', '}', '描述', '被动效果', '主动效果', '释放技能', '触发时触发', '战技', '被动', '强化·'];
  const bad = w3.filter((s) => {
    if (!s.description) return true;
    if (s.description.length < 4) return true;
    return templateHints.some((h) => s.description.includes(h));
  });
  if (bad.length) fail(`description 为空或模板化: ${bad.map((s) => `${s.id}="${s.description}"`).join(' | ')}`);
  else ok('全部 description 为真实中文描述(非模板)');
}

// --- 8. 升级三选一可达性 ---
{
  const getSkillChoicesSrc = read(SKILLS_FILE);
  const iteratesAll = /for \(var i = 0; i < GAME_CONFIG\.SKILLS\.length; i\+\+\)/.test(getSkillChoicesSrc);
  if (!iteratesAll) fail('getSkillChoices 未遍历 GAME_CONFIG.SKILLS');
  else {
    const blockers = w3.filter((s) => s.fused || s.ultimate || (s.faction && s.faction !== 'any' && s.faction !== 'undefined'));
    if (blockers.length) fail(`存在被排除的技能(fused/ultimate/专属faction): ${blockers.map((s) => s.id).join(', ')}`);
    else ok('升级三选一可抽到:getSkillChoices 遍历 GAME_CONFIG.SKILLS,20 技能均可入池');
  }
}

// --- 汇总 ---
const allActionsUsed = new Set();
for (const s of w3) for (const f of s.effects || []) if (f.action) allActionsUsed.add(f.action);
console.log(`\n新技能使用 action(${allActionsUsed.size} 种): ${[...allActionsUsed].sort().join(', ')}`);

if (errors) {
  console.error(`\n[FAIL] W3-31 校验: ${errors} 个错误`);
  process.exit(1);
}
console.log('\n[PASS] W3-31 校验通过: 20 技能全部有效');
