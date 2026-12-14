/**
 * verify-scroll-cdp.mjs — 滚动与"底部可达性"门禁
 *
 * 用户报的缺陷："滑到底部的话，会滑不动"。
 *
 * 必须先分辨成因，不能靠读 CSS 猜。真正的成因有四种：
 *   A 容器本身不可滚（overflow 不是 auto/scroll，或内容没超高）
 *   B 可滚但被上层遮挡 —— 底部内容落在常驻工具栏下面，手指点不到，
 *     再往上滑也没内容，主观上就是"滑不动了"（**实测确认是这一种**）
 *   C 可滚但某个祖先吃掉 touchmove / preventDefault
 *   D 真的滚到了底 → 这不是缺陷
 *
 * 教训记录：第一次修这个缺陷时，我按"touch-action 会沿 DOM 继承"去改，
 * 给容器加了 pan-y。门禁随后**在回滚该 CSS 后依然通过** —— 因为
 * touch-action 根本不是继承属性，computed 值本来就是 auto。那次改动
 * 与缺陷无关，已全部撤销。所以本门禁的判据锁的是"底部能不能被点到"，
 * 而不是"CSS 里有没有某个声明"。
 *
 * 每个面板都做三件事：
 *   1 滚到 max，确认 scrollTop 真的等于 max
 *   2 取"视觉上最后一项"的矩形，与常驻工具栏求交 —— 相交即被遮挡
 *   3 在该项中心点 elementFromPoint，确认命中的是它自己或它的子节点
 *
 * 用法: node tools/verify-scroll-cdp.mjs [url]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = process.argv[2] || 'http://localhost:4181/';
// 用手机视口：工具栏是移动端专属（桌面端在右侧竖排，不压面板底部）
const VW = Number(process.argv[3] || 390);
const VH = Number(process.argv[4] || 780);

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });

const PORT = 9983;
const profile = path.join(process.env.TEMP || '.', 'stg-scroll-' + Date.now());
const ch = spawn(exe, ['--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run',
  '--mute-audio', `--window-size=${VW},${VH}`, `--user-data-dir=${profile}`,
  '--touch-events=enabled', 'about:blank'], { stdio: 'ignore' });

async function wsUrl() {
  for (let i = 0; i < 90; i++) {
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

const ws = new WebSocket(await wsUrl());
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });

let id = 0;
const pend = new Map();
const exceptions = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    const { resolve, reject } = pend.get(m.id);
    pend.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    return;
  }
  if (m.method === 'Runtime.exceptionThrown') {
    exceptions.push(String(m.params?.exceptionDetails?.exception?.description || 'unknown').slice(0, 200));
  }
});

const send = (method, params = {}) => {
  const i = ++id;
  ws.send(JSON.stringify({ id: i, method, params }));
  return new Promise((resolve, reject) => {
    pend.set(i, { resolve, reject });
    setTimeout(() => { if (pend.delete(i)) reject(new Error('timeout ' + method)); }, 30000);
  });
};
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  return r.result.value;
};

let errors = 0;
const ok = (m) => console.log('OK: ' + m);
const bad = (m) => { console.error('FAIL: ' + m); errors++; };
const info = (m) => console.log('    ' + m);

/**
 * 探针：把指定面板滚到底，检查"最后一项是否被工具栏盖住 + 能否命中它自己"。
 *
 * "最后一项"的取法：面板内所有可见后代里 bottom 最大、且自身有文本或有子节点的
 * 那一个。这比固定选择器稳 —— 面板内容是按数据渲染的，类名会随内容变。
 */
