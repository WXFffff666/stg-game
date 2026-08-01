/**
 * 20 个 extFac_* 流派补全校验 — W3-28
 * 断言每个 extFac 流派具备三件套(corePassive / exclusiveSkills / ultimate)、
 * HANDLERS、专属技能已入 SKILLS、signatureActive 动作在 _applyEffect 有 case、图鉴可查。
 *
 * Usage: node tools/verify-ext-factions.mjs
 * 退出码 0 = 全绿;1 = 任一断言失败。
 */
import vm from 'vm';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const legacy = path.join(root, 'src/legacy');

// Node 无 window:skills.js/config.js 顶层写 window._smBulletStorm / window.GAME_CONFIG,
// eval 解析这些自由变量,shim 到 globalThis 使脚本可在 Node 下执行。
globalThis.window = globalThis.window || globalThis;

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

// ---- 加载 config.js(GAME_CONFIG)+ skills.js(FACTION_SYSTEM + _EXCLUSIVE_TO_FACTION + SKILLS 内 ultimates) ----
// 注意:.mjs 为 strict mode,eval 内 var 不会泄漏到外层,须通过 eval 返回值取回。
const configSrc = fs.readFileSync(path.join(legacy, 'config.js'), 'utf8');
const skillsSrc = fs.readFileSync(path.join(legacy, 'skills.js'), 'utf8');
const GAME_CONFIG = eval(configSrc.replace('window.GAME_CONFIG = GAME_CONFIG;', '') + '\nGAME_CONFIG');
const FACTION_SYSTEM = eval(
  skillsSrc.split('// Build exclusive→faction lookup and inject ultimates into SKILLS pool')[0] + '\nFACTION_SYSTEM'
);

// ---- 解析 mass-content-ext.ts ----
const massSrc = fs.readFileSync(path.join(root, 'src/engine/mass-content-ext.ts'), 'utf8');

// FACTION_THEMES: 每个条目 id/name/color/stat/val
const themeMatch = massSrc.match(/const FACTION_THEMES = \[([\s\S]*?)\n\];/);
if (!themeMatch) { fail('mass-content-ext.ts: FACTION_THEMES not found'); process.exit(1); }
const themes = [];
for (const line of themeMatch[1].split('\n')) {
  const m = line.match(/id: '(\w+)', name: '([^']+)', color: '#([0-9a-fA-F]{6})', stat: '(\w+)', val: ([0-9.]+)/);
  if (m) themes.push({ id: m[1], name: m[2], color: '#' + m[3], stat: m[4], val: Number(m[5]) });
}
if (themes.length < 20) fail(`FACTION_THEMES = ${themes.length} < 20`);

// FACTION_SIG_ACTIVES 动作序列(顺序 = 流派索引 % 10)
const sigMatch = massSrc.match(/const FACTION_SIG_ACTIVES = \[([\s\S]*?)\] as const/);
if (!sigMatch) { fail('mass-content-ext.ts: FACTION_SIG_ACTIVES not found'); process.exit(1); }
const sigActions = [...sigMatch[1].matchAll(/action: '(\w+)'/g)].map((m) => m[1]);

// FACTION_KITS: key → 专属技能定义数
const kitsMatch = massSrc.match(/const FACTION_KITS: [\s\S]*?= \{([\s\S]*?)\n\};/);
if (!kitsMatch) { fail('mass-content-ext.ts: FACTION_KITS not found'); process.exit(1); }
const kitCount = {};
let currentKit = null;
for (const line of kitsMatch[1].split('\n')) {
  const key = line.match(/^\s{2}(\w+):\s*\[/);
  if (key) { currentKit = key[1]; kitCount[currentKit] = 0; continue; }
  if (currentKit && /name: '/.test(line)) kitCount[currentKit]++;
  if (/^\s*\],/.test(line)) currentKit = null;
}

// _applyEffect 全部 action case(skills.js)
const caseSet = new Set([...skillsSrc.matchAll(/case '(\w+)':/g)].map((m) => m[1]));

// ---- 加载 faction-effects.js HANDLERS(vm 沙箱) ----
const sandbox = { window: {}, console, setTimeout, clearTimeout };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(legacy, 'faction-effects.js'), 'utf8'), sandbox, { filename: 'faction-effects.js' });
const HANDLERS = sandbox.window.FactionEffects && sandbox.window.FactionEffects.HANDLERS;

// 模拟 mass-content-ext 推入的 SKILLS(signature + 专属技能),叠加 config 与 FACTION_SYSTEM 注入的 ultimates
const simulatedSkillIds = new Set((GAME_CONFIG.SKILLS || []).map((s) => s && s.id));
themes.forEach((f, fi) => {
  simulatedSkillIds.add(`${f.id}_signature`);
  for (let ki = 0; ki < 3; ki++) simulatedSkillIds.add(`${f.id}_s${ki + 1}`);
});
// 镜像 skills.js IIFE:每个 FACTION_SYSTEM 条目的 ultimate 注入 SKILLS
for (const fid in FACTION_SYSTEM) {
  if (FACTION_SYSTEM.hasOwnProperty(fid) && FACTION_SYSTEM[fid].ultimate) {
    simulatedSkillIds.add(FACTION_SYSTEM[fid].ultimate.id);
  }
}

