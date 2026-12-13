/**
 * verify-secondary-factions.mjs — 附加流派系统
 *
 * src/legacy/secondary-factions.js（341 行）→ src/engine/secondary-factions.ts
 * 是**程序化转换**（见 tools/migrate-secondary-factions.mjs），逻辑一行未改。
 *
 * 这个系统的玩法契约必须锁死，因为它直接影响数值平衡：
 *
 *   A. 数量上限：本局最多 3 个副流派
 *   B. 被动衰减：副流派只获得 PASSIVE_SCALE(0.5) 的数值
 *   C. 双路径解锁：金币（20000/40000/80000）或 Boss 击杀（3/6/9）
 *   D. 乘数型字段：attack/attackSpeed/critMult/bulletSize/spreadMult
 *      必须转成 multiply 增量 ((v-1)*scale)，**不能直接当 add**
 *      —— 这条最容易写错，写错会让副流派强度翻倍或归零
 *   E. 合法性：不能附加主流派、不能重复附加
 *   F. 接线：globals 挂 window.SecondaryFactionSystem
 *
 * 用法: node tools/verify-secondary-factions.mjs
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

const src = fs.readFileSync(path.join(root, 'src/engine/secondary-factions.ts'), 'utf8');

// ==================================================================
//  A. 常量与结构
// ==================================================================
{
  assert(/MAX_SECONDARY_FACTIONS\s*=\s*3/.test(src), '数量上限 = 3');
  assert(/PASSIVE_SCALE\s*=\s*0\.5/.test(src), '被动衰减系数 = 0.5');
  assert(/UNLOCK_GOLD_COSTS\s*=\s*\[20000,\s*40000,\s*80000\]/.test(src),
    '金币解锁代价 [20000, 40000, 80000]');
  assert(/UNLOCK_BOSS_THRESHOLDS\s*=\s*\[3,\s*6,\s*9\]/.test(src),
    'Boss 解锁阈值 [3, 6, 9]');

  // 乘数型字段清单（D 组的依据）
  for (const stat of ['attack', 'attackSpeed', 'critMult', 'bulletSize', 'spreadMult']) {
    assert(new RegExp(`MULTIPLIER_STATS[\\s\\S]{0,200}${stat}:\\s*true`).test(src),
      `MULTIPLIER_STATS 含 ${stat}`);
  }

  assert(/function __deps\(\)/.test(src), '存在 __deps() 单一取用点');
  assert(/export const SecondaryFactionSystemInstance/.test(src), '导出单例');
}

// ==================================================================
//  F. 接线
// ==================================================================
{
  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');

  assert(/from '\.\.\/engine\/secondary-factions'/.test(globalsSrc),
    'globals.ts 从 src/engine/secondary-factions 导入');
  assert(/w\.SecondaryFactionSystem\s*=/.test(globalsSrc),
    'globals.ts 挂载 window.SecondaryFactionSystem');
  assert(!/import '\.\.\/legacy\/secondary-factions\.js'/.test(runtimeSrc),
    'runtime 不再导入 legacy secondary-factions');
  assert(!fs.existsSync(path.join(root, 'src/legacy/secondary-factions.js')),
    '旧文件 src/legacy/secondary-factions.js 已删除');
}

// ==================================================================
//  B/C/D/E. 行为验证（vm 里跑真实实现）
// ==================================================================
{
  const code = tsToScript(path.join(root, 'src/engine/secondary-factions.ts'),
    { expose: ['SecondaryFactionSystemInstance'] });

  function makeSandbox(overrides = {}) {
    const sandbox = {
      console: { warn: () => {}, log: () => {}, error: () => {} },
      isFinite,
      window: {},
      ...overrides,
    };
    sandbox.window = sandbox;

    sandbox.GAME_CONFIG = {
      FACTIONS: {
        attackSpeed: { baseStats: { attack: 1.2, attackSpeed: 1.3, hp: 120 } },
        counter: { baseStats: { attack: 1.15, critMult: 1.5, defense: 0.1 } },
        crit: { baseStats: { attack: 1.1, critRate: 0.15 } },
        fire: { baseStats: { attack: 1.25, bulletSize: 1.2 } },
        ice: { baseStats: { attack: 1.05, spreadMult: 1.4 } },
      },
    };
    // 玩家：主流派 attackSpeed
    sandbox.game = {
      player: {
        factionId: 'attackSpeed',
        stats: {},
        _modifiers: { attack: [], attackSpeed: [], hp: [], critMult: [], defense: [], critRate: [], bulletSize: [], spreadMult: [] },
        _addModifier(mod) { (this._modifiers[mod.stat] = this._modifiers[mod.stat] || []).push(mod); },
        _removeModifier(mod) {
          const arr = this._modifiers[mod.stat];
          if (!arr) return;
          const i = arr.indexOf(mod);
          if (i >= 0) arr.splice(i, 1);
        },
      },
      _bossKills: 0,
    };
    sandbox._getInRunGold = () => 0;
    return sandbox;
  }

  const run = (sandbox) => {
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'secondary-factions.js' });
    return sandbox.SecondaryFactionSystemInstance;
  };

  // --- 单例可用 ---
  {
    const sandbox = makeSandbox();
    const sys = run(sandbox);
    assert(!!sys && typeof sys === 'object', '单例可从沙箱取得');
    assert(Array.isArray(sys.secondaryFactions), 'secondaryFactions 是数组');
    assert(sys.secondaryFactions.length === 0, '初始没有副流派');

    // refresh 读主流派
    const fid = sys.refresh();
    assert(fid === 'attackSpeed', `refresh 读到主流派 attackSpeed（got ${fid}）`);
  }

  // --- E. 合法性：不能加主流派 / 不能重复 / 不能加不存在 ---
  {
    const sandbox = makeSandbox();
    const sys = run(sandbox);
    sys.refresh();

    assert(sys._canAddFaction('attackSpeed') === false, '不能附加主流派');
    assert(sys._canAddFaction('counter') === true, '可以附加其它流派');
    assert(sys._canAddFaction('nonexistent') === false, '不能附加不存在的流派');
    assert(sys._canAddFaction(null) === false, '不能附加 null');
  }

  // --- A. 数量上限 3 ---
  {
    const sandbox = makeSandbox();
    const sys = run(sandbox);
    sys.refresh();
    assert(sys._nextSlot() === 0, '初始槽位 0');
    sys.secondaryFactions.push('counter');
    assert(sys._nextSlot() === 1, '1 个后槽位 1');
    sys.secondaryFactions.push('crit');
    assert(sys._nextSlot() === 2, '2 个后槽位 2');
    sys.secondaryFactions.push('fire');
    assert(sys._nextSlot() === -1, '3 个后已满（返回 -1）');
  }

  // --- C. 双路径解锁 ---
  {
    const sandbox = makeSandbox();
    const sys = run(sandbox);
    sys.refresh();

    // 没钱没 Boss → 不可解锁
    sandbox._getInRunGold = () => 0;
    sandbox.game._bossKills = 0;
    let st = sys.canUnlock('counter');
    assert(st && st.affordable === false,
      `0 金币 0 Boss 时不可解锁（got affordable=${st && st.affordable}）`);

    // 金币路径：20000 够第 1 个
    sandbox._getInRunGold = () => 20000;
    st = sys.canUnlock('counter');
    assert(st && st.affordable === true,
      `20000 金币可解锁第 1 个（got affordable=${st && st.affordable}）`);
    assert(st.goldNeeded === 20000, `第 1 个金币代价 20000（got ${st.goldNeeded}）`);

    // Boss 路径：3 个够第 1 个
    sandbox._getInRunGold = () => 0;
    sandbox.game._bossKills = 3;
    st = sys.canUnlock('counter');
    assert(st && st.affordable === true,
      `3 个 Boss 也可解锁第 1 个（双路径，got affordable=${st && st.affordable}）`);
    assert(st.bossNeeded === 3, `第 1 个 Boss 阈值 3（got ${st.bossNeeded}）`);

    // 第 2 个槽位代价更高
    sys.secondaryFactions.push('counter');
    sandbox._getInRunGold = () => 20000;   // 只够第 1 个
    sandbox.game._bossKills = 0;
    st = sys.canUnlock('crit');
    assert(st && st.affordable === false,
      `第 2 个需要 40000，20000 不够（got affordable=${st && st.affordable}）`);
    assert(st.goldNeeded === 40000, `第 2 个金币代价 40000（got ${st.goldNeeded}）`);
    assert(st.bossNeeded === 6, `第 2 个 Boss 阈值 6（got ${st.bossNeeded}）`);
  }

  // --- B/D. 被动衰减 + 乘数型字段转 multiply ---
  {
    const sandbox = makeSandbox();
    const sys = run(sandbox);
    sys.refresh();

    /*
     * 应用入口的真实名字是 applyEffects（不是 applyPassives）。
     * 这里保留"逐个试"的写法，因为它是从实现里读出来的候选集，
     * 将来若改名，门禁会直接报"未找到"而不是静默跳过。
     */
    const applyName = ['applyEffects', 'applyPassives', 'applySecondaryPassives', '_applyPassives']
      .find((n) => typeof sys[n] === 'function');
    assert(!!applyName, `存在应用被动的入口（${applyName || '未找到'}）`);

    if (applyName) {
      const player = sandbox.game.player;
      /*
       * applyEffects 的前置条件（从实现里读出来的）：
       *   1 必须传 player 参数
       *   2 player.applyStatModifiers 必须是函数（否则直接 return）
       *   3 this.secondaryFactions 里要有内容（它遍历这个数组）
       * 第一版三条都没满足，所以拿到 0 个 modifier —— 是门禁的错，不是实现的错。
       */
      Object.keys(player._modifiers).forEach((k) => { player._modifiers[k] = []; });

      // 补上 applyStatModifiers（真实 Player 有这个方法，桩里没有）
      const applied = [];
      player.applyStatModifiers = function (mods) {
        applied.push(mods);
        for (const m of (mods || [])) {
          (this._modifiers[m.stat] = this._modifiers[m.stat] || []).push(m);
        }
      };

      // 把 counter 加进副流派列表（applyEffects 遍历它）
      sys.secondaryFactions = ['counter'];

      try { sys[applyName](player); } catch (e) { fail(`${applyName} 抛错: ` + e.message); }

      assert(applied.length > 0,
        `调用了 player.applyStatModifiers（${applied.length} 次）`);

      const mods = player._modifiers;
      const allMods = Object.keys(mods).reduce((a, k) => a.concat(mods[k] || []), []);

      assert(allMods.length > 0, `应用后产生了 modifier（${allMods.length} 个）`);

      /*
       * D 组核心断言：乘数型字段必须转成 multiply。
       *
       * counter 的 baseStats 是 { attack: 1.15, critMult: 1.5, defense: 0.1 }。
       *   attack   是乘数型（1.15 围绕 1.0）→ 应产出 op='multiply'，值 (1.15-1)*0.5 = 0.075
       *   critMult 是乘数型（1.5）      → 应产出 op='multiply'，值 (1.5-1)*0.5 = 0.25
       *   defense  不是乘数型（0.1 绝对值）→ 应产出 op='add'，值 0.1*0.5 = 0.05
       */
      const attackMod = (mods.attack || [])[0];
      assert(!!attackMod, 'attack 有 modifier');
      if (attackMod) {
        assert(attackMod.op === 'multiply',
          `attack 是乘数型 → op 必须是 multiply（got ${attackMod.op}）`);
        assert(Math.abs(attackMod.value - 0.075) < 1e-9,
          `attack 值 = (1.15-1)*0.5 = 0.075（got ${attackMod.value}）`);
      }

      const critMod = (mods.critMult || [])[0];
      assert(!!critMod, 'critMult 有 modifier');
      if (critMod) {
        assert(critMod.op === 'multiply',
          `critMult 是乘数型 → op 必须是 multiply（got ${critMod.op}）`);
        assert(Math.abs(critMod.value - 0.25) < 1e-9,
          `critMult 值 = (1.5-1)*0.5 = 0.25（got ${critMod.value}）`);
      }

      const defMod = (mods.defense || [])[0];
      assert(!!defMod, 'defense 有 modifier');
      if (defMod) {
        assert(defMod.op === 'add',
          `defense 不是乘数型 → op 必须是 add（got ${defMod.op}）`);
        assert(Math.abs(defMod.value - 0.05) < 1e-9,
          `defense 值 = 0.1*0.5 = 0.05（got ${defMod.value}）`);
      }
    }
  }

  // --- 未就绪时不崩 ---
  {
    const sandbox = makeSandbox();
    delete sandbox.game;
    let threw = false;
    let sys;
    try { sys = run(sandbox); } catch (e) { threw = true; fail('无 game 时求值抛错: ' + e.message); }
    if (sys) {
      try {
        sys.refresh();
        sys.canUnlock('counter');
        sys._canAddFaction('counter');
      } catch (e) {
        threw = true;
        fail('无 game 时调用抛错: ' + e.message);
      }
      assert(!threw, '无 window.game 时各方法不抛错（走安全回退）');
    }
  }
}

if (errors) {
  console.error(`\n${errors} secondary-factions assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nSecondary factions verification passed');