const PROBE = `(function(panelId){
  var el = document.getElementById(panelId);
  if (!el) return { error: 'missing' };
  var cs = getComputedStyle(el);
  if (cs.display === 'none') return { error: 'hidden' };
  if (el.scrollHeight <= el.clientHeight + 4) return { error: 'not-scrollable',
    h: el.scrollHeight + '/' + el.clientHeight };

  el.scrollTop = el.scrollHeight;
  var tb = document.getElementById('hud-toolbar');
  var tbVisible = tb && getComputedStyle(tb).display !== 'none';
  var tbRect = tbVisible ? tb.getBoundingClientRect() : null;

  var last = null, lastBottom = -1;
  var kids = el.querySelectorAll('*');
  for (var i = 0; i < kids.length; i++) {
    var k = kids[i];
    var kr = k.getBoundingClientRect();
    if (kr.width < 20 || kr.height < 8) continue;
    if (kr.bottom > innerHeight + 4) continue;
    var hasText = (k.textContent || '').trim().length > 0;
    if (!hasText && k.children.length === 0) continue;
    if (kr.bottom > lastBottom) { last = k; lastBottom = kr.bottom; }
  }
  var lastRect = last ? last.getBoundingClientRect() : null;
  var covered = 0, hitOk = null, hitDesc = null;
  if (lastRect) {
    if (tbRect) {
      covered = Math.max(0, Math.min(lastRect.bottom, tbRect.bottom) - Math.max(lastRect.top, tbRect.top));
    }
    var px = Math.round(lastRect.left + lastRect.width / 2);
    var py = Math.round(lastRect.top + lastRect.height / 2);
    var hit = document.elementFromPoint(px, py);
    hitOk = !!(hit && (hit === last || last.contains(hit)));
    hitDesc = hit ? (hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') +
      (hit.className && typeof hit.className === 'string' ? '.' + hit.className.trim().split(/\\s+/)[0] : '')) : null;
  }
  return {
    scrollTop: el.scrollTop, maxScroll: el.scrollHeight - el.clientHeight,
    reachedBottom: el.scrollTop >= (el.scrollHeight - el.clientHeight) - 2,
    lastText: last ? (last.textContent || '').trim().slice(0, 18) : null,
    lastBottom: lastRect ? Math.round(lastRect.bottom) : null,
    toolbarTop: tbRect ? Math.round(tbRect.top) : null,
    toolbarVisible: !!tbVisible,
    coveredPx: Math.round(covered),
    hitOk: hitOk, hitDesc: hitDesc,
  };
})`;

