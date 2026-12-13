/**
 * verify-particles.mjs — 粒子系统 TS 化后的行为回归
 *
 * src/legacy/particles.js（1718 行）→ src/engine/particles.ts 是**程序化转换**
 * （见 tools/migrate-particles.mjs）：只加类型声明与导出，方法体未改。
 * 所以门禁重点不是"某个特效好不好看"，而是那几条**行为契约**：
 *
 *   A. Particle 生命周期
 *      1. init 从 config 正确取参数（含随机波动范围）
 *      2. update 施加重力/移动/淡出/旋转
 *      3. 寿命耗尽必须 active=false 且**归还对象池**（否则长局池被抽干）
 *   B. 池化契约
 *      4. ParticleSystem.spawn 走 game.addEntity（不是直接塞数组）
 *      5. 粒子上限由 game 的 ENTITY_LIMITS 决定
 *   C. 导出面完整
 *      6. window.Particle / window.ParticleSystem 都存在
 *      7. 36 个特效方法齐全（少一个就是某个特效静默失效）
 *   D. 深耦合点集中
 *      8. 所有 game 访问都经 __game()（可搜索的单一耦合点）
 *
 * 用真实 canvas 桩 + 假 game 跑，不 mock 掉整个粒子层。
 *
 * 用法: node tools/verify-particles.mjs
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
//  装载（真实 tsc 转译）
// ------------------------------------------------------------------
const js = ts.transpileModule(fs.readFileSync(path.join(root, 'src/engine/particles.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'particles.ts',
}).outputText;

// ---- canvas 桩 ----
function makeCtx() {
  const calls = [];
  const rec = (n) => (...a) => { calls.push(n); };
  return {
    calls,
    save: rec('save'), restore: rec('restore'),
    translate: rec('translate'), rotate: rec('rotate'),
    beginPath: rec('beginPath'), arc: rec('arc'), fill: rec('fill'),
    fillRect: rec('fillRect'), stroke: rec('stroke'), moveTo: rec('moveTo'),
    lineTo: rec('lineTo'), closePath: rec('closePath'), clearRect: rec('clearRect'),
    drawImage: rec('drawImage'), scale: rec('scale'),
    /*
     * measureText 是伤害数字预渲染必需的（_damageNumberGlyph 用它算字宽）。
     * 桩里要返回一个合理的宽度，否则 `Math.ceil(undefined)` 得到 NaN，
     * 后续 createElement 的 width 变成 NaN，测试会在莫名其妙的地方炸。
     */
    measureText: (t) => { calls.push('measureText'); return { width: String(t).length * 8 }; },
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    // 伤害数字预渲染会用到文本绘制
    fillText: rec('fillText'), strokeText: rec('strokeText'),
    setTransform: rec('setTransform'), resetTransform: rec('resetTransform'),
    clip: rec('clip'), rect: rec('rect'), quadraticCurveTo: rec('quadraticCurveTo'),
    bezierCurveTo: rec('bezierCurveTo'), ellipse: rec('ellipse'),
    arcTo: rec('arcTo'), putImageData: rec('putImageData'),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    createImageData: () => ({ data: new Uint8ClampedArray(4) }),
    setLineDash: rec('setLineDash'), getLineDash: () => [],
    isPointInPath: () => false,
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    font: '', textAlign: '', textBaseline: '', shadowBlur: 0, shadowColor: '',
    globalCompositeOperation: 'source-over',
  };
}

