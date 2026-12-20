import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const mainSrc = read('src/legacy/main.js');
const storageSrc = read('src/data/storage-managers.ts');

// 1. Shop purchase refreshes synergies before re-rendering shop cards
assert.match(
  mainSrc,
  /function _purchaseShopItem\(itemIndex\)[\s\S]*_refreshActiveSynergies\(\);[\s\S]*_renderShopItems\(\);/,
  'main.js _purchaseShopItem must call _refreshActiveSynergies() before _renderShopItems()',
);

// 2. Selling a weapon marks weapon bar dirty, refreshes synergies, and plays refund audio
assert.match(
  mainSrc,
  /window\._sellWeaponFromSlot = function\(slotIndex\)[\s\S]*_markWeaponBarDirty[\s\S]*_refreshActiveSynergies\(\);[\s\S]*playBountyClaim/,
  'main.js _sellWeaponFromSlot must mark weapon bar dirty, refresh synergies, and play refund audio',
);

// 3. Shop lock toggle and backpack sell play tactile audio
assert.match(
  mainSrc,
  /function _toggleLockItem\(itemIndex\)[\s\S]*playSelect\(\);[\s\S]*_renderShopItems\(\);/,
  'main.js _toggleLockItem must play select sound',
);
assert.match(
  mainSrc,
  /window\._sellBackpackItem = function\(itemType, itemId\)[\s\S]*playBountyClaim/,
  'main.js _sellBackpackItem must play refund audio',
);

// 4. Achievement unlock triggers celebratory audio
assert.match(
  storageSrc,
  /🏆 成就解锁:[\s\S]*playBountyClaim[\s\S]*playLevelUp/,
  'storage-managers.ts achievement unlock must trigger celebratory audio',
);

console.log('verify-v54-shop-synergy-sync: OK (shop buy/sell synergy sync, weapon bar dirty sync, lock/sell/achievement audio)');
