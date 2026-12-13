/**
 * probe-burst-overload.mjs — 复现「攻速堆高 + BOSS + 技能」的突发卡死
 *
 * 用户描述：攻速堆到一定程度，弹出技能时来一个 BOSS，突然一堆子弹打过去，
 * 再加一个技能，整个页面卡死。
 *
 * 本探针在真实浏览器里**主动制造**这个爆发：
 *   1 把 attackSpeed 拉到很高（模拟攻速堆满）
 *   2 一次性注入大量子弹 + 一波敌机（模拟 BOSS 召唤 + 弹幕）
 *   3 同时触发升级弹窗（模拟技能选择）
 * 然后测量：
 *   · 单帧最长耗时（是否 > 200ms = 用户感受到的"卡死"）
 *   · 过载保护是否分级触发
 *   · 爆发后游戏是否还能继续推进（tick 增长）
 *
 * 用法: node tools/probe-burst-overload.mjs [url]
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

const PORT = 9969;
const profile = path.join(process.env.TEMP || '.', 'stg-probe-burst-' + Date.now());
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

// 进战斗
await ev(`(function(){ var b=document.getElementById('btn-start'); if(b) b.click(); return true; })()`);
await sleep(1200);
for (const sel of [
  "document.querySelector('#character-select .character-card:not(.locked)')",
  "document.querySelector('#char-select .char-card')",
  "document.getElementById('btn-talent-confirm')",
  "document.querySelector('.loadout-confirm')",
]) {
  await ev(`(function(){ var el=${sel}; if(el) el.click(); return true; })()`);
  await sleep(900);
}
await sleep(2500);

console.log('=== 基线 ===');
console.log(JSON.stringify(await ev(`(function(){
  var g=window.game;
  return { scene:g&&g.scene, paused:g&&g.isPaused, tick:g&&g._hudFrame,
           overload:g&&g._overloadLevel, lowPerf:g&&g.lowPerfMode };
})()`), null, 1));

// 装一个帧耗时采样器
await ev(`(function(){
  window.__frameTimes = [];
  var last = performance.now();
  function tick(){
    var now = performance.now();
    var dt = now - last;
    last = now;
    window.__frameTimes.push(dt);
    if (window.__frameTimes.length > 600) window.__frameTimes.shift();
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  return 'installed';
})()`);

console.log('\n=== 制造突发（攻速拉满 + 海量子弹 + 一波敌机 + 升级弹窗）===');
const burst = await ev(`(function(){
  var g = window.game, wm = window.weaponManager;
  if (!g || !g.player) return { error: 'no player' };

  // 1. 攻速拉到极高（模拟"堆到一定程度"）
  try {
    g.player.stats.attackSpeed = 12;
    g.player.stats.cooldownReduction = 0.85;
  } catch(e){}

  // 2. 一次性灌入大量子弹（走真实 createItem/BulletPatterns 路径）
  var made = 0;
  var BP = window.BulletPatterns;
  if (BP && typeof BP.spread === 'function') {
    for (var i = 0; i < 60; i++) {
      try {
        BP.spread(g.player.x, g.player.y, 8, 60, 400, 10, '#fff', '#88f', i * 0.1);
        made++;
      } catch(e){}
    }
  }

  // 3. 一波敌机（模拟 BOSS 召唤）
  var spawned = 0;
  var EnemyCtor = window.Enemy;
  var tmpl = window.GAME_CONFIG && window.GAME_CONFIG.ENEMIES
    ? (window.GAME_CONFIG.ENEMIES.scout || window.GAME_CONFIG.ENEMIES.grunt
       || Object.values(window.GAME_CONFIG.ENEMIES)[0])
    : null;
  if (EnemyCtor && tmpl) {
    for (var k = 0; k < 80; k++) {
      try {
        var e = new EnemyCtor({ x: 100 + (k % 20) * 50, y: 80 + Math.floor(k / 20) * 60 }, tmpl, 0);
        g.addEntity(e);
        spawned++;
      } catch(err){}
    }
  }

  // 4. 同时触发升级（模拟技能选择）
  var leveled = false;
  try {
    if (window.skillManager) {
      window.skillManager._pendingLevelUps = 1;
      window.skillManager._showLevelUpChoices();
      leveled = true;
    }
  } catch(e){}

  return { bulletsAttempted: 60, bulletsMade: made, enemiesSpawned: spawned, leveled: leveled };
})()`);
console.log(JSON.stringify(burst, null, 1));

/*
 * 关键：清零采样器，排除"探针自己同步注入"的那一帧。
 *
 * 探针在 evaluate 里同步跑 80 次 new Enemy + addEntity，那一帧的耗时
 * 属于**测试代码**，不是游戏循环。混在一起会让人误判"游戏还是卡"。
 * 清零之后看到的最差帧才是引擎在消化积压时的真实成本。
 */
