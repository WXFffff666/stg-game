/**
 * W5-47 verification script — storage hardening（对齐 v3.0.1 现行 API）。
 *
 * 历史说明: 本脚本原按 v2 的 `StorageManager.saveGame/loadGame` 写；那对方法在
 * commit 613a899「删除掉落捡拾系统…清理死代码(saveGame/playShoot)」中已被移除，
 * 于是脚本长期抛 `SM.saveGame is not a function` 而变红。现行存档面是
 * `LeaderboardManager` / `UpgradeManager` / `StorageManager(clearSave|hasSave)`，
 * 校验与防篡改逻辑仍然重要，因此改为对真实存在的 API 做同样的断言。
 *
 * 在沙箱 VM 中加载真实 src/legacy/storage.js，断言：
 *   1. CRC-32 与标准已知向量一致
 *   2. LeaderboardManager: 写入 → 读回 → 校验和/版本/编码三重防线
 *   3. 篡改 checksum / 篡改 payload 数据 → 均被拒绝（读回空榜）
 *   4. 未来版本 (v > _VERSION) 被拒绝
 *   5. LeaderboardManager.saveScore 同名取高分、按分数降序、裁剪上限
 *   6. UpgradeManager: 写读往返 + 篡改拒绝 + addStarCoins 不下溢
 *   7. StorageManager.clearSave/hasSave 闭环
 *   8. localStorage 抛错时不影响模块可用性（不抛出到调用方）
 *
 * Run: node tools/verify-w5-47.mjs
 * Exit code 0 = all checks green.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, basename } from 'node:path';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { tsToScript } from './ts-strip.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const storageSrc = readFileSync(join(root, 'src', 'legacy', 'storage.js'), 'utf8');

const failures = [];
function check(name, cond, detail) {
  if (cond) console.log(`  PASS  ${name}`);
  else { failures.push(name); console.log(`  FAIL  ${name}  ${detail || ''}`); }
}

// ------------------------------------------------------------------
//  Sandbox factory: browser globals storage.js depends on
// ------------------------------------------------------------------
// v3.1.4: storage.js 的存储底座（_safeStorage / _crc32）已迁到
// src/data/storage-core.ts，运行时由 src/app/runtime.ts 注入到 window.__storageCore。
// 这里必须按**真实链路**注入，而不是只加载 storage.js —— 否则会走到文件内的
// 最小回退实现，测到的就不是生产路径。
function loadStorageCore(localStorageImpl, extra = {}) {
  const corePath = path.join(root, 'src', 'data', 'storage-core.ts');
  const bridgePath = path.join(root, 'src', 'data', 'legacy-bridge.ts');
  const transpile = (p) => ts.transpileModule(fs.readFileSync(p, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: path.basename(p),
  }).outputText;

  const coreJs = transpile(corePath);
  const bridgeJs = transpile(bridgePath);

  const win = {
    localStorage: localStorageImpl,
    ...extra,
  };
  win.window = win;

  const modules = {};
  const requireShim = (id) => {
    const key = /legacy-bridge/.test(id) ? 'legacy-bridge' : id;
    if (modules[key]) return modules[key].exports;
    const mod = { exports: {} };
    modules[key] = mod;
    const code = key === 'legacy-bridge' ? bridgeJs : coreJs;
    const fn = new Function('module', 'exports', 'require', 'window', 'console',
      'localStorage', 'btoa', 'atob', 'escape', 'unescape', 'encodeURIComponent',
      'decodeURIComponent', 'Uint32Array', 'Math', 'Number', 'Object', 'Array', 'JSON',
      code + '\n;return module.exports;');
    mod.exports = fn.call(win, mod, mod.exports, requireShim, win, console,
      localStorageImpl, btoa, atob, escape, unescape, encodeURIComponent,
      decodeURIComponent, Uint32Array, Math, Number, Object, Array, JSON) || mod.exports;
    return mod.exports;
  };

  const core = requireShim('storage-core');
  const coreExports = {
    safeStorage: core.createSafeStorage({
      storage: localStorageImpl,
      warn: () => {},
      toast: (m) => { if (win.ui && win.ui.showToast) win.ui.showToast(m); },
    }),
    crc32: core.crc32,
    encodePayload: core.encodePayload,
    decodePayload: core.decodePayload,
  };

  /*
   * 同时把 __versionedStore 挂到 sandbox 上（v3.1.27）。
   *
   * 6 个存储管理器通过 _getStore() 读 window.__versionedStore 来构造
   * VersionedStore 实例。真实运行时由 globals.ts 注入，这里必须补 ——
   * 否则 _store() 返回 null，各管理器走内联回落，而回落的校验和函数
   * 也在 versioned-store 里，会连锁失败。
   */
  const vsPath = path.join(root, 'src', 'data', 'versioned-store.ts');
  const vsJs = ts.transpileModule(fs.readFileSync(vsPath, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: 'versioned-store.ts',
  }).outputText;
  {
    const mod = { exports: {} };
    const fn = new Function('module', 'exports', 'require', 'window', 'console',
      'btoa', 'atob', 'escape', 'unescape', 'encodeURIComponent', 'decodeURIComponent',
      'Math', 'Number', 'Object', 'Array', 'JSON', 'isNaN', 'parseInt', 'parseFloat',
      vsJs + '\n;return module.exports;');
    const vsExports = fn(mod, mod.exports, () => ({}), win, console,
      btoa, atob, escape, unescape, encodeURIComponent, decodeURIComponent,
      Math, Number, Object, Array, JSON, isNaN, parseInt, parseFloat) || mod.exports;
    win.__versionedStore = vsExports;
    coreExports.__versionedStore = vsExports;
  }

  return coreExports;
}

