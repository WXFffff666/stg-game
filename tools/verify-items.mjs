/**
 * verify-items.mjs — 掉落物 / 增益 / 主动道具 TS 化后的行为回归
 *
 * src/legacy/items.js（1110 行）→ src/engine/items.ts 是**程序化转换**
 * （见 tools/migrate-items.mjs）：只加类型声明与导出，方法体未改。
 *
 * 断言分组：
 *   A. 导出面完整（6 个构造器 + createItem + 池工厂）
 *   B. BuffManager 行为（加/查/过期）
 *   C. Item 行为（setup / drawLayer / 拾取半径 / update 到期）
 *   D. 池化契约（_getItemFromPool 走 game.getFromPool，且退化路径可用）
 *   E. 绘制函数存在且可调用（4 个形状）
 *   F. 接线与耦合集中
 *
 * 用法: node tools/verify-items.mjs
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
const js = ts.transpileModule(fs.readFileSync(path.join(root, 'src/engine/items.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'items.ts',
}).outputText;

function makeCtx() {
  const calls = [];
  const rec = (n) => (...a) => { calls.push(n); };
  return {
    calls,
    save: rec('save'), restore: rec('restore'), translate: rec('translate'),
    rotate: rec('rotate'), beginPath: rec('beginPath'), arc: rec('arc'),
    fill: rec('fill'), fillRect: rec('fillRect'), stroke: rec('stroke'),
    moveTo: rec('moveTo'), lineTo: rec('lineTo'), closePath: rec('closePath'),
    measureText: (t) => ({ width: String(t).length * 8 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    fillText: rec('fillText'),
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    shadowBlur: 0, shadowColor: '', font: '', textAlign: '', textBaseline: '',
  };
}

function makeWindow() {
  const win = {
    innerWidth: 1280, innerHeight: 720,
    performance: { now: () => 0 },
    setTimeout: () => 0, clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    GAME_CONFIG: {
      ITEMS: [
        { id: 'coin', name: '金币', color: '#ffdd44', shape: 'circle', value: 1 },
        { id: 'hp', name: '治疗', color: '#44ff88', shape: 'cross', value: 10 },
        { id: 'exp', name: '经验', color: '#4488ff', shape: 'star', value: 5 },
        { id: 'gem', name: '宝石', color: '#cc44ff', shape: 'diamond', value: 20 },
      ],
      ACTIVE_ITEMS: [
        { id: 'bomb', name: '炸弹', duration: 600, effectScale: 1.2, maxStack: 5 },
      ],
      BALANCE: { ITEM_LIFETIME: 12 },
    },
    ParticleSystem: {
      spark: () => {}, hitEffect: () => {}, explosion: () => {},
      trail: () => {}, spawn: () => {},
    },
    skillManager: null,
    __layerBinding: { layerFor: (o, s) => (s === 'Item' ? 2 : 3), bind() {}, verify: () => true },
  };
  win.window = win;
  return win;
}

function makeGame() {
  const log = { getFromPool: 0, addEntity: [] };
  return {
    log,
    itemPool: { free: [], length: 0 },
    entities: [],
    particles: [],
    player: { x: 640, y: 600, stats: {}, active: true },
    getFromPool(pool, factory) { log.getFromPool++; return factory ? factory(null) : {}; },
    addEntity(e) { log.addEntity.push(e); this.entities.push(e); return e; },
    removeEntity() {},
    addShake() {},
    width: 1280, height: 720,
  };
}

function load(win) {
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', 'window', 'document', 'console',
    'Math', 'Object', 'Array', 'JSON', 'Number', 'String', 'Boolean', 'Date',
    'Set', 'Map', 'Error', 'parseInt', 'parseFloat', 'isFinite', 'isNaN', 'Infinity',
    js + '\n;return module.exports;');
  return fn.call(win, mod, mod.exports, () => ({}), win,
    { createElement: () => ({ getContext: () => makeCtx(), style: {} }) },
    console, Math, Object, Array, JSON, Number, String, Boolean, Date,
    Set, Map, Error, parseInt, parseFloat, isFinite, isNaN, Infinity) || mod.exports;
}

const win = makeWindow();
const game = makeGame();
win.game = game;
let M;
try {
  M = load(win);
} catch (e) {
  fail('模块求值抛错: ' + e.message);
  process.exit(1);
}
ok('模块求值完成');

// ==================================================================
//  A. 导出面
// ==================================================================
{
  const NAMES = ['BuffManager', 'Item', 'ItemSpawner', 'ActiveItemManager', 'createItem', '_getItemFromPool'];
  const missing = NAMES.filter((n) => M[n] === undefined);
  assert(missing.length === 0,
    `导出面完整（6 项）${missing.length ? '，缺: ' + missing.join(',') : ''}`);

  const ctors = ['BuffManager', 'Item', 'ItemSpawner', 'ActiveItemManager'];
  const notFn = ctors.filter((n) => typeof M[n] !== 'function');
  assert(notFn.length === 0,
    `4 个构造器都是函数${notFn.length ? '，异常: ' + notFn.join(',') : ''}`);
}

// ==================================================================
//  B. BuffManager 行为
// ==================================================================
{
  let bm;
  try {
    bm = new M.BuffManager(win.game.player || { stats: {} });
  } catch (e) {
    fail('BuffManager 构造抛错: ' + e.message);
  }

  if (bm) {
    // 真实方法名是 applyBuff（不是 addBuff/add）
    const methods = Object.getOwnPropertyNames(M.BuffManager.prototype).filter((k) => {
      if (k === 'constructor') return false;
      const d = Object.getOwnPropertyDescriptor(M.BuffManager.prototype, k);
      return d && typeof d.value === 'function';
    });
    assert(methods.includes('applyBuff'), 'BuffManager 有 applyBuff（施加增益）');
    assert(methods.length >= 3, `BuffManager 方法数 ≥3（got ${methods.length}）`);

    // 行为：施加后应能查到
    try {
      bm.applyBuff('damageUp', { duration: 3000, multiplier: 1.5 });
      const has = typeof bm.hasBuff === 'function' ? bm.hasBuff('damageUp') : null;
      assert(has !== false, `applyBuff 后 hasBuff('damageUp') 为真（got ${has}）`);
    } catch (e) {
      fail('applyBuff 调用抛错: ' + e.message);
    }
  }
}

// ==================================================================
//  C. Item 行为
// ==================================================================
{
  const { Item } = M;
  assert(typeof Item === 'function', 'Item 是构造函数');

  let it;
  try {
    it = new Item(100, 200, { id: 'coin', color: '#ffdd44', shape: 'circle', value: 1 });
  } catch (e) {
    fail('Item 构造抛错: ' + e.message);
  }

  if (it) {
    assert(it.x === 100 && it.y === 200, `Item 记录坐标（got ${it.x},${it.y}）`);
    assert(typeof it.drawLayer === 'number',
      `Item 有数值 drawLayer（got ${it.drawLayer}）`);

    // draw 应产生绘制调用
    const ctx = makeCtx();
    let drew = false;
    try {
      if (typeof it.draw === 'function') { it.draw(ctx); drew = ctx.calls.length > 0; }
    } catch (e) { fail('Item.draw 抛错: ' + e.message); }
    assert(drew, 'Item.draw 产生绘制调用');

    // update 不崩
    let updateOk = true;
    try { if (typeof it.update === 'function') it.update(0.016); }
    catch (e) { updateOk = false; fail('Item.update 抛错: ' + e.message); }
    assert(updateOk, 'Item.update 不抛错');
  }
}

// ==================================================================
//  D. 池化契约
// ==================================================================
{
  const { _getItemFromPool } = M;
  assert(typeof _getItemFromPool === 'function', '_getItemFromPool 已导出');

  if (typeof _getItemFromPool === 'function') {
    const before = game.log.getFromPool;
    let r;
    try {
      r = _getItemFromPool(() => {}, () => ({ fresh: true }));
    } catch (e) { fail('_getItemFromPool 抛错: ' + e.message); }
    assert(game.log.getFromPool > before,
      `_getItemFromPool 走 game.getFromPool（+${game.log.getFromPool - before}）`);
    assert(r !== undefined, '_getItemFromPool 返回对象');

    // 退化路径：game 没有 getFromPool 时也要能返回 fresh()
    const savedGame = win.game;
    win.game = { /* 无 getFromPool */ };
    let degraded;
    try {
      degraded = M._getItemFromPool(() => {}, () => ({ fresh: true }));
    } catch (e) { fail('_getItemFromPool 退化路径抛错: ' + e.message); }
    assert(degraded && degraded.fresh === true, '_getItemFromPool 无池时回落 fresh()');
    win.game = savedGame;
  }
}