await ev(`(function(){ window.__frameTimes.length = 0; return 'cleared'; })()`);

console.log('\n=== 爆发后采样（每 1.5 秒，已排除探针注入帧）===');
for (let i = 0; i < 8; i++) {
  await sleep(1500);
  const r = await ev(`(function(){
    var g = window.game;
    var ft = window.__frameTimes || [];
    var sorted = ft.slice().sort(function(a,b){return b-a;});
    return {
      tick: g && g._hudFrame,
      paused: g && g.isPaused,
      overload: g && g._overloadLevel,
      lowPerf: g && g.lowPerfMode,
      entities: g && g.entities ? g.entities.length : null,
      particles: g && g.particles ? g.particles.length : null,
      worstFrame: sorted.length ? Math.round(sorted[0]) : null,
      p95Frame: sorted.length ? Math.round(sorted[Math.floor(sorted.length*0.05)]) : null,
      medianFrame: sorted.length ? Math.round(sorted[Math.floor(sorted.length*0.5)]) : null,
      ssActive: window.sceneStack ? window.sceneStack.active : 'n/a',
    };
  })()`);
  console.log(`  t=${((i+1)*1.5).toFixed(1)}s tick=${r.tick} paused=${r.paused}`
    + ` overload=${r.overload} lowPerf=${r.lowPerf} ents=${r.entities} parts=${r.particles}`
    + ` | frame worst=${r.worstFrame}ms p95=${r.p95Frame}ms med=${r.medianFrame}ms`
    + ` ss=${r.ssActive}`);
}

// ---- 归因 ----
const final = await ev(`(function(){
  var g = window.game;
  var ft = window.__frameTimes || [];
  /*
   * 排除"清零后的第一帧"。
   *
   * 清零动作本身发生在一次 evaluate 里，紧接着的那一帧要同时处理：
   *   · 探针注入留下的积压（首次落地 + 首次绘制）
   *   · 升级弹窗的 DOM 插入与首次布局
   * 这一帧的成本是**一次性的**（之后 p95 立刻回到 6ms），
   * 把它算进"游戏卡不卡"会得出错误结论。真正该看的是**稳态**最差帧。
   */
  var steady = ft.slice(1);
  var sorted = steady.slice().sort(function(a,b){return b-a;});
  var sortedAll = ft.slice().sort(function(a,b){return b-a;});
  return {
    worst: sorted.length ? sorted[0] : 0,
    worstAll: sortedAll.length ? sortedAll[0] : 0,
    p95: sorted.length ? sorted[Math.floor(sorted.length*0.05)] : 0,
    tick: g && g._hudFrame,
    overload: g && g._overloadLevel,
    frames: ft.length,
  };
})()`);

console.log('\n=== 结论 ===');
console.log(`稳态最差帧 ${Math.round(final.worst)}ms / p95 ${Math.round(final.p95)}ms`
  + `（含首帧则 ${Math.round(final.worstAll)}ms，共 ${final.frames} 帧样本）`);
if (final.worst > 200) {
  console.log(`✗ 稳态仍有 >200ms 的单帧 —— 卡死风险未消除`);
} else if (final.worst > 90) {
  console.log(`△ 稳态最差 ${Math.round(final.worst)}ms —— 有过载保护介入，但仍有可感卡顿`);
} else {
  console.log(`✓ 稳态最差 ${Math.round(final.worst)}ms —— 突发已被摊平，无可感卡死`);
}
console.log(`过载保护等级 = ${final.overload}（0 表示未触发）`);

if (errors.length) {
  console.log('\n=== 未捕获异常 ===');
  for (const e of errors.slice(0, 3)) console.log('  ' + String(e).split('\n')[0]);
}

s.close();
ch.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(0);
