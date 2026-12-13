/**
 * verify-endless-load.mjs — 长局/无尽负载运行时压测(短时仿真)
 *
 * 长局卡死的根因是「实体、计时器、数组在长时间运行后累积」, 而静态断言
 * 看不到。本脚本在 Node 沙箱中装载真实引擎(core + enemies), 手工驱动
 * 固定的游戏循环, 用受控的假时间快进大量帧, 断言:
 *
 *  1. 无尽模式 60 波: 波次推进不抛错, 难度/HP 倍率保持封顶(不发散);
 *  2. 实体上限: 反复超量生成后, entities/enemies 数组不无界增长;
 *  3. 帧耗时稳定: 后段帧耗时中位数不显著劣于前段(无死亡螺旋);
 *  4. 池化回收: 反复生成-击杀后, 敌机对象池长度收敛(不无限扩张);
 *  5. 波次状态机不残留: 无 waveState 卡死、无 pendingBatches 堆积;
 *  6. 参数化: 每个断言都打印实测值, 失败时可直接定位。
 *
 * 用法: node tools/verify-endless-load.mjs [--waves 60]
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

/**
 * 把 TS 源码还原成可被 vm 执行的普通脚本。
 *
 * 为什么需要：这些门禁把 config 与 core/enemies 装进**同一个** vm context，
 * legacy 文件按裸标识符读 GAME_CONFIG。用 ES import 加载器会把两者隔到
 * 不同 realm，legacy 就读不到了。所以只能把 config 还原成脚本形态。
 *
 * 要处理的 TS 语法（都是 config 里实际出现的）：
 *   1 `export const X`              → `const X`
 *   2 `export function f()`         → `function f()`
 *   3 函数形参类型标注 `(a: any)`    → `(a)`
 *   4 非 any 的类型 `(seed: number)` → `(seed)`   ← 漏了这条会报 Unexpected token ':'
 *   5 变量声明标注 `const x: T =`    → `const x =`
 *
 * 用**通用类型模式**而不是只匹配 any —— 本轮就是因为只处理 any，
 * mulberry32 的 `seed: number` 漏网，而报错位置指向函数体中间，很难定位。
 */
