/**
 * verify-storage-managers.mjs — legacy 存储管理器接入 VersionedStore 后的行为回归
 *
 * 迁移 `storage.js` 的两个管理器（Leaderboard / Upgrade）到底层 VersionedStore 时，
 * 风险不是"能不能存取"，而是**行为是否与迁移前逐位一致**。特别容易坏的地方：
 *   1. 校验和算法（漂移 → 老存档被判篡改而清空）
 *   2. payload 里 v/d/c 的具体值（换实现后写出的存档旧版本要能读）
 *   3. 失败回落（读坏了要返回"空"而不是抛，且不能污染已有数据）
 *   4. 业务方法层（saveScore 的同名替换规则、getRank 的并列规则）
 *
 * 做法：把 legacy storage.js 整体装进一个**可控的 window + localStorage 沙箱**
 * 里跑，用注入的 fake storage 断言真实行为。这样测的是玩家实际会遇到的路径，
 * 而不是我重新实现的副本。
 *
 * 用法: node tools/verify-storage-managers.mjs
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

// ------------------------------------------------------------------
//  装载 versioned-store（作为 window.__versionedStore）
// ------------------------------------------------------------------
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
const SC = req('storage-core');

// ------------------------------------------------------------------
//  沙箱：把 legacy/storage.js 装进可控 window
// ------------------------------------------------------------------
function makeSandbox(opts = {}) {
  const mem = new Map(Object.entries(opts.initial || {}));
  const rawStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => {
      if (opts.throwOnSet) throw new Error('QuotaExceededError');
      mem.set(k, String(v));
    },
    removeItem: (k) => mem.delete(k),
  };

  const win = {
    __storageCore: {
      safeStorage: SC.createSafeStorage({ storage: rawStorage, warn: () => {} }),
      crc32: SC.crc32,
      encodePayload: SC.encodePayload,
      decodePayload: SC.decodePayload,
    },
    __versionedStore: opts.noVersionedStore ? undefined : VS,
    console: { warn: () => {}, error: () => {}, log: () => {} },
  };
  win.window = win;

  const src = fs.readFileSync(path.join(root, 'src/legacy/storage.js'), 'utf8');
  // storage.js 是 IIFE 风格脚本，末尾把管理器挂到 window
  const fn = new Function('window', 'console', 'btoa', 'atob', 'escape', 'unescape',
    'encodeURIComponent', 'decodeURIComponent',
    src + '\n;return window;');
  fn.call(win, win, win.console, globalThis.btoa, globalThis.atob,
    globalThis.escape, globalThis.unescape, encodeURIComponent, decodeURIComponent);
  return { win, mem, rawStorage };
}

// ==================================================================
//  A. 排行榜：写入 → 读取 → 格式
// ==================================================================
{
  const { win, mem } = makeSandbox();
  const LB = win.LeaderboardManager;
  assert(!!LB, 'window.LeaderboardManager 存在');

  assert(LB.saveScore('小明', 1234, 'terran', 5, 30, 180.5) === true, 'saveScore 成功');
  const board = LB.getLeaderboard();
  assert(board.length === 1, `getLeaderboard 返回 1 条（got ${board.length}）`);
  assert(board[0].name === '小明', 'name 正确保存（中文）');
  assert(board[0].score === 1234, 'score 正确保存');
  assert(board[0].kills === 30, 'kills 正确保存');
  assert(board[0].level === 5, 'level 正确保存');
  assert(Math.abs(board[0].time - 180.5) < 1e-9, 'time 正确保存');

  // payload 格式必须是 {v,d,c}
  const raw = JSON.parse(mem.get('stg_leaderboard'));
  assert(raw.v === 1, `payload.v = 1（got ${raw.v}）`);
  assert(typeof raw.d === 'string' && raw.d.length > 0, 'payload.d 是非空字符串');
  assert(typeof raw.c === 'number', `payload.c 是 number（got ${typeof raw.c}）`);
  assert(Object.keys(raw).length === 3, 'payload 只有 v/d/c');

  // 校验和必须与 legacy 算法一致
  const legacyChecksum = (() => {
    let hash = board.length;
    for (const e of board) {
      if (typeof e.score === 'number') hash ^= e.score;
      if (typeof e.kills === 'number') hash ^= e.kills;
      if (typeof e.level === 'number') hash ^= e.level;
      if (typeof e.time === 'number') hash ^= Math.floor(e.time);
    }
    return hash >>> 0;
  })();
  assert(raw.c === legacyChecksum, `payload.c 与 legacy 算法一致（${raw.c} vs ${legacyChecksum}）`);
}

// ==================================================================
//  B. 排行榜：同名替换规则
// ==================================================================
{
  const { win } = makeSandbox();
  const LB = win.LeaderboardManager;

  LB.saveScore('A', 100, 'terran', 1, 10, 60);
  // 同名更低分 → 替换
  LB.saveScore('A', 50, 'terran', 1, 5, 30);
  let board = LB.getLeaderboard();
  assert(board.length === 1, `同名低分替换后仍 1 条（got ${board.length}）`);
  assert(board[0].score === 100, `保留较高分 100（got ${board[0].score}）`);

  // 同名更高分 → 替换为新分
  LB.saveScore('A', 200, 'terran', 2, 20, 120);
  board = LB.getLeaderboard();
  assert(board.length === 1, '同名高分替换后仍 1 条');
  assert(board[0].score === 200, `更新为更高分 200（got ${board[0].score}）`);

  // 不同名 → 新增
  LB.saveScore('B', 150, 'zerg', 1, 15, 90);
  board = LB.getLeaderboard();
  assert(board.length === 2, `不同名新增（got ${board.length}）`);
  // 按分数降序
  assert(board[0].score >= board[1].score, '排行榜按分数降序');
}

// ==================================================================
//  C. 排行榜：上限与非法输入
// ==================================================================
{
  const { win } = makeSandbox();
  const LB = win.LeaderboardManager;

  // 超过 _MAX_ENTRIES(50) 应被截断
  for (let i = 0; i < 60; i++) {
    LB.saveScore('P' + i, 100 + i, 'terran', 1, i, 10 + i);
  }
  const board = LB.getLeaderboard();
  assert(board.length <= 50, `条目数不超过 50（got ${board.length}）`);
  assert(board[0].score === 159, `最高分在最前（got ${board[0].score}）`);

  // 非法输入
  assert(LB.saveScore('', 100, 'x', 1, 1, 1) === false, '空名字被拒绝');
  assert(LB.saveScore('X', -1, 'x', 1, 1, 1) === false, '负分被拒绝');
  assert(LB.saveScore('X', 'abc', 'x', 1, 1, 1) === false, '非数字分被拒绝');
}

// ==================================================================
//  D. 排行榜：getRank 并列规则
// ==================================================================
{
  const { win } = makeSandbox();
  const LB = win.LeaderboardManager;
  LB.saveScore('A', 300, 't', 1, 1, 1);
  LB.saveScore('B', 200, 't', 1, 1, 1);
  LB.saveScore('C', 100, 't', 1, 1, 1);

  assert(LB.getRank(300) === 1, `300 分排第 1（got ${LB.getRank(300)}）`);
  assert(LB.getRank(200) === 2, `200 分排第 2（got ${LB.getRank(200)}）`);
  assert(LB.getRank(250) === 2, `250 分排第 2（介于 1-2 之间，got ${LB.getRank(250)}）`);
  assert(LB.getRank(50) === 4, `50 分排第 4（低于全部，got ${LB.getRank(50)}）`);
}

// ==================================================================
//  E. 升级：星币与购买
// ==================================================================
{
  const { win, mem } = makeSandbox();
  const UM = win.UpgradeManager;
  assert(!!UM, 'window.UpgradeManager 存在');

  assert(UM.getStarCoins() === 0, '初始星币为 0');
  assert(UM.addStarCoins(500) === 500, `加 500 → 500（got ${UM.addStarCoins(0)}）`);
  assert(UM.getStarCoins() === 500, 'getStarCoins 读到 500');

  // 负数不把余额压到 0 以下
  UM.addStarCoins(-9999);
  assert(UM.getStarCoins() === 0, '负数加币不会把余额压到负（钳到 0）');

  // payload 格式
  UM.addStarCoins(100);
  const raw = JSON.parse(mem.get('stg_upgrades'));
  assert(raw.v === 1 && typeof raw.d === 'string' && typeof raw.c === 'number',
    '升级存档 payload 为 {v,d,c}');

  // 校验和与 legacy 一致
  const data = UM.load();
  let hash = 0;
  if (typeof data.starCoins === 'number') hash ^= data.starCoins;
  if (data.upgrades) for (const k in data.upgrades) if (Object.prototype.hasOwnProperty.call(data.upgrades, k)) hash ^= data.upgrades[k] * 7;
  assert(raw.c === (hash >>> 0), `升级 payload.c 与 legacy 算法一致（${raw.c} vs ${hash >>> 0}）`);
}

// ==================================================================
//  F. 升级：等级与花费
// ==================================================================
{
  const { win } = makeSandbox();
  const UM = win.UpgradeManager;

  assert(UM.getUpgradeLevel('attackPower') === 0, '未购买时等级为 0');
  assert(Object.keys(UM.getAllUpgradeLevels()).length === 0, '初始 upgrades 为空对象');

  // getUpgradeCost 的签名是 (upgradeId)，不含 level —— 它按**当前**等级算花费。
  // 沙箱里没有 window.GAME_CONFIG，所以未知升级返回 -1，这是历史行为。
  const cost = UM.getUpgradeCost('attackPower');
  assert(cost === -1, `无 GAME_CONFIG 时 getUpgradeCost 返回 -1（got ${cost}）`);

  // 注入最小 GAME_CONFIG 再验一遍真实路径。
  // 注意 `costFormula` 是 UPGRADES 上的**全局函数**（不是每个升级条目内的），
  // 签名 (currentLevel) => cost —— 与 purchaseUpgrade 里 `cfg.UPGRADES.costFormula(currentLevel)` 一致。
  win.GAME_CONFIG = {
    UPGRADES: {
      costFormula: (lv) => 100 + lv * 50,
      attackPower: {
        maxLevel: 10,
      },
    },
  };
  const c0 = UM.getUpgradeCost('attackPower');
  assert(c0 === 100, `0 级时花费 100（got ${c0}）`);

  // 购买：星币不足
  let r = UM.purchaseUpgrade('attackPower');
  assert(r.success === false && r.message === '星币不足', `星币不足时购买失败（got ${JSON.stringify(r)}）`);

  // 购买：成功
  UM.addStarCoins(500);
  r = UM.purchaseUpgrade('attackPower');
  assert(r.success === true && r.newLevel === 1, `购买成功升到 1 级（got ${JSON.stringify(r)}）`);
  assert(UM.getUpgradeLevel('attackPower') === 1, '等级已写入');
  assert(UM.getStarCoins() === 400, `扣除 100 后剩 400（got ${UM.getStarCoins()}）`);

  // 购买：满级
  for (let i = 0; i < 20; i++) {
    UM.addStarCoins(10000);
    UM.purchaseUpgrade('attackPower');
  }
  const lv = UM.getUpgradeLevel('attackPower');
  assert(lv === 10, `满级钳在 10（got ${lv}）`);
  r = UM.purchaseUpgrade('attackPower');
  assert(r.success === false && r.message === '已满级', `满级后购买失败（got ${JSON.stringify(r)}）`);
}

// ==================================================================
//  G. 失败回落：坏数据不污染、不抛
// ==================================================================
{
  // 坏 payload（校验和不符）
  const { win } = makeSandbox({
    initial: { stg_leaderboard: JSON.stringify({ v: 1, d: 'e30=', c: 999999 }) },
  });
  const LB = win.LeaderboardManager;
  let threw = false;
  let board;
  try { board = LB.getLeaderboard(); } catch { threw = true; }
  assert(!threw, '坏存档读取不抛');
  assert(Array.isArray(board) && board.length === 0, `坏存档回落到空数组（got ${JSON.stringify(board)}）`);
  // 写入仍然可用
  assert(LB.saveScore('新', 10, 't', 1, 1, 1) === true, '坏存档后仍可正常写入');
}

// ==================================================================
//  H. 配额耗尽：storage-core 回退到内存存储（**不是**返回 false）
//
//  这是刻意的设计：storage-core 的 safeStorage 在配额耗尽时切换到内存后端，
//  保证本局游戏仍可继续（存档只是不落盘）。所以 saveScore 仍返回 true ——
//  写断言前必须理解这条语义，否则会误判成"静默失败"。
// ==================================================================
{
  const { win } = makeSandbox({ throwOnSet: true });
  const LB = win.LeaderboardManager;
  let threw = false;
  let result;
  try { result = LB.saveScore('X', 100, 't', 1, 1, 1); } catch { threw = true; }
  assert(!threw, '配额耗尽时 saveScore 不抛');
  assert(result === true, `配额耗尽时回退内存后端、saveScore 仍返回 true（got ${result}）`);
  // 会话内仍能读回（内存后端）
  assert(LB.getLeaderboard().length === 1, '回退内存后端后仍能在本会话读回');
}

// ==================================================================
//  I. 回落路径：没有 __versionedStore 时仍工作（独立加载/单测场景）
// ==================================================================
{
  const { win } = makeSandbox({ noVersionedStore: true });
  const LB = win.LeaderboardManager;
  const UM = win.UpgradeManager;

  assert(LB.saveScore('回落', 777, 't', 2, 7, 70) === true,
    '无 __versionedStore 时 saveScore 仍成功（走内联回落分支）');
  const board = LB.getLeaderboard();
  assert(board.length === 1 && board[0].score === 777,
    '回落分支的读写一致');

  UM.addStarCoins(60);
  assert(UM.getStarCoins() === 60, '无 __versionedStore 时升级读写一致');
}

// ==================================================================
//  J. 交叉兼容：注入版写出的存档，回落版能读（格式必须相同）
// ==================================================================
{
  const initial = {};
  // 用注入版写
  {
    const { win, mem } = makeSandbox({ initial });
    win.LeaderboardManager.saveScore('交叉', 888, 't', 3, 8, 80);
    for (const [k, v] of mem) initial[k] = v;
  }
  // 用回落版读
  {
    const { win } = makeSandbox({ initial, noVersionedStore: true });
    const board = win.LeaderboardManager.getLeaderboard();
    assert(board.length === 1 && board[0].score === 888,
      'VersionedStore 写出的存档，内联回落实现能正确读取（格式一致）');
  }
  // 反过来：回落版写，注入版读
  {
    const initial2 = {};
    {
      const { win, mem } = makeSandbox({ initial: initial2, noVersionedStore: true });
      win.LeaderboardManager.saveScore('反向', 999, 't', 4, 9, 90);
      for (const [k, v] of mem) initial2[k] = v;
    }
    const { win } = makeSandbox({ initial: initial2 });
    const board = win.LeaderboardManager.getLeaderboard();
    assert(board.length === 1 && board[0].score === 999,
      '内联回落实现写出的存档，VersionedStore 能正确读取（双向兼容）');
  }
}

// ==================================================================
//  K. 其余 4 个管理器接入 VersionedStore 后的行为
// ==================================================================
{
  const { win, mem } = makeSandbox();

  // ── AchievementManager ──
  {
    const AM = win.AchievementManager;
    assert(!!AM, 'window.AchievementManager 存在');
    assert(Array.isArray(AM.load()) && AM.load().length === 0, '成就初始为空数组');

    assert(AM.unlock('firstBlood') === true, 'unlock 首次返回 true');
    assert(AM.unlock('firstBlood') === false, 'unlock 重复返回 false');
    assert(AM.isUnlocked('firstBlood') === true, 'isUnlocked 为 true');

    const raw = JSON.parse(mem.get('stg_achievements'));
    assert(raw.v === 1 && typeof raw.d === 'string' && typeof raw.c === 'number',
      '成就 payload 为 {v,d,c}');

    // 校验和与 legacy 一致
    const list = AM.load();
    let hash = list.length;
    for (const a of list) {
      if (typeof a.id === 'string') for (let j = 0; j < a.id.length; j++) hash ^= a.id.charCodeAt(j) << (j % 8);
      if (typeof a.unlockedAt === 'number') hash ^= a.unlockedAt;
    }
    assert(raw.c === (hash >>> 0), `成就 payload.c 与 legacy 算法一致（${raw.c} vs ${hash >>> 0}）`);

    // 坏存档回落
    mem.set('stg_achievements', JSON.stringify({ v: 1, d: 'e30=', c: 12345 }));
    assert(AM.load().length === 0, '成就坏存档回落到空数组');
  }

  // ── StatsManager ──
  {
    const SM = win.StatsManager;
    assert(!!SM, 'window.StatsManager 存在');
    const d = SM.load();
    const keys = ['totalGames', 'totalKills', 'totalDeaths', 'longestSurvival', 'totalScore', 'totalPlayTime'];
    assert(keys.every((k) => d[k] === 0), `统计初始全 0（got ${JSON.stringify(d)}）`);

    // 累加一局。字段名是 recordGame 真实读取的：
    //   kills / deaths / score / playTime / survivalTime（不是笼统的 time）
    SM.recordGame({ score: 1234, kills: 56, deaths: 2, playTime: 200, survivalTime: 180.5 });
    const s1 = SM.load();
    assert(s1.totalGames === 1, `totalGames=1（got ${s1.totalGames}）`);
    assert(s1.totalKills === 56, `totalKills=56（got ${s1.totalKills}）`);
    assert(s1.totalDeaths === 2, `totalDeaths=2（got ${s1.totalDeaths}）`);
    assert(s1.totalScore === 1234, `totalScore=1234（got ${s1.totalScore}）`);
    assert(s1.totalPlayTime === 200, `totalPlayTime=200（got ${s1.totalPlayTime}）`);
    assert(Math.abs(s1.longestSurvival - 180.5) < 1e-9, `longestSurvival=180.5（got ${s1.longestSurvival}）`);

    // longestSurvival 只增不减
    SM.recordGame({ score: 10, kills: 1, survivalTime: 50 });
    assert(Math.abs(SM.load().longestSurvival - 180.5) < 1e-9, 'longestSurvival 不被更短的局覆盖');
    assert(SM.load().totalGames === 2, `totalGames 累加到 2（got ${SM.load().totalGames}）`);

    // get(key)
    assert(SM.get('totalKills') === 57, `get('totalKills')=57（got ${SM.get('totalKills')}）`);
    assert(SM.get('不存在的键') === 0, 'get 未知键返回 0');

    const raw = JSON.parse(mem.get('stg_stats'));
    assert(raw.v === 1 && typeof raw.c === 'number', '统计 payload 为 {v,d,c}');
  }

  // ── UnlockManager ──
  {
    const UM2 = win.UnlockManager;
    assert(!!UM2, 'window.UnlockManager 存在');
    const d = UM2.load();
    assert(d && typeof d === 'object', 'UnlockManager.load 返回对象');
    assert(d.factions && typeof d.factions === 'object', '有 factions 表');
    assert(d.characters && typeof d.characters === 'object', '有 characters 表');

    if (typeof UM2.unlockFaction === 'function') {
      UM2.unlockFaction('terran');
      assert(UM2.load().factions.terran === true, 'unlockFaction 写入 factions 表');
    }
    const raw = JSON.parse(mem.get('stg_unlocks'));
    if (raw) {
      assert(raw.v === 1 && typeof raw.c === 'number', '解锁 payload 为 {v,d,c}');
    }
  }

  // ── SettingsManager ──
  {
    const SM2 = win.SettingsManager;
    assert(!!SM2, 'window.SettingsManager 存在');
    const s = SM2.load();
    assert(typeof s.masterVolume === 'number', '设置有 masterVolume');
    assert(typeof s.musicVolume === 'number', '设置有 musicVolume');
    assert(typeof s.sfxVolume === 'number', '设置有 sfxVolume');
    assert(typeof s.effectsQuality === 'string', '设置有 effectsQuality');

    // 写入并读回。SettingsManager 的真实 API 是 update(partial)，没有 save()。
    SM2.update({ masterVolume: 0.5, musicVolume: 0.25, sfxVolume: 0.75, effectsQuality: 'low', screenShake: false });
    const s2 = SM2.load();
    assert(s2.masterVolume === 0.5, `masterVolume 往返（got ${s2.masterVolume}）`);
    assert(s2.effectsQuality === 'low', `effectsQuality 往返（got ${s2.effectsQuality}）`);
    assert(s2.screenShake === false, `screenShake 往返（got ${s2.screenShake}）`);
    assert(SM2.get('masterVolume') === 0.5, `get('masterVolume')=0.5（got ${SM2.get('masterVolume')}）`);

    const raw = JSON.parse(mem.get('stg_settings'));
    assert(raw.v === 1 && typeof raw.c === 'number', '设置 payload 为 {v,d,c}');

    // 校验和与 legacy 一致
    let hash = 0;
    if (typeof s2.masterVolume === 'number') hash ^= Math.round(s2.masterVolume * 100);
    if (typeof s2.musicVolume === 'number') hash ^= Math.round(s2.musicVolume * 100);
    if (typeof s2.sfxVolume === 'number') hash ^= Math.round(s2.sfxVolume * 100);
    if (typeof s2.effectsQuality === 'string') for (let i = 0; i < s2.effectsQuality.length; i++) hash ^= s2.effectsQuality.charCodeAt(i) << (i % 4);
    if (typeof s2.screenShake === 'boolean') hash ^= s2.screenShake ? 0xFFFF : 0;
    assert(raw.c === (hash >>> 0), `设置 payload.c 与 legacy 算法一致（${raw.c} vs ${hash >>> 0}）`);
  }
}

// ==================================================================
//  L. 4 个管理器的回落路径与交叉兼容
// ==================================================================
{
  // 无 __versionedStore
  {
    const { win } = makeSandbox({ noVersionedStore: true });
    assert(Array.isArray(win.AchievementManager.load()), '无注入时成就 load 返回数组');
    assert(win.AchievementManager.unlock('x') === true, '无注入时成就 unlock 成功');
    assert(typeof win.StatsManager.load() === 'object', '无注入时统计 load 返回对象');
    assert(typeof win.SettingsManager.load() === 'object', '无注入时设置 load 返回对象');
    assert(typeof win.UnlockManager.load() === 'object', '无注入时解锁 load 返回对象');
  }

  // 交叉兼容：注入版写 → 回落版读
  for (const [key, writer, reader] of [
    ['成就', (w) => w.AchievementManager.unlock('cross'), (w) => w.AchievementManager.isUnlocked('cross')],
    ['统计', (w) => w.StatsManager.recordGame({ score: 1, kills: 1, survivalTime: 1 }),
      (w) => w.StatsManager.load().totalGames === 1],
    ['设置', (w) => w.SettingsManager.update({ masterVolume: 0.9, effectsQuality: 'medium' }),
      (w) => { const s = w.SettingsManager.load(); return s.masterVolume === 0.9 && s.effectsQuality === 'medium'; }],
  ]) {
    const initial = {};
    {
      const { win, mem } = makeSandbox({ initial: {} });
      writer(win);
      for (const [k, v] of mem) initial[k] = v;
    }
    {
      const { win } = makeSandbox({ initial, noVersionedStore: true });
      assert(reader(win) === true, `${key}：注入版写出的存档，回落实现能正确读取`);
    }
  }
}
