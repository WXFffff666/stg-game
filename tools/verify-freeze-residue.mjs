/**
 * verify-freeze-residue.mjs — 冻结缺陷静态回归断言(TDD 红阶段)
 *
 * 断言(当前缺陷代码应全部 FAIL/RED):
 *  1. src/engine/perf-ext.ts patchBulletRecycle 驱逐路径:
 *     - while 循环体内不得裸调 ._deactivate()(当前为
 *       `while (...) { const old = playerBullets[0]; old._deactivate(); }`
 *       死循环模式: deactivate 只归还池、不收缩 playerBullets 数组 → 无限驱逐);
 *     - 应包含同步数组收缩(_uncategorizeEntity);
 *     - 驱逐数应带 + 1(length - lim + 1, 保证至少驱逐 1 颗)。
 *  2. src/engine/particles.ts implosion 自定义更新(_phase === 0 分支):
 *     - 螺旋向内分支必须包含 this.life -=(当前缺 → 粒子永不死亡/泄漏)。
 *  3. src/legacy/skills.js _doBlackHole/_doSingularity/_doAbyssGate/
 *     _doShockwave/_doMagneticField:
 *     - 函数体内 game.removeEntity(this) 之前(同函数体更早位置)必须有
 *       this.active = false(当前缺 → 已移除实体仍留 active 引用)。
 *  4. src/legacy/enemies.js setup(opts, template, difficulty):
 *     - 函数体必须含 delete this._gravityWell(当前缺 → 池化复用残留引力井)。
 *
 * 用法: node tools/verify-freeze-residue.mjs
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

// 括号匹配: 从起始 '{' 提取到配对的 '}'
function braceBody(src, start) {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
}
// 方法/函数定义定位: 行首(或缩进)后的 name(...) {
function defStart(src, name) {
  const re = new RegExp('(?:^|\\n)\\s*(?:function\\s+)?' + name + '\\s*\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return -1;
  return m.index + m[0].indexOf('{');
}

// --- 1. perf-ext.ts patchBulletRecycle 驱逐路径 ---
{
  const src = read('src/engine/perf-ext.ts');
  const anchor = /function\s+patchBulletRecycle\s*\([^)]*\)[^\{]*\{/;
  const m = anchor.exec(src);
  if (!m) {
    fail('src/engine/perf-ext.ts 未找到 patchBulletRecycle 定义');
  } else {
    const body = braceBody(src, m.index + m[0].indexOf('{'));
    // 1a. while 循环体内不得裸调 ._deactivate()(死循环驱逐模式)
    const wStart = body.indexOf('while (');
    if (wStart === -1) {
      ok('patchBulletRecycle 驱逐路径已非 while 循环(不构成死循环驱逐)');
    } else {
      const wBrace = body.indexOf('{', wStart);
      const whileBody = braceBody(body, wBrace);
      if (/\._deactivate\s*\(/.test(whileBody)) {
        fail('perf-ext.ts patchBulletRecycle: while 循环体内裸调 ._deactivate()(不收缩数组 → 死循环驱逐)');
      } else {
        ok('perf-ext.ts patchBulletRecycle: while 循环体内无 ._deactivate() 裸调');
      }
    }
    // 1b. 必须包含同步数组收缩(_uncategorizeEntity)
    if (body.includes('_uncategorizeEntity')) {
      ok('patchBulletRecycle 包含 _uncategorizeEntity 同步数组收缩');
    } else {
      fail('perf-ext.ts patchBulletRecycle: 缺少 _uncategorizeEntity 同步数组收缩(驱逐后数组不收缩)');
    }
    // 1c. 驱逐数必须带 + 1(length - lim + 1)
    if (/length\s*-\s*lim\s*\+\s*1/.test(body)) {
      ok('patchBulletRecycle 驱逐数带 + 1(length - lim + 1, 至少驱逐 1 颗)');
    } else {
      fail('perf-ext.ts patchBulletRecycle: 缺少 length - lim + 1 驱逐数(lim 边界时可能驱逐 0 颗)');
    }
  }
}

// --- 2. particles.ts implosion 自定义更新(_phase === 0 分支) ---
{
  const src = read('src/engine/particles.ts');
  /*
   * 迁移后签名与赋值形态都变了，匹配要放宽：
   *   方法：`implosion: function(x, y)`  →  `implosion(x: any, y: any)`
   *   回调：`_customUpdate = function(dt)` → `_customUpdate = function (dt: any)`
   *
   * 用正则而不是 indexOf 精确串，避免下次加类型标注又失配 ——
   * 这条断言真正要锁的是"_phase===0 分支里有 this.life -=（粒子会正常老化）"，
   * 不该因为语法糖变化而失败。
   */
  const iIdx = src.search(/\bimplosion\s*(?:\(\s*x|\s*:\s*function\s*\(\s*x)/);
  if (iIdx === -1) {
    fail('src/engine/particles.ts 未找到 implosion 定义');
  } else {
    const implBody = braceBody(src, src.indexOf('{', iIdx));
    const cuIdx = implBody.search(/_customUpdate\s*=\s*function\s*\(/);
    if (cuIdx === -1) {
      fail('particles.ts implosion 缺少 _customUpdate 自定义更新');
    } else {
      const cuBody = braceBody(implBody, implBody.indexOf('{', cuIdx));
      const phaseIdx = cuBody.indexOf('this._phase === 0');
      if (phaseIdx === -1) {
        fail('particles.ts implosion _customUpdate 缺少 _phase === 0 分支');
      } else {
        // 第一个 if 分支体 = 螺旋向内(phase 0)分支
        const phase0Body = braceBody(cuBody, cuBody.indexOf('{', phaseIdx));
        if (/this\.life\s*-=/.test(phase0Body)) {
          ok('particles.ts implosion _phase === 0 分支包含 this.life -=(粒子正常老化)');
        } else {
          fail('particles.ts implosion: _phase === 0 分支缺少 this.life -=(粒子永不死亡/泄漏)');
        }
      }
    }
  }
}

// --- 3. skills.js 5 处 removeEntity 前缺 this.active = false ---
{
  const src = read('src/legacy/skills.js');
  const methods = ['_doBlackHole', '_doSingularity', '_doAbyssGate', '_doShockwave', '_doMagneticField'];
  for (const name of methods) {
    const start = defStart(src, name);
    if (start === -1) {
      fail(`skills.js 未找到 ${name} 定义`);
      continue;
    }
    const body = braceBody(src, start);
    const rmIdx = body.search(/\.removeEntity\(\s*this\s*\)/);
    if (rmIdx === -1) {
      fail(`skills.js ${name}: 函数体内未找到 game.removeEntity(this) 调用`);
      continue;
    }
    const prefix = body.slice(0, rmIdx);
    if (/this\.active\s*=\s*false/.test(prefix)) {
      ok(`skills.js ${name}: game.removeEntity(this) 前已置 this.active = false`);
    } else {
      fail(`skills.js ${name}: game.removeEntity(this) 之前缺少 this.active = false(移除后仍留 active 引用)`);
    }
  }
}

// --- 4. enemies.js setup() 缺 delete this._gravityWell ---
{
  const src = read('src/legacy/enemies.js');
  const start = defStart(src, 'setup');
  if (start === -1) {
    fail('src/legacy/enemies.js 未找到 setup 定义');
  } else {
    const body = braceBody(src, start);
    if (body.includes('delete this._gravityWell')) {
      ok('enemies.js setup() 包含 delete this._gravityWell(池化复用前清理引力井)');
    } else {
      fail('enemies.js setup(): 缺少 delete this._gravityWell(池化复用残留引力井)');
    }
  }
}

// --- 5. core.js: 被敌人上限拒绝的已池化敌机必须失活并归还池 ---
{
  const src = read('src/legacy/core.js');
  const enemyReject = /cat === 'enemy'[\s\S]{0,220}entity\._inPool\)[\s\S]{0,180}this\.returnToPool\(this\.enemyPool, entity, 120\)/;
  if (enemyReject.test(src)) ok('core.js 拒绝超上限敌机时失活并归还敌人池');
  else fail('core.js 拒绝超上限敌机后未归还敌人池(可能持续耗尽池对象)');
}

// --- 6. stealth rendering must preserve the outer alpha set by Enemy.draw ---
{
  const src = read('src/legacy/enemies.js');
  const start = defStart(src, '_drawStealthFighter');
  if (start === -1) {
    fail('enemies.js 未找到 _drawStealthFighter');
  } else {
    const body = braceBody(src, start);
    if (/ctx\.globalAlpha\s*\*=\s*0\.75/.test(body) && !/ctx\.globalAlpha\s*=\s*1\s*;/.test(body)) {
      ok('隐形战机绘制叠加透明度且不覆盖 Enemy.draw 的状态透明度');
    } else {
      fail('隐形战机绘制覆盖外层 alpha，隐身状态可能无法正确显示');
    }
  }
}

console.log(errors ? `\n${errors} freeze-residue verification error(s)` : '\nFreeze-residue verification passed');
process.exit(errors ? 1 : 0);
