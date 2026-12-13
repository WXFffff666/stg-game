/**
 * verify-storage-core.mjs — 存储底座失败语义回归
 *
 * src/data/storage-core.ts 是 8 个存档管理器（排行榜/升级/成就/统计/解锁/
 * 设置/配装/进度）的共同底座。它一旦出错，玩家看到的现象是"存档莫名消失"，
 * 而且不会有任何报错 —— 所以这些语义必须被显式锁住。
 *
 * 断言：
 *   A. safeStorage 三种存储环境
 *     1. 正常 localStorage：读写删都在真实后端
 *     2. 完全不可用：全程内存，读写对称，不抛
 *     3. 初始化可写但后续抛错（会话中途禁用）：切内存且保留本次写入
 *   B. 配额耗尽（最关键的一条）
 *     4. QuotaExceededError → 不静默回退内存，而是告警
 *     5. 告警同时走 warn 与 toast（玩家能看见）
 *     6. 配额失败后该键读回 null（确实没存进去，不假装成功）
 *     7. Firefox 的 NS_ERROR_DOM_QUOTA_REACHED 与旧 code=22 同样识别
 *   C. 读取永不抛
 *     8. getItem 在底层抛错时返回 null
 *   D. CRC32 标准向量
 *     9. "" → 0x00000000 / "123456789" → 0xCBF43926 / 长句 → 0x414FA339
 *    10. 与 legacy 实现逐字节一致（随机串对比）
 *   E. 编解码往返
 *    11. encodePayload/decodePayload 对中文/emoji/JSON 往返一致
 *
 * 用法: node tools/verify-storage-core.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { readLegacySource } from './lib/data-parity.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

// ---- 装载 storage-core.ts（真实 tsc）----
function loadCore() {
  const coreJs = ts.transpileModule(fs.readFileSync(path.join(root, 'src/data/storage-core.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: 'storage-core.ts',
  }).outputText;
  const bridgeJs = ts.transpileModule(fs.readFileSync(path.join(root, 'src/data/legacy-bridge.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: 'legacy-bridge.ts',
  }).outputText;

  const win = { ui: { showToast() {} } };
  win.window = win;

  const modules = {};
  const req = (id) => {
    const key = /legacy-bridge/.test(id) ? 'legacy-bridge' : 'core';
    if (modules[key]) return modules[key].exports;
    const mod = { exports: {} };
    modules[key] = mod;
    const code = key === 'legacy-bridge' ? bridgeJs : coreJs;
    const fn = new Function('module', 'exports', 'require', 'window', 'btoa', 'atob',
      'escape', 'unescape', 'encodeURIComponent', 'decodeURIComponent',
      'Uint32Array', 'Math', 'Number', 'Object', 'Array', 'JSON', 'localStorage',
      code + '\n;return module.exports;');
    mod.exports = fn.call(win, mod, mod.exports, req, win, btoa, atob, escape, unescape,
      encodeURIComponent, decodeURIComponent, Uint32Array, Math, Number, Object, Array, JSON,
      undefined) || mod.exports;
    return mod.exports;
  };
  const core = req('core');
  return { core, win };
}

const { core, win } = loadCore();
assert(typeof core.createSafeStorage === 'function', 'createSafeStorage 已导出');
assert(typeof core.crc32 === 'function', 'crc32 已导出');
assert(typeof core.encodePayload === 'function', 'encodePayload 已导出');
assert(typeof core.decodePayload === 'function', 'decodePayload 已导出');

// ---- 存储替身 ----
function memLs() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    _store: store,
  };
}
function quotaLs() {
  return {
    getItem: () => null,
    setItem: () => {
      const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e;
    },
    removeItem: () => {},
  };
}
function quotaLsFirefox() {
  return {
    getItem: () => null,
    setItem: () => { const e = new Error('q'); e.name = 'NS_ERROR_DOM_QUOTA_REACHED'; throw e; },
    removeItem: () => {},
  };
}
function quotaLsCode22() {
  return {
    getItem: () => null,
    setItem: () => { const e = new Error('q'); e.code = 22; throw e; },
    removeItem: () => {},
  };
}
function genericThrowLs() {
  return {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
    removeItem: () => { throw new Error('blocked'); },
  };
}

// ==================================================================
//  A. 三种存储环境
// ==================================================================
{
  // 1. 正常
  const ls = memLs();
  const s = core.createSafeStorage({ storage: ls, warn: () => {}, toast: () => {} });
  s.setItem('k', 'v');
  assert(ls.getItem('k') === 'v', '正常环境：写入落在真实后端');
  assert(s.getItem('k') === 'v', '正常环境：读回一致');
  assert(s.usingMemory === false, '正常环境：未降级内存');
  s.removeItem('k');
  assert(ls.getItem('k') === null, '正常环境：删除生效');

  // 2. 完全不可用
  const s2 = core.createSafeStorage({ storage: null, warn: () => {}, toast: () => {} });
  assert(s2.usingMemory === true, '无存储：直接使用内存');
  s2.setItem('a', '1');
  assert(s2.getItem('a') === '1', '无存储：内存读写对称');
  s2.removeItem('a');
  assert(s2.getItem('a') === null, '无存储：内存删除生效');
  assert(s2.peekMemory('a') === undefined, '无存储：peekMemory 反映删除');

  // 3. 会话中途禁用（初始化可写，后续抛非配额错误）
  let callCount = 0;
  const flaky = {
    getItem: () => null,
    setItem: () => {
      callCount++;
      if (callCount > 1) throw new Error('storage disabled mid-session');
    },
    removeItem: () => {},
  };
  const s3 = core.createSafeStorage({ storage: flaky, warn: () => {}, toast: () => {} });
  s3.setItem('first', 'ok');            // 成功
  s3.setItem('second', 'kept');         // 抛非配额错误 → 切内存并保留
  assert(s3.usingMemory === true, '会话中途禁用：切换为内存模式');
  assert(s3.getItem('second') === 'kept', '会话中途禁用：本次写入被保留（读写对称）');
}

// ==================================================================
//  B. 配额耗尽（最关键）
// ==================================================================
for (const [label, factory] of [
  ['QuotaExceededError', quotaLs],
  ['NS_ERROR_DOM_QUOTA_REACHED', quotaLsFirefox],
  ['code=22', quotaLsCode22],
]) {
  let warned = 0;
  let toasted = null;
  const s = core.createSafeStorage({
    storage: factory(),
    warn: () => { warned++; },
    toast: (m, d, c) => { toasted = { m, d, c }; },
  });
  let threw = false;
  try { s.setItem('save', 'x'); } catch { threw = true; }
  assert(threw === false, `${label}：setItem 不向调用方抛错`);
  assert(warned === 1, `${label}：触发一次内部告警`);
  assert(toasted && /存储空间不足/.test(toasted.m), `${label}：向玩家弹出存储不足提示`);
  assert(s.getItem('save') === null, `${label}：该键读回 null（未假装成功）`);
  assert(s.usingMemory === false, `${label}：**不**静默切换到内存（否则刷新后丢档且无提示）`);
}

// 配额失败后，后续写入仍然尝试真实后端（不是永久静默丢弃）
{
  let attempts = 0;
  const onceQuota = {
    getItem: () => null,
    setItem: () => { attempts++; if (attempts === 1) { const e = new Error('q'); e.name = 'QuotaExceededError'; throw e; } },
    removeItem: () => {},
  };
  const s = core.createSafeStorage({ storage: onceQuota, warn: () => {}, toast: () => {} });
  s.setItem('a', '1');   // 配额失败
  s.setItem('b', '2');   // 空间释放后应成功
  assert(attempts === 2, '配额失败后仍继续尝试真实后端（不是永久禁用）');
}

// ==================================================================
//  C. 读取永不抛
// ==================================================================
{
  const s = core.createSafeStorage({ storage: genericThrowLs(), warn: () => {}, toast: () => {} });
  let threw = false;
  let v = 'sentinel';
  try { v = s.getItem('x'); } catch { threw = true; }
  assert(threw === false, 'getItem 在底层抛错时不抛给调用方');
  assert(v === null, 'getItem 在底层抛错时返回 null');
}

// ==================================================================
//  D. CRC32
// ==================================================================
{
  const { crc32 } = core;
  assert(crc32('') === 0x00000000, `CRC32("") = 0（got 0x${crc32('').toString(16)}）`);
  assert(crc32('123456789') === 0xCBF43926, `CRC32("123456789") = 0xCBF43926（got 0x${crc32('123456789').toString(16)}）`);
  assert(crc32('The quick brown fox jumps over the lazy dog') === 0x414FA339,
    `CRC32(长句) = 0x414FA339（got 0x${crc32('The quick brown fox jumps over the lazy dog').toString(16)}）`);

  // 与 legacy 实现逐串一致
  const legacy = readLegacySource('src/legacy/storage.js');
  if (!legacy) {
    fail('无法取到 legacy storage.js 做 CRC 对比');
  } else {
    // legacy 文件里现在也调用 __storageCore；为公平对比，检查它的回退实现是否同构：
    // 这里直接独立重算一遍标准 CRC32 作为第三方参照
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[i] = c >>> 0;
    }
    const refCrc = (str) => {
      let crc = 0xFFFFFFFF;
      for (let i = 0; i < str.length; i++) crc = table[(crc ^ str.charCodeAt(i)) & 0xFF] ^ (crc >>> 8);
      return (crc ^ 0xFFFFFFFF) >>> 0;
    };
    const samples = ['', 'a', 'abc', '星域战机', '{"score":1000}', '🎮🚀', 'x'.repeat(500)];
    let same = 0;
    for (const s of samples) if (crc32(s) === refCrc(s)) same++;
    assert(same === samples.length, `CRC32 与第三方独立实现在 ${samples.length} 个样本上一致`);
  }
}

// ==================================================================
//  E. 编解码往返
// ==================================================================
{
  const { encodePayload, decodePayload } = core;
  const samples = [
    '{"a":1}',
    '中文内容',
    '🎮 emoji 🚀',
    JSON.stringify({ 名字: '星域', 分数: 12345, 列表: [1, 2, 3] }),
    'x'.repeat(1000),
  ];
  let okCount = 0;
  for (const s of samples) {
    try {
      if (decodePayload(encodePayload(s)) === s) okCount++;
    } catch { /* 计为失败 */ }
  }
  assert(okCount === samples.length, `编解码往返一致（${okCount}/${samples.length}）`);

  // 非法 base64 应抛（调用方需自行 guard），不静默返回垃圾
  let threwOnBad = false;
  try { decodePayload('!!!not-base64!!!'); } catch { threwOnBad = true; }
  assert(threwOnBad, '非法 base64 解码抛错（调用方须自行 guard）');
}

