/**
 * verify-config-parity.mjs — GAME_CONFIG 迁移零漂移证明
 *
 * src/legacy/config.js（4065 行）→ src/data/game-config.ts 是**程序化转换**。
 * 但"程序化转换"本身不能证明零漂移 —— 脚本可能漏切、错切、或重复键处理
 * 时改错了顺序。所以必须有独立证据。
 *
 * 做法：从 **git 历史**取出迁移前的原始 config.js，在隔离 VM 里求值得到
 * 原始 GAME_CONFIG；再把新的 TS 转译求值，两者做**深度逐键比对**：
 *
 *   A. 顶层键集合一致（多一个/少一个都是漂移）
 *   B. 每个键的**值**深度相等（对象逐字段、数组逐元素、数字精确、字符串精确）
 *   C. 配置驱动的函数**调用结果**一致（不能只比函数存在 —— 要比行为）
 *   D. 重复键语义：原始 JS 里后者覆盖前者，新文件必须保持同一结果
 *
 * 特别注意 C：`costFormula` / `calcHp` / `statMod` / `effectDesc` 这些是
 * 运行时真正被调用的逻辑。如果迁移时不小心改了函数体里的常量（比如
 * `Math.pow(1.5, level)` 变成 `Math.pow(1.6, level)`），只比值相等看不出来
 * —— 函数引用永远不相等。必须**实际调用**并比结果。
 *
 * 用法: node tools/verify-config-parity.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function info(m) { console.log('    ' + m); }

// ------------------------------------------------------------------
//  1. 取迁移前的原始实现
//
//  不能用当前工作区的 legacy/config.js —— 它已被删除（迁移是单向的）。
//  从 git 历史里找"最后一次存在该文件的提交"。
// ------------------------------------------------------------------
function readLegacyFromGit() {
  /*
   * 从 git 历史里找"最后一次存在该文件的提交"。
   *
   * 迁移是单向的（提交后文件被删除），所以要从 HEAD 往前找。搜索深度
   * 必须足够：config 迁移本身占了 1 个提交，但之后又有多轮迁移提交，
   * 每轮都可能在 HEAD 与前几层之间插入新提交。
   *
   * 先试 HEAD~1..HEAD~30 的直接 ref；都不中就改用 `git log --all -- path`
   * 找出所有含该文件的提交，取最新一个。后者更稳，不受深度限制。
   */
  const candidates = ['HEAD:src/legacy/config.js'];
  for (let depth = 1; depth <= 30; depth++) {
    candidates.push(`HEAD~${depth}:src/legacy/config.js`);
  }
  for (const ref of candidates) {
    try {
      const out = execFileSync('git', ['show', ref], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      if (out && out.includes('const GAME_CONFIG')) {
        info(`原始实现取自 ${ref}`);
        return out;
      }
    } catch { /* 该 ref 无此文件，继续 */ }
  }

  // 兜底：从 git log 找出所有改过该文件的提交，逐个试
  try {
    const log = execFileSync('git',
      ['log', '--all', '--format=%H', '--', 'src/legacy/config.js'],
      { cwd: root, encoding: 'utf8' });
    for (const sha of log.split('\n').map((s) => s.trim()).filter(Boolean)) {
      try {
        const out = execFileSync('git', ['show', `${sha}:src/legacy/config.js`],
          { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        if (out && out.includes('const GAME_CONFIG')) {
          info(`原始实现取自提交 ${sha.slice(0, 8)}`);
          return out;
        }
      } catch { /* 该提交无此文件 */ }
    }
  } catch { /* git log 失败 */ }

  return null;
}

const legacySrc = readLegacyFromGit();
if (!legacySrc) {
  fail('无法从 git 历史取到迁移前的 src/legacy/config.js（无法证明零漂移）');
  process.exit(1);
}

// ------------------------------------------------------------------
//  2. 求值：原始 JS  vs  新 TS
// ------------------------------------------------------------------
function evalLegacy(src) {
  // config.js 末尾会挂 window.GAME_CONFIG，提供一个最小 window
  const win = {};
  const fn = new Function('window', 'console', 'Math', 'Object', 'Array', 'JSON',
    'Number', 'String', 'Boolean', 'isFinite', 'isNaN',
    src + '\n;return { GAME_CONFIG: (typeof GAME_CONFIG !== "undefined" ? GAME_CONFIG : window.GAME_CONFIG), mulberry32: (typeof mulberry32 !== "undefined" ? mulberry32 : null) };');
  return fn(win, { warn: () => {}, error: () => {}, log: () => {} }, Math, Object, Array, JSON,
    Number, String, Boolean, isFinite, isNaN);
}

function evalNew() {
  const js = ts.transpileModule(
    fs.readFileSync(path.join(root, 'src/data/game-config.ts'), 'utf8'),
    { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }, fileName: 'game-config.ts' },
  ).outputText;
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', 'console', 'Math', 'Object', 'Array', 'JSON',
    'Number', 'String', 'Boolean', 'isFinite', 'isNaN',
    js + '\n;return module.exports;');
  return fn(mod, mod.exports, () => ({}), { warn: () => {}, error: () => {}, log: () => {} },
    Math, Object, Array, JSON, Number, String, Boolean, isFinite, isNaN) || mod.exports;
}

