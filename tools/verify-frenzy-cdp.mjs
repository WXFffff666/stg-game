#!/usr/bin/env node
/**
 * verify-frenzy-cdp.mjs — 杀潮（割草手感层）真机接线门禁
 *
 * 纯函数单测（verify-frenzy.mjs）只能证明曲线算得对，不能证明它真的接进了
 * 战斗。本门禁在真实浏览器里:
 *   1. 走真实 UI 进入战斗
 *   2. 连续击杀 40 个真实敌机
 *   3. 断言 window.frenzy 的档位确实升到 hot/blazing，射速倍率 > 1
 *   4. 断言武器层真的用了这个倍率（有效射速变快 → 同段时间内发射数变多）
 *   5. 停止击杀后档位回落
 *   6. 全程无未捕获异常
 *
 * 用法: node tools/verify-frenzy-cdp.mjs http://localhost:4173/
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
const exe = CHROME_CANDIDATES.find((p) => { try { return fs.existsSync(p); } catch { return false; } });
if (!exe) { console.error('FAIL: 未找到 Chrome/Edge'); process.exit(2); }

const PORT = 9600 + Math.floor(Math.random() * 200);
const child = spawn(exe, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  '--no-first-run', '--no-default-browser-check', '--mute-audio',
  '--window-size=1280,800',
  '--user-data-dir=' + process.env.TEMP + '/stg-frenzy-' + PORT,
  'about:blank',
], { stdio: 'ignore' });

async function getWs() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* not ready */ }
    await sleep(200);
  }
  throw new Error('CDP 未就绪');
}

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; }
  static async open(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
    const c = new CDP(ws);
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && c.pending.has(m.id)) {
        const { resolve, reject } = c.pending.get(m.id);
        c.pending.delete(m.id);
        if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result);
      } else if (m.method) {
        c.events.push(m);
      }
    });
    return c;
  }
  send(method, params = {}, timeoutMs = 30000) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => { if (this.pending.delete(id)) reject(new Error('timeout: ' + method)); }, timeoutMs);
    });
  }
  async evaluate(expression, timeoutMs = 30000) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, timeoutMs);
    if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function info(m) { console.log('    ' + m); }

const cdp = await CDP.open(await getWs());
await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Page.navigate', { url: URL_ });
await sleep(5000);

// ---- 接线存在性 ----
const wired = await cdp.evaluate(`(function(){
  var f = window.frenzy;
  return { present: !!f, api: f ? Object.keys(f).sort() : [] };
})()`);
if (!wired.present) {
  fail('window.frenzy 未注入（bootstrapEngine 未接线）');
  cdp.close(); child.kill(); process.exit(1);
}
ok(`window.frenzy 已注入，API: ${wired.api.join(', ')}`);

// ---- 进入战斗 ----
await cdp.evaluate(`(function(){ var b=document.getElementById('btn-start'); if(b){b.click();return 'btn-start';} return 'none'; })()`);
await sleep(1200);
for (const [label, sel] of [
  ['角色选择', '#character-select .character-card:not(.locked)'],
  ['流派选择', '#char-select .char-card'],
  ['天赋确认', '#btn-talent-confirm'],
  ['起始武器', '.loadout-confirm'],
]) {
  const r = await cdp.evaluate(`(function(){
    var el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return 'missing';
    if (el.offsetParent === null && el.getClientRects().length === 0) return 'hidden';
    el.click(); return 'clicked';
  })()`);
  if (r !== 'clicked') info(`${label}: ${r}`);
  await sleep(900);
}
await sleep(1500);

const resumed = await cdp.evaluate(`(function(){
  var g = window.game;
  if (typeof g.resume === 'function') { try { g.resume(); } catch (e) {} }
  g.isPaused = false;
  var hud = document.getElementById('hud'); if (hud) hud.style.display = 'flex';
  var menu = document.getElementById('menu-screen'); if (menu) menu.style.display = 'none';
  var pause = document.getElementById('pause-overlay'); if (pause) pause.style.display = 'none';
  g._update(0.0167);
  return { paused: g.isPaused, player: !!(g.player && g.player.active) };
})()`);
if (!resumed.player) { fail('玩家未进入战场'); cdp.close(); child.kill(); process.exit(1); }
ok(`战斗态就绪（paused=${resumed.paused}）`);

