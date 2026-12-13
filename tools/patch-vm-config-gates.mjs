/**
 * patch-vm-config-gates.mjs — 把用 vm 执行 config 源码的门禁改为用共享加载器
 *
 * 背景：config 迁到 TS 后，`vm.runInContext(cfgSrc)` 会报
 * `SyntaxError: Unexpected token 'export'` —— vm 只吃纯 JS，不认 TS 的
 * `export const`。
 *
 * 做法：把这类门禁的
 *     const cfgSrc = readFileSync(... 'config.js');
 *     const ctx = vm.createContext(...);
 *     vm.runInContext(cfgSrc + '...', ctx, ...);
 *     const GAME_CONFIG = ctx.__GAME_CONFIG__;
 * 替换为
 *     import { loadGameConfig } from './load-game-config.mjs';
 *     const GAME_CONFIG = loadGameConfig();
 *
 * 若门禁只是做**文本断言**（grep 某字段存在），则改为 readGameConfigSource()。
 *
 * 本脚本只处理能识别的固定形态；无法识别的会列出，交人工处理。
 *
 * 用法: node tools/patch-vm-config-gates.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

const SKIP = new Set([
  'patch-vm-config-gates.mjs',
  'patch-config-refs.mjs',
  'fix-root-var.mjs',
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
  if (!/vm\.runInContext|createContext/.test(s)) continue;

  const before = s;

  // 找 `const cfgSrc = readFileSync(...)` 那一行
  const cfgSrcLine = s.match(/^const cfgSrc = readFileSync\([^\n]*game-config\.ts[^\n]*\);$/m);
  if (!cfgSrcLine) { manual.push(f); continue; }

  /*
   * 形态 A：整段是"读源码 → vm 求值 → 取 __GAME_CONFIG__"
   *   替换为 import 加载器 + loadGameConfig()
   */
  const vmBlockRe = /const cfgContext = vm\.createContext\([^;]*\);\s*\n\s*vm\.runInContext\([^\n]*\);\s*\n\s*const GAME_CONFIG = cfgContext\.__GAME_CONFIG__;/;
  if (vmBlockRe.test(s)) {
    s = s.replace(cfgSrcLine[0], '');
    s = s.replace(vmBlockRe, 'const GAME_CONFIG = loadGameConfig();');
    // 确保有 import
    if (!s.includes("from './load-game-config.mjs'")) {
      // 插到最后一个 import 之后
      const imports = [...s.matchAll(/^import[^\n]*;$/gm)];
      if (imports.length) {
        const last = imports[imports.length - 1];
        const at = last.index + last[0].length;
        s = s.slice(0, at)
          + "\nimport { loadGameConfig } from './load-game-config.mjs';"
          + s.slice(at);
      } else {
        s = "import { loadGameConfig } from './load-game-config.mjs';\n" + s;
      }
    }
    if (s !== before) { patched++; }
  } else {
    /*
     * 形态 B：只是拿源码做文本断言 → 换成 readGameConfigSource()
     */
    s = s.replace(/const cfgSrc = readFileSync\([^\n]*game-config\.ts[^\n]*\);/,
      'const cfgSrc = readGameConfigSource();');
    if (s !== before && !s.includes("from './load-game-config.mjs'")) {
      const imports = [...s.matchAll(/^import[^\n]*;$/gm)];
      if (imports.length) {
        const last = imports[imports.length - 1];
        const at = last.index + last[0].length;
        s = s.slice(0, at)
          + "\nimport { readGameConfigSource } from './load-game-config.mjs';"
          + s.slice(at);
      } else {
        s = "import { readGameConfigSource } from './load-game-config.mjs';\n" + s;
      }
    }
    if (s !== before) { patched++; }
  }

  if (s !== before && !DRY) fs.writeFileSync(abs, s);
  if (s !== before) console.log(`${DRY ? '[dry] ' : ''}patched ${f}`);
}

if (manual.length) {
  console.log('\n需人工处理（形态不匹配）:');
  for (const m of manual) console.log('  ' + m);
}
console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${patched} 个门禁脚本`);