const legacy = evalLegacy(legacySrc);
const modern = evalNew();

if (!legacy.GAME_CONFIG) { fail('原始实现求值失败（GAME_CONFIG 为空）'); process.exit(1); }
if (!modern.GAME_CONFIG) { fail('新实现求值失败（GAME_CONFIG 为空）'); process.exit(1); }

// ==================================================================
//  A. 顶层键集合
//
//  ⚠️ 允许一处**已声明的预期差异**：重复键处理。
//  原 config.js 里 PERMANENT_UPGRADES 定义了两次（后者覆盖前者），
//  TS 不允许重复属性，迁移时把第一次改名为 DEAD_PERMANENT_UPGRADES
//  以保留数据。所以"新实现多出 DEAD_*"是设计决策，不是漂移。
//  但它必须被**显式登记**，否则就是真漂移。
// ==================================================================
const DECLARED_RENAMES = { DEAD_PERMANENT_UPGRADES: 'PERMANENT_UPGRADES' };
{
  const a = new Set(Object.keys(legacy.GAME_CONFIG));
  const b = new Set(Object.keys(modern.GAME_CONFIG));

  // 把声明过的改名从"多出"里剔除（并记录，稍后单独验证）
  const declared = new Set(Object.keys(DECLARED_RENAMES));
  const missing = [...a].filter((k) => !b.has(k));
  const extra = [...b].filter((k) => !a.has(k) && !declared.has(k));

  assertSet(missing, extra, `顶层键 ${a.size} 个`);

  // 声明过的改名必须真的存在且原键也仍在
  for (const [newKey, origKey] of Object.entries(DECLARED_RENAMES)) {
    if (!b.has(newKey)) fail(`声明的改名 ${newKey} 不存在（迁移漏了？）`);
    if (!b.has(origKey)) fail(`原键 ${origKey} 在改名后消失了（覆盖语义被破坏）`);
    if (b.has(newKey) && b.has(origKey)) ok(`已声明的改名：${newKey}（保留死数据）与 ${origKey}（生效）并存`);
  }
}

function assertSet(missing, extra, label) {
  if (missing.length === 0 && extra.length === 0) { ok(`${label}：集合完全一致`); return; }
  if (missing.length) fail(`${label}：新实现缺少 ${missing.join(', ')}`);
  if (extra.length) fail(`${label}：新实现多出 ${extra.join(', ')}`);
}

