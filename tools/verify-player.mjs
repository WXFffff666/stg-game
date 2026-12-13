/**
 * verify-player.mjs — 玩家实体 TS 化后的行为回归
 *
 * src/legacy/player.js（2161 行）→ src/engine/player.ts 是**程序化转换**
 * （见 tools/migrate-player.mjs）：ShipDesigns 数据与 Player 方法体都未改。
 *
 * 断言分组：
 *   A. ShipDesigns 数据完整性（美术表不能少项）
 *   B. Player 构造与基础状态
 *   C. 移动：输入方向 → 速度/位置变化，且受 speed 影响
 *   D. 受伤与无敌帧（_invincible / invincible 机制）
 *   E. drawLayer 来自层表（layerBinding）
 *   F. 每帧 update/draw 可调用
 *   G. 接线与耦合集中
 *
 * ⚠️ 门禁要**跑行为**而不是查字段名。移动手感是这类游戏最核心的体验，
 * 「字段都在但 moveSpeed 算错了」这种回归只能靠实际推进状态发现。
 *
 * 用法: node tools/verify-player.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

// ------------------------------------------------------------------
//  装载
// ------------------------------------------------------------------
const js = ts.transpileModule(fs.readFileSync(path.join(root, 'src/engine/player.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'player.ts',
}).outputText;

function makeCtx() {
  const calls = [];
  const rec = () => () => { calls.push(1); };
  return {
    calls,
    save: rec(), restore: rec(), translate: rec(), rotate: rec(), scale: rec(),
    beginPath: rec(), arc: rec(), fill: rec(), fillRect: rec(), stroke: rec(),
    strokeRect: rec(), moveTo: rec(), lineTo: rec(), closePath: rec(),
    quadraticCurveTo: rec(), bezierCurveTo: rec(), ellipse: rec(),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    measureText: (t) => ({ width: String(t).length * 8 }),
    fillText: rec(), strokeText: rec(), drawImage: rec(), clearRect: rec(),
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    shadowBlur: 0, shadowColor: '', font: '', textAlign: '', textBaseline: '',
    globalCompositeOperation: 'source-over', lineCap: '', lineJoin: '',
  };
}

function makeWindow() {
  const win = {
    innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    performance: { now: () => 0 },
    setTimeout: () => 0, clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    addEventListener: () => {}, removeEventListener: () => {},
    DEBUG: false,
    GAME_CONFIG: {
      PLAYER_BASE_LIFESTEAL: 0,
      CHAR_SHIPS: {},
      BALANCE: {
        // Player 构造需要 CANVAS_WIDTH/HEIGHT 定位，缺了会得到 NaN 坐标
        CANVAS_WIDTH: 1280, CANVAS_HEIGHT: 720,
        // speed 取自 PLAYER_BASE_SPEED；hitboxRadius/边界钳制也需要它
        PLAYER_SPEED: 260, PLAYER_BASE_SPEED: 260,
        PLAYER_INVINCIBLE_MS: 900,
        // hp 取自 PLAYER_BASE_HP（不是 PLAYER_MAX_HP）
        PLAYER_BASE_HP: 100, PLAYER_MAX_HP: 100,
        PLAYER_RADIUS: 14, MAX_PARTICLES: 250,
        // hitboxRadius 取自 PLAYER_HITBOX_RADIUS，缺了会让边界钳制变 NaN
        PLAYER_HITBOX_RADIUS: 10,
        PLAYER_POINTER_LERP: 0.62, PLAYER_POINTER_LERP_MOBILE: 0.72,
      },
      CHARACTERS: [
        { id: 'scout', ship: 'scout', hp: 100, speed: 1.0 },
        { id: 'tank', ship: 'tank', hp: 160, speed: 0.8 },
      ],
    },
    __layerBinding: {
      layerFor: (obj, subtype) => {
        if (subtype === 'Player') return 3;
        if (subtype === 'PlayerBullet') return 4;
        return 5;
      },
      bind() {}, verify: () => true,
    },
    ParticleSystem: {
      trail: () => {}, hitEffect: () => {}, explosion: () => {},
      spark: () => {}, screenFlash: () => {}, shieldBreak: () => {},
      healEffect: () => {}, spawn: () => {},
      // Player.takeDamage 会调 damageNumber
      damageNumber: () => {}, engineTrail: () => {}, trailCustom: () => {},
    },
  };
  win.window = win;
  return win;
}

function makeGame() {
  return {
    entities: [], particles: [], enemies: [], playerBullets: [], enemyBullets: [],
    width: 1280, height: 720,
    keys: {}, touchInput: { active: false },
    addEntity(e) { this.entities.push(e); return e; },
    removeEntity() {},
    addShake() {}, addScore() {}, spawnParticles() {},
    getFromPool(pool, f) { return f ? f(null) : {}; },
    returnToPool() {},
  };
}

function load(win) {
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', 'window', 'document', 'console',
    'Math', 'Object', 'Array', 'JSON', 'Number', 'String', 'Boolean', 'Date',
    'Set', 'Map', 'Error', 'parseInt', 'parseFloat', 'isFinite', 'isNaN', 'Infinity',
    'Float32Array', 'Uint8Array',
    js + '\n;return module.exports;');
  return fn.call(win, mod, mod.exports, () => ({}), win,
    { createElement: () => ({ getContext: () => makeCtx(), style: {} }) },
    console, Math, Object, Array, JSON, Number, String, Boolean, Date,
    Set, Map, Error, parseInt, parseFloat, isFinite, isNaN, Infinity,
    Float32Array, Uint8Array) || mod.exports;
}

const win = makeWindow();
win.game = makeGame();
let M;
try {
  M = load(win);
} catch (e) {
  fail('模块求值抛错: ' + e.message);
  process.exit(1);
}
ok('模块求值完成');

const { Player, ShipDesigns } = M;

// ==================================================================
//  A. ShipDesigns 完整性
//
//  ⚠️ 它不是"数据对象表"，而是 **流派 id → 绘制函数** 的映射
//     （attackSpeed: function(ctx, s, color, time) {...}）。
//     所以断言"每个设计非空对象"是错的 —— 应该断言"每个都是可调用函数"。
// ==================================================================
{
  assert(!!ShipDesigns && typeof ShipDesigns === 'object', 'ShipDesigns 已导出');
  if (ShipDesigns) {
    const keys = Object.keys(ShipDesigns);
    assert(keys.length >= 30, `ShipDesigns 有 ${keys.length} 项（≥30）`);

    /*
     * 与源码声明的键集合对照 —— 防止切段时漏掉某个流派外观。
     */
    const srcText = fs.readFileSync(path.join(root, 'src/engine/player.ts'), 'utf8');
    const block = srcText.slice(
      srcText.indexOf('export const ShipDesigns'),
      srcText.indexOf('export class Player'),
    );
    const declared = [...new Set(
      [...block.matchAll(/^  ([A-Za-z_$][\w$]*)\s*:/gm)].map((m) => m[1]),
    )];

    assert(declared.length > 0, `源码里声明了 ${declared.length} 个流派外观`);
    const missing = declared.filter((k) => !(k in ShipDesigns));
    assert(missing.length === 0,
      `全部外观都在运行时表里${missing.length ? '，缺: ' + missing.join(',') : ''}`);

    // 每一项都必须是函数（Player.draw 会按流派 id 取来调用）
    const notFn = keys.filter((k) => typeof ShipDesigns[k] !== 'function');
    assert(notFn.length === 0,
      `每个外观都是可调用函数${notFn.length ? '，异常: ' + notFn.slice(0, 5).join(',') : ''}`);

    // 抽样调用（用假 ctx），确认能画出东西
    const sample = keys[0];
    const ctx = makeCtx();
    let drew = false;
    try {
      ShipDesigns[sample](ctx, 20, '#88aaff', 0);
      drew = ctx.calls.length > 0;
    } catch (e) { fail(`ShipDesigns.${sample} 调用抛错: ` + e.message); }
    assert(drew, `ShipDesigns.${sample} 产生绘制调用`);
  }
}

