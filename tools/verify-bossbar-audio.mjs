/**
 * Verify: 中Boss 长血条 + Boss 入场/受击专属音效落地.
 * Run: node tools/verify-bossbar-audio.mjs
 *
 * Checks:
 *  1. ui.js Boss 扫描匹配 isBoss || isMidBoss(中Boss也显示全宽 DOM 血条)
 *  2. enemies.js _spawnMidBoss 设置 enemy.bossName = template.name
 *  3. enemies.js _spawnWaveBoss 调用 window.audio.playBossEntrance(bossType)
 *  4. enemies.js _spawnMidBoss 调用 window.audio.playBossEntrance(midId)
 *  5. audio.js playBossEntrance 至少 1 个调用者(不再死代码)
 *  6. audio.js 新增 playBossHit(受击专属音效)
 *  7. Enemy.takeDamage 在 isBoss||isMidBoss 时播放节流 playBossHit(≤1/150ms)
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src', 'legacy');

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log('  ✔ ' + name);
  } else {
    failures++;
    console.error('  ✘ ' + name + (detail ? ' — ' + detail : ''));
  }
}

// 提取从 start 处开始的括号平衡块(与 verify-i18n.mjs 一致)
function extractBalanced(src, startIdx) {
  let depth = 0;
  for (let i = startIdx; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(startIdx, i + 1);
    }
  }
  return src.slice(startIdx);
}

const uiSrc = readFileSync(path.join(SRC, 'ui.js'), 'utf8');
const enemiesSrc = readFileSync(path.join(SRC, 'enemies.js'), 'utf8');
// v3.1.6: audio.js 已迁到 src/engine/audio.ts（程序化转换，方法体未改）
const audioSrc = readFileSync(path.join(ROOT, 'src', 'engine', 'audio.ts'), 'utf8');

console.log('== 1. 中Boss 显示全宽 DOM 血条(ui.js Boss 扫描) ==');
const hudStart = uiSrc.indexOf('updateHUD()');
const bossScan = uiSrc.slice(hudStart, hudStart + 8000);
check('updateHUD Boss 扫描匹配 isBoss || isMidBoss',
  /\.isBoss\s*\|\|\s*[^;\n]*\.isMidBoss/.test(bossScan),
  'Boss 扫描循环未包含 isMidBoss 条件(中Boss 无血条)');

console.log('== 2. 中Boss 入场设置 bossName(enemies.js _spawnMidBoss) ==');
const midStart = enemiesSrc.indexOf('_spawnMidBoss(game, difficulty) {');
const midBlock = extractBalanced(enemiesSrc, enemiesSrc.indexOf('{', midStart));
check('_spawnMidBoss 设置 enemy.bossName = template.name',
  /enemy\.bossName\s*=\s*template\.name/.test(midBlock));

console.log('== 3. Boss 入场播放专属音效(_spawnWaveBoss / _spawnMidBoss) ==');
const waveStart = enemiesSrc.indexOf('_spawnWaveBoss(game, difficulty) {');
const waveBlock = extractBalanced(enemiesSrc, enemiesSrc.indexOf('{', waveStart));
check('_spawnWaveBoss 调用 playBossEntrance(bossType)',
  /window\.audio\.playBossEntrance\(\s*bossType\s*\)/.test(waveBlock),
  'Boss 生成处未调 playBossEntrance');
check('_spawnMidBoss 调用 playBossEntrance(midId)(走 default 分支)',
  /window\.audio\.playBossEntrance\(\s*midId\s*\)/.test(midBlock),
  '中Boss 生成处未调 playBossEntrance');

console.log('== 4. playBossEntrance 不再死代码(audio.js) ==');
const entranceCallers = (enemiesSrc.match(/\.playBossEntrance\s*\(/g) || []).length;
check('playBossEntrance 至少 1 个调用者', entranceCallers >= 1, `当前调用点 ${entranceCallers} 个`);

console.log('== 5. Boss 受击专属音效(audio.js playBossHit + enemies.js 节流钩子) ==');
check('audio.js 定义 playBossHit', /playBossHit\s*\(\)\s*\{/.test(audioSrc),
  'audio.js 缺少 playBossHit 定义');
const dmgStart = enemiesSrc.indexOf('takeDamage(amount)');
const dmgBlock = extractBalanced(enemiesSrc, enemiesSrc.indexOf('{', dmgStart));
check('takeDamage 中 Boss(含中Boss)受击钩子',
  /isBoss\s*\|\|\s*this\.isMidBoss/.test(dmgBlock),
  'takeDamage 未按 isBoss||isMidBoss 区分');
check('takeDamage 调用 playBossHit', /\.playBossHit\s*\(\)/.test(dmgBlock));
check('受击音效带 150ms 节流', /_lastBossHitAt/.test(dmgBlock) && /\b150\b/.test(dmgBlock),
  '缺少 _lastBossHitAt 节流(≤1/150ms)');

console.log(failures === 0 ? '\n✔ 全部通过' : `\n✘ ${failures} 项失败`);
process.exit(failures === 0 ? 0 : 1);
