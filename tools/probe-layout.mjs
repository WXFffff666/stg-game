#!/usr/bin/env node
/**
 * probe-layout.mjs — 走真实流程量出菜单屏幕的溢出与截断
 *
 * 用户报的三件事：
 *   1 图1（流派选择）出现边框 + 横向滚动条，卡片右侧被截断
 *   2 图2（主菜单）顶部标题被截断
 *   3 图3（武器配置）出现边框 + 横向滚动条，卡片左侧被切
 *
 * 三张截图宽度不同（1777 / 861 / 1348），所以必须在**多个视口宽度**下测量，
 * 否则会漏掉只在窄屏出现的溢出。
 *
 * 不靠肉眼猜，直接量：client/scroll 尺寸、滚动方向、第一个越界的后代元素。
 *
 * 用法: node tools/probe-layout.mjs http://localhost:4173/
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });
if (!exe) { console.error('未找到 Chrome/Edge'); process.exit(2); }

const PORT = 9910 + Math.floor(Math.random() * 40);
const child = spawn(exe, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run', '--mute-audio',
  '--window-size=1280,800',
  '--user-data-dir=' + process.env.TEMP + '/stg-probe-layout-' + PORT, 'about:blank',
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
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};

await send('Page.enable');
await send('Runtime.enable');

/** 通用：量一个屏幕的溢出情况。 */
const MEASURE = `function measure(id) {
  var el = document.getElementById(id);
  if (!el) return { missing: true };
  var cs = getComputedStyle(el);
  var r = el.getBoundingClientRect();

  /**
   * 找越界后代，但**排除横向滚动容器内的子项**。
   *
   * 像 .faction-tabs（overflow-x:auto 的 tab 条）本来就允许子项横向超出 ——
   * 那是设计意图（可以滑），不是布局缺陷。早期版本把这类子项也算成
   * offender，导致每次都能报出几个"假越界"，掩盖真正的问题。
   */
  function insideHorizontalScroller(node) {
    var p = node.parentElement;
    while (p && p !== el.parentElement) {
      var pcs = getComputedStyle(p);
      if (pcs.overflowX === 'auto' || pcs.overflowX === 'scroll') return true;
      p = p.parentElement;
    }
    return false;
  }

  var offenders = [];
  var all = el.querySelectorAll('*');
  for (var i = 0; i < all.length && offenders.length < 8; i++) {
    var b = all[i].getBoundingClientRect();
    if (b.width === 0 && b.height === 0) continue;
    if (b.right > r.right + 0.5 || b.left < r.left - 0.5) {
      if (insideHorizontalScroller(all[i])) continue;
      var cls = typeof all[i].className === 'string' && all[i].className ? '.' + all[i].className.trim().split(/\\s+/).join('.') : '';
      offenders.push({
        sel: all[i].tagName.toLowerCase() + (all[i].id ? '#' + all[i].id : '') + cls,
        left: Math.round(b.left), right: Math.round(b.right), w: Math.round(b.width),
      });
    }
  }

  // 首个子元素是否在容器上方（被截断）
  var firstReal = null;
  for (var k = 0; k < el.children.length; k++) {
    var cb = el.children[k].getBoundingClientRect();
    if (cb.height > 0) { firstReal = el.children[k]; break; }
  }
  var fr = firstReal ? firstReal.getBoundingClientRect() : null;
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    client: { w: el.clientWidth, h: el.clientHeight },
    scroll: { w: el.scrollWidth, h: el.scrollHeight },
    overflowX: el.scrollWidth > el.clientWidth + 1,
    overflowY: el.scrollHeight > el.clientHeight + 1,
    justifyContent: cs.justifyContent,
    overflowYStyle: cs.overflowY,
    overflowXStyle: cs.overflowX,
    clippedAbove: fr ? (fr.top < r.top - 0.5) : null,
    firstChild: firstReal ? (firstReal.tagName.toLowerCase() + (firstReal.className && typeof firstReal.className === 'string' ? '.' + firstReal.className.trim().split(/\\s+/)[0] : '')) : null,
    firstChildTop: fr ? Math.round(fr.top) : null,
    containerTop: Math.round(r.top),
    offenders: offenders,
  };
}`;

const VIEWPORTS = [
  { name: '1777x1143（图1）', w: 1777, h: 1143 },
  { name: '1348x1149（图3）', w: 1348, h: 1149 },
  { name: '861x1365（图2 竖屏）', w: 861, h: 1365 },
  { name: '390x844（手机）', w: 390, h: 844 },
];

for (const vp of VIEWPORTS) {
  console.log(`\n\n########## 视口 ${vp.name} ##########`);
  await send('Emulation.setDeviceMetricsOverride', {
    width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: false,
  });
  await send('Page.navigate', { url: URL_ });
  await sleep(4500);

  // ---- 主菜单 ----
  console.log('\n--- #menu-screen ---');
  const menu = await ev(`(function(){ ${MEASURE}; return measure('menu-screen'); })()`);
  console.log(JSON.stringify(menu, null, 1));

  // ---- 走真实流程进入角色选择 ----
  await ev(`(function(){ var b=document.getElementById('btn-start'); if(b) b.click(); return 1; })()`);
  await sleep(1200);

  console.log('\n--- #character-select-screen ---');
  const charSel = await ev(`(function(){ ${MEASURE}; return measure('character-select-screen'); })()`);
  console.log(JSON.stringify(charSel, null, 1));

  // 点第一张战机卡进入流派选择
  await ev(`(function(){
    var c = document.querySelector('#character-select .character-card:not(.locked)');
    if (c) c.click();
    return c ? 1 : 0;
  })()`);
  await sleep(1500);

  console.log('\n--- #char-select-screen（流派）---');
  const faction = await ev(`(function(){ ${MEASURE}; return measure('char-select-screen'); })()`);
  console.log(JSON.stringify(faction, null, 1));

  // 点第一个流派卡进入天赋/武器配置
  await ev(`(function(){
    var c = document.querySelector('#char-select .char-card, #char-select .faction-card');
    if (c) c.click();
    return c ? 1 : 0;
  })()`);
  await sleep(1500);
  await ev(`(function(){ var b=document.getElementById('btn-talent-confirm'); if(b) b.click(); return 1; })()`);
  await sleep(1800);

  console.log('\n--- #loadout-screen（武器配置）---');
  const loadout = await ev(`(function(){ ${MEASURE}; return measure('loadout-screen'); })()`);
  console.log(JSON.stringify(loadout, null, 1));
}

sock.close();
child.kill();
process.exit(0);
