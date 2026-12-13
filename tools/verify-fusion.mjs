#!/usr/bin/env node
/**
 * verify-fusion.mjs — 融合系统数据完整性校验 (T34)
 *
 * 职责: 校验 GAME_CONFIG.FUSION_RECIPES 与 WEAPONS / SKILLS / weapons.js
 *       融合模板之间的一致性, 保证每个配方都真正可融合出产物。
 *
 * 断言:
 *  ① 所有 recipe 的 ingredientA / ingredientB / result id 必须存在于
 *     WEAPONS(武器配方) 或 SKILLS(技能配方) 配置
 *  ② 所有 result 唯一(同一 id 只能被一个配方产出)
 *  ③ requiredLevel 为可配置字段(存在于配置中)且默认值 ≤ 3
 *  ④ weapons.js 中注册了所有不在基础 WEAPONS 中的融合武器模板(W.<id> = { ... })
 *  附: skills.js 融合执行守卫存在(executeWeaponFusion 前置校验 result 武器,
 *      executeSkillFusion 前置校验 result 技能), 缺失配置时报错而非静默失败。
 *
 * 加载方式(参照 tools/verify-data.mjs):
 *  - config.js 经 node:vm 沙箱运行, 取 sandbox.window.GAME_CONFIG;
 *  - weapons.js 在同一沙箱运行, 触发 registerFusedWeapons 将融合模板
 *    注册进 GAME_CONFIG.WEAPONS(与浏览器加载顺序一致);
 *  - SKILLS 为数组, 取其 id 集合。
 *
 * 用法: node tools/verify-fusion.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

/**
 * 把 TS 源码还原成可被 vm 执行的普通脚本，并让顶层声明挂到沙箱全局。
 *
 * 为什么需要：config 已迁到 src/data/game-config.ts（TS）。vm 只吃纯 JS，
 * 且顶层 const 不会挂到 context 全局对象，所以：
 *   1 要去掉 export 关键字与类型标注
 *   2 要把 const GAME_CONFIG 改成 var GAME_CONFIG（var 才挂全局）
 *      这样同 context 里后装载的 legacy 脚本才能用裸标识符读到它
 *
 * 详见 tools/probe-vm-config.mjs 的实测对照。
 */
