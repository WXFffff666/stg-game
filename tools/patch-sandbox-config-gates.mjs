/**
 * patch-sandbox-config-gates.mjs — 第三批：沙箱装载型门禁
 *
 * 有 6 个门禁把 config 与 core/enemies 等**一起**装进 vm 沙箱：
 *
 *     vm.runInContext(exposeConfigGlobally(read('src/data/game-config.ts')), context, { filename: 'config.js' });
 *     vm.runInContext(stripConfigShim(read('src/legacy/enemies.js')), context, { filename: 'enemies.js' });
 *
 * config 变成 TS 后第一行就抛 `Unexpected token 'export'`。
 *
 * 修法：把装载 config 的那一行改成"先转译成 CommonJS 风格的可执行代码，
 * 再去掉 export 前缀"再塞进沙箱。
 *
 * 具体：TS 转译时用 `module: None` 无法消除 export。更简单的做法是
 * 把 `export const X` 直接替换成 `const X`（config 只有这一种导出形态），
 * 然后照常 vm 执行。这样沙箱里得到的是普通 `const GAME_CONFIG = {...}`，
 * 与迁移前完全一致 —— 后续 legacy 文件读裸标识符 GAME_CONFIG 仍然可用。
 *
 * 这是少数**不该**用共享加载器的地方：这些门禁需要 config 与 legacy 在
 * **同一个 vm context** 里共存（legacy 读裸标识符），换成 import 加载器
 * 会把两者隔到不同 realm。
 *
 * 用法: node tools/patch-sandbox-config-gates.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

const SKIP = new Set([
  'patch-sandbox-config-gates.mjs',
  'patch-vm-config-gates.mjs',
  'patch-vm-config-gates2.mjs',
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

for (const f of files) {
  const abs = path.join(TOOLS, f);
  let s = fs.readFileSync(abs, 'utf8');
  if (!s.includes('game-config.ts')) continue;

  const before = s;

  // 形态：vm.runInContext(exposeConfigGlobally(read('src/data/game-config.ts')), context, {...});
  const re = /vm\.runInContext\(\s*read\(\s*['"]src\/data\/game-config\.ts['"]\s*\)\s*,\s*([A-Za-z_$][\w$]*)\s*,\s*(\{[^}]*\})\s*\);/g;
  s = s.replace(re, (_m, ctxVar, opts) => {
    return `vm.runInContext(exposeConfigGlobally(read('src/data/game-config.ts')), ${ctxVar}, ${opts});`;
  });

  // 形态：LOAD_FILES 数组里含 game-config.ts（由通用装载器循环处理）
  if (s.includes("'src/data/game-config.ts'") && /LOAD_FILES/.test(s)) {
    // 找到装载循环，给 config 特判
    // 典型：for (const f of LOAD_FILES) { vm.runInContext(read(f), ctx, ...) }
    if (/for\s*\([^)]*\)\s*\{[^}]*vm\.runInContext\(/.test(s) &&
        !/stripExport/.test(s)) {
      s = s.replace(
        /(vm\.runInContext\()(read\(([A-Za-z_$][\w$]*)\))/g,
        '$1stripExport($2)',
      );
    }
  }

  if (s !== before) {
    // 注入 stripExport 辅助函数（放在第一个 import 之后）
    if (!/function stripExport/.test(s)) {
      const helper = `
/**
 * 把 TS 源码还原成可被 vm 执行的普通脚本。
 *
 * 为什么需要：这些门禁把 config 与 core/enemies 装进**同一个** vm context，
 * legacy 文件按裸标识符读 GAME_CONFIG。用 ES import 加载器会把两者隔到
 * 不同 realm，legacy 就读不到了。所以只能把 config 还原成脚本形态。
 *
 * 要处理的 TS 语法（都是 config 里实际出现的）：
 *   1 `export const X`              → `const X`
 *   2 `export function f()`         → `function f()`
 *   3 函数形参类型标注 `(a: any)`    → `(a)`
 *   4 非 any 的类型 `(seed: number)` → `(seed)`   ← 漏了这条会报 Unexpected token ':'
 *   5 变量声明标注 `const x: T =`    → `const x =`
 *
 * 用**通用类型模式**而不是只匹配 any —— 本轮就是因为只处理 any，
 * mulberry32 的 `seed: number` 漏网，而报错位置指向函数体中间，很难定位。
 */
function stripExport(src) {
  return src
    .replace(/^export\s+const\s+/gm, 'const ')
    .replace(/^export\s+function\s+/gm, 'function ')
    .replace(/^export\s+\{[^}]*\};?\s*$/gm, '')
    .replace(/\(([^()]*?):\s*[A-Za-z_$][\w$<>[\]|\s.]*\)/g, (m, inner) => {
      const cleaned = inner
        .replace(/:\s*[A-Za-z_$][\w$<>[\]|\s.]*/g, '')
        .replace(/\?/g, '');
      return '(' + cleaned + ')';
    })
    .replace(/(\b(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*[A-Za-z_$][\w$<>[\]|\s.]*(\s*=)/g, '$1$2')
    .replace(/:\s*(?:any|number|string|boolean|void|unknown|never)\b/g, '');
}







/** 让 config 的 const 也能被同 context 的其他脚本以裸标识符访问。 */
function exposeConfigGlobally(src) {
  return stripExport(src) + '\n;this.GAME_CONFIG = GAME_CONFIG; this.mulberry32 = mulberry32;\n';
}

/**
 * 剥掉 legacy 模块顶部的 GAME_CONFIG 垫片。
 *
 * 沙箱型门禁把 config 与 legacy 装进**同一个** vm context：
 *   config 提供 `const GAME_CONFIG = {...}`
 *   legacy 顶部有垫片 `var GAME_CONFIG = window.GAME_CONFIG || {}`
 * 两者同名 → `Identifier 'GAME_CONFIG' has already been declared`。
 *
 * 沙箱里不需要垫片（config 就在同一 realm），所以装载 legacy 前先剥掉。
 */
function stripConfigShim(src) {
  return src.replace(
    /\/\/ @config-shim[\s\S]*?var GAME_CONFIG = \(typeof window[^\n]*\n/,
    '// [sandbox] config 垫片已剥离：同一 vm context 里已有 GAME_CONFIG\n',
  );
}
`;
      const imports = [...s.matchAll(/^import[^\n]*;$/gm)];
      if (imports.length) {
        const last = imports[imports.length - 1];
        const pos = last.index + last[0].length;
        s = s.slice(0, pos) + '\n' + helper + s.slice(pos);
      } else {
        s = helper + '\n' + s;
      }
    }
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}patched ${f}`);
    patched++;
  }
}

console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${patched} 个`);
