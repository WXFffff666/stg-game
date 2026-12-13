/**
 * verify-pool-adapters.mjs — legacy 池桥接与注册表
 *
 * src/legacy/pool-adapters.js（153 行）→ src/engine/pool-adapters.ts 是
 * **程序化转换**（见 tools/migrate-pool-adapters.mjs），逻辑一行未改。
 *
 * 但这个模块迁移时发现了一处**断链**（v3.1.25）：
 *   · src/pools/PoolRegistry.ts 实现了 PoolRegistry + 单例 poolRegistry
 *   · pool-adapters 实现了把 legacy 池包装后注册进去的桥接
 *   · main.js / ui.js 的性能面板优先读 window.poolRegistry.listPools()
 *   但 window.poolRegistry **从未被赋值**，registerLegacyPoolAdapters()
 *   **从未被调用** —— 整条链路是死的，桥接层是纯死代码，且没有任何报错。
 *
 * 所以本门禁的第一要务不是"函数存在"，而是**链路真的通了**：
 *
 *   A. 结构：规格表 5 个池、视图契约（name/active/idle/capacity/acquire/
 *      release/stats/clear）齐全
 *   B. 数值口径：idle 取池长度、active 取分类活跃数、capacity 取 BALANCE
 *      且移动端走 *_MOBILE 档（这是"不造假"的关键）
 *   C. 接线：globals 挂 poolRegistry、runtime 调 registerLegacyPoolAdapters
 *   D. 行为：在 vm 里跑真实注册，断言 5 个池都进 registry、重复注册被跳过、
 *      未就绪时返回 false
 *
 * 用法: node tools/verify-pool-adapters.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { tsToScript } from './ts-strip.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

const src = fs.readFileSync(path.join(root, 'src/engine/pool-adapters.ts'), 'utf8');

// ==================================================================
//  A. 结构
// ==================================================================
{
  assert(/function __deps\(\)/.test(src), '存在 __deps() 单一取用点');

  // 5 个池的规格
  for (const pool of ['bulletPool', 'particlePool', 'enemyPool', 'itemPool', 'damageNumberPool']) {
    assert(new RegExp(`key:\\s*'${pool}'`).test(src), `规格表含 ${pool}`);
  }

  // 视图契约
  for (const member of ['name', 'active', 'idle', 'capacity', 'acquire', 'release', 'stats', 'clear']) {
    assert(new RegExp(`\\b${member}\\b`).test(src), `视图实现 ${member}`);
  }

  // 导出函数
  assert(/export function registerLegacyPoolAdapters/.test(src),
    '导出 registerLegacyPoolAdapters');
  // 不应再有求值期副作用（迁移原则：副作用显式化）
  assert(!/^\(function\s*\(\)/m.test(src.replace(/^\s*\/\*[\s\S]*?\*\/\s*$/gm, '')),
    '不再是求值期 IIFE（改为显式导出函数）');
}

// ==================================================================
//  B. 数值口径（"不造假"的关键）
// ==================================================================
{
  // idle 取池的 length
  assert(/typeof p\.length === 'number'/.test(src), 'idle 读池的 length');
  // active：子弹 = 玩家弹 + 敌方弹
  assert(/playerBullets[\s\S]{0,80}enemyBullets/.test(src),
    '子弹 active = playerBullets + enemyBullets');
  // capacity：移动端优先取 *_MOBILE
  assert(/isMobile[\s\S]{0,120}mobileKey[\s\S]{0,80}desktopKey/.test(src),
    'capacity 移动端优先取 *_MOBILE 档');
  // 伤害数字走 ParticleSystem API
  assert(/_countActiveDamageNumbers/.test(src), '伤害数字走 ParticleSystem 计数 API');
  // itemPool / damageNumberPool 容量硬编码与预分配一致
  assert(/return 30;/.test(src), 'itemPool 容量 30（与预分配一致）');
  assert(/return 50;/.test(src), 'damageNumberPool 容量 50（与预分配一致）');
}

// ==================================================================
//  C. 接线（断链修复的核心）
// ==================================================================
{
  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');

  assert(/from '\.\.\/pools\/PoolRegistry'/.test(globalsSrc),
    'globals.ts 从 src/pools/PoolRegistry 导入');
  assert(/w\.poolRegistry\s*=\s*poolRegistry/.test(globalsSrc),
    'globals.ts 挂载 window.poolRegistry（此前从未赋值 = 断链根因）');

  assert(/from '\.\.\/engine\/pool-adapters'/.test(runtimeSrc),
    'runtime.ts 从 src/engine/pool-adapters 导入');
  assert(/registerLegacyPoolAdapters\(\)/.test(runtimeSrc),
    'runtime.ts 调用 registerLegacyPoolAdapters（此前从未调用）');

  /*
   * 注册必须在 startGameRuntime 里（legacy 全部就位之后），
   * 不能放在 globals.ts —— 那里 window.game 还不存在。
   */
  const startAt = runtimeSrc.indexOf('export function startGameRuntime');
  const callAt = runtimeSrc.indexOf('registerLegacyPoolAdapters()');
  assert(startAt >= 0 && callAt > startAt,
    '注册调用位于 startGameRuntime 内（此时 window.game 已就绪）');

  assert(!fs.existsSync(path.join(root, 'src/legacy/pool-adapters.js')),
    '旧文件 src/legacy/pool-adapters.js 已删除');
  assert(!/import '\.\.\/legacy\/pool-adapters\.js'/.test(runtimeSrc),
    'runtime 不再导入 legacy pool-adapters');
}

