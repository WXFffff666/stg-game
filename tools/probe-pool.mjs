#!/usr/bin/env node
/**
 * probe-pool.mjs — 检查粒子池里对象的原型完整性
 *
 * "l.init is not a function" 说明池里混入了不带 Particle 原型的空壳。
 * 本探针直接看池内容，以及 getFromPool 的返回，定位是哪一步漏掉了替换。
 *
 * 用法: node tools/probe-pool.mjs http://localhost:4173/
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';
const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });

const PORT = 9976;
const ch = spawn(exe, ['--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run',
  '--mute-audio', '--window-size=1280,800',
  '--user-data-dir=' + process.env.TEMP + '/stg-probe-pool', 'about:blank'], { stdio: 'ignore' });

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
s.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    const { resolve, reject } = pend.get(m.id);
    pend.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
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
  if (r.exceptionDetails) return { __error: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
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
await ev(`(function(){ var g=window.game; if(g.resume)g.resume(); g.isPaused=false; g._update(0.0167); return 1; })()`);

console.log('=== 池状态 ===');
const pool = await ev(`(function(){
  var g = window.game;
  var p = g.particlePool;
  var items = p._items || [];
  var noInit = 0, withInit = 0, samples = [];
  for (var i = 0; i < items.length; i++) {
    var o = items[i];
    if (o && typeof o.init === 'function') withInit++;
    else { noInit++; if (samples.length < 3) samples.push(JSON.stringify(Object.keys(o || {}))); }
  }
  return {
    poolLength: p.length, itemsCount: items.length,
    withInit: withInit, noInit: noInit, samples: samples,
    ctorName: items[0] ? (items[0].constructor ? items[0].constructor.name : '?') : 'empty',
  };
})()`);
console.log(JSON.stringify(pool, null, 1));

console.log('\n=== getFromPool 返回对象是否完整 ===');
const got = await ev(`(function(){
  var g = window.game;
  var out = [];
  for (var i = 0; i < 5; i++) {
    var o = g.getFromPool(g.particlePool, window.ParticleSystem._factory);
    out.push({
      hasInit: !!(o && typeof o.init === 'function'),
      ctor: o && o.constructor ? o.constructor.name : '?',
      placeholder: !!(o && o._particlePlaceholder),
    });
  }
  return out;
})()`);
console.log(JSON.stringify(got, null, 1));

console.log('\n=== spawn 单次（看是否抛）===');
const spawnRes = await ev(`(function(){
  try {
    window.ParticleSystem.spawn(100, 100, { count: 1, speed: 10, life: 100, size: 2 });
    return 'ok';
  } catch (e) { return 'THROW: ' + (e && e.message ? e.message : String(e)); }
})()`);
console.log(spawnRes);

s.close();
ch.kill();
process.exit(0);
