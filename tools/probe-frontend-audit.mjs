/**
 * probe-frontend-audit.mjs — 前端全面巡检
 *
 * 用户反馈"功能没问题了"，要求专门查一遍前端。本探针覆盖：
 *
 *   1 加载期：控制台错误、未捕获异常、资源 404
 *   2 各界面可达性：主菜单 / 角色选择 / 流派选择 / 天赋 / 武器 / 战斗 /
 *      暂停 / 升级 / 商店 / 图鉴 / 设置 / 排行榜 / 结算
 *   3 布局健康：关键容器是否可见、是否溢出视口、是否有 0 尺寸
 *   4 HUD 完整性：血条/经验条/武器槽/金币 等元素存在且尺寸合理
 *   5 交互：按钮可点击、面板可开关、返回路径通
 *   6 视觉：截图存档，供人工复核
 *
 * 只读巡检，不修改游戏状态（除必要的界面切换）。
 *
 * 用法: node tools/probe-frontend-audit.mjs [url]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = process.argv[2] || 'http://localhost:4180/';
const SHOT_DIR = path.join(root, 'artifacts', 'frontend-audit');

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });

const PORT = 9975;
const profile = path.join(process.env.TEMP || '.', 'stg-audit-' + Date.now());
const ch = spawn(exe, ['--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run',
  '--mute-audio', '--window-size=1440,900', `--user-data-dir=${profile}`, 'about:blank'],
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
const consoleErrors = [];
const exceptions = [];
const failedRequests = [];

s.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    const { resolve, reject } = pend.get(m.id);
    pend.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    return;
  }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    const a = (m.params.args || []).map((x) => x.value ?? x.description ?? '').join(' ');
    if (a) consoleErrors.push(a.slice(0, 300));
  } else if (m.method === 'Runtime.exceptionThrown') {
    exceptions.push(String(m.params?.exceptionDetails?.exception?.description || 'unknown').slice(0, 300));
  } else if (m.method === 'Network.loadingFailed') {
    failedRequests.push(String(m.params?.errorText || 'unknown'));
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

async function shot(name) {
  try {
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const p = path.join(SHOT_DIR, `${name}.png`);
    fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
    return p;
  } catch { return null; }
}

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Page.navigate', { url: URL_ });
await sleep(7000);

let issues = 0;
function check(cond, msg, detail) {
  if (cond) console.log('  OK   ' + msg);
  else { console.error('  FAIL ' + msg + (detail ? ' — ' + detail : '')); issues++; }
}

// ==================================================================
//  1. 加载期
// ==================================================================
console.log('=== 1. 加载期 ===');
check(exceptions.length === 0, '无未捕获异常', exceptions.slice(0, 2).join(' | '));
check(consoleErrors.length === 0, '无控制台 error', consoleErrors.slice(0, 2).join(' | '));
check(failedRequests.length === 0, '无资源加载失败', failedRequests.slice(0, 2).join(' | '));
await shot('01-main-menu');

// ==================================================================
//  2. 主菜单布局
// ==================================================================
console.log('\n=== 2. 主菜单布局 ===');
const menu = await ev(`(function(){
  var el = document.getElementById('menu-screen');
  if (!el) return { missing: true };
  var cs = getComputedStyle(el);
  var r = el.getBoundingClientRect();
  // 检查所有可见按钮是否在视口内
  var btns = el.querySelectorAll('button, .menu-btn');
  var outOfView = [];
  for (var i = 0; i < btns.length; i++) {
    var b = btns[i];
    if (b.offsetParent === null) continue;
    var br = b.getBoundingClientRect();
    if (br.top < 0 || br.bottom > window.innerHeight + 1 || br.left < 0 || br.right > window.innerWidth + 1) {
      outOfView.push((b.id || b.textContent || '').trim().slice(0, 20) + ' @' + Math.round(br.top));
    }
  }
  return {
    display: cs.display, visible: r.width > 0 && r.height > 0,
    scrollH: el.scrollHeight, clientH: el.clientHeight,
    overflowsY: el.scrollHeight > el.clientHeight + 2,
    // 是否允许纵向滚动 —— 允许的话"内容超高"是正常状态，不是缺陷
    overflowY: cs.overflowY,
    outOfView: outOfView,
  };
})()`);
check(!menu.missing && menu.visible, '主菜单可见');
/*
 * "内容超高"本身不是缺陷 —— .menu-screen 有 overflow-y:auto，
 * 主菜单在矮屏下可滚动是设计好的行为（v3.1.14 专门改过 justify-content
 * 为 safe center 来避免顶部被截断）。
 *
 * 判据应该是：**如果内容超高，必须允许纵向滚动**（否则真的够不到底部）。
 * 第一版直接断言"无纵向溢出"，属于把正常可滚动误判成缺陷。
 */
