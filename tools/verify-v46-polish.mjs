import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. Faction & embedded character cards use _formatRichDesc
const uiSrc = read('src/legacy/ui.js');
assert.match(
  uiSrc,
  /desc\.className = 'fc-desc';\s*desc\.innerHTML = this\._formatRichDesc\(char\.description\);/,
  'ui.js _showFactionSelectScreen character cards must use _formatRichDesc',
);
assert.match(
  uiSrc,
  /fdesc\.innerHTML = this\._formatRichDesc\(\(f\.description \|\| ''\) \+ sigHint\);/,
  'ui.js _renderFactionGrid faction cards must use _formatRichDesc',
);

// 2. Overdrive golden pulse border in core.js
const coreSrc = read('src/legacy/core.js');
assert.match(
  coreSrc,
  /window\.grazeOverdrive[\s\S]*odFx\.isOverdrive[\s\S]*rgba\(255, 215, 70,/,
  'core.js must render Overdrive golden pulse border during overdrive',
);

// 3. Overdrive burst audio layering in main.js
const mainSrc = read('src/legacy/main.js');
assert.match(
  mainSrc,
  /triggerOverdriveBurst\(\)[\s\S]*playPhaseShift\(\)[\s\S]*playLevelUp\(\)/,
  'main.js triggerOverdriveBurst must layer playPhaseShift and playLevelUp audio',
);

console.log('verify-v46-polish: OK (faction/char rich desc, overdrive border VFX, overdrive audio layering)');
