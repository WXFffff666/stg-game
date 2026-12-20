import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const audioSrc = read('src/engine/audio.ts');
const itemsSrc = read('src/engine/items.ts');
const enemiesSrc = read('src/legacy/enemies.js');
const mainSrc = read('src/legacy/main.js');

// 1. audio.ts provides playTelegraph()
assert.match(
  audioSrc,
  /playTelegraph\(\)\s*\{[\s\S]*telegraphLo[\s\S]*telegraphHi/,
  'audio.ts must define playTelegraph() with layered lock-on sweep',
);

// 2. items.ts ActiveItemManager.use triggers audio, particles, floating callout, and hitstop
assert.match(
  itemsSrc,
  /isTactical[\s\S]*playPhaseShift[\s\S]*triggerHitstop\(36, 0\.16\)[\s\S]*ParticleSystem\.spawn[\s\S]*FloatingText\.spawn/,
  'items.ts ActiveItemManager.use must trigger audio, hitstop, particle burst, and floating text',
);

// 3. enemies.js uses playTelegraph() and pure-Chinese 首领 fallback on Boss specials, plus deterministic vulnerable cracks
assert.match(
  enemiesSrc,
  /skill === 'crossLaser'[\s\S]*playTelegraph[\s\S]*this\.bossName \|\| '首领'[\s\S]*skill === 'gravityPull'[\s\S]*playTelegraph[\s\S]*this\.bossName \|\| '首领'/,
  'enemies.js must play telegraph audio and use pure-Chinese 首领 fallback on Boss specials',
);
assert.match(
  enemiesSrc,
  /this\._vulnerableTimer > 0[\s\S]*Math\.abs\(Math\.sin\(_fxT \* 6 \+ vi \* 1\.7\)\)/,
  'enemies.js vulnerable ice crack rendering must be deterministic without Math.random()',
);

// 4. main.js celebrates synergy activation/upgrade, resets _prevSynergyTiers, and wires Aegis counter-pulse feedback
assert.match(
  mainSrc,
  /window\._prevSynergyTiers = null;/,
  'main.js must reset _prevSynergyTiers on run start',
);
assert.match(
  mainSrc,
  /羁绊' \+ \(isUpgrade \? '进阶' : '激活'\)[\s\S]*playBountyClaim[\s\S]*FloatingText\.spawn/,
  'main.js must celebrate new synergy activations and tier upgrades',
);
assert.match(
  mainSrc,
  /var cleared = _clearEnemyBulletsNear\(playerEntity\.x, playerEntity\.y, rad\);[\s\S]*CombatRecord\.recordMitigated\(cleared \* 12\)[\s\S]*🛡️ 反制脉冲 ×' \+ cleared/,
  'main.js _triggerAegisCounterPulse must record mitigated damage and show callout',
);

console.log('verify-v52-combat-feedback: OK (playTelegraph, active-item juice, synergy activation fanfare, Aegis counter-pulse, deterministic crack VFX)');
