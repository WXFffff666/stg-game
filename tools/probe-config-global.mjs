#!/usr/bin/env node
/**
 * probe-config-global.mjs — 诊断 GAME_CONFIG 全局在 legacy 求值期的可见性
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';
const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });

const PORT = 9977;
const ch = spawn(exe, ['--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run',
  '--mute-audio', '--window-size=1280,800',
  '--user-data-dir=' + process.env.TEMP + '/stg-probe-cfg', 'about:blank'], { stdio: 'ignore' });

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
const logs = [];
s.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    const { resolve, reject } = pend.get(m.id);
    pend.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') {
    exceptions.push(m.params?.exceptionDetails?.exception?.description || 'unknown');
  } else if (m.method === 'Runtime.consoleAPICalled') {
    const a = (m.params.args || []).map((x) => x.value ?? x.description ?? '').join(' ');
    if (a) logs.push(m.params.type + ': ' + a.slice(0, 200));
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
await sleep(6000);

console.log('=== 全局可见性 ===');
const g = await ev(`(function(){
  return {
    GAME_CONFIG: typeof window.GAME_CONFIG,
    configKeys: window.GAME_CONFIG ? Object.keys(window.GAME_CONFIG).length : 0,
    game: typeof window.game,
    UI: typeof window.UI,
    Enemy: typeof window.Enemy,
    gameConfigGlobalVar: (function(){ try { return typeof GAME_CONFIG; } catch(e) { return 'REF_ERROR'; } })(),
  };
})()`);
console.log(JSON.stringify(g, null, 1));

console.log('\n=== 关键配置段 ===');
const seg = await ev(`(function(){
  var c = window.GAME_CONFIG;
  if (!c) return { missing: true };
  return {
    hasBalance: !!c.BALANCE,
    hasEnemies: !!c.ENEMIES,
    hasWeapons: !!c.WEAPONS,
    hasCharacters: !!c.CHARACTERS,
    hasFactions: !!c.FACTIONS,
    enemyCount: c.ENEMIES ? Object.keys(c.ENEMIES).length : 0,
    weaponCount: c.WEAPONS ? Object.keys(c.WEAPONS).length : 0,
    charCount: c.CHARACTERS ? Object.keys(c.CHARACTERS).length : 0,
    rarity: !!c.RARITY_WEIGHTS,
    deadPerm: !!c.DEAD_PERMANENT_UPGRADES,
  };
})()`);
console.log(JSON.stringify(seg, null, 1));

console.log('\n=== 未捕获异常 ===');
console.log(exceptions.length ? exceptions.slice(0, 6).join('\n---\n') : '(无)');

console.log('\n=== 控制台（前 20 条）===');
for (const l of logs.slice(0, 20)) console.log('  ' + l);

s.close();
ch.kill();
process.exit(0);
