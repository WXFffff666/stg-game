/**
 * patch-mount-assertions.mjs — 把"查 runtime.ts 的 window 挂载"断言改为查 globals.ts
 *
 * v3.1.19 把全局注入从 runtime.ts 搬到了 src/app/globals.ts（它必须是
 * runtime 的第一个 import，否则注入晚于 legacy 求值 —— 这是本轮排查最久的问题）。
 *
 * 有 4 个门禁仍在断言 `runtimeSrc` 里有某个 window 挂载，会误报失败。
 * 本脚本让它们**两个文件都查**（更宽容，也符合实际：import 在 runtime、
 * 挂载在 globals）。
 *
 * 用法: node tools/patch-mount-assertions.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

/** [文件, 原断言行片段, 新断言行] */
const EDITS = [
  {
    file: 'verify-layer-binding.mjs',
    from: "assert(/__layerBinding/.test(runtimeSrc), 'runtime.ts 注入 window.__layerBinding')",
    to: "assert(/__layerBinding/.test(runtimeSrc) || /__layerBinding/.test(globalsSrc), 'window.__layerBinding 已注入（globals.ts 或 runtime.ts）')",
  },
  {
    file: 'verify-particles.mjs',
    from: "assert(/window\\.ParticleSystem|\\.ParticleSystem\\b/.test(runtimeSrc), 'runtime 挂载 window.ParticleSystem')",
    to: "assert(/window\\.ParticleSystem|w\\.ParticleSystem|\\.ParticleSystem\\b/.test(globalsSrc) || /window\\.ParticleSystem/.test(runtimeSrc), 'window.ParticleSystem 已挂载（globals.ts 或 runtime.ts）')",
  },
  {
    file: 'verify-storage-core.mjs',
    from: "assert(/__storageCore/.test(runtimeSrc), 'runtime.ts 注入 window.__storageCore')",
    to: "assert(/__storageCore/.test(runtimeSrc) || /__storageCore/.test(globalsSrc), 'window.__storageCore 已注入（globals.ts 或 runtime.ts）')",
  },
  {
    file: 'verify-weapon-loadout.mjs',
    from: "assert(/__weaponLoadout/.test(runtimeSrc), 'runtime 注入 window.__weaponLoadout')",
    to: "assert(/__weaponLoadout/.test(runtimeSrc) || /__weaponLoadout/.test(globalsSrc), 'window.__weaponLoadout 已注入（globals.ts 或 runtime.ts）')",
  },
];

const READ_GLOBALS = `  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');\n`;

let fixed = 0;
for (const e of EDITS) {
  const abs = path.join(TOOLS, e.file);
  if (!fs.existsSync(abs)) { console.log(`SKIP ${e.file}（不存在）`); continue; }
  let s = fs.readFileSync(abs, 'utf8');
  const before = s;

  if (!s.includes(e.from)) {
    // 已经是新写法？
    if (s.includes(e.to)) { console.log(`SKIP ${e.file}（已是新断言）`); continue; }
    console.log(`MISS ${e.file}（找不到原断言）`);
    continue;
  }

  s = s.replace(e.from, e.to);

  // 确保 globalsSrc 已定义（插在 runtimeSrc 定义之后）
  if (!/const globalsSrc\s*=/.test(s)) {
    const m = s.match(/^.*const runtimeSrc\s*=[^\n]*\n/m);
    if (m) {
      const at = m.index + m[0].length;
      s = s.slice(0, at) + READ_GLOBALS + s.slice(at);
    } else {
      console.log(`MISS ${e.file}（找不到 runtimeSrc 定义）`);
      continue;
    }
  }

  if (s !== before) {
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}fixed ${e.file}`);
    fixed++;
  }
}
console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${fixed} 个`);
