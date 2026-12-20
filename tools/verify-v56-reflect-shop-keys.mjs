import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const enemiesSrc = read('src/legacy/enemies.js');
const mainSrc = read('src/legacy/main.js');
const uiSrc = read('src/legacy/ui.js');

// 1. enemies.js caps mirror & reflect-affix damage at 12% maxHp and displays 🪞 反伤! callout
assert.match(
  enemiesSrc,
  /var _mCap = Math\.max\(8, Math\.floor\(\(game\.player\.maxHp \|\| 100\) \* 0\.12\)\);[\s\S]*🪞 反伤!/,
  'enemies.js mirror reflect must cap damage at 12% maxHp and show callout',
);
assert.match(
  enemiesSrc,
  /var _rCap = Math\.max\(8, Math\.floor\(\(gameR\.player\.maxHp \|\| 100\) \* 0\.12\)\);[\s\S]*🪞 反伤!/,
  'enemies.js reflect affix must cap damage at 12% maxHp and show callout',
);

// 2. main.js supports R reroll and Enter/Escape/B close while shop is open
assert.match(
  mainSrc,
  /if \(window\._shopState && window\._shopState\.open\) \{[\s\S]*_rerollShop\(\);[\s\S]*_waveShopContinue\(\);[\s\S]*_closeInRunShop\(\);/,
  'main.js must support R reroll and Enter/Escape/B close while shop is open',
);

// 3. ui.js toggleBackpack registers _backpackEscHandler and plays select audio
assert.match(
  uiSrc,
  /this\._renderBackpack\(\);[\s\S]*playSelect[\s\S]*this\._backpackEscHandler = function\(e\)[\s\S]*document\.addEventListener\('keydown', this\._backpackEscHandler\);/,
  'ui.js toggleBackpack must register _backpackEscHandler and play select audio',
);

console.log('verify-v56-reflect-shop-keys: OK (reflect 12% cap + callout, shop keyboard shortcuts, backpack Escape handler)');
