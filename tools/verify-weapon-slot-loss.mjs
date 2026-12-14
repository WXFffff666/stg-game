/**
 * verify-weapon-slot-loss.mjs — "武器槽满了再选武器会丢失" 门禁
 *
 * 缺陷（用户报）：武器槽用满之后，再从升级/商店/武器箱选新武器，
 * 那把武器**直接消失** —— 既不进槽位，也不在背包里，等于白选一次。
 *
 * 根因（读代码定位，非猜测）：
 *   skills.js selectWeapon 旧实现先把等级写进 weaponLevels，**再**去查空槽；
 *   查不到只弹一句 toast 就 return。等级已经记了，武器却从没进过槽位，
 *   于是 HUD 上看不见、背包里也找不到（背包列表本来就是按 weaponLevels 生成的，
 *   但装备状态查槽位，所以它会显示成"未装备"——这一半是对的，问题在于
 *   玩家的操作反馈是"我选了却没得到"，而且旧代码在槽满时的 toast 说的是
 *   "请在背包中调整"，可背包里根本没有这把武器）。
 *
 * 修法：语义二分成 A 有槽就装 / B 槽满就进背包仓库（记等级但不装备），
 * 两条都不丢。本门禁通过 vm 执行真实方法体来验证这个行为，而不是读源码字符串。
 *
 * 用法: node tools/verify-weapon-slot-loss.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let errors = 0;
const ok = (m) => console.log('OK: ' + m);
const bad = (m) => { console.error('FAIL: ' + m); errors++; };

const skillsSrc = fs.readFileSync(path.join(root, 'src/legacy/skills.js'), 'utf8');

/** 从源码里抽出某个类方法的函数体（含大括号）。 */
function methodBody(src, name) {
  const re = new RegExp('^\\s{2}' + name + '\\s*\\([^)]*\\)\\s*\\{', 'm');
  const m = re.exec(src);
  if (!m) return null;
  let i = src.indexOf('{', m.index);
  let depth = 0;
  const start = i;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return null;
}

// ------------------------------------------------------------------
//  1. 结构判据：selectWeapon 必须先算槽位、再记账
// ------------------------------------------------------------------
{
  const body = methodBody(skillsSrc, 'selectWeapon');
  if (!body) {
    bad('未找到 selectWeapon 方法体');
  } else {
    const slotIdxAt = body.indexOf('_findEmptySlot');
    // 等级写入点在旧实现里是第一次出现 weaponLevels.set 的位置
    const levelSetAt = body.indexOf('weaponLevels.set');
    if (slotIdxAt < 0) bad('selectWeapon 没有调用 _findEmptySlot（无法判断槽位）');
    else if (levelSetAt < 0) bad('selectWeapon 没有写 weaponLevels（记账路径丢了）');
    else if (slotIdxAt > levelSetAt) {
      bad(`selectWeapon 仍然"先记账后查槽"（查槽位置 ${slotIdxAt} 在记账 ${levelSetAt} 之后）`
        + ' —— 这正是"选了却丢失"的根因');
    } else {
      ok('selectWeapon 先确定槽位、再写 weaponLevels（顺序正确）');
    }
    if (!/tryExpandWeaponSlots/.test(body)) {
      bad('selectWeapon 没有尝试开槽（背包里的「武器槽+1」到此不生效）');
    } else {
      ok('selectWeapon 会先尝试开槽（武器槽+1 生效）');
    }
    // 槽满不得直接 return（那会让下面所有记账/反馈都跳过）
    if (/_findEmptySlot[\s\S]{0,80}slotIdx\s*<\s*0\s*\)\s*\{\s*(if\s*\(window\.ui\)[^}]*toast[^;]*;)?\s*return/.test(body)) {
      bad('selectWeapon 在槽满时直接 return —— 武器会丢失');
    } else {
      ok('selectWeapon 槽满时不提前 return（武器会进背包）');
    }
  }
}

// ------------------------------------------------------------------
//  2. 武器箱路径：同样不得丢
// ------------------------------------------------------------------
{
  const body = methodBody(skillsSrc, '_openWeaponCrate');
  if (!body) bad('未找到 _openWeaponCrate 方法体');
  else {
    if (/_findEmptySlot[\s\S]{0,200}emptySlot\s*<\s*0[\s\S]{0,80}return/.test(body)) {
      bad('_openWeaponCrate 在槽满时直接 return —— 武器会丢失');
    } else if (/weaponLevels\.set/.test(body)) {
      ok('_openWeaponCrate 槽满时仍记入 weaponLevels（不丢）');
    } else {
      bad('_openWeaponCrate 不记入 weaponLevels');
    }
    if (/wCfg[\s\S]{0,60}name/.test(body) && /showToast/.test(body)) {
      ok('_openWeaponCrate 有玩家可见的获得反馈');
    }
  }
}

