#!/usr/bin/env node
/**
 * verify-wiring-cdp.mjs — 迁移模块的运行时接线门禁（真机）
 *
 * 为什么需要这个门禁：
 *   前两轮连续踩到同一类问题 —— **静态门禁全绿、运行时功能全死**：
 *
 *   1 storage-core：legacy 在模块顶层缓存 window.__storageCore，而 ES 静态
 *     import 全部提升，注入永远晚于求值 → 全部存档静默走回退实现。
 *   2 particles：core.js 的池工厂用 `typeof Particle !== 'undefined'`，
 *     Particle 迁成 ES 模块导出后该检查恒为 false → 池里全是空壳，
 *     所有爆炸/拖尾/命中特效失效（表现为"连杀 40 个但蓄能 0"）。
 *
 *   两次的共同点：`tsc` 通过、60+ 个静态断言通过、页面不报错，
 *   但**功能是死的**。静态分析看不到"注入时机"与"原型完整性"。
 *
 * 所以本门禁做静态门禁做不到的事：在真实浏览器里，对每个已迁移模块
 * 验证三件事：
 *   A. 全局存在（window.X 不是 undefined）
 *   B. 形状正确（关键方法/字段在，且类型对）
 *   C. **能真正干活**（调用一个代表性方法不抛错、返回合理值）
 *
 * 判据刻意偏向"行为"而非"存在"—— 存在但坏掉的模块正是这两轮的教训。
 *
 * 用法: node tools/verify-wiring-cdp.mjs http://localhost:4173/
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });
if (!exe) { console.error('未找到 Chrome/Edge'); process.exit(2); }

const PORT = 9960 + Math.floor(Math.random() * 30);
const child = spawn(exe, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run', '--mute-audio',
  '--window-size=1280,800',
  '--user-data-dir=' + process.env.TEMP + '/stg-verify-wiring-' + PORT, 'about:blank',
], { stdio: 'ignore' });

async function getWs() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const l = await r.json();
      const p = l.find((t) => t.type === 'page');
      if (p && p.webSocketDebuggerUrl) return p.webSocketDebuggerUrl;
    } catch { /* not ready */ }
    await sleep(200);
  }
  throw new Error('CDP 未就绪');
}

const sock = new WebSocket(await getWs());
await new Promise((res, rej) => { sock.addEventListener('open', res); sock.addEventListener('error', rej); });
let id = 0;
const pend = new Map();
const exceptions = [];
sock.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) {
    const { resolve, reject } = pend.get(m.id);
    pend.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') {
    exceptions.push(m.params?.exceptionDetails?.exception?.description
      || m.params?.exceptionDetails?.text || 'unknown');
  }
});
const send = (method, params = {}) => {
  const i = ++id;
  sock.send(JSON.stringify({ id: i, method, params }));
  return new Promise((resolve, reject) => {
    pend.set(i, { resolve, reject });
    setTimeout(() => { if (pend.delete(i)) reject(new Error('timeout ' + method)); }, 40000);
  });
};
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) {
    return { __evalError: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  }
  return r.result.value;
};

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function info(m) { console.log('    ' + m); }

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
await sleep(5000);

// 进入战斗态（大部分模块只有在 game 存在后才可用）
await ev(`(function(){ var b=document.getElementById('btn-start'); if(b) b.click(); return 1; })()`);
await sleep(1300);
for (const sel of ['#character-select .character-card:not(.locked)', '#char-select .char-card',
  '#btn-talent-confirm', '.loadout-confirm']) {
  await ev(`(function(){ var el=document.querySelector(${JSON.stringify(sel)});
    if(el&&(el.offsetParent!==null||el.getClientRects().length)) el.click(); return 1; })()`);
  await sleep(900);
}
await sleep(1500);
const inGame = await ev(`(function(){
  var g = window.game;
  if (!g) return { ok: false, why: 'window.game 不存在' };
  if (g.resume) g.resume();
  g.isPaused = false;
  var h = document.getElementById('hud'); if (h) h.style.display = 'flex';
  var m = document.getElementById('menu-screen'); if (m) m.style.display = 'none';
  g._update(0.0167);
  return { ok: !!(g.player && g.player.active) };
})()`);
if (!inGame || !inGame.ok) {
  fail(`未能进入战斗态：${JSON.stringify(inGame)}`);
  sock.close(); child.kill(); process.exit(1);
}
ok('战斗态就绪');

