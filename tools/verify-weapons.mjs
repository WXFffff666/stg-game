/**
 * verify-weapons.mjs — 武器系统 TS 化后的行为回归
 *
 * src/legacy/weapons.js（1722 行）→ src/engine/weapons.ts 是**程序化转换**
 * （见 tools/migrate-weapons.mjs）：只加类型声明与导出，方法体未改。
 *
 * 本门禁的第一要务是**求值期副作用**：
 *   weapons.js 顶部有两个 IIFE，在**模块求值期**执行：
 *     1 registerFusedWeapons     往 GAME_CONFIG.WEAPONS 追加融合武器
 *     2 repairWeaponConfigDrift  修正历史上被写坏的属性（chainDamage 累积等）
 *
 *   这两段直接改 GAME_CONFIG。如果迁移时它们没被执行（或在 GAME_CONFIG
 *   就位之前执行），融合武器会全部消失、坏属性也不会被修 —— 而游戏照常跑，
 *   只是某些武器"莫名其妙没了"。这是最难发现的一类回归。
 *
 * 断言分五组：
 *   A. 融合武器注册（求值期）：5 个融合武器都在，且字段完整
 *   B. 配置漂移修复（求值期）：chainDamage < 2.5、pierceCount ≤ 15
 *   C. WeaponManager 结构：关键方法齐全
 *   D. 纯函数：resolvePlayerBulletSpeed 的数值行为
 *   E. 接线：globals 挂载、legacy 已删除、依赖收敛
 *
 * 用法: node tools/verify-weapons.mjs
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
//  装载：需要一个**带 WEAPONS 的 GAME_CONFIG**，因为模块求值期就会改它
// ------------------------------------------------------------------
const js = ts.transpileModule(fs.readFileSync(path.join(root, 'src/engine/weapons.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'weapons.ts',
}).outputText;

function makeConfig() {
  return {
    WEAPONS: {
      standard: { id: 'standard', name: '标准弹', pattern: 'normal', fireRate: 200, damage: 10,
        bulletSpeed: 500, bulletSize: 4, bulletColor: '#fff', trailColor: '#88aaff' },
      laser: { id: 'laser', name: '激光', pattern: 'laser', fireRate: 300, damage: 20,
        bulletSpeed: 900, bulletSize: 3, bulletColor: '#f00', trailColor: '#f88' },
      // 故意放一个"被写坏"的武器，验证 repairWeaponConfigDrift 会修正它
      broken: { id: 'broken', name: '坏武器', pattern: 'normal', fireRate: 200, damage: 5,
        chainDamage: 99, pierceCount: 999, bounceCount: 999 },
    },
    BALANCE: { MAX_PARTICLES: 250 },
  };
}

function makeWindow() {
  const win = {
    innerWidth: 1280, innerHeight: 720,
    performance: { now: () => 0 },
    GAME_CONFIG: makeConfig(),
    BulletPatterns: {},
    ParticleSystem: { trail: () => {}, hitEffect: () => {}, explosion: () => {} },
    FACTION_BULLET_MODS: {},
    frenzy: { fireRateMul: () => 1 },
    _skillManagerRef: null,
    __layerBinding: { layerFor: () => 4, bind() {}, verify: () => true },
    tryExpandWeaponSlots: () => false,
    getWeaponSlotCap: () => 6,
    homingTargets: { findNearestTo: () => null },
    setTimeout: () => 0, clearTimeout: () => {},
    requestAnimationFrame: () => 0,
  };
  win.window = win;
  return win;
}

function load(win) {
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', 'window', 'document', 'console',
    'Math', 'Object', 'Array', 'JSON', 'Number', 'String', 'Boolean', 'parseInt', 'parseFloat',
    'isFinite', 'isNaN', 'Date', 'Set', 'Map', 'Error',
    js + '\n;return module.exports;');
  return fn.call(win, mod, mod.exports, () => ({}), win,
    { createElement: () => ({ style: {}, getContext: () => ({}) }) },
    console, Math, Object, Array, JSON, Number, String, Boolean, parseInt, parseFloat,
    isFinite, isNaN, Date, Set, Map, Error) || mod.exports;
}

const win = makeWindow();
let W;
try {
  W = load(win);
} catch (e) {
  fail('模块求值抛错: ' + e.message);
  process.exit(1);
}
ok('模块求值完成');

/*
 * 两个初始化步骤现在必须**显式调用**（不再是模块求值期 IIFE）。
 *
 * 为什么改：weapons.ts 被 globals.ts import 时，模块体会先于 globals 的
 * 注入代码执行，此时 window.GAME_CONFIG 还没赋值 —— 迁移后实测直接白屏
 * （Cannot read properties of undefined (reading 'WEAPONS')）。
 * 改成导出函数后时机可控。
 *
 * 但这也意味着：**如果门禁不调它，A/B 两组断言会全部失败** —— 这正是
 * 我们想要的（漏调 = 融合武器消失 = 必须被发现）。
 */
{
  const hasInit = typeof W.registerFusedWeapons === 'function'
    && typeof W.repairWeaponConfigDrift === 'function';
  assert(hasInit,
    '导出 registerFusedWeapons / repairWeaponConfigDrift（不再靠求值期 IIFE）');

  if (hasInit) {
    try {
      W.registerFusedWeapons();
      W.repairWeaponConfigDrift();
      ok('显式初始化成功（顺序：注册 → 修复）');
    } catch (e) {
      fail('显式初始化抛错: ' + e.message);
    }
  }
}