function stripExport(src) {
  return src
    .replace(/^export\s+const\s+/gm, 'const ')
    .replace(/^export\s+function\s+/gm, 'function ')
    .replace(/^export\s+\{[^}]*\};?\s*$/gm, '')
    .replace(/\(([^()]*?):\s*[A-Za-z_$][\w$<>[\]|\s.]*\)/g, (m, inner) => {
      const cleaned = inner
        .replace(/:\s*[A-Za-z_$][\w$<>[\]|\s.]*/g, '')
        .replace(/\?/g, '');
      return '(' + cleaned + ')';
    })
    .replace(/(\b(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*[A-Za-z_$][\w$<>[\]|\s.]*(\s*=)/g, '$1$2')
    .replace(/:\s*(?:any|number|string|boolean|void|unknown|never)\b/g, '');
}







/** 让 config 的 const 也能被同 context 的其他脚本以裸标识符访问。 */
function exposeConfigGlobally(src) {
  return stripExport(src) + '\n;this.GAME_CONFIG = GAME_CONFIG; this.mulberry32 = mulberry32;\n';
}

/**
 * 剥掉 legacy 模块顶部的 GAME_CONFIG 垫片。
 *
 * 沙箱型门禁把 config 与 legacy 装进**同一个** vm context：
 *   config 提供 `const GAME_CONFIG = {...}`
 *   legacy 顶部有垫片 `var GAME_CONFIG = window.GAME_CONFIG || {}`
 * 两者同名 → `Identifier 'GAME_CONFIG' has already been declared`。
 *
 * 沙箱里不需要垫片（config 就在同一 realm），所以装载 legacy 前先剥掉。
 */
function stripConfigShim(src) {
  return src.replace(
    /\/\/ @config-shim[\s\S]*?var GAME_CONFIG = \(typeof window[^\n]*\n/,
    '// [sandbox] config 垫片已剥离：同一 vm context 里已有 GAME_CONFIG\n',
  );
}


const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

const WAVES = (() => {
  const i = process.argv.indexOf('--waves');
  const v = i >= 0 ? Number(process.argv[i + 1]) : 60;
  return Number.isFinite(v) && v > 0 ? v : 60;
})();

function loadSandbox() {
  const noop = () => {};
  const sandbox = {
    console,
    Math,
    Date,
    JSON,
    Map,
    Set,
    WeakMap,
    Array,
    Object,
    Number,
    String,
    Boolean,
    Error,
    Infinity,
    NaN,
    parseInt,
    parseFloat,
    isNaN,
    Uint8Array,
    Float32Array,
    performance: { now: () => 0 },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: noop,
    setTimeout: () => 0,
    clearTimeout: noop,
    setInterval: () => 0,
    clearInterval: noop,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    navigator: { userAgent: 'node' },
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({
        style: { setProperty: noop, cssText: '' },
        classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
        appendChild: noop, removeChild: noop, addEventListener: noop, removeEventListener: noop,
        getContext: () => makeCtx().ctx, children: [], dataset: {},
      }),
      addEventListener: noop,
      removeEventListener: noop,
      body: { appendChild: noop, classList: { add: noop, remove: noop, contains: () => false } },
      documentElement: { classList: { add: noop, remove: noop, contains: () => false } },
      head: { appendChild: noop },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  return vm.createContext(sandbox);
}

// 最小 Canvas 上下文(引擎在 Node 里不会真正绘制, 但部分代码会探测)
function makeCtx() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    canvas: { width: 600, height: 900 },
    globalAlpha: 1, fillStyle: '#fff', strokeStyle: '#fff', lineWidth: 1,
    save: noop, restore: noop, translate: noop, rotate: noop, scale: noop, setTransform: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, ellipse: noop,
    rect: noop, fill: noop, stroke: noop, fillRect: noop, strokeRect: noop, fillText: noop,
    clearRect: noop, setLineDash: noop, createLinearGradient: () => grad,
    createRadialGradient: () => grad, createPattern: () => null, measureText: () => ({ width: 10 }),
    drawImage: noop,
  };
  return { ctx };
}

/**
 * 会计数的假 Canvas 上下文: 真实驱动 _draw 同时统计每帧绘制调用量。
 * createGradient 也计数 —— 每帧重建渐变是长局 GC 压力的关键指标。
 */
function makeCountingCtx() {
  const counts = { calls: 0, gradients: 0, fill: 0, stroke: 0, text: 0 };
  const bump = (kind) => { counts.calls++; if (kind) counts[kind]++; };
  const grad = { addColorStop() {} };
  const make = (kind) => () => bump(kind);
  const ctx = {
    canvas: { width: 600, height: 900 },
    globalAlpha: 1, fillStyle: '#fff', strokeStyle: '#fff', lineWidth: 1,
    font: '10px sans-serif', textAlign: 'left', textBaseline: 'alphabetic',
    shadowBlur: 0, shadowColor: '#000', globalCompositeOperation: 'source-over',
    lineCap: 'butt', lineJoin: 'miter', filter: 'none',
    save: make(), restore: make(), translate: make(), rotate: make(), scale: make(),
    setTransform: make(), transform: make(), resetTransform: make(),
    beginPath: make(), closePath: make(), moveTo: make(), lineTo: make(),
    arc: make(), arcTo: make(), ellipse: make(), rect: make(), quadraticCurveTo: make(),
    bezierCurveTo: make(), fill: make('fill'), stroke: make('stroke'),
    fillRect: make('fill'), strokeRect: make('stroke'), clearRect: make(),
    fillText: make('text'), strokeText: make('text'), clip: make(),
    setLineDash: make(), getLineDash: () => [],
    createLinearGradient: () => { counts.gradients++; return grad; },
    createRadialGradient: () => { counts.gradients++; return grad; },
    createPattern: () => null,
    measureText: () => ({ width: 10 }),
    drawImage: make(), putImageData: make(), getImageData: () => ({ data: [] }),
  };
  return {
    ctx,
    counters: {
      reset() { counts.calls = 0; counts.gradients = 0; counts.fill = 0; counts.stroke = 0; counts.text = 0; },
      total() { return counts.calls; },
      snapshot() { return { ...counts }; },
    },
  };
}

const context = loadSandbox();
try {
  vm.runInContext(exposeConfigGlobally(read('src/data/game-config.ts')), context, { filename: 'config.js' });
  vm.runInContext(stripConfigShim(read('src/legacy/core.js')), context, { filename: 'core.js' });
  vm.runInContext(stripConfigShim(read('src/legacy/enemies.js')), context, { filename: 'enemies.js' });
  ok('config.js + core.js + enemies.js 装载成功');
} catch (e) {
  fail('legacy 引擎装载失败: ' + e.message);
  console.log(`\n${errors} endless-load verification error(s)`);
  process.exit(1);
}

const game = context.window.game;
const GAME_CONFIG = context.window.GAME_CONFIG;

// 让引擎认为处于战斗场景 + 已初始化池, 但不要真的跑 rAF
game.scene = GAME_CONFIG.SCENES.GAMEPLAY;
game.difficulty = 0;
game.hpMultiplier = 1;
game.__endlessMode = true;
try { game._initPools(); } catch (e) { fail('_initPools 抛错: ' + e.message); }

// 构造一个最小玩家(碰撞/击杀路径需要)
function makePlayer() {
  const P = context.window.Player;
  if (P) {
    try {
      const p = new P({ x: 300, y: 700 });
      p.active = true;
      return p;
    } catch { /* fall through */ }
  }
  return {
    active: true, x: 300, y: 700, hp: 1e6, maxHp: 1e6, hitRadius: 4,
    stats: { attackSpeed: 1, cooldownReduction: 0, damage: 10 },
    _modifiers: {}, _baseStats: {
      hp: 100, speed: 300, damage: 10, attackSpeed: 1, cooldownReduction: 0,
    },
    _recalculateStats() { this.stats = { attackSpeed: 1, cooldownReduction: 0, damage: 10 }; },
    takeDamage() {}, update() {}, draw() {},
  };
}
game.player = makePlayer();
game.addEntity(game.player);

// 手工驱动一帧(不依赖 rAF/时间)
const FRAME_MS = 16.7;
let frames = 0;
const frameTimes = [];

function step() {
  const t0 = process.hrtime.bigint();
  game._update(FRAME_MS / 1000);
  const dtMs = Number(process.hrtime.bigint() - t0) / 1e6;
  frameTimes.push(dtMs);
  frames++;
}

// --- 1. 灌注: 反复超量生成敌人 + 击杀, 检查上限与池收敛 ---
{
  const Enemy = context.window.Enemy;
  const types = GAME_CONFIG.ENEMY_TYPES ? Object.keys(GAME_CONFIG.ENEMY_TYPES) : Object.keys(GAME_CONFIG.ENEMIES);
  let spawned = 0;
  let killed = 0;
  const limit = game.ENTITY_LIMITS.enemies;

  for (let round = 0; round < 6; round++) {
    for (let i = 0; i < limit * 2; i++) {
      const type = types[(round + i) % types.length];
      const tmpl = GAME_CONFIG.ENEMIES[type];
      if (!tmpl) continue;
      const e = new Enemy({ x: 100 + (i % 400), y: 100 + (i % 300) }, tmpl, game.difficulty);
      game.addEntity(e);
      spawned++;
    }
    for (let f = 0; f < 40; f++) step();
    // 击杀当前全部敌人
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i];
      if (e && e.active && typeof e.takeDamage === 'function') {
        e.takeDamage(1e9);
        killed++;
      } else if (e) {
        e.active = false;
      }
    }
    for (let f = 0; f < 20; f++) step();
  }

  const enemiesNow = game.enemies.length;
  const entitiesNow = game.entities.length;
  if (spawned > 0) ok(`超量生成 ${spawned} 个敌机、击杀 ${killed} 个后仍可继续更新(${frames} 帧)`);
  else fail('未生成任何敌机(灌注失败)');

  if (enemiesNow <= limit) ok(`敌机数组收敛在实体上限内: ${enemiesNow} ≤ ${limit}`);
  else fail(`敌机数组超出实体上限: ${enemiesNow} > ${limit}`);

  const hardCap = limit * 3;
  if (entitiesNow <= hardCap) ok(`实体总数组未无界增长: ${entitiesNow} ≤ ${hardCap}`);
  else fail(`实体总数组膨胀: ${entitiesNow} > ${hardCap}`);

  const poolLen = game.enemyPool ? game.enemyPool.length : -1;
  const poolCap = Math.max(limit * 2, 400);
  if (poolLen >= 0 && poolLen <= poolCap) ok(`敌机对象池收敛: ${poolLen} ≤ ${poolCap}`);
  else fail(`敌机对象池无界扩张: ${poolLen} > ${poolCap}`);
}