console.log(`extFac 流派: ${themes.length} 个 | FACTION_SYSTEM: ${Object.keys(FACTION_SYSTEM).length} 项 | _applyEffect case: ${caseSet.size}`);

// ---- 逐流派断言 ----
for (let fi = 0; fi < themes.length; fi++) {
  const f = themes[fi];
  const sys = FACTION_SYSTEM[f.id];
  if (!sys) { fail(`${f.id}: FACTION_SYSTEM 缺失`); continue; }
  if (!sys.corePassive || !Array.isArray(sys.corePassive.effects) || sys.corePassive.effects.length === 0) {
    fail(`${f.id}: corePassive 缺失/空`);
  }
  if (!Array.isArray(sys.exclusiveSkills) || sys.exclusiveSkills.length !== 3) {
    fail(`${f.id}: exclusiveSkills 应为 3 个,实际 ${sys.exclusiveSkills && sys.exclusiveSkills.length}`);
  } else {
    for (const skId of sys.exclusiveSkills) {
      if (!simulatedSkillIds.has(skId)) fail(`${f.id}: 专属技能 ${skId} 未入 SKILLS(config/mass-content push)`);
    }
  }
  if (!sys.ultimate || !sys.ultimate.id || !Array.isArray(sys.ultimate.effects)) {
    fail(`${f.id}: ultimate 缺失/结构错误`);
  } else if (!simulatedSkillIds.has(sys.ultimate.id)) {
    fail(`${f.id}: ultimate ${sys.ultimate.id} 未注入 SKILLS(FACTION_SYSTEM IIFE 应自动 push)`);
  }
  if (!HANDLERS || !HANDLERS[f.id]) fail(`${f.id}: faction-effects.js HANDLERS 缺失`);
  if (kitCount[f.id] !== 3) fail(`${f.id}: FACTION_KITS 专属技能数 = ${kitCount[f.id]} != 3`);

  // signatureActive 动作须有 case(在 skills.js _applyEffect)
  const sigAction = sigActions[fi % sigActions.length];
  if (!sigAction) fail(`${f.id}: 无法确定 signatureActive 动作`);
  else if (!caseSet.has(sigAction)) fail(`${f.id}: signatureActive 动作 '${sigAction}' 无 _applyEffect case`);

  // 图鉴可查:mass-content-ext 运行时把流派名写入 cfg.FACTIONS(图鉴读取 GAME_CONFIG.FACTIONS)
  const factionCfg = GAME_CONFIG.FACTIONS[f.id];
  if (!factionCfg) {
    // 运行时注册路径:cfg.FACTIONS[f.id] = { ... name: f.name ... }
    const regRe = new RegExp(`cfg\\.FACTIONS\\[f\\.id\\] = \\{[\\s\\S]{0,300}?name: f\\.name`);
    if (!regRe.test(massSrc)) fail(`${f.id}: 图鉴 FACTIONS 无此流派(mass-content-ext 未注册)`);
  }
}

// ---- 汇总 ----
const allHaveCore = themes.every((f) => FACTION_SYSTEM[f.id] && FACTION_SYSTEM[f.id].corePassive);
const allHaveSkills = themes.every((f) => FACTION_SYSTEM[f.id] && FACTION_SYSTEM[f.id].exclusiveSkills && FACTION_SYSTEM[f.id].exclusiveSkills.length === 3);
const allHaveUlt = themes.every((f) => FACTION_SYSTEM[f.id] && FACTION_SYSTEM[f.id].ultimate);
const allHaveHandlers = themes.every((f) => HANDLERS && HANDLERS[f.id]);
const allHaveKit = themes.every((f) => kitCount[f.id] === 3);
const allSigOk = themes.every((f, fi) => caseSet.has(sigActions[fi % sigActions.length]));

console.log('---');
console.log(`corePassive 全备: ${allHaveCore ? '✔' : '✘'}`);
console.log(`exclusiveSkills 全备(3/流派): ${allHaveSkills ? '✔' : '✘'}`);
console.log(`ultimate 全备: ${allHaveUlt ? '✔' : '✘'}`);
console.log(`HANDLERS 全备: ${allHaveHandlers ? '✔' : '✘'}`);
console.log(`FACTION_KITS 全备(3/流派): ${allHaveKit ? '✔' : '✘'}`);
console.log(`signatureActive 动作全有 case: ${allSigOk ? '✔' : '✘'}`);

if (!allHaveCore || !allHaveSkills || !allHaveUlt || !allHaveHandlers || !allHaveKit || !allSigOk || errors > 0) {
  console.error(`\n${errors + (!allHaveCore + !allHaveSkills + !allHaveUlt + !allHaveHandlers + !allHaveKit + !allSigOk)} 处断言失败`);
  process.exit(1);
}
console.log('\n20 个 extFac 流派补全校验全部通过');
process.exit(0);