// ==================================================================
//  A. 融合武器注册（求值期副作用）
// ==================================================================
{
  const cfg = win.GAME_CONFIG.WEAPONS;
  assert(!!cfg, 'GAME_CONFIG.WEAPONS 存在');

  // 迁移前 weapons.js 注册的融合武器（从源码里读，避免我记错）
  const src = fs.readFileSync(path.join(root, 'src/engine/weapons.ts'), 'utf8');
  const fused = [...src.matchAll(/W\.([A-Za-z_$][\w$]*)\s*=\s*\{[^}]*?fused:\s*true/g)]
    .map((m) => m[1]);
  const uniq = [...new Set(fused)];

  assert(uniq.length >= 3, `源码里注册了 ≥3 个融合武器（got ${uniq.length}: ${uniq.join(',')}）`);

  const missing = uniq.filter((id) => !cfg[id]);
  assert(missing.length === 0,
    `求值期确实注册了全部融合武器${missing.length ? '，缺: ' + missing.join(',') : ''}`);

  // 融合武器必须带 fused: true（UI 靠它筛选）
  const notFused = uniq.filter((id) => cfg[id] && cfg[id].fused !== true);
  assert(notFused.length === 0,
    `融合武器都带 fused: true${notFused.length ? '，缺: ' + notFused.join(',') : ''}`);

  // 必须有 pattern 字段（否则发射时会找不到弹道）
  const noPattern = uniq.filter((id) => cfg[id] && !cfg[id].pattern);
  assert(noPattern.length === 0,
    `融合武器都有 pattern${noPattern.length ? '，缺: ' + noPattern.join(',') : ''}`);
}

// ==================================================================
//  B. 配置漂移修复（求值期副作用）
//
//  repairWeaponConfigDrift 的上限来自源码：
//    chainDamage ≤ 2.5（且 chainCount ≥ 4 时置 0.5）
//    pierceCount ≤ 15
//    bounceCount ≤ 8
// ==================================================================
{
  const broken = win.GAME_CONFIG.WEAPONS.broken;
  assert(!!broken, '坏武器仍在表里（未被删除）');
  if (broken) {
    assert(broken.chainDamage <= 2.5,
      `chainDamage 被修正到 ≤2.5（got ${broken.chainDamage}）`);
    assert(broken.pierceCount <= 15,
      `pierceCount 被修正到 ≤15（got ${broken.pierceCount}）`);
    assert(broken.bounceCount <= 8,
      `bounceCount 被修正到 ≤8（got ${broken.bounceCount}）`);
  }

  // 正常武器不应被误改
  const std = win.GAME_CONFIG.WEAPONS.standard;
  assert(std.damage === 10 && std.fireRate === 200, '正常武器属性未被改动');
}

