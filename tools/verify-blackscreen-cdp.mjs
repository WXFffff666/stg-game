/**
 * verify-blackscreen-cdp.mjs — 黑屏回归门禁（真机 CDP + 像素/错误双通道）
 *
 * 为什么不能只靠 smoke-cdp：
 *   core.js:952/1010 把 _draw()/_update() 的异常吞成 console.warn('draw err: ...')，
 *   而 smoke-cdp 只采集 Runtime.exceptionThrown 与 Log 的 level==='error'。
 *   实测：注入一次背景绘制失败后，画布 9 个采样格有 3 格变纯黑、吞掉 287 次 warn，
 *   但 CDP 侧 exceptionThrown=0、error 级日志=0 —— 冒烟会判 PASS。
 *   本脚本因此改用两个独立通道：
 *     通道 A（像素）：九宫格亮度采样，判断画布是否真的黑；
 *     通道 B（错误）：在页面内包裹 console.warn/error，捕获被吞掉的 draw/update 错误。
 *
 * 自检（关键）：
 *   门禁必须证明自己不是空转。脚本会主动注入一次 _drawBackground 抛错，
 *   要求「像素通道报警 + 错误通道报警」同时成立；若注入后仍然全绿，
 *   说明检测机制本身失效，直接判 FAIL。这一步防的正是 smoke 那种「假通过」。
 *
 * 断言：
 *   S1 自检-像素：注入绘制失败后，九宫格暗格数 ≥ 1（画布确实变黑）
 *   S2 自检-错误：注入绘制失败后，捕获到 'draw err' ≥ 1
 *   S3 自检-恢复：撤销注入后，暗格数回到 0
 *   L1 实况-像素：正常战斗态暗格数 = 0（9 格全亮）
 *   L2 实况-错误：正常战斗态 draw/update err = 0
 *   L3 画布尺寸：canvas.width/height > 0，且与 CSS 尺寸比例一致（DPR 归一）
 *   L4 加载链路：_loadingDone 为 true、loading-screen 已隐藏、error-screen 未显示
 *   L5 尺寸变更：改窗口尺寸后仍不黑（resize 回归，黑屏高发点）
 *   L6 暂停恢复：pause/resume 后仍不黑
 *
 * 用法：
 *   node tools/verify-blackscreen-cdp.mjs [url] [--json out.json]
 * 前置：npm run build && npm run preview
 * 依赖：本机 Chrome（CHROME_PATH 可覆盖）+ Node 内置 WebSocket。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt;
};
const URL_UNDER_TEST = argv.find((a) => /^https?:\/\//.test(a)) || 'http://localhost:4173/';
const JSON_OUT = flag('json', 'artifacts/blackscreen-report.json');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.BLACKSCREEN_CDP_PORT || 9335);
const DARK_LUM = 12; // 单格 RGB 和 < 12 视为"黑"（纯黑 0；正常深底星空约 30-60）
const profileDir = path.join(os.tmpdir(), 'stg-blackscreen-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
const ok = (m) => console.log('OK:', m);
const bad = (m) => { console.error('FAIL:', m); failures++; };
const info = (m) => console.log('    ' + m);

function launch() {
  return spawn(CHROME, [
    '--headless=new', '--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--mute-audio', '--hide-scrollbars',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + profileDir,
    '--window-size=1280,900',
    'about:blank',
  ], { stdio: 'ignore' });
}

async function fetchJson(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error('CDP not reachable: ' + url);
}

class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; }
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    const cdp = new Cdp(ws);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && cdp.pending.has(msg.id)) {
        const { resolve, reject } = cdp.pending.get(msg.id);
        cdp.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) {
        cdp.events.push(msg);
      }
    };
    return cdp;
  }
  send(method, params = {}, timeoutMs = 20000) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => { if (this.pending.delete(id)) reject(new Error('timeout: ' + method)); }, timeoutMs);
    });
  }
  async evaluate(expression, timeoutMs = 20000) {
    const r = await this.send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true, userGesture: true,
    }, timeoutMs);
    if (r.exceptionDetails) {
      throw new Error('eval: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const INSTALL_HOOK = `(function(){
  if (window.__bsHook) { window.__bsHook.warn.length = 0; window.__bsHook.error.length = 0; return { reused: true }; }
  window.__bsHook = { warn: [], error: [] };
  var ow = console.warn.bind(console), oe = console.error.bind(console);
  function fmt(args){
    return Array.prototype.map.call(args, function(a){
      try { return (a && a.message) ? a.message : String(a); } catch (e) { return '?'; }
    }).join(' ');
  }
  console.warn = function(){ window.__bsHook.warn.push(fmt(arguments).slice(0,200)); return ow.apply(console, arguments); };
  console.error = function(){ window.__bsHook.error.push(fmt(arguments).slice(0,200)); return oe.apply(console, arguments); };
  return { installed: true };
})()`;

/** 九宫格亮度采样：返回每格亮度、暗格数与暗格比例。 */
const SAMPLE = `(function(){
  var c = document.getElementById('game-canvas');
  if (!c) return { error: 'canvas missing' };
  if (!c.width || !c.height) return { error: 'canvas zero-sized', w: c.width, h: c.height };
  var ctx = c.getContext('2d');
  if (!ctx) return { error: 'no 2d context' };
  var cells = [], dark = 0;
  for (var gy = 0; gy < 3; gy++) {
    for (var gx = 0; gx < 3; gx++) {
      var px = Math.floor(c.width * (gx + 0.5) / 3);
      var py = Math.floor(c.height * (gy + 0.5) / 3);
      var d = ctx.getImageData(px, py, 1, 1).data;
      var lum = d[0] + d[1] + d[2];
      cells.push(lum);
      if (lum < ${DARK_LUM}) dark++;
    }
  }
  var hook = window.__bsHook || { warn: [], error: [] };
  return {
    cells: cells, dark: dark, total: cells.length, darkRatio: +(dark / cells.length).toFixed(2),
    w: c.width, h: c.height, cssW: c.clientWidth, cssH: c.clientHeight,
    dpr: window.devicePixelRatio,
    drawErrs: hook.warn.filter(function (m) { return /draw err/.test(m); }).length,
    updateErrs: hook.warn.filter(function (m) { return /update err/.test(m); }).length,
    allWarns: hook.warn.length, allErrs: hook.error.length,
    firstWarn: hook.warn[0] || null
  };
})()`;

