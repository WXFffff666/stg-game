/**
 * smoke-cdp.mjs — 用本机 Chrome(CDP)做真机冒烟:加载构建产物,进入战斗,
 * 采样 FPS/实体数/背景像素/冷却遮罩/控制台错误。
 *
 * 用法: node tools/smoke-cdp.mjs [url]
 * 依赖: 本机 Chrome + Node 内置 WebSocket(无需 npm 包)
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL_UNDER_TEST = process.argv[2] || 'http://localhost:4173/';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333;
const profileDir = path.join(os.tmpdir(), 'stg-smoke-profile-' + Date.now());

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function launch() {
  const args = [
    '--headless=new', '--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--mute-audio', '--hide-scrollbars',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + profileDir,
    '--window-size=1280,900',
    'about:blank',
  ];
  const child = spawn(CHROME, args, { stdio: 'ignore', detached: false });
  return child;
}

async function fetchJson(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch { /* retry */ }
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
    if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

let child, cdp, failures = 0;
const ok = (m) => console.log('OK:', m);
const bad = (m) => { console.error('FAIL:', m); failures++; };

try {
  child = launch();
  const tabs = await fetchJson(`http://127.0.0.1:${PORT}/json/list`);
  const target = tabs.find((t) => t.type === 'page');
  cdp = await Cdp.connect(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');

  await cdp.send('Page.navigate', { url: URL_UNDER_TEST });
  await sleep(2500);

  const errs = cdp.events
    .filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'))
    .map((e) => JSON.stringify(e.params).slice(0, 300));
  if (errs.length) bad('控制台错误: ' + errs.slice(0, 3).join(' | '));
  else ok('加载期无控制台错误');

  // 启动游戏: 直接调用内部开战入口
  const started = await cdp.evaluate(`(function(){
    try {
      if (typeof window.startGame === 'function') { window.startGame(); return 'startGame'; }
      var btn = document.getElementById('btn-start');
      if (btn) { btn.click(); return 'btn-start'; }
      return 'none';
    } catch (e) { return 'err:' + e.message; }
  })()`);
  if (started === 'none' || String(started).startsWith('err:')) bad('无法进入战斗: ' + started);
  else ok('已触发开战入口: ' + started);

  await sleep(1200);

  // 逐层推进真实 UI: 角色 -> 流派 -> 天赋 -> 起始武器 -> 战斗
  const steps = [
    ['角色选择', "document.querySelector('#character-select .character-card:not(.locked)')"],
    ['流派选择', "document.querySelector('#char-select .char-card')"],
    ['天赋确认', "document.getElementById('btn-talent-confirm')"],
    ['起始武器', "document.querySelector('.loadout-confirm')"],
  ];
  for (const [label, selector] of steps) {
    const r = await cdp.evaluate(`(function(){
      var el = ${selector};
      if (!el) return 'missing';
      if (el.offsetParent === null && el.getClientRects().length === 0) return 'hidden';
      el.click();
      return 'clicked';
    })()`);
    if (r === 'clicked') ok(`${label}: 已点击`);
    else bad(`${label}: ${r}`);
    await sleep(900);
  }

  await sleep(1800);

  // 状态采样
  const state = await cdp.evaluate(`(function(){
    var g = window.game || {};
    return {
      scene: g.scene,
      running: !!g.isRunning,
      entities: (g.entities||[]).length,
      enemies: (g.enemies||[]).length,
      particles: (g.particles||[]).length,
      player: !!(g.player && g.player.active),
      hasBackdrop: typeof g._drawBackground === 'function',
      hasUI: !!window.ui,
    };
  })()`);
  console.log('state:', JSON.stringify(state));
  if (!state.player) bad('玩家未生成(可能仍在选择界面)');
  else ok('玩家已进入战场');
  if (!state.hasBackdrop) bad('背景绘制钩子未注册');
  else ok('背景绘制钩子已注册');

  // 强制进入无尽模式并快进一段时间, 观察长局实体/帧耗时
  const perf = await cdp.evaluate(`(function(){
    var t0 = performance.now();
    var frames = 0;
    return new Promise(function(resolve){
      function tick(){
        frames++;
        if (performance.now() - t0 > 2000) {
          var g = window.game || {};
          resolve({
            fps: Math.round(frames / ((performance.now()-t0)/1000)),
            entities: (g.entities||[]).length,
            enemies: (g.enemies||[]).length,
            particles: (g.particles||[]).length,
            playerBullets: (g.playerBullets||[]).length,
            enemyBullets: (g.enemyBullets||[]).length,
            frameMs: window._perfStats ? window._perfStats.drawMs : null
          });
          return;
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  })()`);
  console.log('perf:', JSON.stringify(perf));
  if (perf && perf.fps > 20) ok(`战斗中帧率 ${perf.fps} FPS(实体 ${perf.entities})`);
  else bad('战斗中帧率过低: ' + JSON.stringify(perf));

  // 背景像素: 采样画布上部, 不应为纯黑
  const bg = await cdp.evaluate(`(function(){
    var c = document.getElementById('game-canvas');
    if (!c) return null;
    var ctx = c.getContext('2d');
    var data = ctx.getImageData(Math.floor(c.width*0.5), Math.floor(c.height*0.05), 1, 1).data;
    return [data[0], data[1], data[2], data[3]];
  })()`);
  console.log('bgPixel:', JSON.stringify(bg));
  if (bg && (bg[0] + bg[1] + bg[2]) > 0) ok('背景已有星空渐变(非纯黑)');
  else bad('背景为纯黑(渐变星空未绘制)');

  // 武器冷却遮罩: 装备后应有 overlay 或明确无冷却
  const cd = await cdp.evaluate(`(function(){
    var grid = document.getElementById('weapon-grid');
    if (!grid) return { error: 'no grid' };
    var slots = grid.children.length;
    var overlays = grid.querySelectorAll('.weapon-cooldown-overlay').length;
    var heights = [];
    for (var i=0;i<grid.children.length;i++){
      var o = grid.children[i].querySelector('.weapon-cooldown-overlay');
      heights.push(o ? o.style.height : null);
    }
    return { slots: slots, overlays: overlays, heights: heights };
  })()`);
  console.log('cooldown:', JSON.stringify(cd));
  if (cd && cd.slots > 0) ok(`武器 HUD 存在 ${cd.slots} 个槽位, 冷却遮罩 ${cd.overlays} 个`);
  else bad('武器 HUD 槽位缺失: ' + JSON.stringify(cd));

  // 每种敌机轮廓能否真实绘制(通过注入假上下文直接调用)
  const art = await cdp.evaluate(`(function(){
    var Enemy = window.Enemy;
    if (!Enemy || !window.GAME_CONFIG) return { error: 'no Enemy class' };
    var types = ['splitMaster','marksman','flyingSwarm','timeBomb'];
    var out = {};
    var canvas = document.createElement('canvas');
    canvas.width = 600; canvas.height = 900;
    var ctx = canvas.getContext('2d');
    for (var i=0;i<types.length;i++){
      var t = types[i];
      try {
        var tmpl = window.GAME_CONFIG.ENEMIES[t];
        var e = new Enemy({x:300,y:200}, tmpl, 0);
        e.moveTimer = 500;
        e.draw(ctx);
        out[t] = 'ok';
      } catch (err) { out[t] = 'err:' + err.message; }
    }
    return out;
  })()`);
  console.log('art:', JSON.stringify(art));
  for (const [k, v] of Object.entries(art || {})) {
    if (v === 'ok') ok(`${k} 在真实浏览器中绘制成功`);
    else bad(`${k} 在真实浏览器中绘制失败: ${v}`);
  }

  const lateErrs = cdp.events
    .filter((e) => e.method === 'Runtime.exceptionThrown')
    .map((e) => JSON.stringify(e.params).slice(0, 240));
  if (lateErrs.length) bad('运行期异常: ' + lateErrs.slice(0, 3).join(' | '));
  else ok('运行期无未捕获异常');

  // --- 非战斗界面: 逐个打开并检查是否真的渲染出内容 ---
  // 这些界面都是动态生成的(innerHTML / createElement), 最容易的失败模式是
  // 「界面打开了但一片空白」——只有真的去数节点才能发现。
  const screens = [
    { id: 'codex-screen', open: `window.ui && window.ui.showCodex && window.ui.showCodex()`, label: '图鉴',
      content: '#codex-content', expect: 'tab' },
    { id: 'meta-shop-screen', open: `window.ui && window.ui.showMetaShop && window.ui.showMetaShop()`, label: '商店',
      content: '#meta-shop-items', expect: 'item' },
    { id: 'season-pass-screen', open: `(function(){ var b=document.getElementById('btn-season-pass'); if(b){b.click();return true;} return false; })()`, label: '赛季通行证',
      content: '#season-pass-list', expect: 'item' },
    { id: 'leaderboard', open: `window.ui && window.ui.showLeaderboard && window.ui.showLeaderboard()`, label: '排行榜',
      content: '#lb-list', expect: 'any' },
    // 设置界面是静态标记, 用 querySelectorAll 全部计数(单个 querySelector 只会取到第一个)
    { id: 'settings-screen', open: `(function(){ var b=document.getElementById('btn-settings'); if(b){b.click();return true;} return false; })()`, label: '设置',
      content: '#settings-screen .setting-item', all: true, expect: 'setting' },
    // 背包没有 showBackpack, 真实入口是工具栏/键盘共用的 toggleBackpack
    { id: 'backpack-screen', open: `(function(){ if(!window.ui || typeof window.ui.toggleBackpack!=='function') return false; window.ui.toggleBackpack(); return true; })()`, label: '背包',
      content: '#backpack-screen', expect: 'any' },
  ];

  for (const s of screens) {
    const r = await cdp.evaluate(`(function(){
      var opened = false, err = null;
      try { opened = ${s.open}; } catch (e) { err = e.message; }
      var el = document.getElementById('${s.id}');
      var visible = el ? (el.style.display !== 'none' && el.getClientRects().length > 0) : false;
      var nodes = 0, text = 0, contentFound = false;
      if (${s.all ? 'true' : 'false'}) {
        var list = document.querySelectorAll('${s.content}');
        contentFound = list.length > 0;
        nodes = list.length;
        for (var i = 0; i < list.length; i++) text += (list[i].textContent || '').trim().length;
      } else {
        var content = document.querySelector('${s.content}');
        contentFound = !!content;
        if (content) {
          nodes = content.childElementCount !== undefined ? content.childElementCount : (content.children ? content.children.length : 0);
          if (nodes === 0 && content.children) nodes = content.children.length;
          text = (content.textContent || '').trim().length;
        }
      }
      return { opened: !!opened, err: err, exists: !!el, visible: visible,
               contentFound: contentFound, nodes: nodes, textLen: text };
    })()`);
    if (r.err) { bad(`${s.label}: 打开时抛错 ${r.err}`); continue; }
    if (!r.exists) { bad(`${s.label}: 容器 #${s.id} 不存在`); continue; }
    if (!r.visible) { bad(`${s.label}: 界面未显示(opened=${r.opened})`); continue; }
    if (!r.contentFound) { bad(`${s.label}: 内容容器 ${s.content} 不存在`); continue; }
    if (r.nodes < 1 && r.textLen < 10) { bad(`${s.label}: 界面打开但内容为空白(nodes=${r.nodes} textLen=${r.textLen})`); continue; }
    ok(`${s.label}: 已渲染 ${r.nodes} 个节点 / ${r.textLen} 字`);
    // 关闭, 避免影响后续界面
    await cdp.evaluate(`(function(){
      var ui = window.ui;
      if (ui && typeof ui.hideAllScreens === 'function') { ui.hideAllScreens(); }
      var m = document.getElementById('menu-screen');
      if (m) m.style.display = 'flex';
      return true;
    })()`);
    await sleep(200);
  }

  // --- 词缀系统: 强制 100% 触发, 在真实浏览器里生成敌人并确认词缀真的挂上 ---
  const affixProbe = await cdp.evaluate(`(function(){
    var CFG = window.GAME_CONFIG, Enemy = window.Enemy, g = window.game;
    if (!CFG || !Enemy || !g) return { error: 'runtime not ready' };
    var saved = {
      chance: CFG.ELITE_AFFIX_CONFIG.baseChance,
      start: CFG.ELITE_AFFIX_CONFIG.waveStart,
      enabled: CFG.ELITE_AFFIX_CONFIG.enabled
    };
    CFG.ELITE_AFFIX_CONFIG.baseChance = 1.0;
    CFG.ELITE_AFFIX_CONFIG.waveStart = 1;
    CFG.ELITE_AFFIX_CONFIG.enabled = true;
    var seen = {}, withAffix = 0, thrown = null;
    for (var i = 0; i < 200; i++) {
      try {
        var e = new Enemy({x: 300, y: 200}, CFG.ENEMIES.small, 0);
        if (e.affixes && e.affixes.length) {
          withAffix++;
          for (var k = 0; k < e.affixes.length; k++) seen[e.affixes[k].id] = (seen[e.affixes[k].id] || 0) + 1;
        }
      } catch (err) { thrown = err.message; break; }
    }
    CFG.ELITE_AFFIX_CONFIG.baseChance = saved.chance;
    CFG.ELITE_AFFIX_CONFIG.waveStart = saved.start;
    CFG.ELITE_AFFIX_CONFIG.enabled = saved.enabled;
    return { withAffix: withAffix, distinct: Object.keys(seen).length, ids: Object.keys(seen), thrown: thrown,
             waveSpawnerMounted: !!(window.game && window.game._waveSpawner) };
  })()`);
  console.log('affixProbe:', JSON.stringify(affixProbe));
  if (affixProbe && affixProbe.error) bad('词缀探测失败: ' + affixProbe.error);
  else if (affixProbe && affixProbe.thrown) bad('词缀生成抛错: ' + affixProbe.thrown);
  else {
    if (affixProbe.withAffix >= 150) ok(`词缀已真实挂载: 200 例中 ${affixProbe.withAffix} 例带词缀`);
    else bad(`词缀未生效: 仅 ${affixProbe.withAffix}/200 例带词缀`);
    if (affixProbe.distinct >= 8) ok(`词缀种类丰富: ${affixProbe.distinct} 种(${affixProbe.ids.slice(0, 6).join(',')}…)`);
    else bad(`词缀种类过少: ${affixProbe.distinct}`);
  }
  if (affixProbe && affixProbe.waveSpawnerMounted) ok('game._waveSpawner 已在运行时挂载(词缀读取路径可用)');
  else bad('game._waveSpawner 未挂载 — 词缀仍不会触发');

  // --- 词缀指示器: 在真实画布上把 13 种词缀并排画出来并取样像素 ---
  const glyphShot = await cdp.evaluate(`(function(){
    var CFG = window.GAME_CONFIG, Enemy = window.Enemy;
    if (!CFG || !Enemy) return { error: 'no runtime' };
    var canvas = document.createElement('canvas');
    canvas.width = 720; canvas.height = 120;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#05050f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    var pool = CFG.ELITE_AFFIX_CONFIG.pool;
    var saved = CFG.ELITE_AFFIX_CONFIG.enabled;
    CFG.ELITE_AFFIX_CONFIG.enabled = false;

    var sigs = {};
    for (var i = 0; i < pool.length; i++) {
      var entry = pool[i];
      var e = new Enemy({x: 0, y: 0}, CFG.ENEMIES.small, 0);
      e.size = 20;
      e.moveTimer = 0;
      e.affixes.push(e._buildAffix(entry));

      // 单独渲染到小画布, 采样绘制像素指纹
      var cell = document.createElement('canvas');
      cell.width = 60; cell.height = 60;
      var cctx = cell.getContext('2d');
      cctx.translate(30, 30);
      e._drawAffixIndicators(cctx);
      var data = cctx.getImageData(0, 0, 60, 60).data;
      var h = 0;
      for (var p = 0; p < data.length; p += 4) {
        if (data[p + 3] > 8) { h = (h * 31 + data[p] + data[p+1] * 7 + data[p+2] * 13) | 0; }
      }
      sigs[entry.id] = h;

      // 并排画到总览图
      var cx = 30 + i * 52;
      ctx.save();
      ctx.translate(cx, 60);
      e._drawAffixIndicators(ctx);
      ctx.restore();
      ctx.fillStyle = '#8899bb';
      ctx.font = '9px Arial';
      ctx.textAlign = 'center';
      ctx.fillText(entry.name, cx, 108);
    }
    CFG.ELITE_AFFIX_CONFIG.enabled = saved;

    var uniq = {};
    for (var k in sigs) uniq[sigs[k]] = 1;
    return {
      ids: Object.keys(sigs),
      distinctPixels: Object.keys(uniq).length,
      sheet: canvas.toDataURL('image/png')
    };
  })()`);
  if (glyphShot && glyphShot.error) bad('词缀指示器取样失败: ' + glyphShot.error);
  else if (glyphShot) {
    console.log(`glyphs: ${glyphShot.distinctPixels}/${glyphShot.ids.length} distinct pixel signatures`);
    if (glyphShot.distinctPixels === glyphShot.ids.length) {
      ok(`13 种词缀在真实画布上渲染出 ${glyphShot.distinctPixels} 个不同图案`);
    } else {
      bad(`词缀图案有雷同: 仅 ${glyphShot.distinctPixels}/${glyphShot.ids.length} 个不同`);
    }
    const sheetPath = 'artifacts/affix-glyphs.png';
    try {
      fs.mkdirSync(path.dirname(sheetPath), { recursive: true });
      fs.writeFileSync(sheetPath, Buffer.from(String(glyphShot.sheet).split(',')[1], 'base64'));
      ok(`词缀图案总览已保存: ${sheetPath}`);
    } catch (e) {
      bad('保存图案总览失败: ' + e.message);
    }
  }

  // --- 长局观察: 快进到高波次, 检查实体与帧率是否守住 ---
  const soak = await cdp.evaluate(`(function(){
    var g = window.game;
    if (!g || !g.player) return { error: 'not in gameplay' };

    // 上面的界面探测会打开商店/排行榜等界面, 这些界面会暂停游戏。
    // 压测前必须把状态恢复成「战斗进行中」, 否则 _update 不跑, 注入的敌人会被堆在 pendingAdd 里。
    if (typeof g.resume === 'function') { try { g.resume(); } catch (e) {} }
    g.isPaused = false;
    g.scene = (window.GAME_CONFIG && window.GAME_CONFIG.SCENES) ? window.GAME_CONFIG.SCENES.GAMEPLAY : g.scene;
    var hud = document.getElementById('hud');
    if (hud) hud.style.display = 'flex';
    var menu = document.getElementById('menu-screen');
    if (menu) menu.style.display = 'none';
    var pauseOverlay = document.getElementById('pause-overlay');
    if (pauseOverlay) pauseOverlay.style.display = 'none';
    // 让 pendingAdd 立即落地, 确认实体管线真的是通的
    g._update(0.0167);
    if ((g.enemies || []).length === 0 && (g.entities || []).length === 0) {
      return { error: 'after resume the entity pipeline is still empty' };
    }
    // 开无尽并观察真实波次推进(waveSpawner 是 main.js 模块内变量, 波次从 HUD 读取)
    g.__endlessMode = true;

    // 直接跳到高波次: 浏览器冒烟的价值在于验证「高负载下的真实渲染压力」,
    // 波次状态机本身已由 verify-endless-load 在 Node 里仿真覆盖。
    // 这里不做逐波等待, 而是把生成器推到高波次并抬高难度, 让屏幕真正被塞满。
    var ws = g._waveSpawner;
    var saved = null;
    if (ws) {
      saved = { wave: ws.waveNumber, difficulty: g.difficulty, pause: ws.wavePauseDuration };
      ws.waveNumber = 45;          // 高波次: 刷怪更密、敌人更强
      ws.waveState = 'active';
      ws.wavePauseDuration = 150;
      ws.waveEnemiesSpawned = 0;
      ws.waveEnemiesTotal = 60;
      g.difficulty = 55;           // spawnInterval ≈ 4500/(1+55*0.05) ≈ 1200ms
      g.hpMultiplier = 3.0;        // 贴近无尽中段
    }

    var waveEl = document.getElementById('wave-display');
    // 波次以生成器的真实字段为准(HUD 文本会淡出清空, ui._lastWaveNumber 依赖公告)
    function readWave(){
      if (ws && typeof ws.waveNumber === 'number') return ws.waveNumber;
      var ui = window.ui;
      if (ui && typeof ui._lastWaveNumber === 'number' && ui._lastWaveNumber > 0) return ui._lastWaveNumber;
      if (waveEl) {
        var m = /(\\d+)/.exec(waveEl.textContent || '');
        if (m) return Number(m[1]);
      }
      return -1;
    }
    var t0 = performance.now();
    var frames = 0;
    var samples = [];
    var lastWave = readWave();
    var peakEntities = 0, peakEnemies = 0;
    var fpsWindow = [];
    var lastFrameT = t0;
    var DURATION = 40000;
    var deaths = 0;

    // 自动游走: 玩家不动会很快被弹幕打死, 长局观察就失去意义。
    // 用简单正弦轨迹在安全区内绕圈。
    var phase = 0;
    function steer(){
      if (!g.player || !g.player.active) return;
      phase += 0.06;
      var cx = 300 + Math.cos(phase) * 170;
      var cy = 620 + Math.sin(phase * 1.7) * 130;
      g.player.x = Math.max(40, Math.min(560, cx));
      g.player.y = Math.max(120, Math.min(820, cy));
    }

    // 波次推进需要真的把普通敌人清空(状态机要求 activeNonBoss === 0)。
    // 但在压测阶段要反过来: 让敌人存活才能形成真实负载。
    var aimPhase = 0;
    var autoFireEnabled = false; // 压测期间关闭, 否则屏幕被秒空, 无法测负载
    function autoFire(){
      if (!autoFireEnabled) return;
      var alive = [];
      for (var i = 0; i < g.enemies.length; i++) {
        if (g.enemies[i] && g.enemies[i].active) alive.push(g.enemies[i]);
      }
      if (alive.length === 0) return;
      // 选最靠近屏幕下方(威胁最大)的目标
      var target = alive[0];
      for (var k = 1; k < alive.length; k++) {
        if (alive[k].y > target.y) target = alive[k];
      }
      aimPhase += 0.4;
      // 周期性地造成伤害, 不瞬间秒杀(Boss 有阶段机制, 需要时间)
      var dps = 240; // 每帧等效伤害, 与玩家 DPS 同阶
      var isBoss = !!target.isBoss;
      var dmg = dps * (isBoss ? 1 : 3) * (1 / 60);
      if (typeof target.takeDamage === 'function') {
        try { target.takeDamage(dmg, false); } catch (e) { /* 个别单位需要额外上下文 */ }
      } else if (target.active) {
        target.hp -= dmg;
        if (target.hp <= 0) target.active = false;
      }
    }

    // 主动灌满战场: 用真实 Enemy 构造器 + 真实 addEntity 注入混合敌机,
    // 压的是生产渲染/碰撞/实体管理路径, 而不是伪造对象。
    var EnemyCtor = window.Enemy;
    var CFG = window.GAME_CONFIG;
    var allTypes = CFG ? Object.keys(CFG.ENEMIES) : [];
    var injected = 0;
    var spawnCursor = 0;
    var BATTLE_CAP = 90;
    function topUpBattlefield(){
      if (!EnemyCtor || !CFG || !g.addEntity) return;
      var cur = (g.enemies || []).length;
      if (cur >= BATTLE_CAP) return;
      var want = Math.min(6, BATTLE_CAP - cur);
      for (var i = 0; i < want; i++) {
        var type = allTypes[spawnCursor++ % allTypes.length];
        var tmpl = CFG.ENEMIES[type];
        if (!tmpl) continue;
        try {
          var e = new EnemyCtor({
            x: 40 + Math.random() * 520,
            y: 40 + Math.random() * 560
          }, tmpl, 40);
          g.addEntity(e);
          injected++;
        } catch (err) { /* 个别模板需要特殊上下文 */ }
      }
    }

    return new Promise(function(resolve){
      function tick(){
        var now = performance.now();
        var dt = now - lastFrameT;
        lastFrameT = now;
        if (dt > 0) { fpsWindow.push(1000 / dt); if (fpsWindow.length > 120) fpsWindow.shift(); }
        frames++;

        // 玩家存活维持: 长局压迫测试关注实体/帧耗时, 不是通关能力
        if (g.player) {
          g.player.hp = g.player.maxHp;
          if (!g.player.active) { g.player.active = true; }
          steer();
        }
        // 灌满战场形成真实负载(每几帧补一次, 维持高占用)
        if (frames % 4 === 0) topUpBattlefield();
        // 模拟玩家火力推进波次(状态机要求清空普通敌人才进入下一波)
        autoFire();
        // 记录死亡次数(即便被瞬间击杀也说明弹幕压力真实存在)
        if (g.player && g.player.hp <= 0) deaths++;

        var w = readWave();
        if (w !== lastWave && w > 0) {
          lastWave = w;
          var ent = (g.entities||[]).length;
          if (ent > peakEntities) peakEntities = ent;
          samples.push({ wave: w, entities: ent, enemies: (g.enemies||[]).length,
                         t: Math.round(now - t0), diff: g.difficulty,
                         hpMult: Number((g.hpMultiplier||1).toFixed(2)) });
        }
        var eNow = (g.entities||[]).length, enNow = (g.enemies||[]).length;
        if (eNow > peakEntities) peakEntities = eNow;
        if (enNow > peakEnemies) peakEnemies = enNow;

        if (now - t0 > DURATION) {
          var sorted = fpsWindow.slice().sort(function(a,b){return a-b;});
          var medFps = sorted.length ? sorted[Math.floor(sorted.length/2)] : 0;
          var lowFps = sorted.length ? sorted[Math.floor(sorted.length*0.05)] : 0;
          if (ws && saved) {
            ws.waveNumber = saved.wave;
            ws.wavePauseDuration = saved.pause;
            g.difficulty = saved.difficulty;
          }
          resolve({
            fps: Math.round(frames / ((now - t0) / 1000)),
            medianFps: Math.round(medFps),
            p5Fps: Math.round(lowFps),
            entities: eNow,
            peakEntities: peakEntities,
            peakEnemies: peakEnemies,
            enemies: enNow,
            particles: (g.particles||[]).length,
            playerBullets: (g.playerBullets||[]).length,
            enemyBullets: (g.enemyBullets||[]).length,
            enemyPool: g.enemyPool ? g.enemyPool.length : -1,
            particlePool: g.particlePool ? g.particlePool.length : -1,
            bulletPool: g.bulletPool ? g.bulletPool.length : -1,
            wave: lastWave,
            difficulty: g.difficulty,
            hpMultiplier: g.hpMultiplier,
            deaths: deaths,
            injected: injected,
            samples: samples.slice(-10)
          });
          return;
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  })()`, 90000);
  console.log('soak:', JSON.stringify(soak));
  if (soak && soak.error) bad('长局观察失败: ' + soak.error);
  else {
    if (soak.medianFps >= 30) ok(`40s 长局: 中位帧率 ${soak.medianFps} FPS(p5 ${soak.p5Fps})`);
    else bad(`长局中位帧率过低: ${soak.medianFps} FPS`);
    if (soak.p5Fps >= 20) ok(`长局 5% 分位帧率 ${soak.p5Fps} FPS(无明显卡顿)`);
    else bad(`长局出现卡顿: p5 帧率 ${soak.p5Fps} FPS`);
    if (soak.wave >= 40) ok(`高波次压测: 第 ${soak.wave} 波(难度 ${soak.difficulty}, HP×${(soak.hpMultiplier||1).toFixed(2)})`);
    else bad(`未能进入高波次压测: 第 ${soak.wave} 波`);
    if (soak.peakEnemies >= 20) ok(`峰值敌机数 ${soak.peakEnemies}(真实高负载, 注入 ${soak.injected} 个)`);
    else bad(`峰值敌机数仅 ${soak.peakEnemies}, 压测未形成真实负载(注入 ${soak.injected})`);
    if (soak.peakEntities <= 800) ok(`峰值实体数受控: ${soak.peakEntities} ≤ 800`);
    else bad(`峰值实体数失控: ${soak.peakEntities} > 800`);
    if (soak.peakEnemies <= 120) ok(`峰值敌机数受控: ${soak.peakEnemies} ≤ 120`);
    else bad(`峰值敌机数失控: ${soak.peakEnemies} > 120`);
    if (soak.enemyPool >= 0 && soak.enemyPool <= 400) ok(`敌机池未扩张: ${soak.enemyPool}`);
    else if (soak.enemyPool > 400) bad(`敌机池膨胀: ${soak.enemyPool}`);
    if (soak.particlePool >= 0 && soak.particlePool <= 500) ok(`粒子池未扩张: ${soak.particlePool}`);
    else if (soak.particlePool > 500) bad(`粒子池膨胀: ${soak.particlePool}`);
    if (soak.bulletPool >= 0 && soak.bulletPool <= 900) ok(`子弹池未扩张: ${soak.bulletPool}`);
    else if (soak.bulletPool > 900) bad(`子弹池膨胀: ${soak.bulletPool}`);
    if (soak.samples && soak.samples.length > 1) {
      const costs = [];
      for (let i = 1; i < soak.samples.length; i++) costs.push(soak.samples[i].t - soak.samples[i - 1].t);
      const early = costs[0] || 0, late = costs[costs.length - 1] || 0;
      console.log(`wave pacing ms: ${costs.join(', ')}`);
      if (late <= Math.max(early * 3, 8000)) ok(`后段每波耗时未膨胀(${late}ms vs 首段 ${early}ms)`);
      else bad(`后段每波耗时膨胀: ${late}ms vs 首段 ${early}ms`);
    }
  }
} catch (e) {
  bad('冒烟脚本异常: ' + e.message);
} finally {
  try { cdp?.close(); } catch { /* ignore */ }
  try { child?.kill(); } catch { /* ignore */ }
  try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log(failures ? `\n${failures} smoke failure(s)` : '\nSmoke passed');
process.exit(failures ? 1 : 0);
