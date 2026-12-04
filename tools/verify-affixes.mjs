/**
 * verify-affixes.mjs — 精英词缀系统运行时验证
 *
 * 背景: 词缀系统长期「代码在、功能不在」—— 它读取 game._waveSpawner,
 * 而该字段从未被赋值, 所以从未触发。接线修好后必须验证它真的能用,
 * 且配置里的 weight 真的决定稀有度。
 *
 * 断言:
 *  1. 波次不足 / 关闭开关时不触发(边界);
 *  2. 精英波与 waveStart 之后的普通波都会触发, 精英波之外低于 waveStart 不触发;
 *  3. 抽取数量不超过 maxAffixes, 且不重复;
 *  4. 权重真实生效: 高权重词缀出现率显著高于低权重词缀(卡方式上界检查);
 *  5. 每个词缀的 effect 都真的改写了运行时字段;
 *  6. 对象池复用不残留词缀状态(同对象 setup 两次, 第二次无词缀时字段归零);
 *  7. 全部词缀跑若干帧 update 不抛错。
 *
 * 用法: node tools/verify-affixes.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

function makeSandbox() {
  const noop = () => {};
  const sandbox = {
    console, Math, Date, JSON, Map, Set, WeakMap, Array, Object, Number, String,
    Boolean, Error, Infinity, NaN, parseInt, parseFloat, isNaN,
    performance: { now: () => 0 },
    requestAnimationFrame: () => 0, cancelAnimationFrame: noop,
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    navigator: { userAgent: 'node' },
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({
        style: { setProperty: noop },
        classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
        appendChild: noop, removeChild: noop, addEventListener: noop, children: [], dataset: {},
      }),
      addEventListener: noop, removeEventListener: noop,
      body: { appendChild: noop, classList: { add: noop, remove: noop, contains: () => false } },
      documentElement: { classList: { add: noop, remove: noop } }, head: { appendChild: noop },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  return vm.createContext(sandbox);
}

const context = makeSandbox();
try {
  vm.runInContext(read('src/legacy/config.js'), context, { filename: 'config.js' });
  vm.runInContext(read('src/legacy/core.js'), context, { filename: 'core.js' });
  vm.runInContext(read('src/legacy/enemies.js'), context, { filename: 'enemies.js' });
  ok('config.js + core.js + enemies.js 装载成功');
} catch (e) {
  fail('引擎装载失败: ' + e.message);
  console.log(`\n${errors} affix verification error(s)`);
  process.exit(1);
}

const game = context.window.game;
const CFG = context.window.GAME_CONFIG;
const Enemy = context.window.Enemy;
const affixCfg = CFG.ELITE_AFFIX_CONFIG;

game.scene = CFG.SCENES.GAMEPLAY;
try { game._initPools(); } catch { /* 池非必需 */ }

// 波次生成器必须挂到 game._waveSpawner(词缀读取路径)
const setWave = (n) => {
  const ws = new context.window.WaveSpawner();
  context.window.waveSpawner = ws;
  game._waveSpawner = ws;
  ws.waveNumber = n;
  return ws;
};

const spawn = () => new Enemy({ x: 300, y: 200 }, CFG.ENEMIES.small, 0);

const baseChance = affixCfg.baseChance;
const baseWaveStart = affixCfg.waveStart;
const baseEliteOnly = affixCfg.eliteOnly;
const baseMax = affixCfg.maxAffixes;

