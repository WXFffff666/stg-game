import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. Run-start lifecycle cleanup for _activeProtocol & _activeMutator
const mainSrc = read('src/legacy/main.js');
assert.match(
  mainSrc,
  /window\._activeSynergyBonuses = null;\s*window\._activeProtocol = null;\s*window\._activeMutator = null;/,
  'main.js must reset _activeProtocol and _activeMutator on run start',
);

// 2. Edge-triggered pause tactical snapshot (zero per-frame DOM writes)
assert.match(
  mainSrc,
  /if \(pauseShow !== _pauseOverlayShown\)[\s\S]*if \(pauseShow\)[\s\S]*_pauseSeedEl\.textContent = _pParts\.join\(' · '\);/,
  'main.js must update pause tactical snapshot only on pause state transition',
);

// 3. Boss CC-immunity ring VFX in enemies.js
const enemiesSrc = read('src/legacy/enemies.js');
assert.match(
  enemiesSrc,
  /this\.isBoss && this\._freezeImmuneUntil && !\(this\.frozenTimer > 0\) && Date\.now\(\) < this\._freezeImmuneUntil/,
  'enemies.js must render Boss freeze immunity shield ring during CC-immune window',
);

// 4. Share results includes CombatRecord rank/medals & tactical affixes
const uiSrc = read('src/legacy/ui.js');
assert.match(
  uiSrc,
  /_shareResults\(stats\)[\s\S]*CombatRecord\.getSummary\(\)[\s\S]*战术词缀:/,
  'ui.js _shareResults must include CombatRecord summary and tactical affixes',
);

console.log('verify-v45-lifecycle-vfx: OK (run-start reset, edge-triggered pause snapshot, Boss CC-immune VFX, enriched share report)');