// ==================================================================
//  B. 深度逐键比对
// ==================================================================
{
  /**
   * 深度比较，返回差异路径列表。
   *
   * 函数**不比较引用**（永远不相等）—— 收集起来交给 C 段做行为比对。
   */
  function diff(a, b, pathStr = '', out = [], fnPairs = []) {
    // VERSION is release metadata, not simulation data. Require it to match the package manifest.
    if (pathStr === 'GAME_CONFIG.VERSION') {
      const current = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
      if (b !== current || !/^\d+\.\d+\.\d+$/.test(b)) out.push(pathStr + ': release metadata mismatch');
      return out;
    }

    if (typeof a === 'function' && typeof b === 'function') {
      fnPairs.push({ path: pathStr, legacy: a, modern: b });
      return out;
    }
    if (typeof a === 'function' || typeof b === 'function') {
      out.push(`${pathStr}: 一侧是函数另一侧不是（legacy=${typeof a} modern=${typeof b}）`);
      return out;
    }
    if (a === b) return out;

    if (typeof a !== typeof b) {
      out.push(`${pathStr}: 类型不同（legacy=${typeof a} modern=${typeof b}）`);
      return out;
    }
    if (a === null || b === null) {
      out.push(`${pathStr}: 空值不同（legacy=${a} modern=${b}）`);
      return out;
    }
    if (typeof a !== 'object') {
      out.push(`${pathStr}: 值不同（legacy=${JSON.stringify(a)} modern=${JSON.stringify(b)}）`);
      return out;
    }
    if (Array.isArray(a) !== Array.isArray(b)) {
      out.push(`${pathStr}: 一个是数组另一个不是`);
      return out;
    }
    if (Array.isArray(a)) {
      if (a.length !== b.length) out.push(`${pathStr}: 长度不同（legacy=${a.length} modern=${b.length}）`);
      const n = Math.min(a.length, b.length);
      for (let i = 0; i < n; i++) diff(a[i], b[i], `${pathStr}[${i}]`, out, fnPairs);
      return out;
    }
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    const onlyA = ka.filter((k) => !(k in b));
    const onlyB = kb.filter((k) => !(k in a));
    for (const k of onlyA) out.push(`${pathStr}.${k}: 新实现缺失`);
    for (const k of onlyB) out.push(`${pathStr}.${k}: 新实现多出`);
    for (const k of ka) if (k in b) diff(a[k], b[k], `${pathStr}.${k}`, out, fnPairs);
    return out;
  }

  const fnPairs = [];
  // 深度比对时排除已声明的改名键（它们单独验证，见 A 段与 D 段）
  const legacyCmp = { ...legacy.GAME_CONFIG };
  const modernCmp = { ...modern.GAME_CONFIG };
  for (const k of Object.keys(DECLARED_RENAMES)) delete modernCmp[k];

  const diffs = diff(legacyCmp, modernCmp, 'GAME_CONFIG', [], fnPairs);

  const MAX_SHOW = 12;
  if (diffs.length === 0) {
    ok('深度比对：全部键值一致（0 处差异）');
  } else {
    fail(`深度比对：${diffs.length} 处差异`);
    for (const d of diffs.slice(0, MAX_SHOW)) info(d);
    if (diffs.length > MAX_SHOW) info(`… 另有 ${diffs.length - MAX_SHOW} 处`);
  }

  info(`发现 ${fnPairs.length} 对配置函数，交给行为比对`);

  // ==================================================================
  //  C. 配置函数的**行为**比对
  // ==================================================================
  if (fnPairs.length) {
    let bad = 0;
    let checked = 0;

    // 通用探针：用几组典型输入调用，比返回值
    const PROBES = [0, 1, 2, 3, 5, 10, 20];

    for (const { path: p, legacy: lf, modern: mf } of fnPairs) {
      // 单参数函数：用 PROBES 逐个试
      for (const v of PROBES) {
        let lr, mr, lThrew = false, mThrew = false;
        try { lr = lf(v); } catch { lThrew = true; }
        try { mr = mf(v); } catch { mThrew = true; }
        if (lThrew !== mThrew) {
          fail(`${p}(${v}): 抛错行为不同（legacy ${lThrew ? '抛' : '不抛'} / modern ${mThrew ? '抛' : '不抛'}）`);
          bad++;
          continue;
        }
        if (lThrew) continue;   // 都抛错，视为一致
        checked++;
        const lj = JSON.stringify(lr);
        const mj = JSON.stringify(mr);
        if (lj !== mj) {
          fail(`${p}(${v}): 返回不同（legacy=${lj} modern=${mj}）`);
          bad++;
        }
      }

      // 多参数函数：用典型组合再试
      const MULTI = [
        [1, 2], [5, 10], [10, 50], [0, 0],
        [10, 100, 3], [5, 20, 1],
      ];
      for (const args of MULTI) {
        let lr, mr, lThrew = false, mThrew = false;
        try { lr = lf(...args); } catch { lThrew = true; }
        try { mr = mf(...args); } catch { mThrew = true; }
        if (lThrew !== mThrew) {
          fail(`${p}(${args.join(',')}): 抛错行为不同`);
          bad++;
          continue;
        }
        if (lThrew) continue;
        checked++;
        const lj = JSON.stringify(lr);
        const mj = JSON.stringify(mr);
        if (lj !== mj) {
          fail(`${p}(${args.join(',')}): 返回不同（legacy=${lj} modern=${mj}）`);
          bad++;
        }
      }
    }

    if (bad === 0) ok(`${fnPairs.length} 个配置函数行为一致（共 ${checked} 次调用比对）`);
  }
}

