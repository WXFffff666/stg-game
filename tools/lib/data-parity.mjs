/**
 * data-parity.mjs — 数据模块迁移的零漂移比对工具（可复用）
 *
 * 为什么单独立一个工具：纯数据迁移最容易出的事不是编译错误，而是**手抄漂移**
 * （漏字段 / 数值抄错 / 顺序错行）。这类错误不报错、不掉帧，只让某个流派或
 * 某件武器静默变弱或失效，靠玩几乎发现不了。
 *
 * 用法（在门禁脚本里）：
 *
 *   import { compareTables, loadLegacyGlobal, loadTsExport } from './lib/data-parity.mjs';
 *
 *   const legacy = loadLegacyGlobal({
 *     gitPath: 'src/legacy/faction-weapon-mods.js',
 *     globalName: 'FACTION_BULLET_MODS',
 *   });
 *   const next = loadTsExport({
 *     tsPath: 'src/data/faction-weapon-mods.ts',
 *     exportName: 'FACTION_BULLET_MODS',
 *   });
 *   const report = compareTables(legacy, next);
 *   if (!report.equal) throw new Error(report.summary());
 *
 * 设计约束：
 *   - legacy 侧从 **git 历史**取原始文件（迁移后工作区里通常已删除）
 *   - TS 侧用 **真实 tsc 编译器**转译（与构建产物一致，不用正则剥类型）
 *   - 比对是深比对：键集合 + 每个键的字段集合 + 每个字段的值（Object.is）
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const REPO_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * 从 git 历史取出某文件"迁移前"的内容。
 *
 * 优先顺序很关键（踩过坑）：
 *   1. **工作区**：迁移尚未删除文件时，工作区版本就是事实。
 *   2. **HEAD:path**：迁移已删除但尚未提交时，HEAD 里还是迁移前的版本。
 *      这是最常见的情况 —— 直接把文件删了跑门禁。
 *   3. **lastCommit:path**：文件在更早的提交里被删除时，取它最后一次存在的版本。
 *   4. **lastCommit^:path**：兜底（若 lastCommit 本身是删除提交）。
 *
 * 早期实现对 2/3 处理错了：直接用了 `lastCommit^:path`，拿到的是**再往前一个
 * 提交**的版本，于是在数据被后续提交更新过的情况下会产生一堆假漂移。
 */
export function readLegacySource(relPath) {
  const abs = path.join(REPO_ROOT, relPath);
  if (fs.existsSync(abs)) {
    return { src: fs.readFileSync(abs, 'utf8'), from: 'worktree' };
  }

  const tryShow = (ref) => {
    try {
      return execFileSync('git', ['show', ref], { cwd: REPO_ROOT, encoding: 'utf8' });
    } catch {
      return null;
    }
  };

  // 2. HEAD 里仍存在（迁移删除尚未提交）
  const headSrc = tryShow(`HEAD:${relPath}`);
  if (headSrc) return { src: headSrc, from: 'HEAD' };

  // 3. 最后一次改动该文件的提交里，它仍存在
  let lastSha = '';
  try {
    lastSha = execFileSync('git', ['log', '-1', '--format=%H', '--', relPath], {
      cwd: REPO_ROOT, encoding: 'utf8',
    }).trim();
  } catch {
    return null;
  }
  if (!lastSha) return null;

  const atLast = tryShow(`${lastSha}:${relPath}`);
  if (atLast) return { src: atLast, from: `git ${lastSha.slice(0, 7)}` };

  // 4. lastSha 本身是删除提交 → 取父提交
  const atParent = tryShow(`${lastSha}^:${relPath}`);
  if (atParent) return { src: atParent, from: `git ${lastSha.slice(0, 7)}^` };

  return null;
}

/**
 * 在 VM 里执行 legacy 脚本，取出它挂到 window 上的全局。
 * @returns {{ value: unknown, from: string } | null}
 */
export function loadLegacyGlobal({ gitPath, globalName }) {
  const got = readLegacySource(gitPath);
  if (!got) return null;
  const sandbox = { console, Math, Number, Object, Array, JSON, String, Boolean, Date, Map, Set };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  try {
    vm.runInContext(got.src, sandbox, { filename: path.basename(gitPath) });
  } catch {
    return null;
  }
  const value = sandbox.window[globalName];
  if (value === undefined) return null;
  return { value, from: got.from };
}

/** 用真实 tsc 转译并执行 TS 模块，取指定导出。 */
export function loadTsExport({ tsPath, exportName }) {
  const abs = path.join(REPO_ROOT, tsPath);
  const jsSrc = ts.transpileModule(fs.readFileSync(abs, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: path.basename(tsPath),
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', 'console', jsSrc + '\n;return module.exports;');
  const out = fn.call({}, mod, mod.exports, () => ({}), console) || mod.exports;
  return out[exportName];
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * 深比对两张表。
 * @returns {{ equal: boolean, diffs: string[], missing: string[], extra: string[], summary: () => string }}
 */
export function compareTables(legacyTable, nextTable) {
  const diffs = [];
  const missing = [];
  const extra = [];

  if (!isPlainObject(legacyTable) || !isPlainObject(nextTable)) {
    return {
      equal: false,
      diffs: ['两侧不都是表对象'],
      missing: [],
      extra: [],
      summary: () => '数据表结构不合法，无法比对',
    };
  }

  const aKeys = Object.keys(legacyTable);
  const bKeys = Object.keys(nextTable);
  for (const k of aKeys) if (!(k in nextTable)) missing.push(k);
  for (const k of bKeys) if (!(k in legacyTable)) extra.push(k);

  for (const id of aKeys) {
    if (!(id in nextTable)) continue;
    const a = legacyTable[id];
    const b = nextTable[id];
    if (!isPlainObject(a) || !isPlainObject(b)) {
      if (!Object.is(a, b)) diffs.push(`${id}: legacy=${JSON.stringify(a)} vs new=${JSON.stringify(b)}`);
      continue;
    }
    const ak = Object.keys(a).sort();
    const bk = Object.keys(b).sort();
    if (ak.join(',') !== bk.join(',')) {
      diffs.push(`${id}: 字段集合不同 legacy[${ak.join(',')}] vs new[${bk.join(',')}]`);
      continue;
    }
    for (const f of ak) {
      if (!Object.is(a[f], b[f])) diffs.push(`${id}.${f}: legacy=${a[f]} vs new=${b[f]}`);
    }
  }

  const equal = missing.length === 0 && extra.length === 0 && diffs.length === 0;
  return {
    equal, diffs, missing, extra,
    summary() {
      const parts = [];
      if (missing.length) parts.push(`缺 ${missing.length} 个键: ${missing.slice(0, 10).join(',')}`);
      if (extra.length) parts.push(`多 ${extra.length} 个键: ${extra.slice(0, 10).join(',')}`);
      if (diffs.length) parts.push(`${diffs.length} 处漂移: ${diffs.slice(0, 10).join(' | ')}`);
      return parts.length ? parts.join('；') : '零漂移';
    },
  };
}
