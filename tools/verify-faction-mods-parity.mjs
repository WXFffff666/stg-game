/**
 * verify-faction-mods-parity.mjs — 流派修正表的零漂移门禁
 *
 * 纯数据迁移最大的风险不是编译错误，而是**手抄漂移**：某个流派漏了一个
 * 字段、数值抄成 0.35 还是 0.3、顺序错行 —— 这些都不会报错，只会让那个
 * 流派静默失效，而且几乎无法在游玩中发现。
 *
 * 本门禁不复述期望值，而是用 tools/lib/data-parity.mjs：
 *   1. 从 git 历史取迁移前的原始 legacy 文件并执行，拿到真实旧表
 *   2. 用真实 tsc 转译新的 TS 文件并执行，拿到真实新表
 *   3. 深比对（键集合 + 每键字段集合 + 每字段值）
 *
 * 本门禁已实际抓到两处真实漂移（extFac_wind 漏 dodgeChance、以及数值抄错
 * 0.08 vs 0.02），证明它不是形式主义。
 *
 * 附加检查：字段名合法性、数值有限性、空占位保留、消费方接线未断。
 *
 * 用法: node tools/verify-faction-mods-parity.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { compareTables, loadLegacyGlobal, loadTsExport, REPO_ROOT } from './lib/data-parity.mjs';

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

// ---- 1. 旧表（git 历史）----
const legacy = loadLegacyGlobal({
  gitPath: 'src/legacy/faction-weapon-mods.js',
  globalName: 'FACTION_BULLET_MODS',
});
if (!legacy) {
  fail('无法从 git 历史取到迁移前的 legacy 表（零漂移校验不可用）');
} else {
  ok(`取到 legacy 表（来源：${legacy.from}）`);
}

// ---- 2. 新表（真实 tsc 转译）----
const newTable = loadTsExport({
  tsPath: 'src/data/faction-weapon-mods.ts',
  exportName: 'FACTION_BULLET_MODS',
});
const BULLET_MOD_FIELDS = loadTsExport({
  tsPath: 'src/data/faction-weapon-mods.ts',
  exportName: 'BULLET_MOD_FIELDS',
});
assert(!!newTable, '新表已导出 FACTION_BULLET_MODS');
assert(!!BULLET_MOD_FIELDS, 'BULLET_MOD_FIELDS 已导出');

// ---- 3. 深比对 ----
if (legacy && newTable) {
  const report = compareTables(legacy.value, newTable);
  if (report.equal) {
    const n = Object.keys(newTable).length;
    ok(`全部 ${n} 个流派的字段与数值零漂移（深比对）`);
  } else {
    fail('数据漂移：' + report.summary());
  }

  // 空占位流派必须保留
  const legacyIds = Object.keys(legacy.value);
  const emptyInLegacy = legacyIds.filter((k) => Object.keys(legacy.value[k]).length === 0);
  const emptyLost = emptyInLegacy.filter((k) => !(k in newTable));
  assert(emptyLost.length === 0,
    `空占位流派全部保留（${emptyInLegacy.length} 个：${emptyInLegacy.join(',')}）`);
}

// ---- 4. 字段名合法性与数值健康 ----
if (newTable && BULLET_MOD_FIELDS) {
  const badFields = [];
  const badValues = [];
  for (const [id, entry] of Object.entries(newTable)) {
    for (const [k, v] of Object.entries(entry)) {
      if (!BULLET_MOD_FIELDS.has(k)) badFields.push(`${id}.${k}`);
      if (typeof v !== 'number' || !isFinite(v)) badValues.push(`${id}.${k}=${v}`);
    }
  }
  assert(badFields.length === 0,
    `无拼错的字段名${badFields.length ? '：' + badFields.slice(0, 10).join(',') : ''}`);
  assert(badValues.length === 0,
    `全部数值为有限数${badValues.length ? '：' + badValues.slice(0, 10).join(',') : ''}`);

  // 字段集合与接口声明交叉验证（防"接口加了字段但集合忘了加"）
  const tsSrcRaw = fs.readFileSync(path.join(REPO_ROOT, 'src/data/faction-weapon-mods.ts'), 'utf8');
  const ifaceBlock = tsSrcRaw.slice(tsSrcRaw.indexOf('export interface BulletMod'));
  const declFields = [...ifaceBlock.matchAll(/^\s{2}(\w+)\?:\s*number;/gm)].map((m) => m[1]);
  const setFields = [...BULLET_MOD_FIELDS];
  const notInIface = setFields.filter((f) => !declFields.includes(f));
  const notInSet = declFields.filter((f) => !setFields.includes(f));
  assert(notInIface.length === 0 && notInSet.length === 0,
    `BULLET_MOD_FIELDS 与 BulletMod 接口字段完全一致（接口 ${declFields.length} 个）`);
}

// ---- 5. 接线未断 ----
{
  const weaponsSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/engine/weapons.ts'), 'utf8');
  /*
   * 接线契约：weapons 必须从全局表取流派修正。
   *
   * 迁移到 TS 后全局依赖收敛到了 __deps()，所以取法变成
   * `__deps().factionMods`（内部仍读 window.FACTION_BULLET_MODS）。
   * 两者语义相同，都要认 —— 判据应锁"从全局表读"，不锁具体写法。
   */
  assert(/window\.FACTION_BULLET_MODS/.test(weaponsSrc) || /factionMods:\s*w\.FACTION_BULLET_MODS/.test(weaponsSrc),
    'weapons 从全局 FACTION_BULLET_MODS 读取（接线契约未变）')

  const runtimeSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/app/runtime.ts'), 'utf8');
  assert(/FACTION_BULLET_MODS/.test(runtimeSrc),
    'runtime.ts 把新表挂回 window.FACTION_BULLET_MODS');

  assert(!fs.existsSync(path.join(REPO_ROOT, 'src/legacy/faction-weapon-mods.js')),
    '旧文件已删除（双份实现会发散）');
}

if (errors) {
  console.error(`\n${errors} faction-mods parity assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nFaction bullet mods parity verification passed');