try {
  // --- 1. 边界: 波次不足不触发 ---
  {
    setWave(1);
    affixCfg.baseChance = 1.0;
    affixCfg.waveStart = 10;
    affixCfg.eliteOnly = false;
    const e = spawn();
    if (e.affixes.length === 0) ok('第 1 波(waveStart 之前、非精英波)不触发词缀');
    else fail(`第 1 波不应触发词缀, 实际得到 ${e.affixes.map(a => a.id).join(',')}`);
  }

  // --- 2. 边界: 关闭开关不触发 ---
  {
    setWave(12);
    affixCfg.enabled = false;
    affixCfg.baseChance = 1.0;
    const e = spawn();
    if (e.affixes.length === 0) ok('enabled=false 时不触发词缀');
    else fail('enabled=false 仍然触发词缀');
    affixCfg.enabled = true;
  }

  // --- 3. 触发区间: waveStart 后普通波 + 精英波 ---
  {
    affixCfg.baseChance = 1.0;
    affixCfg.waveStart = 10;
    affixCfg.eliteOnly = false;
    setWave(12);
    const normal = spawn();
    setWave(15); // 精英波(5 的倍数且非 10 的倍数)
    const elite = spawn();
    if (normal.affixes.length > 0) ok(`第 12 波普通波触发词缀: ${normal.affixes.map(a => a.id).join(',')}`);
    else fail('第 12 波普通波(baseChance=1)未触发词缀');
    if (elite.affixes.length > 0) ok(`第 15 波精英波触发词缀: ${elite.affixes.map(a => a.id).join(',')}`);
    else fail('第 15 波精英波(baseChance=1)未触发词缀');
    // eliteOnly 时普通波不触发
    affixCfg.eliteOnly = true;
    setWave(12);
    const blocked = spawn();
    if (blocked.affixes.length === 0) ok('eliteOnly=true 时普通波不触发词缀');
    else fail('eliteOnly=true 时普通波仍触发词缀');
    affixCfg.eliteOnly = false;
  }

  // --- 4. 数量上限与去重 ---
  {
    affixCfg.baseChance = 1.0;
    affixCfg.maxAffixes = 2;
    setWave(12);
    let maxSeen = 0;
    let dupFound = false;
    for (let i = 0; i < 200; i++) {
      const e = spawn();
      maxSeen = Math.max(maxSeen, e.affixes.length);
      const ids = e.affixes.map(a => a.id);
      if (new Set(ids).size !== ids.length) dupFound = true;
    }
    if (maxSeen <= 2) ok(`词缀数量不超过 maxAffixes: 实测最多 ${maxSeen}`);
    else fail(`词缀数量超上限: ${maxSeen} > 2`);
    if (!dupFound) ok('同一敌人不重复获得相同词缀');
    else fail('出现重复词缀');
  }

  // --- 5. 权重真实生效 ---
  {
    affixCfg.baseChance = 1.0;
    affixCfg.maxAffixes = 1; // 单抽, 直接反映权重分布
    setWave(12);
    const counts = new Map();
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const e = spawn();
      for (const a of e.affixes) counts.set(a.id, (counts.get(a.id) || 0) + 1);
    }
    const weights = new Map(affixCfg.pool.map((p) => [p.id, p.weight || 1]));
    const totalWeight = [...weights.values()].reduce((a, b) => a + b, 0);

    const observed = [...counts.entries()].filter(([, c]) => c > 0);
    if (observed.length === 0) {
      fail('单抽 4000 次未得到任何词缀');
    } else {
      // 每个词缀的期望占比 vs 实测占比, 允许较宽的统计波动
      let worstId = null;
      let worstDelta = 0;
      for (const [id, w] of weights) {
        const expected = w / totalWeight;
        const actual = (counts.get(id) || 0) / N;
        const delta = Math.abs(actual - expected);
        if (delta > worstDelta) { worstDelta = delta; worstId = id; }
      }
      const tol = 0.03;
      ok(`权重分布: 最大偏差 ${(worstDelta * 100).toFixed(2)}pp (${worstId}), 容差 ${(tol * 100).toFixed(0)}pp`);
      if (worstDelta <= tol) ok('词缀抽取遵循配置 weight(非等概率)');
      else fail(`词缀抽取未按权重: ${worstId} 偏差 ${(worstDelta * 100).toFixed(1)}pp > ${(tol * 100).toFixed(0)}pp`);

      // 高权重必须显著多于最低权重
      const maxW = Math.max(...weights.values());
      const minW = Math.min(...weights.values());
      if (maxW > minW) {
        const highIds = [...weights.entries()].filter(([, w]) => w === maxW).map(([id]) => id);
        const lowIds = [...weights.entries()].filter(([, w]) => w === minW).map(([id]) => id);
        const avg = (ids) => ids.reduce((s, id) => s + (counts.get(id) || 0), 0) / ids.length;
        const hi = avg(highIds);
        const lo = avg(lowIds);
        if (lo > 0 && hi / lo > 1.4) ok(`高权重词缀出现率 ${hi.toFixed(0)} vs 低权重 ${lo.toFixed(0)}(×${(hi / lo).toFixed(2)})`);
        else fail(`高/低权重出现率无显著差异: ${hi.toFixed(0)} vs ${lo.toFixed(0)}`);
      }
    }
    affixCfg.maxAffixes = 2;
  }

  // --- 6. 每个词缀的 effect 都改写运行时字段 ---
  {
    // 前置: 关掉自动词缀, 保证被测敌人是"干净"的基线,
    // 否则 spawn() 可能已带上同名词缀, effect 再执行一次前后值相同会误判为无效。
    affixCfg.enabled = false;
    const missing = [];
    for (const entry of affixCfg.pool) {
      // 逐个强制构建, 绕开随机。effect 必须在「构建后立即调用」时才可比对前后值。
      const e = spawn();
      if (e.affixes.length !== 0) { fail(`基线敌人不应自带词缀(${entry.id} 检测时得到 ${e.affixes.length} 个)`); break; }
      const before = {
        fireRate: e.fireRate, speed: e.speed, maxHp: e.maxHp, size: e.size,
        shieldHp: e.shieldHp, hitRadius: e.hitRadius,
        _ghost: e._ghost, _volatile: e._volatile,
      };
      const affix = e._buildAffix(entry);
      if (!affix) { missing.push(entry.id + '(未构建)'); continue; }
      affix.effect();
      const changed =
        e.fireRate !== before.fireRate || e.speed !== before.speed ||
        e.maxHp !== before.maxHp || e.size !== before.size ||
        e.shieldHp !== before.shieldHp || e.hitRadius !== before.hitRadius ||
        e._ghost !== before._ghost || e._volatile !== before._volatile ||
        e._affixSplit === true || e._lifestealRate > 0 || e._teleportInterval > 0 ||
        e._reflectPercent > 0 || e._healInterval > 0 || e._auraRange > 0 || e._regenRate > 0;
      if (!changed) missing.push(entry.id + '(effect 未改字段)');
    }
    affixCfg.enabled = true;
    if (missing.length === 0) ok(`配置池中 ${affixCfg.pool.length} 个词缀的 effect 均改写了运行时字段`);
    else fail(`以下词缀 effect 无效: ${missing.join(', ')}`);
  }

  // --- 7. 池复用不残留 ---
  {
    affixCfg.baseChance = 1.0;
    affixCfg.waveStart = 1;
    setWave(12);
    const e = spawn();
    const pollutedWith = e.affixes.map((a) => a.id).join(',') || '(none)';
    if (e.affixes.length === 0) fail('池复用检测前置条件失败: 首次 setup 未获得词缀');
    // 以「不触发」条件复用同一对象: 关掉整个系统, 排除 waveStart/精英波分支的干扰
    affixCfg.enabled = false;
    e.setup({ x: 100, y: 100 }, CFG.ENEMIES.small, 0);
    affixCfg.enabled = true;
    const residual = [];
    for (const key of ['_volatile', '_ghost', '_affixSplit', '_lifestealRate', '_teleportInterval',
      '_reflectPercent', '_healInterval', '_healRange', '_healAmount', '_auraRange',
      '_auraDamageMult', '_auraFireMult', '_auraTimer', '_regenRate', '_volatileRadius', '_volatileDamage']) {
      if (e[key]) residual.push(key + '=' + e[key]);
    }
    if (e.affixes.length === 0 && residual.length === 0) {
      ok(`池复用不残留词缀(上一次为 ${pollutedWith})`);
    } else {
      fail(`池复用残留: affixes=${e.affixes.length}, fields=${residual.join(',')}`);
    }
  }

  // --- 8. 所有词缀跑 update 不抛错 ---
  {
    affixCfg.baseChance = 1.0;
    affixCfg.waveStart = 1;
    affixCfg.maxAffixes = 2;
    setWave(12);
    let thrown = null;
    for (let i = 0; i < 120 && !thrown; i++) {
      try {
        const e = spawn();
        for (let f = 0; f < 20; f++) e.update(0.0167);
      } catch (err) {
        thrown = err.message;
      }
    }
    if (!thrown) ok('带词缀敌人连续 update 120 例 × 20 帧无异常');
    else fail('带词缀敌人 update 抛错: ' + thrown);
  }
} finally {
  affixCfg.baseChance = baseChance;
  affixCfg.waveStart = baseWaveStart;
  affixCfg.eliteOnly = baseEliteOnly;
  affixCfg.maxAffixes = baseMax;
}

console.log(errors ? `\n${errors} affix verification error(s)` : '\nAffix verification passed');
process.exit(errors ? 1 : 0);