function makeSandbox(localStorageImpl, extra = {}) {
  const sandbox = {
    console,
    btoa, atob, escape, unescape, encodeURIComponent, decodeURIComponent,
    Map, Set, Date, Math, JSON, Object, Array, String, Number, parseInt, parseFloat, isNaN,
    Uint32Array,
    localStorage: localStorageImpl,
    ...extra,
  };
  sandbox.window = sandbox; // storage.js exports to window.*
  // 注入存储底座（真实链路：runtime.ts 在 storage.js 之前完成注入）
  sandbox.__storageCore = loadStorageCore(localStorageImpl, extra);
  /*
   * 注入 6 个存储管理器的 TS 实现（v3.1.27）。
   *
   * storage.js 现在是纯门面：它从 window.__storageManagers 取实现再挂回
   * window.X。真实运行时由 globals.ts 注入，这里必须手动补 ——
   * 否则门面拿到空对象，LB.saveScore 就是 undefined（本轮踩到）。
   *
   * ⚠️ 必须在 vm.createContext 之后执行：loadStorageManagers 内部要用
   * vm.runInContext，而它要求第一个参数是已 contextify 的对象
   * （本轮踩过 ERR_INVALID_ARG_TYPE）。
   */
  vm.createContext(sandbox);
  sandbox.__storageManagers = loadStorageManagers(sandbox);
  vm.runInContext(storageSrc, sandbox);
  return sandbox;
}

/**
 * 把 src/data/storage-managers.ts 剥成可执行脚本并装进给定沙箱。
 *
 * 用共享的 tsToScript（TypeScript transpiler）而不是手写正则 ——
 * 多行返回类型注解、泛型、可选参数都会让正则失效（前几轮已踩过多次）。
 */
function loadStorageManagers(sandbox) {
  const code = tsToScript(path.join(root, 'src/data/storage-managers.ts'), {
    expose: [
      'LeaderboardManager', 'UpgradeManager', 'AchievementManager',
      'StatsManager', 'UnlockManager', 'SettingsManager',
    ],
  });
  // 在**同一个**沙箱里执行：管理器的 __deps() 要读 sandbox 上的
  // __storageCore / __versionedStore / GAME_CONFIG
  vm.runInContext(code, sandbox, { filename: 'storage-managers.js' });
  return {
    LeaderboardManager: sandbox.LeaderboardManager,
    UpgradeManager: sandbox.UpgradeManager,
    AchievementManager: sandbox.AchievementManager,
    StatsManager: sandbox.StatsManager,
    UnlockManager: sandbox.UnlockManager,
    SettingsManager: sandbox.SettingsManager,
  };
}

function memoryLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    _store: store,
  };
}

function throwingLocalStorage() {
  return {
    getItem: () => { const e = new Error('storage disabled'); throw e; },
    setItem: () => { const e = new Error('storage disabled'); throw e; },
    removeItem: () => { const e = new Error('storage disabled'); throw e; },
  };
}

function encodeData(jsonStr) {
  return btoa(unescape(encodeURIComponent(jsonStr)));
}

// ------------------------------------------------------------------
//  Tests
// ------------------------------------------------------------------

// 1. CRC-32 known vectors（storage.js 内部的 CRC32 实现）
{
  const sb = makeSandbox(memoryLocalStorage());
  const crc32 = sb.crc32 || sb._crc32;
  if (typeof crc32 === 'function') {
    check('CRC32("") = 0x00000000', crc32('') === 0x00000000, `got 0x${crc32('').toString(16)}`);
    check('CRC32("123456789") = 0xCBF43926', crc32('123456789') === 0xCBF43926, `got 0x${crc32('123456789').toString(16)}`);
    check('CRC32("The quick brown fox jumps over the lazy dog") = 0x414FA339',
      crc32('The quick brown fox jumps over the lazy dog') === 0x414FA339);
  } else {
    check('CRC32 实现可访问（crc32 暴露在 window）', false, 'crc32 未导出');
  }
}

// 2. Leaderboard: 写入 → 读回
{
  const sb = makeSandbox(memoryLocalStorage());
  const LB = sb.LeaderboardManager;
  check('LeaderboardManager 已导出', !!LB);
  const saved = LB.saveScore('Tester', 1500, 'sol', 5, 42, 300);
  check('saveScore 写入成功', saved === true);
  const board = LB.getLeaderboard();
  check('getLeaderboard 读回 1 条', board.length === 1, `got ${board.length}`);
  check('分数/等级/击杀/时长完整保留',
    board[0] && board[0].score === 1500 && board[0].level === 5 && board[0].kills === 42 && board[0].time === 300,
    JSON.stringify(board[0]));
  check('getRank 对最高分返回 1', LB.getRank(1500) === 1, `got ${LB.getRank(1500)}`);
  check('getRank 对低于全部的分返回 length+1', LB.getRank(1) === 2, `got ${LB.getRank(1)}`);
}

// 3. 篡改 checksum → 拒绝
{
  const sb = makeSandbox(memoryLocalStorage());
  const LB = sb.LeaderboardManager;
  LB.saveScore('A', 900, 'sol', 3, 10, 60);
  const payload = JSON.parse(sb.localStorage.getItem(LB._KEY));
  payload.c = (payload.c + 1) >>> 0;
  sb.localStorage.setItem(LB._KEY, JSON.stringify(payload));
  check('篡改 checksum → 拒绝（空榜）', LB.getLeaderboard().length === 0);
}

// 4. 篡改 payload 数据（保持旧 checksum）→ 拒绝
{
  const sb = makeSandbox(memoryLocalStorage());
  const LB = sb.LeaderboardManager;
  LB.saveScore('B', 900, 'sol', 3, 10, 60);
  const payload = JSON.parse(sb.localStorage.getItem(LB._KEY));
  payload.d = payload.d[0] === 'A' ? 'B' + payload.d.slice(1) : 'A' + payload.d.slice(1);
  sb.localStorage.setItem(LB._KEY, JSON.stringify(payload));
  check('篡改 payload 数据 → 拒绝（空榜）', LB.getLeaderboard().length === 0);
}

// 5. 未来版本 → 拒绝
{
  const sb = makeSandbox(memoryLocalStorage());
  const LB = sb.LeaderboardManager;
  const payload = JSON.stringify({ v: 99, d: encodeData('[]'), c: 0 });
  sb.localStorage.setItem(LB._KEY, payload);
  check('v > _VERSION 被拒绝（空榜）', LB.getLeaderboard().length === 0);
}

