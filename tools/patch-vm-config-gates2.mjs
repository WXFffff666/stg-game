/**
 * patch-vm-config-gates2.mjs — 第二批：把剩余的 vm 执行 config 改为共享加载器
 *
 * 第一批（patch-vm-config-gates.mjs）只处理了"读源码 → vm → 取 __GAME_CONFIG__"
 * 的标准形态。实际还有几种变体：
 *
 *   A. 用自定义 readSrc() 而非 readFileSync
 *   B. 中间夹了 if (cfgSrc === null) 的守卫
 *   C. vm.runInContext 的参数写法不同
 *
 * 共同特征：都在 `vm.runInContext(...)` 里跑 config 源码，并从中取
 * `__GAME_CONFIG__`。本脚本用更宽松的匹配把它们统一替换掉。
 *
 * 用法: node tools/patch-vm-config-gates2.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

const SKIP = new Set([
  'patch-vm-config-gates2.mjs',
  'patch-vm-config-gates.mjs',
  'patch-config-refs.mjs',
  'fix-root-var.mjs',
  'fix-cfgsrc.mjs',
  'migrate-config.mjs',
  'verify-config-parity.mjs',
  'add-config-shim.mjs',
  'rewire-runtime-globals.mjs',
  'load-game-config.mjs',
]);

const files = fs.readdirSync(TOOLS).filter((f) => f.endsWith('.mjs') && !SKIP.has(f));

let patched = 0;
const manual = [];

for (const f of files) {
  const abs = path.join(TOOLS, f);
  let s = fs.readFileSync(abs, 'utf8');
  if (!s.includes('game-config.ts')) continue;
  if (!/vm\.runInContext/.test(s)) continue;

  const before = s;

  /*
   * 定位 `vm.runInContext(...)` 里跑 config 的那一行，并向前找到
   * `const cfgSrc = ...` 与可能的守卫块，向后找到 `const GAME_CONFIG = ...`。
   *
   * 用一个宽松的窗口：从 `const cfgSrc` 起，到 `const GAME_CONFIG =` 那行结束。
   */
  const startM = s.match(/const cfgSrc\s*=\s*[^\n]*game-config\.ts[^\n]*;/);
  const runM = s.match(/vm\.runInContext\([^\n]*__GAME_CONFIG__[^\n]*\);/);
  const endM = s.match(/const GAME_CONFIG\s*=\s*[^\n]*__GAME_CONFIG__[^\n]*;/);

  if (!startM || !runM || !endM) { manual.push(f); continue; }

  const from = startM.index;
  const to = endM.index + endM[0].length;

  // 只有当 runInContext 落在这个区间内时才整体替换
  if (runM.index < from || runM.index > to) { manual.push(f); continue; }

  const replacement = [
    '// config 已迁到 src/data/game-config.ts（TS），vm 无法直接执行 `export` 语法。',
    '// 用共享加载器转译后求值（tools/load-game-config.mjs）。',
    'const GAME_CONFIG = loadGameConfig();',
  ].join('\n');

  s = s.slice(0, from) + replacement + s.slice(to);

  // 确保 import
  if (!/from '\.\/load-game-config\.mjs'/.test(s)) {
    const imports = [...s.matchAll(/^import[^\n]*;$/gm)];
    const imp = "import { loadGameConfig } from './load-game-config.mjs';";
    if (imports.length) {
      const last = imports[imports.length - 1];
      const pos = last.index + last[0].length;
      s = s.slice(0, pos) + '\n' + imp + s.slice(pos);
    } else {
      s = imp + '\n' + s;
    }
  }

  if (s !== before) {
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}patched ${f}`);
    patched++;
  }
}

if (manual.length) {
  console.log('\n需人工处理:');
  for (const m of manual) console.log('  ' + m);
}
console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${patched} 个`);
