/**
 * verify-render.mjs — 新架构渲染器与渐变分配校验 (T40)
 *
 * 断言:
 *  1. src/core/Renderer.ts 含 GradientCache 类与 drawLayered() 分层绘制;
 *  2. 渐变分配纪律:
 *     - items.js: 0 处 createRadialGradient(已迁移/无每帧渐变);
 *     - enemies.js: 每处 createRadialGradient 均被 _enemyGradientCache 守卫包裹
 *       (读缓存 + if(!x) 守卫 + 写回缓存, 参照 verify-perf.mjs 7a);
 *     - skills.js: 每处 createRadialGradient 均在实体 draw 回调内
 *       (随实体动态位置/alpha 的绘制效果, 无全局每帧渐变创建)。
 *
 * 用法: node tools/verify-render.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(root, p), 'utf8'); }
  catch { return ''; }
};

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

// --- 1. Renderer.ts ---
{
  const src = read('src/core/Renderer.ts');
  if (!src) {
    fail('src/core/Renderer.ts 不存在');
  } else {
    if (/class\s+GradientCache/.test(src)) ok('Renderer.ts 含 GradientCache 类');
    else fail('Renderer.ts 缺少 class GradientCache');
    if (/drawLayered\s*<T\s+extends\s+LayeredEntity>/.test(src)) ok('Renderer.ts 含 drawLayered 分层绘制(泛型分桶)');
    else fail('Renderer.ts 缺少 drawLayered 定义');
  }
}

// --- 2. items.js 无每帧渐变 ---
{
  const src = read('src/legacy/items.js');
  const n = (src.match(/createRadialGradient\s*\(/g) || []).length;
  if (n === 0) ok('items.js 无 createRadialGradient(无每帧渐变创建)');
  else fail(`items.js 存在 ${n} 处 createRadialGradient(应已迁移至缓存/移除)`);
}

// --- 3. enemies.js 渐变缓存守卫 ---
{
  const src = read('src/legacy/enemies.js');
  const gradRe = /createRadialGradient\s*\(/g;
  let m;
  let total = 0;
  let unguarded = 0;
  while ((m = gradRe.exec(src)) !== null) {
    total++;
    const before = src.slice(Math.max(0, m.index - 350), m.index);
    const after = src.slice(m.index, m.index + 350);
    const guarded = /if\s*\(!\w+\)/.test(before) && /_enemyGradientCache/.test(before);
    const writesBack = /_enemyGradientCache\.\w+/.test(after);
    if (!(guarded && writesBack)) {
      fail(`enemies.js 渐变未被 _enemyGradientCache 守卫 (字符 ${m.index}): guarded=${guarded} writeBack=${writesBack}`);
      unguarded++;
    }
  }
  if (total > 0 && unguarded === 0) ok(`enemies.js ${total} 处 createRadialGradient 均被 _enemyGradientCache 缓存守卫包裹`);
  if (total === 0) ok('enemies.js 无 createRadialGradient');
  if (unguarded > 0) fail(`enemies.js ${unguarded}/${total} 处渐变未缓存`);
}

// --- 4. skills.js 渐变均在实体 draw 回调内 ---
{
  const src = read('src/legacy/skills.js');
  const gradRe = /createRadialGradient\s*\(/g;
  let m;
  let total = 0;
  let outside = 0;
  const DRAW_MARK = /draw\s*:\s*function|function\s+draw|draw\s*=\s*function|\.draw\s*=|draw\s*\(\s*ctx\s*\)/;
  while ((m = gradRe.exec(src)) !== null) {
    total++;
    const before = src.slice(Math.max(0, m.index - 4000), m.index);
    if (!DRAW_MARK.test(before)) {
      fail(`skills.js 渐变 @${m.index} 不在实体 draw 回调内(疑似全局每帧创建)`);
      outside++;
    }
  }
  if (total > 0 && outside === 0) ok(`skills.js ${total} 处 createRadialGradient 均在实体 draw 回调内(动态效果, 非全局每帧)`);
  if (total === 0) ok('skills.js 无 createRadialGradient');
  if (outside > 0) fail(`skills.js ${outside}/${total} 处渐变在 draw 回调外`);
}

// --- 5. Enemy silhouette pass: high-threat units use dedicated vector art ---
{
  const src = read('src/legacy/enemies.js');
  const enemies = [
    ['guardian', '_drawGuardian'], ['summoner', '_drawSummoner'],
    ['titan', '_drawTitan'], ['colossus', '_drawColossus'],
    ['fortress', '_drawFortress'], ['hive', '_drawHive'],
    ['boss_tank', '_drawBossTank'], ['boss_void', '_drawBossVoid'],
    ['boss_steelColossus', '_drawBossSteelColossus'],
    ['boss_shadowAssassin', '_drawBossShadowAssassin'],
    ['boss_elementLord', '_drawBossElementLord'],
    ['boss_hiveMother', '_drawBossHiveMother'], ['boss_timeLord', '_drawBossTimeLord'],
  ];
  for (const [type, draw] of enemies) {
    if (src.includes(`case '${type}':`) && src.includes(`${draw}(ctx, color)`)) ok(`${type} 使用专属敌机轮廓 ${draw}`);
    else fail(`${type} 缺少专属敌机轮廓 ${draw}`);
  }
  if (!/ParticleSystem\.(?:spawn|explosion)\(/.test(src.slice(src.indexOf('_drawGuardian(ctx, color) {'), src.indexOf('_drawTurret(ctx, color) {')))) {
    ok('新增敌机轮廓不创建额外粒子效果');
  } else fail('新增敌机轮廓包含高频粒子创建');
}

// --- 6. Scene background must be drawn after clear and before entities ---
{
  const core = read('src/legacy/core.js');
  const main = read('src/legacy/main.js');
  const clearAt = core.indexOf("ctx.fillStyle = '#000'");
  const bgAt = core.indexOf('this._drawBackground(ctx)', clearAt);
  const entityAt = core.indexOf('// 按图层绘制实体', clearAt);
  if (clearAt >= 0 && bgAt > clearAt && entityAt > bgAt && main.includes('game._drawBackground = drawBackground;') && !/drawBackground\(game\.ctx\);\s*originalDraw\(\)/.test(main)) {
    ok('场景背景在清屏后、实体前绘制，不会被逐帧清屏覆盖');
  } else fail('场景背景绘制顺序错误或仍在实体绘制前被清屏覆盖');
}

console.log(errors ? `\n${errors} render verification error(s)` : '\nRender verification passed');
process.exit(errors ? 1 : 0);
