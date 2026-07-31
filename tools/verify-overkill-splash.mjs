/**
 * W2-20: 验证 handleOverkillSplash 溢出溅射修复。
 *
 * 从 src/legacy/main.js 中提取真实 handleOverkillSplash 源码,
 * 在 vm 沙箱中 mock 依赖后执行,断言:
 *   1. 100 伤害击杀 10HP 敌人(preDamageHp=10, enemy.hp 死亡后为 0)
 *      → overkill = 90(而非 100),溅射 = floor(90*0.3) = 27(而非 30)
 *   2. 链式溅射:27 溅射伤害击杀 10HP 目标 → overkill2 = 17 → 二次溅射 = 5(而非 8)
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const mainSrc = readFileSync(
  fileURLToPath(new URL('../src/legacy/main.js', import.meta.url)),
  'utf8'
);

// 用平衡花括号提取 handleOverkillSplash 函数体(兼容内部嵌套 {})
const start = mainSrc.indexOf('function handleOverkillSplash');
if (start === -1) {
  console.error('FAIL: handleOverkillSplash not found in main.js');
  process.exit(1);
}
const firstBrace = mainSrc.indexOf('{', start);
let depth = 0;
let end = -1;
for (let i = firstBrace; i < mainSrc.length; i++) {
  if (mainSrc[i] === '{') depth++;
  else if (mainSrc[i] === '}') {
    depth--;
    if (depth === 0) { end = i + 1; break; }
  }
}
const fnSource = mainSrc.slice(start, end);

// 构建测试沙箱
function buildSplash(enemies) {
  const splashLog = []; // 记录每次溅射伤害
  const sandbox = {
    console,
    Math,
    game: { enemies },
    window: {
      ParticleSystem: {
        damageNumber() {},
        spark() {},
        spawn() {},
      },
    },
  };
  // spawnRippleEffect 是 main.js 里的嵌套函数,在此 mock
  sandbox.spawnRippleEffect = function () {};
  sandbox.__splashLog = splashLog;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(fnSource, ctx);
  // 拦截 damageNumber 记录溅射伤害
  sandbox.window.ParticleSystem.damageNumber = (x, y, dmg) => splashLog.push(dmg);
  return { splash: sandbox.handleOverkillSplash, splashLog };
}

function makeEnemy(x, y, hp, size = 20) {
  return {
    x, y, hp, size,
    active: true,
    takeDamage(d) {
      this.hp -= d;
      if (this.hp <= 0) this.active = false;
      return this.hp > 0;
    },
  };
}

let failures = 0;
function assert(cond, msg) {
  if (!cond) { failures++; console.log('  FAIL: ' + msg); }
  else { console.log('  PASS: ' + msg); }
}

// ---- 场景 1:100 伤杀 10HP 敌人,溅射应为 27 而非 30 ----
console.log('\n[Scenario 1] 100 damage kills 10HP enemy (preDamageHp=10)');
const deadEnemy = makeEnemy(0, 0, 0); // 死亡后 hp 归 0
const nearby = makeEnemy(10, 0, 50);
const { splash, splashLog } = buildSplash([deadEnemy, nearby]);

const overkill = 100 - 10; // 修复后:damage - preDamageHp = 90
const expectedSplash = Math.floor(overkill * 0.3); // 27
splash(deadEnemy, 100, 0, 10); // preDamageHp = 10

assert(overkill === 90, `overkill = ${overkill} (expect 90)`);
assert(expectedSplash === 27, `expected splash = ${expectedSplash} (expect 27)`);
assert(splashLog.length === 1, `splash applied ${splashLog.length} time(s) (expect 1)`);
assert(splashLog[0] === 27, `splash damage = ${splashLog[0]} (expect 27, not 30)`);
assert(nearby.hp === 50 - 27, `nearby.hp = ${nearby.hp} (expect ${50 - 27})`);

// ---- 场景 2:链式溅射,27 击杀 10HP 目标 → overkill2=17 → 二次溅射 5 ----
console.log('\n[Scenario 2] chain splash: 27 splash kills 10HP target -> re-splash 5');
const deadEnemy2 = makeEnemy(0, 0, 0);
deadEnemy2.active = false; // 已死亡敌人 active=false,递归扫描时被 !e.active 跳过
const chainTarget = makeEnemy(10, 0, 10); // 10HP,会被 27 溅射击杀
// 距 deadEnemy2 85px(初始溅射 80px 外),距 chainTarget 75px(二次溅射 80px 内)
const chainNearby = makeEnemy(85, 0, 50);
const { splash: splash2, splashLog: log2 } = buildSplash([deadEnemy2, chainTarget, chainNearby]);

splash2(deadEnemy2, 100, 0, 10); // splash = 27
assert(!chainTarget.active, `chain target killed (active=${chainTarget.active})`);
const overkill2 = 27 - 10; // 17
assert(overkill2 === 17, `overkill2 = ${overkill2} (expect 17)`);
assert(log2.length === 2, `total splashes = ${log2.length} (expect 2)`);
assert(log2[0] === 27, `first splash = ${log2[0]} (expect 27)`);
assert(log2[1] === Math.floor(17 * 0.3), `second splash = ${log2[1]} (expect ${Math.floor(17 * 0.3)} = 5)`);
assert(chainNearby.hp === 50 - 5, `chain nearby.hp = ${chainNearby.hp} (expect ${50 - 5})`);

// ---- 场景 3:非溢出(preDamageHp >= damage)不应溅射 ----
console.log('\n[Scenario 3] no overkill (preDamageHp=200 > damage=100) -> no splash');
const enemy3 = makeEnemy(0, 0, 0);
const nearby3 = makeEnemy(10, 0, 50);
const { splash: splash3, splashLog: log3 } = buildSplash([enemy3, nearby3]);
splash3(enemy3, 100, 0, 200);
assert(log3.length === 0, `splashes = ${log3.length} (expect 0)`);
assert(nearby3.hp === 50, `nearby.hp unchanged = ${nearby3.hp} (expect 50)`);

console.log('');
if (failures > 0) {
  console.error(`RESULT: FAIL (${failures} assertion(s) failed)`);
  process.exit(1);
}
console.log('RESULT: PASS - overkill splash uses preDamageHp, splash = floor(overkill*0.3)');
