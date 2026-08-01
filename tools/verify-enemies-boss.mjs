/**
 * Verify T5.1/T5.2 落地: 新敌人 x12 / BOSS 模板 x7 / 特殊攻击调度 / 弹幕模式 x6 / 波次类型 / 精英词缀.
 * Run: node tools/verify-enemies-boss.mjs
 *
 * Checks:
 *  1. mass-content-ext.ts 注册 12 个新敌人 (ext_nen_*), 每个含中文 name + ai, 部分带 movementPattern.
 *  2. config.js ENEMIES 含 7 个扩展 BOSS 模板 (boss_*), 每个有 ai + phases.
 *  3. enemies.js _runSpecialAttack switch 含 >= 11 个特殊攻击 case.
 *  4. bullets.js 定义 6 种弹幕模式, enemies.js 均有调用.
 *  5. 波次类型分支 (精英/中Boss/最终Boss) + 词缀配置化 (ELITE_AFFIXES).
 *  6. 新敌人名包含中文.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src', 'legacy');
const ENGINE = path.join(ROOT, 'src', 'engine');

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log('  ✔ ' + name);
  } else {
    failures++;
    console.error('  ✘ ' + name + (detail ? ' — ' + detail : ''));
  }
}

// 中文匹配(新敌人名/词缀名)
const HAS_CN = /[\u4e00-\u9fa5]/;

// ---- 载入 GAME_CONFIG(config.js 为纯脚本, 与 verify-catalysts.mjs 一致) ----
const cfgSrc = readFileSync(path.join(SRC, 'config.js'), 'utf8');
const cfgContext = vm.createContext({ console, window: undefined });
vm.runInContext(cfgSrc + '\n;globalThis.__GAME_CONFIG__ = GAME_CONFIG;', cfgContext, { filename: 'config.js' });
const GAME_CONFIG = cfgContext.__GAME_CONFIG__;
if (!GAME_CONFIG) {
  console.error('FATAL: could not load GAME_CONFIG from config.js');
  process.exit(1);
}

const enemiesSrc = readFileSync(path.join(SRC, 'enemies.js'), 'utf8');
const bulletsSrc = readFileSync(path.join(SRC, 'bullets.js'), 'utf8');
const massSrc = readFileSync(path.join(ENGINE, 'mass-content-ext.ts'), 'utf8');

// 提取 NEW_ENEMIES_12 数组块
const massBlock = (() => {
  const start = massSrc.indexOf('NEW_ENEMIES_12');
  const end = massSrc.indexOf('];', start);
  return start >= 0 && end > start ? massSrc.slice(start, end) : '';
})();

console.log('== 1. 新敌人 x12 (mass-content-ext.ts) ==');
const NEW_ENEMY_IDS = [
  'ext_nen_shadowMoth', 'ext_nen_crystalSpiker', 'ext_nen_wraithLantern', 'ext_nen_splitSpider',
  'ext_nen_soulVampire', 'ext_nen_steelTurtle', 'ext_nen_masterSummoner', 'ext_nen_berserkWolf',
  'ext_nen_ghostAssassin', 'ext_nen_teleportDemon', 'ext_nen_healButterfly', 'ext_nen_auraBearer',
];
check('定义 NEW_ENEMIES_12 数组', massBlock.length > 0, 'NEW_ENEMIES_12 block not found');

let mpCount = 0;
for (const id of NEW_ENEMY_IDS) {
  const idx = massBlock.indexOf(`id: '${id}'`);
  const obj = idx >= 0 ? massBlock.slice(idx, idx + 700) : '';
  const hasName = /name:\s*'[^']*'/.test(obj);
  const nameCn = HAS_CN.test((obj.match(/name:\s*'([^']*)'/) || [])[1] || '');
  const hasAi = /ai:\s*'[^']*'/.test(obj);
  const hasMp = /movementPattern:\s*'[^']*'/.test(obj);
  if (hasMp) mpCount++;
  check(`${id} 定义完整 (name+ai)`, idx >= 0 && hasName && hasAi, `idx=${idx} name=${hasName} ai=${hasAi}`);
  check(`${id} 名称含中文`, nameCn);
}
check('movementPattern 已被多个新敌人使用 (>=3)', mpCount >= 3, `only ${mpCount}/12`);
check('NEW_ENEMIES_12 类型声明含 movementPattern 字段', /movementPattern\?: string/.test(massBlock));

console.log('== 2. BOSS 模板 x7 (config.js ENEMIES) ==');
const BOSS_IDS = [
  'boss_tank', 'boss_void', 'boss_steelColossus', 'boss_shadowAssassin',
  'boss_elementLord', 'boss_hiveMother', 'boss_timeLord',
];
const enemiesCfg = GAME_CONFIG.ENEMIES || {};
check('ENEMIES 表存在', !!GAME_CONFIG.ENEMIES);
for (const id of BOSS_IDS) {
  const def = enemiesCfg[id];
  const hasAi = !!(def && typeof def.ai === 'string' && def.ai.length > 0);
  const hasPhases = Array.isArray(def && def.phases) && def.phases.length >= 1;
  const nameCn = HAS_CN.test((def && def.name) || '');
  check(`${id}: ai + phases 存在`, hasAi && hasPhases, `ai=${hasAi} phases=${hasPhases}`);
  check(`${id}: 名称含中文`, nameCn, def && def.name);
}
// 模板中确实使用了 specialAttack 字段(波次阶段驱动)
check('BOSS 模板含 specialAttack 字段', /specialAttack: '(charge|voidZone|stealth|timeWarp|swarmSummon|groundSlam)'/.test(cfgSrc));

console.log('== 3. 特殊攻击调度 (enemies.js _runSpecialAttack) ==');
check('存在 _runSpecialAttack', /_runSpecialAttack\(game,\s*dt\)/.test(enemiesSrc));
const saBlock = (() => {
  const start = enemiesSrc.indexOf('_runSpecialAttack(game, dt)');
  const end = enemiesSrc.indexOf('default: break;', start);
  return start >= 0 && end > start ? enemiesSrc.slice(start, end) : '';
})();
const saCases = (saBlock.match(/case\s+'([^']+)':/g) || []).map((s) => s.replace(/case\s+'([^']+)':/, '$1'));
check('switch 特殊攻击 case >= 11', saCases.length >= 11, `found ${saCases.length}`);
for (const key of ['charge', 'diveBomb', 'meteorRain', 'stealth', 'teleportStrike', 'voidZone',
  'riftSlash', 'blackHoleCollapse', 'groundSlam', 'missileBarrage', 'shadowClone', 'timeWarp']) {
  check(`case '${key}'`, saCases.indexOf(key) >= 0, 'missing ' + key);
}
check('switch 在 update 中被调用', /this\._runSpecialAttack\(game,\s*dt\)/.test(enemiesSrc));

console.log('== 4. 弹幕模式 x6 (bullets.js 定义 + enemies.js 调用) ==');
const BULLET_PATTERNS = ['doubleSpiral', 'trackingFan', 'pulsingRing', 'laserGrid', 'bulletRain', 'spiralTracking'];
for (const p of BULLET_PATTERNS) {
  const defined = new RegExp(`${p}:\\s*function\\(`).test(bulletsSrc);
  const called = new RegExp(`BulletPatterns\\.${p}\\(`).test(enemiesSrc);
  check(`${p}: bullets.js 定义 + enemies.js 调用`, defined && called, `defined=${defined} called=${called}`);
}

console.log('== 5. 波次类型 + 词缀配置化 ==');
// 波次类型分支: 精英波 / Boss 波 / 中Boss / 最终Boss
check('精英波分支 (waveNumber % 5)', /waveNumber % 5 === 0/.test(enemiesSrc));
check('Boss 波分支 (waveNumber % 10)', /waveNumber % 10 === 0/.test(enemiesSrc));
check('中Boss 波读取 MID_BOSS_WAVES', /MID_BOSS_WAVES/.test(enemiesSrc));
check('最终Boss 波读取 FINAL_BOSS_WAVES', /FINAL_BOSS_WAVES/.test(enemiesSrc));
check('mass-content-ext 配置 MID_BOSS_WAVES', /cfg\.MID_BOSS_WAVES\s*=\s*\[/.test(massSrc));
check('mass-content-ext 配置 FINAL_BOSS_WAVES', /cfg\.FINAL_BOSS_WAVES\s*=\s*finalBossWaves/.test(massSrc));
check('mass-content-ext 配置 WAVE_BOSS_ROTATION', /cfg\.WAVE_BOSS_ROTATION\s*=\s*waveBossRotation/.test(massSrc));
// 词缀配置化: config.js ELITE_AFFIXES 表 + enemies.js 应用逻辑
const affixCfg = GAME_CONFIG.ELITE_AFFIXES;
const affixCount = affixCfg ? Object.keys(affixCfg).length : 0;
check('config.js 定义 ELITE_AFFIXES 词缀表', affixCount >= 10, `found ${affixCount} affixes`);
check('词缀表名称含中文', affixCount > 0 && Object.values(affixCfg).some((a) => HAS_CN.test((a && a.name) || '')));
check('enemies.js 有 _applyAffixes 应用词缀', /_applyAffixes\(template\)/.test(enemiesSrc));
check('词缀随机概率配置 (ELITE_AFFIX_CONFIG.baseChance)', /ELITE_AFFIX_CONFIG/.test(enemiesSrc) && /baseChance/.test(enemiesSrc));

console.log('== 6. 新敌人中文名 (静态抽查) ==');
for (const cn of ['影蝶', '晶刺虫', '怨灵灯', '分裂蛛', '噬魂蝠', '钢甲龟', '召唤师', '狂暴狼',
  '幽灵刺客', '传送魔', '治愈蝶', '光环使者']) {
  check(`新敌人包含中文名「${cn}」`, massBlock.includes(`name: '${cn}'`), 'missing ' + cn);
}

console.log('');
if (failures > 0) {
  console.error(`FAILED: ${failures} check(s) failed`);
  process.exit(1);
}
console.log('ALL PASS — T5.1/T5.2 落地完整 (新敌人/BOSS模板/特殊攻击/弹幕/波次/词缀)');
