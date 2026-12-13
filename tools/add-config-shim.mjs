/**
 * add-config-shim.mjs — 给 legacy 模块加 GAME_CONFIG 垫片
 *
 * 背景（v3.1.19 迁移 config.js 时踩到）：
 *   GAME_CONFIG 原先是 legacy 内部的 `const`（config.js 第 9 行），
 *   迁到 src/data/game-config.ts 后变成 ES 模块导出。
 *
 *   13 个 legacy 模块里有 298 处 `GAME_CONFIG` **裸标识符**引用，其中一部分
 *   在**模块求值期**执行（顶层 IIFE，如 weapons.js 的 repairWeaponConfigDrift）。
 *   迁移后这些裸标识符找不到定义 → `ReferenceError: GAME_CONFIG is not defined`
 *   → 整个 runtime 加载失败（实测：角色选择界面全空、game 为 undefined）。
 *
 *   而 runtime.ts 里的 `window.GAME_CONFIG = ...` 因为 ES 静态 import 提升，
 *   永远晚于 legacy 模块求值，救不了它们。
 *
 * 解法：在每个用到 GAME_CONFIG 的 legacy 模块**顶部**加一行垫片：
 *       var GAME_CONFIG = (typeof window !== 'undefined' && window.GAME_CONFIG) || {};
 *
 *   这样模块内所有裸引用都指向同一个对象，与注入时机无关。
 *   垫片是 `var`（不是 const）以避免与已有声明冲突，且只在文件**没有**
 *   同名声明时添加。
 *
 * 幂等：已加过的模块会被跳过（检测标记注释）。
 *
 * 用法: node tools/add-config-shim.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEGACY_DIR = path.join(root, 'src/legacy');
const DRY = process.argv.includes('--dry');

const MARKER = '@config-shim';
const SHIM = `
// ${MARKER} —— 见 tools/add-config-shim.mjs
// GAME_CONFIG 已迁到 src/data/game-config.ts（ES 模块导出）。本模块在**求值期**
// 就要读它（顶层 IIFE），而 runtime.ts 的 window.GAME_CONFIG 注入因 ES 静态
// import 提升永远晚于本模块。这里从 window 取成模块级变量，让所有裸引用
// 指向同一个对象，与注入时机无关。
var GAME_CONFIG = (typeof window !== 'undefined' && window.GAME_CONFIG) || {};
`;

const files = fs.readdirSync(LEGACY_DIR).filter((f) => f.endsWith('.js'));
let added = 0;
let skipped = 0;

for (const f of files) {
  const abs = path.join(LEGACY_DIR, f);
  let src = fs.readFileSync(abs, 'utf8');

  // 不用 GAME_CONFIG 的模块跳过
  if (!/\bGAME_CONFIG\b/.test(src)) {
    console.log(`SKIP ${f}（不引用 GAME_CONFIG）`);
    skipped++;
    continue;
  }

  // 已有垫片
  if (src.includes(MARKER)) {
    console.log(`SKIP ${f}（已有垫片）`);
    skipped++;
    continue;
  }

  // 已有同名声明（不该发生，但防一手）
  if (/^\s*(var|const|let)\s+GAME_CONFIG\b/m.test(src)) {
    console.log(`SKIP ${f}（已有 GAME_CONFIG 声明）`);
    skipped++;
    continue;
  }

  /*
   * 插入位置：文件头注释之后、第一行可执行代码之前。
   *
   * 简单可靠的做法是找第一个非注释、非空行，插在它前面。
   * 若文件以 /* 开头的块注释，先跳过整个块。
   */
  let insertAt = 0;
  {
    const lines = src.split('\n');
    let i = 0;
    let inBlock = false;
    for (; i < lines.length; i++) {
      const t = lines[i].trim();
      if (inBlock) {
        if (t.includes('*/')) inBlock = false;
        continue;
      }
      if (t === '') continue;
      if (t.startsWith('/*')) { if (!t.includes('*/')) inBlock = true; continue; }
      if (t.startsWith('//')) continue;
      break;
    }
    insertAt = i;
  }

  const lines = src.split('\n');
  lines.splice(insertAt, 0, ...SHIM.split('\n'));
  src = lines.join('\n');

  if (!DRY) fs.writeFileSync(abs, src);
  console.log(`${DRY ? '[dry] ' : ''}OK   ${f}（垫片插入第 ${insertAt + 1} 行）`);
  added++;
}

console.log(`\n${DRY ? '[dry] 将' : '已'}添加 ${added} 个垫片，跳过 ${skipped} 个`);
