/**
 * probe-frenzy-rate.mjs — 区分「配额限流」与「射速倍率没接上」
 *
 * 现象：verify-frenzy-cdp 报 idle 发射 35、blazing 发射 16（更少）。
 * 两种可能：
 *   A. 射速倍率真的没生效（武器层没用 frenzy.fireRateMul）
 *   B. 倍率生效了，但快档撞单帧配额，落地数反而被限流
 *
 * 区分方法：直接统计 **fireTimer 的消耗次数**（即"决定开火"的次数）
 * 而不是"落地子弹数"。前者不受配额影响。
 *
 * 用法: node tools/probe-frenzy-rate.mjs [url]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';

const URL_ = process.argv[2] || 'http://localhost:4180/';

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });

const PORT = 9971;
const profile = path.join(process.env.TEMP || '.', 'stg-probe-frate-' + Date.now());
const ch = spawn(exe, ['--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run',
  '--mute-audio', '--window-size=1280,800', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: 'ignore' });

async function wsUrl() {
  for (let i = 0; i < 80; i++) {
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

const s = new WebSocket(await wsUrl());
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
    setTimeout(() => { if (pend.delete(i)) reject(new Error('timeout')); }, 40000);
  });
};
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  return r.result.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
await sleep(6000);

await ev(`(function(){ var b=document.getElementById('btn-start'); if(b) b.click(); return true; })()`);
await sleep(1200);
for (const sel of [
  "document.querySelector('#character-select .character-card:not(.locked)')",
  "document.querySelector('#char-select .char-card')",
  "document.getElementById('btn-talent-confirm')",
  "document.querySelector('.loadout-confirm')",
]) {
  await ev(`(function(){ var el=${sel}; if(el) el.click(); return true; })()`);
  await sleep(900);
}
await sleep(2500);

/*
 * 给 _fireWeapon 打桩计数 —— 这是"决定开火"的次数，不受落地配额影响。
 * 同时记下每次开火时的 frenzy 倍率，确认它真的被读到。
 */
await ev(`(function(){
  var wm = window.weaponManager;
  if (!wm || wm.__fireTraced) return 'already';
  wm.__fireTraced = true;
  window.__fireLog = [];
  var orig = wm._fireWeapon.bind(wm);
  wm._fireWeapon = function(weaponId, cfg, stats){
    var fm = window.frenzy ? window.frenzy.fireRateMul() : 1;
    window.__fireLog.push({ t: Date.now(), weaponId: weaponId, frenzyMul: fm });
    return orig(weaponId, cfg, stats);
  };
  return 'traced';
})()`);

const measure = async (label, setup) => {
  await ev(`(function(){ window.__fireLog = []; return 'cleared'; })()`);
  if (setup) await ev(setup);
  await sleep(3000);
  const r = await ev(`(function(){
    var log = window.__fireLog || [];
    var g = window.game;
    return {
      fireCalls: log.length,
      avgMul: log.length ? (log.reduce(function(a,b){return a+b.frenzyMul;},0)/log.length) : 0,
      tier: window.frenzy ? window.frenzy.getState().tier : null,
      activeBullets: (g && g.playerBullets ? g.playerBullets.filter(function(b){return b&&b.active;}).length : 0),
      overload: g && g._overloadLevel,
      paused: g && g.isPaused,
    };
  })()`);
  console.log(`  ${label}: 开火决策 ${r.fireCalls} 次, 平均倍率 ×${r.avgMul.toFixed(2)},`
    + ` tier=${r.tier}, 场上活跃子弹 ${r.activeBullets}, overload=${r.overload}, paused=${r.paused}`);
  return r;
};

console.log('=== 对比两档（统计"开火决策"而非"落地数"）===');
const idle = await measure('idle ', `(function(){
  window.frenzy.reset();
  var g=window.game;
  if (g && g.isPaused) g.resume();
  return 'ok';
})()`);

const hot = await measure('blazing', `(function(){
  window.frenzy.reset();
  for (var k=0;k<60;k++) window.frenzy.onKill('boss');
  var g=window.game;
  if (g && g.isPaused) g.resume();
  return window.frenzy.getState();
})()`);

console.log('\n=== 结论 ===');
if (hot.avgMul > idle.avgMul * 1.2) {
  console.log(`✓ 射速倍率确实被读到（×${idle.avgMul.toFixed(2)} → ×${hot.avgMul.toFixed(2)}）`);
} else {
  console.log(`✗ 倍率没被读到（×${idle.avgMul.toFixed(2)} → ×${hot.avgMul.toFixed(2)}）`);
}
if (hot.fireCalls > idle.fireCalls) {
  console.log(`✓ 快档开火次数更多（${idle.fireCalls} → ${hot.fireCalls}）—— 射速加成生效`);
} else if (hot.fireCalls === idle.fireCalls) {
  console.log(`△ 两档开火次数相同（${idle.fireCalls}）—— 可能受武器冷却上限约束`);
} else {
  console.log(`✗ 快档开火次数更少（${idle.fireCalls} → ${hot.fireCalls}）—— 有东西在反向限流`);
}
if (hot.overload > 0) {
  console.log(`注意：测量时处于过载保护等级 ${hot.overload}，落地配额被收紧`);
}

s.close();
ch.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(0);
