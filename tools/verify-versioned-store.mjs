/**
 * verify-versioned-store.mjs — 版本化存储包装回归
 *
 * 背景：`src/legacy/storage.js` 里 8 个管理器各自重复实现了同一套
 * 「版本 + base64 + 校验和」逻辑。提取成 VersionedStore 后，最关键的风险是
 * **校验和算法漂移** —— 一旦与 legacy 结果不同，玩家已有的排行榜/升级存档
 * 会被判为篡改而全部清空。这种 bug 不报错、不掉帧，只是存档静默消失。
 *
 * 所以本门禁的第一组断言是：**同一份数据，新实现与 legacy 逐位相同**。
 * legacy 代码直接从 git 里读原始实现来跑，而不是我重新抄一遍（抄一遍就失去了
 * 对照意义）。
 *
 * 断言分四组：
 *   A. 校验和与 legacy 逐位一致（从源码提取真实实现来跑）
 *   B. payload 形状与编解码（base64 UTF-8 安全、往返一致）
 *   C. 失败语义（缺 key/形状错/版本不符/坏 base64/校验和不符/抛异常 → 默认值）
 *   D. 写入失败不静默（返回 false）
 *
 * 用法: node tools/verify-versioned-store.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

// ---- 装载 TS ----
function transpile(rel, name) {
  return ts.transpileModule(fs.readFileSync(path.join(root, rel), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: name,
  }).outputText;
}

const modules = {};
function req(key) {
  if (modules[key]) return modules[key].exports;
  const mod = { exports: {} };
  modules[key] = mod;
  const sources = {
    'storage-core': transpile('src/data/storage-core.ts', 'storage-core.ts'),
    'versioned-store': transpile('src/data/versioned-store.ts', 'versioned-store.ts'),
  };
  const fn = new Function('module', 'exports', 'require', 'Number', 'Math', 'Object', 'Array',
    'Set', 'Map', 'JSON', 'btoa', 'atob', 'escape', 'unescape', 'encodeURIComponent', 'decodeURIComponent',
    'console', 'isFinite',
    sources[key] + '\n;return module.exports;');
  mod.exports = fn.call({}, mod, mod.exports, req, Number, Math, Object, Array, Set, Map,
    JSON, globalThis.btoa, globalThis.atob, globalThis.escape, globalThis.unescape,
    encodeURIComponent, decodeURIComponent, console, isFinite) || mod.exports;
  return mod.exports;
}

const VS = req('versioned-store');
const {
  VersionedStore, checksumEntries, checksumUpgrades, encodeJson, decodeJson,
  checksumAchievements, checksumStats, checksumUnlocks, checksumSettings,
} = VS;

// ------------------------------------------------------------------
//  从 legacy 源码提取真实的校验和实现（对照基准）
//
//  ⚠️ v3.1.11 起 legacy 的 `_checksum` 变成"委托 versioned-store，取不到时回落
//  内联实现"。直接抽整个方法体会把 `_getStore()` 引用带进来（在隔离沙箱里未定义）。
//  所以只抽**回落分支**里的算术部分：以 `var hash` 起始到 `return hash >>> 0` 结束。
//  这样对照的仍是玩家存档实际依赖的那套算法。
// ------------------------------------------------------------------
function extractLegacyChecksum(sourceRel, marker) {
  const src = fs.readFileSync(path.join(root, sourceRel), 'utf8');

  /*
   * marker 形如 `_checksum: function (entries)`。迁到 TS 后参数带类型标注
   * （`function (entries: any)`），精确匹配会失配。
   *
   * 做法：从 marker 里取出**方法名 + 参数名**，然后用宽松正则找
   * `_checksum: function (entries<any>)`。比拼接正则可靠得多。
   */
  const m = marker.match(/^(\w+)\s*:\s*function\s*\(\s*(\w+)/);
  let start = src.indexOf(marker);
  if (start < 0 && m) {
    const [, fnName, argName] = m;
    const re = new RegExp(`${fnName}\\s*:\\s*function\\s*\\(\\s*${argName}[^)]*\\)`);
    const hit = re.exec(src);
    if (hit) start = hit.index;
  }
  if (start < 0 && m) {
    // 最后兜底：只按方法名找（忽略参数名差异）
    start = src.indexOf(`${m[1]}: function`);
  }
  if (start < 0) throw new Error(`未找到 ${marker}`);

  // 定位到方法体
  let i = src.indexOf('{', start);
  let depth = 0;
  let bodyStart = i + 1;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) break; }
  }
  const body = src.slice(bodyStart, i);

  // 只取回落分支：从 `var hash` 到 `return hash >>> 0;`
  const from = body.indexOf('var hash');
  const to = body.indexOf('return hash >>> 0;');
  if (from < 0 || to < 0) throw new Error(`${marker} 里找不到回落实现的算术体`);
  const clean = body.slice(from, to + 'return hash >>> 0;'.length)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  return clean;
}

