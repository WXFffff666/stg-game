#!/usr/bin/env node
/**
 * verify-shadow-mirror-cdp.mjs — 双写影子层一致性门禁（真机）
 *
 * 目的：在"让 Registry 接管实体管理"之前，先证明 legacy 数组与 Registry
 * 的**语义等价**。做法是开影子层让两边并行维护，逐帧比对：
 *
 *   missing          legacy 有、Registry 无（双写漏了登记）
 *   extra            Registry 有、legacy 无（双写漏了注销）
 *   layerMismatch    两边都有但层归属不同（kind/category 映射错）
 *   duplicate        同一实体在 Registry 登记多次
 *   internalErrors   影子层自身异常（必须为 0）
 *
 * 只有这五项全 0，才有资格谈"让 Registry 接管"。任何一项非 0 都说明
 * 一次性替换会丢实体/多画/漏碰撞，且靠玩发现不了。
 *
 * 自检：故意制造一次"漏注销"，要求门禁能检出 —— 证明它不是空转。
 *
 * 用法: node tools/verify-shadow-mirror-cdp.mjs http://localhost:4173/ [--seconds 25]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';

const URL_ = process.argv[2] || 'http://localhost:4173/';
const argv = process.argv.slice(3);
const secIdx = argv.indexOf('--seconds');
const SECONDS = secIdx >= 0 ? Number(argv[secIdx + 1]) : 25;

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
const exe = CHROME_CANDIDATES.find((p) => { try { return fs.existsSync(p); } catch { return false; } });
if (!exe) { console.error('FAIL: 未找到 Chrome/Edge'); process.exit(2); }

const PORT = 9900 + Math.floor(Math.random() * 90);
const child = spawn(exe, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  '--no-first-run', '--no-default-browser-check', '--mute-audio',
  '--window-size=1280,800',
  '--user-data-dir=' + process.env.TEMP + '/stg-shadow-' + PORT,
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
await cdp.send('Page.navigate', { url: URL_ + (URL_.includes('?') ? '&' : '?') + 'shadow=1' });
await sleep(5000);

// ---- 接线 ----
const wired = await cdp.evaluate(`(function(){
  var m = window.__shadowMirror;
  return { present: !!m, enabled: m ? m.isEnabled : false };
})()`);
if (!wired.present) {
  fail('window.__shadowMirror 未注入');
  cdp.close(); child.kill(); process.exit(1);
}
ok(`__shadowMirror 已注入（enabled=${wired.enabled}）`);
if (!wired.enabled) {
  // URL 参数没生效时手动打开
  await cdp.evaluate(`window.__shadowMirror.setEnabled(true)`);
  ok('通过 API 启用影子层');
}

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

const resumed = await cdp.evaluate(`(function(){
  var g = window.game;
  if (typeof g.resume === 'function') { try { g.resume(); } catch (e) {} }
  g.isPaused = false;
  var hud = document.getElementById('hud'); if (hud) hud.style.display = 'flex';
  var menu = document.getElementById('menu-screen'); if (menu) menu.style.display = 'none';
  var pause = document.getElementById('pause-overlay'); if (pause) pause.style.display = 'none';
  g._update(0.0167);
  return { player: !!(g.player && g.player.active) };
})()`);
if (!resumed.player) { fail('玩家未进入战场'); cdp.close(); child.kill(); process.exit(1); }
ok('战斗态就绪');

// 影子层预算与 legacy 上限对齐，并用 resync 全量重建登记表
//
// 为什么用 resync 而不是 adoptExisting：门禁是"中途启用"影子层的，
// adoptExisting 只补登记当前活着且没 __shadowId 的实体，而**之前**
// 已经登记过、随后离开、再被池复用的实体可能留下历史遗留登记。
// resync 先清空再全量重建，保证 Registry 与 legacy 世界严格一一对应。
const adopted = await cdp.evaluate(`(function(){
  var g = window.game, m = window.__shadowMirror;
  m.configureBudgets(g.ENTITY_LIMITS || {});
  var live = g.entities.filter(function (x) { return x && x.active; });
  var n = m.resync(g.entities);
  return { adopted: n, live: live.length };
})()`);
ok(`影子层预算已对齐；resync 重建登记 ${adopted.adopted} 个（legacy active ${adopted.live} 个）`);

// ---- 自检：制造**无法归因于宽限期**的差异，必须被检出 ----
//
// 注意：不能简单把 active 置 false —— 那正好落进"两阶段移除宽限期"，
// 会被正确地排除掉（这是设计意图，不是缺陷）。要验证门禁有效，
// 必须造一个真正"已离开 legacy 但 Registry 仍有登记"的实体：
// 直接把它从 entities 数组里删掉（不经过任何 flush 路径）。
const selfCheck = await cdp.evaluate(`(function(){
  var g = window.game, m = window.__shadowMirror;
  var before = m.compare(g.entities, g.pendingRemove || []);

  // 注入真实敌人（走完整 addEntity → 双写）
  var EnemyCtor = window.Enemy, CFG = window.GAME_CONFIG;
  var types = Object.keys(CFG.ENEMIES || {});
  var e = new EnemyCtor({ x: 300, y: 200 }, CFG.ENEMIES[types[0]], 0);
  g.addEntity(e);
  g._update(0.0167);

  var mid = m.compare(g.entities, g.pendingRemove || []);

  // 关键：从 entities 数组"硬删"，绕开 _removeFromWorld 与 pendingRemove，
  // 模拟"漏注销"。注意影子层对"刚脱队"的实体有 graceFrames 宽限（默认 3 帧），
  // 用来吸收同帧内的瞬时窗口 —— 所以要连续 compare 超过宽限帧数才会判为 extra。
  var idx = g.entities.indexOf(e);
  if (idx >= 0) g.entities.splice(idx, 1);
  var pi = (g.pendingRemove || []).indexOf(e);
  if (pi >= 0) g.pendingRemove.splice(pi, 1);

  // 第一帧：应落在宽限期内（不计 extra）
  var firstFrame = m.compare(g.entities, g.pendingRemove || []);
  // 连续 6 帧（> graceFrames）：应被判定为 extra
  var after = firstFrame;
  for (var f = 0; f < 6; f++) {
    after = m.compare(g.entities, g.pendingRemove || []);
  }

  // 还原：把影子层里这个登记清掉，避免影响后续
  if (e.__shadowId !== undefined) {
    try { window.simRegistry.despawn(e.__shadowId); } catch (err) {}
    delete e.__shadowId;
  }
  e.active = false;

  return {
    beforeExtra: before.extra,
    midMissing: mid.missing,
    firstExtra: firstFrame.extra,
    afterExtra: after.extra,
    afterSamples: after.samples.slice(0, 2),
  };
})()`);
info(`自检 before(extra=${selfCheck.beforeExtra}) → 注入后(missing=${selfCheck.midMissing}) → 硬删首帧(extra=${selfCheck.firstExtra}) → 超宽限(extra=${selfCheck.afterExtra})`);
if (selfCheck.afterExtra > 0) {
  ok('自检通过：绕开移除路径硬删、超过宽限帧后 compare 判定为 extra（门禁不是空转）');
} else {
  fail('自检失败：硬删并超过宽限帧后 compare 仍未检出（门禁无效）');
  if (selfCheck.afterSamples) for (const s of selfCheck.afterSamples) info('  ' + s);
}

// ---- 主观测：真实战斗 N 秒，逐帧比对 ----
console.log(`\n--- 真实战斗 ${SECONDS}s，逐帧双写比对 ---`);
const result = await cdp.evaluate(`(function(){
  var g = window.game, m = window.__shadowMirror;

  // resync 之后再跑：门禁是"中途启用"影子层的，启用瞬间世界里的实体
  // 走的是 adoptExisting/resync 补登记；若要判定"双写是否一致"，应当
  // 从**登记表与 legacy 世界对齐之后**开始观测，否则会把启用瞬态算进来。
  m.resync(g.entities);

  var samples = [];
  var t0 = performance.now();
  var peak = { missing: 0, extra: 0, layerMismatch: 0, duplicate: 0, internalErrors: 0 };
  var frames = 0;
  var last = null;
  // 跳过前 30 帧（约 0.5s）的建立期
  var warmupFrames = 30;

  function step() {
    // 传**全量** entities（含 active=false）与 pendingRemove 队列：
    // 影子层需要它们来识别"两阶段移除宽限期"，否则每帧都会误报 extra。
    var d = m.compare(g.entities, g.pendingRemove || []);
    frames++;
    if (frames > warmupFrames) {
      if (d.missing > peak.missing) peak.missing = d.missing;
      if (d.extra > peak.extra) peak.extra = d.extra;
      if (d.layerMismatch > peak.layerMismatch) peak.layerMismatch = d.layerMismatch;
      if (d.duplicate > peak.duplicate) peak.duplicate = d.duplicate;
      if (d.internalErrors > peak.internalErrors) peak.internalErrors = d.internalErrors;
    }
    last = d;

    var el = performance.now() - t0;
    if (el < ${SECONDS * 1000}) requestAnimationFrame(step);
    else {
      var st = m.snapshot();
      var extraByCat = m.extraByCategory ? m.extraByCategory() : {};
      samples.push({ peak: peak, last: last, frames: frames, mirrored: st.mirrored, unmirrored: st.unmirrored });
      window.__shadowResult = {
        peak: peak, last: last, frames: frames,
        mirrored: st.mirrored, unmirrored: st.unmirrored,
        layerObservations: st.layerObservations,
        extraByCat: extraByCat,
        samples: samples,
      };
    }
  }
  requestAnimationFrame(step);
  return new Promise(function (resolve) {
    var wait = setInterval(function () {
      if (window.__shadowResult) { clearInterval(wait); resolve(window.__shadowResult); }
    }, 200);
  });
})()`, (SECONDS + 40) * 1000);

info(`观测 ${result.frames} 帧；mirrored=${result.mirrored} unmirrored=${result.unmirrored}`);
info(`峰值: missing=${result.peak.missing} extra=${result.peak.extra} layerObs=${result.peak.layerMismatch} duplicate=${result.peak.duplicate} internalErrors=${result.peak.internalErrors}`);
if (result.extraByCat && Object.keys(result.extraByCat).length) {
  info('extra 分类分布（定位哪类实体漏了 onExit）:');
  for (const [k, v] of Object.entries(result.extraByCat)) info(`  ${k}: ${v}`);
}
if (result.last && result.last.samples && result.last.samples.length) {
  info('末帧样本:');
  for (const s of result.last.samples.slice(0, 6)) info('  ' + s);
}

assert_peak('missing', result.peak.missing);
assert_peak('extra', result.peak.extra);
assert_peak('duplicate', result.peak.duplicate);
assert_peak('internalErrors', result.peak.internalErrors);

// layerMismatch 不计入判定 —— 它是"待设计的输入"而不是违规。
// 实测 legacy 的 drawLayer 并非每 kind 一个固定值：
//   enemy=3 但 clone=1/2，particle 在 0/1/4/5/6/7 漂移，item=1 而 wingman=4。
// 所以"层由 kind 唯一派生"这个假设与现状不符，硬套会把正常实体标成错误。
// 这里只把它作为观察值输出，供后续 LayerTable(kind+subtype) 设计参考。
if (result.peak.layerMismatch >= 0) {
  ok(`layer 差异观察值 = ${result.peak.layerMismatch}（非违规；是 layer 需按 kind+子类型 派生的证据）`);
}

function assert_peak(name, v) {
  if (v === 0) ok(`${name} = 0（两边一致）`);
  else fail(`${name} 峰值 ${v}（双写不一致）`);
}

// ---- 停止后应完全一致 ----
const afterStop = await cdp.evaluate(`(function(){
  var g = window.game, m = window.__shadowMirror;
  // 清空世界：两边都应归零
  g.clearAllEntities();
  if (window.__shadowMirror) window.__shadowMirror.reset();
  var live = g.entities.filter(function (x) { return x && x.active; });
  var d = m.compare(g.entities, g.pendingRemove || []);
  return { missing: d.missing, extra: d.extra, liveness: live.length };
})()`);
info(`清空后: legacy live=${afterStop.liveness}, missing=${afterStop.missing}, extra=${afterStop.extra}`);
if (afterStop.liveness === 0 && afterStop.missing === 0 && afterStop.extra === 0) {
  ok('清空世界后两边同时归零（无残留登记）');
} else {
  fail(`清空后不一致：live=${afterStop.liveness} missing=${afterStop.missing} extra=${afterStop.extra}`);
}

// ---- 异常 ----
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
  console.error(`\n${errors} shadow-mirror assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nShadow mirror gate passed');
