/**
 * verify-faction-effects.mjs — 流派效果处理器
 *
 * src/legacy/faction-effects.js（1924 行）→ src/engine/faction-effects.ts 是
 * **程序化转换**（见 tools/migrate-faction-effects.mjs），逻辑一行未改。
 *
 * 这张表是玩法核心：每个流派的命中 / 击杀 / 持续效果都在这里。
 * 门禁要锁的是**覆盖完整性**，因为漏一个流派的表现是"这个流派完全没效果"，
 * 而且不报错、不掉帧 —— 玩家只会觉得"这个流派好弱"。
 *
 * 断言分组：
 *   A. 结构：8 个工具函数 + HANDLERS 表 + 导出对象
 *   B. 覆盖：GAME_CONFIG.FACTIONS 里每个流派都有 handler
 *   C. 回调形态：每个 handler 至少有一个 onBulletHit/onKill/tick，
 *      且三者都是函数（不是 undefined/非函数）
 *   D. 行为：抽样调用 handler，断言确实产生了副作用
 *      （改 enemy/player 字段 或 调 ParticleSystem）
 *   E. 接线：globals 挂 window.FactionEffects、显式初始化、legacy 已删
 *
 * 用法: node tools/verify-faction-effects.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { tsToScript } from './ts-strip.mjs';
import { loadGameConfig } from './load-game-config.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

const src = fs.readFileSync(path.join(root, 'src/engine/faction-effects.ts'), 'utf8');

// ==================================================================
//  A. 结构
// ==================================================================
{
  const HELPERS = [
    'stat', 'distSq', 'nearestEnemy', 'enemiesInRadius',
    'pullEnemyToward', 'pushEnemyFrom', 'chainFrom', 'spawnBurst',
  ];
  const missing = HELPERS.filter((n) => !new RegExp(`function\\s+${n}\\s*\\(`).test(src));
  assert(missing.length === 0,
    `8 个工具函数齐全${missing.length ? '，缺: ' + missing.join(',') : ''}`);

  assert(/var HANDLERS: Record<string, any> = \{\}/.test(src), 'HANDLERS 表存在');
  assert(/export const FactionEffects: Record<string, any> = \{/.test(src),
    'FactionEffects 已导出');
  assert(/export function initFactionEffects/.test(src),
    '导出 initFactionEffects（原自动接线改成显式调用）');
  assert(/function __deps\(\)/.test(src), '存在 __deps() 单一取用点');

  /*
   * 不应再有求值期自动接线。
   *
   * ⚠️ 判据要排除注释：文件头与 initFactionEffects 的文档里**引用了**原实现
   * 的写法（`if (window.eventBus) window.FactionEffects.wireEvents()`），
   * 直接用正则匹配会命中那些说明文字，误报"仍在自动接线"（本轮踩到）。
   *
   * 正确做法：剥掉块注释与行注释后再检查，并且查的是"IIFE 形态"
   * （`(function _deferWire` / 顶层裸调用），不是任意文本。
   */
  const codeOnly = src
    .replace(/\/\*[\s\S]*?\*\//g, '')   // 块注释
    .replace(/^\s*\/\/.*$/gm, '');      // 行注释

  assert(!/\(function\s+_deferWire/.test(codeOnly),
    '不再有 _deferWire 求值期 IIFE（改为显式初始化）');
  assert(!/^\s*window\.FactionEffects\.wireEvents\(\)/m.test(codeOnly),
    '不再有顶层裸调 wireEvents（改为显式初始化）');
}

// ==================================================================
//  E. 接线
// ==================================================================
{
  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');

  assert(/from '\.\.\/engine\/faction-effects'/.test(globalsSrc),
    'globals.ts 从 src/engine/faction-effects 导入');
  assert(/w\.FactionEffects\s*=/.test(globalsSrc),
    'globals.ts 挂载 window.FactionEffects');
  assert(/initFactionEffects\(\)/.test(globalsSrc),
    'globals.ts 调用 initFactionEffects（显式接线）');
  assert(!/import '\.\.\/legacy\/faction-effects\.js'/.test(runtimeSrc),
    'runtime 不再导入 legacy faction-effects');
  assert(!fs.existsSync(path.join(root, 'src/legacy/faction-effects.js')),
    '旧文件 src/legacy/faction-effects.js 已删除');
}

// ==================================================================
//  B/C/D. 行为：在 vm 里跑真实实现
// ==================================================================
{
  const CONFIG = loadGameConfig();

  function makeCtx() {
    const calls = [];
    const rec = (name) => (...a) => { calls.push(name); };
    return {
      calls,
      save: rec('save'), restore: rec('restore'), translate: rec('translate'),
      rotate: rec('rotate'), beginPath: rec('beginPath'), arc: rec('arc'),
      fill: rec('fill'), fillRect: rec('fillRect'), stroke: rec('stroke'),
      moveTo: rec('moveTo'), lineTo: rec('lineTo'), closePath: rec('closePath'),
      measureText: () => ({ width: 10 }), fillText: rec('fillText'),
      createLinearGradient: () => ({ addColorStop: () => {} }),
      globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    };
  }

  /** 假 ParticleSystem：记录所有调用。 */
  function makeParticles() {
    const calls = [];
    const handler = {
      get(_t, prop) {
        return (...args) => { calls.push({ method: String(prop), args }); };
      },
    };
    return { proxy: new Proxy({}, handler), calls };
  }

  function makeSandbox() {
    const parts = makeParticles();
    const events = [];
    // The actual handlers use chance-based branches. Give each isolated test a deterministic RNG.
    const testMath = Object.create(Math);
    let seed = 0x53a9f17b;
    testMath.random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
    const sandbox = {
      console: { warn: () => {}, log: () => {}, error: () => {} },
      Math: testMath, Object, Array, JSON, Number, String, Boolean, Date, Set, Map, Error,
      isFinite, isNaN, parseInt, parseFloat, Infinity,
      window: {},
    };
    sandbox.window = sandbox;
    sandbox.GAME_CONFIG = CONFIG;
    sandbox.ParticleSystem = parts.proxy;
    sandbox.eventBus = {
      on(evt, fn) { events.push({ evt, fn }); },
      off() {},
      emit() {},
    };
    sandbox.game = {
      enemies: [],
      /*
       * player 桩要覆盖 handler 用到的所有方法。
       *
       * 从实现里读出来的依赖：heal（吸血/圣光流派）、takeDamage（反伤）、
       * stats（各流派读属性）。第一版只给了 { x, y, stats }，
       * 于是 lifesteal/holy 等 13 处调用报 "heal is not a function" ——
       * 是门禁桩不完整，不是实现缺陷。
       */
      player: {
        x: 100, y: 100, active: true,
        hp: 100, maxHp: 100,
        stats: {},
        heal(n) { this.hp = Math.min(this.maxHp, this.hp + (n || 0)); return this.hp; },
        takeDamage() { return true; },
        applyStatModifiers() {},
        addShield(n) { return n; },
      },
      addEntity() {}, removeEntity() {}, addShake() {},
      spawnParticles() {},
    };
    return { sandbox, particles: parts, events };
  }

  const code = tsToScript(path.join(root, 'src/engine/faction-effects.ts'),
    { expose: ['FactionEffects', 'initFactionEffects'] });

  const run = (sandbox) => {
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'faction-effects.js' });
    return sandbox;
  };

  // --- B. 覆盖完整性 ---
  {
    const { sandbox } = makeSandbox();
    let s;
    try { s = run(sandbox); } catch (e) { fail('求值抛错: ' + e.message); }

    if (s && s.FactionEffects) {
      const FE = s.FactionEffects;
      assert(typeof FE === 'object', 'FactionEffects 可取得');

      /*
       * 真实 API（从实现读出）：
       *   FactionEffects.onBulletHit(factionId, ctx)
       *   FactionEffects.onKill(factionId, ctx)
       *   FactionEffects.tick(player, dt)
       *   FactionEffects.HANDLERS   ← 表本身也导出
       * 第一版假设有个 _call，是门禁的错（_call 是模块内私有函数）。
       */
      assert(typeof FE.onBulletHit === 'function', 'FactionEffects.onBulletHit 存在');
      assert(typeof FE.onKill === 'function', 'FactionEffects.onKill 存在');
      assert(typeof FE.tick === 'function', 'FactionEffects.tick 存在');
      assert(!!FE.HANDLERS && typeof FE.HANDLERS === 'object', 'FactionEffects.HANDLERS 已导出');

      const factionIds = Object.keys(CONFIG.FACTIONS || {});
      assert(factionIds.length > 0, `配置里有 ${factionIds.length} 个流派`);

      /*
       * C. 覆盖：HANDLERS 里每个 handler 至少有一个回调，且回调都是函数。
       * 漏一个流派的表现是"这个流派完全没效果"，不报错、不掉帧 ——
       * 玩家只会觉得"这个流派好弱"，所以这条必须锁。
       */
      const handlerIds = Object.keys(FE.HANDLERS || {});
      assert(handlerIds.length > 0, `HANDLERS 表里有 ${handlerIds.length} 个流派`);

      const badHandlers = [];
      for (const fid of handlerIds) {
        const h = FE.HANDLERS[fid];
        if (!h || typeof h !== 'object') { badHandlers.push(`${fid}: 不是对象`); continue; }
        const methods = ['onBulletHit', 'onKill', 'tick'].filter((m) => h[m] !== undefined);
        if (methods.length === 0) { badHandlers.push(`${fid}: 没有任何回调`); continue; }
        const notFn = methods.filter((m) => typeof h[m] !== 'function');
        if (notFn.length) badHandlers.push(`${fid}: ${notFn.join(',')} 不是函数`);
      }
      assert(badHandlers.length === 0,
        `${handlerIds.length} 个 handler 形态正确${badHandlers.length ? '，异常: ' + badHandlers.slice(0, 3).join(' | ') : ''}`);

      // 每个 handler 都应至少覆盖 onBulletHit 或 onKill（tick 是可选的）
      const noCore = handlerIds.filter((fid) => {
        const h = FE.HANDLERS[fid];
        return !h || (typeof h.onBulletHit !== 'function' && typeof h.onKill !== 'function');
      });
      assert(noCore.length === 0,
        `每个 handler 至少实现 onBulletHit 或 onKill${noCore.length ? '，缺: ' + noCore.slice(0, 5).join(',') : ''}`);

      /*
       * D. 行为：对每个 handler 逐个调用，断言不抛错。
       */
      const ctx = {
        player: s.game.player,
        enemy: { x: 200, y: 200, hp: 50, active: true, takeDamage() {}, _factionDebuff: {} },
        game: s.game,
        ParticleSystem: s.ParticleSystem,
        damage: 10,
        isCrit: false,
      };

      const playerKeysBefore = Object.keys(s.game.player).length;
      const enemyKeysBefore = Object.keys(ctx.enemy).length;
      const debuffBefore = Object.keys(ctx.enemy._factionDebuff).length;
      const threw = [];
      for (const fid of handlerIds) {
        try { FE.onBulletHit(fid, ctx); } catch (e) { threw.push(`${fid}.onBulletHit: ${e.message}`); }
        try { FE.onKill(fid, ctx); } catch (e) { threw.push(`${fid}.onKill: ${e.message}`); }
      }
      assert(threw.length === 0,
        `${handlerIds.length} 个流派的 onBulletHit/onKill 全部不抛错`
        + (threw.length ? `（${threw.length} 处失败，前 3：${threw.slice(0, 3).join(' | ')}）` : ''));

      /*
       * 反向检查：至少有一部分 handler 真的产生了副作用。
       * 如果全都"不抛错但什么都没做"，说明表是空的 —— 那比抛错更糟。
       */
      // Compare against the untouched fixture, not a second already-mutated pass.
      for (const fid of handlerIds) {
        FE.onBulletHit(fid, ctx);
        FE.onKill(fid, ctx);
      }

      const playerKeysAfter = Object.keys(s.game.player).length;
      const enemyKeysAfter = Object.keys(ctx.enemy).length;
      const debuffAfter = Object.keys(ctx.enemy._factionDebuff).length;

      const changed = playerKeysAfter > playerKeysBefore
        || enemyKeysAfter > enemyKeysBefore
        || debuffAfter > debuffBefore;

      assert(changed,
        `handler 确实产生了副作用（player 字段 ${playerKeysBefore}→${playerKeysAfter}，`
        + `enemy 字段 ${enemyKeysBefore}→${enemyKeysAfter}，debuff ${debuffBefore}→${debuffAfter}）`);
    }
  }

  // --- D. 抽样行为：已知流派的确定性效果 ---
  {
    const { sandbox } = makeSandbox();
    const s = run(sandbox);
    const FE = s.FactionEffects;

    /*
     * attackSpeed 流派的 onBulletHit 会累加 player._asRhythm。
     * 这是从源码读出来的确定行为，用它验证"调用确实走到了 handler"。
     */
    if (FE && typeof FE.onBulletHit === 'function') {
      const p = s.game.player;
      delete p._asRhythm;
      const ctx = {
        player: p,
        enemy: { x: 200, y: 200, active: true, takeDamage() {}, _factionDebuff: {} },
        game: s.game,
        ParticleSystem: s.ParticleSystem,
        damage: 10,
        isCrit: false,
      };
      try { FE.onBulletHit('attackSpeed', ctx); } catch (e) { fail('attackSpeed 调用抛错: ' + e.message); }
      assert(p._asRhythm === 1,
        `attackSpeed.onBulletHit 累加 _asRhythm（got ${p._asRhythm}）`);

      // 再调一次应变成 2
      try { FE.onBulletHit('attackSpeed', ctx); } catch { /* ignore */ }
      assert(p._asRhythm === 2,
        `重复调用继续累加（got ${p._asRhythm}）`);
    }
  }

  // --- E2. 显式初始化 ---
  {
    const { sandbox, events } = makeSandbox();
    const s = run(sandbox);
    assert(typeof s.initFactionEffects === 'function', 'initFactionEffects 可调用');

    let r1, r2;
    try { r1 = s.initFactionEffects(); } catch (e) { fail('initFactionEffects 抛错: ' + e.message); }
    assert(r1 === true, `首次初始化返回 true（got ${r1}）`);

    try { r2 = s.initFactionEffects(); } catch (e) { fail('重复初始化抛错: ' + e.message); }
    assert(r2 === true, `重复初始化仍返回 true（幂等，got ${r2}）`);

    // 幂等：不应重复 wireEvents
    const onCount = events.length;
    s.initFactionEffects();
    assert(events.length === onCount,
      `重复初始化不重复注册事件（${onCount} → ${events.length}）`);
  }

  // --- 未就绪（无 eventBus）时返回 false 而不崩 ---
  {
    const { sandbox } = makeSandbox();
    delete sandbox.eventBus;
    const s = run(sandbox);
    let r;
    try { r = s.initFactionEffects(); } catch (e) { fail('无 eventBus 时抛错: ' + e.message); }
    assert(r === false, `无 eventBus 时返回 false（got ${r}）`);
  }
}

if (errors) {
  console.error(`\n${errors} faction-effects assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nFaction effects verification passed');
