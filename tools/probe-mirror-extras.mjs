#!/usr/bin/env node
/**
 * probe-mirror-extras.mjs — 定位影子层 extra 的具体来历
 *
 * 双写门禁报 extra>0 时，需要知道那个实体"卡在哪个状态"：
 * 是否还在 entities、是否在 pendingRemove、三套反向指针是什么值。
 * 本探针就是跑一段真实战斗后调用 ShadowMirror.diagnoseExtras() 打印这些线索。
 *
 * 用法: node tools/probe-mirror-extras.mjs http://localhost:4173/ [--seconds 8]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';
const argv = process.argv.slice(3);
const si = argv.indexOf('--seconds');
const SECONDS = si >= 0 ? Number(argv[si + 1]) : 8;

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });
if (!exe) { console.error('未找到 Chrome/Edge'); process.exit(2); }

const PORT = 9940 + Math.floor(Math.random() * 50);
const child = spawn(exe, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run', '--mute-audio',
  '--window-size=1280,800',
  '--user-data-dir=' + process.env.TEMP + '/stg-probe-mirror-' + PORT, 'about:blank',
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
sock.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) {
    const { resolve, reject } = pend.get(m.id);
    pend.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
  }
});
const send = (method, params = {}) => {
  const i = ++id;
  sock.send(JSON.stringify({ id: i, method, params }));
  return new Promise((resolve, reject) => {
    pend.set(i, { resolve, reject });
    setTimeout(() => { if (pend.delete(i)) reject(new Error('timeout ' + method)); }, 30000);
  });
};
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: URL_ + (URL_.includes('?') ? '&' : '?') + 'shadow=1' });
await sleep(5000);

await ev(`(function(){var b=document.getElementById('btn-start');if(b)b.click();return 1})()`);
await sleep(1200);
for (const sel of ['#character-select .character-card:not(.locked)', '#char-select .char-card', '#btn-talent-confirm', '.loadout-confirm']) {
  await ev(`(function(){var el=document.querySelector(${JSON.stringify(sel)});if(el&&(el.offsetParent!==null||el.getClientRects().length))el.click();return 1})()`);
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
  window.__shadowMirror.configureBudgets(g.ENTITY_LIMITS||{});
  return 1;
})()`);

console.log(`跑真实战斗 ${SECONDS}s ...`);
await sleep(SECONDS * 1000);

const diag = await ev(`(function(){
  var g=window.game, m=window.__shadowMirror;
  var d=m.compare(g.entities, g.pendingRemove||[]);
  var extras=m.diagnoseExtras(g.entities, g.pendingRemove||[]);
  var ledger=m.enterExitLedger();
  return {
    divergence: d, extras: extras,
    liveCount: g.entities.length,
    pendingRemove: (g.pendingRemove||[]).length,
    ledger: ledger,
  };
})()`);

console.log('\n=== 差异 ===');
console.log(JSON.stringify(diag.divergence, null, 1));
console.log(`\n=== 世界状态 === entities=${diag.liveCount} pendingRemove=${diag.pendingRemove}`);
console.log('\n=== 入/离世界对账（diff 应等于当前存活数）===');
const L = diag.ledger;
console.log('  enter:', JSON.stringify(L.enter));
console.log('  exit :', JSON.stringify(L.exit));
console.log('  diff :', JSON.stringify(L.diff));
console.log(`  重复进入(池复用)=${L.reenlog}  无句柄离开=${L.exitWithoutId}`);
console.log('\n=== extra 明细 ===');
if (!diag.extras.length) console.log('  （无）');
for (const line of diag.extras) console.log('  ' + line);

sock.close();
child.kill();
process.exit(0);
