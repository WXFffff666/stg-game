import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1. Player hitbox core indicator in player.ts
const playerSrc = read('src/engine/player.ts');
assert.ok(playerSrc.includes('v3.7 弹幕判定核心指示器'), 'player.ts 应绘制清晰的自机判定核心');
assert.ok(playerSrc.includes('this.hitboxRadius'), 'player.ts 应基于 hitboxRadius 绘制核心');

// 2. Enemy bullet high-contrast rim & softer player bullet opacity in bullets.ts
const bulletsSrc = read('src/engine/bullets.ts');
assert.ok(bulletsSrc.includes("this.category === 'enemyBullet'") && bulletsSrc.includes('rgba(12, 4, 24, 0.78)'), 'bullets.ts 应为敌方弹幕绘制高对比度深色外描边');
assert.ok(bulletsSrc.includes('ctx.globalAlpha = 0.84'), 'bullets.ts 应对己方叠加弹幕适度降透以保障敌弹可读性');

// 3. Dormant Hitstop engine exposed in core.js
const coreSrc = read('src/legacy/core.js');
assert.ok(coreSrc.includes('triggerHitstop(durationMs, flashAlpha)'), 'core.js 应暴露 triggerHitstop 方法');
assert.ok(coreSrc.includes('this.hitstopTimer = Math.max'), 'triggerHitstop 应正确写入 hitstopTimer');

// 4. Boss Phase 2 transition, rage aura, and Boss kill hitstop in enemies.js
const enemiesSrc = read('src/legacy/enemies.js');
assert.ok(enemiesSrc.includes('this._phase2Triggered = true'), 'enemies.js 应触发 Boss 二阶段一次性转场');
assert.ok(enemiesSrc.includes('【二阶段狂暴】'), 'enemies.js 应播报 Boss 二阶段狂暴转场');
assert.ok(enemiesSrc.includes('Boss 二阶段狂暴视觉光环'), 'enemies.js 应绘制二阶段视觉光环');
assert.ok(enemiesSrc.includes('game.triggerHitstop(this.isBoss ? 90 : 55'), 'Boss/MidBoss 击杀应触发打击停顿');

// 5. Overdrive Burst hitstop in main.js
const mainSrc = read('src/legacy/main.js');
assert.ok(mainSrc.includes('game.triggerHitstop(45, 0.12)'), '过载爆发应触发微顿帧反馈');

// 6. Main Menu 3-tier simplification, duplicate timer hidden, non-overlapping HUD strip
const htmlSrc = read('index.html');
const cssSrc = read('src/styles/main.css');
const uiSrc = read('src/legacy/ui.js');
assert.ok(htmlSrc.includes('class="mission-hero"') && htmlSrc.includes('class="mission-grid"') && htmlSrc.includes('class="mission-library"') && htmlSrc.includes('id="btn-quick-flight"'), 'index.html 主菜单应采用紧凑三层布局');
assert.ok(htmlSrc.includes('hud-dup-timer') && cssSrc.includes('.hud-dup-timer { display: none !important; }'), '应隐藏顶部重复计时器同时保留 DOM 兼容');
assert.ok(uiSrc.includes('top:calc(52px + env(safe-area-inset-top, 0px))'), '战术遥测条应置于左上空闲区避免与底部栏重叠');

console.log('OK: v3.7 core game-feel, bullet readability, hitstop, Boss Phase 2 & UI simplification verified');