check(!menu.overflowsY || menu.overflowY === 'auto' || menu.overflowY === 'scroll',
  `主菜单内容超高时可滚动（scrollH=${menu.scrollH} clientH=${menu.clientH} overflowY=${menu.overflowY}）`);

// ==================================================================
//  3. 逐界面巡检
// ==================================================================
console.log('\n=== 3. 界面可达性 ===');

/** 打开某界面并检查其容器。 */
async function auditScreen(openExpr, containerId, name, shotName) {
  const opened = await ev(openExpr);
  await sleep(700);
  const r = await ev(`(function(){
    var el = document.getElementById('${containerId}');
    if (!el) return { missing: true };
    var cs = getComputedStyle(el);
    var rect = el.getBoundingClientRect();
    var overflow = el.scrollWidth > el.clientWidth + 2;
    return {
      display: cs.display,
      visible: rect.width > 0 && rect.height > 0,
      overflowX: overflow,
      scrollW: el.scrollWidth, clientW: el.clientWidth,
    };
  })()`);
  if (shotName) await shot(shotName);
  check(!r.missing && r.visible, `${name} 可见`, JSON.stringify(r));
  check(!r.overflowX, `${name} 无横向溢出`, `scrollW=${r.scrollW} clientW=${r.clientW}`);
  return { opened, r };
}

// 图鉴（从主菜单进）
await auditScreen(
  `(function(){ var b = document.querySelector('[data-screen="codex"], #btn-codex, .menu-btn[onclick*="codex"]');
     if (b) { b.click(); return 'clicked'; }
     if (window.ui && ui.showCodex) { ui.showCodex(); return 'ui.showCodex'; }
     return 'none'; })()`,
  'codex-screen', '图鉴', '02-codex',
);

// 设置
await auditScreen(
  `(function(){ var b = document.getElementById('btn-settings') || document.querySelector('.menu-btn[onclick*="settings"]');
     if (b) { b.click(); return 'clicked'; }
     if (window.ui && ui.showSettings) { ui.showSettings(); return 'ui.showSettings'; }
     return 'none'; })()`,
  'settings-screen', '设置', '03-settings',
);

// 排行榜（容器 id 是 'leaderboard'，不是 'leaderboard-screen'）
await auditScreen(
  `(function(){ var b = document.getElementById('btn-leaderboard') || document.querySelector('.menu-btn[onclick*="leaderboard"]');
     if (b) { b.click(); return 'clicked'; }
     if (window.ui && ui.showLeaderboard) { ui.showLeaderboard(); return 'ui.showLeaderboard'; }
     return 'none'; })()`,
  'leaderboard', '排行榜', '04-leaderboard',
);

// 回到主菜单
await ev(`(function(){ if (window.ui && ui.hideAllScreens) ui.hideAllScreens();
  var m = document.getElementById('menu-screen'); if (m) m.style.display = 'flex'; return true; })()`);
await sleep(500);

// ==================================================================
//  4. 进战斗 + HUD
// ==================================================================
console.log('\n=== 4. 战斗与 HUD ===');
await ev(`(function(){ var b = document.getElementById('btn-start'); if (b) b.click(); return true; })()`);
await sleep(1200);
for (const sel of [
  "document.querySelector('#character-select .character-card:not(.locked)')",
  "document.querySelector('#char-select .char-card')",
  "document.getElementById('btn-talent-confirm')",
  "document.querySelector('.loadout-confirm')",
]) {
  await ev(`(function(){ var el = ${sel}; if (el) el.click(); return true; })()`);
  await sleep(800);
}
await sleep(3000);