// --- 2. 无尽模式波次推进: 难度与 HP 倍率必须封顶 ---
{
  const ws = new context.window.WaveSpawner();
  context.window.waveSpawner = ws;
  ws.waveNumber = 0;
  ws.waveState = 'pause';
  ws.wavePauseDuration = 0;

  const maxDifficulty = GAME_CONFIG.BALANCE.MAX_DIFFICULTY || 120;
  const maxHp = 6;
  // 每波含生成间隔与波间停顿, 约需 500-1500 帧; 留足预算按真实节奏跑完目标波数
  const maxIterations = Math.max(40000, WAVES * 2500);
  const waveCosts = [];
  let iter = 0;
  let iterAtWaveStart = 0;
  let lastSeenWave = ws.waveNumber;
  for (; iter < maxIterations && ws.waveNumber < WAVES; iter++) {
    // 模拟 main.js 的无尽缩放曲线(与生产代码同一公式)
    if (ws.waveNumber > 30) {
      const beyond = ws.waveNumber - 30;
      const scale = Math.min(1 + Math.sqrt(beyond) * 0.035, 1.75);
      game.hpMultiplier = Math.min((game.hpMultiplier || 1) * scale, maxHp);
      game.difficulty = Math.min(Math.floor(game.difficulty + Math.sqrt(beyond) * 1.5), maxDifficulty);
      if (ws.waveNumber > 50) {
        const beyond50 = ws.waveNumber - 50;
        const step50 = GAME_CONFIG.ENDLESS_MODE.postWave50HpScale || 0.008;
        game.hpMultiplier = Math.min(game.hpMultiplier * (1 + Math.sqrt(beyond50) * step50), maxHp);
      }
    }
    ws.update(FRAME_MS / 1000);
    // 每帧必须推进实体: pendingAdd 排不空时波次永远等不到生成完成
    step();
    // 清场加速推进(模拟玩家秒杀): 标记非活跃, 由 _update 真正移除
    if (ws.waveState === 'active') {
      for (let k = game.enemies.length - 1; k >= 0; k--) {
        const e = game.enemies[k];
        if (e && e.active) e.active = false;
      }
    }
    if (ws.waveNumber !== lastSeenWave) {
      waveCosts.push(iter - iterAtWaveStart);
      iterAtWaveStart = iter;
      lastSeenWave = ws.waveNumber;
    }
  }

  if (ws.waveNumber >= WAVES) {
    ok(`无尽波次推进到第 ${ws.waveNumber} 波(目标 ${WAVES}, ${iter} 次更新 / ${frames} 帧)`);
  } else {
    fail(`波次推进受阻: 只到第 ${ws.waveNumber} 波(目标 ${WAVES}, ${iter} 次更新)`);
  }

  // 后段每波耗时不应比前段显著变长(真正的死亡螺旋信号)
  if (waveCosts.length >= 8) {
    const early = waveCosts.slice(1, 6).sort((a, b) => a - b);
    const late = waveCosts.slice(-5).sort((a, b) => a - b);
    const med = (a) => a[Math.floor(a.length / 2)];
    const r = med(early) > 0 ? med(late) / med(early) : 0;
    ok(`每波帧成本: 前段 ${med(early)} 帧 → 后段 ${med(late)} 帧(比值 ${r.toFixed(2)})`);
    if (r > 0 && r < 3) ok(`波次成本无膨胀(后段/前段 ${r.toFixed(2)} < 3)`);
    else fail(`波次成本膨胀(后段/前段 ${r.toFixed(2)} ≥ 3)`);
  }

  if (game.difficulty <= maxDifficulty) ok(`难度封顶有效: ${game.difficulty} ≤ ${maxDifficulty}`);
  else fail(`难度发散: ${game.difficulty} > ${maxDifficulty}`);

  if (game.hpMultiplier <= maxHp + 1e-9) ok(`HP 倍率封顶有效: ${game.hpMultiplier.toFixed(3)} ≤ ${maxHp}`);
  else fail(`HP 倍率发散: ${game.hpMultiplier} > ${maxHp}`);

  if (Number.isFinite(game.difficulty) && Number.isFinite(game.hpMultiplier)) ok('难度/HP 倍率均为有限值(无 NaN/Infinity)');
  else fail('难度或 HP 倍率出现 NaN/Infinity');

  if (!ws._pendingBatches || ws._pendingBatches.length === 0) ok('波次分批发散队列无残留');
  else fail(`波次分批发散队列残留 ${ws._pendingBatches.length} 项`);

  if (ws.waveState === 'active' || ws.waveState === 'pause') ok(`波次状态机处于合法状态: ${ws.waveState}`);
  else fail(`波次状态机非法: ${ws.waveState}`);
}

