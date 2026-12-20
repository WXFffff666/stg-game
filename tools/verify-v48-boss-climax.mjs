import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. Boss kill climax: full-screen bullet clear, 70ms hitstop, auto-magnet, layered audio
const mainSrc = read('src/legacy/main.js');
assert.match(
  mainSrc,
  /if \(enemy\.isBoss\)[\s\S]*_clearEnemyBulletsNear\(enemy\.x,\s*enemy\.y,\s*1600\)[\s\S]*triggerHitstop\(70,\s*0\.08\)[\s\S]*applyBuff\('magnet',\s*\{\s*range:\s*1600,\s*duration:\s*2200\s*\}\)/,
  'main.js Boss kill must trigger bullet clear, 70ms hitstop, and full-screen magnet',
);

// 2. Lethal-save protections (lethalDodge, lethalBlock, overdrive save) have clear, hitstop, audio, and mitigation record
const playerSrc = read('src/engine/player.ts');
assert.match(
  playerSrc,
  /金刚免死![\s\S]*__clearEnemyBulletsNear\(this\.x,\s*this\.y,\s*180\)[\s\S]*triggerHitstop\(40,\s*0\.16\)/,
  'player.ts lethalDodge must clear nearby bullets and trigger hitstop',
);
assert.match(
  playerSrc,
  /圣盾护体![\s\S]*triggerHitstop\(48,\s*0\.14\)/,
  'player.ts lethalBlock must trigger hitstop',
);
assert.match(
  playerSrc,
  /过载保命![\s\S]*triggerHitstop\(52,\s*0\.12\)/,
  'player.ts overdrive save must trigger hitstop',
);
const mitigatedCalls = (playerSrc.match(/CombatRecord\.recordMitigated\(/g) || []).length;
assert.ok(mitigatedCalls >= 4, `expected >= 4 CombatRecord.recordMitigated calls in player.ts, got ${mitigatedCalls}`);

// 3. Codex bosses tab uses _formatRichDesc
const uiSrc = read('src/legacy/ui.js');
assert.match(
  uiSrc,
  /this\._formatRichDesc\(b\.description \|\| ''\)/,
  'ui.js codex bosses tab must use _formatRichDesc',
);

console.log(`verify-v48-boss-climax: OK (boss climax, 3 lethal-save protections, ${mitigatedCalls} mitigation telemetry hooks, codex bosses rich desc)`);