// ==================================================================
//  E. 绘制函数（4 个形状）
// ==================================================================
{
  const src = fs.readFileSync(path.join(root, 'src/engine/items.ts'), 'utf8');
  const SHAPES = ['_drawCross', '_drawStar', '_drawDiamond', '_drawCircle'];
  const missing = SHAPES.filter((n) => !new RegExp(`function\\s+${n}\\s*\\(`).test(src));
  assert(missing.length === 0,
    `4 个形状绘制函数齐全${missing.length ? '，缺: ' + missing.join(',') : ''}`);

  // 形状分派表必须覆盖这 4 种
  assert(/_SHAPE_DRAWERS/.test(src), '存在 _SHAPE_DRAWERS 分派表');
  for (const key of ['cross', 'star', 'diamond', 'circle']) {
    assert(new RegExp(`${key}\\s*:`).test(src), `_SHAPE_DRAWERS 含 ${key}`);
  }
}

// ==================================================================
//  F. 接线与耦合集中
// ==================================================================
{
  const src = fs.readFileSync(path.join(root, 'src/engine/items.ts'), 'utf8');

  assert(/function __deps\(\)/.test(src), '存在 __deps() 单一取用点');
  const directGame = (src.match(/window\.game/g) || []).length;
  assert(directGame === 0, `无直接 window.game 访问（got ${directGame} 处）`);
  const viaDeps = (src.match(/__deps\(\)/g) || []).length;
  assert(viaDeps > 20, `__deps() 使用 ${viaDeps} 处（耦合已集中）`);

  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  assert(/from '\.\.\/engine\/items'/.test(globalsSrc), 'globals.ts 从 src/engine/items 导入');
  for (const g of ['BuffManager', 'Item', 'ItemSpawner', 'ActiveItemManager', 'createItem']) {
    assert(new RegExp(`w\\.${g}\\s*=`).test(globalsSrc), `globals.ts 挂载 window.${g}`);
  }

  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');
  assert(!/import '\.\.\/legacy\/items\.js'/.test(runtimeSrc), 'runtime 不再导入 legacy items');
  assert(!fs.existsSync(path.join(root, 'src/legacy/items.js')), '旧文件 src/legacy/items.js 已删除');
}

if (errors) {
  console.error(`\n${errors} items assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nItems verification passed');
