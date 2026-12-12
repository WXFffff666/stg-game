#!/usr/bin/env node
/**
 * verify-scene-stack-cdp.mjs — 场景栈真机接线门禁
 *
 * 纯逻辑单测（verify-scene-stack.mjs）只能证明状态机算得对，不能证明它
 * 真的接进了 legacy 的升级/商店流程。本门禁在真实浏览器里验证：
 *   1. window.sceneStack 已注入
 *   2. 进入战斗后栈顶为 gameplay、不暂停
 *   3. 触发真实升级 → 栈压入 levelUp，_isLevelingUp 由投影变 true
 *   4. 选完升级 → 弹栈回 gameplay，_isLevelingUp 回 false
 *   5. 打开波次商店 → 压入 inGameShop，_isWaveShopOpen 变 true
 *   6. 关闭商店 → 弹回 gameplay，_isWaveShopOpen 回 false
 *   7. 全程 _isLevelingUp 与 _isWaveShopOpen 从不同时为 true（这是原先做不到的）
 *   8. 全程无非法转换（rejections 为空）
 *   9. 无未捕获异常
 *
 * 用法: node tools/verify-scene-stack-cdp.mjs http://localhost:4173/
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
const exe = CHROME_CANDIDATES.find((p) => { try { return fs.existsSync(p); } catch { return false; } });
if (!exe) { console.error('FAIL: 未找到 Chrome/Edge'); process.exit(2); }

const PORT = 9800 + Math.floor(Math.random() * 200);
const child = spawn(exe, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  '--no-first-run', '--no-default-browser-check', '--mute-audio',
  '--window-size=1280,800',
  '--user-data-dir=' + process.env.TEMP + '/stg-scene-' + PORT,
  'about:blank',
], { stdio: 'ignore' });

async function getWs() {
  for (let i = 0; i < 60; i++) {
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
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; }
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
      } else if (m.method) c.events.push(m);
    });
    return c;
  }
  send(method, params = {}, timeoutMs = 30000) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => { if (this.pending.delete(id)) reject(new Error('timeout: ' + method)); }, timeoutMs);
    });
  }
  async evaluate(expression, timeoutMs = 30000) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, timeoutMs);
    if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function info(m) { console.log('    ' + m); }

const cdp = await CDP.open(await getWs());
await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Page.navigate', { url: URL_ });
await sleep(5000);

// ---- 1. 注入 ----
const wired = await cdp.evaluate(`(function(){
  var s = window.sceneStack;
  return { present: !!s, api: s ? Object.keys(s).sort() : [], active: s ? s.active : null };
})()`);
if (!wired.present) {
  fail('window.sceneStack 未注入（bootstrapEngine 未接线）');
  cdp.close(); child.kill(); process.exit(1);
}
ok(`window.sceneStack 已注入，初始 active=${wired.active}`);

// ---- 进入战斗 ----
await cdp.evaluate(`(function(){ var b=document.getElementById('btn-start'); if(b){b.click();return 'btn-start';} return 'none'; })()`);
await sleep(1200);
for (const [label, sel] of [
  ['角色选择', '#character-select .character-card:not(.locked)'],
  ['流派选择', '#char-select .char-card'],
  ['天赋确认', '#btn-talent-confirm'],
  ['起始武器', '.loadout-confirm'],
]) {
  const r = await cdp.evaluate(`(function(){
    var el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return 'missing';
    if (el.offsetParent === null && el.getClientRects().length === 0) return 'hidden';
    el.click(); return 'clicked';
  })()`);
  if (r !== 'clicked') info(`${label}: ${r}`);
  await sleep(900);
}
await sleep(1500);

await cdp.evaluate(`(function(){
  var g = window.game;
  if (typeof g.resume === 'function') { try { g.resume(); } catch (e) {} }
  g.isPaused = false;
  var hud = document.getElementById('hud'); if (hud) hud.style.display = 'flex';
  var menu = document.getElementById('menu-screen'); if (menu) menu.style.display = 'none';
  var pause = document.getElementById('pause-overlay'); if (pause) pause.style.display = 'none';
  g._update(0.0167);
  // 对齐：legacy 的 scene 是 fact，栈吸收它
  if (window.sceneStack) window.sceneStack.syncFromLegacy(g.scene);
  return g.scene;
})()`);

const inBattle = await cdp.evaluate(`(function(){
  var s = window.sceneStack;
  return { active: s.active, paused: s.paused, depth: s.depth, legacy: window.game.scene };
})()`);
info(`战斗态: stack.active=${inBattle.active} paused=${inBattle.paused} depth=${inBattle.depth} legacy.scene=${inBattle.legacy}`);
if (inBattle.active === 'gameplay') ok('栈顶为 gameplay');
else fail(`栈顶应为 gameplay，实际 ${inBattle.active}`);
if (inBattle.paused === false) ok('战斗态不暂停');
else fail('战斗态不应暂停');

// ---- 3/4. 升级覆盖层 ----
const lvl = await cdp.evaluate(`(function(){
  var sm = window.skillManager, s = window.sceneStack;
  if (!sm) return { error: 'no skillManager' };
  s.clearRejections();
  // 走真实升级入口
  if (typeof sm._showLevelUpChoices === 'function') {
    sm._pendingLevelUps = 1;
    sm._isChoosing = false;
    sm._showLevelUpChoices();
  } else if (typeof sm.levelUp === 'function') {
    sm.levelUp();
    sm._showLevelUpChoices();
  } else {
    return { error: 'no level up entry' };
  }
  return {
    active: s.active, depth: s.depth, paused: s.paused,
    isLevelingUp: !!window._isLevelingUp,
    isShopOpen: !!window._isWaveShopOpen,
    rejections: s.snapshot().rejections,
  };
})()`);
if (lvl.error) {
  fail(`无法触发升级: ${lvl.error}`);
} else {
  info(`升级态: active=${lvl.active} depth=${lvl.depth} _isLevelingUp=${lvl.isLevelingUp} _isWaveShopOpen=${lvl.isShopOpen}`);
  if (lvl.active === 'levelUp') ok('升级时栈顶为 levelUp');
  else fail(`升级时栈顶应为 levelUp，实际 ${lvl.active}`);
  if (lvl.isLevelingUp === true) ok('_isLevelingUp 由投影变 true');
  else fail('_isLevelingUp 未变 true（投影未生效）');
  if (lvl.isShopOpen === false) ok('_isWaveShopOpen 保持 false（互斥）');
  else fail('_isWaveShopOpen 同时为 true（互斥失效）');
  if (lvl.depth === 2) ok('升级覆盖层压栈（depth=2）');
  else fail(`升级覆盖层应压栈到 depth=2，实际 ${lvl.depth}`);
}

// 退出升级
const afterLvl = await cdp.evaluate(`(function(){
  var sm = window.skillManager, s = window.sceneStack;
  sm._pendingLevelUps = 0;
  if (typeof sm._finishLevelUpFlow === 'function') sm._finishLevelUpFlow();
  return {
    active: s.active, depth: s.depth,
    isLevelingUp: !!window._isLevelingUp,
    rejections: s.snapshot().rejections,
  };
})()`);
info(`退出升级: active=${afterLvl.active} depth=${afterLvl.depth} _isLevelingUp=${afterLvl.isLevelingUp}`);
if (afterLvl.active === 'gameplay') ok('退出升级后弹回 gameplay');
else fail(`退出升级后应回 gameplay，实际 ${afterLvl.active}`);
if (afterLvl.isLevelingUp === false) ok('退出后 _isLevelingUp 投影为 false');
else fail('退出后 _isLevelingUp 仍为 true');

// ---- 5/6. 商店覆盖层 ----
const shop = await cdp.evaluate(`(function(){
  var s = window.sceneStack;
  s.clearRejections();
  if (typeof window._showWaveShopPopup !== 'function') return { error: 'no _showWaveShopPopup' };
  window._showWaveShopPopup(7);
  return {
    active: s.active, depth: s.depth,
    isLevelingUp: !!window._isLevelingUp,
    isShopOpen: !!window._isWaveShopOpen,
  };
})()`);
if (shop.error) {
  fail(`无法打开商店: ${shop.error}`);
} else {
  info(`商店态: active=${shop.active} depth=${shop.depth} _isWaveShopOpen=${shop.isShopOpen} _isLevelingUp=${shop.isLevelingUp}`);
  if (shop.active === 'inGameShop') ok('商店时栈顶为 inGameShop');
  else fail(`商店时栈顶应为 inGameShop，实际 ${shop.active}`);
  if (shop.isShopOpen === true) ok('_isWaveShopOpen 由投影变 true');
  else fail('_isWaveShopOpen 未变 true');
  if (shop.isLevelingUp === false) ok('_isLevelingUp 保持 false（互斥）');
  else fail('_isLevelingUp 同时为 true（互斥失效）');
}

const afterShop = await cdp.evaluate(`(function(){
  var s = window.sceneStack;
  if (typeof window._closeInRunShop === 'function') window._closeInRunShop();
  return { active: s.active, depth: s.depth, isShopOpen: !!window._isWaveShopOpen };
})()`);
info(`关闭商店: active=${afterShop.active} depth=${afterShop.depth} _isWaveShopOpen=${afterShop.isShopOpen}`);
if (afterShop.active === 'gameplay') ok('关闭商店后弹回 gameplay');
else fail(`关闭商店后应回 gameplay，实际 ${afterShop.active}`);
if (afterShop.isShopOpen === false) ok('关闭后 _isWaveShopOpen 投影为 false');
else fail('关闭后 _isWaveShopOpen 仍为 true');

// ---- 8. 无非法转换 ----
const rej = await cdp.evaluate(`window.sceneStack.snapshot().rejections`);
if (Array.isArray(rej) && rej.length === 0) ok('全程无非法场景转换');
else fail(`存在非法转换: ${JSON.stringify(rej)}`);

// ---- 9. 异常 ----
const exc = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown');
if (exc.length === 0) ok('全程无未捕获异常');
else {
  fail(`${exc.length} 个未捕获异常`);
  for (const e of exc.slice(0, 3)) {
    info(String(e.params?.exceptionDetails?.exception?.description || e.params?.exceptionDetails?.text).slice(0, 200));
  }
}

cdp.close();
child.kill();

if (errors) {
  console.error(`\n${errors} scene-stack-cdp assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nSceneStack CDP gate passed');
