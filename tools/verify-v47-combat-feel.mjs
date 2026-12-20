import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. Combo milestone feedback & overdrive energy reward in main.js
const mainSrc = read('src/legacy/main.js');
assert.match(
  mainSrc,
  /game\.combo === 25 \|\| game\.combo === 50 \|\| \(game\.combo >= 100 && game\.combo % 100 === 0\)/,
  'main.js must trigger combo milestone feedback at 25/50/100+ combos',
);
assert.match(
  mainSrc,
  /连击!'[\s\S]*playGraze/,
  'main.js combo milestone must show Chinese callout and play audio cue',
);

// 2. Player shield break hitstop/audio/callout & mitigated damage telemetry in player.ts
const playerSrc = read('src/engine/player.ts');
assert.match(
  playerSrc,
  /CombatRecord\.recordMitigated\(absorbed\)/,
  'player.ts must record shield-absorbed damage to CombatRecord',
);
assert.match(
  playerSrc,
  /护盾破碎![\s\S]*playShatter[\s\S]*triggerHitstop\(28,\s*0\.25\)/,
  'player.ts shield break must trigger callout, shatter audio, and micro hitstop',
);

// 3. Codex weapons, skills, and factions use _formatRichDesc in ui.js
const uiSrc = read('src/legacy/ui.js');
assert.match(
  uiSrc,
  /this\._formatRichDesc\(w\.description \|\| w\.pattern \|\| ''\)/,
  'ui.js codex weapons tab must use _formatRichDesc',
);
assert.match(
  uiSrc,
  /this\._formatRichDesc\(skill\.description \|\| ''\)/,
  'ui.js codex skills tab must use _formatRichDesc',
);
assert.match(
  uiSrc,
  /this\._formatRichDesc\(f\.description \|\| ''\)/,
  'ui.js codex factions tab must use _formatRichDesc',
);

console.log('verify-v47-combat-feel: OK (combo milestones, shield-break feedback & mitigation telemetry, codex rich desc)');
