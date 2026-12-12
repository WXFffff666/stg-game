#!/usr/bin/env node
/**
 * verify-layout-cdp.mjs — 菜单布局回归（横向溢出 / 顶部截断 / 滚动条）
 *
 * 用户报的三件事，本门禁逐条锁死：
 *   1 流派选择页出现横向滚动条 + 卡片被切（"边框"）
 *   2 主菜单顶部标题被截断
 *   3 武器配置页出现横向滚动条 + 卡片被切
 *
 * 三类根因（都在 .menu-screen 与相关容器上）：
 *   A `overflow-y: auto` 会按 CSS 规范把横向也变成 auto，任何 1px 宽度溢出
 *     都会在底部画一条横向滚动条 —— 视觉上像给整屏加了边框。
 *   B `justify-content: center` 在内容超高时向上下两侧溢出，向上那部分
 *     在滚动容器里不可达 —— 顶部标题被截断。
 *   C 没有全局 box-sizing 重置，`width:100% + padding` 会把容器撑宽。
 *
 * 判据（每个视口 × 每个屏幕都必须满足）：
 *   - overflowX === false              （无横向溢出）
 *   - clippedAbove === false           （首个子元素没被推到容器上方）
 *   - overflowXStyle === 'hidden'      （横向滚动被禁用，而不是靠内容不溢出）
 *   - offenders 为空                   （没有非滚动容器内的越界元素）
 *
 * 用法: node tools/verify-layout-cdp.mjs http://localhost:4173/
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

const PORT = 9950 + Math.floor(Math.random() * 40);
const child = spawn(exe, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run', '--mute-audio',
  '--window-size=1348,1149',
  '--user-data-dir=' + process.env.TEMP + '/stg-verify-layout-' + PORT, 'about:blank',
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
const exceptions = [];
sock.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) {
    const { resolve, reject } = pend.get(m.id);
    pend.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') {
    exceptions.push(m.params?.exceptionDetails?.exception?.description || m.params?.exceptionDetails?.text || 'unknown');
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

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }

const MEASURE = `function measure(id) {
  var el = document.getElementById(id);
  if (!el) return { missing: true };
  var cs = getComputedStyle(el);
  var r = el.getBoundingClientRect();
  function insideHScroller(node) {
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
  for (var i = 0; i < all.length && offenders.length < 6; i++) {
    var b = all[i].getBoundingClientRect();
    if (b.width === 0 && b.height === 0) continue;
    if (b.right > r.right + 0.5 || b.left < r.left - 0.5) {
      if (insideHScroller(all[i])) continue;
      var cls = typeof all[i].className === 'string' && all[i].className ? '.' + all[i].className.trim().split(/\\s+/).join('.') : '';
      offenders.push(all[i].tagName.toLowerCase() + (all[i].id ? '#' + all[i].id : '') + cls);
    }
  }
  var firstReal = null;
  for (var k = 0; k < el.children.length; k++) {
    var cb = el.children[k].getBoundingClientRect();
    if (cb.height > 0) { firstReal = el.children[k]; break; }
  }
  var fr = firstReal ? firstReal.getBoundingClientRect() : null;
  // 关键子元素是否被纵向压扁（tab 条曾被压成半个高度）
  var squashed = [];
  var key = el.querySelectorAll('.faction-tabs, .loadout-grid, .talent-branches');
  for (var j = 0; j < key.length; j++) {
    var kb = key[j].getBoundingClientRect();
    if (kb.height > 0 && kb.height < 20) {
      squashed.push((key[j].className || '?') + ' h=' + Math.round(kb.height));
    }
  }
  return {
    overflowX: el.scrollWidth > el.clientWidth + 1,
    overflowXStyle: cs.overflowX,
    clippedAbove: fr ? (fr.top < r.top - 0.5) : false,
    firstChildTop: fr ? Math.round(fr.top) : null,
    offenders: offenders,
    squashed: squashed,
  };
}`;

const VIEWPORTS = [
  { name: '1777x1143', w: 1777, h: 1143 },
  { name: '1348x1149', w: 1348, h: 1149 },
  { name: '861x1365', w: 861, h: 1365 },
  { name: '390x844', w: 390, h: 844 },
];

function check(label, m) {
  if (m.missing) { fail(`${label}: 屏幕不存在`); return; }
  const problems = [];
  if (m.overflowX) problems.push('横向溢出');
  if (m.overflowXStyle !== 'hidden') problems.push(`overflowX=${m.overflowXStyle}（应为 hidden）`);
  if (m.clippedAbove) problems.push(`顶部被截断（首个子元素 top=${m.firstChildTop}）`);
  if (m.offenders.length) problems.push(`越界元素 ${m.offenders.join(', ')}`);
  if (m.squashed.length) problems.push(`关键子元素被压扁 ${m.squashed.join(', ')}`);
  if (problems.length) fail(`${label}: ${problems.join('；')}`);
  else ok(`${label}`);
}

await send('Page.enable');
await send('Runtime.enable');

for (const vp of VIEWPORTS) {
  console.log(`\n--- 视口 ${vp.name} ---`);
  await send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL_ });
  await sleep(4500);

  check(`主菜单 ${vp.name}`, await ev(`(function(){ ${MEASURE}; return measure('menu-screen'); })()`));

  await ev(`(function(){ var b=document.getElementById('btn-start'); if(b) b.click(); return 1; })()`);
  await sleep(1300);
  check(`角色选择 ${vp.name}`, await ev(`(function(){ ${MEASURE}; return measure('character-select-screen'); })()`));

  await ev(`(function(){ var c=document.querySelector('#character-select .character-card:not(.locked)'); if(c) c.click(); return 1; })()`);
  await sleep(1600);
  check(`流派选择 ${vp.name}`, await ev(`(function(){ ${MEASURE}; return measure('char-select-screen'); })()`));

  await ev(`(function(){ var c=document.querySelector('#char-select .char-card, #char-select .faction-card'); if(c) c.click(); return 1; })()`);
  await sleep(1500);
  await ev(`(function(){ var b=document.getElementById('btn-talent-confirm'); if(b) b.click(); return 1; })()`);
  await sleep(1800);
  check(`武器配置 ${vp.name}`, await ev(`(function(){ ${MEASURE}; return measure('loadout-screen'); })()`));

  /*
   * 卡片居中效果 —— 必须验证**效果**，不能只验证属性存在。
   *
   * 上一版只断言 `justify-content: center` 存在，但它当时完全不起作用：
   * `grid-template-columns: repeat(N, 1fr)` 的 `1fr` 会撑满容器，
   * 于是只有 1 张卡时它贴在左边，居中属性形同虚设 —— 门禁却报"通过"。
   *
   * 现在直接比较「卡片组的几何中心」与「**内容盒**的中心」。
   * 注意必须用内容盒（扣掉 padding），否则 padding 会被算成偏移 ——
   * 我第一次就写错了：用 border 盒中心比，结果 4px padding 导致误判。
   */
  {
    const centering = await ev(`(function(){
      var screen = document.getElementById('loadout-screen');
      var grid = screen && screen.querySelector('.loadout-grid');
      if (!grid) return { missing: true };
      var cards = grid.querySelectorAll('.loadout-card');
      if (!cards.length) return { noCards: true };
      var first = cards[0].getBoundingClientRect();
      var last = cards[cards.length - 1].getBoundingClientRect();
      var cs = getComputedStyle(grid);
      var gr = grid.getBoundingClientRect();
      var padL = parseFloat(cs.paddingLeft) || 0;
      var padR = parseFloat(cs.paddingRight) || 0;
      // 内容盒中心
      var contentCenter = (gr.left + padL + gr.right - padR) / 2;
      var groupCenter = (first.left + last.right) / 2;
      return {
        count: cards.length,
        delta: Math.round(Math.abs(groupCenter - contentCenter)),
        gridW: Math.round(gr.width),
        groupW: Math.round(last.right - first.left),
        cols: cs.gridTemplateColumns,
      };
    })()`);
    if (centering.missing || centering.noCards) {
      ok(`卡片居中 ${vp.name}: 跳过（无卡片）`);
    } else if (centering.delta <= 4) {
      ok(`卡片居中 ${vp.name}: ${centering.count} 张，偏移 ${centering.delta}px（轨道 ${centering.cols}）`);
    } else {
      fail(`卡片未居中 ${vp.name}: ${centering.count} 张卡偏移 ${centering.delta}px（组宽 ${centering.groupW} / 容器宽 ${centering.gridW}）`);
    }
  }
}