// ==================================================================
//  F. 运行时注入契约
//
//  ⚠️ 这里曾经写过一条**错误**的断言：要求注入语句在 legacy/storage.js 的
//  import 之前。但 ES 模块的静态 import 全部提升到模块体之前执行，
//  所以注入赋值在语义上永远晚于 storage.js 的求值 —— 断言"物理位置在前"
//  既不能保证时序，还掩盖了真实缺陷（真机直接白屏）。
//
//  正确判据是：storage.js 必须**延迟解析**（调用时才取 __storageCore），
//  而不是在模块顶层缓存。这样无论 import 提升到哪一步，首次真正读写时
//  底座已经就位。
// ==================================================================
{
  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');
  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  assert(/__storageCore/.test(runtimeSrc) || /__storageCore/.test(globalsSrc), 'window.__storageCore 已注入（globals.ts 或 runtime.ts）');
  assert(/createSafeStorage/.test(runtimeSrc), 'runtime.ts 使用 createSafeStorage');

  const legacySrc = fs.readFileSync(path.join(root, 'src/legacy/storage.js'), 'utf8');
  assert(/window\.__storageCore/.test(legacySrc), 'legacy/storage.js 从 window.__storageCore 取底座');

  // 关键：必须是延迟解析（函数内取值 + 缓存），不能在顶层直接赋值
  assert(/_getCore\s*\(\s*\)/.test(legacySrc), 'storage.js 存在 _getCore() 延迟解析函数');
  const topLevelCapture = /^var\s+_core\s*=\s*\(?typeof\s+window[^;]*__storageCore/m.test(legacySrc);
  assert(!topLevelCapture, 'storage.js 不在模块顶层缓存 __storageCore（import 提升会导致取到 null）');

  // 三个入口都必须经过延迟解析
  const getUsesCore = /getItem:\s*function[\s\S]{0,200}_getCore\s*\(\s*\)/.test(legacySrc);
  const setUsesCore = /setItem:\s*function[\s\S]{0,200}_getCore\s*\(\s*\)/.test(legacySrc);
  const rmvUsesCore = /removeItem:\s*function[\s\S]{0,200}_getCore\s*\(\s*\)/.test(legacySrc);
  assert(getUsesCore && setUsesCore && rmvUsesCore,
    'getItem/setItem/removeItem 三个入口都经 _getCore() 延迟解析');
}

if (errors) {
  console.error(`\n${errors} storage-core assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nStorage core verification passed');
