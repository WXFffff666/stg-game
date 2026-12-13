/**
 * scan-legacy-config-refs.mjs — 找出所有仍引用 legacy/config.js 的门禁
 *
 * config 迁走后，残留引用会在 `readFileSync` 处抛 ENOENT。
 * 本脚本列出全部残留，供后续批量修正。
 *
 * 用法: node tools/scan-legacy-config-refs.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');

const PATTERNS = [
  /'legacy',\s*'config\.js'/g,
  /"legacy",\s*"config\.js"/g,
  /src\/legacy\/config\.js/g,
  /src\\legacy\\config\.js/g,
];

const hits = [];
for (const f of fs.readdirSync(TOOLS)) {
  if (!f.endsWith('.mjs')) continue;
  // 迁移工具本身引用旧路径是正常的（它们要从历史取文件）
  if (/^(migrate-|patch-|fix-|dedupe-|scan-|update-|rewire-|add-)/.test(f)) continue;
  const abs = path.join(TOOLS, f);
  const lines = fs.readFileSync(abs, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    for (const re of PATTERNS) {
      re.lastIndex = 0;
      if (re.test(lines[i])) {
        hits.push({ file: f, line: i + 1, text: lines[i].trim().slice(0, 100) });
        break;
      }
    }
  }
}

if (!hits.length) {
  console.log('没有残留引用');
} else {
  console.log(`残留 ${hits.length} 处：`);
  for (const h of hits) console.log(`  ${h.file}:${h.line}  ${h.text}`);
}
