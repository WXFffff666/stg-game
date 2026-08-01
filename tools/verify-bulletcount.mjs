/**
 * 弹道+1 / 每帧子弹数预算校验 (W-弹道+1修复)
 * 断言:
 *   1. _fireExtraBullets count=1 时给出非零离轴偏移(10°),不再与主弹完全重叠不可见
 *   2. _fireWeapon 额外子弹块消费 multiShot 增益(hasBuff('multiShot')/activeBuffs.get),
 *      使「多重射击」道具的弹数加成真正生效(弹道+1 可见)
 *   3. 里程碑弹数加成双路由: spread 家族(spread/smartSpread/spreadBeam/photonNeedle/
 *      shadowNeedle/scatterSatellite)保留 cfg.bulletCount 加成;
 *      非 spread 家族(单发/激光/追踪/穿透/回旋/波/爆炸/火焰等)路由到 _fireExtraBullets
 *   4. _notePlayerBulletFired(count) 接收真实子弹数(主弹+额外),按实体数记账
 *   5. _canFirePlayerBullet 每帧预算上限 = BALANCE.MAX_PLAYER_BULLETS_PER_FRAME × 5(约 100),
 *      vm 运行时验证预算按真实子弹数累计
 * Usage: node tools/verify-bulletcount.mjs
 */
import fs from 'fs';
import path from 'path';
import vm from 'node:vm';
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

const weapons = read('src/legacy/weapons.js');