// ---- 基线：空状态 ----
const base = await cdp.evaluate(`(function(){
  window.frenzy.reset();
  return window.frenzy.getState();
})()`);
if (base.tier === 'idle' && base.fireRateMultiplier === 1) ok('reset 后回到 idle，射速倍率 1');
else fail(`reset 后状态不对: ${JSON.stringify(base)}`);

// ---- 连续击杀 40 个真实敌机 ----
const killed = await cdp.evaluate(`(function(){
  var g = window.game, CFG = window.GAME_CONFIG, EnemyCtor = window.Enemy;
  var types = Object.keys(CFG.ENEMIES || {});
  var n = 0;
  function killOne() {
    var t = types[n % types.length];
    var tmpl = CFG.ENEMIES[t];
    if (!tmpl) return false;
    var e;
    try { e = new EnemyCtor({ x: 100 + Math.random()*400, y: 100 + Math.random()*400 }, tmpl, 0); }
    catch (err) { return false; }
    try {
      g.addEntity(e);
      g._update(0.0167);
      // 走真实击杀路径
      e.hp = 0;
      e.active = false;
      if (typeof window.handleEnemyKilled === 'function') {
        window.handleEnemyKilled(e, false, 99999);
      } else {
        return false;
      }
      n++;
      return true;
    } catch (err) { return false; }
  }
  for (var i = 0; i < 40; i++) killOne();
  return { killed: n, hasHandler: typeof window.handleEnemyKilled === 'function' };
})()`);
if (!killed.hasHandler) fail('window.handleEnemyKilled 不可达，无法验证真实击杀路径');
else ok(`已通过真实路径击杀 ${killed.killed}/40 个敌机`);

// ---- 升档与加成 ----
const after = await cdp.evaluate(`window.frenzy.getState()`);
info(`tier=${after.tier} meter=${after.meter.toFixed(1)} fireRate=${after.fireRateMultiplier.toFixed(2)} blastR=${after.killBlastRadius}`);

if (after.tier === 'hot' || after.tier === 'blazing') ok(`连杀后升档到 ${after.tier}`);
else fail(`连杀 40 个后档位仍为 ${after.tier}（蓄能 ${after.meter}）`);

if (after.fireRateMultiplier > 1) ok(`射速倍率生效: ${after.fireRateMultiplier.toFixed(2)} > 1`);
else fail(`射速倍率未生效: ${after.fireRateMultiplier}`);

if (after.killBlastRadius > 0) ok(`击杀爆裂半径生效: ${after.killBlastRadius}px`);
else fail('击杀爆裂半径仍为 0');

// ---- 武器层真的用了这个倍率（行为验证）----
//
// 不用源码字符串检测：生产产物是压缩过的，函数名会被改写，字符串匹配必然误判。
// 改为对比行为 —— 同一时间窗内，blazing 档射出的子弹数应显著多于 idle 档。
// 这是唯一能证明"倍率真的接到了开火上"的方式。
/*
 * 统计"开火决策次数"，而不是"落地子弹数"。
 *
 * 为什么改（v3.1.24 踩到）：原来数 playerBullets 的增量，但引入了
 * 单帧落地配额之后，快档更容易撞配额 → 落地数反而更少，门禁就报
 * "射速倍率接反了"。而实测开火决策是 20 → 36 次（×1.8），
 * 倍率完全正常 —— 是**测量指标选错了**，不是实现错了。
 *
 * 正确指标：给 _fireWeapon 打桩计数。它是"决定开火"的次数，
 * 不受落地配额影响，直接反映射速。
 */
await cdp.evaluate(`(function(){
  var wm = window.weaponManager;
  if (!wm || wm.__frenzyTraced) return 'already';
  wm.__frenzyTraced = true;
  window.__frenzyFireCount = 0;
  var orig = wm._fireWeapon.bind(wm);
  wm._fireWeapon = function(weaponId, cfg, stats){
    window.__frenzyFireCount++;
    return orig(weaponId, cfg, stats);
  };
  return 'traced';
})()`);

