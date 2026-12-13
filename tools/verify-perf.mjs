/**
 * 性能静态断言校验 (W5-48)
 * 断言:
 *   1. core.js 无 indexOf 热路径 — 每个 `.indexOf(` 必须带 fallback 回退注释(允许回退路径)
 *   2. items.js 无每帧渐变创建 — 每个 createRadialGradient 必须走 _gradientCache 缓存守卫;且无 shadowBlur
 *   3. 全局无 window._pending* 残留
 *   4. 每帧 O(n) 全量扫描节流累加器存在 (Plan T15)
 *   5. 闪电链家族(chainDamage/_doChainLightning/_doRuneChain/_doChainLightningFromHit/
 *      _doStormFire/_doChainExplosion/_fireArc/重力拉扯)改用 _getNearbyInRadius 半径查询,
 *      函数体内无 game.enemies 全量扫描,_doRuneChain 无 hit.indexOf O(n²) (Plan T14)
 *   6. T16 分配优化:
 *      - enemies.js 17 处敌人渐变按类型缓存(_enemyGradientCache 守卫)
 *      - skills.js _fireConditional 有 trigger 预索引(_conditionalByTrigger),不再遍历全部 learnedSkills
 *      - skills.js update 无 .bind( 每帧绑定
 *      - main.js 无每帧 getElementById('pause-overlay')
 * Usage: node tools/verify-perf.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(root, p), 'utf8'); }
  catch { return ''; }
};

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

// --- 1. core.js indexOf 热路径 ---
{
  const src = read('src/legacy/core.js');
  const lines = src.split('\n');
  let hot = 0;
  lines.forEach((l, i) => {
    if (l.includes('.indexOf(') && !l.includes('// fallback:')) {
      fail(`core.js:${i + 1} indexOf 热路径缺少 fallback 注释: ${l.trim()}`);
      hot++;
    }
  });
  const total = lines.filter((l) => l.includes('.indexOf(')).length;
  if (hot === 0 && total > 0) ok(`core.js ${total} 处 indexOf 均带 fallback 回退注释`);
  if (total === 0) ok('core.js 无 indexOf 调用');
}

// --- 2. items.js 每帧渐变 / shadowBlur ---
{
  const src = read('src/engine/items.ts');
  // 2a. createRadialGradient 必须被 _gradientCache 缓存守卫包裹
  const grads = [...src.matchAll(/createRadialGradient\s*\(/g)];
  let unguarded = 0;
  for (const g of grads) {
    const before = src.slice(Math.max(0, g.index - 400), g.index);
    const after = src.slice(g.index, g.index + 400);
    const hasRead = /_gradientCache\.\w+\s*;/.test(before);   // var grad = _gradientCache.coin;
    const hasGuard = /if\s*\(!grad\)/.test(before);            // if (!grad) { ... createRadialGradient
    const hasWrite = /_gradientCache\.\w+\s*=\s*grad/.test(after); // _gradientCache.coin = grad;
    if (!(hasRead && hasGuard && hasWrite)) {
      fail(`items.js 每帧渐变未被 _gradientCache 缓存守卫 (字符 ${g.index}): read=${hasRead} guard=${hasGuard} write=${hasWrite}`);
      unguarded++;
    }
  }
  if (unguarded === 0) ok(`items.js ${grads.length} 处 createRadialGradient 均缓存(每帧不重建)`);
  // 2b. shadowBlur
  const blurs = src.match(/shadowBlur/g);
  if (blurs) fail(`items.js 存在 ${blurs.length} 处 shadowBlur`);
  else ok('items.js 无 shadowBlur');
}

// --- 3. core.js 半径感知网格查询 (Plan T13) ---
{
  const src = read('src/legacy/core.js');
  const m = src.match(/_getNearbyInRadius\s*\(\s*([^)]*)\)/);
  if (!m) {
    fail('core.js 未定义 _getNearbyInRadius(半径感知网格查询)');
  } else {
    const params = m[1];
    // 必须由调用方提供 out buffer(非共享 scratch,嵌套查询不互相覆盖)
    if (!/\bout\b/.test(params)) fail(`_getNearbyInRadius 签名缺少 out buffer 参数: (${params})`);
    else ok(`core.js _getNearbyInRadius 签名含 out 参数: (${params})`);
    // 精确半径必须用平方距离,无每帧 Math.sqrt
    if (!/radius\s*\*\s*radius|r2\b/.test(src.slice(m.index, m.index + 900))) fail('_getNearbyInRadius 缺少平方距离比较(radius*radius)');
    else ok('_getNearbyInRadius 使用平方距离比较(无每帧 Math.sqrt)');
  }
}

// --- 4. 无 window._pending* 全局 ---
{
  const walk = (dir, acc = []) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, acc);
      else if (/\.(js|ts)$/.test(e.name)) acc.push(p);
    }
    return acc;
  };
  const files = walk(path.join(root, 'src'));
  const re = /window\._pending|window\[['"]_pending/g;
  let found = 0;
  for (const f of files) {
    const lines = read(path.relative(root, f).replace(/\\/g, '/')).split('\n');
    lines.forEach((l, i) => {
      if (re.test(l)) { fail(`${path.basename(f)}:${i + 1} window._pending* 全局残留: ${l.trim()}`); found++; }
    });
  }
  if (found === 0) ok('无 window._pending* 全局残留');
}

// --- 5. 每帧 O(n) 全量扫描节流累加器 (Plan T15) ---
{
  const main = read('src/legacy/main.js');
  const enemies = read('src/legacy/enemies.js');
  // faction-effects.js 已迁到 src/engine/faction-effects.ts（v3.1.28）
  const fx = read('src/engine/faction-effects.ts');

  const checks = [
    {
      name: 'main.js 重力光环节流(每 0.1s,伤害按间隔缩放)',
      src: main, acc: '_gravAuraAcc', extra: /_gravDt\s*=\s*0\.1/
    },
    {
      name: 'main.js 无尽 regen/volatile 节流(每 1.0s)',
      src: main, acc: '_endlessFixAcc'
    },
    {
      name: 'main.js codex 发现扫描节流(每 0.25s)',
      src: main, acc: '_codexScanAcc', extra: /_codexAllDiscovered/
    },
    {
      name: 'enemies.js waveSpawner 活跃敌人计数节流(每 0.25s)',
      src: enemies, acc: '_activeCountAcc'
    },
    {
      name: 'faction-effects.js 冰霜减速光环节流(每 0.2s)',
      src: fx, acc: '_frostAuraAcc'
    },
    {
      name: 'faction-effects.js 时间减速光环节流(每 0.25s)',
      src: fx, acc: '_timeAuraAcc'
    },
    {
      name: 'faction-effects.js 迷雾节流(每 0.25s)',
      src: fx, acc: '_shroudAcc'
    }
  ];

  let throttleMiss = 0;
  for (const c of checks) {
    if (!c.src.includes(c.acc)) {
      fail(`${c.name}: 缺少累加器 ${c.acc}`);
      throttleMiss++;
      continue;
    }
    if (c.extra && !c.extra.test(c.src)) {
      fail(`${c.name}: 缺少配套标识/缩放 (${c.extra})`);
      throttleMiss++;
      continue;
    }
    ok(`${c.name} — 累加器 ${c.acc} 存在`);
  }
  if (throttleMiss === 0) ok('7 处每帧 O(n) 扫描均已节流');
}

// --- 6. 闪电链家族半径查询 (Plan T14) ---
// 断言: 闪电链家族的每次命中/每跳候选获取均改用 _getNearbyInRadius(网格半径查询),
//       且函数体内不再存在 game.enemies 全量扫描。
{
  const main = read('src/legacy/main.js');
  // bullets.js 已迁到 src/engine/bullets.ts（v3.1.20）
  const bullets = read('src/engine/bullets.ts');
  const skills = read('src/legacy/skills.js');
  const weapons = read('src/engine/weapons.ts');

  // 括号匹配: 从起始 '{' 提取到配对的 '}'
  const braceBody = (src, start) => {
    let depth = 0;
    for (let i = start; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
    }
    return '';
  };
  // 方法/函数定义定位: 行首(或缩进)后的 name(...) {
  const defStart = (src, name) => {
    const re = new RegExp('(?:^|\\n)\\s*(?:function\\s+)?' + name + '\\s*\\([^)]*\\)\\s*\\{');
    const m = re.exec(src);
    if (!m) return -1;
    return m.index + m[0].indexOf('{');
  };
  // 全量扫描模式: for(...) 迭代 game.enemies / enemies.length
  const fullScanRe = /for\s*\([^)]*(?:enemies\.length|of\s+game\.enemies)/;

  const fnChecks = [
    { name: 'main.js chainDamage', src: main, def: 'chainDamage' },
    { name: 'bullets.js _doChainLightning', src: bullets, def: '_doChainLightning' },
    { name: 'skills.js _doRuneChain', src: skills, def: '_doRuneChain', noIndexOf: true },
    { name: 'skills.js _doChainLightningFromHit', src: skills, def: '_doChainLightningFromHit' },
    { name: 'skills.js _doStormFire', src: skills, def: '_doStormFire' },
    { name: 'skills.js _doChainExplosion', src: skills, def: '_doChainExplosion' },
    { name: 'weapons.js _fireArc', src: weapons, def: '_fireArc' },
  ];

  for (const c of fnChecks) {
    const start = defStart(c.src, c.def);
    if (start === -1) { fail(`${c.name}: 未找到定义 ${c.def}`); continue; }
    const body = braceBody(c.src, start);
    if (!body.includes('_getNearbyInRadius')) {
      fail(`${c.name}: 未使用 _getNearbyInRadius(仍可能全量扫描)`);
      continue;
    }
    if (fullScanRe.test(body)) {
      fail(`${c.name}: 函数体内仍存在 game.enemies 全量扫描`);
      continue;
    }
    if (c.noIndexOf && body.includes('.indexOf(')) {
      fail(`${c.name}: 仍使用 hit.indexOf O(n²) 去重(应改为 visited Set/标记)`);
      continue;
    }
    ok(`${c.name} 使用 _getNearbyInRadius 半径查询`);
  }

  // 重力拉扯(applyDamageToEnemy 内联块): 断言改用半径查询
  const gAnchor = 'if (playerEntity.stats.pullRadius && playerEntity.stats.pullForce) {';
  const gIdx = main.indexOf(gAnchor);
  if (gIdx === -1) {
    fail('main.js 重力拉扯块未找到');
  } else {
    const gBody = braceBody(main, gIdx + gAnchor.indexOf('{'));
    if (!gBody.includes('_getNearbyInRadius')) fail('main.js 重力拉扯未使用 _getNearbyInRadius(仍全量扫描 game.enemies)');
    else ok('main.js 重力拉扯使用 _getNearbyInRadius 半径查询');
  }
}

// --- 7. T16 分配优化: 敌人渐变缓存 / 条件技能预索引 / 无每帧绑定与 getElementById ---
{
  const enemies = read('src/legacy/enemies.js');
  const skills = read('src/legacy/skills.js');
  const main = read('src/legacy/main.js');

  // 7a. enemies.js: 每处渐变创建必须被 _enemyGradientCache 缓存守卫包裹
  //     (未创建时用缓存槽位, 创建后写回缓存; 动态 alpha 走 addColorStop 覆盖)
  const gradRe = /create(Radial|Linear)Gradient\s*\(/g;
  let gradCount = 0;
  let gradUnguarded = 0;
  let m;
  while ((m = gradRe.exec(enemies)) !== null) {
    gradCount++;
    const before = enemies.slice(Math.max(0, m.index - 300), m.index);
    const after = enemies.slice(m.index, m.index + 300);
    const guarded = /if\s*\(!\w+\)/.test(before) && /_enemyGradientCache/.test(before);
    // 渐变对象必须写回 _enemyGradientCache
    const writesBack = /_enemyGradientCache\.\w+/.test(after) || /_enemyGradientCache\.\w+\s*\[/.test(after);
    if (!(guarded && writesBack)) {
      fail(`enemies.js 渐变未被 _enemyGradientCache 缓存守卫 (字符 ${m.index}): guarded=${guarded} writeBack=${writesBack}`);
      gradUnguarded++;
    }
  }
  if (gradUnguarded === 0) ok(`enemies.js ${gradCount} 处渐变均按类型缓存(_enemyGradientCache 守卫)`);

  // 7b. skills.js: _fireConditional 使用 trigger 预索引,不再遍历全部 learnedSkills
  const fcStart = skills.indexOf('  _fireConditional(trigger');
  if (fcStart === -1) {
    fail('skills.js 未找到 _fireConditional 定义');
  } else {
    const fcEnd = skills.indexOf('  _getConditionalSkillsByTrigger', fcStart);
    const fcBody = fcEnd === -1 ? skills.slice(fcStart, fcStart + 4000) : skills.slice(fcStart, fcEnd);
    if (fcBody.includes('learnedSkills.forEach')) {
      fail('skills.js _fireConditional 仍遍历全部 learnedSkills.forEach(应走 trigger 预索引)');
    } else if (fcBody.includes('.forEach(')) {
      fail('skills.js _fireConditional 存在 .forEach 遍历(应使用 for 循环)');
    } else {
      ok('skills.js _fireConditional 遍历 trigger 预索引列表');
    }
    if (!fcBody.includes('_getConditionalSkillsByTrigger')) fail('skills.js _fireConditional 未调用 _getConditionalSkillsByTrigger');
    else ok('skills.js _fireConditional 调用 _getConditionalSkillsByTrigger');
  }
  // 预索引存在性
  if (!skills.includes('_conditionalByTrigger')) fail('skills.js 缺少 _conditionalByTrigger 触发器预索引');
  else ok('skills.js 存在 _conditionalByTrigger 触发器预索引');
  // scratch 复用: 命中热路径不分配新数组
  if (!skills.includes('_condScratchByChance') || !skills.includes('_condScratchGuaranteed')) {
    fail('skills.js 缺少 _fireConditional scratch 数组复用(_condScratchByChance/_condScratchGuaranteed)');
  } else {
    ok('skills.js _fireConditional 复用 scratch 数组(不按命中分配)');
  }

  // 7c. skills.js update: 无每帧 .bind(
  const updStart = skills.indexOf('  update(dt) {');
  if (updStart === -1) {
    fail('skills.js 未找到 update(dt)');
  } else {
    const updEnd = skills.indexOf('\n  }', updStart + 12);
    const updBody = updEnd === -1 ? skills.slice(updStart, updStart + 2000) : skills.slice(updStart, updEnd);
    if (updBody.includes('.bind(')) fail('skills.js update(dt) 仍使用 .bind( 每帧分配');
    else ok('skills.js update(dt) 无 .bind( 每帧分配');
  }

  // 7d. main.js: 无每帧 getElementById('pause-overlay')(缓存引用,仅状态变化写 display)
  const updateIdx = main.indexOf('game._update = function(dt)');
  if (updateIdx === -1) {
    fail('main.js 未找到 game._update');
  } else {
    const updBody = main.slice(updateIdx, updateIdx + 60000);
    const getByIds = [...updBody.matchAll(/document\.getElementById\(['"]([^'"]+)['"]\)/g)];
    const overlayGets = getByIds.filter((g) => g[1] === 'pause-overlay');
    if (overlayGets.length > 0) {
      // 允许懒加载缓存初始化(仅在 _pauseOverlayEl 为 null 时执行一次)
      const initLine = main.slice(0, updateIdx + overlayGets[0].index + 200);
      const guardedInit = /_pauseOverlayEl\)\s*_pauseOverlayEl\s*=\s*document\.getElementById\('pause-overlay'\)/.test(updBody);
      if (overlayGets.length === 1 && guardedInit) {
        ok('main.js 暂停覆盖层元素仅懒加载初始化一次(非每帧查询)');
      } else {
        fail(`main.js game._update 内 getElementById('pause-overlay') ${overlayGets.length} 次且非缓存守卫(应每帧缓存引用)`);
      }
    } else {
      fail('main.js game._update 未找到暂停覆盖层处理(缺少 getElementById 或已重构)');
    }
    if (!updBody.includes('_pauseOverlayShown')) fail('main.js 缺少 _pauseOverlayShown 状态标志(应仅状态切换时写 display)');
    else ok('main.js 仅 _pauseOverlayShown 状态变化时写 style.display');
  }
}

console.log(errors ? `\n${errors} perf verification error(s)` : '\nPerf verification passed');
process.exit(errors ? 1 : 0);