const hud = await ev(`(function(){
  var g = window.game;
  var hudEl = document.getElementById('hud');
  function box(id) {
    var el = document.getElementById(id);
    if (!el) return { id: id, missing: true };
    var r = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    return { id: id, w: Math.round(r.width), h: Math.round(r.height), display: cs.display };
  }
  var fill = document.getElementById('hp-fill') || document.querySelector('.hp-fill');
  return {
    scene: g && g.scene,
    player: !!(g && g.player && g.player.active),
    hudDisplay: hudEl ? getComputedStyle(hudEl).display : 'missing',
    hpFillWidth: fill ? fill.style.width : 'missing',
    elements: [
      box('hud'), box('hp-fill'), box('xp-fill'), box('weapon-grid'),
      box('hud-toolbar'), box('gold-text'),
    ],
  };
})()`);
check(hud.scene === 'gameplay', `已进入战斗（scene=${hud.scene}）`);
check(hud.player === true, '玩家实体已生成');
check(hud.hudDisplay === 'flex', `HUD 显示（display=${hud.hudDisplay}）`);
const missingEls = (hud.elements || []).filter((e) => e.missing).map((e) => e.id);
check(missingEls.length === 0, 'HUD 关键元素齐全', missingEls.join(', '));
await shot('05-gameplay-hud');

// ==================================================================
//  5. 暂停面板（走真实键盘路径，验证 onPauseToggle 接线）
// ==================================================================
console.log('\n=== 5. 暂停面板 ===');
/*
 * ⚠️ 必须模拟真实按键，不能直接调 game.pause()。
 *
 * 直接调 pause() 只设 isPaused，不会碰 DOM —— 而玩家按 ESC/P 时走的是
 * ui.onPauseToggle 回调。v3.1.29 修的缺陷正是"这个回调从未被赋值"，
 * 所以只有走按键路径才能测出来。
 */
await send('Input.dispatchKeyEvent', {
  type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27,
});
await send('Input.dispatchKeyEvent', {
  type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27,
});
await sleep(900);

const pause = await ev(`(function(){
  var el = document.getElementById('pause-overlay');
  var g = window.game;
  if (!el) return { missing: true };
  var cs = getComputedStyle(el);
  var r = el.getBoundingClientRect();
  var btns = el.querySelectorAll('button');
  var visible = [];
  for (var i = 0; i < btns.length; i++) if (btns[i].offsetParent !== null) visible.push((btns[i].textContent || '').trim().slice(0, 10));
  return {
    display: cs.display,
    visible: r.width > 0 && r.height > 0,
    buttons: visible,
    isPaused: g ? g.isPaused : null,
    ssActive: window.sceneStack ? window.sceneStack.active : 'n/a',
  };
})()`);
check(!pause.missing && pause.visible, `按 ESC 后暂停面板可见（display=${pause.display}）`);
check(pause.isPaused === true, `按 ESC 后游戏已暂停（isPaused=${pause.isPaused}）`);
check((pause.buttons || []).length > 0, `暂停面板有可点按钮（${(pause.buttons || []).join('/')}）`);
await shot('06-pause');

// 再按一次 ESC 应恢复
await send('Input.dispatchKeyEvent', {
  type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27,
});
await send('Input.dispatchKeyEvent', {
  type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27,
});
await sleep(900);
const resumed = await ev(`(function(){
  var el = document.getElementById('pause-overlay');
  var g = window.game;
  return {
    display: el ? getComputedStyle(el).display : 'missing',
    isPaused: g ? g.isPaused : null,
  };
})()`);
check(resumed.isPaused === false, `再按 ESC 后恢复运行（isPaused=${resumed.isPaused}）`);
check(resumed.display === 'none', `恢复后暂停面板隐藏（display=${resumed.display}）`);

// ==================================================================
//  6. 升级界面
// ==================================================================
console.log('\n=== 6. 升级界面 ===');
await ev(`(function(){
  if (window.skillManager) {
    window.skillManager._pendingLevelUps = 1;
    window.skillManager._showLevelUpChoices();
    return true;
  }
  return false;
})()`);
await sleep(900);
const levelUp = await ev(`(function(){
  var el = document.getElementById('level-up') || document.querySelector('.level-up-overlay');
  if (!el) return { missing: true };
  var cs = getComputedStyle(el);
  var r = el.getBoundingClientRect();
  var cards = el.querySelectorAll('.skill-card, .loadout-card');
  var cardBoxes = [];
  for (var i = 0; i < Math.min(cards.length, 3); i++) {
    var cr = cards[i].getBoundingClientRect();
    cardBoxes.push({ w: Math.round(cr.width), h: Math.round(cr.height) });
  }
  return {
    display: cs.display, visible: r.width > 0 && r.height > 0,
    cardCount: cards.length, cardBoxes: cardBoxes,
    paused: window.game ? window.game.isPaused : null,
  };
})()`);
check(!levelUp.missing && levelUp.visible, `升级界面可见（display=${levelUp.display}）`);
check(levelUp.cardCount >= 3, `升级选项 ≥3 张卡（got ${levelUp.cardCount}）`);
check(levelUp.paused === true, '升级时游戏已暂停（v3.1.23 修复项）');
const zeroCards = (levelUp.cardBoxes || []).filter((c) => c.w === 0 || c.h === 0);
check(zeroCards.length === 0, '升级卡片尺寸正常（无 0 宽高）');
await shot('07-levelup');