/**
 * 每个迁移模块的接线规格。
 *
 * shape: 必须存在且类型正确的方法/字段
 * work:  必须能真正执行且结果合理的动作（这是本门禁的核心）
 */
const MODULES = [
  {
    name: 'game-config',
    global: 'GAME_CONFIG',
    // 配置表是纯数据，形状检查几个关键段即可
    shape: {},
    work: `(function(){
      var c = window.GAME_CONFIG;
      if (!c) return { missing: true };
      /*
       * 关键：不只看"有没有"，要看**内容是否完整**。
       * config 迁移最容易出的事故是某个大表被漏切（例如 RARITY_WEIGHTS
       * 在对象字面量之外用赋值追加，只切字面量就会漏）。
       * 这里抽样几个大表的条目数，与已知值对照。
       */
      return {
        keyCount: Object.keys(c).length,
        hasBalance: !!c.BALANCE && typeof c.BALANCE === 'object',
        enemyCount: c.ENEMIES ? Object.keys(c.ENEMIES).length : 0,
        weaponCount: c.WEAPONS ? Object.keys(c.WEAPONS).length : 0,
        skillCount: c.SKILLS ? Object.keys(c.SKILLS).length : 0,
        factionCount: c.FACTIONS ? Object.keys(c.FACTIONS).length : 0,
        // 字面量之外追加的那个键
        hasRarityWeights: !!c.RARITY_WEIGHTS && c.RARITY_WEIGHTS.common === 45,
        // 配置驱动的函数必须可调用（不是被序列化成了字符串）
        costFormulaWorks: typeof c.UPGRADES.costFormula === 'function'
          && c.UPGRADES.costFormula(2) === 400,
        scalingWorks: typeof c.ENEMY_SCALING.calcHp === 'function'
          && c.ENEMY_SCALING.calcHp(100, 10) > 100,
      };
    })()`,
    assert: (r) => r && !r.missing
      && r.keyCount >= 35
      && r.hasBalance
      && r.enemyCount >= 50
      && r.weaponCount >= 60
      && r.skillCount >= 50
      && r.factionCount >= 80
      && r.hasRarityWeights
      && r.costFormulaWorks
      && r.scalingWorks,
  },
  {
    name: 'storage-core',
    global: '__storageCore',
    shape: { safeStorage: 'object', crc32: 'function', encodePayload: 'function', decodePayload: 'function' },
    work: `(function(){
      var c = window.__storageCore;
      // 真读写一次：注入失败时 safeStorage 会静默走回退实现，
      // 只有真存取才能发现（前两轮的教训）
      var k = '__wiring_probe__';
      c.safeStorage.setItem(k, 'v1');
      var got = c.safeStorage.getItem(k);
      c.safeStorage.removeItem(k);
      // ⚠️ encodePayload 收的是**字符串**（jsonStr），不是对象 ——
      // 早期版本传对象导致 roundtrip 恒 false，属于判据写错。
      var json = JSON.stringify({ a: 1 });
      var enc = c.encodePayload(json);
      var dec = c.decodePayload(enc);
      var obj = null;
      try { obj = JSON.parse(dec); } catch (e) { obj = null; }
      return { readback: got === 'v1', roundtrip: !!obj && obj.a === 1, crc: typeof c.crc32('x') === 'number' };
    })()`,
    assert: (r) => r && r.readback && r.roundtrip && r.crc,
  },
  {
    name: 'versioned-store',
    global: '__versionedStore',
    shape: { VersionedStore: 'function', checksumEntries: 'function', checksumUpgrades: 'function' },
    work: `(function(){
      var vs = window.__versionedStore;
      var e = [{ score: 100, kills: 5, level: 2, time: 60 }];
      return {
        entries: typeof vs.checksumEntries(e) === 'number',
        upgrades: typeof vs.checksumUpgrades({ starCoins: 10, upgrades: { a: 2 } }) === 'number',
        nonNeg: vs.checksumEntries(e) >= 0,
      };
    })()`,
    assert: (r) => r && r.entries && r.upgrades && r.nonNeg,
  },
  {
    name: 'audio',
    global: 'audio',
    shape: { playExplosion: 'function', playHit: 'function', mute: 'function', unmute: 'function' },
    work: `(function(){
      var a = window.audio;
      var v0 = a.masterVolume;
      a.masterVolume = 0.5;
      var clamped = a.masterVolume === 0.5;
      a.masterVolume = 99;
      var upper = a.masterVolume === 1;
      a.masterVolume = v0;
      try { a.playHit(); } catch (e) { return { err: String(e) }; }
      return { clamped: clamped, upper: upper };
    })()`,
    assert: (r) => r && !r.err && r.clamped && r.upper,
  },
  {
    name: 'particles',
    global: 'ParticleSystem',
    shape: {
      explosion: 'function', trail: 'function', hitEffect: 'function',
      damageNumber: 'function', spawn: 'function', _factory: 'function',
    },
    work: `(function(){
      var ps = window.ParticleSystem;
      var g = window.game;
      /*
       * ⚠️ 不能靠 entities.length 判断 spawn 是否生效 ——
       * addEntity 只是把实体推进 pendingAdd 队列，要等下一次 _update
       * 的 flush 才真正进 entities 数组。所以要显式 flush 后再比。
       */
      var before = g.entities.length;
      try {
        ps.spawn(100, 100, { count: 2, speed: 10, life: 100, size: 2 });
      } catch (e) { return { threw: String(e && e.message || e) }; }
      var queued = g.pendingAdd ? g.pendingAdd.length : 0;
      try { g._update(0.0167); } catch (e) { return { threwFlush: String(e && e.message || e) }; }
      var grew = g.entities.length > before;
      // 池里取出的对象必须带完整原型（注入时序坏了这里会是占位壳）
      var probe = g.getFromPool(g.particlePool, ps._factory);
      var hasInit = !!(probe && typeof probe.init === 'function');
      var isPlaceholder = !!(probe && probe._particlePlaceholder);
      try { ps.trail(50, 50, '#fff', 2); } catch (e) { return { threwTrail: String(e && e.message || e) }; }
      return { grew: grew, queued: queued, hasInit: hasInit, isPlaceholder: isPlaceholder };
    })()`,
    assert: (r) => r && !r.threw && !r.threwFlush && !r.threwTrail && r.grew && r.hasInit && !r.isPlaceholder,
  },
  {
    name: 'obstacles',
    global: 'ObstacleSpawner',
    shape: { spawnField: 'function' },
    work: `(function(){
      var sp = window.ObstacleSpawner;
      var g = window.game;
      // 同上：spawnField 走 addEntity → pendingAdd，必须 flush 后才看 entities
      var before = g.obstacles ? g.obstacles.length : 0;
      try { sp.spawnField(g, 1, 0); } catch (e) { return { threw: String(e && e.message || e) }; }
      try { g._update(0.0167); } catch (e) { return { threwFlush: String(e && e.message || e) }; }
      var after = g.obstacles ? g.obstacles.length : 0;
      // 第 1 波按设计生成 3 个（见 verify-obstacle-algo）
      return { grew: after > before, obstacles: after };
    })()`,
    assert: (r) => r && !r.threw && !r.threwFlush && r.grew && r.obstacles >= 3,
  },
  {
    name: 'homing',
    global: 'homingTargets',
    shape: { rebuildField: 'function', fieldVectorAt: 'function', findNearestTo: 'function' },
    work: `(function(){
      var h = window.homingTargets;
      var g = window.game;
      try {
        h.rebuildField(g.enemies || []);
        var v = h.fieldVectorAt(100, 100);
        return { v: !!v, finite: !!v && isFinite(v.x) && isFinite(v.y) };
      } catch (e) { return { threw: String(e && e.message || e) }; }
    })()`,
    assert: (r) => r && !r.threw && r.v && r.finite,
  },
  {
    name: 'codex',
    global: 'CodexProgressManager',
    // 真实 API：getDiscoveries / discover / isDiscovered / saveDiscoveries
    shape: { getDiscoveries: 'function', discover: 'function', isDiscovered: 'function' },
    work: `(function(){
      var c = window.CodexProgressManager;
      try {
        var before = c.getDiscoveries();
        var id = '__wiring_probe_' + Date.now();
        var added = c.discover('enemies', id, 'probe');
        var seen = c.isDiscovered('enemies', id);
        return { ok: !!before, added: added, seen: seen };
      } catch (e) { return { threw: String(e && e.message || e) }; }
    })()`,
    assert: (r) => r && !r.threw && r.ok && r.added && r.seen,
  },
  {
    name: 'upgrade-track',
    global: 'UpgradeTrack',
    // 真实 API：reset / getLevel / increment / snapshot
    shape: { reset: 'function', getLevel: 'function', increment: 'function' },
    work: `(function(){
      var u = window.UpgradeTrack;
      try {
        u.reset();
        var before = u.getLevel('weapons', 'standard');
        var after = u.increment('weapons', 'standard');
        return { ok: true, before: before, after: after };
      } catch (e) { return { threw: String(e && e.message || e) }; }
    })()`,
    assert: (r) => r && !r.threw && r.ok && r.after === r.before + 1,
  },
  {
    name: 'faction-talents',
    global: 'FactionTalents',
    // 真实 API：只有 getBranches(factionId)
    shape: { getBranches: 'function' },
    work: `(function(){
      var ft = window.FactionTalents;
      try {
        /*
         * 不硬编码 faction id —— 实际 id 是 attackSpeed/counter/... 这类
         * 流派键，不是 terran/zerg 那种种族名（我一开始写错，门禁误报）。
         * 从 GAME_CONFIG 或数据表里取第一个真实 id。
         */
        var data = window.FACTION_TALENT_DATA || null;
        var ids = data ? Object.keys(data) : [];
        var id = ids.length ? ids[0] : null;
        var b = id ? ft.getBranches(id) : null;
        var missing = ft.getBranches('__nope__');
        return {
          idCount: ids.length,
          hasBranches: !!b && Object.keys(b).length > 0,
          nullForUnknown: missing === null,
        };
      } catch (e) { return { threw: String(e && e.message || e) }; }
    })()`,
    assert: (r) => r && !r.threw && r.idCount > 50 && r.hasBranches && r.nullForUnknown,
  },
  {
    name: 'faction-weapon-mods',
    global: 'FACTION_BULLET_MODS',
    shape: {},
    work: `(function(){
      var m = window.FACTION_BULLET_MODS;
      var n = Object.keys(m || {}).length;
      var first = Object.values(m || {})[0];
      return { count: n, hasFields: !!first && Object.keys(first).length > 0 };
    })()`,
    assert: (r) => r && r.count > 50 && r.hasFields,
  },
  {
    name: 'weapon-loadout',
    global: 'WeaponLoadoutManager',
    shape: { load: 'function', save: 'function', clear: 'function', getMaxSlots: 'function' },
    work: `(function(){
      var w = window.WeaponLoadoutManager;
      try {
        w.clear();
        var empty = w.load();
        w.save(['standard', 'laser']);
        var got = w.load();
        var raw = window.localStorage.getItem('stg_weapon_loadout');
        var parsed = null;
        try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
        w.clear();
        return {
          emptyOk: Array.isArray(empty) && empty.length === 0,
          roundtrip: Array.isArray(got) && got.length === 2 && got[0] === 'standard',
          // 关键：必须是裸数组，不能是 {v,d,c} 包装（否则老存档读不出）
          bareArray: Array.isArray(parsed),
          slots: w.getMaxSlots() === 6,
        };
      } catch (e) { return { threw: String(e && e.message || e) }; }
    })()`,
    assert: (r) => r && !r.threw && r.emptyOk && r.roundtrip && r.bareArray && r.slots,
  },
  {
    name: 'storage-manager',
    global: 'StorageManager',
    shape: { clearSave: 'function', hasSave: 'function' },
    work: `(function(){
      var sm = window.StorageManager;
      try {
        sm.clearSave();
        var before = sm.hasSave();
        window.localStorage.setItem('stg_save', '{"v":2}');
        var after = sm.hasSave();
        sm.clearSave();
        var cleared = sm.hasSave();
        return { before: before, after: after, cleared: cleared };
      } catch (e) { return { threw: String(e && e.message || e) }; }
    })()`,
    assert: (r) => r && !r.threw && r.before === false && r.after === true && r.cleared === false,
  },
  {
    name: 'sim-registry',
    global: 'simRegistry',
    shape: { spawn: 'function', despawn: 'function', lookup: 'function', verifyInvariants: 'function' },
    work: `(function(){
      var r = window.simRegistry;
      var e = { kind: 'enemy', subtype: 'Enemy', x: 0, y: 0, hitRadius: 1, resetAll: function(){} };
      var id = r.spawn(e);
      var back = r.lookup(id) === e;
      r.despawn(id);
      var gone = r.lookup(id) === undefined;
      return { spawned: id !== 0, back: back, gone: gone, invariants: r.verifyInvariants().length === 0 };
    })()`,
    assert: (r) => r && r.spawned && r.back && r.gone && r.invariants,
  },
  {
    name: 'layer-binding',
    global: '__layerBinding',
    shape: { layerFor: 'function', bind: 'function', verify: 'function' },
    work: `(function(){
      var lb = window.__layerBinding;
      var e = { category: 'enemy' };
      var l = lb.layerFor(e, 'Enemy');
      lb.bind(e, 'Enemy');
      return { layer: l, written: e.drawLayer === l, verified: lb.verify(e, 'Enemy') };
    })()`,
    assert: (r) => r && r.layer === 3 && r.written && r.verified,
  },
];

