#!/usr/bin/env node
/**
 * verify-data.mjs — 数据迁移完整性校验
 *
 * 职责: 对比**迁移前的原始配置**与 src/data 聚合的 GAME_CONFIG, 逐字段深度比对,
 *      输出差异清单; 0 差异为 PASS。
 *
 * ⚠️ v3.1.19：config.js 本身也已迁到 src/data/game-config.ts，所以对照基准
 * 不再是"工作区里的 legacy 文件"（它已经不存在），而是 **git 历史里的原始实现**。
 * 这样才能继续证明"迁移没改数据"。
 *
 * 加载方式:
 *  1. 原始实现: `git show HEAD~N:src/legacy/config.js`（取最后一次存在的提交），
 *     剥掉 TS 无关的包装后 vm 求值；
 *  2. src/data: Node 原生 type-stripping 直接 import src/data/index.ts。
 *
 * 函数字段约定: 配置里有运行时函数(effectDesc/statMod/costFormula/starCoinFormula/
 * calc 系列缩放函数等), 属逻辑而非数据; 比对时这类路径记为「预期函数排除」,
 * 不计入差异 —— 它们的行为一致性由 verify-config-parity 单独验证。
 *
 * 用法: node tools/verify-data.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_INDEX = path.join(ROOT, 'src', 'data', 'index.ts');

// ---------- 1. 加载迁移前的原始实现（来自 git 历史） ----------
function readOriginalConfig() {
  /*
   * 从 git 历史找最后一次存在 config.js 的提交。
   *
   * 迁移后该文件已删除，而且之后又有多轮迁移提交，所以不能只往前探几层。
   * 先试 HEAD~1..HEAD~30；都不中就用 `git log --all -- path` 兜底。
   */
  const refs = ['HEAD:src/legacy/config.js'];
  for (let d = 1; d <= 30; d++) refs.push(`HEAD~${d}:src/legacy/config.js`);
  for (const ref of refs) {
    try {
      const out = execFileSync('git', ['show', ref], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      if (out && out.includes('const GAME_CONFIG')) {
        console.log(`原始实现取自 ${ref}`);
        return out;
      }
    } catch { /* 该 ref 无此文件 */ }
  }

  try {
    const log = execFileSync('git', ['log', '--all', '--format=%H', '--', 'src/legacy/config.js'],
      { cwd: ROOT, encoding: 'utf8' });
    for (const sha of log.split('\n').map((s) => s.trim()).filter(Boolean)) {
      try {
        const out = execFileSync('git', ['show', `${sha}:src/legacy/config.js`],
          { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        if (out && out.includes('const GAME_CONFIG')) {
          console.log(`原始实现取自提交 ${sha.slice(0, 8)}`);
          return out;
        }
      } catch { /* 该提交无此文件 */ }
    }
  } catch { /* git log 失败 */ }

  return null;
}

const src = readOriginalConfig();
if (!src) {
  console.error('FAIL: 无法从 git 历史取到迁移前的 src/legacy/config.js');
  process.exit(1);
}
const sandbox = { window: {}, console };
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: 'config.js' });
const legacy = sandbox.window.GAME_CONFIG;
if (!legacy || typeof legacy !== 'object') {
  console.error('FAIL: window.GAME_CONFIG not found after running original config.js');
  process.exit(1);
}

// ---------- 2. 加载 src/data（Node type-stripping） ----------
let data;
try {
  ({ GAME_CONFIG: data } = await import(pathToFileURL(DATA_INDEX).href));
} catch (err) {
  console.error('FAIL: 无法通过 Node type-stripping 加载 src/data/index.ts');
  console.error(String(err).split('\n').slice(0, 8).join('\n'));
  console.error('提示: 若 Node < 23.6, 请用 `node --experimental-strip-types tools/verify-data.mjs` 运行');
  process.exit(1);
}

// ---------- 3. 递归比对 ----------
const diffs = []; // { path, msg }
const funcExclusions = []; // 函数字段路径（预期留在 legacy）
let comparedNodes = 0;

