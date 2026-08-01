/**
 * BOSS 危险区域警示圈校验 (T7: 毒雾/虚空区域可见)
 * 断言:
 *   1. enemies.js 新增 _drawHazards(ctx) 方法,由 Enemy.draw 每帧调用
 *   2. _drawHazards 对 zone 危险区域绘制可见警示圈: 半透明填充 + 描边,
 *      使用 hz.x/hz.y/hz.radius,颜色取 hz.colors
 *   3. 警示圈持续整个 duration(非 _updateHazards 里 35% 概率的零星粒子)
 *   4. 描边随剩余时间变亮(hz.timer 驱动),提示区域即将结束
 *   5. 伤害 tick 逻辑不变: _updateHazards 仍保留 hz.tick>=250 与 playerTakeDamage
 * Usage: node tools/verify-hazard.mjs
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
function assert(cond, msg) { cond ? ok(msg) : fail(msg); }

const enemies = read('src/legacy/enemies.js');

// 通用工具: 括号平衡提取(与 verify-perf.mjs 一致)
const braceBody = (src, start) => {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
};
const defStart = (src, name) => {
  const re = new RegExp('(?:^|\\n)\\s*(?:function\\s+)?' + name + '\\s*\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return -1;
  return m.index + m[0].indexOf('{');
};

console.log('--- 1. _drawHazards(ctx) 方法存在且由 Enemy.draw 调用 ---');
const dzStart = defStart(enemies, '_drawHazards');
assert(dzStart !== -1, 'enemies.js 定义 _drawHazards(ctx) 方法');
if (dzStart !== -1) {
  const dzBody = braceBody(enemies, dzStart);
  // Enemy.draw 是文件内第一个 "  draw(ctx) {"
  const edStart = defStart(enemies, 'draw');
  const edBody = edStart === -1 ? '' : braceBody(enemies, edStart);
  assert(edStart !== -1 && edBody.includes('_drawHazards'),
    'Enemy.draw 每帧调用 _drawHazards(ctx)');

  console.log('--- 2. zone 区域绘制可见警示圈(描边 + 半透明填充) ---');
  assert(/hz\.kind\s*(?:===|!==)\s*'zone'/.test(dzBody), '_drawHazards 按 zone 分支处理毒雾/虚空区域');
  assert(/hz\.colors/.test(dzBody), '_drawHazards 使用 hz.colors 警示色');
  assert(/fillStyle/.test(dzBody) && /\.fill\(\)/.test(dzBody), '_drawHazards 半透明填充(填充圆)');
  assert(/globalAlpha/.test(dzBody), '_drawHazards 半透明填充(globalAlpha 控制透明度)');
  assert(/strokeStyle/.test(dzBody) && /\.stroke\(\)/.test(dzBody), '_drawHazards 描边圆(stroke)');
  assert(/arc\(\s*hz\.x\s*,\s*hz\.y\s*,\s*hz\.radius/.test(dzBody),
    '_drawHazards 以 hz.x/hz.y/hz.radius 绘制警示圈');

  console.log('--- 3. 警示圈持续整个 duration(非 35% 随机粒子) ---');
  assert(!/Math\.random/.test(dzBody), '_drawHazards 内无 Math.random(持续绘制,非概率粒子)');

  console.log('--- 4. 描边随剩余时间变亮(提示即将结束) ---');
  assert(/hz\.timer/.test(dzBody) && /1\s*-\s*remain/.test(dzBody),
    '_drawHazards 用 hz.timer 计算剩余占比,剩余越短描边越亮');
  assert(/total/.test(enemies.slice(defStart(enemies, '_voidZone'), defStart(enemies, '_voidZone') + 800)),
    '_voidZone 记录 total 总时长(供剩余时间占比计算)');
}

console.log('--- 5. 伤害 tick 逻辑不变 ---');
const uhStart = defStart(enemies, '_updateHazards');
assert(uhStart !== -1, '_updateHazards 方法仍存在');
if (uhStart !== -1) {
  const uhBody = braceBody(enemies, uhStart);
  assert(/hz\.tick\s*>=\s*250/.test(uhBody), '伤害 tick 频率仍为 250ms(hz.tick>=250)');
  assert(/playerTakeDamage\(hz\.damage,\s*'boss'\)/.test(uhBody),
    'zone 伤害仍走 playerTakeDamage(hz.damage, "boss")');
}

console.log(errors ? `\n${errors} hazard verification error(s)` : '\nHazard verification passed');
process.exit(errors ? 1 : 0);
