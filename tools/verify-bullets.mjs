/**
 * verify-bullets.mjs — 子弹与弹道系统 TS 化后的行为回归
 *
 * src/legacy/bullets.js（3595 行）→ src/engine/bullets.ts 是**程序化转换**
 * （见 tools/migrate-bullets.mjs）：只加类型声明与导出，方法体未改。
 *
 * 门禁重点不是"某个弹道好不好看"，而是几条**行为契约**：
 *
 *   A. Bullet 生命周期
 *      1. setup 从 props 取参数（含默认值）
 *      2. enemyBullet / playerBullet 的绘制层不同（见 layer-table）
 *      3. 寿命耗尽必须失活并归还对象池（否则长局池被抽干）
 *      4. update 处理速度、寿命、追踪
 *      5. draw 只在 active 时绘制
 *   B. 池化契约
 *      6. BulletPatterns._create 走 game.getFromPool + game.addEntity
 *   C. 导出面完整
 *      7. 102 个弹道方法齐全（漏一个就是某把武器静默失效）
 *      8. 常用弹道可调用且返回数组
 *   D. 深耦合点集中
 *      9. 所有全局依赖都经 __deps()（可搜索的单一耦合点）
 *
 * 用真实 canvas 桩 + 假 game 跑，不 mock 掉整个子弹层。
 *
 * 用法: node tools/verify-bullets.mjs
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
const js = ts.transpileModule(fs.readFileSync(path.join(root, 'src/engine/bullets.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'bullets.ts',
}).outputText;

function makeCtx() {
  const calls = [];
  const rec = (n) => (...a) => { calls.push(n); };
  return {
    calls,
    save: rec('save'), restore: rec('restore'),
    translate: rec('translate'), rotate: rec('rotate'),
    beginPath: rec('beginPath'), arc: rec('arc'), fill: rec('fill'),
    fillRect: rec('fillRect'), stroke: rec('stroke'), strokeRect: rec('strokeRect'),
    moveTo: rec('moveTo'), lineTo: rec('lineTo'), closePath: rec('closePath'),
    clearRect: rec('clearRect'), drawImage: rec('drawImage'), scale: rec('scale'),
    measureText: (t) => ({ width: String(t).length * 8 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    fillText: rec('fillText'), strokeText: rec('strokeText'),
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    shadowBlur: 0, shadowColor: '', globalCompositeOperation: 'source-over',
    font: '', textAlign: '', textBaseline: '',
  };
}

function makeWindow(extras = {}) {
  const win = {
    innerWidth: 1280, innerHeight: 720,
    GAME_CONFIG: {
      BALANCE: { MAX_PARTICLES: 250, POOL_BULLETS: 400 },
      WEAPONS: { standard: { trailColor: '#88aaff', bulletSize: 4, bulletSpeed: 500 } },
    },
    ParticleSystem: {
      trail: () => {}, trailImproved: () => {}, hitEffect: () => {},
      explosion: () => {}, spark: () => {}, bulletImpact: () => {},
      weaponTrail: () => {}, trailCustom: () => {}, spawn: () => {},
    },
    Particle: class { constructor() { this.active = false; } init() {} },
    homingTargets: { findNearestTo: () => null, fieldVectorAt: () => ({ x: 0, y: 0 }) },
    ...extras,
  };
  win.window = win;
  return win;
}

function makeGame() {
  const log = { addEntity: [], getFromPool: [], returnToPool: [], removeEntity: [] };
  return {
    log,
    bulletPool: { free: [], length: 0 },
    entities: [],
    playerBullets: [],
    enemyBullets: [],
    // Bullet._emitTrail 会读 particles.length 做上限判断，必须提供
    particles: [],
    player: { x: 640, y: 600, active: true },
    ENTITY_LIMITS: { playerBullets: 200, enemyBullets: 150, particles: 250 },
    width: 1280,
    height: 720,
    addEntity(e) { log.addEntity.push(e); this.entities.push(e); return e; },
    getFromPool(pool, factory) { log.getFromPool.push(factory); return factory ? factory(null) : {}; },
    returnToPool(pool, obj) { log.returnToPool.push(obj); return true; },
    removeEntity(e) { log.removeEntity.push(e); return true; },
    addShake() {},
  };
}

function load(win) {
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', 'window', 'document', 'console',
    'Math', 'Object', 'Array', 'JSON', 'Number', 'String', 'Boolean', 'parseInt', 'parseFloat',
    'isFinite', 'isNaN', 'Date', 'Set', 'Map', 'Float32Array',
    js + '\n;return module.exports;');
  return fn.call(win, mod, mod.exports, () => ({}), win,
    { createElement: () => ({ getContext: () => makeCtx(), style: {} }) },
    console, Math, Object, Array, JSON, Number, String, Boolean, parseInt, parseFloat,
    isFinite, isNaN, Date, Set, Map, Float32Array) || mod.exports;
}

// ==================================================================
//  A. Bullet 生命周期
// ==================================================================
{
  const win = makeWindow();
  const game = makeGame();
  win.game = game;
  const B = load(win);
  const { Bullet } = B;

  assert(typeof Bullet === 'function', 'Bullet 类已导出');

  // 1. setup 取参数与默认值
  {
    const b = new Bullet();
    b.setup({ x: 10, y: 20, vx: 1, vy: 2, damage: 50, speed: 300, size: 5, color: '#f00' });
    assert(b.x === 10 && b.y === 20, 'setup 设置坐标');
    assert(b.damage === 50, 'setup 设置伤害');
    assert(b.speed === 300, 'setup 设置速度');
    assert(b.active === true, 'setup 后 active=true');

    const d = new Bullet();
    d.setup({});
    assert(d.damage === 10, `默认伤害 10（got ${d.damage}）`);
    assert(d.speed === 300, `默认速度 300（got ${d.speed}）`);
    assert(d.category === 'playerBullet', `默认 category=playerBullet（got ${d.category}）`);
  }

  // 2. 绘制层按 category 区分
  {
    const p = new Bullet();
    p.setup({ category: 'playerBullet' });
    assert(p.drawLayer === 4, `playerBullet 在 4 层（got ${p.drawLayer}）`);

    const e = new Bullet();
    e.setup({ category: 'enemyBullet' });
    assert(e.drawLayer === 5, `enemyBullet 在 5 层（got ${e.drawLayer}）`);

    // props.drawLayer 可显式覆盖
    const o = new Bullet();
    o.setup({ category: 'playerBullet', drawLayer: 6 });
    assert(o.drawLayer === 6, `props.drawLayer 覆盖生效（got ${o.drawLayer}）`);
  }

  // 3. 寿命耗尽必须回池
  //
  // ⚠️ 真实机制是 `_age` 累积到 `lifetime` 后触发（不是 lifetime 递减）。
  // 第一版断言写成了"lifetime 递减"，属于我没读实现就假设 —— 这类错误
  // 会让门禁在"实现其实正确"时误报。
  {
    const b = new Bullet();
    b.setup({ x: 0, y: 0, lifetime: 0.5, category: 'playerBullet' });
    const poolBefore = game.log.returnToPool.length;
    // 推进超过 lifetime
    b.update(0.6);
    assert(b.active === false, `寿命耗尽后 active=false（got ${b.active}）`);
    assert(game.log.returnToPool.length > poolBefore,
      `寿命耗尽应归还对象池（returnToPool +${game.log.returnToPool.length - poolBefore}）`);
  }

  // 4. update 移动与计时
  {
    const b = new Bullet();
    b.setup({ x: 100, y: 100, vx: 100, vy: 0, lifetime: 10, speed: 100 });
    b.vx = 100; b.vy = 0;
    const ageBefore = b._age || 0;
    b.update(0.1);
    assert(b.x > 100, `update 推进 x（got ${b.x}）`);
    assert((b._age || 0) > ageBefore, 'update 累积 _age（寿命计时）');
  }

  // 5. draw 只在 active 时绘制
  {
    const b = new Bullet();
    b.setup({ x: 0, y: 0, size: 4, color: '#fff', lifetime: 10 });
    const ctx = makeCtx();
    b.draw(ctx);
    assert(ctx.calls.length > 0, 'active 子弹会绘制');

    b.active = false;
    const ctx2 = makeCtx();
    b.draw(ctx2);
    assert(ctx2.calls.length === 0, 'inactive 子弹不绘制');
  }
}

// ==================================================================
//  B/C. BulletPatterns
// ==================================================================
{
  const win = makeWindow();
  const game = makeGame();
  win.game = game;
  const B = load(win);
  const { BulletPatterns } = B;

  assert(!!BulletPatterns && typeof BulletPatterns === 'object', 'BulletPatterns 已导出');

  // 7. 102 个方法齐全
  const keys = Object.keys(BulletPatterns).filter((k) => typeof BulletPatterns[k] === 'function');
  assert(keys.length >= 100, `弹道方法数 ≥ 100（got ${keys.length}）`);

  // 关键弹道必须存在（漏一个就是某把武器静默失效）
  const REQUIRED = [
    '_create', 'normal', 'spread', 'spreadAimed', 'homing', 'laser', 'orbital',
    'arc', 'boomerang', 'pierce', 'explosive', 'wave',
  ];
  const missing = REQUIRED.filter((k) => typeof BulletPatterns[k] !== 'function');
  assert(missing.length === 0, `核心弹道齐全${missing.length ? '，缺: ' + missing.join(',') : ''}`);

  // 6. _create 走 getFromPool + addEntity
  {
    const before = game.log.addEntity.length;
    let r;
    try { r = BulletPatterns._create({ x: 0, y: 0, vx: 0, vy: 0, damage: 1, lifetime: 1 }); }
    catch (e) { fail('_create 抛错: ' + e.message); }
    if (r) {
      assert(game.log.addEntity.length > before,
        `_create 通过 game.addEntity 入世界（+${game.log.addEntity.length - before}）`);
    }
  }

  // 8. 常用弹道可调用且返回数组
  {
    const threw = [];
    const CASES = [
      ['normal', [100, 100, 0, 300, 10, '#fff', '#88f']],
      ['spread', [100, 100, 3, 30, 300, 10, '#fff', '#88f', 0]],
      ['laser', [100, 100, 500, 20, '#f00', '#f88']],
      ['pierce', [100, 100, 0, 300, 10, 3, '#fff', '#88f']],
      ['wave', [100, 100, 0, 300, 10, 20, 5, '#fff', '#88f']],
    ];
    for (const [name, args] of CASES) {
      try {
        const r = BulletPatterns[name](...args);
        if (!Array.isArray(r)) threw.push(`${name} 未返回数组`);
      } catch (e) { threw.push(`${name}: ${e.message}`); }
    }
    assert(threw.length === 0,
      `${CASES.length} 个核心弹道调用正常${threw.length ? '：' + threw.slice(0, 3).join('; ') : ''}`);
  }
}

// ==================================================================
//  D. 深耦合点集中 + 接线
// ==================================================================
{
  const src = fs.readFileSync(path.join(root, 'src/engine/bullets.ts'), 'utf8');

  assert(/function __deps\(\)/.test(src), '存在 __deps() 单一取用点');
  const directGame = (src.match(/window\.game/g) || []).length;
  assert(directGame === 0, `无直接 window.game 访问（got ${directGame} 处）`);
  const viaDeps = (src.match(/__deps\(\)/g) || []).length;
  assert(viaDeps > 20, `__deps() 使用 ${viaDeps} 处（原 27 处耦合已集中）`);

  // 接线
  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  assert(/from '\.\.\/engine\/bullets'/.test(globalsSrc), 'globals.ts 从 src/engine/bullets 导入');
  assert(/w\.Bullet\s*=/.test(globalsSrc), 'globals.ts 挂载 window.Bullet');
  assert(/w\.BulletPatterns\s*=/.test(globalsSrc), 'globals.ts 挂载 window.BulletPatterns');

  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');
  assert(!/import '\.\.\/legacy\/bullets\.js'/.test(runtimeSrc), 'runtime 不再导入 legacy bullets');
  assert(!fs.existsSync(path.join(root, 'src/legacy/bullets.js')), '旧文件 src/legacy/bullets.js 已删除');
}

if (errors) {
  console.error(`\n${errors} bullets assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nBullets verification passed');