function compare(legacyVal, dataVal, p) {
  comparedNodes++;
  // legacy 侧是函数 → 预期排除（数据侧应无此字段）
  if (typeof legacyVal === 'function') {
    if (dataVal === undefined) {
      funcExclusions.push(p);
      return;
    }
    if (typeof dataVal === 'function') {
      // 双方都是函数: 不比对行为, 仅记录
      funcExclusions.push(`${p} (legacy+data 均为函数)`);
      return;
    }
    diffs.push({ path: p, msg: `legacy 为函数但 data 为值: ${JSON.stringify(dataVal)?.slice(0, 60)}` });
    return;
  }
  if (typeof dataVal === 'function') {
    diffs.push({ path: p, msg: 'data 为函数但 legacy 为值' });
    return;
  }
  if (legacyVal === null || dataVal === null) {
    if (legacyVal !== dataVal) diffs.push({ path: p, msg: `${JSON.stringify(legacyVal)} vs ${JSON.stringify(dataVal)}` });
    return;
  }
  if (typeof legacyVal === 'object') {
    if (typeof dataVal !== 'object') {
      diffs.push({ path: p, msg: `legacy 为对象但 data 为 ${typeof dataVal}` });
      return;
    }
    if (Array.isArray(legacyVal)) {
      if (!Array.isArray(dataVal)) {
        diffs.push({ path: p, msg: 'legacy 为数组但 data 不是' });
        return;
      }
      if (legacyVal.length !== dataVal.length) {
        diffs.push({ path: p, msg: `数组长度 ${legacyVal.length} vs ${dataVal.length}` });
        return;
      }
      for (let i = 0; i < legacyVal.length; i++) compare(legacyVal[i], dataVal[i], `${p}[${i}]`);
      return;
    }
    // 普通对象: 并集键遍历
    const keys = new Set([...Object.keys(legacyVal), ...Object.keys(dataVal)]);
    for (const k of keys) {
      const lv = legacyVal[k];
      const dv = dataVal[k];
      if (typeof lv === 'function') {
        compare(lv, dv, `${p}.${k}`);
        continue;
      }
      if (!(k in legacyVal)) {
        diffs.push({ path: `${p}.${k}`, msg: 'data 多出的键' });
        continue;
      }
      if (!(k in dataVal)) {
        diffs.push({ path: `${p}.${k}`, msg: 'data 缺失的键' });
        continue;
      }
      compare(lv, dv, `${p}.${k}`);
    }
    return;
  }
  // 原始值
  if (legacyVal !== dataVal) {
    if (!(legacyVal !== legacyVal && dataVal !== dataVal)) {
      diffs.push({ path: p, msg: `${JSON.stringify(legacyVal)} vs ${JSON.stringify(dataVal)}` });
    }
  }
}

const legacyKeys = Object.keys(legacy);
const dataKeys = Object.keys(data);
compare(legacy, data, 'GAME_CONFIG');

// ---------- 4. 汇总输出 ----------
console.log('===== verify-data: src/data ↔ src/legacy/config.js =====');
console.log(`legacy 顶层键(${legacyKeys.length}): ${legacyKeys.join(', ')}`);
console.log(`data   顶层键(${dataKeys.length}): ${dataKeys.join(', ')}`);
console.log(`比对节点数: ${comparedNodes}`);
console.log(`函数字段(预期留在 legacy, 未迁移): ${funcExclusions.length}`);
for (const f of funcExclusions) console.log(`  - ${f}`);
console.log(`数据差异数: ${diffs.length}`);
for (const d of diffs) console.log(`  [DIFF] ${d.path}: ${d.msg}`);

const keySetDiff = legacyKeys.length !== dataKeys.length ||
  new Set(legacyKeys).size !== new Set(dataKeys).size ||
  legacyKeys.some((k) => !dataKeys.includes(k)) ||
  dataKeys.some((k) => !legacyKeys.includes(k));

if (diffs.length === 0 && !keySetDiff) {
  console.log('RESULT: PASS — 数据逐字段一致, 0 差异');
  process.exit(0);
} else {
  console.log('RESULT: FAIL — 存在数据差异');
  process.exit(1);
}