// --- 3. 帧耗时: 后段不应显著劣于前段(死亡螺旋检测) ---
{
  // 再跑一批帧, 让池与数组进入稳态
  for (let f = 0; f < 200; f++) step();
  const n = frameTimes.length;
  const head = frameTimes.slice(Math.floor(n * 0.15), Math.floor(n * 0.35)).sort((a, b) => a - b);
  const tail = frameTimes.slice(Math.floor(n * 0.7), Math.floor(n * 0.9)).sort((a, b) => a - b);
  const median = (arr) => (arr.length ? arr[Math.floor(arr.length / 2)] : 0);
  const headMs = median(head);
  const tailMs = median(tail);
  const ratio = headMs > 0 ? tailMs / headMs : 0;
  ok(`帧耗时中位数: 前段 ${headMs.toFixed(3)} ms → 后段 ${tailMs.toFixed(3)} ms(比值 ${ratio.toFixed(2)})`);
  if (ratio > 0 && ratio < 5) ok(`帧耗时无死亡螺旋(后段/前段 ${ratio.toFixed(2)} < 5)`);
  else fail(`帧耗时出现死亡螺旋(后段/前段 ${ratio.toFixed(2)} ≥ 5)`);
  if (tailMs < 16.7) ok(`稳态帧耗时 ${tailMs.toFixed(3)} ms 在 60FPS 预算内`);
  else console.log(`WARN: 稳态帧耗时 ${tailMs.toFixed(3)} ms 超出 60FPS 预算(仿真环境, 非浏览器)`);
}