// 全局：不允许出现未捕获异常
console.log('');
if (exceptions.length === 0) ok('全程无未捕获异常');
else {
  fail(`${exceptions.length} 个未捕获异常`);
  for (const e of exceptions.slice(0, 3)) console.error('    ' + String(e).slice(0, 200));
}

// 静态：滚动条样式与 box-sizing 修复必须存在
{
  const css = fs.readFileSync(new URL('../src/styles/main.css', import.meta.url), 'utf8');

  /**
   * 取一个选择器的规则块（平衡大括号）。
   *
   * 不能用 `/\\.sel\\s*\\{[\\s\\S]{0,900}?prop/` 这种"窗口长度"正则 ——
   * 块里有大段注释时窗口不够长，会误报"缺失"（本轮就踩了：
   * .menu-screen 的 overflow-x 被注释隔开，超过 900 字符）。
   * 正确做法是先截出完整块，再在块内找属性。
   */
  function ruleBlock(selector) {
    // 用行首锚定，避免 `.loadout-grid` 匹配到 `#loadout-screen .loadout-grid`
    const re = new RegExp('(^|\\n)' + selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{', 'g');
    const m = re.exec(css);
    if (!m) return '';
    const at = m.index + m[1].length;
    let i = css.indexOf('{', at);
    let depth = 0;
    const start = i;
    for (; i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') { depth--; if (depth === 0) return css.slice(start, i + 1); }
    }
    return '';
  }

  const checks = [
    [ruleBlock('.menu-screen'), /overflow-x:\s*hidden/, 'menu-screen 显式 overflow-x: hidden'],
    [ruleBlock('.menu-screen'), /justify-content:\s*safe center/, 'menu-screen 使用 safe center（超高时不截断）'],
    [ruleBlock('#loadout-screen'), /box-sizing:\s*border-box/, '#loadout-screen 使用 border-box'],
    [ruleBlock('.faction-scroll'), /box-sizing:\s*border-box/, '.faction-scroll 使用 border-box'],
    [ruleBlock('.faction-tabs'), /flex:\s*0 0 auto/, '.faction-tabs 不参与纵向压缩'],
    [css, /\.faction-tabs::-webkit-scrollbar\s*\{\s*display:\s*none/, 'faction-tabs 隐藏滚动条'],
    [css, /\*::-webkit-scrollbar-thumb/, '全局暗色滚动条样式存在'],
    // 必须是 flex：grid 的 repeat(N, W) 会始终生成 N 条空轨道，
    // 让"1 张卡居中"失效（实测偏移 228px）。flex 只对实际卡片生效。
    [ruleBlock('.loadout-grid'), /display:\s*flex/, 'loadout-grid 用 flex（grid 空轨道会让居中失效）'],
    [ruleBlock('.loadout-grid'), /justify-content:\s*center/, 'loadout-grid 水平居中'],
    [ruleBlock('.loadout-grid > .loadout-card'), /flex:\s*0 0/, 'loadout-card 固定 flex-basis'],
  ];
  for (const [haystack, re, label] of checks) {
    if (haystack && re.test(haystack)) ok(`CSS: ${label}`);
    else fail(`CSS 缺失: ${label}`);
  }
}

sock.close();
child.kill();

if (errors) {
  console.error(`\n${errors} layout assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nLayout gate passed');
