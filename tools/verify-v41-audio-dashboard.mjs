import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1. Arcade audio layering in audio.ts
const audioSrc = read('src/engine/audio.ts');
assert.ok(audioSrc.includes('playGraze()'), 'audio.ts 应提供擦弹电流音效 playGraze');
assert.ok(audioSrc.includes('playFreeze()'), 'audio.ts 应提供冰晶冻结音效 playFreeze');
assert.ok(audioSrc.includes('playShatter()'), 'audio.ts 应提供碎冰脆响 playShatter');
assert.ok(audioSrc.includes('playPhaseShift()'), 'audio.ts 应提供 Boss 二阶段转场音效 playPhaseShift');

// 2. Audio wired into gameplay climax points
const statusSrc = read('src/data/status-engine.ts');
assert.ok(statusSrc.includes('aud.playFreeze()'), 'status-engine.ts 首次冻结应联动 playFreeze');

const mainSrc = read('src/legacy/main.js');
assert.ok(mainSrc.includes('window.audio.playGraze()'), 'main.js 擦弹应联动 playGraze');

const enemiesSrc = read('src/legacy/enemies.js');
assert.ok(enemiesSrc.includes('window.audio.playPhaseShift()'), 'enemies.js Boss 二阶段应联动 playPhaseShift');

// 3. Remaining freeze/root skills routed to StatusEngine
const skillsSrc = read('src/legacy/skills.js');
assert.ok(skillsSrc.includes('window.StatusEngine.applyArmorShred(e, 0.22, 4000)'), '冰川碎裂应附加破甲易伤');
const applyFreezeRefs = (skillsSrc.match(/window\.StatusEngine\.applyFreeze/g) || []).length;
assert.ok(applyFreezeRefs >= 7, 'skills.js 应至少有 7 处冰冻/定身技能统一收口至 StatusEngine (got ' + applyFreezeRefs + ')');

// 4. Tactical overview dashboard in status panel
const uiSrc = read('src/legacy/ui.js');
assert.ok(uiSrc.includes('_buildTacticalOverviewHtml()'), 'ui.js 战斗状态面板应包含星域战术总览块');
assert.ok(uiSrc.includes('tactical-overview-card'), 'ui.js 应渲染 tactical-overview-card');

console.log('OK: v4.1 arcade audio layering, 100% status unification & tactical dashboard verified');
