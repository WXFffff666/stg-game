/**
 * probe-pause-stuck.mjs — 定位"游戏在 ~20s 后永久暂停"
 *
 * 上一步 probe-hpbar 实测发现：t=20s 之后 paused=true 且永不恢复，
 * HUD tick 冻结在 5144。这与用户报的"血条不动/不见了 + 不死"高度吻合。
 *
 * 本探针在暂停发生时抓现场：
 *   · sceneStack.active / _isLevelingUp / _isChoosing / _pendingLevelUps
 *   · 升级界面 DOM 的可见性
 *   · game.pause 的调用来源（用调用栈快照）
 *
 * 用法: node tools/probe-pause-stuck.mjs [url]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = process.argv[2] || 'http://localhost:4180/';

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });

const PORT = 9965;
const profile = path.join(process.env.TEMP || '.', 'stg-probe-pause-' + Date.now());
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
    setTimeout(() => { if (pend.delete(i)) reject(new Error('timeout')); }, 30000);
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

// 进入战斗（与 probe-hpbar 完全一致 —— 那条路径实测可用）
{
  const started = await ev(`(function(){
    try {
      if (typeof window.startGame === 'function') { window.startGame(); return 'startGame'; }
      var btn = document.getElementById('btn-start');
      if (btn) { btn.click(); return 'btn-start'; }
      return 'none';
    } catch (e) { return 'err:' + e.message; }
  })()`);
  console.log('开战入口:', started);
}
await sleep(1200);
for (const sel of [
  "document.querySelector('#character-select .character-card:not(.locked)')",
  "document.querySelector('#char-select .char-card')",
  "document.getElementById('btn-talent-confirm')",
  "document.querySelector('.loadout-confirm')",
]) {
  const r = await ev(`(function(){
    var el = ${sel};
    if (!el) return 'missing';
    if (el.offsetParent === null && el.getClientRects().length === 0) return 'hidden';
    el.click(); return 'clicked';
  })()`);
  console.log('  ' + r);
  await sleep(900);
}
await sleep(1800);

/*
 * 给 game.pause 打桩，记录每次调用的调用栈 —— 直接看"谁暂停的"。
 */
await ev(`(function(){
  var g = window.game;
  if (!g || g.__pauseTraced) return 'already';
  g.__pauseTraced = true;
  var orig = g.pause.bind(g);
  window.__pauseLog = [];
  g.pause = function(){
    var st = '';
    try { st = (new Error()).stack.split('\\n').slice(1, 5).join(' | '); } catch(e) {}
    window.__pauseLog.push({ t: Date.now(), stack: st });
    if (window.__pauseLog.length > 30) window.__pauseLog.shift();
    return orig();
  };
  return 'traced';
})()`);

console.log('=== 采样（每 3 秒，看 paused 何时变 true 且不再恢复）===');
/*
 * 判定"卡死"要区分三种暂停：
 *   1 开场暂停（t=0，正常，随后会恢复）
 *   2 升级选技能暂停（正常，选完会恢复）
 *   3 卡死（暂停后 tick 不再推进，且超过 N 秒没恢复）
 *
 * 第一版把 t=0 的开场暂停当成卡死，导致探针 9 秒就退出了 —— 判据错。
 * 现在用"tick 是否继续推进"作为恢复的证据。
 */
let sawRunning = false;
let lastTick = -1;
let frozenSince = null;
let stuckAt = null;
for (let t = 0; t <= 90; t += 3) {
  const r = await ev(`(function(){
    var g = window.game;
    var ss = window.sceneStack;
    var lv = document.getElementById('level-up-screen') || document.querySelector('.level-up-overlay');
    function vis(el){
      if (!el) return 'missing';
      var cs = getComputedStyle(el);
      if (cs.display === 'none') return 'none';
      var rc = el.getBoundingClientRect();
      return (rc.width>0 && rc.height>0) ? 'visible' : 'zero';
    }
    return {
      paused: g && g.isPaused,
      tick: g && g._hudFrame,
      hp: g && g.player ? g.player.hp : null,
      scene: g && g.scene,
      ssActive: ss ? ss.active : 'no-stack',
      isLevelingUp: !!window._isLevelingUp,
      isChoosing: window.skillManager ? !!window.skillManager._isChoosing : null,
      pending: window.skillManager ? window.skillManager._pendingLevelUps : null,
      wasPausedFlag: window.skillManager ? window.skillManager._wasPausedBeforeLevelUp : 'n/a',
      levelUpVis: vis(lv),
      pauseLogLen: window.__pauseLog ? window.__pauseLog.length : 0,
      // 商店状态：这是 t=33s 卡死的真正来源
      shopOpen: window._shopState ? !!window._shopState.open : null,
      isWaveShopOpen: !!window._isWaveShopOpen,
      shopVis: vis(document.getElementById('in-run-shop')),
      hudVis: vis(document.getElementById('hud')),
      pauseOverlayVis: vis(document.getElementById('pause-overlay')),
    };
  })()`);

  const tickMoved = lastTick >= 0 && r.tick > lastTick;
  if (!r.paused && tickMoved) sawRunning = true;
  if (r.paused) {
    if (frozenSince === null) frozenSince = t;
    // 暂停持续超过 15 秒且此前确实在跑 → 判定卡死
    if (sawRunning && t - frozenSince >= 15 && stuckAt === null) stuckAt = frozenSince;
  } else {
    frozenSince = null;
  }
  lastTick = r.tick;

  console.log(`t=${String(t).padStart(2)}s paused=${r.paused} tick=${r.tick} hp=${r.hp}`
    + ` ss=${r.ssActive} lvUp=${r.isLevelingUp} choosing=${r.isChoosing}`
    + ` | shop=${r.shopOpen}/${r.isWaveShopOpen}/${r.shopVis} hud=${r.hudVis} pauseUI=${r.pauseOverlayVis}`
    + (frozenSince !== null ? ` [暂停 ${t - frozenSince}s]` : ''));

  if (stuckAt !== null) break;
  await sleep(3000);
}
if (stuckAt !== null) {
  console.log(`\n>>> 判定卡死：自 t=${stuckAt}s 起暂停且 tick 不再推进`);
} else {
  console.log('\n>>> 未检测到卡死（90 秒内 tick 持续推进）');
}

console.log('\n=== pause 调用栈（最近 5 次）===');
const log = await ev(`(function(){ return window.__pauseLog || []; })()`);
if (Array.isArray(log) && log.length) {
  for (const e of log.slice(-5)) {
    console.log('---');
    console.log(String(e.stack).split(' | ').join('\n  '));
  }
} else {
  console.log('(没有捕获到 pause 调用)');
}

s.close();
ch.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(0);