// ------------------------------------------------------------------
//  3. 行为验真：vm 里跑真实方法体 —— 槽满时选武器后必须"可查到这把武器"
// ------------------------------------------------------------------
{
  const body = methodBody(skillsSrc, 'selectWeapon');
  if (!body) {
    bad('vm: 无 selectWeapon 方法体，跳过行为验证');
  } else {
    const warnings = [];
    const sandbox = {
      console,
      Math, JSON, Array, Object, Number, String, Boolean, Set, Map, Error, isFinite, parseInt, parseFloat,
      GAME_CONFIG: {
        WEAPONS: { w1: { id: 'w1', name: '武器一', icon: '🔫' }, w2: { id: 'w2', name: '武器二', icon: '🔫' } },
        WEAPON_UPGRADE: { maxLevel: 8, descriptions: {} },
      },
      UpgradeTrack: { increment() {} },
      CodexProgressManager: { discoverWeapon() {} },
      window: {
        getWeaponMaxLevel: () => 8,
        ui: { showToast: (m) => warnings.push(m), _markWeaponBarDirty() {} },
        UpgradeTrack: { increment() {} },
        CodexProgressManager: { discoverWeapon() {} },
        // 故意让 tryExpandWeaponSlots 无效（模拟"槽位已到上限"）
        tryExpandWeaponSlots: () => {},
      },
    };
    sandbox.window.window = sandbox.window;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);

    const code = `
      var GAME_CONFIG = arguments[0];
      // 槽全满：2 个槽都占着别的武器
      var weaponSlotsFull = [ { weaponId: 'w1', level: 1 }, { weaponId: 'x', level: 1 } ];
      var wm = {
        weaponSlots: weaponSlotsFull,
        _findEmptySlot: function () { return -1; },
        addWeaponToSlot: function () { throw new Error('不该在有槽位前被调用'); },
      };
      var ctx = {
        weaponLevels: new Map(),
        weaponManager: wm,
        _pendingLevelUps: 0,
        _isChoosing: false,
        _applyWeaponUpgrades: function () {},
        checkFusions: function () { return []; },
        _exitLevelUpScene: function () {},
      };
      var selectWeapon = function (weaponId) ${body};
      selectWeapon.call(ctx, 'w2');
      result = {
        level: ctx.weaponLevels.get('w2'),
        toast: arguments[1].window.ui.__last,
      };
    `;
    sandbox.arguments = null;
    try {
      const captured = [];
      sandbox.window.ui.showToast = (m) => captured.push(m);
      sandbox.window.ui.__last = '';
      const fn = vm.runInContext(
        '(function(GAME_CONFIG, window){ var result = null; ' + code + '; return result; })',
        sandbox,
      );
      const r = fn(sandbox.GAME_CONFIG, sandbox.window);
      sandbox.window.ui.__last = captured.join(' | ');
      r.toast = sandbox.window.ui.__last;
      if (r.level === 1) {
        ok(`vm 行为：槽满时选新武器仍记入 weaponLevels（level=${r.level}）`);
      } else {
        bad(`vm 行为：槽满时选了武器但 weaponLevels 里没有它（level=${r.level}）—— 武器丢失`);
      }
      if (/背包/.test(r.toast || '')) {
        ok(`vm 行为：槽满时提示玩家"已存入背包"（"${String(r.toast).slice(0, 40)}"）`);
      } else {
        bad(`vm 行为：槽满时提示语义不对（"${String(r.toast).slice(0, 60)}"）—— 玩家不知道该去哪儿找`);
      }
    } catch (e) {
      bad('vm 行为脚本异常: ' + e.message);
    }
  }
}

// ------------------------------------------------------------------
//  4. 反向判据：有空槽时必须正常装备（别把修复做成"永远进背包"）
// ------------------------------------------------------------------
{
  const body = methodBody(skillsSrc, 'selectWeapon');
  if (body) {
    const sandbox = {
      console, Math, JSON, Array, Object, Number, String, Boolean, Set, Map, Error,
      GAME_CONFIG: {
        WEAPONS: { w2: { id: 'w2', name: '武器二', icon: '🔫' } },
        WEAPON_UPGRADE: { maxLevel: 8, descriptions: {} },
      },
    };
    sandbox.window = { getWeaponMaxLevel: () => 8, ui: { showToast() {}, _markWeaponBarDirty() {} },
      UpgradeTrack: { increment() {} }, CodexProgressManager: { discoverWeapon() {} }, tryExpandWeaponSlots() {} };
    sandbox.globalThis = sandbox;
    sandbox.UpgradeTrack = sandbox.window.UpgradeTrack;
    sandbox.CodexProgressManager = sandbox.window.CodexProgressManager;
    vm.createContext(sandbox);
    const code = `
      var GAME_CONFIG = arguments[0];
      var equipped = [];
      var wm = {
        weaponSlots: [ null, null ],
        _findEmptySlot: function () { for (var i = 0; i < this.weaponSlots.length; i++) if (!this.weaponSlots[i]) return i; return -1; },
        addWeaponToSlot: function (id, idx) { this.weaponSlots[idx] = { weaponId: id, level: 1 }; equipped.push(id + '@' + idx); },
      };
      var ctx = {
        weaponLevels: new Map(), weaponManager: wm, _pendingLevelUps: 0, _isChoosing: false,
        _applyWeaponUpgrades: function () {}, checkFusions: function () { return []; }, _exitLevelUpScene: function () {},
      };
      var selectWeapon = function (weaponId) ${body};
      selectWeapon.call(ctx, 'w2');
      result = { equipped: equipped, level: ctx.weaponLevels.get('w2') };
    `;
    try {
      const fn = vm.runInContext(
        '(function(GAME_CONFIG){ var result = null; ' + code + '; return result; })', sandbox);
      const r = fn(sandbox.GAME_CONFIG);
      if (r.equipped.length === 1 && r.level === 1) {
        ok(`vm 行为：有空槽时正常装备（${r.equipped[0]}）`);
      } else {
        bad(`vm 行为：有空槽却没装备（equipped=${JSON.stringify(r.equipped)} level=${r.level}）`);
      }
    } catch (e) {
      bad('vm 反向判据异常: ' + e.message);
    }
  }
}

if (errors) {
  console.error(`\n${errors} weapon-slot-loss assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nWeapon slot loss verification passed');
