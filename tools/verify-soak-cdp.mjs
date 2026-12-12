/**
 * verify-soak-cdp.mjs — 长局 soak 门禁（真机 CDP + 内存/实体曲线断言）
 *
 * 与 smoke-cdp.mjs 的分工：
 *   smoke-cdp  证明「能玩、帧率够、界面能渲染」，是功能冒烟。
 *   verify-soak 证明「长时间跑下去不涨」，是资源曲线门禁。
 *
 * 为什么需要它：
 *   长局卡死/内存泄漏在静态断言里看不见（verify-perf 是 grep），在 Node 假时钟仿真里
 *   也看不见（verify-endless-load 没有真实堆与真实 Canvas）。只有真实浏览器 + 真实 GC
 *   才能把「每帧悄悄多留一点东西」量出来。
 *
 * 断言（任一失败 → 退出码 1）：
 *   1. 运行期无未捕获异常；
 *   2. 无被 core.js 吞掉的绘制/更新错误（console.warn 'draw err:' / 'update err:'）；
 *   3. post-GC 堆斜率 ≤ --max-slope MB/min（默认 8）；
 *   4. 后半段平均堆 − 前半段平均堆 ≤ --max-drift MB（默认 6）；
 *   5. 峰值实体 ≤ 800、峰值敌机 ≤ 120（与 smoke-cdp 同口径）；
 *   6. 三类对象池不扩张（敌机 ≤ 400 / 粒子 ≤ 500 / 子弹 ≤ 900）；
 *   7. 玩家/敌方子弹不超过运行时 ENTITY_LIMITS；
 *   8. 停止注入后 8 秒：_activeTimers / _tempBuffs 收敛（临时 buff 泄漏探针）；
 *   9. 中位帧率 ≥ --min-fps（默认 30）。
 *
 * 用法：
 *   node tools/verify-soak-cdp.mjs [url] [--seconds 60] [--cap 60] [--max-slope 8] [--json out.json]
 * 前置：npm run build && npm run preview（默认 http://localhost:4173/）
 * 依赖：本机 Chrome（可用 CHROME_PATH 覆盖）+ Node 内置 WebSocket，无 npm 包。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ---------- 参数 ----------
const argv = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt;
};
const URL_UNDER_TEST = argv.find((a) => /^https?:\/\//.test(a)) || 'http://localhost:4173/';
const SECONDS = Number(flag('seconds', 60));
const BATTLE_CAP = Number(flag('cap', 60));
const MAX_SLOPE = Number(flag('max-slope', 8));
const MAX_DRIFT = Number(flag('max-drift', 6));
const MIN_FPS = Number(flag('min-fps', 30));
const JSON_OUT = flag('json', 'artifacts/soak-report.json');
const BUCKET_MS = 5000;
const IDLE_MS = 8000;

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.SOAK_CDP_PORT || 9334);
const profileDir = path.join(os.tmpdir(), 'stg-soak-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
/**
 * 失败明细。
 *
 * 为什么必须留明细：早先只记录数量，产物里只有 `"failures": 3`，
 * 事后完全无法定位是哪三条、数值多少 —— 门禁失去了诊断价值。
 * 现在每条失败都带上具体消息，写进 JSON 产物。
 */
const failureDetails = [];
const ok = (m) => console.log('OK:', m);
const bad = (m) => { console.error('FAIL:', m); failures++; failureDetails.push(m); };
const info = (m) => console.log('    ' + m);