// ==================================================================
//  D. 行为：在 vm 里跑真实注册
// ==================================================================
{
  const code = tsToScript(path.join(root, 'src/engine/pool-adapters.ts'),
    { expose: ['registerLegacyPoolAdapters'] });

  /** 造一个假 poolRegistry。 */
  function makeRegistry() {
    const pools = new Map();
    return {
      pools,
      registerPool(p) {
        if (pools.has(p.name)) return false;
        pools.set(p.name, p);
        return true;
      },
      getPool(name) { return pools.get(name) || null; },
      listPools() { return [...pools.values()]; },
    };
  }

  /** 造一个假 game。 */
  function makeGame(opts = {}) {
    return {
      isMobile: !!opts.mobile,
      playerBullets: new Array(7).fill({ active: true }),
      enemyBullets: new Array(5).fill({ active: true }),
      particles: new Array(11).fill({ active: true }),
      enemies: new Array(3).fill({ active: true }),
      items: new Array(2).fill({ active: true }),
      // legacy ObjectPool 用 length 表示空闲数
      bulletPool: { length: 40 },
      particlePool: { length: 22 },
      enemyPool: { length: 15 },
      itemPool: { length: 28 },
      damageNumberPool: { length: 44 },
      getFromPool(p) { return { from: 'pool' }; },
      returnToPool() { return true; },
    };
  }

  function makeBalance() {
    return {
      POOL_BULLETS: 200, POOL_BULLETS_MOBILE: 90,
      POOL_PARTICLES: 250, POOL_PARTICLES_MOBILE: 120,
      POOL_ENEMIES: 120, POOL_ENEMIES_MOBILE: 60,
    };
  }

  function runWith({ game, registry, particles }) {
    const sandbox = {
      console: { warn: () => {}, log: () => {}, error: () => {} },
      window: {},
    };
    sandbox.window = sandbox;
    sandbox.window.game = game;
    sandbox.window.poolRegistry = registry;
    sandbox.window.GAME_CONFIG = { BALANCE: makeBalance() };
    sandbox.window.ParticleSystem = particles || {
      _countActiveDamageNumbers: () => 6,
    };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'pool-adapters.js' });
    return sandbox;
  }

  // --- 正常注册：5 个池都进去 ---
  {
    const registry = makeRegistry();
    const game = makeGame();
    const sandbox = runWith({ game, registry });
    const fn = sandbox.registerLegacyPoolAdapters;
    assert(typeof fn === 'function', '注册函数可从沙箱取得');

    let okResult = false;
    try { okResult = fn(); } catch (e) { fail('注册抛错: ' + e.message); }
    assert(okResult === true, '注册返回 true');

    const names = [...registry.pools.keys()].sort();
    const expect = ['bulletPool', 'damageNumberPool', 'enemyPool', 'itemPool', 'particlePool'];
    assert(names.length === 5, `注册了 5 个池（got ${names.length}: ${names.join(',')}）`);
    assert(JSON.stringify(names) === JSON.stringify(expect),
      `池名齐全且正确（${names.join(',')}）`);

    // --- 数值口径核对 ---
    const bullet = registry.getPool('bulletPool');
    assert(bullet.idle === 40, `bulletPool.idle = 池长度 40（got ${bullet.idle}）`);
    assert(bullet.active === 12, `bulletPool.active = 7+5（got ${bullet.active}）`);
    assert(bullet.capacity === 200, `桌面 bulletPool.capacity = 200（got ${bullet.capacity}）`);

    const particle = registry.getPool('particlePool');
    assert(particle.active === 11, `particlePool.active = 11（got ${particle.active}）`);

    const enemy = registry.getPool('enemyPool');
    assert(enemy.active === 3, `enemyPool.active = 3（got ${enemy.active}）`);

    const dmg = registry.getPool('damageNumberPool');
    assert(dmg.active === 6, `damageNumberPool.active 走 ParticleSystem API = 6（got ${dmg.active}）`);
    assert(dmg.capacity === 50, `damageNumberPool.capacity = 50（got ${dmg.capacity}）`);

    // stats() 契约
    const st = bullet.stats();
    assert(st.name === 'bulletPool' && st.active === 12 && st.idle === 40
      && st.capacity === 200 && st.created === 0 && st.dropped === 0,
      `stats() 契约完整（${JSON.stringify(st)}）`);

    // --- 重复注册被跳过 ---
    const before = registry.pools.size;
    fn();
    assert(registry.pools.size === before,
      `重复注册不增加条目（仍 ${before} 个）`);
  }

  // --- 移动端走 *_MOBILE 档 ---
  {
    const registry = makeRegistry();
    const game = makeGame({ mobile: true });
    const sandbox = runWith({ game, registry });
    sandbox.registerLegacyPoolAdapters();

    const bullet = registry.getPool('bulletPool');
    assert(bullet.capacity === 90,
      `移动端 bulletPool.capacity 走 MOBILE 档 = 90（got ${bullet.capacity}）`);
    const enemy = registry.getPool('enemyPool');
    assert(enemy.capacity === 60,
      `移动端 enemyPool.capacity 走 MOBILE 档 = 60（got ${enemy.capacity}）`);
  }

  // --- 未就绪时返回 false（可安全重试）---
  {
    // 没有 game
    {
      const registry = makeRegistry();
      const sandbox = runWith({ game: null, registry });
      let r;
      try { r = sandbox.registerLegacyPoolAdapters(); } catch (e) { fail('无 game 时抛错: ' + e.message); }
      assert(r === false, `无 window.game 时返回 false（got ${r}）`);
    }
    // 没有 registry
    {
      const game = makeGame();
      const sandbox = runWith({ game, registry: null });
      let r;
      try { r = sandbox.registerLegacyPoolAdapters(); } catch (e) { fail('无 registry 时抛错: ' + e.message); }
      assert(r === false, `无 window.poolRegistry 时返回 false（got ${r}）`);
    }
    // registry 形状不对
    {
      const game = makeGame();
      const sandbox = runWith({ game, registry: { foo: 1 } });
      let r;
      try { r = sandbox.registerLegacyPoolAdapters(); } catch (e) { fail('registry 形状不对时抛错: ' + e.message); }
      assert(r === false, `registry 缺 registerPool/getPool 时返回 false（got ${r}）`);
    }
  }

  // --- 池缺失时数值不造假（返回 0，不抛错）---
  {
    const registry = makeRegistry();
    const game = makeGame();
    delete game.bulletPool;
    game.playerBullets = [];
    game.enemyBullets = [];
    const sandbox = runWith({ game, registry });
    let r;
    try { r = sandbox.registerLegacyPoolAdapters(); } catch (e) { fail('池缺失时抛错: ' + e.message); }
    assert(r === true, '池缺失仍能注册其余池');
    const bullet = registry.getPool('bulletPool');
    assert(bullet.idle === 0, `池缺失时 idle = 0（got ${bullet.idle}）`);
    assert(bullet.active === 0, `无活跃子弹时 active = 0（got ${bullet.active}）`);
  }
}

if (errors) {
  console.error(`\n${errors} pool-adapters assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nPool adapters verification passed');