// ==================================================================
//  B. Player 构造
// ==================================================================
{
  assert(typeof Player === 'function', 'Player 已导出');

  let p;
  try { p = new Player(); } catch (e) { fail('Player 构造抛错: ' + e.message); }

  if (p) {
    assert(typeof p.x === 'number' && !Number.isNaN(p.x)
      && typeof p.y === 'number' && !Number.isNaN(p.y),
      `Player 有数值坐标（got ${p.x},${p.y}）`);

    /*
     * 血量是 **this.hp**（构造时从 BALANCE.PLAYER_BASE_HP 初始化），
     * stats 是另一份派生副本且构造后为空 —— 两者不能混用。
     */
    assert(typeof p.hp === 'number', `Player 有数值 hp（got ${p.hp}）`);
    assert(typeof p.maxHp === 'number', `Player 有数值 maxHp（got ${p.maxHp}）`);
    assert(p.stats && typeof p.stats === 'object', 'Player 有 stats 容器');
    assert(typeof p.speed === 'number' && p.speed > 0,
      `Player 有正数 speed（got ${p.speed}）`);
    assert(p.active === true, 'Player 默认 active');
    assert(typeof p.category === 'string', `Player 有 category（got ${p.category}）`);
  }
}

// ==================================================================
//  C. 移动
//
//  ⚠️ 玩家**没有 vx/vy** —— 位移直接由指针/触摸插值驱动（见 _updateMovement 里
//     的 lerp 逻辑），或者键盘方式直接改 x/y。所以断言"速度向量"是错的。
//     正确的可观测行为是：给输入 → 坐标朝该方向变化，且被边界钳制。
// ==================================================================
{
  const p = new Player();
  const W = win.innerWidth;
  const H = win.innerHeight;
  p.x = W / 2;
  p.y = H / 2;

  const move = (extra) => {
    Object.assign(win.game, extra);
    try { p.update(0.05); } catch (e) { fail('Player.update 抛错: ' + e.message); }
  };

  // --- 指针跟随：把 mouseX 移到右侧，x 应增大 ---
  {
    const before = p.x;
    win.game.isMobile = false;
    win.game.mouseX = W - 100;
    win.game.mouseY = H / 2;
    win.game.keys = {};
    for (let i = 0; i < 20; i++) move({});
    assert(p.x > before, `指针右移后玩家 x 增大（${before} → ${p.x.toFixed(1)}）`);
  }

  // --- 指针跟随：左侧 ---
  {
    const before = p.x;
    win.game.mouseX = 100;
    for (let i = 0; i < 20; i++) move({});
    assert(p.x < before, `指针左移后玩家 x 减小（${before.toFixed(1)} → ${p.x.toFixed(1)}）`);
  }

  // --- 边界钳制 ---
  {
    win.game.mouseX = -9999;
    win.game.mouseY = -9999;
    for (let i = 0; i < 60; i++) move({});
    assert(p.x >= 0 && p.y >= 0,
      `左上边界钳制（x=${p.x.toFixed(1)}, y=${p.y.toFixed(1)}）`);

    win.game.mouseX = W + 9999;
    win.game.mouseY = H + 9999;
    for (let i = 0; i < 60; i++) move({});
    assert(p.x <= W && p.y <= H,
      `右下边界钳制（x=${p.x.toFixed(1)}, y=${p.y.toFixed(1)}）`);
  }
}

