/**
 * verify-v36-overhaul.mjs — v3.6.0 星域战术协议、多 Boss 聚合血条、实时遥测 HUD 与极寒齐射修复门禁
 *
 * 用法: node tools/verify-v36-overhaul.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let errors = 0;
const ok = (m) => console.log('OK: ' + m);
const bad = (m) => { console.error('FAIL: ' + m); errors++; };
const assert = (cond, m) => (cond ? ok(m) : bad(m));
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1. 星域战术协议行为验证
{
  const out = transformSync(read('src/data/anomalies.ts'), { loader: 'ts', format: 'cjs', target: 'es2020' });
  const mod = { exports: {} };
  const sandbox = { console, Math, Number, Object, Array, isFinite, module: mod, exports: mod.exports };
  vm.createContext(sandbox);
  vm.runInContext(out.code, sandbox);
  const an = mod.exports;

  assert(an.resolveProtocolForWave(1) === null && an.resolveProtocolForWave(3) === null, '前 3 波热身期不激活协议');
  const p4 = an.resolveProtocolForWave(4);
  const p8 = an.resolveProtocolForWave(8);
  const p12 = an.resolveProtocolForWave(12);
  assert(p4 && p8 && p12 && p4.id !== p8.id && p8.id !== p12.id, `每 4 波轮换不同星域战术协议（${p4?.id} → ${p8?.id} → ${p12?.id}）`);
  assert(an.TACTICAL_PROTOCOLS.length >= 5, `战术协议池包含 ${an.TACTICAL_PROTOCOLS.length} 条协议`);
}

// 2. 极寒齐射真实发弹修复 + 协议冷却接入
{
  const skillsSrc = read('src/legacy/skills.js');
  assert(!/window\.createPlayerBullet/.test(skillsSrc), 'skills.js 已移除不存在的 window.createPlayerBullet 调用');
  assert(/_castCryoBarrage[\s\S]{0,900}new window\.Bullet\(/.test(skillsSrc), '_castCryoBarrage 使用真实 new window.Bullet 发射冰锥');
  assert(/window\._activeProtocol/.test(skillsSrc), 'skills.js 主动冷却接入星域战术协议倍率');
}

// 3. 实时 DPS、擦弹/超载战绩与战术协议接入
{
  const mainSrc = read('src/legacy/main.js');
  const bootSrc = read('src/engine/bootstrap.ts');
  assert(/recordGraze\(\)/.test(mainSrc) && /recordOverdrive\(\)/.test(mainSrc), 'main.js 已将擦弹与过载爆发接入战绩遥测');
  assert(/updateSnapshot\(\{\s*dtSec:\s*dt/.test(mainSrc), 'main.js 每帧推进实时 DPS 窗口');
  assert(/TacticalAnomalies\.resolveProtocolForWave/.test(mainSrc), 'main.js 已接入星域战术协议轮换与增益');
  assert(/TacticalAnomalies/.test(bootSrc), 'bootstrap.ts 已挂载 TacticalAnomalies');
}

// 4. 多 Boss 聚合血条与实时遥测 HUD 条
{
  const uiSrc = read('src/legacy/ui.js');
  assert(/多重首领\[/.test(uiSrc) && /_hudBossList/.test(uiSrc), 'ui.js 支持多 Boss 聚合血条与名称展示');
  assert(/hud-tactical-strip/.test(uiSrc) && /_tacticalStripCache/.test(uiSrc), 'ui.js 新增差量缓存的实时共鸣/协议/DPS 遥测条');
}

if (errors > 0) {
  console.error(`\nFAILED: ${errors} v3.6 check(s) failed`);
  process.exit(1);
}
console.log('\nALL v3.6 overhaul checks PASSED');