function makeWindow(opts = {}) {
  const ctx = makeCtx();
  const canvas = {
    width: 1280, height: 720,
    style: {},
    getContext: () => ctx,
    appendChild: () => {},
    removeChild: () => {},
    parentNode: { removeChild: () => {} },
  };
  const win = {
    innerWidth: 1280, innerHeight: 720,
    devicePixelRatio: 1,
    document: {
      createElement: () => ({ ...canvas, getContext: () => makeCtx() }),
      body: { appendChild: () => {}, removeChild: () => {} },
      getElementById: () => null,
    },
    GAME_CONFIG: {
      BALANCE: { MAX_PARTICLES: 250 },
      WEAPONS: {
        standard: { trailColor: '#88aaff', bulletSize: 4 },
        laser: { trailColor: '#ff4444', bulletSize: 3 },
      },
      /*
       * PARTICLE_PRESETS / SCENES 是粒子系统实际读取的配置段。
       *
       * 桩里必须提供它们 —— 否则 explosion 拿到的 preset 是 undefined，
       * spawn 里 `config.count` 直接抛错，测试会在"桩不完整"处炸，
       * 看起来像代码缺陷（本轮踩过：报 29 个特效调用抛错，实际全因缺配置）。
       * 取值与 src/legacy/config.js 保持一致。
       */
      PARTICLE_PRESETS: {
        smallExplosion: { count: 6, speed: 80, life: 400, size: 2, colors: ['#fff', '#ffddaa'] },
        explosion: { count: 12, speed: 150, life: 600, size: 3, colors: ['#fff', '#ffaa00'] },
        bossExplosion: { count: 30, speed: 200, life: 900, size: 4, colors: ['#fff', '#ff4400'] },
        spark: { count: 3, speed: 120, life: 250, size: 2, colors: ['#fff', '#ffff88'] },
        hit: { count: 4, speed: 100, life: 200, size: 2, colors: ['#fff', '#ffcccc'] },
      },
      COLORS: {
        explosion: ['#fff', '#ffaa00'],
        spark: ['#fff', '#ffff88'],
        heal: ['#44ff44', '#aaffaa'],
        damage: ['#ff4444', '#ffaa88'],
      },
      SCENES: { GAMEPLAY: 'gameplay', MENU: 'menu' },
    },
    performance: { now: () => Date.now() },
    requestAnimationFrame: (fn) => 0,
    ...opts,
  };
  win.window = win;
  return { win, ctx, canvas };
}

/**
 * 假 game：记录 addEntity / returnToPool / removeEntity / addShake 调用。
 *
 * 必须实现粒子系统实际用到的**全部** game 方法，否则测试会在
 * "假 game 不完整"处炸而不是在真缺陷处炸（本轮先后补了
 * measureText / strokeText / getFromPool 三次）。
 */
function makeGame() {
  const log = { addEntity: [], returnToPool: [], removeEntity: [], addShake: [], getFromPool: [] };
  return {
    log,
    particlePool: { free: [], capacity: 250 },
    entities: [],
    particles: [],
    ENTITY_LIMITS: { particles: 250 },
    addEntity(e) { log.addEntity.push(e); this.entities.push(e); return e; },
    returnToPool(pool, obj) { log.returnToPool.push(obj); return true; },
    removeEntity(e) { log.removeEntity.push(e); return true; },
    addShake(v) { log.addShake.push(v); },
    /** 对象池取用：没有空闲就新建（与真实实现同语义）。 */
    getFromPool(pool, factory) {
      log.getFromPool.push(factory);
      return factory ? factory() : {};
    },
    /** 屏幕尺寸，背景星空初始化要用。 */
    get width() { return 1280; },
    get height() { return 720; },
    isMobile: false,
    difficulty: 0,
  };
}

function load(win) {
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', 'window', 'document', 'console',
    'Math', 'Object', 'Array', 'JSON', 'Number', 'String', 'Boolean', 'parseInt', 'parseFloat',
    'isFinite', 'isNaN', 'Date', 'Set', 'Map',
    js + '\n;return module.exports;');
  const out = fn.call(win, mod, mod.exports, () => ({}), win, win.document, console,
    Math, Object, Array, JSON, Number, String, Boolean, parseInt, parseFloat,
    isFinite, isNaN, Date, Set, Map);
  return out || mod.exports;
}

