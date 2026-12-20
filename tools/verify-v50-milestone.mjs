import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. playBountyClaim synth method in audio.ts
const audioSrc = read('src/engine/audio.ts');
assert.match(audioSrc, /playBountyClaim\(\)/, 'audio.ts must define playBountyClaim()');

// 2. Bounty claim audio, micro hitstop, and pure-Chinese callout in main.js
const mainSrc = read('src/legacy/main.js');
assert.match(
  mainSrc,
  /悬赏 \+' \+ _bGold \+ '金币!'[\s\S]*triggerHitstop\(32,\s*0\.22\)[\s\S]*playBountyClaim\(\)/,
  'main.js bounty claim must show pure-Chinese callout, trigger hitstop, and call playBountyClaim()',
);

// 3. All 4 meta-shop-desc cards in ui.js use _formatRichDesc
const uiSrc = read('src/legacy/ui.js');
const richMetaShopCount = (
  uiSrc.match(/descEl\.className = 'meta-shop-desc';\s*descEl\.innerHTML = this\._formatRichDesc\(item\.description\);/g) || []
).length;
assert.equal(richMetaShopCount, 4, `expected all 4 meta-shop-desc cards to use _formatRichDesc, got ${richMetaShopCount}`);

console.log('verify-v50-milestone: OK (playBountyClaim audio, bounty claim hitstop/callout, 4/4 meta-shop rich desc)');