function judge(label, r, opts = {}) {
  const requireScrollable = opts.requireScrollable !== false;
  if (!r || r.error) {
    if (r && r.error === 'not-scrollable') {
      info(`${label}: 内容未超高（${r.h}），无需滚动`);
      if (requireScrollable && opts.mustScroll) bad(`${label}: 期望超高可滚，实际装得下`);
      return;
    }
    info(`${label}: 跳过（${r && r.error}）`);
    return;
  }
  info(`${label}: scrollTop=${r.scrollTop}/${r.maxScroll} 末项"${r.lastText}" bottom=${r.lastBottom} 工具栏top=${r.toolbarTop}`);
  if (!r.reachedBottom) bad(`${label}: 滚不到底（${r.scrollTop} < ${r.maxScroll}）`);
  else ok(`${label}: 可滚到底（${r.scrollTop}/${r.maxScroll}）`);

  if (r.coveredPx > 2) {
    bad(`${label}: 底部被工具栏遮挡 ${r.coveredPx}px（末项 bottom=${r.lastBottom} 工具栏 top=${r.toolbarTop}）`);
  } else {
    ok(`${label}: 底部未被工具栏遮挡`);
  }
  if (r.hitOk === false) bad(`${label}: 末项中心点命中的不是自己（命中 ${r.hitDesc}）—— 点不到`);
  else if (r.hitOk === true) ok(`${label}: 末项中心点可正常命中`);
}

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 3, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.navigate', { url: URL_ });
  await sleep(6500);

  console.log(`\n--- 视口 ${VW}×${VH}（移动端，工具栏在底部） ---`);

  // -------------------- 菜单类面板 --------------------
  await ev(`(function(){ var b=document.getElementById('btn-meta-shop'); if(b) b.click(); return true; })()`);
  await sleep(900);
  judge('商店 #meta-shop-items', await ev(`${PROBE}('meta-shop-items')`), { mustScroll: true });

  await ev(`(function(){ var b=document.getElementById('btn-codex'); if(b) b.click(); return true; })()`);
  await sleep(900);
  judge('图鉴 #codex-content', await ev(`${PROBE}('codex-content')`), { mustScroll: true });

  // -------------------- 进入战斗 --------------------
  await ev(`(function(){ var b=document.getElementById('btn-start'); if(b) b.click(); return true; })()`);
  await sleep(1200);
  for (const sel of [
    "document.querySelector('#character-select .character-card:not(.locked)')",
    "document.querySelector('#char-select .char-card')",
    "document.getElementById('btn-talent-confirm')",
    "document.querySelector('.loadout-confirm')",
  ]) {
    await ev(`(function(){ var el = ${sel}; if (el) el.click(); return true; })()`);
    await sleep(900);
  }
  await sleep(2500);
  const st = await ev(`(function(){ return { scene: window.game && window.game.scene, player: !!(window.game && window.game.player) }; })()`);
  judge.state = st;
  if (st && st.scene === 'gameplay' && st.player) ok('已进入战斗（进入局内面板检查）');
  else bad(`未能进入战斗: ${JSON.stringify(st)}`);

  // -------------------- 局内商店（用户报缺陷的现场）--------------------
  await ev(`(function(){ if (window._toggleInRunShop) window._toggleInRunShop(); return true; })()`);
  await sleep(900);
  judge('局内商店 #in-run-shop', await ev(`${PROBE}('in-run-shop')`), { mustScroll: true });

  // 关闭后工具栏必须回来（否则玩家失去全部局内入口）
  await ev(`(function(){ if (window._toggleInRunShop) window._toggleInRunShop(); return true; })()`);
  await sleep(800);
  const tbBack = await ev(`(function(){
    var tb = document.getElementById('hud-toolbar');
    if (!tb) return { error: 'missing' };
    return { display: getComputedStyle(tb).display };
  })()`);
  if (tbBack && tbBack.display && tbBack.display !== 'none') ok(`关闭商店后工具栏恢复（display=${tbBack.display}）`);
  else bad(`关闭商店后工具栏仍隐藏（display=${tbBack && tbBack.display}）—— 玩家失去全部局内入口`);

  // -------------------- 背包 --------------------
  await ev(`(function(){ if (window.ui && window.ui.toggleBackpack) window.ui.toggleBackpack(); return true; })()`);
  await sleep(900);
  judge('背包 #backpack-screen', await ev(`${PROBE}('backpack-screen')`));
  await ev(`(function(){ if (window.ui && window.ui.toggleBackpack) window.ui.toggleBackpack(); return true; })()`);
  await sleep(600);

  // -------------------- 真实触摸滚动（证明能滑，不只是能滚到底）--------------------
  const touch = await ev(`(function(){
    var el = document.getElementById('in-run-shop');
    if (!el) return { error: 'missing' };
    if (window._toggleInRunShop) window._toggleInRunShop();
    return { opened: true };
  })()`);
  await sleep(700);
  const geom = await ev(`(function(){
    var el = document.getElementById('in-run-shop');
    if (!el) return { error: 'missing' };
    var cs = getComputedStyle(el);
    if (cs.display === 'none') return { error: 'hidden' };
    el.scrollTop = 0;
    var r = el.getBoundingClientRect();
    return { cx: Math.round(r.left + r.width/2), cy: Math.round(r.top + r.height/2),
             maxScroll: el.scrollHeight - el.clientHeight };
  })()`);
  if (geom && !geom.error && geom.maxScroll > 10) {
    const startY = Math.min(geom.cy + 120, VH - 40);
    const pt = (y) => [{ x: geom.cx, y: y, radiusX: 2, radiusY: 2, force: 1, id: 1 }];
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(startY) });
    for (let i = 1; i <= 10; i++) {
      await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(startY - i * 22) });
      await sleep(16);
    }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(400);
    const afterTouch = await ev(`(function(){ var el=document.getElementById('in-run-shop'); return { scrollTop: el.scrollTop }; })()`);
    if (afterTouch && afterTouch.scrollTop > 10) ok(`局内商店真实触摸可滚动（scrollTop → ${afterTouch.scrollTop}）`);
    else bad(`局内商店触摸滑动无效（scrollTop=${afterTouch && afterTouch.scrollTop}）`);

    // 滚轮兜底（桌面端同样要能滚）
    await ev(`(function(){ document.getElementById('in-run-shop').scrollTop = 0; return true; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: geom.cx, y: geom.cy, deltaX: 0, deltaY: 300 });
    await sleep(350);
    const wheelAfter = await ev(`(function(){ var el=document.getElementById('in-run-shop'); return { scrollTop: el.scrollTop }; })()`);
    if (wheelAfter && wheelAfter.scrollTop > 10) ok(`局内商店滚轮可滚动（scrollTop → ${wheelAfter.scrollTop}）`);
    else bad(`局内商店滚轮无效（scrollTop=${wheelAfter && wheelAfter.scrollTop}）`);
  } else {
    info('触摸滚动测试跳过: ' + (geom && geom.error || 'no scroll room'));
  }

  // -------------------- 全程异常 --------------------
  const realErrors = exceptions.filter((e) => !/ResizeObserver/.test(e));
  if (realErrors.length === 0) ok('全程无未捕获异常');
  else bad('出现未捕获异常: ' + realErrors.slice(0, 3).join(' | '));

  fs.mkdirSync(path.join(root, 'artifacts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'artifacts', 'scroll-report.json'),
    JSON.stringify({ url: URL_, viewport: { VW, VH } }, null, 2));
  ok('报告已写入 artifacts/scroll-report.json');
} catch (e) {
  bad('门禁异常: ' + e.message);
} finally {
  try { ch.kill(); } catch { /* ignore */ }
}

if (errors) {
  console.error(`\n${errors} scroll assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nScroll gate passed');
process.exit(0);