// 退出升级界面
await ev(`(function(){
  if (window.skillManager) {
    window.skillManager._isChoosing = false;
    window.skillManager._pendingLevelUps = 0;
    if (window.skillManager._exitLevelUpScene) window.skillManager._exitLevelUpScene();
  }
  if (window.sceneStack && window.sceneStack.active !== 'gameplay') {
    try { window.sceneStack.reset('gameplay'); } catch (e) {}
  }
  var el = document.getElementById('level-up');
  if (el) el.style.display = 'none';
  if (window.game && window.game.isPaused) window.game.resume();
  return true;
})()`);
await sleep(700);

// ==================================================================
//  7. 商店
// ==================================================================
console.log('\n=== 7. 局内商店 ===');
const shopOpened = await ev(`(function(){
  if (window._showWaveShopPopup) { window._showWaveShopPopup(1); return 'popup'; }
  if (window._openInRunShop) { window._openInRunShop(false); return 'open'; }
  return 'none';
})()`);
await sleep(900);
const shop = await ev(`(function(){
  var el = document.getElementById('in-run-shop');
  if (!el) return { missing: true };
  var cs = getComputedStyle(el);
  var r = el.getBoundingClientRect();
  var items = el.querySelectorAll('.shop-item, .shop-card');
  return { display: cs.display, visible: r.width > 0 && r.height > 0, itemCount: items.length };
})()`);
check(shopOpened !== 'none', `商店可打开（${shopOpened}）`);
check(!shop.missing && shop.visible, `商店可见（display=${shop.display}）`);
check(shop.itemCount > 0, `商店有商品（${shop.itemCount} 个）`);
await shot('08-shop');

await ev(`(function(){ if (window._closeInRunShop) window._closeInRunShop(); return true; })()`);
await sleep(600);

// ==================================================================
//  8. 战斗恢复 + 帧率
// ==================================================================
console.log('\n=== 8. 战斗恢复 ===');
await ev(`(function(){
  if (window.sceneStack && window.sceneStack.active !== 'gameplay') {
    try { window.sceneStack.reset('gameplay'); } catch (e) {}
  }
  if (window.game && window.game.isPaused) window.game.resume();
  return true;
})()`);
await sleep(2500);

const running = await ev(`(function(){
  var g = window.game;
  return {
    scene: g && g.scene,
    paused: g && g.isPaused,
    tick: g && g._hudFrame,
    entities: g && g.entities ? g.entities.length : 0,
    fps: window.__lastFps || null,
  };
})()`);
check(running.scene === 'gameplay', `仍在战斗场景（${running.scene}）`);
check(running.paused === false, '游戏已恢复运行');
check(running.entities > 0, `场上有实体（${running.entities}）`);

// 测 2 秒帧率
const fpsSample = await ev(`new Promise(function(resolve){
  var frames = 0;
  var start = performance.now();
  function step(){
    frames++;
    if (performance.now() - start >= 2000) { resolve(Math.round(frames / ((performance.now()-start)/1000))); return; }
    requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
})`);
check(fpsSample >= 45, `战斗帧率 ≥45 FPS（got ${fpsSample}）`);
await shot('09-gameplay-after');

// ==================================================================
//  汇总
// ==================================================================
console.log('\n=== 汇总 ===');
if (exceptions.length) {
  console.log('未捕获异常:');
  for (const e of exceptions.slice(0, 5)) console.log('  ' + e.split('\n')[0]);
}
if (consoleErrors.length) {
  console.log('控制台 error:');
  for (const e of consoleErrors.slice(0, 5)) console.log('  ' + e);
}
console.log(`截图已存: ${SHOT_DIR}`);
console.log(issues === 0 ? '\n前端巡检通过（0 问题）' : `\n前端巡检发现 ${issues} 个问题`);

s.close();
ch.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(issues === 0 ? 0 : 1);
