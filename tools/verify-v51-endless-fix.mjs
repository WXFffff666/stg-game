import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const mainSrc = read('src/legacy/main.js');

// 1. Endless mode detection uses isEndlessMode() for mutator resolution
assert.match(
  mainSrc,
  /var _isEndl = !!\(isEndlessMode\(\) \|\| window\._isEndlessMode/,
  'main.js must use isEndlessMode() when resolving endless mutators',
);

// 2. Run-start resets _lastWaveForMagnet
assert.match(
  mainSrc,
  /window\._activeMutator = null;\s*window\._lastWaveForMagnet = 1;/,
  'main.js must reset _lastWaveForMagnet = 1 on run start',
);

// 3. Wave-advance 15% shield breather + wave callout
assert.match(
  mainSrc,
  /playerEntity\.maxShield \* 0\.15[\s\S]*🌊 第' \+ _curW \+ '波/,
  'main.js must grant 15% shield breather and wave callout on wave advance',
);

// 4. Wave shop title displays active protocol & mutator context
assert.match(
  mainSrc,
  /var _shopTags = \['🛒 波次商店 · 第' \+ \(waveSpawner \? waveSpawner\.waveNumber : 0\) \+ '波'\];[\s\S]*window\._activeProtocol[\s\S]*window\._activeMutator/,
  'main.js wave shop title must display active protocol and mutator',
);

console.log('verify-v51-endless-fix: OK (isEndlessMode fix, _lastWaveForMagnet reset, wave breather, shop tactical header)');