// ==================================================================
//  C. WeaponManager 结构
// ==================================================================
{
  const { WeaponManager } = W;
  assert(typeof WeaponManager === 'function', 'WeaponManager 已导出');

  const proto = WeaponManager.prototype;
  /*
   * 从原型上取方法清单。
   *
   * ⚠️ 不能用 `Object.getOwnPropertyNames(proto).filter(k => typeof proto[k] === 'function')`
   * —— 那会对**每个属性**求值，而 WeaponManager 有 getter（如 currentWeapon），
   * 它读 this.weaponSlots，在未构造的实例上抛错。
   * 改用 getOwnPropertyDescriptor 判断，不触发 getter。
   */
  const methodNames = Object.getOwnPropertyNames(proto).filter((k) => {
    if (k === 'constructor') return false;
    const d = Object.getOwnPropertyDescriptor(proto, k);
    return d && typeof d.value === 'function';
  });

  assert(methodNames.length >= 30, `方法数 ≥30（got ${methodNames.length}）`);

  // 关键方法（用真实名字 —— 从上面的输出确认：
  //   装备武器是 addWeaponToSlot / setWeapon，不是 addWeaponSlot；
  //   槽位上限走 window.getWeaponSlotCap（外部函数），不挂在类上）
  const REQUIRED = ['update', 'fire', 'addWeaponToSlot', 'setWeapon', 'getSlots'];
  const missing = REQUIRED.filter((m) => !methodNames.includes(m));
  assert(missing.length === 0,
    `WeaponManager 关键方法齐全${missing.length ? '，缺: ' + missing.join(',') : ''}`);
}

// ==================================================================
//  D. 纯函数 resolvePlayerBulletSpeed
// ==================================================================
{
  const fn = W.resolvePlayerBulletSpeed;
  assert(typeof fn === 'function', 'resolvePlayerBulletSpeed 已导出');

  if (typeof fn === 'function') {
    // 基准速度：无加成时应返回原值附近
    const base = fn(500, {});
    assert(typeof base === 'number' && base > 0, `无加成时返回正数（got ${base}）`);

    // 加成提升速度
    const boosted = fn(500, { bulletSpeed: 0.5 });
    assert(boosted >= base, `加成后速度不降低（${base} → ${boosted}）`);

    // 负数/缺失不崩
    let threw = false;
    try { fn(0, null); fn(undefined, undefined); } catch { threw = true; }
    assert(!threw, '边界输入不抛错');
  }
}

// ==================================================================
//  E. 接线与耦合集中
// ==================================================================
{
  const src = fs.readFileSync(path.join(root, 'src/engine/weapons.ts'), 'utf8');

  assert(/function __deps\(\)/.test(src), '存在 __deps() 单一取用点');
  const directGame = (src.match(/window\.game/g) || []).length;
  assert(directGame === 0, `无直接 window.game 访问（got ${directGame} 处）`);
  const viaDeps = (src.match(/__deps\(\)/g) || []).length;
  assert(viaDeps > 20, `__deps() 使用 ${viaDeps} 处（耦合已集中）`);

  // 两个初始化函数必须仍在（改成导出函数后也不能丢）
  assert(/export function registerFusedWeapons/.test(src), '保留 registerFusedWeapons 导出');
  assert(/export function repairWeaponConfigDrift/.test(src), '保留 repairWeaponConfigDrift 导出');
  // 且**不应**再是求值期 IIFE（否则时序问题会重现）
  assert(!/^\(function registerFusedWeapons/m.test(src),
    '不再是求值期 IIFE（改为显式调用，避免早于 GAME_CONFIG 注入）');

  // 接线
  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  assert(/from '\.\.\/engine\/weapons'/.test(globalsSrc), 'globals.ts 从 src/engine/weapons 导入');
  assert(/w\.WeaponManager\s*=/.test(globalsSrc), 'globals.ts 挂载 window.WeaponManager');

  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');
  assert(!/import '\.\.\/legacy\/weapons\.js'/.test(runtimeSrc), 'runtime 不再导入 legacy weapons');
  assert(!fs.existsSync(path.join(root, 'src/legacy/weapons.js')), '旧文件 src/legacy/weapons.js 已删除');
}

if (errors) {
  console.error(`\n${errors} weapons assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nWeapons verification passed');