// ==================================================================
//  A. 校验和与 legacy 逐位一致
// ==================================================================
{
  // 排行榜校验和
  // storage.js 的 6 个管理器已迁到 src/data/storage-managers.ts（v3.1.27），
  // 校验和实现随之搬走 —— 对照基准改读新文件。
  const legacyEntriesSrc = extractLegacyChecksum('src/data/storage-managers.ts', '_checksum: function (entries)');
  const legacyEntriesFn = new Function('entries', legacyEntriesSrc);

  const cases = [
    [],
    [{ score: 100, kills: 5, level: 3, time: 120.7 }],
    [{ score: 0, kills: 0, level: 0, time: 0 }],
    [
      { score: 1234, kills: 56, level: 7, time: 333.9 },
      { score: 987, kills: 12, level: 2, time: 61.2 },
      { score: 50, kills: 1, level: 1, time: 9.99 },
    ],
    // 非数字字段应被跳过（不能把字符串当数字 XOR）
    [{ score: '999', kills: 3, level: null, time: 'abc' }],
    // 极端值
    [{ score: 2147483647, kills: -1, level: 999999, time: 1e9 }],
    Array.from({ length: 50 }, (_, i) => ({ score: i * 137, kills: i, level: i % 9, time: i * 1.5 })),
  ];

  let mismatch = 0;
  for (const c of cases) {
    const legacy = legacyEntriesFn(c);
    const mine = checksumEntries(c);
    if (legacy !== mine) {
      fail(`checksumEntries 与 legacy 不一致：legacy=${legacy} mine=${mine}（样本 ${JSON.stringify(c).slice(0, 60)}）`);
      mismatch++;
    }
  }
  if (!mismatch) ok(`checksumEntries 与 legacy 逐位一致（${cases.length} 组样本）`);

  // 升级校验和
  const legacyUpSrc = extractLegacyChecksum('src/data/storage-managers.ts', '_checksum: function (data)');
  const legacyUpFn = new Function('data', legacyUpSrc);

  const upCases = [
    { starCoins: 0, upgrades: {} },
    { starCoins: 100, upgrades: { attackPower: 3, maxHp: 2 } },
    { starCoins: 999999, upgrades: { a: 1, b: 2, c: 3, d: 4, e: 5 } },
    { starCoins: -5 },
    {},
    { starCoins: 42, upgrades: { only: 7 } },
  ];

  let upMismatch = 0;
  for (const c of upCases) {
    const legacy = legacyUpFn(c);
    const mine = checksumUpgrades(c);
    if (legacy !== mine) {
      fail(`checksumUpgrades 与 legacy 不一致：legacy=${legacy} mine=${mine}`);
      upMismatch++;
    }
  }
  if (!upMismatch) ok(`checksumUpgrades 与 legacy 逐位一致（${upCases.length} 组样本）`);

  // 必须都是 uint32
  assert(checksumEntries([{ score: -1 }]) >= 0, 'checksumEntries 返回非负（>>> 0）');
  assert(checksumUpgrades({ starCoins: -1 }) >= 0, 'checksumUpgrades 返回非负（>>> 0）');
}