const fireCompare = await cdp.evaluate(`(function(){
  var g = window.game, f = window.frenzy;
  if (!g || !g.player) return { error: 'no player' };
  var wm = window.weaponManager;
  if (!wm || !wm.weaponSlots) return { error: 'no weaponSlots' };

  /*
   * 测量前先脱离暂停态与覆盖层 —— 否则 _update 被挡住，
   * 一帧都不会开火（这是之前 "0 vs 0" 的成因）。
   */
  function ensureRunning() {
    var ss = window.sceneStack;
    if (ss && ss.active !== 'gameplay') {
      try { ss.reset('gameplay'); } catch (e) {}
    }
    window._isLevelingUp = false;
    window._isWaveShopOpen = false;
    if (window.skillManager) {
      window.skillManager._isChoosing = false;
      window.skillManager._pendingLevelUps = 0;
    }
    var shop = document.getElementById('in-run-shop');
    if (shop) shop.style.display = 'none';
    if (window._shopState) window._shopState.open = false;
    if (g.isPaused && typeof g.resume === 'function') g.resume();
    return !g.isPaused;
  }

  // 用真实 RAF 推进 3 秒，统计开火决策
  function countShots(ms) {
    return new Promise(function (resolve) {
      window.__frenzyFireCount = 0;
      var start = performance.now();
      function step() {
        if (performance.now() - start >= ms) { resolve(window.__frenzyFireCount); return; }
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
  }

  f.reset();
  ensureRunning();
  var idleState = f.getState();
  return countShots(3000).then(function (idleShots) {
    f.reset();
    for (var k = 0; k < 60; k++) f.onKill('boss');
    var hotState = f.getState();
    ensureRunning();
    return countShots(3000).then(function (hotShots) {
      return {
        idleTier: idleState.tier, idleFire: idleState.fireRateMultiplier, idleShots: idleShots,
        hotTier: hotState.tier, hotFire: hotState.fireRateMultiplier, hotShots: hotShots,
      };
    });
  });
})()`, 90000);

if (fireCompare.error) {
  fail(`无法对比开火数: ${fireCompare.error}`);
} else {
  info(`idle: tier=${fireCompare.idleTier} fire×${fireCompare.idleFire} 发射 ${fireCompare.idleShots}`);
  info(`${fireCompare.hotTier}: tier=${fireCompare.hotTier} fire×${fireCompare.hotFire} 发射 ${fireCompare.hotShots}`);
  if (fireCompare.hotShots > fireCompare.idleShots) {
    ok(`武器层确实使用了杀潮倍率（${fireCompare.idleShots} → ${fireCompare.hotShots} 发）`);
  } else if (fireCompare.hotShots === fireCompare.idleShots) {
    // 样本可能太小（武器冷却未跨过阈值），不足以判定"没接上"
    fail(`高蓄能档发射数未增加（${fireCompare.idleShots} vs ${fireCompare.hotShots}），射速倍率未接到开火路径`);
  } else {
    fail(`高蓄能档发射数反而更少（${fireCompare.idleShots} → ${fireCompare.hotShots}），接反了`);
  }
}

// 恢复干净状态，避免影响后续断言
await cdp.evaluate(`window.frenzy.reset()`);

// ---- 回落 ----
const decayed = await cdp.evaluate(`(async function(){
  // 直接推进足够长的时间（不击杀），验证衰减路径
  var f = window.frenzy;
  for (var i = 0; i < 900; i++) f.tick(100);
  return f.getState();
})()`, 40000);
info(`衰减后 tier=${decayed.tier} meter=${decayed.meter.toFixed(1)} fireRate=${decayed.fireRateMultiplier.toFixed(2)}`);
if (decayed.tier === 'idle') ok('停止击杀后回落到 idle');
else fail(`停止击杀 90s 后档位仍为 ${decayed.tier}`);

if (decayed.fireRateMultiplier === 1) ok('回落后射速倍率回到 1');
else fail(`回落后射速倍率仍为 ${decayed.fireRateMultiplier}`);

// ---- 异常 ----
const exc = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown');
if (exc.length === 0) ok('全程无未捕获异常');
else {
  fail(`${exc.length} 个未捕获异常`);
  for (const e of exc.slice(0, 3)) {
    info(JSON.stringify(e.params?.exceptionDetails?.exception?.description || e.params?.exceptionDetails?.text).slice(0, 200));
  }
}

cdp.close();
child.kill();

if (errors) {
  console.error(`\n${errors} frenzy-cdp assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nFrenzy CDP gate passed');
