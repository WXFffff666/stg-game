/**
 * 闪避平衡校验 — Plan T1: 修复 ph_ghostWalk / sh_smokeScreen 永久属性叠加
 * Usage: node tools/verify-dodge.mjs
 *
 * 零依赖:直接读文件 + 正则断言。覆盖:
 *   1. ph_ghostWalk(幽魂漫步) cooldown === 8000, dodgeChance add 效果带 duration:1500
 *   2. sh_smokeScreen(烟雾屏障) cooldown === 12000, blindChance add 效果带 duration:3000
 *   3. 扫描 config SKILLS:所有带 cooldown 的可重复施放技能中,
 *      dodgeChance 的 add 效果必须带 duration(防同类永久叠加复发)
 *   4. main.js 闪避判定存在 0.9 钳制(var _dc = Math.min(..., 0.9))
 *   5. Plan T4: 疾风(extFac_wind)闪避来源——corePassive 含 dodgeChance,
 *      FACTION_BULLET_MODS(faction-weapon-mods.js)不再列出 dodgeChance 死字段
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

let errors = 0;
function ok(msg) { console.log('OK:', msg); }
function fail(msg) { console.error('FAIL:', msg); errors++; }
function assert(cond, msg) { cond ? ok(msg) : fail(msg); }

const configPath = path.join(root, 'src/data/game-config.ts');
const mainPath = path.join(root, 'src/legacy/main.js');
const skillsPath = path.join(root, 'src/legacy/skills.js');
// v3.1.2: 表已迁到 src/data/faction-weapon-mods.ts（纯数据 + 类型）
const bulletModsPath = path.join(root, 'src/data/faction-weapon-mods.ts');
const configSrc = fs.readFileSync(configPath, 'utf8');
const mainSrc = fs.readFileSync(mainPath, 'utf8');
const skillsSrc = fs.readFileSync(skillsPath, 'utf8');
const bulletModsSrc = fs.readFileSync(bulletModsPath, 'utf8');

// ---- 提取 SKILLS 数组区间(单一阵列, 707 ~ CHALLENGES 前) ----
const skillsMatch = configSrc.match(/SKILLS:\s*\[([\s\S]*?)\n\s{2}[A-Z][A-Z0-9_]*:\s*\[/);
if (!skillsMatch) { fail('无法定位 config SKILLS 数组'); process.exit(1); }
const skillsSection = skillsMatch[1];

// ---- 按技能条目拆分(每条以 { id:' 开头) ----
const entries = skillsSection.split(/\n\s*\{ id:'/).map(s => s.startsWith("{ id:'") ? s : "{ id:'" + s);

console.log('--- 关键技能 cooldown / duration ---');

// 1. ph_ghostWalk
const gw = entries.find(e => /id:'ph_ghostWalk'/.test(e));
if (!gw) {
  fail('未找到 ph_ghostWalk');
} else {
  assert(/cooldown:8000\b/.test(gw), `ph_ghostWalk cooldown === 8000 (${(gw.match(/cooldown:(\d+)/) || [])[1]})`);
  assert(/cooldown:8\b/.test(gw) === false, 'ph_ghostWalk 不存在 cooldown:8 (8ms 误值已消除)');
  const dodgeFx = gw.match(/\{stat:'dodgeChance'[^}]*\}/);
  assert(!!dodgeFx, 'ph_ghostWalk 存在 dodgeChance 效果');
  if (dodgeFx) {
    assert(/duration:1500/.test(dodgeFx[0]), `ph_ghostWalk dodgeChance 效果带 duration:1500 (${dodgeFx[0]})`);
  }
}

// 2. sh_smokeScreen
const ss = entries.find(e => /id:'sh_smokeScreen'/.test(e));
if (!ss) {
  fail('未找到 sh_smokeScreen');
} else {
  assert(/cooldown:12000\b/.test(ss), `sh_smokeScreen cooldown === 12000 (${(ss.match(/cooldown:(\d+)/) || [])[1]})`);
  assert(/cooldown:12\b/.test(ss) === false, 'sh_smokeScreen 不存在 cooldown:12 (12ms 误值已消除)');
  const blindFx = ss.match(/\{stat:'blindChance'[^}]*\}/);
  assert(!!blindFx, 'sh_smokeScreen 存在 blindChance 效果');
  if (blindFx) {
    assert(/duration:3000/.test(blindFx[0]), `sh_smokeScreen blindChance 效果带 duration:3000 (${blindFx[0]})`);
  }
}

// 3. 扫描:所有带 cooldown 的技能中,dodgeChance add 效果必须带 duration
console.log('--- 扫描 SKILLS: 可重复施放技能的 dodgeChance add 效果 ---');
let cooldownDodgeCount = 0;
let badDodgeSkills = 0;
for (const e of entries) {
  if (!/cooldown:/.test(e)) continue; // passive/conditional 无 cooldown,永久加成属正常设计
  const dodgeFx = e.match(/\{stat:'dodgeChance'[^}]*\}/g);
  if (!dodgeFx) continue;
  cooldownDodgeCount++;
  for (const fx of dodgeFx) {
    if (!/duration:/.test(fx)) {
      fail(`${(e.match(/id:'([^']+)'/) || [])[1]}: dodgeChance add 效果缺 duration (${fx})`);
      badDodgeSkills++;
    }
  }
}
assert(badDodgeSkills === 0,
  `SKILLS 中带 cooldown 技能的 dodgeChance add 效果全部带 duration (检查 ${cooldownDodgeCount} 个技能)`);

// 4. main.js 0.9 钳制
console.log('--- main.js 闪避判定钳制 ---');
assert(/var _dc = Math\.min\(playerEntity\.stats\.dodgeChance \|\| 0, 0\.9\);/.test(mainSrc),
  'main.js 存在 0.9 钳制: var _dc = Math.min(playerEntity.stats.dodgeChance || 0, 0.9)');
assert(/Math\.random\(\) < _dc/.test(mainSrc), '闪避随机判定使用钳制后的 _dc (Math.random() < _dc)');
assert(!/Math\.random\(\) < playerEntity\.stats\.dodgeChance/.test(mainSrc),
  '闪避判定不再直接使用未钳制的 playerEntity.stats.dodgeChance');

// 5. Plan T4: 疾风(extFac_wind)闪避来源
console.log('--- Plan T4: extFac_wind 闪避来源 ---');
const windBlock = skillsSrc.match(/extFac_wind:\s*\{[\s\S]*?\n\s*\},/);
assert(!!windBlock, 'skills.js 存在 extFac_wind 定义');
if (windBlock) {
  const cp = windBlock[0].match(/corePassive:\s*\{[^\n]*\}/);
  assert(!!cp, 'extFac_wind 存在 corePassive');
  if (cp) {
    assert(/stat: 'dodgeChance'/.test(cp[0]), `extFac_wind corePassive 含 dodgeChance 效果 (${cp[0]})`);
    const dodgeVal = cp[0].match(/stat: 'dodgeChance',\s*op: 'add',\s*value: ([0-9.]+)/);
    assert(!!dodgeVal && parseFloat(dodgeVal[1]) > 0, 'extFac_wind corePassive dodgeChance add 值 > 0 (疾风流 stats.dodgeChance 非 0)');
  }
}
// FACTION_BULLET_MODS 中 extFac_wind 不得再列 dodgeChance 死字段
const windMods = bulletModsSrc.match(/extFac_wind:\s*\{[^}]*\}/);
assert(!!windMods, 'faction-weapon-mods.js 存在 extFac_wind 弹道 mod');
if (windMods) {
  assert(/knockbackForce: 85/.test(windMods[0]), `extFac_wind 保留 knockbackForce: 85 (${windMods[0]})`);
  assert(!/dodgeChance/.test(windMods[0]), `faction-weapon-mods.js extFac_wind 不再列出 dodgeChance 死字段 (${windMods[0]})`);
}
assert(!/extFac_wind:\s*\{[^}]*dodgeChance/.test(bulletModsSrc),
  'FACTION_BULLET_MODS 无任何 extFac_wind + dodgeChance 组合');

// 6. Plan T3: dodgeShockwave 冲击波接线
console.log('--- Plan T3: dodgeShockwave 冲击波接线 ---');
const playerSrc = fs.readFileSync(path.join(root, 'src/engine/player.ts'), 'utf8');

// 6a. main.js dodge 处理器消费 stats.dodgeShockwave
assert(/var dsw = playerEntity\.stats\.dodgeShockwave;/.test(mainSrc),
  'main.js dodge 分支读取 playerEntity.stats.dodgeShockwave (dsw)');
assert(/_doShockwave\(playerEntity\.x, playerEntity\.y, _dmg, _rad\);/.test(mainSrc),
  'main.js 闪避成功时以玩家位置为中心调用 skillManager._doShockwave');

// 6b. skills.js wind / extFac_wind 终极的 dodgeShockwave 定义(op:'set' 对象值)已被消费
const dswDefs = skillsSrc.match(/\{ stat: 'dodgeShockwave', op: 'set', value: \{ damage: 40, radius: 200 \} \}/g) || [];
assert(dswDefs.length >= 2,
  `skills.js 存在 ${dswDefs.length} 处 dodgeShockwave 定义 (期望 ≥2: ut_wind / ut_extFac_wind)`);
assert(/dodgeShockwave/.test(mainSrc),
  'main.js 存在 dodgeShockwave 消费者 (死效果已接线)');

// 6c. player.js 'set' 对象值路径存活(对象直接赋值, 不因 *1+add 变 NaN)
assert(/typeof setVal === 'boolean' \|\| typeof setVal === 'object'/.test(playerSrc),
  "player.js _recalculateStats 对对象 set 值直接赋值 (dodgeShockwave {damage,radius} 存活, 不变 NaN)");

console.log(errors === 0 ? '\n✔ 全部通过' : `\n✘ ${errors} 项失败`);
process.exit(errors === 0 ? 0 : 1);
