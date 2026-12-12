#!/usr/bin/env node
/**
 * probe-frenzy.mjs — 定位"连杀不蓄能"的断点
 *
 * 门禁报「连杀 40 个后蓄能仍为 0」「真实路径击杀 0/40」，说明
 * handleEnemyKilled 整条路径在早期就抛错并被吞掉了。
 * 本探针逐步执行并**保留每一步的异常**，而不是像门禁那样 catch 后返回 false。
 *
 * 用法: node tools/probe-frenzy.mjs http://localhost:4173/
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';
const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });

const PORT = 9975;
const ch = spawn(exe, ['--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run',
  '--mute-audio', '--window-size=1280,800',
  '--user-data-dir=' + process.env.TEMP + '/stg-probe-frenzy', 'about:blank'], { stdio: 'ignore' });

async function ws() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const l = await r.json();
      const p = l.find((t) => t.type === 'page');
      if (p) return p.webSocketDebuggerUrl;
    } catch { /* retry */ }
    await sleep(200);
  }
  throw new Error('no cdp');
}

const s = new WebSocket(await ws());
await new Promise((res, rej) => { s.addEventListener('open', res); s.addEventListener('error', rej); });
let id = 0;
const pend = new Map();
const exceptions = [];
s.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    const { resolve, reject } = pend.get(m.id);
    pend.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') {
    exceptions.push(m.params?.exceptionDetails?.exception?.description || 'unknown');
  }
});
const send = (method, params = {}) => {
  const i = ++id;
  s.send(JSON.stringify({ id: i, method, params }));
  return new Promise((resolve, reject) => {
    pend.set(i, { resolve, reject });
    setTimeout(() => { if (pend.delete(i)) reject(new Error('timeout')); }, 30000);
  });
};
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) {
    return { __error: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  }
  return r.result.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
await sleep(5000);

await ev(`(function(){ var b=document.getElementById('btn-start'); if(b) b.click(); return 1; })()`);
await sleep(1300);
for (const sel of ['#character-select .character-card:not(.locked)', '#char-select .char-card', '#btn-talent-confirm', '.loadout-confirm']) {
  await ev(`(function(){ var el=document.querySelector(${JSON.stringify(sel)}); if(el&&(el.offsetParent!==null||el.getClientRects().length)) el.click(); return 1; })()`);
  await sleep(900);
}
await sleep(1500);
await ev(`(function(){
  var g=window.game;
  if(g.resume) g.resume();
  g.isPaused=false;
  var h=document.getElementById('hud'); if(h) h.style.display='flex';
  var m=document.getElementById('menu-screen'); if(m) m.style.display='none';
  g._update(0.0167);
  return 1;
})()`);

console.log('=== 1. 关键全局是否存在 ===');
const globals = await ev(`(function(){
  return {
    ParticleSystem: typeof window.ParticleSystem,
    Particle: typeof window.Particle,
    handleEnemyKilled: typeof window.handleEnemyKilled,
    frenzy: typeof window.frenzy,
    Enemy: typeof window.Enemy,
    GAME_CONFIG: typeof window.GAME_CONFIG,
  };
})()`);
console.log(JSON.stringify(globals, null, 1));

console.log('\n=== 2. ParticleSystem 关键方法 ===');
const methods = await ev(`(function(){
  var ps = window.ParticleSystem;
  if (!ps) return { missing: true };
  var need = ['screenFlash','damageNumber','explosion','hitEffect','spark','levelUpEffect','bulletImpact','weaponTrail','trail'];
  var out = {};
  for (var i = 0; i < need.length; i++) out[need[i]] = typeof ps[need[i]];
  return out;
})()`);
console.log(JSON.stringify(methods, null, 1));

console.log('\n=== 3. 逐个调用粒子方法（保留异常）===');
const calls = await ev(`(function(){
  var ps = window.ParticleSystem;
  var g = window.game;
  var results = {};
  function tryCall(name, args) {
    try { ps[name].apply(ps, args); results[name] = 'ok'; }
    catch (e) { results[name] = 'THROW: ' + (e && e.message ? e.message : String(e)); }
  }
  tryCall('screenFlash', ['rgba(255,255,255,0.2)', 100]);
  tryCall('damageNumber', [100, 100, 999, '#fff', false, false]);
  tryCall('explosion', [100, 100, 'normal']);
  tryCall('hitEffect', [100, 100]);
  tryCall('spark', [100, 100]);
  tryCall('levelUpEffect', [100, 100]);
  tryCall('bulletImpact', [100, 100, 'standard', '#fff']);
  tryCall('weaponTrail', [100, 100, 'standard', '#fff', 2]);
  tryCall('trail', [100, 100, '#fff', 2]);
  return results;
})()`);
console.log(JSON.stringify(calls, null, 1));

console.log('\n=== 4. frenzy.onKill 直接调用 ===');
const direct = await ev(`(function(){
  if (!window.frenzy) return { missing: true };
  window.frenzy.reset();
  var r = window.frenzy.onKill('normal');
  return { ret: r, state: window.frenzy.getState() };
})()`);
console.log(JSON.stringify(direct, null, 1));

console.log('\n=== 5. handleEnemyKilled 单次调用（保留异常）===');
const single = await ev(`(function(){
  var g = window.game;
  if (typeof window.handleEnemyKilled !== 'function') return { missing: true };
  var EnemyCtor = window.Enemy, CFG = window.GAME_CONFIG;
  var types = Object.keys(CFG.ENEMIES || {});
  var e;
  try { e = new EnemyCtor({ x: 300, y: 200 }, CFG.ENEMIES[types[0]], 0); }
  catch (err) { return { createError: String(err) }; }
  try { g.addEntity(e); g._update(0.0167); }
  catch (err) { return { addError: String(err) }; }
  e.hp = 0; e.active = false;
  window.frenzy.reset();
  try {
    window.handleEnemyKilled(e, false, 99999);
  } catch (err) {
    return { handlerThrew: String(err && err.message ? err.message : err), stack: String(err && err.stack || '').slice(0, 400) };
  }
  return { ok: true, state: window.frenzy.getState() };
})()`);
console.log(JSON.stringify(single, null, 1));

console.log('\n=== 6. 页面未捕获异常 ===');
console.log(exceptions.length ? exceptions.slice(0, 5).join('\n---\n') : '(无)');

s.close();
ch.kill();
process.exit(0);