// ==================================================================
//  D. 受伤与无敌帧
//
//  ⚠️ 三个"想当然"都会错，记录以免重犯：
//    1 血量字段是 **this.hp**（不是 stats.hp）—— 构造时从
//      BALANCE.PLAYER_BASE_HP 初始化。stats.hp 是另一份派生副本。
//    2 无敌字段是 **invincibleTimer**，且单位是**毫秒**
//      （赋 PLAYER_INVINCIBLE_MS，不是秒）。
//    3 update() 不会递减它吗？会 —— 但单位混用会让"900 秒无敌"成立，
//      所以断言前要显式清零，不要依赖倒计时自然结束。
// ==================================================================
{
  const p = new Player();
  p.x = 100; p.y = 100;

  assert(typeof p.hp === 'number' && p.hp > 0,
    `构造后 hp 有值（got ${p.hp}）`);
  assert(typeof p.maxHp === 'number' && p.maxHp > 0,
    `构造后 maxHp 有值（got ${p.maxHp}）`);
  assert(typeof p.invincibleTimer === 'number',
    `有无敌计时字段 invincibleTimer（got ${p.invincibleTimer}）`);

  // 确保起始不是无敌态（否则下面第一次伤害会被吞）
  p.invincibleTimer = 0;

  const hpBefore = p.hp;
  let takeOk = true;
  try { p.takeDamage(10); } catch (e) { takeOk = false; fail('takeDamage 抛错: ' + e.message); }

  if (takeOk) {
    assert(p.hp < hpBefore, `受伤后 hp 下降（${hpBefore} → ${p.hp}）`);
    assert(p.invincibleTimer > 0,
      `受伤后进入无敌（invincibleTimer=${p.invincibleTimer}）`);

    // 无敌期内再次受伤应无效
    const hpMid = p.hp;
    try { p.takeDamage(10); } catch { /* 忽略 */ }
    assert(p.hp === hpMid,
      `无敌期内再次受伤无效（${hpMid} → ${p.hp}）`);

    // 清零无敌后可再次受伤
    p.invincibleTimer = 0;
    try { p.takeDamage(10); } catch { /* 忽略 */ }
    assert(p.hp < hpMid, `无敌结束后可再次受伤（${hpMid} → ${p.hp}）`);

    // 硬上限：单次伤害不超过 maxHp 的 40%
    p.invincibleTimer = 0;
    const beforeCap = p.hp;
    try { p.takeDamage(99999); } catch { /* 忽略 */ }
    const lost = beforeCap - p.hp;
    const cap = Math.floor(p.maxHp * 0.4);
    assert(lost <= cap + 1,
      `单次伤害受 40% 硬上限约束（lost=${lost} ≤ ${cap}）`);
  }

  // 治疗不超过上限
  if (typeof p.heal === 'function') {
    p.hp = 1;
    try { p.heal(99999); } catch { /* 忽略 */ }
    assert(p.hp <= p.maxHp, `治疗不超过 maxHp（hp=${p.hp} / ${p.maxHp}）`);
    assert(p.hp > 1, `治疗确实回血（1 → ${p.hp}）`);
  }
}