// ==================================================================
//  A'. 另四个校验和同样必须与 legacy 逐位一致
//
//  各算法的"怪癖"是刻意的，改一位就会让对应存档全部失效：
//    achievements: id 字符按 `j % 8` 左移（不是固定位移）
//    stats       : 存活/时长取整，其余直接 XOR
//    unlocks     : 种族贡献 1、角色贡献 2（区分两表，防互挪篡改）
//    settings    : 音量 ×100 取整、画质按 `i % 4` 左移、震动 0xFFFF
// ==================================================================
{
  // ── achievements ──
  //
  // 统一用「先定位管理器作用域、再在范围内找 _checksum、只取回落分支的算术体」。
  // 不能直接用 `_checksum: function (achievements)` 全局搜 —— 多个管理器有同名
  // 签名，且 v3.1.11 起方法体前半段是委托（引用 _getStore，沙箱里未定义）。
  // storage.js 的 6 个管理器已迁到 src/data/storage-managers.ts（v3.1.27）。
  // 读新文件，且要兼容两种管理器声明形态：
  //   legacy: var X = {
  //   TS:     export const X: Record<string, any> = {
  const achFull = fs.readFileSync(path.join(root, 'src/data/storage-managers.ts'), 'utf8');

  function extractChecksumOfManager(managerVar, paramName) {
    const src2 = achFull;
    // 两种形态都试
    let mgrAt = src2.indexOf(`var ${managerVar} = {`);
    if (mgrAt < 0) {
      const re = new RegExp(`(?:export\\s+)?const\\s+${managerVar}\\s*:[^=]*=\\s*\\{`);
      const hit = re.exec(src2);
      if (hit) mgrAt = hit.index;
    }
    if (mgrAt < 0) throw new Error(`未找到 manager ${managerVar}`);
    // 下一个管理器起点（两种形态都要认）
    const nextVar = src2.indexOf('\nvar ', mgrAt + 10);
    const nextExport = src2.indexOf('\nexport const ', mgrAt + 10);
    const candidates = [nextVar, nextExport].filter((v) => v > 0);
    const nextMgr = candidates.length ? Math.min(...candidates) : -1;
    const scope = nextMgr > 0 ? src2.slice(mgrAt, nextMgr) : src2.slice(mgrAt);
    // 参数可能带类型标注
    let at = scope.indexOf(`_checksum: function (${paramName})`);
    if (at < 0) {
      const re = new RegExp(`_checksum\\s*:\\s*function\\s*\\(\\s*${paramName}[^)]*\\)`);
      const hit = re.exec(scope);
      if (hit) at = hit.index;
    }
    if (at < 0) throw new Error(`${managerVar} 里找不到 _checksum(${paramName})`);
    let i = scope.indexOf('{', at);
    let depth = 0;
    for (; i < scope.length; i++) {
      if (scope[i] === '{') depth++;
      else if (scope[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = scope.slice(scope.indexOf('{', at) + 1, i);
    // 只取回落分支：从 `var hash` 到 `return hash >>> 0;`
    const from = body.indexOf('var hash');
    const to = body.indexOf('return hash >>> 0;');
    if (from < 0 || to < 0) throw new Error(`${managerVar}._checksum 里找不到回落算术体`);
    return body.slice(from, to + 'return hash >>> 0;'.length)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
  }

  const achFn = new Function('achievements', extractChecksumOfManager('AchievementManager', 'achievements'));

  const achCases = [
    [],
    [{ id: 'firstBlood', unlockedAt: 1700000000000 }],
    [{ id: 'a', unlockedAt: 1 }, { id: 'b', unlockedAt: 2 }],
    // 长 id 触发左移量的 `j % 8` 循环
    [{ id: 'a_very_long_achievement_identifier_over_8_chars', unlockedAt: 123 }],
    [{ id: '', unlockedAt: 0 }],
    [{ unlockedAt: 5 }],
    [{ id: 'x' }],
  ];
  let m1 = 0;
  for (const c of achCases) {
    const legacy = achFn(c);
    const mine = checksumAchievements(c);
    if (legacy !== mine) { fail(`checksumAchievements 不一致：legacy=${legacy} mine=${mine}（${JSON.stringify(c).slice(0, 50)}）`); m1++; }
  }
  if (!m1) ok(`checksumAchievements 与 legacy 逐位一致（${achCases.length} 组）`);

  // ── stats ──
  const statsFn = new Function('stats', extractChecksumOfManager('StatsManager', 'stats'));

  const statsCases = [
    {},
    { totalGames: 1, totalKills: 2, totalDeaths: 3, longestSurvival: 4, totalScore: 5, totalPlayTime: 6 },
    { totalGames: 100, totalKills: 5000, totalDeaths: 100, longestSurvival: 1234.567, totalScore: 999999, totalPlayTime: 98765.432 },
    { totalGames: 0, totalKills: 0, totalDeaths: 0, longestSurvival: 0, totalScore: 0, totalPlayTime: 0 },
    // 只给部分字段
    { totalKills: 7 },
    { longestSurvival: 1.9 },
  ];
  let m2 = 0;
  for (const c of statsCases) {
    const legacy = statsFn(c);
    const mine = checksumStats(c);
    if (legacy !== mine) { fail(`checksumStats 不一致：legacy=${legacy} mine=${mine}`); m2++; }
  }
  if (!m2) ok(`checksumStats 与 legacy 逐位一致（${statsCases.length} 组）`);

  // ── unlocks ──
  // 用上面已定义的 extractChecksumOfManager（在 achievements 段声明，作用域覆盖本块）。
  const unlockBody = extractChecksumOfManager('UnlockManager', 'data');
  const unlockFn = new Function('data', unlockBody);

  const unlockCases = [
    {},
    { factions: {}, characters: {} },
    { factions: { terran: true }, characters: {} },
    { factions: { terran: false }, characters: { hero1: true } },
    {
      factions: { terran: true, zerg: false, protoss: true },
      characters: { hero1: true, hero2: false },
    },
    // 长键名触发 `j % 4` 循环
    { factions: { 'abcdefgh': true }, characters: { 'ijklmnop': false } },
  ];
  let m3 = 0;
  for (const c of unlockCases) {
    const legacy = unlockFn(c);
    const mine = checksumUnlocks(c);
    if (legacy !== mine) { fail(`checksumUnlocks 不一致：legacy=${legacy} mine=${mine}（${JSON.stringify(c).slice(0, 50)}）`); m3++; }
  }
  if (!m3) ok(`checksumUnlocks 与 legacy 逐位一致（${unlockCases.length} 组）`);

  // 关键性质：同名字条在 factions / characters 贡献不同（1 vs 2）
  {
    const a = checksumUnlocks({ factions: { x: true } });
    const b = checksumUnlocks({ characters: { x: true } });
    assert(a !== b, '同名条目在 factions 与 characters 里校验和不同（防互挪篡改）');
  }

  // ── settings ──
  const setBody = extractChecksumOfManager('SettingsManager', 'settings');
  const setFn = new Function('settings', setBody);

  const setCases = [
    {},
    { masterVolume: 1.0, musicVolume: 0.7, sfxVolume: 1.0, effectsQuality: 'high', screenShake: true },
    { masterVolume: 0, musicVolume: 0, sfxVolume: 0, effectsQuality: 'low', screenShake: false },
    { masterVolume: 0.333, musicVolume: 0.666, sfxVolume: 0.999, effectsQuality: 'medium', screenShake: true },
    // 长画质字符串触发 `i % 4` 循环
    { effectsQuality: 'ultra-super-high-quality-mode' },
    { screenShake: false },
  ];
  let m4 = 0;
  for (const c of setCases) {
    const legacy = setFn(c);
    const mine = checksumSettings(c);
    if (legacy !== mine) { fail(`checksumSettings 不一致：legacy=${legacy} mine=${mine}（${JSON.stringify(c).slice(0, 50)}）`); m4++; }
  }
  if (!m4) ok(`checksumSettings 与 legacy 逐位一致（${setCases.length} 组）`);

  // 四个新校验和都必须是 uint32
  const allU32 = [
    checksumAchievements([{ id: 'x', unlockedAt: -1 }]),
    checksumStats({ totalGames: -1 }),
    checksumUnlocks({ factions: { a: true } }),
    checksumSettings({ masterVolume: -5 }),
  ].every((v) => v >= 0 && Number.isInteger(v));
  assert(allU32, '四个新校验和都返回非负整数（>>> 0）');
}

// ==================================================================
//  B. payload 形状与编解码
// ==================================================================
{
  // UTF-8 安全往返（中文、emoji、特殊字符）
  const samples = [
    '纯中文数据',
    '{"name":"星域战机","desc":"终极武器🔥"}',
    'ascii only',
    '{"nested":{"a":[1,2,3],"b":null}}',
    '含引号"与反斜杠\\的数据',
  ];
  let bad = 0;
  for (const s of samples) {
    const round = decodeJson(encodeJson(s));
    if (round !== s) { fail(`base64 往返失败: ${JSON.stringify(s).slice(0, 40)} → ${JSON.stringify(round).slice(0, 40)}`); bad++; }
  }
  if (!bad) ok(`base64 编解码 UTF-8 安全（${samples.length} 组，含中文与 emoji）`);

  // payload 形状
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k),
  };

  const store = new VersionedStore({
    key: 'test_key', version: 3,
    checksum: checksumUpgrades,
    defaultValue: () => ({ starCoins: 0, upgrades: {} }),
    storage,
  });

  store.save({ starCoins: 77, upgrades: { x: 2 } });
  const raw = JSON.parse(mem.get('test_key'));
  assert(raw.v === 3, `payload.v 等于配置版本（got ${raw.v}）`);
  assert(typeof raw.d === 'string', 'payload.d 是 base64 字符串');
  assert(typeof raw.c === 'number', `payload.c 是 number（got ${typeof raw.c}）`);
  assert(Object.keys(raw).length === 3, `payload 只有 v/d/c 三个字段（got ${Object.keys(raw).join(',')}）`);

  // 往返
  const back = store.load();
  assert(back.starCoins === 77 && back.upgrades.x === 2, 'save → load 往返数据一致');
}

// ==================================================================
//  C. 失败语义
// ==================================================================
{
  const mk = (initial) => {
    const mem = new Map(Object.entries(initial || {}));
    return {
      mem,
      storage: {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null),
        setItem: (k, v) => mem.set(k, v),
        removeItem: (k) => mem.delete(k),
      },
    };
  };
  const opts = (storage) => ({
    key: 'k', version: 1,
    checksum: (v) => (v && typeof v.n === 'number' ? v.n : 0),
    defaultValue: () => ({ n: -1 }),
    storage,
    warn: () => {},
  });

  // 1. 缺 key
  {
    const { storage } = mk({});
    const s = new VersionedStore(opts(storage));
    assert(s.load().n === -1, '缺 key → 默认值');
    assert(s.exists() === false, 'exists() 对缺 key 返回 false');
  }
  // 2. payload 形状不合法
  {
    for (const badPayload of [
      '{}',
      'null',
      '[]',
      '{"v":1}',
      '{"v":1,"d":"x"}',
      '{"v":1,"c":0}',
      '{"v":"1","d":"x","c":0}',
      '{"v":1,"d":123,"c":0}',
      '{"v":1,"d":"x","c":"0"}',
      'not json',
      '',
    ]) {
      const { storage } = mk(badPayload ? { k: badPayload } : { k: '' });
      const s = new VersionedStore(opts(storage));
      const v = s.load();
      if (v.n !== -1) { fail(`形状不合法应返回默认值: ${badPayload.slice(0, 30)} → ${JSON.stringify(v)}`); }
    }
    ok('11 种非法 payload 形状全部回落到默认值');
  }
  // 3. 版本不匹配
  {
    const { storage, mem } = mk({});
    const s1 = new VersionedStore({ ...opts(storage), version: 1 });
    s1.save({ n: 5 });
    const s2 = new VersionedStore({ ...opts(storage), version: 2 });
    assert(s2.load().n === -1, '版本不匹配 → 默认值（不做自动迁移）');
    assert(mem.has('k'), '原 payload 未被破坏（可被旧版本继续读）');
    assert(s1.load().n === 5, '旧版本仍能读回自己的数据');
  }
  // 4. 坏 base64
  {
    const { storage } = mk({ k: JSON.stringify({ v: 1, d: '!!!not base64!!!', c: 0 }) });
    const s = new VersionedStore(opts(storage));
    assert(s.load().n === -1, '坏 base64 → 默认值');
  }
  // 5. 校验和不匹配
  {
    const { storage, mem } = mk({});
    const s = new VersionedStore(opts(storage));
    s.save({ n: 42 });
    const p = JSON.parse(mem.get('k'));
    p.c = p.c + 1;                       // 篡改校验和
    mem.set('k', JSON.stringify(p));
    assert(s.load().n === -1, '校验和不符 → 默认值（防篡改）');
  }
  // 6. 数据被篡改（校验和仍为旧值）
  {
    const { storage, mem } = mk({});
    const s = new VersionedStore(opts(storage));
    s.save({ n: 42 });
    const p = JSON.parse(mem.get('k'));
    p.d = encodeJson(JSON.stringify({ n: 9999 }));  // 改数据不改校验和
    mem.set('k', JSON.stringify(p));
    assert(s.load().n === -1, '数据被改但校验和未变 → 默认值');
  }
  // 7. 存储抛异常
  {
    const storage = {
      getItem: () => { throw new Error('boom'); },
      setItem: () => { throw new Error('boom'); },
      removeItem: () => { throw new Error('boom'); },
    };
    const s = new VersionedStore(opts(storage));
    let threw = false;
    let v;
    try { v = s.load(); } catch { threw = true; }
    assert(!threw && v.n === -1, '存储抛异常时 load 不抛且返回默认值');
    assert(s.exists() === false, '存储抛异常时 exists 返回 false');
    let threw2 = false;
    try { s.clear(); } catch { threw2 = true; }
    assert(!threw2, '存储抛异常时 clear 不抛');
  }
  // 8. defaultValue 每次返回新对象（不共享可变默认值）
  {
    const { storage } = mk({});
    const s = new VersionedStore(opts(storage));
    const a = s.load();
    a.n = 12345;
    const b = s.load();
    assert(b.n === -1, 'defaultValue 每次返回新对象（不被上一次调用污染）');
  }
}

// ==================================================================
//  D. 写入失败不静默
// ==================================================================
{
  const storage = {
    getItem: () => null,
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => {},
  };
  const s = new VersionedStore({
    key: 'k', version: 1,
    checksum: (v) => (v && v.n) || 0,
    defaultValue: () => ({ n: -1 }),
    storage,
    warn: () => {},
  });
  assert(s.save({ n: 1 }) === false, '写入失败返回 false（不静默吞掉）');
}

// ==================================================================
//  与 storage-core 协同：safeStorage 注入
// ==================================================================
{
  const SC = req('storage-core');
  const mem = new Map();
  const raw = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k),
  };
  const safe = SC.createSafeStorage({ storage: raw, warn: () => {} });
  const store = new VersionedStore({
    key: 'combo', version: 1,
    checksum: checksumUpgrades,
    defaultValue: () => ({ starCoins: 0, upgrades: {} }),
    storage: safe,
    warn: () => {},
  });
  store.save({ starCoins: 5, upgrades: { a: 1 } });
  assert(store.load().starCoins === 5, '通过 storage-core 的 safeStorage 可正常读写');
}

if (errors) {
  console.error(`\n${errors} versioned-store assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nVersioned store verification passed');
