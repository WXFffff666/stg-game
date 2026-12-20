import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. Mutator skillCooldownMult & scoreMult closure
const skillsSrc = read('src/legacy/skills.js');
assert.match(
  skillsSrc,
  /var mutMult = \(window\._activeMutator && window\._activeMutator\.skillCooldownMult\) \|\| 1;/,
  'skills.js must multiply active mutator skillCooldownMult into active skill cooldowns',
);
assert.match(
  skillsSrc,
  /synMult \* protoMult \* mutMult/,
  'skills.js finalMult must combine synMult, protoMult, and mutMult',
);

const mainSrc = read('src/legacy/main.js');
assert.match(
  mainSrc,
  /const mutScoreMult = \(window\._activeMutator && window\._activeMutator\.scoreMult\) \|\| 1;/,
  'main.js must read mutScoreMult from window._activeMutator.scoreMult',
);
assert.match(
  mainSrc,
  /enemy\.score \* comboMult \* scoreMult \* mutScoreMult/,
  'main.js must apply mutScoreMult to scoreGain',
);

// 2. StatusEngine routing completeness in skills.js (applyBlind / applyFreeze / applyShock)
const blindCalls = (skillsSrc.match(/StatusEngine\.applyBlind\(/g) || []).length;
assert.ok(blindCalls >= 10, `expected >= 10 StatusEngine.applyBlind calls in skills.js, got ${blindCalls}`);

const shockCalls = (skillsSrc.match(/StatusEngine\.applyShock\(/g) || []).length;
assert.ok(shockCalls >= 4, `expected >= 4 StatusEngine.applyShock calls in skills.js, got ${shockCalls}`);

// 3. Game Over tactical recap & pure-Chinese metrics in ui.js
const uiSrc = read('src/legacy/ui.js');
assert.match(uiSrc, /combat-tactical-recap/, 'ui.js must render combat-tactical-recap row in showGameOver');
assert.match(uiSrc, /📊 战术复盘/, 'ui.js must display pure Chinese tactical recap label');
assert.doesNotMatch(uiSrc, /峰值DPS/, 'ui.js showGameOver must not contain mixed English DPS token');

console.log(
  `verify-v44-combat-closure: OK (mutator CD+score wired, ${blindCalls} applyBlind & ${shockCalls} applyShock routed, game-over tactical recap verified)`,
);
