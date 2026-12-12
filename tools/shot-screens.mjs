#!/usr/bin/env node
/**
 * shot-screens.mjs — 截取四个菜单屏幕，用于目视确认布局修复
 *
 * 用法: node tools/shot-screens.mjs http://localhost:4173/ [outDir]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';

const URL_ = process.argv[2] || 'http://localhost:4173/';
const OUT = process.argv[3] || 'artifacts/shots';

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });
if (!exe) { console.error('未找到 Chrome/Edge'); process.exit(2); }

fs.mkdirSync(OUT, { recursive: true });

const PORT = 9930 + Math.floor(Math.random() * 30);
const child = spawn(exe, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run', '--mute-audio',
  '--window-size=1348,1149',
  '--user-data-dir=' + process.env.TEMP + '/stg-shot-' + PORT, 'about:blank',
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
    setTimeout(() => { if (pend.delete(i)) reject(new Error('timeout ' + method)); }, 40000);
  });
};
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};

async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const p = path.join(OUT, name + '.png');
  fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
  console.log('  shot →', p);
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1348, height: 1149, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: URL_ });
await sleep(5000);

console.log('1. 主菜单');
await shot('1-menu');

console.log('2. 角色选择');
await ev(`(function(){ var b=document.getElementById('btn-start'); if(b) b.click(); return 1; })()`);
await sleep(1400);
await shot('2-character');

console.log('3. 流派选择');
await ev(`(function(){ var c=document.querySelector('#character-select .character-card:not(.locked)'); if(c) c.click(); return 1; })()`);
await sleep(1800);
await shot('3-faction');

console.log('4. 武器配置');
await ev(`(function(){ var c=document.querySelector('#char-select .char-card, #char-select .faction-card'); if(c) c.click(); return 1; })()`);
await sleep(1600);
await ev(`(function(){ var b=document.getElementById('btn-talent-confirm'); if(b) b.click(); return 1; })()`);
await sleep(2000);
await shot('4-loadout');

sock.close();
child.kill();
process.exit(0);