// 括号匹配: 从起始 '{' 提取到配对的 '}'
const braceBody = (src, start) => {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
};
// 方法定义定位: 行首(或缩进)后的 name(...) {
const defStart = (src, name) => {
  const re = new RegExp('(?:^|\\n)\\s*(?:function\\s+)?' + name + '\\s*\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return -1;
  return m.index + m[0].indexOf('{');
};
const fnBody = (name) => {
  const start = defStart(weapons, name);
  if (start === -1) return '';
  return braceBody(weapons, start);
};

// --- 1. _fireExtraBullets: count=1 单发离轴偏移 ---
{
  const body = fnBody('_fireExtraBullets');
  if (!body) {
    fail('未找到 _fireExtraBullets 定义');
  } else {
    if (!/count\s*===?\s*1/.test(body)) fail('_fireExtraBullets 缺少 count===1 单发分支(单发额外弹与主弹重叠不可见)');
    else ok('_fireExtraBullets 存在 count===1 单发分支(不与主弹重叠)');
    if (!/10\s*\*\s*Math\.PI/.test(body)) fail('_fireExtraBullets count=1 分支偏移不为 10°(仍不可见)');
    else ok('_fireExtraBullets count=1 离轴偏移 10°(弹道+1 可见)');
  }
}

// --- 2. _fireWeapon 额外子弹块消费 multiShot 增益 ---
{
  const extraStart = weapons.indexOf('var extra = (stats.extraBullets');
  if (extraStart === -1) {
    fail('_fireWeapon 未找到额外子弹块(var extra = stats.extraBullets)');
  } else {
    const extraBlock = weapons.slice(extraStart, extraStart + 500);
    if (!/hasBuff\(\s*['"]multiShot['"]\s*\)/.test(extraBlock)) fail('额外子弹块未读取 multiShot 增益(hasBuff 缺失,多重射击道具无消费点)');
    else ok('额外子弹块通过 hasBuff 识别 multiShot 增益');
    if (!/activeBuffs\.get\(\s*['"]multiShot['"]\s*\)/.test(extraBlock)) fail('额外子弹块未读取 activeBuffs.get(multiShot) 的 value(弹数加成无效)');
    else ok('额外子弹块读取 activeBuffs.get(multiShot).config.value 追加弹数');
  }
}

// --- 3. 里程碑弹数加成双路由 ---
{
  const msStart = weapons.indexOf('var msBulletBonus =');
  if (msStart === -1) {
    fail('_fireWeapon 未找到里程碑弹数加成(msBulletBonus)');
  } else {
    const msBlock = weapons.slice(msStart, msStart + 700);
    // 3a. 非 spread 家族: 里程碑弹数并入额外子弹(milestoneExtraBullets 路由)
    if (!msBlock.includes('milestoneExtraBullets')) fail('里程碑弹数未计入 milestoneExtraBullets(非 spread 家族无可见弹数加成)');
    else ok('里程碑弹数加成计入 milestoneExtraBullets(路由到 _fireExtraBullets)');
    // 3b. spread 家族识别(保留原有 cfg.bulletCount 加成路径)
    const spreadFamily = ['spread', 'smartSpread', 'spreadBeam', 'photonNeedle', 'shadowNeedle', 'scatterSatellite'];
    let miss = spreadFamily.filter((p) => !msBlock.includes(`'${p}'`));
    if (miss.length > 0) fail(`spread 家族识别缺失: ${miss.join(', ')}`);
    else ok('spread 家族 6 种弹道全部识别(spread/smartSpread/spreadBeam/photonNeedle/shadowNeedle/scatterSatellite)');
    if (!/cfg\.bulletCount\s*=\s*\(cfg\.bulletCount\s*\|\|\s*5\)\s*\+\s*msBulletBonus/.test(msBlock)) fail('spread 分支未保留 cfg.bulletCount 原有加成');
    else ok('spread 家族保留原有 cfg.bulletCount 加成(弹数叠加到主弹道)');
    if (!/milestoneExtraBullets\s*\+=\s*msBulletBonus/.test(msBlock)) fail('非 spread 分支未累加 milestoneExtraBullets');
    else ok('非 spread 分支累加 milestoneExtraBullets(弹道+1 生效)');
  }
  // 3c. 额外子弹并入里程碑加成
  const extraStart = weapons.indexOf('var extra = (stats.extraBullets');
  if (extraStart === -1 || !/extra\s*=\s*\(stats\.extraBullets[^;\n]*milestoneExtraBullets/.test(weapons.slice(extraStart, extraStart + 300))) {
    fail('额外子弹块未并入 milestoneExtraBullets(里程碑加成未路由到 _fireExtraBullets)');
  } else {
    ok('额外子弹块并入 milestoneExtraBullets(里程碑弹数最终进入 _fireExtraBullets)');
  }
}

// --- 4. _notePlayerBulletFired 按真实子弹数记账 ---
{
  if (!/_notePlayerBulletFired\s*\(\s*count\s*\)/.test(weapons)) fail('_notePlayerBulletFired 定义未接收 count 参数(仍只数开火次数)');
  else ok('_notePlayerBulletFired(count) 定义接收真实子弹数参数');
  if (!/_notePlayerBulletFired\(\s*trackBullets\s*\+\s*extra\s*\)/.test(weapons)) fail('_fireWeapon 调用 _notePlayerBulletFired 未传真实子弹数(trackBullets + extra)');
  else ok('_fireWeapon 按真实子弹数记账: _notePlayerBulletFired(trackBullets + extra)');
}

// --- 5. 每帧预算上限 = 配额 × 5 ---
{
  const capBody = fnBody('_canFirePlayerBullet');
  if (!capBody) {
    fail('未找到 _canFirePlayerBullet 定义');
  } else {
    if (!/MAX_PLAYER_BULLETS_PER_FRAME/.test(capBody)) fail('_canFirePlayerBullet 未引用 BALANCE.MAX_PLAYER_BULLETS_PER_FRAME');
    else ok('_canFirePlayerBullet 引用 BALANCE.MAX_PLAYER_BULLETS_PER_FRAME');
    if (!/\*\s*5\b/.test(capBody)) fail('_canFirePlayerBullet 上限未按 MAX_PLAYER_BULLETS_PER_FRAME × 5(约 100)计算');
    else ok('_canFirePlayerBullet 预算上限 = 每帧配额 × 5(约 100 颗)');
  }
  const noteBody = fnBody('_notePlayerBulletFired');
  if (!noteBody) {
    fail('未找到 _notePlayerBulletFired 定义');
  } else if (!/count\s*\|\|\s*1/.test(noteBody)) {
    fail('_notePlayerBulletFired 未按 count(真实子弹数)累加 _bulletsThisFrame');
  } else {
    ok('_notePlayerBulletFired 按真实子弹数 count 累加预算');
  }
}

// --- 6. vm 运行时行为: 预算按真实子弹数累计 ---
{
  const capBody = fnBody('_canFirePlayerBullet');
  const noteBody = fnBody('_notePlayerBulletFired');
  if (!capBody || !noteBody) {
    fail('vm: 无法提取预算函数体');
  } else {
    const code = `
      var GAME_CONFIG = { BALANCE: { MAX_PLAYER_BULLETS_PER_FRAME: 20 } };
      var that = { _bulletsThisFrame: 0 };
      function cap() { ${capBody} }
      function note(count) { ${noteBody} }
      note.call(that, 7);
      note.call(that, 3);
      var after = that._bulletsThisFrame;   // 7+3 = 10
      var ok1 = cap.call(that);             // 10 < 100 → true
      that._bulletsThisFrame = 100;
      var ok2 = cap.call(that);             // 100 < 100 → false
      that._bulletsThisFrame = 99;
      var ok3 = cap.call(that);             // 99 < 100 → true
      result = { after: after, ok1: ok1, ok2: ok2, ok3: ok3 };
    `;
    const sandbox = {};
    vm.createContext(sandbox);
    try {
      vm.runInContext(code, sandbox);
    } catch (e) {
      fail(`vm: 预算行为脚本执行异常: ${e.message}`);
      sandbox.result = null;
    }
    const r = sandbox.result;
    if (!r || r.after !== 10) fail(`vm: _notePlayerBulletFired(7)+_notePlayerBulletFired(3) 应累计 10,实际 ${r && r.after}`);
    else ok('vm: 真实子弹数记账累计正确(7+3=10)');
    if (!r || r.ok1 !== true || r.ok2 !== false || r.ok3 !== true) fail('vm: 预算上限判定错误(应 10 通过、达到 100 拒绝、99 通过)');
    else ok('vm: 预算上限判定正确(上限 100,达到即拒绝)');
  }
}

console.log(errors ? `\n${errors} bulletcount verification error(s)` : '\nBulletcount verification passed');
process.exit(errors ? 1 : 0);