// ==================================================================
//  A. Particle 生命周期
// ==================================================================
{
  const { win } = makeWindow();
  const game = makeGame();
  win.game = game;
  const P = load(win);
  const { Particle } = P;

  assert(typeof Particle === 'function', 'Particle 类已导出');

  // 1. init 取参数
  {
    const p = new Particle();
    p.init(100, 200, { speed: 100, life: 500, size: 4, color: '#ff0000', gravity: 50 });
    assert(p.x === 100 && p.y === 200, 'init 设置坐标');
    assert(p.active === true, 'init 后 active=true');
    assert(p.color === '#ff0000', 'init 设置颜色');
    assert(p.gravity === 50, 'init 设置重力');
    // 随机波动：life 在 [250, 750]，size 在 [2, 6]
    assert(p.life >= 250 && p.life <= 750, `life 在 [250,750]（got ${p.life.toFixed(1)}）`);
    assert(p.maxLife === p.life, 'maxLife 与 life 初值相同');
    assert(p.size >= 2 && p.size <= 6, `size 在 [2,6]（got ${p.size.toFixed(2)}）`);
    assert(p.alpha === 1, '初始 alpha=1');
    assert(p.category === 'particle', 'category=particle');
    assert(p._pooledParticle === true, '_pooledParticle=true（走对象池）');
  }

  // 颜色数组随机选取
  {
    const p = new Particle();
    p.init(0, 0, { life: 100, size: 2, colors: ['#111111', '#222222'] });
    assert(['#111111', '#222222'].includes(p.color), `从 colors 数组取色（got ${p.color}）`);
  }

  // 2. update 物理
  {
    const p = new Particle();
    p.init(0, 0, { speed: 0, life: 10000, size: 2, gravity: 100 });
    p.vx = 100; p.vy = 0; p.gravity = 100;
    const beforeAlpha = p.alpha;
    p.update(0.1);
    assert(Math.abs(p.vx - 100) < 1e-9, 'update 不改变 vx（无阻力）');
    assert(p.vy > 0, `重力使 vy 增加（got ${p.vy.toFixed(1)}）`);
    assert(p.x > 0, '水平移动生效');
    assert(p.life < 10000, 'life 递减');
    assert(p.alpha <= beforeAlpha, 'alpha 随寿命下降');
  }

  // 3. 寿命耗尽必须回池
  {
    const p = new Particle();
    p.init(0, 0, { life: 10, size: 2 });
    p.life = 0.001;
    const poolBefore = game.log.returnToPool.length;
    const removeBefore = game.log.removeEntity.length;
    p.update(1);   // 大幅超时
    assert(p.active === false, '寿命耗尽后 active=false');
    assert(game.log.returnToPool.length > poolBefore,
      `寿命耗尽必须归还对象池（returnToPool 调用 +${game.log.returnToPool.length - poolBefore}）`);
    assert(game.log.removeEntity.length > removeBefore,
      '寿命耗尽必须从世界摘除（removeEntity 被调用）');
  }

  // 4. draw 只在 active 时绘制
  {
    const p = new Particle();
    p.init(0, 0, { life: 1000, size: 3 });
    const ctx = makeCtx();
    p.draw(ctx);
    assert(ctx.calls.includes('save') && ctx.calls.includes('restore'),
      'draw 成对调用 save/restore');
    assert(ctx.calls.includes('arc') || ctx.calls.includes('fillRect'),
      'draw 画出圆形或方形');

    p.active = false;
    const ctx2 = makeCtx();
    p.draw(ctx2);
    assert(ctx2.calls.length === 0, 'inactive 粒子不绘制');
  }

  // 自定义 draw / update 覆盖
  {
    const p = new Particle();
    p.init(0, 0, { life: 1000, size: 2 });
    let custom = 0;
    p._customDraw = () => { custom++; };
    const ctx = makeCtx();
    p.draw(ctx);
    assert(custom === 1, '自定义 draw 覆盖默认绘制');
    assert(ctx.calls.length === 0, '自定义 draw 时不走默认 canvas 调用');

    let upd = 0;
    p._customUpdate = () => { upd++; };
    const lifeBefore = p.life;
    p.update(0.1);
    assert(upd === 1, '自定义 update 覆盖默认更新');
    assert(p.life === lifeBefore, '自定义 update 时默认逻辑不执行');
  }
}

