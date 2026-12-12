#!/usr/bin/env node
/**
 * probe-grid.mjs — 查 loadout-grid 的计算样式，定位居中失效原因
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';
const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });

const PORT = 9988;
const ch = spawn(exe, ['--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run',
  '--mute-audio', '--window-size=1348,1149',
  '--user-data-dir=' + process.env.TEMP + '/stg-dbg-grid', 'about:blank'], { stdio: 'ignore' });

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
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1348, height: 1149, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: URL_ });
await sleep(4500);

await ev(`(function(){ var b=document.getElementById('btn-start'); if(b) b.click(); return 1; })()`);
await sleep(1300);
await ev(`(function(){ var c=document.querySelector('#character-select .character-card:not(.locked)'); if(c) c.click(); return 1; })()`);
await sleep(1600);
await ev(`(function(){ var c=document.querySelector('#char-select .char-card, #char-select .faction-card'); if(c) c.click(); return 1; })()`);
await sleep(1500);
await ev(`(function(){ var b=document.getElementById('btn-talent-confirm'); if(b) b.click(); return 1; })()`);
await sleep(2000);

const info = await ev(`(function(){
  var g = document.querySelector('#loadout-screen .loadout-grid');
  if (!g) return { missing: true };
  var cs = getComputedStyle(g);
  var cards = g.querySelectorAll('.loadout-card');
  var gr = g.getBoundingClientRect();
  var fr = cards.length ? cards[0].getBoundingClientRect() : null;
  return {
    gridW: Math.round(gr.width),
    gridLeft: Math.round(gr.left),
    gridRight: Math.round(gr.right),
    gridTemplateColumns: cs.gridTemplateColumns,
    justifyContent: cs.justifyContent,
    padding: cs.padding,
    width: cs.width,
    cardCount: cards.length,
    cardLeft: fr ? Math.round(fr.left) : null,
    cardW: fr ? Math.round(fr.width) : null,
    // 屏幕容器宽度，判断 720 从哪来
    screenW: Math.round(document.getElementById('loadout-screen').getBoundingClientRect().width),
  };
})()`);
console.log(JSON.stringify(info, null, 1));

s.close();
ch.kill();
process.exit(0);
