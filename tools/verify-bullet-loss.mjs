/**
 * verify-bullet-loss.mjs — "子弹被吞掉" 门禁
 *
 * 缺陷（用户报）：打一段时间、或武器变多之后，某些武器的子弹会被吞掉。
 *
 * 这里有**三条独立的吞弹路径**，必须逐条锁住，否则修了一条另两条又回来：
 *
 *   1 开火计时器吸收：WeaponManager.update 里 `maxShots = 1`。
 *      一帧攒够 N 发的时间只补 1 发，剩下的留在 fireTimer 里堆到上限被夹掉。
 *      表现是"射速堆上去但实际 DPS 不变"，玩家感受就是子弹没出来。
 *      修法：maxShots 提到 4，并且把 fireTimer 夹在 3 发之内（不让它无限累积）。
 *
 *   2 回收补丁常态驱逐：perf-ext.patchBulletRecycle 在 addEntity 时驱逐
 *      playerBullets 队首。旧上限 200 配高射速时几乎**每发新弹**都要驱逐一颗
 *      在飞的旧弹 —— 这不是"防 OOM"，而是常态丢内容。
 *      修法：上限提到 300（高于在飞量峰值），且只在真的 length >= lim 时才动手。
 *
 *   3 顺延队列丢玩家子弹：core.js 顺延积压超限时从头部丢"最老的"，
 *      而最老的通常是玩家自己刚打的子弹。
 *      修法：丢弃前先把非玩家子弹分区到前面，玩家子弹留到最后才丢。
 *
 * 用法: node tools/verify-bullet-loss.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let errors = 0;
const ok = (m) => console.log('OK: ' + m);
const bad = (m) => { console.error('FAIL: ' + m); errors++; };

const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const weaponsSrc = read('src/engine/weapons.ts');
const coreSrc = read('src/legacy/core.js');
const perfSrc = read('src/engine/perf-ext.ts');

// ==================================================================
//  路径 1：开火计时器
// ==================================================================
{
  // 抽 update 方法体（class 方法，2 空格缩进）
  const m = /^\s{2}update\(dt: any\)\s*\{/m.exec(weaponsSrc);
  if (!m) bad('未找到 WeaponManager.update');
  else {
    let i = weaponsSrc.indexOf('{', m.index);
    let depth = 0; const start = i;
    for (; i < weaponsSrc.length; i++) {
      if (weaponsSrc[i] === '{') depth++;
      else if (weaponsSrc[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = weaponsSrc.slice(start, i + 1);

    // maxShots 必须是大于 1 的字面量（写死 1 = 每帧只能补 1 发）
    const msMatch = /var maxShots\s*=\s*(\d+)/.exec(body);
    if (!msMatch) {
      bad('update 里没有 maxShots 局部变量（补射次数不可控）');
    } else {
      const n = Number(msMatch[1]);
      if (n > 1) ok(`单帧补射上限 maxShots = ${n}（>1，高射速不被计时器吸收）`);
      else bad(`单帧补射上限 maxShots = ${n} —— 射速堆再高每帧也只补 1 发，这是吞弹根因`);
    }

    // fireTimer 必须被夹住，否则会攒到天文数字后一次性爆发/被丢弃
    if (/slot\.fireTimer\s*>\s*_maxAccum/.test(body) || /slot\.fireTimer\s*=\s*Math\.min/.test(body)) {
      ok('fireTimer 有上限夹取（不会无限累积）');
    } else {
      bad('fireTimer 无上限夹取（长时间不开火后会攒成一坨）');
    }

    // 预算拒绝后必须回拨计时器，否则会形成"永久吞弹"死循环
    if (/slot\.fireTimer\s*>\s*effectiveFireRate\s*\*\s*3/.test(body)) {
      ok('预算拒绝后回拨 fireTimer（不会形成永久吞弹死循环）');
    } else {
      bad('预算拒绝后未回拨 fireTimer（会永久吞弹）');
    }
  }
}

// ==================================================================
//  路径 2：回收补丁不得常态驱逐
// ==================================================================
{
  // 上限必须高于在飞量峰值
  const limStart = coreSrc.indexOf('this.ENTITY_LIMITS = {');
  const limBlock = limStart === -1 ? '' : coreSrc.slice(limStart, coreSrc.indexOf('};', limStart));
  const pm = /playerBullets\s*:\s*(\d+)/.exec(limBlock);
  if (!pm) bad('ENTITY_LIMITS 里没有 playerBullets');
  else {
    const lim = Number(pm[1]);
    if (lim >= 300) ok(`玩家子弹上限 ${lim}（≥300，高于满配在飞量峰值）`);
    else bad(`玩家子弹上限 ${lim} < 300 —— 高射速下每发新弹都要驱逐在飞的旧弹（吞弹）`);
  }

  // 驱逐必须包在 length >= lim 的条件里
  if (/_bulletRecycle|patchBulletRecycle/.test(perfSrc)) {
    const condOk = /if\s*\(\s*g\.playerBullets\.length\s*>=\s*lim\s*\)/.test(perfSrc);
    if (condOk) ok('perf-ext 回收补丁仅在真的超出上限时才驱逐');
    else bad('perf-ext 回收补丁无条件驱逐（每发新弹都杀一颗在飞的旧弹）');
    // 上限回退值也要一致
    if (/ENTITY_LIMITS\?\.playerBullets\s*\?\?\s*300/.test(perfSrc)) {
      ok('perf-ext 回退上限与 core 一致（300）');
    } else {
      bad('perf-ext 回退上限与 core 不一致（回退值会悄悄按旧上限驱逐）');
    }
  }
}

// ==================================================================
//  路径 3：顺延队列丢玩家子弹
// ==================================================================
{
  if (!/MAX_DEFER/.test(coreSrc)) {
    bad('core.js 没有顺延队列上限（MAX_DEFER）');
  } else {
    // "丢弃前先分区，把玩家子弹排到最后" 的关键特征
    const hasPartition = /isPlayerBullet/.test(coreSrc) &&
      /e\.category\s*===\s*'playerBullet'/.test(coreSrc);
    if (hasPartition) ok('顺延队列超限时优先保留玩家子弹（先分区再丢）');
    else bad('顺延队列超限时按"最老优先"直接丢 —— 会丢玩家刚打出去的子弹');
  }
}

// ==================================================================
//  vm 行为：预算拒绝时不得让 fireTimer 无限累积
// ==================================================================
{
  const m = /^\s{2}update\(dt: any\)\s*\{/m.exec(weaponsSrc);
  if (m) {
    let i = weaponsSrc.indexOf('{', m.index);
    let depth = 0; const start = i;
    for (; i < weaponsSrc.length; i++) {
      if (weaponsSrc[i] === '{') depth++;
      else if (weaponsSrc[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = weaponsSrc.slice(start, i + 1);
    const sandbox = {
      console, Math, Number, Object, Array, JSON, isFinite,
      GAME_CONFIG: { WEAPONS: { w: { fireRate: 100 } }, BALANCE: {} },
      fired: 0,
    };
    sandbox.__deps = () => ({
      config: sandbox.GAME_CONFIG,
      frenzy: null,
      skillManager: null,
      game: { ENTITY_LIMITS: {} },
      layerBinding: null,
      factionMods: null,
      bulletPatterns: null,
    });
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);

    const code = `
      var __deps = arguments[0].__deps;
      var _fired = 0;
      var wm = {
        focusedSlot: -1, maxWeaponSlots: 1, orbitals: [],
        weaponSlots: [ { weaponId: 'w', level: 1, fireTimer: 0 } ],
        _getStats: function () { return { attackSpeed: 1 }; },
        _getSkillManager: function () { return null; },
        _canFirePlayerBullet: function () { return false; },   // 预算始终拒绝
        _fireWeapon: function () { _fired++; },
        _updateOrbitals: function () {},
      };
      var update = function (dt) ${body};
      // 模拟预算被拒绝的 60 帧
      for (var i = 0; i < 60; i++) update.call(wm, 1/60);
      result = { fireTimer: wm.weaponSlots[0].fireTimer, fired: _fired };
    `;
    try {
      const fn = vm.runInContext(
        '(function(env){ var result = null; ' + code + '; return result; })', sandbox);
      const r = fn({ __deps: sandbox.__deps });
      if (r.fired !== 0) {
        bad(`vm 行为：预算拒绝时仍然开了 ${r.fired} 次火（预算形同虚设）`);
      } else if (r.fireTimer > 1000) {
        bad(`vm 行为：预算拒绝 60 帧后 fireTimer 涨到 ${r.fireTimer.toFixed(0)}ms（无上限累积，之后会爆发或丢）`);
      } else {
        ok(`vm 行为：预算拒绝期间 fireTimer 被夹住（${r.fireTimer.toFixed(0)}ms），不会攒成一坨后爆发`);
      }
    } catch (e) {
      bad('vm 行为脚本异常: ' + e.message);
    }
  }
}

if (errors) {
  console.error(`\n${errors} bullet-loss assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nBullet loss verification passed');
