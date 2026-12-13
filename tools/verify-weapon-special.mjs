/**
 * Verify the T4.1/T4.2/T4.3 weapon-special landing: specialMult wiring,
 * milestone bonuses (Lv3/5/8), bouncingBullet wall bounces, elementalBonus.
 * Run: node tools/verify-weapon-special.mjs
 *
 * Checks:
 *  1. skills.js defines getWeaponSpecialMult; weapons.js consumes it;
 *     config.js WEAPONS carries >= 5 `special: {` fields.
 *  2. config.js WEAPON_UPGRADE.milestoneBonuses has keys 3/5/8;
 *     upgrade-track.js reads it and stores into weaponSlots;
 *     weapons.js consumes it (bulletCount / ultimate).
 *  3. bullets.js bouncingBullet: setup bounceCount, update wall-bounce branch
 *     (`_wallBouncesLeft > 0`), pattern emits `wallBounces: 1`.
 *  4. main.js damage applies `(1 + elementalBonus)` boost.
 *  5. New copy is Chinese (spot check).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src', 'legacy');

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log('  ✔ ' + name);
  } else {
    failures++;
    console.error('  ✘ ' + name + (detail ? ' — ' + detail : ''));
  }
}

const cfgSrc = readFileSync(path.join(ROOT, 'src/data/game-config.ts'), 'utf8');
const skillsSrc = readFileSync(path.join(SRC, 'skills.js'), 'utf8');
const weaponsSrc = readFileSync(path.join(SRC, 'weapons.js'), 'utf8');
// v3.1.1: upgrade-track 已迁到 src/data/upgrade-track.ts（带类型），这里改读 TS 源。
const upgradeSrc = readFileSync(path.join(ROOT, 'src/data/upgrade-track.ts'), 'utf8');
const bulletsSrc = readFileSync(path.join(SRC, 'bullets.js'), 'utf8');
const mainSrc = readFileSync(path.join(SRC, 'main.js'), 'utf8');

console.log('== 1. specialMult 接线 (T4.1) ==');
check('skills.js 定义 getWeaponSpecialMult', /getWeaponSpecialMult\s*\(\s*weaponId\s*\)\s*\{/.test(skillsSrc));
const callCount = (weaponsSrc.match(/getWeaponSpecialMult\s*\(/g) || []).length;
check('weapons.js 调用 getWeaponSpecialMult (>=1)', callCount >= 1, 'found ' + callCount);
check('weapons.js 将 special 缩放写入 fireCfg 副本', /if \(skillMgr && cfg\.special\)/.test(weaponsSrc) && /spec\.attr/.test(weaponsSrc));
const specialFields = (cfgSrc.match(/special:\s*\{/g) || []).length;
check('config.js WEAPONS 有 >=5 个 special 字段', specialFields >= 5, 'found ' + specialFields);

console.log('== 2. 里程碑加成 3/5/8 (T4.2) ==');
const upgIdx = cfgSrc.indexOf('WEAPON_UPGRADE');
const upgBlock = upgIdx >= 0 ? cfgSrc.slice(upgIdx) : '';
check('config.js WEAPON_UPGRADE 有 milestoneBonuses', /milestoneBonuses:\s*\{/.test(upgBlock));
check('milestoneBonuses 含 Lv3 bulletCount', /\{?\s*3\s*:\s*\{\s*type:\s*'bulletCount'/.test(upgBlock) || /3:\s*\{\s*type:\s*'bulletCount'/.test(upgBlock));
check('milestoneBonuses 含 Lv5 specialMult', /5:\s*\{\s*type:\s*'specialMult'/.test(upgBlock));
check('milestoneBonuses 含 Lv8 ultimate', /8:\s*\{\s*type:\s*'ultimate'/.test(upgBlock));
check('upgrade-track 读取 milestoneBonuses', /WEAPON_UPGRADE\?[.\s\S]{0,40}milestoneBonuses/.test(upgradeSrc));
check('upgrade-track 应用到 weaponSlots', /slot\.milestoneBonuses\[bonus\.type\]\s*=\s*bonus\.value/.test(upgradeSrc));
check('weapons.js 消费 bulletCount 加成', /getWeaponMilestoneBonus\(weaponId,\s*'bulletCount'\)/.test(weaponsSrc));
check('weapons.js 消费 ultimate 加成', /getWeaponMilestoneBonus\(weaponId,\s*'ultimate'\)/.test(weaponsSrc));
check('skills.js 里程碑叠加到 specialMult', /msBonus\s*=\s*this\.getWeaponMilestoneBonus\(weaponId,\s*'specialMult'\)/.test(skillsSrc));

console.log('== 3. bouncingBullet 墙反弹 (T4.3) ==');
check('bullets.js setup 有 this.bounceCount', /this\.bounceCount\s*=\s*typeof props\.bounceCount/.test(bulletsSrc));
check('bullets.js setup 有 _wallBouncesLeft', /this\._wallBouncesLeft\s*=\s*typeof props\.wallBounces/.test(bulletsSrc));
check('bullets.js update 有越界反弹分支 (_wallBouncesLeft > 0)', /_wallBouncesLeft\s*>\s*0/.test(bulletsSrc) && /_wallBouncesLeft--/.test(bulletsSrc));
check('bouncingBullet pattern 传入 wallBounces: 1', /bouncingBullet: function/.test(bulletsSrc) && /wallBounces:\s*1/.test(bulletsSrc));

console.log('== 4. elementalBonus 增伤 (T4.1) ==');
check('main.js 伤害计算消费 elementalBonus (1 + ...)', /\(1\s*\+\s*_elBonus\)/.test(mainSrc));
check('main.js 带元素子弹才触发加成', /if \(bullet\.element\)\s*\{/.test(mainSrc));

console.log('== 5. 中文文案 (抽查) ==');
check('upgrade-track 里程碑 toast 中文',
  /达到 Lv\.\$\{level\} 里程碑/.test(upgradeSrc) && /解锁终极清屏/.test(upgradeSrc));
check('config.js milestoneBonuses 注释中文', /里程碑真实数值加成/.test(cfgSrc));
check('bullets.js 墙反弹注释中文', /墙反弹上限 1 次保平衡/.test(bulletsSrc));
check('main.js 元素加成注释中文', /元素伤害加成/.test(mainSrc));

console.log('');
if (failures > 0) {
  console.error(`FAILED: ${failures} check(s) failed`);
  process.exit(1);
}
console.log('ALL PASS — T4.1/T4.2/T4.3 武器特殊机制完整落地');