function stripExport(src) {
  return src
    .replace(/^export\s+const\s+/gm, 'const ')
    .replace(/^export\s+function\s+/gm, 'function ')
    .replace(/^export\s+\{[^}]*\};?\s*$/gm, '')
    .replace(/\(([^()]*?):\s*[A-Za-z_$][\w$<>[\]|\s.]*\)/g, (m, inner) =>
      '(' + inner.replace(/:\s*[A-Za-z_$][\w$<>[\]|\s.]*/g, '').replace(/\?/g, '') + ')')
    .replace(/(\b(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*[A-Za-z_$][\w$<>[\]|\s.]*(\s*=)/g, '$1$2')
    .replace(/:\s*(?:any|number|string|boolean|void|unknown|never)\b/g, '');
}

function exposeConfigGlobally(src) {
  return stripExport(src).replace(/^const GAME_CONFIG = /m, 'var GAME_CONFIG = ');
}


const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = path.join(ROOT, 'src', 'data', 'game-config.ts');
// weapons 已迁到 src/engine/weapons.ts（v3.1.21）
const WEAPONS_PATH = path.join(ROOT, 'src', 'engine', 'weapons.ts');
const SKILLS_PATH = path.join(ROOT, 'src', 'legacy', 'skills.js');

let failures = 0;
function check(cond, msg) {
  if (cond) console.log(`  OK: ${msg}`);
  else { console.error(`  FAIL: ${msg}`); failures++; }
}

// ---------- 1. 加载 config ----------
//
// config 已迁到 TS。exposeConfigGlobally 把 `const GAME_CONFIG` 改成
// `var GAME_CONFIG`，所以它挂在 **sandbox 顶层**（sandbox.GAME_CONFIG），
// 而不是原来的 sandbox.window.GAME_CONFIG。
// 两个都查，兼容两种挂载方式。
const configSrc = fs.readFileSync(CONFIG_PATH, 'utf8');
const sandbox = { window: {}, console };
vm.createContext(sandbox);
vm.runInContext(exposeConfigGlobally(configSrc), sandbox, { filename: 'config.js' });
const C = sandbox.GAME_CONFIG || sandbox.window.GAME_CONFIG;
if (!C || typeof C !== 'object') {
  console.error('FAIL: GAME_CONFIG not found after running config');
  process.exit(1);
}

// ---------- 2. 加载 weapons（触发 registerFusedWeapons） ----------
//
// weapons.js 已迁到 src/engine/weapons.ts（v3.1.21）。它是 ES 模块，
// 不能直接塞进 vm。改用 transpile 后以 CommonJS 方式执行 ——
// 这样 registerFusedWeapons 的求值期副作用（往 GAME_CONFIG.WEAPONS
// 追加融合武器）依然会触发，而 C 是同一个对象引用，改动可见。
const baseWeaponIds = new Set(Object.keys(C.WEAPONS)); // 基础 config 快照
const weaponsSrc = fs.readFileSync(WEAPONS_PATH, 'utf8');
{
  const js = ts.transpileModule(weaponsSrc, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: 'weapons.ts',
  }).outputText;
  const mod = { exports: {} };
  // weapons.ts 的 __deps() 会读 window.*，所以沙箱要提供 window
  const win = {
    GAME_CONFIG: C,
    BulletPatterns: {}, ParticleSystem: {}, FACTION_BULLET_MODS: {},
    frenzy: null, _skillManagerRef: null, __layerBinding: null,
    tryExpandWeaponSlots: () => false, getWeaponSlotCap: () => 6,
    homingTargets: null, performance: { now: () => 0 },
    setTimeout: () => 0, clearTimeout: () => {},
  };
  win.window = win;
  try {
    const fn = new Function('module', 'exports', 'require', 'window', 'console',
      'Math', 'Object', 'Array', 'JSON', 'Number', 'String', 'Boolean', 'Date', 'Set', 'Map', 'Error',
      js + '\n;return module.exports;');
    const mod2 = fn(mod, mod.exports, () => ({}), win, console,
      Math, Object, Array, JSON, Number, String, Boolean, Date, Set, Map, Error) || mod.exports;
    /*
     * weapons 的两个初始化步骤已改成**导出函数**（不再是求值期 IIFE）——
     * 因为 ES 模块求值顺序会让它们在 GAME_CONFIG 注入前跑，导致白屏。
     * 这里必须显式调用，且顺序不能反：先注册融合武器，再修配置漂移。
     */
    if (typeof mod2.registerFusedWeapons === 'function') mod2.registerFusedWeapons();
    if (typeof mod2.repairWeaponConfigDrift === 'function') mod2.repairWeaponConfigDrift();
  } catch (err) {
    console.error('FAIL: weapons 无法加载: ' + String(err && err.message || err).split('\n')[0]);
    process.exit(1);
  }
}

const recipes = C.FUSION_RECIPES;
if (!recipes || !Array.isArray(recipes.weapons) || !Array.isArray(recipes.skills)) {
  console.error('FAIL: GAME_CONFIG.FUSION_RECIPES.weapons / .skills 缺失或非数组');
  process.exit(1);
}

const weaponIds = new Set(Object.keys(C.WEAPONS));
const skillIds = new Set((C.SKILLS || []).map((s) => s && s.id).filter(Boolean));

console.log('===== verify-fusion: FUSION_RECIPES ↔ WEAPONS / SKILLS / weapons.js =====');
console.log(`WEAPONS id 数(含 weapons.js 注册): ${weaponIds.size}`);
console.log(`SKILLS  id 数: ${skillIds.size}`);
console.log(`武器配方数: ${recipes.weapons.length}, 技能配方数: ${recipes.skills.length}`);

