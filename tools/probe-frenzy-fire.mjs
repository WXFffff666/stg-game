/**
 * probe-frenzy-fire.mjs — 诊断"武器不开火"（frenzy 门禁失败）
 *
 * 现象：verify-frenzy-cdp 报「高蓄能档发射数未增加（0 vs 0）」，
 *       即真实 RAF 推进 120 帧期间一发子弹都没产生。
 *
 * 需要区分：
 *   A. 游戏处于暂停态（_update 不跑）→ 修场景栈后暂停语义变了
 *   B. 武器槽为空 / 武器未就绪
 *   C. 玩家位置导致不发射（某些武器需要目标）
 *   D. 子弹预算被清零（resetFrameBulletBudget 相关）
 *
 * 用法: node tools/probe-frenzy-fire.mjs [url]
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

const PORT = 9967;
const profile = path.join(process.env.TEMP || '.', 'stg-probe-frenzy-' + Date.now());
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

// 进战斗（用 btn-start，与 verify-frenzy-cdp 一致；startGame 不一定存在）
{
  const r = await ev(`(function(){
    var b = document.getElementById('btn-start');
    if (b) { b.click(); return 'btn-start'; }
    if (typeof window.startGame === 'function') { window.startGame(); return 'startGame'; }
    return 'none';
  })()`);
  console.log('开战入口:', r);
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
await sleep(2500);

const snap = async () => ev(`(function(){
  var g = window.game, wm = window.weaponManager;
  return {
    scene: g && g.scene,
    ssActive: window.sceneStack ? window.sceneStack.active : 'no-stack',
    paused: g && g.isPaused,
    over: !!window.gameOverShown,
    tick: g && g._hudFrame,
    playerActive: !!(g && g.player && g.player.active),
    playerHp: g && g.player ? g.player.hp : null,
    weaponSlots: wm && wm.weaponSlots ? wm.weaponSlots.length : null,
    weaponIds: wm && wm.weaponSlots
      ? wm.weaponSlots.map(function(s){ return s ? (s.weaponId || s.id || 'empty') : 'null'; })
      : null,
    bulletsFrame: wm ? wm._bulletsThisFrame : null,
    bulletCap: wm && typeof wm._canFirePlayerBullet === 'function'
      ? (function(){ try { return wm._canFirePlayerBullet(); } catch(e){ return 'err:'+e.message; } })()
      : 'no-method',
    playerBullets: (g && g.playerBullets ? g.playerBullets.length : 0),
    activeBullets: (g && g.playerBullets ? g.playerBullets.filter(function(b){return b&&b.active;}).length : 0),
    frenzyFire: window.frenzy ? window.frenzy.getState().fireRateMultiplier : null,
    frenzyTier: window.frenzy ? window.frenzy.getState().tier : null,
  };
})()`);

console.log('=== 初始状态 ===');
console.log(JSON.stringify(await snap(), null, 1));

console.log('\n=== 用真实 RAF 观察 3 秒（不注入任何东西）===');
for (let i = 0; i < 3; i++) {
  await sleep(1000);
  const r = await snap();
  console.log(`  t=${i + 1}s paused=${r.paused} tick=${r.tick} scene=${r.scene}/${r.ssActive}`
    + ` slots=${r.weaponSlots} activeBullets=${r.activeBullets} frameBudget=${r.bulletsFrame} canFire=${r.bulletCap}`);
}

console.log('\n=== 灌满 frenzy 后再观察 3 秒 ===');
await ev(`(function(){
  if (!window.frenzy) return 'no-frenzy';
  window.frenzy.reset();
  for (var k = 0; k < 60; k++) window.frenzy.onKill('boss');
  return window.frenzy.getState();
})()`);
for (let i = 0; i < 3; i++) {
  await sleep(1000);
  const r = await snap();
  console.log(`  t=${i + 1}s tier=${r.frenzyTier} fire=×${r.frenzyFire} paused=${r.paused}`
    + ` activeBullets=${r.activeBullets} frameBudget=${r.bulletsFrame} canFire=${r.bulletCap}`);
}

console.log('\n=== 手动调 _fireWeapon 看是否抛错 ===');
{
  const r = await ev(`(function(){
    var wm = window.weaponManager, g = window.game;
    if (!wm || !g || !g.player) return { error: 'missing' };
    var before = (g.playerBullets||[]).filter(function(b){return b&&b.active;}).length;
    var err = null;
    try {
      var slot = wm.weaponSlots && wm.weaponSlots[0];
      var cfg = slot && slot.weaponId ? (window.GAME_CONFIG.WEAPONS[slot.weaponId]) : null;
      wm._fireWeapon(slot && slot.weaponId, cfg, g.player.stats);
    } catch (e) { err = e.message + ' | ' + String(e.stack).split('\\n')[1]; }
    var after = (g.playerBullets||[]).filter(function(b){return b&&b.active;}).length;
    return { before: before, after: after, err: err };
  })()`);
  console.log(JSON.stringify(r, null, 1));
}

s.close();
ch.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(0);