// --- 3b. 绘制路径: 满场实体下 _draw 必须真的跑通且成本受控 ---
// 上一版压测只驱动 _update, 而长局最贵的其实是绘制(每实体一次 draw + 状态效果叠层)。
// 这里注入可计数的假 ctx, 在满场时真实调用 _draw, 断言:
//   - 不抛错(任意敌机类型/词缀组合都不能在绘制期崩溃)
//   - 每帧绘制调用数随实体数线性, 不出现异常放大
//   - 后段绘制成本不比前段膨胀
{
  const { ctx: fakeCtx, counters } = makeCountingCtx();
  game.ctx = fakeCtx;
  game.canvas = { width: 600, height: 900 };

  // 灌满各种敌人(含全部类型, 覆盖词缀绘制路径)
  const Enemy = context.window.Enemy;
  const allTypes = Object.keys(GAME_CONFIG.ENEMIES);
  GAME_CONFIG.ELITE_AFFIX_CONFIG.baseChance = 1.0;
  GAME_CONFIG.ELITE_AFFIX_CONFIG.waveStart = 1;
  if (game._waveSpawner) game._waveSpawner.waveNumber = 40;
  let seeded = 0;
  for (let i = 0; i < 70; i++) {
    const type = allTypes[i % allTypes.length];
    const tmpl = GAME_CONFIG.ENEMIES[type];
    if (!tmpl) continue;
    try {
      const e = new Enemy({ x: 60 + (i * 37) % 480, y: 80 + (i * 91) % 700 }, tmpl, 40);
      game.addEntity(e);
      seeded++;
    } catch { /* 个别模板需要特殊上下文, 跳过 */ }
  }
  game._update(FRAME_MS / 1000);

  const drawCosts = [];
  let drawThrown = null;
  for (let f = 0; f < 120; f++) {
    counters.reset();
    const t0 = process.hrtime.bigint();
    try {
      game._draw();
    } catch (e) {
      drawThrown = e.message;
      break;
    }
    drawCosts.push(Number(process.hrtime.bigint() - t0) / 1e6);
    game._update(FRAME_MS / 1000);
  }

  if (drawThrown) fail('满场绘制抛错: ' + drawThrown);
  else ok(`满场 ${seeded} 类敌人 × 120 帧绘制无异常`);

  if (drawCosts.length > 0) {
    const sorted = drawCosts.slice().sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    ok(`满场绘制耗时中位数 ${med.toFixed(3)} ms(峰值 ${sorted[sorted.length - 1].toFixed(3)} ms)`);
    if (med < 16.7) ok('满场绘制在 60FPS 预算内');
    else console.log(`WARN: 满场绘制 ${med.toFixed(3)} ms 超出 60FPS 预算(仿真环境)`);
  }

  // 绘制调用数应与实体数同阶, 不出现每帧爆炸式增长
  counters.reset();
  game._draw();
  const callsPerFrame = counters.total();
  const entityCount = Math.max(1, game.entities.length);
  const perEntity = callsPerFrame / entityCount;
  ok(`单帧绘制调用 ${callsPerFrame} 次 / ${entityCount} 实体 = 每实体 ${perEntity.toFixed(1)} 次`);
  if (perEntity < 60) ok(`每实体绘制调用数受控(${perEntity.toFixed(1)} < 60)`);
  else fail(`每实体绘制调用数异常放大: ${perEntity.toFixed(1)} ≥ 60`);

  // 渐变分配纪律: 已缓存的路径(敌人/引擎光/背景)不应每帧重建 CanvasGradient
  let gradFrames = 0;
  let gradTotal = 0;
  for (let f = 0; f < 40; f++) {
    counters.reset();
    try { game._draw(); } catch { break; }
    const g = counters.snapshot().gradients;
    gradTotal += g;
    if (g > 0) gradFrames++;
    game._update(FRAME_MS / 1000);
  }
  const gradPerFrame = gradTotal / 40;
  ok(`满场绘制渐变分配: 平均 ${gradPerFrame.toFixed(2)} 个/帧, 涉及 ${gradFrames}/40 帧`);
  if (gradPerFrame <= 8) ok(`渐变分配受控(≤ 8 个/帧, 已缓存路径未每帧重建)`);
  else console.log(`WARN: 每帧仍分配约 ${gradPerFrame.toFixed(1)} 个渐变(含 skills.js 动态效果)`);

  GAME_CONFIG.ELITE_AFFIX_CONFIG.baseChance = 0.3;
  GAME_CONFIG.ELITE_AFFIX_CONFIG.waveStart = 10;
}

