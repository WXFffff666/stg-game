/**
 * verify-nodrops.mjs — 掉落实体移除 + 击杀直给校验 (T40, T6/T7)
 *
 * 断言:
 *  1. 全 src(js/ts, 注释除外)无 GoldCoin / XPOrb / createGoldCoin /
 *     createXPOrb / _isGoldCoin —— 掉落实体已全面移除(注释提及不算)。
 *  2. src/legacy/main.js 击杀直给存在:
 *     - addInRunGold( 调用存在;
 *     - 至少一处调用紧邻 KILL_GOLD_WAVE_GROWTH(击杀直给, 非掉落上下文);
 *     - KILL_GOLD_BASE_RATIO 基准系数存在。
 *
 * 用法: node tools/verify-nodrops.mjs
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

// 注释剥离(// 行注释与 /* */ 块注释; 粗略即可, 足够覆盖"注释除外"语义)
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\r\n]*/g, '');
}

// --- 1. 全 src 无掉落实体符号 ---
{
  const tokens = ['GoldCoin', 'XPOrb', 'createGoldCoin', 'createXPOrb', '_isGoldCoin'];
  const walk = (dir, acc = []) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, acc);
      else if (/\.(js|ts)$/.test(e.name)) acc.push(p);
    }
    return acc;
  };
  const files = walk(path.join(root, 'src'));
  let found = 0;
  for (const f of files) {
    const rel = path.relative(root, f).replace(/\\/g, '/');
    const code = stripComments(read(rel));
    const lines = code.split('\n');
    lines.forEach((l, i) => {
      for (const t of tokens) {
        if (l.includes(t)) {
          fail(`${rel}:${i + 1} 残留掉落符号 ${t}: ${l.trim().slice(0, 90)}`);
          found++;
        }
      }
    });
  }
  if (found === 0) ok(`全 src ${files.length} 文件(注释除外)无 GoldCoin/XPOrb/createGoldCoin/createXPOrb/_isGoldCoin`);
}

// --- 2. main.js 击杀直给 ---
{
  const main = read('src/legacy/main.js');
  if (!main) {
    fail('src/legacy/main.js 不存在');
  } else {
    const calls = [...main.matchAll(/addInRunGold\s*\(/g)];
    if (calls.length > 0) ok(`main.js 含 ${calls.length} 处 addInRunGold( 调用(直给通道)`);
    else fail('main.js 缺少 addInRunGold( 调用');
    // 击杀直给: 调用上下文紧邻 KILL_GOLD_WAVE_GROWTH(波次增长), 且非掉落上下文
    const killCall = calls.find((m) => {
      const before = main.slice(Math.max(0, m.index - 500), m.index);
      return before.includes('KILL_GOLD_WAVE_GROWTH');
    });
    if (killCall) {
      ok('击杀直给存在: addInRunGold 调用上下文含 KILL_GOLD_WAVE_GROWTH(非掉落上下文)');
    } else {
      fail('未找到击杀直给 addInRunGold 调用(KILL_GOLD_WAVE_GROWTH 上下文)');
    }
    if (main.includes('KILL_GOLD_BASE_RATIO')) ok('KILL_GOLD_BASE_RATIO 基准系数存在');
    else fail('main.js 缺少 KILL_GOLD_BASE_RATIO');
    // 直给公式: baseGold * (1 + wave * growth)
    if (/addInRunGold\s*\(\s*Math\.floor\s*\(\s*baseGold\s*\*/.test(main)) {
      ok('击杀直给公式 = baseGold × (1 + 波次 × growth)');
    } else {
      fail('击杀直给公式异常(应为 addInRunGold(Math.floor(baseGold * ...)))');
    }
  }
}

console.log(errors ? `\n${errors} nodrops verification error(s)` : '\nNodrops verification passed');
process.exit(errors ? 1 : 0);
