/**
 * probe-hpbar.mjs — 实测玩家血条与 hp 数值在长局中的变化
 *
 * 用户报告：跑一两分钟后「血条整个不见了」，而且「永远不死」。
 *
 * 本探针在真实浏览器里跑一段时间，定期采样：
 *   · player.hp / maxHp / invincibleTimer / shield
 *   · HUD 血条 DOM 的 display / width / 父容器可见性
 *   · game.isPaused / scene
 *   · 是否已经 gameOver
 *
 * 目的是把"血条消失"归因到具体一环：
 *   A. hp 数值异常（0 或 NaN）
 *   · B. maxHp 异常（极大 → 宽度趋 0）
 *   · C. HUD 容器被 display:none
 *   · D. 血条元素自身 width=0%
 *   · E. 更新循环停止（updateHUD 不再被调用）
 *
 * 用法: node tools/probe-hpbar.mjs [url] [seconds]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = process.argv[2] || 'http://localhost:4180/';
const SECONDS = Number(process.argv[3] || 90);

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });

const PORT = 9963;
const profile = path.join(process.env.TEMP || '.', 'stg-probe-hpbar-' + Date.now());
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
const errors = [];
s.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    const { resolve, reject } = pend.get(m.id);
    pend.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') {
    errors.push(m.params?.exceptionDetails?.exception?.description || 'unknown');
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

// ---- 进入战斗（与 smoke-cdp 完全对齐，它是已验证可用的路径）----
console.log('=== 进入战斗 ===');
{
  const started = await ev(`(function(){
    try {
      if (typeof window.startGame === 'function') { window.startGame(); return 'startGame'; }
      var btn = document.getElementById('btn-start');
      if (btn) { btn.click(); return 'btn-start'; }
      return 'none';
    } catch (e) { return 'err:' + e.message; }
  })()`);
  console.log(`  开战入口: ${started}`);
}
await sleep(1200);

const CLICKS = [
  ['角色选择', "document.querySelector('#character-select .character-card:not(.locked)')"],
  ['流派选择', "document.querySelector('#char-select .char-card')"],
  ['天赋确认', "document.getElementById('btn-talent-confirm')"],
  // 最后一步是 .loadout-confirm（不是卡片本身）
  ['起始武器', "document.querySelector('.loadout-confirm')"],
];
for (const [label, sel] of CLICKS) {
  const r = await ev(`(function(){
    var el = ${sel};
    if (!el) return 'missing';
    if (el.offsetParent === null && el.getClientRects().length === 0) return 'hidden';
    el.click();
    return 'clicked';
  })()`);
  console.log(`  ${label}: ${r}`);
  await sleep(900);
}
await sleep(1800);

const sample = async () => ev(`(function(){
  var g = window.game;
  var p = g && g.player;
  var hud = document.getElementById('hud');
  var fill = document.getElementById('hp-fill') || document.querySelector('.hp-fill');
  var wrap = fill && fill.parentElement;
  function vis(el){
    if (!el) return 'missing';
    var cs = getComputedStyle(el);
    if (cs.display === 'none') return 'display:none';
    if (cs.visibility === 'hidden') return 'visibility:hidden';
    if (parseFloat(cs.opacity) === 0) return 'opacity:0';
    var r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return 'zero-size';
    return 'visible';
  }
  return {
    scene: g && g.scene,
    paused: g && g.isPaused,
    over: !!window.gameOverShown,
    hp: p ? p.hp : null,
    maxHp: p ? p.maxHp : null,
    shield: p ? p.shield : null,
    inv: p ? p.invincibleTimer : null,
    statsHp: p && p.stats ? p.stats.hp : null,
    modCount: p && p._modifiers ? Object.keys(p._modifiers).reduce(function(a,k){ return a + p._modifiers[k].length; }, 0) : null,
    hudVis: vis(hud),
    hudDisplay: hud ? getComputedStyle(hud).display : 'n/a',
    fillVis: vis(fill),
    fillWidth: fill ? fill.style.width : 'n/a',
    wrapVis: vis(wrap),
    elHpFillExists: !!(window.ui && window.ui.elHpFill),
    hudTick: g ? g._hudFrame : null,
    entities: g && g.entities ? g.entities.length : null,
  };
})()`);

console.log('\n=== 采样（每 10 秒）===');
const rows = [];
for (let t = 0; t <= SECONDS; t += 10) {
  const r = await sample();
  rows.push({ t, ...r });
  console.log(`t=${String(t).padStart(3)}s  scene=${r.scene} paused=${r.paused} over=${r.over}`
    + ` hp=${r.hp}/${r.maxHp} shield=${r.shield} inv=${r.inv}`
    + ` mods=${r.modCount} | hud=${r.hudVis}/${r.hudDisplay} fill=${r.fillVis}(${r.fillWidth})`
    + ` wrap=${r.wrapVis} tick=${r.hudTick}`);
  if (t < SECONDS) await sleep(10000);
}

// ---- 归因 ----
console.log('\n=== 归因 ===');
const last = rows[rows.length - 1];
const first = rows[0];
if (last.hp === null) console.log('玩家实体不存在（可能仍在选择界面）');
else {
  if (last.hp !== null && Number.isNaN(last.hp)) console.log('A 命中：hp 是 NaN');
  if (last.maxHp !== null && last.maxHp > 100000) console.log('B 命中：maxHp 异常大 =', last.maxHp);
  if (last.hudDisplay === 'none') console.log('C 命中：HUD 容器 display:none');
  if (last.fillWidth === '0%' || last.fillVis === 'zero-size') console.log('D 命中：血条宽度为 0');
  if (last.hudTick === first.hudTick) console.log('E 命中：HUD 更新循环停止（tick 未推进）');
  if (last.modCount > 200) console.log('F 命中：_modifiers 无界增长 =', last.modCount);
  if (last.over) console.log('已 gameOver（死亡流程正常）');
  if (last.hp === 0 && !last.over) console.log('G 命中：hp=0 但未触发 gameOver（死亡判定失效）');
}

if (errors.length) {
  console.log('\n=== 未捕获异常 ===');
  for (const e of errors.slice(0, 5)) console.log('  ' + String(e).split('\n')[0]);
}

s.close();
ch.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(0);
