/**
 * probe-player-strip.mjs — 找出 player.ts 剥类型后残留的 TS 语法
 *
 * stat-modifiers 门禁报 `Unexpected token ':'`，说明还有类型标注没剥干净。
 * 本探针走同一套剥离逻辑，然后逐行扫残留，定位具体行。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let s = fs.readFileSync(path.join(root, 'src/engine/player.ts'), 'utf8');

s = s
  .replace(/^export\s+class\s+/gm, 'class ')
  .replace(/^export\s+const\s+/gm, 'const ')
  .replace(/^export\s+function\s+/gm, 'function ')
  .replace(/^export\s+\{[^}]*\};?\s*$/gm, '')
  .replace(/\(([^()]*?):\s*[A-Za-z_$][\w$<>[\]|\s.]*\)/g, (m, inner) =>
    '(' + inner.replace(/:\s*[A-Za-z_$][\w$<>[\]|\s.]*/g, '').replace(/\?/g, '') + ')')
  .replace(/(\b(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*[A-Za-z_$][\w$<>[\]|\s.]*(\s*=)/g, '$1$2')
  .replace(/:\s*(?:any|number|string|boolean|void|unknown|never)\b/g, '');

const sandbox = { window: {}, console };
sandbox.window = sandbox;
vm.createContext(sandbox);

try {
  vm.runInContext(s + '\n;if (typeof Player !== "undefined") window.Player = Player;', sandbox,
    { filename: 'player.js' });
  console.log('OK：剥离后可直接执行');
} catch (e) {
  console.log('ERR:', e.message);
  const m = String(e.stack).match(/player\.js:(\d+)/);
  if (m) {
    const ln = +m[1];
    const lines = s.split('\n');
    for (let i = Math.max(0, ln - 4); i < Math.min(lines.length, ln + 3); i++) {
      console.log(`${i + 1}: ${lines[i]}`);
    }
  }
}

// 无论成败都扫一遍可疑行，便于一次性看全
console.log('\n=== 可疑的类型标注残留 ===');
const lines = s.split('\n');
const suspects = [];
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  // 函数签名里的 : 类型 / 变量声明的 : 类型
  if (/\)\s*:\s*[A-Za-z_$]/.test(l) || /\b(const|let|var)\s+\w+\s*:\s*\w/.test(l)) {
    suspects.push(`${i + 1}: ${l.trim().slice(0, 110)}`);
  }
}
console.log(suspects.length ? suspects.slice(0, 15).join('\n') : '(无)');
