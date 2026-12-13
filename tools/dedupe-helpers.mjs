/**
 * dedupe-helpers.mjs — 清理门禁脚本里重复注入的辅助函数
 *
 * 反复运行 update-strip-export.mjs 会在同一文件里留下多份
 * `function stripExport` / `function stripConfigShim` / `function exposeConfigGlobally`，
 * 导致 `SyntaxError: Identifier 'X' has already been declared`。
 *
 * 本脚本只保留**最后一份**（最新版本），删掉之前的。
 *
 * 用法: node tools/dedupe-helpers.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

const NAMES = ['stripExport', 'stripConfigShim', 'exposeConfigGlobally'];

/** 找到 `function NAME(` 的平衡大括号区间。 */
function fnRange(src, name, from = 0) {
  const at = src.indexOf(`function ${name}(`, from);
  if (at < 0) return null;
  let i = src.indexOf('{', at);
  const start = i;
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return { start: at, end: i + 1 }; }
  }
  return null;
}

let fixed = 0;
for (const f of fs.readdirSync(TOOLS)) {
  if (!f.endsWith('.mjs')) continue;
  if (f === 'dedupe-helpers.mjs') continue;
  const abs = path.join(TOOLS, f);
  let s = fs.readFileSync(abs, 'utf8');
  const before = s;

  for (const name of NAMES) {
    // 统计出现次数
    const count = (s.match(new RegExp(`function ${name}\\(`, 'g')) || []).length;
    if (count <= 1) continue;

    // 删掉前 count-1 份（保留最后一份 = 最新的）
    for (let k = 0; k < count - 1; k++) {
      const r = fnRange(s, name);
      if (!r) break;
      // 连同它前面的注释块一起删
      let cutFrom = r.start;
      const beforeText = s.slice(0, r.start);
      const commentAt = beforeText.lastIndexOf('/**');
      if (commentAt >= 0 && beforeText.slice(commentAt).indexOf('*/') >= 0
          && beforeText.slice(commentAt).indexOf('*/') < beforeText.length - commentAt) {
        // 只在注释紧邻函数时删除
        const gap = beforeText.slice(commentAt);
        if (/^\s*$/.test(gap.replace(/\/\*\*[\s\S]*?\*\//, ''))) cutFrom = commentAt;
      }
      s = s.slice(0, cutFrom) + s.slice(r.end);
    }
  }

  if (s !== before) {
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}deduped ${f}`);
    fixed++;
  }
}
console.log(`\n${DRY ? '[dry] 将清理' : '已清理'} ${fixed} 个`);
