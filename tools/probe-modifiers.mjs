#!/usr/bin/env node
/**
 * 临时探针: 追踪 idle 期 player._modifiers 的增长来源。
 * 不是门禁, 只用于定位"属性修正无界增长/不收敛"的具体来源。
 *
 * 用法: node tools/probe-modifiers.mjs http://localhost:4180/ [--seconds 40]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';
const argv = process.argv.slice(3);
const secIdx = argv.indexOf('--seconds');
const SECONDS = secIdx >= 0 ? Number(argv[secIdx + 1]) : 40;

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
const exe = CHROME_CANDIDATES.find((p) => { try { return fs.existsSync(p); } catch { return false; } });
if (!exe) { console.error('未找到 Chrome/Edge'); process.exit(2); }

const PORT = 9400 + Math.floor(Math.random() * 200);
const child = spawn(exe, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  '--no-first-run', '--no-default-browser-check', '--mute-audio',
  '--window-size=1280,800',
  '--user-data-dir=' + process.env.TEMP + '/stg-probe-' + PORT,
  'about:blank',
], { stdio: 'ignore' });

async function getWs() {
  for (let i = 0; i < 50; i++) {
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
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); }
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
      }
    });
    return c;
  }
  send(method, params = {}, timeoutMs = 20000) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => { if (this.pending.delete(id)) reject(new Error('timeout: ' + method)); }, timeoutMs);
    });
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const cdp = await CDP.open(await getWs());
await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Page.navigate', { url: URL_ });
await sleep(4500);

// 与 soak 门禁完全一致的进入战斗链路
await cdp.evaluate(`(function(){ var b=document.getElementById('btn-start'); if(b){b.click();return 'btn-start';} return 'none'; })()`);
await sleep(1200);
for (const [label, sel] of [
  ['角色选择', '#character-select .character-card:not(.locked)'],
  ['流派选择', '#char-select .char-card'],
  ['天赋确认', '#btn-talent-confirm'],
  ['起始武器', '.loadout-confirm'],
]) {
  const expr = `(function(){
    var el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return 'missing';
    if (el.offsetParent === null && el.getClientRects().length === 0) return 'hidden';
    el.click(); return 'clicked';
  })()`;
  try { console.log('  ' + label + ':', await cdp.evaluate(expr)); }
  catch (e) { console.log('  ' + label + ': err'); }
  await sleep(850);
}
await sleep(1500);

// 学 20 个真实技能(与 soak 一致),制造 stat modifier 负载
const learn = await cdp.evaluate(`(function(){
  var sm = window.skillManager;
  if (!sm || typeof sm.learnSkill !== 'function') return { error: 'no learnSkill' };
  var ids = ((window.GAME_CONFIG || {}).SKILLS || []).map(function(s){ return s && s.id; }).filter(Boolean);
  var learned = 0;
  for (var i = 0; i < Math.min(20, ids.length); i++) {
    try { sm.learnSkill(ids[i]); learned++; } catch (e) {}
  }
  return { learned: learned, pool: ids.length };
})()`);
console.log('  学技能:', JSON.stringify(learn));

const resumed = await cdp.evaluate(`(function(){
  var g = window.game;
  if (typeof g.resume === 'function') { try { g.resume(); } catch (e) {} }
  g.isPaused = false;
  var hud = document.getElementById('hud'); if (hud) hud.style.display = 'flex';
  var menu = document.getElementById('menu-screen'); if (menu) menu.style.display = 'none';
  var pause = document.getElementById('pause-overlay'); if (pause) pause.style.display = 'none';
  g._update(0.0167);
  return { paused: g.isPaused, entities: (g.entities||[]).length, player: !!(g.player && g.player.active) };
})()`);
console.log('  战斗态:', JSON.stringify(resumed));

const SNAP = `(function(){
  var p = window.game && window.game.player;
  var sm = window.skillManager;
  if (!p || !p._modifiers) return { error: 'no player', scene: window.game ? window.game.scene : null };
  var out = {};
  for (var k in p._modifiers) {
    if (!Array.isArray(p._modifiers[k])) continue;
    out[k] = p._modifiers[k].map(function (m) {
      return (m.op || '?') + ':' + m.value + (m._tempId != null ? '@t' + m._tempId : '@perm') + (m.condition ? '[' + m.condition + ']' : '');
    });
  }
  return {
    scene: window.game.scene,
    paused: window.game.isPaused,
    mods: out,
    total: Object.keys(out).reduce(function (n, k) { return n + out[k].length; }, 0),
    tempBuffs: sm && sm._tempBuffs ? sm._tempBuffs.length : -1,
    timers: sm && sm._activeTimers ? sm._activeTimers.length : -1,
  };
})()`;

console.log(`=== 观察 ${SECONDS}s, 每 2s 采样一次 ===`);
let prev = null;
for (let t = 0; t <= SECONDS; t += 2) {
  const s = await cdp.evaluate(SNAP);
  if (s.error) { console.log(`t=${t}s ERROR ${s.error} scene=${s.scene}`); await sleep(2000); continue; }
  const delta = prev && s.total > prev.total ? ` (+${s.total - prev.total})` : '';
  console.log(`t=${String(t).padStart(3)}s scene=${s.scene} paused=${s.paused} total=${String(s.total).padStart(3)} timers=${s.timers} tempBuffs=${s.tempBuffs}${delta}`);
  if (delta) {
    for (const k of Object.keys(s.mods)) {
      const before = (prev.mods[k] || []).length;
      const after = s.mods[k].length;
      if (after > before) console.log(`      + ${k}: ${s.mods[k].slice(before).join(', ')}`);
    }
  }
  prev = s;
  await sleep(2000);
}

console.log('=== 最终 _modifiers 快照 ===');
console.log(JSON.stringify(prev && prev.mods, null, 2));

cdp.close();
child.kill();
process.exit(0);
