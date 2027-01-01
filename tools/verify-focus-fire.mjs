import fs from 'node:fs';
import assert from 'node:assert/strict';

const weapons = fs.readFileSync('src/engine/weapons.ts', 'utf8');
const main = fs.readFileSync('src/legacy/main.js', 'utf8');
const ui = fs.readFileSync('src/legacy/ui.js', 'utf8');
const css = fs.readFileSync('src/styles/main.css', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const readme = fs.readFileSync('README.md', 'utf8');
const config = fs.readFileSync('src/data/game-config.ts', 'utf8');
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const packageLock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));

assert.match(weapons, /if\s*\(this\.focusedSlot\s*===\s*i\)\s*effectiveFireRate\s*\/=?\s*1\.3/,
  'focused weapon should receive the documented 30% fire-rate bonus');
assert.match(weapons, /this\.focusedSlot\s*>=\s*\(this\.maxWeaponSlots\s*\|\|\s*this\.weaponSlots\.length\)/,
  'focus should clear if its slot is no longer available');
assert.match(main, /weaponManager\.toggleFocusedSlot\(slotIdx\)/,
  '1-6 hotkeys should toggle the matching focus slot');
assert.match(ui, /toggleFocusedSlot\(slotIdx\)/,
  'clicking a weapon HUD slot should toggle focus');
assert.match(ui, /focused-weapon/,
  'weapon HUD should expose a focused state');
assert.match(css, /\.hud-weapon-slot\.focused-weapon\s*\{[\s\S]*?box-shadow:/,
  'focused state should have a visible HUD treatment');
assert.match(html, /1-6[\s\S]{0,80}射速 \+30%[\s\S]{0,80}点击武器槽/,
  'in-game help should document focus controls and bonus');
assert.match(readme, /聚焦武器[\s\S]{0,100}射速 \+30%/,
  'README controls should document focus fire');
assert.equal(config.match(/VERSION:\s*'([^']+)'/)?.[1], packageJson.version,
  'legacy UI should display the documented current version');
assert.match(packageJson.version, /^\d+\.\d+\.\d+$/, 'package manifest uses a valid release version');
assert.equal(packageLock.version, packageJson.version, 'package lock root should match package manifest');
assert.equal(packageLock.packages[''].version, packageJson.version, 'locked root package should match package manifest');

console.log('Focus-fire verification passed');
