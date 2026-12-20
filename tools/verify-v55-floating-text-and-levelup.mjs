import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const globalsSrc = read('src/app/globals.ts');
const mainSrc = read('src/legacy/main.js');
const uiSrc = read('src/legacy/ui.js');

// 1. globals.ts mounts window.FloatingText delegating to ParticleSystem.damageNumber
assert.match(
  globalsSrc,
  /w\.FloatingText = \{[\s\S]*spawn\(x: any, y: any, text: any, opts\?: any\)[\s\S]*ParticleSystem\.damageNumber\(x, y, text, color, isCrit, false\)/,
  'globals.ts must mount window.FloatingText delegating to ParticleSystem.damageNumber',
);

// 2. main.js level-up selection immediately refreshes synergies
assert.match(
  mainSrc,
  /skillManager\.learnSkill\(selectedItem\._data\.id\);[\s\S]*_refreshActiveSynergies\(\);[\s\S]*ui\.hideLevelUp\(\);/,
  'main.js level-up callback must call _refreshActiveSynergies() before ui.hideLevelUp()',
);

// 3. ui.js talent select & reset provide audio and reset toast feedback
assert.match(
  uiSrc,
  /self\._talentMgr\.reset\(\);[\s\S]*playSelect[\s\S]*🔄 已重置全部天赋点/,
  'ui.js talent reset must play select sound and show pure-Chinese toast',
);
assert.match(
  uiSrc,
  /if \(self\._talentMgr\.select\(bid, lIdx, tId\)\)[\s\S]*playPickup/,
  'ui.js talent node selection must play pickup sound',
);

console.log('verify-v55-floating-text-and-levelup: OK (FloatingText runtime bridge, level-up synergy sync, talent audio/toast)');
