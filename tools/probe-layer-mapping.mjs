#!/usr/bin/env node
/**
 * probe-layer-mapping.mjs — 定位"层不一致"是映射错还是压缩改写
 *
 * 影子层报 `enemyBullet legacy=5 vs (enemyBullet/Bullet)=4` 这类差异时，
 * 需要判断两种可能：
 *   A. 我们的 (kind, subtype) 推导错了
 *   B. 生产产物里 constructor.name 被压缩改写成单字母，
 *      导致落到骨架字段兜底分支（该分支对 Bullet 一律返回 playerBullet）
 *
 * 用 ShadowMirror.explainLayer() 直接看推导链。
 *
 * 用法: node tools/probe-layer-mapping.mjs http://localhost:4173/ [--seconds 10]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';
const argv = process.argv.slice(3);
const si = argv.indexOf('--seconds');
const SECONDS = si >= 0 ? Number(argv[si + 1]) : 10;

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });
if (!exe) { console.error('未找到 Chrome/Edge'); process.exit(2); }

const PORT = 9960 + Math.floor(Math.random() * 30);
const child = spawn(exe, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run', '--mute-audio',
  '--window-size=1280,800',
  '--user-data-dir=' + process.env.TEMP + '/stg-probe-layer-' + PORT, 'about:blank',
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
await send('Page.navigate', { url: URL_ });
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
  return 1;
})()`);

console.log(`跑 ${SECONDS}s 采样各分类的层推导链 ...`);
await sleep(SECONDS * 1000);

const report = await ev(`(function(){
  var g = window.game, m = window.__shadowMirror;
  var byCat = {};
  for (var i = 0; i < g.entities.length; i++) {
    var e = g.entities[i];
    if (!e || !e.active) continue;
    var cat = e.category || '?';
    if (byCat[cat]) continue;          // 每类取一个样本
    byCat[cat] = m.explainLayer(e);
  }
  return byCat;
})()`);

console.log('\n=== 各分类的层推导链 ===');
for (const [cat, info] of Object.entries(report)) {
  console.log(`\n  ${cat}`);
  console.log(`    ctorName      = ${info.ctorName}`);
  console.log(`    inferred      = ${info.inferredKind}/${info.inferredSubtype ?? '-'}`);
  console.log(`    tableLayer    = ${info.tableLayer}`);
  console.log(`    actualDraw    = ${info.actualDrawLayer}`);
  console.log(`    ${info.tableLayer === info.actualDrawLayer ? 'MATCH' : 'MISMATCH'}`);
}

sock.close();
child.kill();
process.exit(0);