const READY_STATE = `(function(){
  var ls = document.getElementById('loading-screen');
  var es = document.getElementById('error-screen');
  var lsStyle = ls ? getComputedStyle(ls) : null;
  var esStyle = es ? getComputedStyle(es) : null;
  return {
    loadingDone: window._loadingDone === true,
    loadingDisplay: lsStyle ? lsStyle.display : null,
    loadingOpacity: lsStyle ? lsStyle.opacity : null,
    errorDisplay: esStyle ? esStyle.display : null,
    hasGame: !!window.game,
    scene: window.game ? window.game.scene : null,
    running: window.game ? !!window.game.isRunning : null
  };
})()`;

let child, cdp;
const report = { url: URL_UNDER_TEST, checks: [], selfTest: {}, live: {} };

try {
  child = launch();
  const tabs = await fetchJson(`http://127.0.0.1:${PORT}/json/list`);
  cdp = await Cdp.connect(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');

  await cdp.send('Page.navigate', { url: URL_UNDER_TEST });
  await sleep(2800);

  const ready0 = await cdp.evaluate(READY_STATE);
  if (!ready0.hasGame) { bad('运行时未就绪：window.game 缺失（先 npm run build + preview）'); throw new Error('runtime missing'); }
  await cdp.evaluate(INSTALL_HOOK);

  // ---------- 进入战斗 ----------
  await cdp.evaluate(`(function(){ var b=document.getElementById('btn-start'); if(b){b.click();return true;} return false; })()`);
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
    if (r !== 'clicked') bad(`${label}: ${r}`);
    await sleep(850);
  }
  await sleep(1600);

  // 确保处于战斗态（界面探测会暂停游戏）
  await cdp.evaluate(`(function(){
    var g = window.game;
    if (typeof g.resume === 'function') { try { g.resume(); } catch (e) {} }
    g.isPaused = false;
    var hud = document.getElementById('hud'); if (hud) hud.style.display = 'flex';
    var menu = document.getElementById('menu-screen'); if (menu) menu.style.display = 'none';
    var pause = document.getElementById('pause-overlay'); if (pause) pause.style.display = 'none';
    g._update(0.0167);
    return true;
  })()`);
  await sleep(900);

  // ---------- 实况基线 ----------
  console.log('\n--- L. 实况（无注入）---');
  const live = await cdp.evaluate(SAMPLE);
  report.live = live;
  info(`九宫格亮度 [${live.cells.join(',')}]，暗格 ${live.dark}/${live.total}，画布 ${live.w}x${live.h} (CSS ${live.cssW}x${live.cssH}, DPR ${live.dpr})`);

  if (live.error) bad('L1 采样失败: ' + live.error);
  else if (live.dark === 0) ok(`L1 实况无黑格（9/9 格有内容）`);
  else bad(`L1 实况存在黑格 ${live.dark}/9（亮度 ${live.cells.join(',')}）—— 黑屏`);

  if (live.drawErrs === 0 && live.updateErrs === 0) ok('L2 实况无被吞掉的 draw/update 错误');
  else bad(`L2 实况存在被吞掉的错误：draw ${live.drawErrs} / update ${live.updateErrs}`);

  if (live.w > 0 && live.h > 0) {
    const expectW = Math.round(live.cssW * live.dpr);
    const expectH = Math.round(live.cssH * live.dpr);
    // 允许 ±2px 舍入；DPR 上限可能被 deviceProfile 钳制，故用比值容差
    const ratioW = live.w / Math.max(1, live.cssW);
    const ratioH = live.h / Math.max(1, live.cssH);
    if (ratioW >= 0.99 && ratioW <= Math.max(3, live.dpr) + 0.05 && ratioH >= 0.99 && ratioH <= Math.max(3, live.dpr) + 0.05) {
      ok(`L3 画布尺寸自洽：${live.w}x${live.h}，CSS 比例 ${ratioW.toFixed(2)}/${ratioH.toFixed(2)}（DPR ${live.dpr}）`);
    } else {
      bad(`L3 画布与 CSS 尺寸不自洽：${live.w}x${live.h} vs CSS ${live.cssW}x${live.cssH}（比例 ${ratioW.toFixed(2)}/${ratioH.toFixed(2)}）`);
    }
  } else {
    bad(`L3 画布尺寸为零：${live.w}x${live.h}`);
  }

  const ready = await cdp.evaluate(READY_STATE);
  if (ready.loadingDone) ok('L4a _loadingDone = true（启动流程走完）');
  else bad('L4a _loadingDone 未置位（启动流程卡住）');
  if (ready.loadingDisplay === 'none' || ready.loadingOpacity === '0') ok(`L4b 加载屏已隐藏（display=${ready.loadingDisplay}, opacity=${ready.loadingOpacity}）`);
  else bad(`L4b 加载屏仍可见（display=${ready.loadingDisplay}, opacity=${ready.loadingOpacity}）—— 用户看到的就是"黑屏"`);
  if (ready.errorDisplay === 'none' || ready.errorDisplay === null) ok('L4c 错误屏未显示');
  else bad(`L4c 错误屏被显示（display=${ready.errorDisplay}）`);

  // ---------- 自检：证明门禁不是空转 ----------
  console.log('\n--- S. 自检（注入故障，必须报警）---');
  await cdp.evaluate(`(function(){
    window.__bsOrigBg = window.game._drawBackground;
    window.__bsHook.warn.length = 0; window.__bsHook.error.length = 0;
    window.game._drawBackground = function(){ throw new Error('BS_SELFTEST_DRAW_FAILURE'); };
    return true;
  })()`);
  await sleep(1200);
  const injected = await cdp.evaluate(SAMPLE);
  report.selfTest = { injected };
  info(`注入后九宫格 [${injected.cells.join(',')}]，暗格 ${injected.dark}/9，捕获 draw err ${injected.drawErrs} 次`);

  if (injected.dark >= 1) ok(`S1 像素通道有效：注入绘制失败后出现 ${injected.dark} 个黑格`);
  else bad('S1 像素通道失效：注入绘制失败后画布仍然全亮（门禁会漏报黑屏）');
  if (injected.drawErrs >= 1) ok(`S2 错误通道有效：捕获到 ${injected.drawErrs} 次 'draw err'（CDP 的 error 过滤器看不到这些）`);
  else bad('S2 错误通道失效：未捕获到 draw err（console 钩子未生效）');

  // 恢复并确认自愈
  await cdp.evaluate(`(function(){
    window.game._drawBackground = window.__bsOrigBg;
    return true;
  })()`);
  await sleep(1200);
  const recovered = await cdp.evaluate(SAMPLE);
  report.selfTest.recovered = recovered;
  if (recovered.dark === 0) ok('S3 撤销注入后画面恢复（暗格 0）');
  else bad(`S3 撤销注入后仍黑：${recovered.dark}/9`);

  // ---------- resize 回归（黑屏高发点）----------
  console.log('\n--- R. 尺寸变更 ---');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(1500);
  const mobile = await cdp.evaluate(SAMPLE);
  report.mobile = mobile;
  info(`390x844@2x 后九宫格 [${mobile.cells.join(',')}]，暗格 ${mobile.dark}/9，画布 ${mobile.w}x${mobile.h}`);
  if (mobile.dark === 0) ok('R1 移动端视口下无黑格');
  else bad(`R1 移动端视口下出现黑格 ${mobile.dark}/9（resize 未重算画布/变换）`);
  if (mobile.w > 0 && mobile.h > 0) ok(`R2 移动端画布尺寸非零：${mobile.w}x${mobile.h}`);
  else bad(`R2 移动端画布尺寸为零：${mobile.w}x${mobile.h}`);

  await cdp.send('Emulation.clearDeviceMetricsOverride');
  await sleep(1500);
  const restored = await cdp.evaluate(SAMPLE);
  if (restored.dark === 0) ok('R3 视口还原后无黑格');
  else bad(`R3 视口还原后出现黑格 ${restored.dark}/9`);

  // ---------- 暂停/恢复 ----------
  console.log('\n--- P. 暂停/恢复 ---');
  await cdp.evaluate(`(function(){ window.game.pause(); return true; })()`);
  await sleep(700);
  await cdp.evaluate(`(function(){ window.game.resume(); return true; })()`);
  await sleep(1200);
  const afterPause = await cdp.evaluate(SAMPLE);
  if (afterPause.dark === 0) ok('P1 暂停/恢复后无黑格');
  else bad(`P1 暂停/恢复后出现黑格 ${afterPause.dark}/9`);

  // ---------- 收尾：全程无异常 ----------
  const exc = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown');
  if (exc.length) bad(`全程未捕获异常 ${exc.length} 个: ` + JSON.stringify(exc[0].params).slice(0, 180));
  else ok('全程无未捕获异常');
} catch (e) {
  bad('黑屏门禁脚本异常: ' + e.message);
} finally {
  try { cdp?.close(); } catch { /* ignore */ }
  try { child?.kill(); } catch { /* ignore */ }
  try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch { /* ignore */ }
}

try {
  const dir = path.dirname(JSON_OUT);
  if (dir && dir !== '.') fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(JSON_OUT, JSON.stringify({ ...report, failures, darkLumThreshold: DARK_LUM }, null, 2));
  console.log('OK: 报告已写入 ' + JSON_OUT);
} catch (e) {
  console.error('FAIL: 写入报告失败: ' + e.message);
  failures++;
}

console.log(failures ? `\n${failures} blackscreen failure(s)` : '\nBlackscreen gate passed');
process.exit(failures ? 1 : 0);