// ---------- CDP 最小客户端 ----------
function launch() {
  return spawn(CHROME, [
    '--headless=new', '--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--mute-audio', '--hide-scrollbars',
    // expose-gc 让门禁能在采样前强制回收，测的是"留存"而不是"待回收垃圾"
    '--js-flags=--expose-gc',
    '--enable-precise-memory-info',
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

/** 在页面里安装 console.warn/error 钩子 —— core.js 把绘制/更新异常吞成 warn，CDP 的 Log 域看不到。 */
const INSTALL_HOOK = `(function(){
  if (window.__soakHook) return { reused: true };
  window.__soakHook = { warn: [], error: [] };
  var ow = console.warn.bind(console), oe = console.error.bind(console);
  function fmt(args){
    return Array.prototype.map.call(args, function(a){
      try { return (a && a.message) ? a.message : String(a); } catch (e) { return '?'; }
    }).join(' ');
  }
  console.warn = function(){ window.__soakHook.warn.push(fmt(arguments).slice(0,200)); return ow.apply(console, arguments); };
  console.error = function(){ window.__soakHook.error.push(fmt(arguments).slice(0,200)); return oe.apply(console, arguments); };
  return { installed: true };
})()`;

const SAMPLE = `(function(){
  var g = window.game || {}, sm = window.skillManager || null, p = g.player || null;
  var hook = window.__soakHook || { warn: [], error: [] };
  function modCount(m){ if (!m) return 0; var n = 0; for (var k in m){ if (Array.isArray(m[k])) n += m[k].length; } return n; }
  // 只统计带 _tempId 的临时修正 —— 这是"必须收敛"的那部分。
  // 永久修正随升级/学技能合法增长, 用它做 idle 断言会把正常游玩判成泄漏。
  function tempModCount(m){
    if (!m) return 0; var n = 0;
    for (var k in m){ if (!Array.isArray(m[k])) continue;
      for (var i = 0; i < m[k].length; i++){ if (m[k][i] && m[k][i]._tempId != null) n++; } }
    return n;
  }
  var lim = g.ENTITY_LIMITS || {};
  return {
    heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(3) : null,
    entities: (g.entities || []).length,
    enemies: (g.enemies || []).length,
    particles: (g.particles || []).length,
    playerBullets: (g.playerBullets || []).length,
    enemyBullets: (g.enemyBullets || []).length,
    enemyPool: g.enemyPool ? g.enemyPool.length : -1,
    particlePool: g.particlePool ? g.particlePool.length : -1,
    bulletPool: g.bulletPool ? g.bulletPool.length : -1,
    playerMods: modCount(p && p._modifiers),
    playerTempMods: tempModCount(p && p._modifiers),
    smTimers: sm && sm._activeTimers ? sm._activeTimers.length : -1,
    smTempBuffs: sm && sm._tempBuffs ? sm._tempBuffs.length : -1,
    limitPlayerBullets: lim.playerBullets || -1,
    limitEnemyBullets: lim.enemyBullets || -1,
    limitEnemies: lim.enemies || -1,
    pendingAdd: (g.pendingAdd || []).length,
    drawErrs: hook.warn.filter(function (m) { return /draw err/.test(m); }).length,
    updateErrs: hook.warn.filter(function (m) { return /update err/.test(m); }).length,
    otherWarns: hook.warn.length,
    consoleErrs: hook.error.length,
    scene: g.scene, running: !!g.isRunning, paused: !!g.isPaused
  };
})()`;

let child, cdp;
try {
  child = launch();
  const tabs = await fetchJson(`http://127.0.0.1:${PORT}/json/list`);
  cdp = await Cdp.connect(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');

  await cdp.send('Page.navigate', { url: URL_UNDER_TEST });
  await sleep(2600);

  const hasRuntime = await cdp.evaluate(`!!(window.game && window.game.addEntity)`);
  if (!hasRuntime) { bad('运行时未就绪：window.game 缺失（先确认已 npm run build + preview）'); throw new Error('runtime missing'); }
  await cdp.evaluate(INSTALL_HOOK);
  ok('console 钩子已安装（捕获 core.js 吞掉的 draw/update 错误）');

  // 进入战斗：走真实 UI 链路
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
    if (r !== 'clicked') bad(`${label}: ${r}`);
    await sleep(850);
  }
  await sleep(1500);

  // 制造 modifier 负载：学 20 个真实技能（覆盖 stat 修正、条件修正、临时 buff 路径）
  const learn = await cdp.evaluate(`(function(){
    var sm = window.skillManager;
    if (!sm || typeof sm.learnSkill !== 'function') return { error: 'no learnSkill' };
    var ids = ((window.GAME_CONFIG || {}).SKILLS || []).map(function(s){ return s && s.id; }).filter(Boolean);
    var learned = 0;
    for (var i = 0; i < Math.min(20, ids.length); i++) {
      try { sm.learnSkill(ids[i]); learned++; } catch (e) { /* 重复/不满足前置：忽略 */ }
    }
    return { learned: learned, pool: ids.length };
  })()`);
  if (learn && learn.error) bad('学习技能失败: ' + learn.error);
  else ok(`已学习 ${learn.learned}/${learn.pool} 个技能（制造 stat modifier 负载）`);

  // 强制回到战斗态：开界面会暂停游戏，压测必须在跑
  const resumed = await cdp.evaluate(`(function(){
    var g = window.game;
    if (typeof g.resume === 'function') { try { g.resume(); } catch (e) {} }
    g.isPaused = false;
    var hud = document.getElementById('hud'); if (hud) hud.style.display = 'flex';
    var menu = document.getElementById('menu-screen'); if (menu) menu.style.display = 'none';
    var pause = document.getElementById('pause-overlay'); if (pause) pause.style.display = 'none';
    g._update(0.0167);
    return { paused: g.isPaused, entities: (g.entities||[]).length, player: !!(g.player && g.player.active) };
  })()`);
  if (!resumed.player) bad('玩家未进入战场，soak 无意义');
  else ok(`战斗态就绪（实体 ${resumed.entities}，paused=${resumed.paused}）`);

  // ---------- 主 soak：真实 RAF，周期性注入真实敌机 ----------
  console.log(`\n--- soak ${SECONDS}s（同屏上限 ${BATTLE_CAP}，每 ${BUCKET_MS / 1000}s 采样，采样前强制 GC）---`);
  const soak = await cdp.evaluate(`(function(){
    var g = window.game, sm = window.skillManager;
    var EnemyCtor = window.Enemy, CFG = window.GAME_CONFIG;
    var types = CFG ? Object.keys(CFG.ENEMIES) : [];
    var CAP = ${BATTLE_CAP}, cursor = 0, injected = 0;
    var samples = [], t0 = performance.now(), nextAt = 0, fpsWin = [], lastT = t0, idleStart = null;

    function doGc(){
      try { if (typeof gc === 'function') { gc(); return true; } } catch (e) {}
      return false;
    }
    function topUp(){
      if (!EnemyCtor || !g.addEntity) return;
      var cur = (g.enemies || []).length;
      if (cur >= CAP) return;
      var want = Math.min(3, CAP - cur);
      for (var i = 0; i < want; i++) {
        var t = types[cursor++ % types.length];
        var tmpl = CFG.ENEMIES[t];
        if (!tmpl) continue;
        try { g.addEntity(new EnemyCtor({ x: 40 + Math.random()*520, y: 40 + Math.random()*560 }, tmpl, 30)); injected++; } catch (e) {}
      }
    }
    function snap(el){
      var hook = window.__soakHook || { warn: [], error: [] };
      function modCount(m){ if (!m) return 0; var n = 0; for (var k in m){ if (Array.isArray(m[k])) n += m[k].length; } return n; }
      function tempModCount(m){
        if (!m) return 0; var n = 0;
        for (var k in m){ if (!Array.isArray(m[k])) continue;
          for (var i = 0; i < m[k].length; i++){ if (m[k][i] && m[k][i]._tempId != null) n++; } }
        return n;
      }
      var lim = g.ENTITY_LIMITS || {};
      return {
        t: Math.round(el),
        heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(3) : null,
        entities: (g.entities || []).length,
        enemies: (g.enemies || []).length,
        particles: (g.particles || []).length,
        playerBullets: (g.playerBullets || []).length,
        enemyBullets: (g.enemyBullets || []).length,
        enemyPool: g.enemyPool ? g.enemyPool.length : -1,
        particlePool: g.particlePool ? g.particlePool.length : -1,
        bulletPool: g.bulletPool ? g.bulletPool.length : -1,
        playerMods: modCount(g.player && g.player._modifiers),
        playerTempMods: tempModCount(g.player && g.player._modifiers),
        smTimers: sm && sm._activeTimers ? sm._activeTimers.length : -1,
        smTempBuffs: sm && sm._tempBuffs ? sm._tempBuffs.length : -1,
        pendingAdd: (g.pendingAdd || []).length,
        limitPlayerBullets: lim.playerBullets || -1,
        limitEnemyBullets: lim.enemyBullets || -1,
        drawErrs: hook.warn.filter(function (m) { return /draw err/.test(m); }).length,
        updateErrs: hook.warn.filter(function (m) { return /update err/.test(m); }).length,
        consoleErrs: hook.error.length,
        idle: idleStart !== null
      };
    }

    var DURATION = ${SECONDS * 1000};
    return new Promise(function(resolve){
      function tick(){
        var now = performance.now(), el = now - t0;
        var dt = now - lastT; lastT = now;
        if (dt > 0) { fpsWin.push(1000 / dt); if (fpsWin.length > 240) fpsWin.shift(); }

        // 维持存活并自动游走（soak 关注资源曲线，不关注通关能力）
        if (g.player) {
          g.player.hp = g.player.maxHp;
          if (!g.player.active) g.player.active = true;
          g.player.x = Math.max(40, Math.min(560, 300 + Math.cos(el/300) * 150));
          g.player.y = Math.max(120, Math.min(820, 600 + Math.sin(el/260) * 120));
        }

        if (el < DURATION) topUp();
        else if (idleStart === null) idleStart = el;   // 进入 idle 冷却期

        if (el >= nextAt) {
          doGc();
          samples.push(snap(el));
          nextAt = el + ${BUCKET_MS};
        }

        if (idleStart !== null && el - idleStart >= ${IDLE_MS}) {
          doGc();
          samples.push(snap(el));
          var sorted = fpsWin.slice().sort(function(a,b){ return a-b; });
          resolve({
            samples: samples, injected: injected,
            medianFps: sorted.length ? Math.round(sorted[Math.floor(sorted.length/2)]) : 0,
            p5Fps: sorted.length ? Math.round(sorted[Math.floor(sorted.length*0.05)]) : 0,
            duration: Math.round(el), gcAvailable: doGc()
          });
          return;
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  })()`, (SECONDS + IDLE_MS / 1000 + 40) * 1000);

  // ---------- 判定 ----------
  const S = soak.samples || [];
  console.log('');
  for (const s of S) {
    console.log(`t=${String(s.t).padStart(6)}ms heap=${String(s.heapMB).padStart(7)}MB ent=${String(s.entities).padStart(4)} `
      + `enm=${String(s.enemies).padStart(3)} par=${String(s.particles).padStart(3)} pB=${String(s.playerBullets).padStart(3)} `
      + `eB=${String(s.enemyBullets).padStart(3)} pool(e/p/b)=${s.enemyPool}/${s.particlePool}/${s.bulletPool} `
      + `mods=${s.playerMods}(tmp${s.playerTempMods}) timers=${s.smTimers} temp=${s.smTempBuffs}${s.idle ? ' [idle]' : ''}`);
  }
  console.log('');

  if (!S.length) { bad('未采集到任何样本'); throw new Error('no samples'); }

  // 1. 未捕获异常
  const exc = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown');
  if (exc.length) bad(`运行期未捕获异常 ${exc.length} 个: ` + JSON.stringify(exc[0].params).slice(0, 200));
  else ok('运行期无未捕获异常');

  // 2. 被吞掉的绘制/更新错误
  const last = S[S.length - 1];
  if (last.drawErrs === 0 && last.updateErrs === 0) ok(`无被吞掉的 draw/update 错误（console.warn 0 次）`);
  else bad(`存在被吞掉的错误：draw err ${last.drawErrs} 次 / update err ${last.updateErrs} 次（长局黑屏的前兆）`);

  // 3/4. 堆曲线（排除 t=0 的冷启动样本）
  const pts = S.filter((s) => s.heapMB != null && s.t > 0);
  if (pts.length >= 3) {
    const n = pts.length;
    const sx = pts.reduce((a, b) => a + b.t, 0), sy = pts.reduce((a, b) => a + b.heapMB, 0);
    const sxy = pts.reduce((a, b) => a + b.t * b.heapMB, 0), sxx = pts.reduce((a, b) => a + b.t * b.t, 0);
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx) * 60000;
    const half = Math.floor(pts.length / 2);
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const early = avg(pts.slice(0, half).map((p) => p.heapMB));
    const late = avg(pts.slice(half).map((p) => p.heapMB));
    const drift = late - early;
    info(`堆斜率 ${slope.toFixed(2)} MB/min（阈值 ≤ ${MAX_SLOPE}）｜前段 ${early.toFixed(2)}MB → 后段 ${late.toFixed(2)}MB，漂移 ${drift.toFixed(2)}MB（阈值 ≤ ${MAX_DRIFT}）`);
    if (slope <= MAX_SLOPE) ok(`堆斜率受控：${slope.toFixed(2)} MB/min ≤ ${MAX_SLOPE}`);
    else bad(`堆线性增长：${slope.toFixed(2)} MB/min > ${MAX_SLOPE}（疑似泄漏）`);
    if (drift <= MAX_DRIFT) ok(`前后段堆漂移受控：${drift.toFixed(2)}MB ≤ ${MAX_DRIFT}`);
    else bad(`后半段堆显著抬升：+${drift.toFixed(2)}MB > ${MAX_DRIFT}`);
  } else {
    info('样本不足 3 个，跳过堆曲线断言（延长 --seconds）');
  }

  // 5. 实体/敌机峰值
  const peakEnt = Math.max(...S.map((s) => s.entities));
  const peakEnm = Math.max(...S.map((s) => s.enemies));
  if (peakEnt <= 800) ok(`峰值实体 ${peakEnt} ≤ 800`);
  else bad(`峰值实体失控：${peakEnt} > 800`);
  if (peakEnm <= 120) ok(`峰值敌机 ${peakEnm} ≤ 120`);
  else bad(`峰值敌机失控：${peakEnm} > 120`);

  // 分类上限的"爆发溢出"观测（上限在入队时检查、出队时不复查，突发注入可短时越过）
  const limEnm = last.limitEnemies;
  if (limEnm > 0) {
    const ratio = peakEnm / limEnm;
    info(`敌机上限 ${limEnm}，实测峰值 ${peakEnm}（${ratio.toFixed(2)}×）`);
    if (ratio > 1.5) bad(`敌机超出配置上限 ${ratio.toFixed(2)}×（>1.5×）：上限检查与 pendingAdd 落地之间存在窗口`);
    else ok(`敌机溢出幅度可接受（${ratio.toFixed(2)}× ≤ 1.5×）`);
  }

  // 6. 对象池
  const peakEP = Math.max(...S.map((s) => s.enemyPool));
  const peakPP = Math.max(...S.map((s) => s.particlePool));
  const peakBP = Math.max(...S.map((s) => s.bulletPool));
  if (peakEP >= 0 && peakEP <= 400) ok(`敌机池未扩张：${peakEP}`);
  else if (peakEP > 400) bad(`敌机池膨胀：${peakEP}`);
  if (peakPP >= 0 && peakPP <= 500) ok(`粒子池未扩张：${peakPP}`);
  else if (peakPP > 500) bad(`粒子池膨胀：${peakPP}`);
  if (peakBP >= 0 && peakBP <= 900) ok(`子弹池未扩张：${peakBP}`);
  else if (peakBP > 900) bad(`子弹池膨胀：${peakBP}`);

  // 7. 子弹上限
  const peakPB = Math.max(...S.map((s) => s.playerBullets));
  const peakEB = Math.max(...S.map((s) => s.enemyBullets));
  if (last.limitPlayerBullets > 0 && peakPB <= last.limitPlayerBullets) ok(`玩家子弹 ${peakPB} ≤ 上限 ${last.limitPlayerBullets}`);
  else if (last.limitPlayerBullets > 0) bad(`玩家子弹越界：${peakPB} > ${last.limitPlayerBullets}`);
  if (last.limitEnemyBullets > 0 && peakEB <= last.limitEnemyBullets) ok(`敌方子弹 ${peakEB} ≤ 上限 ${last.limitEnemyBullets}`);
  else if (last.limitEnemyBullets > 0) bad(`敌方子弹越界：${peakEB} > ${last.limitEnemyBullets}`);

  // 8. 临时 buff 收敛（BUG-1 泄漏探针）
  if (last.idle) {
    if (last.smTimers >= 0 && last.smTimers <= 2) ok(`idle ${IDLE_MS / 1000}s 后 _activeTimers 收敛：${last.smTimers}`);
    else if (last.smTimers > 2) bad(`_activeTimers 未收敛：${last.smTimers}（临时 buff 计时器泄漏）`);
    if (last.smTempBuffs >= 0 && last.smTempBuffs <= 2) ok(`idle 后 _tempBuffs 收敛：${last.smTempBuffs}`);
    else if (last.smTempBuffs > 2) bad(`_tempBuffs 未收敛：${last.smTempBuffs}（属性修正泄漏）`);
    const modsStable = S.filter((s) => s.idle).every((s) => s.playerTempMods === last.playerTempMods);
    if (modsStable) ok(`idle 期临时修正收敛：_tempId 修正恒为 ${last.playerTempMods}（永久修正 ${last.playerMods} 为合法成长）`);
    else bad(`idle 期临时修正未收敛：${S.filter((s) => s.idle).map((s) => s.playerTempMods).join('→')}`);
  } else {
    info('未进入 idle 冷却期，跳过 buff 收敛断言');
  }

  // 9. 帧率
  if (soak.medianFps >= MIN_FPS) ok(`soak 中位帧率 ${soak.medianFps} FPS（p5 ${soak.p5Fps}）`);
  else bad(`soak 中位帧率过低：${soak.medianFps} FPS < ${MIN_FPS}`);

  info(`注入敌机 ${soak.injected} 个，实际时长 ${soak.duration}ms，GC ${soak.gcAvailable ? '可用' : '不可用（堆断言按未回收口径，阈值应放宽）'}`);

  // ---------- 产物 ----------
  try {
    const dir = path.dirname(JSON_OUT);
    if (dir && dir !== '.') fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(JSON_OUT, JSON.stringify({
      url: URL_UNDER_TEST, seconds: SECONDS, cap: BATTLE_CAP,
      medianFps: soak.medianFps, p5Fps: soak.p5Fps, injected: soak.injected,
      thresholds: { maxSlope: MAX_SLOPE, maxDrift: MAX_DRIFT, minFps: MIN_FPS },
      samples: S, failures, failureDetails,
    }, null, 2));
    ok(`报告已写入 ${JSON_OUT}`);
  } catch (e) {
    bad('写入报告失败: ' + e.message);
  }
} catch (e) {
  bad('soak 脚本异常: ' + e.message);
} finally {
  try { cdp?.close(); } catch { /* ignore */ }
  try { child?.kill(); } catch { /* ignore */ }
  try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log(failures ? `\n${failures} soak failure(s)` : '\nSoak passed');
process.exit(failures ? 1 : 0);
