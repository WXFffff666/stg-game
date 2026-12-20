import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1. Auto-magnet surge on wave advance in main.js
const mainSrc = read('src/legacy/main.js');
assert.ok(mainSrc.includes("applyBuff('magnet', { range: 1400, duration: 1600 })"), 'main.js 切波时应触发 1.6s 全屏掉落磁力吸附');
assert.ok(mainSrc.includes('window._lastWaveForMagnet'), 'main.js 应记录上一次波次号避免重复触发磁力');

// 2. Bullet freeze & shock unified through StatusEngine + shatter kill audio/VFX
assert.ok(mainSrc.includes('window.StatusEngine.applyFreeze(enemy, 1500)'), '子弹冻结应走统一 StatusEngine.applyFreeze');
assert.ok(mainSrc.includes('window.StatusEngine.applyShock(enemy, 2000'), '连锁闪电应走统一 StatusEngine.applyShock');
assert.ok(mainSrc.includes('window.audio.playShatter()'), '冻结目标被击杀时应触发碎冰音效 playShatter');
assert.ok(mainSrc.includes('💥 碎冰!'), '冻结目标被击杀时应显示碎冰飘字');

// 3. Low-HP peripheral danger edge vignette in core.js
const coreSrc = read('src/legacy/core.js');
assert.ok(coreSrc.includes('v4.2 低血量危急边缘脉动红框'), 'core.js 应绘制低血量边缘预警脉动框');
assert.ok(coreSrc.includes('hpRatio <= 0.25'), '低血量预警应在 <=25% 血量时触发');

console.log('OK: v4.2 wave auto-magnet surge, shatter kill audio/VFX, unified bullet CC & low-HP vignette verified');