// ---------- ① ingredient / result 存在性 ----------
console.log('① ingredient / result id 存在性:');
const missing = [];
for (const r of recipes.weapons) {
  if (!weaponIds.has(r.ingredientA)) missing.push(`${r.id}: ingredientA '${r.ingredientA}' 不在 WEAPONS`);
  if (!weaponIds.has(r.ingredientB)) missing.push(`${r.id}: ingredientB '${r.ingredientB}' 不在 WEAPONS`);
  if (!weaponIds.has(r.result)) missing.push(`${r.id}: result '${r.result}' 不在 WEAPONS`);
}
for (const r of recipes.skills) {
  if (!skillIds.has(r.ingredientA)) missing.push(`${r.id}: ingredientA '${r.ingredientA}' 不在 SKILLS`);
  if (!skillIds.has(r.ingredientB)) missing.push(`${r.id}: ingredientB '${r.ingredientB}' 不在 SKILLS`);
  if (!skillIds.has(r.result)) missing.push(`${r.id}: result '${r.result}' 不在 SKILLS`);
}
check(missing.length === 0, '全部 ingredient / result id 均存在于 WEAPONS / SKILLS');
for (const m of missing) console.error(`    - ${m}`);

// ---------- ② result 唯一性 ----------
console.log('② result 唯一性:');
const resultCounts = new Map();
for (const r of [...recipes.weapons, ...recipes.skills]) {
  resultCounts.set(r.result, (resultCounts.get(r.result) || 0) + 1);
}
const dups = [...resultCounts.entries()].filter(([, n]) => n > 1);
check(dups.length === 0, '全部 result 唯一(无两个配方产出同一 id)');
for (const [id, n] of dups) console.error(`    - '${id}' 被 ${n} 个配方引用`);

// ---------- ③ requiredLevel 可配置且 ≤ 3 ----------
console.log('③ requiredLevel:');
check(typeof recipes.requiredLevel === 'number',
  `requiredLevel 为可配置字段(值 ${recipes.requiredLevel})`);
check(recipes.requiredLevel <= 3,
  `requiredLevel(${recipes.requiredLevel}) ≤ 3, 两把 Lv.3 武器即可融合`);
if (recipes.requiredLevel > 3) {
  console.error('    - requiredLevel 过高会导致前期无法融合, 应 ≤ 3');
}

// ---------- ④ weapons.js 融合模板存在性 ----------
console.log('④ weapons.js 融合模板存在性:');
// 基础 WEAPONS 中已存在的 result(如 plasmaGun / shockwave / magmaCannon)视为已配置;
// 其余(运行时注册的融合武器)必须在 weapons.js 中有 W.<id> = { ... } 模板。
const templateRe = /W\.([A-Za-z0-9_]+)\s*=\s*\{/g;
const registeredInWeaponsJs = new Set();
let m;
while ((m = templateRe.exec(weaponsSrc)) !== null) registeredInWeaponsJs.add(m[1]);
const noTemplate = [];
for (const r of recipes.weapons) {
  if (baseWeaponIds.has(r.result)) continue; // 基础配置自带, 无需注册
  if (!registeredInWeaponsJs.has(r.result)) noTemplate.push(r.result);
}
check(noTemplate.length === 0, '所有运行时融合武器均在 weapons.js 注册了模板');
for (const id of noTemplate) console.error(`    - '${id}' 缺少 weapons.js 模板注册`);

// 附: skills.js 融合执行守卫
console.log('附: skills.js 融合执行守卫:');
const skillsSrc = fs.readFileSync(SKILLS_PATH, 'utf8');
check(/executeWeaponFusion[\s\S]{0,2200}GAME_CONFIG\.WEAPONS\[recipe\.result\]/.test(skillsSrc),
  'executeWeaponFusion 在消耗核心前校验 result 武器存在(缺失报错而非静默失败)');
check(/executeSkillFusion[\s\S]{0,2200}_findSkill\(recipe\.result\)/.test(skillsSrc),
  'executeSkillFusion 在消耗核心前校验 result 技能存在');

// ---------- 汇总 ----------
console.log('----------------------------------------');
if (failures === 0) {
  console.log('RESULT: PASS — 融合配方数据完整, 全部配方可产出唯一且存在的产物');
  process.exit(0);
} else {
  console.log(`RESULT: FAIL — ${failures} 项断言未通过`);
  process.exit(1);
}