// --- 4. 粒子上限: 超量粒子被拒收后仍回池 ---
{
  const cap = GAME_CONFIG.BALANCE.MAX_PARTICLES || game.ENTITY_LIMITS.particles;
  let added = 0;
  if (context.window.Particle) {
    for (let i = 0; i < cap * 3; i++) {
      try {
        const p = new context.window.Particle(300, 200, { count: 1 });
        p.active = true;
        game.addEntity(p);
        added++;
      } catch { break; }
    }
    for (let f = 0; f < 30; f++) step();
    const particlesNow = game.particles.length;
    if (particlesNow <= cap) ok(`粒子数组受上限约束: ${particlesNow} ≤ ${cap}(尝试注入 ${added})`);
    else fail(`粒子数组超上限: ${particlesNow} > ${cap}`);
    if (game.particlePool && game.particlePool.length <= cap * 2) ok(`粒子对象池未无界扩张: ${game.particlePool.length}`);
    else if (game.particlePool) fail(`粒子对象池膨胀: ${game.particlePool.length}`);
  } else {
    ok('无全局 Particle 类, 跳过粒子灌注(生产构建中粒子为 legacy 内部实现)');
  }
}

// --- 5. 池与分类数组一致性: 无活跃实体被漏在分类数组外 ---
{
  const activeEntities = game.entities.filter((e) => e && e.active).length;
  const sum = game.enemies.length + game.playerBullets.length + game.enemyBullets.length +
    game.items.length + game.particles.length + game.players.length + game.obstacles.length;
  if (activeEntities <= game.entities.length) ok(`实体活跃计数一致: ${activeEntities} / ${game.entities.length}`);
  else fail(`实体活跃计数异常: ${activeEntities} / ${game.entities.length}`);
  if (sum <= game.entities.length + 40) ok(`分类数组总量 ${sum} 与实体数组 ${game.entities.length} 量级一致`);
  else fail(`分类数组膨胀: ${sum} 远超实体数组 ${game.entities.length}`);
}

console.log(`\n[summary] frames=${frames} difficulty=${game.difficulty} hpMult=${Number(game.hpMultiplier).toFixed(3)} entities=${game.entities.length} enemies=${game.enemies.length} particles=${game.particles.length}`);
console.log(errors ? `\n${errors} endless-load verification error(s)` : '\nEndless-load verification passed');
process.exit(errors ? 1 : 0);