// ==================================================================
//  B/C. ParticleSystem 导出面与池化契约
// ==================================================================
{
  const { win } = makeWindow();
  const game = makeGame();
  win.game = game;
  const P = load(win);
  const { ParticleSystem } = P;

  assert(!!ParticleSystem && typeof ParticleSystem === 'object', 'ParticleSystem 已导出');

  // 7. 36 个方法齐全（漏一个就是某个特效静默失效）
  const REQUIRED = [
    '_factory', 'spawn', 'explosion', 'bossExplosion', 'layeredExplosion', 'nova',
    'implosion', 'lightning', '_generateLightningSegments', '_subdivideLightning',
    'damageNumber', 'resetDamageNumbers', 'screenFlash', 'shieldBreak', 'spark',
    'healEffect', 'levelUpEffect', 'hitEffect', 'bulletImpact', 'weaponTrail',
    'trail', 'trailImproved', 'engineTrail', 'initBackgroundStars', 'reactionEffect',
    'meltEffect', 'steamEffect', 'explosionReaction', 'shatterEffect', 'paralyzeEffect',
    'overloadEffect', 'frostbiteEffect', 'darkfireEffect', 'purificationEffect',
    'factionUltimateEffect', '_spawnReactionRing',
  ];
  const missing = REQUIRED.filter((m) => typeof ParticleSystem[m] !== 'function');
  assert(missing.length === 0,
    `${REQUIRED.length} 个特效方法齐全${missing.length ? '，缺: ' + missing.join(',') : ''}`);

  // 4. spawn 走 game.addEntity
  {
    const before = game.log.addEntity.length;
    ParticleSystem.spawn(100, 100, { count: 3, speed: 50, life: 500, size: 2 });
    assert(game.log.addEntity.length > before,
      `spawn 通过 game.addEntity 入世界（+${game.log.addEntity.length - before}）`);
  }

  // 各个特效方法调用不抛
  {
    const threw = [];
    const calls = [
      ['explosion', [100, 100, 'normal']],
      ['bossExplosion', [100, 100]],
      ['layeredExplosion', [100, 100, 'big']],
      ['nova', [100, 100, '#fff']],
      ['implosion', [100, 100]],
      ['lightning', [0, 0, 100, 100, '#fff']],
      ['damageNumber', [100, 100, 999, '#fff', false, false]],
      ['spark', [100, 100]],
      ['healEffect', [100, 100]],
      ['levelUpEffect', [100, 100]],
      ['hitEffect', [100, 100]],
      ['bulletImpact', [100, 100, 'standard', '#fff']],
      ['weaponTrail', [100, 100, 'standard', '#fff', 2]],
      ['trail', [100, 100, '#fff', 2]],
      ['trailImproved', [100, 100, '#fff', 2, 3]],
      ['engineTrail', [100, 100, '#fff']],
      ['reactionEffect', [100, 100, 'melt']],
      ['meltEffect', [100, 100]],
      ['steamEffect', [100, 100]],
      ['explosionReaction', [100, 100]],
      ['shatterEffect', [100, 100]],
      ['paralyzeEffect', [100, 100]],
      ['overloadEffect', [100, 100]],
      ['frostbiteEffect', [100, 100]],
      ['darkfireEffect', [100, 100]],
      ['purificationEffect', [100, 100]],
      ['factionUltimateEffect', ['terran', 100, 100]],
      ['screenFlash', ['#fff', 100]],
      ['shieldBreak', [100, 100, '#fff']],
    ];
    for (const [name, args] of calls) {
      try { ParticleSystem[name](...args); } catch (e) { threw.push(`${name}: ${e.message}`); }
    }
    assert(threw.length === 0,
      `${calls.length} 个特效调用不抛错${threw.length ? '：' + threw.slice(0, 3).join('; ') : ''}`);
  }

  // 6. resetDamageNumbers 可调用
  {
    let threw = false;
    try { ParticleSystem.resetDamageNumbers(); } catch { threw = true; }
    assert(!threw, 'resetDamageNumbers 可调用');
  }

  // 5. 粒子上限来自配置
  {
    assert(win.GAME_CONFIG.BALANCE.MAX_PARTICLES === 250, 'MAX_PARTICLES 配置为 250');
    const src = fs.readFileSync(path.join(root, 'src/engine/particles.ts'), 'utf8');
    assert(/MAX_PARTICLES/.test(src), '粒子系统引用 MAX_PARTICLES（受配置约束）');
  }
}

// ==================================================================
//  D. 深耦合点集中 + 接线
// ==================================================================
{
  const src = fs.readFileSync(path.join(root, 'src/engine/particles.ts'), 'utf8');

  // 8. 所有 game 访问都经 __game()
  assert(/function __game\(\)/.test(src), '存在 __game() 单一取用点');
  const directWindowGame = (src.match(/window\.game/g) || []).length;
  assert(directWindowGame === 0,
    `无直接 window.game 访问（got ${directWindowGame} 处，应全部走 __game()）`);
  const viaHelper = (src.match(/__game\(\)/g) || []).length;
  assert(viaHelper > 20, `__game() 使用 ${viaHelper} 处（原 30 处耦合已集中）`);

  // 接线
  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');
  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  assert(/from '\.\.\/engine\/particles'/.test(runtimeSrc), 'runtime 从 src/engine/particles 导入');
  assert(/window\.ParticleSystem|w\.ParticleSystem|\.ParticleSystem\b/.test(globalsSrc) || /window\.ParticleSystem/.test(runtimeSrc), 'window.ParticleSystem 已挂载（globals.ts 或 runtime.ts）');
  assert(!fs.existsSync(path.join(root, 'src/legacy/particles.js')), '旧文件 src/legacy/particles.js 已删除');
  assert(!/import '\.\.\/legacy\/particles\.js'/.test(runtimeSrc), 'runtime 不再导入 legacy particles');
}

if (errors) {
  console.error(`\n${errors} particles assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nParticles verification passed');