// 6. 同名取高分 + 降序 + 上限裁剪
{
  const sb = makeSandbox(memoryLocalStorage());
  const LB = sb.LeaderboardManager;
  LB.saveScore('Same', 500, 'sol', 2, 5, 30);
  LB.saveScore('Same', 900, 'sol', 4, 20, 90);   // 更高 → 替换
  LB.saveScore('Same', 100, 'sol', 1, 1, 10);    // 更低 → 保留旧高分
  const board = LB.getLeaderboard();
  check('同名条目只保留一条', board.filter((e) => e.name === 'Same').length === 1);
  check('同名取最高分 900', board.find((e) => e.name === 'Same').score === 900);

  LB.saveScore('Low', 10, 'sol', 1, 1, 5);
  const sorted = LB.getLeaderboard();
  check('按分数降序', sorted.every((e, i) => i === 0 || sorted[i - 1].score >= e.score));
  check('getLeaderboard 不超过 _TOP_COUNT', sorted.length <= LB._TOP_COUNT);
}

// 7. UpgradeManager: 写读往返 + addStarCoins 不下溢 + 篡改拒绝
{
  const sb = makeSandbox(memoryLocalStorage());
  const UM = sb.UpgradeManager;
  check('UpgradeManager 已导出', !!UM);
  const initial = UM.load();
  check('无存档时返回默认值', initial.starCoins === 0 && typeof initial.upgrades === 'object');
  UM._save({ starCoins: 250, upgrades: { attackPower: 2, maxHp: 1 } });
  const loaded = UM.load();
  check('UpgradeManager 写读往返', loaded.starCoins === 250 && loaded.upgrades.attackPower === 2,
    JSON.stringify(loaded));
  check('addStarCoins 累加正确', UM.addStarCoins(50) === 300);
  check('addStarCoins 不下溢到负数', UM.addStarCoins(-9999) === 0);
  // 篡改
  const payload = JSON.parse(sb.localStorage.getItem(UM._KEY));
  payload.c = (payload.c + 7) >>> 0;
  sb.localStorage.setItem(UM._KEY, JSON.stringify(payload));
  check('UpgradeManager 篡改 checksum → 回落默认值', UM.load().starCoins === 0);
}

// 8. StorageManager.clearSave / hasSave 闭环
{
  const sb = makeSandbox(memoryLocalStorage());
  const SM = sb.StorageManager;
  check('StorageManager 已导出', !!SM);
  check('hasSave 初始为 false', SM.hasSave() === false);
  sb.localStorage.setItem(SM._KEY, '{"v":2}');
  check('写入后 hasSave 为 true', SM.hasSave() === true);
  SM.clearSave();
  check('clearSave 后 hasSave 为 false', SM.hasSave() === false);
}

// 9. localStorage 全程抛错时降级到内存后备：不抛异常，且同一会话内可读回
{
  const sb = makeSandbox(throwingLocalStorage());
  let threw = false;
  try {
    sb.LeaderboardManager.saveScore('X', 100, 'sol', 1, 1, 1);
    sb.UpgradeManager.addStarCoins(5);
    sb.StorageManager.hasSave();
    sb.StorageManager.clearSave();
  } catch (e) { threw = true; }
  check('localStorage 抛错时不向调用方抛异常', threw === false);
  // storage.js 的降级语义是"切内存后备",同一会话内写进去的仍能读回 —— 这是设计意图,
  // 不是静默丢数据。真正要防的是"看似保存成功、刷新后消失",那由 UI 的不可用提示负责。
  check('内存后备下排行榜可读回本次写入', sb.LeaderboardManager.getLeaderboard().length === 1,
    `got ${sb.LeaderboardManager.getLeaderboard().length}`);
  check('内存后备下星币可读回本次累加', sb.UpgradeManager.load().starCoins === 5,
    `got ${sb.UpgradeManager.load().starCoins}`);
}

// ------------------------------------------------------------------
//  Report
// ------------------------------------------------------------------
if (failures.length) {
  console.log(`\n${failures.length} check(s) FAILED: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nAll W5-47 storage checks passed');
