/**
 * 新内容完整性校验 (W5-48)
 * 断言:
 *   1. WEAPONS 配置 + mass-content-ext WEAPON_PATTERNS 的 pattern 全部在 weapons.js _fireWeapon 有 case
 *   2. 流派三件套:config FACTIONS 每个流派 + mass-content-ext FACTION_THEMES 均在 skills.js FACTION_SYSTEM
 *      有 corePassive / exclusiveSkills / ultimate
 *   3. ENEMIES 配置 + mass-content-ext 的 ai / movementPattern 全部在 enemies.js 有分支
 * Usage: node tools/verify-content-new.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(root, p), 'utf8'); }
  catch { return ''; }
};

const configSrc = read('src/data/game-config.ts');
const weaponsSrc = read('src/legacy/weapons.js');
const enemiesSrc = read('src/legacy/enemies.js');
const skillsSrc = read('src/legacy/skills.js');
const massExt = read('src/engine/mass-content-ext.ts');

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

// --- 1. _fireWeapon 的 case 集合 ---
function extractFireWeaponCases(src) {
  const cases = new Set();
  const fnStart = src.indexOf('_fireWeapon(weaponId, cfg, stats) {');
  if (fnStart === -1) return cases;
  const body = src.slice(fnStart);
  const sw = body.match(/switch \(cfg\.pattern\) \{([\s\S]*?)\n      \}/);
  if (!sw) return cases;
  const re = /case '([^']+)':/g;
  let m;
  while ((m = re.exec(sw[1])) !== null) cases.add(m[1]);
  return cases;
}
const weaponCases = extractFireWeaponCases(weaponsSrc);
if (weaponCases.size === 0) fail('weapons.js 未提取到 _fireWeapon case');

// --- 1a. config WEAPONS pattern ---
{
  const wStart = configSrc.indexOf('WEAPONS: {');
  const wBlock = configSrc.slice(wStart, wStart + 90000);
  const wEnd = wBlock.indexOf('\n  FACTION_SIGNATURE_WEAPONS:');
  const wb = wEnd > -1 ? wBlock.slice(0, wEnd) : wBlock;
  const patterns = [...new Set([...wb.matchAll(/pattern\s*:\s*'([^']+)'/g)].map((m) => m[1]))];
  const missing = patterns.filter((p) => !weaponCases.has(p));
  if (missing.length) fail(`config WEAPONS pattern 无 _fireWeapon case: ${missing.join(', ')}`);
  else ok(`config ${patterns.length} 种 WEAPONS pattern 全部有 _fireWeapon case`);
}

// --- 1b. mass-content-ext WEAPON_PATTERNS ---
{
  const wp = massExt.match(/const WEAPON_PATTERNS = \[([\s\S]*?)\]/);
  if (!wp) fail('mass-content-ext 未找到 WEAPON_PATTERNS');
  else {
    const patterns = [...wp[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    const missing = patterns.filter((p) => !weaponCases.has(p));
    if (missing.length) fail(`mass WEAPON_PATTERNS 无 _fireWeapon case: ${missing.join(', ')}`);
    else ok(`mass ${patterns.length} 种 WEAPON_PATTERNS 全部有 _fireWeapon case`);
  }
}

// --- 2. 流派三件套 (corePassive / exclusiveSkills / ultimate) ---
{
  // config FACTIONS 顶层 key
  const fm = configSrc.match(/FACTIONS: \{([\s\S]*?)\n  \}/);
  const cfgFactions = fm ? [...fm[1].matchAll(/\n\s{4}(\w+): \{/g)].map((m) => m[1]) : [];
  if (!fm) fail('config.js 未找到 FACTIONS');

  // mass-content-ext FACTION_THEMES id
  const ft = massExt.match(/const FACTION_THEMES = \[([\s\S]*?)\]/);
  const extFactions = ft ? [...ft[1].matchAll(/id: '([^']+)'/g)].map((m) => m[1]) : [];

  // skills.js FACTION_SYSTEM 条目分割(2 空格缩进的顶层 key)
  const fsm = skillsSrc.match(/var FACTION_SYSTEM = \{([\s\S]*?)\n\};/);
  const entries = new Map();
  if (fsm) {
    const re = /^\s{2}([a-zA-Z0-9_]+): \{/gm;
    let m;
    const starts = [];
    while ((m = re.exec(fsm[1])) !== null) starts.push([m[1], m.index]);
    for (let i = 0; i < starts.length; i++) {
      const [key, idx] = starts[i];
      const end = i + 1 < starts.length ? starts[i + 1][1] : fsm[1].length;
      entries.set(key, fsm[1].slice(idx, end));
    }
  }
  if (entries.size === 0) fail('skills.js 未提取到 FACTION_SYSTEM 条目');

  const checkTriple = (list, label) => {
    let bad = 0;
    for (const id of list) {
      const e = entries.get(id);
      if (!e) { fail(`${label} ${id} 无 FACTION_SYSTEM 条目`); bad++; continue; }
      const cp = /corePassive\s*:/.test(e);
      const es = /exclusiveSkills\s*:/.test(e);
      const ut = /ultimate\s*:/.test(e);
      if (!(cp && es && ut)) {
        fail(`${label} ${id} 三件套不全 (corePassive=${cp} exclusiveSkills=${es} ultimate=${ut})`);
        bad++;
      }
    }
    return bad;
  };
  const b1 = checkTriple(cfgFactions, '流派');
  const b2 = checkTriple(extFactions, 'ext 流派');
  if (b1 === 0 && b2 === 0) ok(`${cfgFactions.length} 配置流派 + ${extFactions.length} ext 流派三件套齐全`);
}

// --- 3. ENEMIES ai / movementPattern 分支 ---
{
  // enemies.js:switch (this.ai) 到 movement switch 前
  const aiStart = enemiesSrc.indexOf('switch (this.ai) {');
  const aiBlock = enemiesSrc.slice(aiStart, aiStart + 50000);
  const mpIdx = aiBlock.indexOf('switch (this.movementPattern)');
  const aiBody = mpIdx > -1 ? aiBlock.slice(0, mpIdx) : aiBlock;
  const aiCases = new Set([...aiBody.matchAll(/case '([^']+)':/g)].map((m) => m[1]));

  // enemies.js:movement switch 内部
  const mpStart = enemiesSrc.indexOf('_applyMovementPattern(dt, game, player, cfg)');
  const after = enemiesSrc.slice(mpStart);
  const mpSwitch = after.indexOf('switch (this.movementPattern) {');
  const mpBody = after.slice(mpSwitch, mpSwitch + 9000);
  // 截断到 switch 结束:找 default 之后的收尾 "    }" 行
  const mpEnd = mpBody.indexOf('\n    }\n\n    // Keep in bounds');
  const mpTrim = mpEnd > -1 ? mpBody.slice(0, mpEnd) : mpBody;
  const mpCases = new Set([...mpTrim.matchAll(/case '([^']+)':/g)].map((m) => m[1]));
  if (aiCases.size === 0) fail('enemies.js 未提取到 AI case');
  if (mpCases.size === 0) fail('enemies.js 未提取到 movement case');

  // config ENEMIES 的 ai / movementPattern
  const eStart = configSrc.indexOf('ENEMIES: {');
  const eBlock = configSrc.slice(eStart, eStart + 300000);
  const eEnd = eBlock.indexOf('\n  WAVES:');
  const eb = eEnd > -1 ? eBlock.slice(0, eEnd) : eBlock;
  const cfgAis = [...new Set([...eb.matchAll(/\bai\s*:\s*'([^']+)'/g)].map((m) => m[1]))];
  const cfgMovs = [...new Set([...eb.matchAll(/movementPattern\s*:\s*'([^']+)'/g)].map((m) => m[1]))];

  // mass-content-ext:ENEMY_AIS / MOVEMENTS / BOSS_AIS / 所有 ai 引用
  const mAi = massExt.match(/const ENEMY_AIS = \[([\s\S]*?)\]/);
  const mMov = massExt.match(/const MOVEMENTS = \[([\s\S]*?)\]/);
  const mBoss = massExt.match(/const BOSS_AIS = \[([\s\S]*?)\]/);
  const extAis = mAi ? [...mAi[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
  const extMovs = mMov ? [...mMov[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
  const extBossAis = mBoss ? [...mBoss[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
  const extAllAiRefs = [...new Set([...massExt.matchAll(/\bai\s*:\s*'([^']+)'/g)].map((m) => m[1]))];
  const extAllMovRefs = [...new Set([...massExt.matchAll(/movementPattern\s*:\s*'([^']+)'/g)].map((m) => m[1]))];

  const missAi = [...new Set([...cfgAis, ...extAis, ...extBossAis, ...extAllAiRefs])].filter((a) => !aiCases.has(a));
  const missMov = [...new Set([...cfgMovs, ...extMovs, ...extAllMovRefs])].filter((m) => !mpCases.has(m));

  if (missAi.length) fail(`ENEMIES ai 无分支: ${missAi.join(', ')}`);
  else ok(`ENEMIES ai 全部有分支 (${new Set([...cfgAis, ...extAis, ...extBossAis]).size} 种)`);
  if (missMov.length) fail(`ENEMIES movementPattern 无分支: ${missMov.join(', ')}`);
  else ok(`ENEMIES movementPattern 全部有分支 (${new Set([...cfgMovs, ...extMovs]).size} 种)`);
}

console.log(errors ? `\n${errors} content verification error(s)` : '\nNew content verification passed');
process.exit(errors ? 1 : 0);