console.log('\n--- 迁移模块运行时接线 ---');
for (const m of MODULES) {
  const probe = await ev(`(function(){
    var g = window[${JSON.stringify(m.global)}];
    if (g === undefined || g === null) return { __missing: true, type: typeof g };
    var shape = {};
    var need = ${JSON.stringify(m.shape)};
    for (var k in need) shape[k] = typeof g[k];
    var work = null;
    try { work = ${m.work}; } catch (e) { work = { __threw: String(e && e.message || e) }; }
    return { present: true, type: typeof g, shape: shape, work: work };
  })()`);

  if (!probe || probe.__missing) {
    fail(`${m.name}: window.${m.global} 不存在（type=${probe && probe.type}）`);
    continue;
  }

  const shapeBad = Object.entries(m.shape)
    .filter(([k, t]) => probe.shape[k] !== t)
    .map(([k, t]) => `${k} 应为 ${t}，实际 ${probe.shape[k]}`);

  if (shapeBad.length) {
    fail(`${m.name}: 形状不符 —— ${shapeBad.join('; ')}`);
    continue;
  }

  if (probe.work && probe.work.__threw) {
    fail(`${m.name}: 功能性调用抛错 —— ${probe.work.__threw}`);
    continue;
  }

  if (!m.assert(probe.work)) {
    fail(`${m.name}: 行为不符合预期 —— ${JSON.stringify(probe.work)}`);
    continue;
  }

  ok(`${m.name}: window.${m.global} 可用且功能正常`);
}

// ---- 页面异常 ----
console.log('');
if (exceptions.length === 0) ok('全程无未捕获异常');
else {
  fail(`${exceptions.length} 个未捕获异常`);
  for (const e of exceptions.slice(0, 3)) info(String(e).slice(0, 200));
}

sock.close();
child.kill();

if (errors) {
  console.error(`\n${errors} wiring assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nWiring gate passed');
