/**
 * verify-multispawn.mjs — 多怪种/多方向入场波次校验 (T40, T27)
 *
 * 断言:
 *  1. src/legacy/enemies.js:
 *     - 引用 WAVES.compositionDefault(波次组成默认配置, _getWaveComposition);
 *     - 引用 entryEdges(多方向入场边, 由 _spawnGroup 随机边计算注入);
 *     - _getWaveComposition() 方法存在。
 *  2. src/legacy/config.js: WAVES 对象内同时含 compositionDefault 与 entryEdges。
 *
 * 用法: node tools/verify-multispawn.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(root, p), 'utf8'); }
  catch { return ''; }
};

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

// --- 1. enemies.js 引用 ---
{
  const src = read('src/legacy/enemies.js');
  if (!src) {
    fail('src/legacy/enemies.js 不存在');
  } else {
    if (src.includes('compositionDefault')) ok('enemies.js 引用 WAVES.compositionDefault(组成默认)');
    else fail('enemies.js 缺少 compositionDefault 引用');
    if (src.includes('entryEdges')) ok('enemies.js 引用 entryEdges(多方向入场)');
    else fail('enemies.js 缺少 entryEdges 引用');
    if (/_getWaveComposition\s*\(\s*\)\s*\{/.test(src)) ok('enemies.js 含 _getWaveComposition() 组成解析方法');
    else fail('enemies.js 缺少 _getWaveComposition()');
    if (/GAME_CONFIG\.WAVES/.test(src)) ok('enemies.js 从 GAME_CONFIG.WAVES 读取波次配置');
    else fail('enemies.js 未从 GAME_CONFIG.WAVES 读取配置');
  }
}

// --- 2. config.js WAVES 块 ---
{
  const src = read('src/data/game-config.ts');
  if (!src) {
    fail('src/legacy/config.js 不存在');
  } else {
    const start = src.indexOf('WAVES: {');
    const end = start === -1 ? -1 : src.indexOf('\n  },', start);
    if (start === -1 || end === -1) {
      fail('config.js 未找到 WAVES 对象');
    } else {
      const block = src.slice(start, end);
      if (block.includes('compositionDefault')) ok('config.js WAVES 含 compositionDefault');
      else fail('config.js WAVES 缺少 compositionDefault');
      if (block.includes('entryEdges')) ok('config.js WAVES 含 entryEdges');
      else fail('config.js WAVES 缺少 entryEdges');
    }
  }
}

console.log(errors ? `\n${errors} multispawn verification error(s)` : '\nMultispawn verification passed');
process.exit(errors ? 1 : 0);
