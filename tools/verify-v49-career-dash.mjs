import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. Leaderboard career summary banner & fusion recipe rich desc in ui.js
const uiSrc = read('src/legacy/ui.js');
assert.match(
  uiSrc,
  /lb-career-summary[\s\S]*指挥官生涯档案[\s\S]*career\.highestPeakDps/,
  'ui.js showLeaderboard must render career summary banner from CombatRecord.getCareer()',
);
assert.match(
  uiSrc,
  /descEl\.className = 'fs-card-desc';\s*descEl\.innerHTML = self\._formatRichDesc\(recipe\.description\);/,
  'ui.js fusion recipe cards must use _formatRichDesc',
);

// 2. Phase dash origin trail, mitigation telemetry, and bullet-clear callout in main.js
const mainSrc = read('src/legacy/main.js');
assert.match(
  mainSrc,
  /var startX = playerEntity\.x, startY = playerEntity\.y;[\s\S]*recordMitigated\(cleared \* 12\)[\s\S]*破弹 ×' \+ cleared/,
  'main.js triggerPhaseDash must track origin trail, mitigated damage, and bullet-clear callout',
);

console.log('verify-v49-career-dash: OK (leaderboard career banner, fusion rich desc, phase-dash feedback & telemetry)');
