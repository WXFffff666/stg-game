import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const mainSrc = read('src/legacy/main.js');
const skillsSrc = read('src/legacy/skills.js');
const enemiesSrc = read('src/legacy/enemies.js');

// 1. main.js exposes _refreshActiveSynergies and wires playFactionUltimate + mitigation on Overdrive Burst
assert.match(
  mainSrc,
  /window\._refreshActiveSynergies = _refreshActiveSynergies;/,
  'main.js must expose window._refreshActiveSynergies',
);
assert.match(
  mainSrc,
  /function triggerOverdriveBurst\(\)[\s\S]*CombatRecord\.recordMitigated\(cleared \* 12\)[\s\S]*playFactionUltimate\(playerEntity\.factionId \|\| selectedFaction/,
  'main.js triggerOverdriveBurst must credit bullet-clear mitigation and trigger playFactionUltimate',
);

// 2. skills.js weapon & skill fusion celebrate with audio, particles, screenFlash, FloatingText, and synergy refresh
assert.match(
  skillsSrc,
  /v5\.3 武器融合成功仪式感演出[\s\S]*playLevelUp[\s\S]*playBountyClaim[\s\S]*screenFlash[\s\S]*_refreshActiveSynergies/,
  'skills.js executeWeaponFusion must play fanfare VFX/audio and refresh synergies',
);
assert.match(
  skillsSrc,
  /v5\.3 技能融合成功仪式感演出[\s\S]*playLevelUp[\s\S]*playBountyClaim[\s\S]*screenFlash[\s\S]*_refreshActiveSynergies/,
  'skills.js executeSkillFusion must play fanfare VFX/audio and refresh synergies',
);

// 3. enemies.js wave & Boss combat banners are 100% pure Chinese
assert.doesNotMatch(
  enemiesSrc,
  /BOSS WAVE|Elite Wave|Wave \$\{this\.waveNumber\} cleared!|⚠️ BOSS 即将来袭/,
  'enemies.js must not contain legacy English wave or Boss banner strings',
);
assert.match(
  enemiesSrc,
  /⚠️ 首领波次 第\$\{this\.waveNumber\}波 ⚠️[\s\S]*⚡ 精英波次 第\$\{this\.waveNumber\}波 ⚡[\s\S]*✅ 第\$\{this\.waveNumber\}波 已清空！/,
  'enemies.js must use pure-Chinese wave and clear banners',
);

console.log('verify-v53-polish: OK (faction overdrive audio, overdrive mitigation, fusion fanfare + synergy recalc, pure-Chinese wave/Boss banners)');
