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

/**
 * 记录图元的假 Canvas 上下文: 把每次绘制调用记成字符串指纹,
 * 用来证明不同词缀真的画出了不同的形状(而不只是颜色不同)。
 */
function makeRecordingCtx() {
  const ops = [];
  const num = (v) => (typeof v === 'number' ? v.toFixed(2) : String(v));
  const rec = (name) => (...args) => ops.push(name + '(' + args.map(num).join(',') + ')');
  const ctx = {
    canvas: { width: 600, height: 900 },
    globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1,
    font: '10px Arial', textAlign: 'left',
    save: rec('save'), restore: rec('restore'),
    translate: rec('translate'), rotate: rec('rotate'), scale: rec('scale'),
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo: rec('moveTo'), lineTo: rec('lineTo'), arc: rec('arc'),
    ellipse: rec('ellipse'), rect: rec('rect'),
    fill() { ops.push('fill:' + ctx.fillStyle + '@' + num(ctx.globalAlpha)); },
    stroke() { ops.push('stroke:' + ctx.strokeStyle + '@' + num(ctx.globalAlpha)); },
    fillRect: rec('fillRect'), strokeRect: rec('strokeRect'),
    fillText: (t, x, y) => ops.push('fillText:' + t + '@' + num(x) + ',' + num(y)),
    setLineDash: rec('setLineDash'),
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  return { ctx, ops };
}

const context = makeSandbox();try {
  vm.runInContext(exposeConfigGlobally(read('src/data/game-config.ts')), context, { filename: 'config.js' });
  vm.runInContext(stripConfigShim(read('src/legacy/core.js')), context, { filename: 'core.js' });
  vm.runInContext(stripConfigShim(read('src/legacy/enemies.js')), context, { filename: 'enemies.js' });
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

  // --- 9. 词缀指示器: 语义形状真的不同, 且绘制期不分配渐变/不读系统时钟 ---
  {
    const src = stripConfigShim(read('src/legacy/enemies.js'));
    const start = src.indexOf('  _drawAffixIndicators(ctx) {');
    const open = src.indexOf('{', start);
    let depth = 0, end = -1;
    for (let i = open; start >= 0 && i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) { end = i + 1; break; }
    }
    if (start < 0 || end < 0) {
      fail('Enemy._drawAffixIndicators 无法提取');
    } else {
      const body = src.slice(start, end);
      // 9a. 不再是「所有词缀同一个圆点」
      if (!/ctx\.arc\(x, y, 3, 0, Math\.PI \* 2\)/.test(body)) ok('词缀指示器不再是单一圆点');
      else fail('词缀指示器仍是所有词缀共用的 3px 圆点');
      // 9b. 分形状绘制分支存在
      const branches = ['attack', 'guard', 'sustain', 'healGroup', 'drain', 'hazard', 'move', 'split', 'aura'];
      const missingBranches = branches.filter((b) => !new RegExp(`case '${b}':`).test(body));
      if (missingBranches.length === 0) ok(`词缀指示器覆盖 ${branches.length} 类语义分支`);
      else fail(`词缀指示器缺分支: ${missingBranches.join(',')}`);
      // 9c. 不读系统时钟(长局每帧 Date.now 是稳定开销), 用实体自身计时
      if (!/Date\.now\(\)/.test(body)) ok('词缀指示器不读系统时钟(使用 moveTimer)');
      else fail('词缀指示器仍每帧调用 Date.now()');
      // 9d. 纯矢量: 无渐变/粒子
      if (!/create(?:Radial|Linear)Gradient/.test(body) && !/ParticleSystem/.test(body)) {
        ok('词缀指示器为纯矢量(无渐变/粒子分配)');
      } else fail('词缀指示器引入渐变或粒子');
      // 9d-2. 不得硬重置 globalAlpha(会破坏后续 Boss 阶段光环的透明度)
      if (!/ctx\.globalAlpha = 1;/.test(body)) ok('词缀指示器不硬重置 globalAlpha(用 save/restore 隔离)');
      else fail('词缀指示器结尾硬重置 globalAlpha = 1, 会覆盖后续绘制透明度');
      if (/ctx\.save\(\)/.test(body) && /ctx\.restore\(\)/.test(body)) {
        ok('词缀指示器用 save/restore 隔离绘制状态');
      } else fail('词缀指示器缺少 save/restore 状态隔离');
      // 9d-3. 必须跟随实体透明度, 否则隐身敌人挂词缀会被标记暴露
      if (/baseAlpha/.test(body) && /this\.alpha/.test(body)) {
        ok('词缀指示器跟随实体透明度(隐身单位不被标记暴露)');
      } else fail('词缀指示器无视实体 alpha, 隐身敌人会被词缀图标暴露');
    }

    // 9e. 13 种词缀必须映射到形状, 且不同语义组的形状集合有效
    const mapStart = src.indexOf('var _AFFIX_GLYPH = {');
    const mapEnd = src.indexOf('};', mapStart);
    const mapSrc = mapStart >= 0 ? src.slice(mapStart, mapEnd) : '';
    const mapped = [...mapSrc.matchAll(/(\w+):\s*'(\w+)'/g)].map((m) => ({ id: m[1], glyph: m[2] }));
    const poolIds = affixCfg.pool.map((p) => p.id);
    const unmapped = poolIds.filter((id) => !mapped.some((m) => m.id === id));
    if (mapped.length > 0 && unmapped.length === 0) {
      ok(`配置池 ${poolIds.length} 种词缀全部映射到形状`);
    } else {
      fail(`未映射形状的词缀: ${unmapped.join(',') || '(映射表缺失)'}`);
    }
    const validGlyphs = new Set(['attack', 'guard', 'sustain', 'healGroup', 'drain', 'hazard', 'move', 'split', 'aura']);
    const badGlyph = mapped.filter((m) => !validGlyphs.has(m.glyph));
    if (badGlyph.length === 0) ok('形状映射值均在有效集合内');
    else fail(`非法形状值: ${badGlyph.map((m) => m.id + '=' + m.glyph).join(',')}`);

    // 9f. 语义分组合理: 回复类必须是可持续区分的一组, 防御是方框, 威胁是菱形
    const glyphOf = (id) => (mapped.find((m) => m.id === id) || {}).glyph;
    const semantics = [
      ['heal', 'healGroup'], ['regen', 'sustain'], ['lifesteal', 'drain'],
      ['shield', 'guard'], ['tank', 'guard'],
      ['volatile', 'hazard'], ['reflect', 'hazard'],
      ['teleport', 'move'], ['ghost', 'move'],
    ];
    const wrong = semantics.filter(([id, want]) => glyphOf(id) !== want);
    if (wrong.length === 0) {
      ok('词缀形状与威胁语义一致(自身回血/群体治愈/吸血三形区分, 防御=方框, 威胁=菱形, 位移=双弧)');
    } else {
      fail(`形状与语义不符: ${wrong.map(([id, want]) => `${id} 应为 ${want} 实为 ${glyphOf(id)}`).join(', ')}`);
    }
  }

  // --- 10. 运行时: 每种词缀绘制出的形状指纹互不相同 ---
  // 关键: 必须排除名称文字。上一版只比较完整图元串, 名称不同就能"通过",
  // 结果 heal 与 regen 形状+颜色全同却被判为可区分。
  {
    const { ctx: fakeCtx, ops } = makeRecordingCtx();
    const shapeSeen = new Map();
    const fullSeen = new Map();
    let drawThrown = null;
    for (const entry of affixCfg.pool) {
      affixCfg.enabled = false;
      const e = spawn();
      const affix = e._buildAffix(entry);
      e.affixes.push(affix);
      e.size = 20; // 让名称文本也参与绘制(构成本次要排除的干扰)
      e.moveTimer = 0;
      ops.length = 0;
      try {
        e._drawAffixIndicators(fakeCtx);
      } catch (err) {
        drawThrown = `${entry.id}: ${err.message}`;
        break;
      }
      const full = ops.join('|');
      const shapeOnly = ops.filter((op) => !op.startsWith('fillText:')).join('|');

      if (fullSeen.has(full)) fail(`词缀 ${entry.id} 与 ${fullSeen.get(full)} 完整指纹相同`);
      else fullSeen.set(full, entry.id);

      // 这是真正的可辨识度判据: 去掉名称后仍然必须唯一
      if (shapeSeen.has(shapeOnly)) {
        fail(`词缀 ${entry.id} 与 ${shapeSeen.get(shapeOnly)} 形状+颜色完全相同(仅靠名字区分, 弹幕里看不清)`);
      } else {
        shapeSeen.set(shapeOnly, entry.id);
      }
    }
    affixCfg.enabled = true;
    if (drawThrown) fail('词缀指示器绘制抛错: ' + drawThrown);
    else if (shapeSeen.size === affixCfg.pool.length) {
      ok(`${affixCfg.pool.length} 种词缀仅凭形状+颜色即可区分(排除名称文字)`);
    }
  }
} finally {
  affixCfg.baseChance = baseChance;
  affixCfg.waveStart = baseWaveStart;
  affixCfg.eliteOnly = baseEliteOnly;
  affixCfg.maxAffixes = baseMax;
}

console.log(errors ? `\n${errors} affix verification error(s)` : '\nAffix verification passed');
process.exit(errors ? 1 : 0);