// ==================================================================
//  E. drawLayer 来自层表
// ==================================================================
{
  const p = new Player();
  assert(typeof p.drawLayer === 'number', `Player 有数值 drawLayer（got ${p.drawLayer}）`);
  // layerBinding 对 Player 返回 3
  assert(p.drawLayer === 3, `Player 层来自层表（expect 3, got ${p.drawLayer}）`);
}

// ==================================================================
//  F. 每帧 update / draw
// ==================================================================
{
  const p = new Player();
  p.x = 200; p.y = 200;

  assert(typeof p.update === 'function', 'Player 有 update');
  assert(typeof p.draw === 'function', 'Player 有 draw');

  let updateOk = true;
  try { for (let i = 0; i < 10; i++) p.update(0.016); }
  catch (e) { updateOk = false; fail('update 连续推进抛错: ' + e.message); }
  assert(updateOk, 'update 连续推进 10 帧不抛错');

  let drawOk = false;
  try {
    const ctx = makeCtx();
    p.draw(ctx);
    drawOk = ctx.calls.length > 0;
  } catch (e) { fail('draw 抛错: ' + e.message); }
  assert(drawOk, 'draw 产生绘制调用');
}

// ==================================================================
//  G. 接线与耦合集中
// ==================================================================
{
  const srcText = fs.readFileSync(path.join(root, 'src/engine/player.ts'), 'utf8');

  assert(/function __deps\(\)/.test(srcText), '存在 __deps() 单一取用点');
  const directGame = (srcText.match(/window\.game/g) || []).length;
  assert(directGame === 0, `无直接 window.game 访问（got ${directGame} 处）`);
  const viaDeps = (srcText.match(/__deps\(\)/g) || []).length;
  assert(viaDeps > 5, `__deps() 使用 ${viaDeps} 处`);

  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  assert(/from '\.\.\/engine\/player'/.test(globalsSrc), 'globals.ts 从 src/engine/player 导入');
  assert(/w\.Player\s*=/.test(globalsSrc), 'globals.ts 挂载 window.Player');
  assert(/w\.ShipDesigns\s*=/.test(globalsSrc), 'globals.ts 挂载 window.ShipDesigns');

  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');
  assert(!/import '\.\.\/legacy\/player\.js'/.test(runtimeSrc), 'runtime 不再导入 legacy player');
  assert(!fs.existsSync(path.join(root, 'src/legacy/player.js')), '旧文件 src/legacy/player.js 已删除');
}

if (errors) {
  console.error(`\n${errors} player assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nPlayer verification passed');