// ==================================================================
//  D. 重复键语义
//
//  原 config.js 里 PERMANENT_UPGRADES 定义了两次，后者覆盖前者。
//  迁移后必须保持同一结果（GAME_CONFIG.PERMANENT_UPGRADES 指向第二次定义）。
// ==================================================================
{
  const lp = legacy.GAME_CONFIG.PERMANENT_UPGRADES;
  const mp = modern.GAME_CONFIG.PERMANENT_UPGRADES;
  if (!lp || !mp) {
    fail('PERMANENT_UPGRADES 缺失');
  } else {
    // 第二次定义的特征键：directions / starCoinMilestones
    assertBool(!!lp.directions, '原始 PERMANENT_UPGRADES 含 directions（= 第二次定义生效）');
    assertBool(!!mp.directions, '新 PERMANENT_UPGRADES 含 directions（= 第二次定义生效）');
    assertBool(!mp.damageBoost, '新 PERMANENT_UPGRADES 不含 damageBoost（死数据未生效，语义一致）');

    // 死数据被保留为 DEAD_PERMANENT_UPGRADES
    assertBool(!!modern.GAME_CONFIG.DEAD_PERMANENT_UPGRADES,
      '死数据保留为 DEAD_PERMANENT_UPGRADES（未因迁移丢失）');
    if (modern.GAME_CONFIG.DEAD_PERMANENT_UPGRADES) {
      const dead = modern.GAME_CONFIG.DEAD_PERMANENT_UPGRADES;
      assertBool(!!dead.damageBoost, 'DEAD_PERMANENT_UPGRADES 含原第一次定义的 damageBoost');
    }
  }
}

function assertBool(cond, m) { cond ? ok(m) : fail(m); }

// ==================================================================
//  E. mulberry32 行为一致（可复现随机）
// ==================================================================
{
  if (typeof legacy.mulberry32 !== 'function' || typeof modern.mulberry32 !== 'function') {
    fail('mulberry32 缺失');
  } else {
    let bad = 0;
    for (const seed of [0, 1, 42, 12345, -7]) {
      const la = legacy.mulberry32(seed);
      const ma = modern.mulberry32(seed);
      for (let i = 0; i < 10; i++) {
        const lv = la();
        const mv = ma();
        if (lv !== mv) { fail(`mulberry32(${seed}) 第 ${i} 个值不同：${lv} vs ${mv}`); bad++; break; }
      }
    }
    if (!bad) ok('mulberry32 对 5 个种子的前 10 个值完全一致');
  }
}

// ==================================================================
//  F. 与 shop.ts 的交叉校验
//
//  shop.ts 已独立迁移了生效的 PERMANENT_UPGRADES。
//  两处必须一致，否则"哪个是真的"就成了隐患。
// ==================================================================
{
  const shopSrc = fs.readFileSync(path.join(root, 'src/data/shop.ts'), 'utf8');
  const i = shopSrc.indexOf('export const PERMANENT_UPGRADES = {');
  if (i < 0) {
    fail('shop.ts 里找不到 PERMANENT_UPGRADES');
  } else {
    let j = shopSrc.indexOf('{', i);
    let depth = 0;
    let end = j;
    for (; end < shopSrc.length; end++) {
      if (shopSrc[end] === '{') depth++;
      else if (shopSrc[end] === '}') { depth--; if (depth === 0) break; }
    }
    const literal = shopSrc.slice(j, end + 1);
    let shopVal = null;
    try {
      shopVal = new Function('return ' + literal)();
    } catch (e) {
      fail('shop.ts 的 PERMANENT_UPGRADES 字面量无法求值：' + e.message);
    }
    if (shopVal) {
      const a = JSON.stringify(shopVal);
      const b = JSON.stringify(modern.GAME_CONFIG.PERMANENT_UPGRADES);
      if (a === b) ok('shop.ts 与 game-config.ts 的 PERMANENT_UPGRADES 完全一致');
      else {
        fail('shop.ts 与 game-config.ts 的 PERMANENT_UPGRADES 不一致（两处定义分叉）');
        info(`shop:    ${a.slice(0, 200)}`);
        info(`config:  ${b.slice(0, 200)}`);
      }
    }
  }
}

if (errors) {
  console.error(`\n${errors} config parity assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nConfig parity verification passed');
