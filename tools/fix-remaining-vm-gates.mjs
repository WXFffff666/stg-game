/**
 * fix-remaining-vm-gates.mjs — 第四批：处理剩余的 vm 执行 config 门禁
 *
 * 前几批处理了标准形态，但还有几个门禁用了不同的包装方式：
 *   verify-fusion / verify-talent-tree / verify-w3-31-skills / verify-w3-32 /
 *   enumerate-skill-actions / validate-faction-select
 *
 * 它们共同点：把 config 源码塞进 vm，现在因 `export` 报错。
 *
 * 统一策略：给每个文件注入 stripExport + exposeConfigGlobally 辅助函数，
 * 并把所有"装载 game-config.ts"的调用点包上 exposeConfigGlobally。
 *
 * 用法: node tools/fix-remaining-vm-gates.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

const HELPERS = `
/**
 * 把 TS 源码还原成可被 vm 执行的普通脚本，并让顶层声明挂到沙箱全局。
 *
 * 为什么需要：config 已迁到 src/data/game-config.ts（TS）。vm 只吃纯 JS，
 * 且顶层 const 不会挂到 context 全局对象，所以：
 *   1 要去掉 export 关键字与类型标注
 *   2 要把 const GAME_CONFIG 改成 var GAME_CONFIG（var 才挂全局）
 *      这样同 context 里后装载的 legacy 脚本才能用裸标识符读到它
 *
 * 详见 tools/probe-vm-config.mjs 的实测对照。
 */
function stripExport(src) {
  return src
    .replace(/^export\\s+const\\s+/gm, 'const ')
    .replace(/^export\\s+function\\s+/gm, 'function ')
    .replace(/^export\\s+\\{[^}]*\\};?\\s*$/gm, '')
    .replace(/\\(([^()]*?):\\s*[A-Za-z_$][\\w$<>[\\]|\\s.]*\\)/g, (m, inner) =>
      '(' + inner.replace(/:\\s*[A-Za-z_$][\\w$<>[\\]|\\s.]*/g, '').replace(/\\?/g, '') + ')')
    .replace(/(\\b(?:const|let|var)\\s+[A-Za-z_$][\\w$]*)\\s*:\\s*[A-Za-z_$][\\w$<>[\\]|\\s.]*(\\s*=)/g, '$1$2')
    .replace(/:\\s*(?:any|number|string|boolean|void|unknown|never)\\b/g, '');
}

function exposeConfigGlobally(src) {
  return stripExport(src).replace(/^const GAME_CONFIG = /m, 'var GAME_CONFIG = ');
}
`;

let fixed = 0;
for (const f of fs.readdirSync(TOOLS)) {
  if (!f.endsWith('.mjs')) continue;
  if (/^(fix-|patch-|migrate-|dedupe-|scan-|update-|rewire-|add-|probe-)/.test(f)) continue;
  if (f === 'verify-config-parity.mjs' || f === 'verify-data.mjs') continue;

  const abs = path.join(TOOLS, f);
  let s = fs.readFileSync(abs, 'utf8');
  if (!s.includes('game-config.ts')) continue;
  if (!/vm\.runInContext/.test(s)) continue;
  if (/function exposeConfigGlobally/.test(s)) continue;

  const before = s;

  // 注入辅助函数（放第一个 import 之后）
  const imports = [...s.matchAll(/^import[^\n]*;$/gm)];
  if (imports.length) {
    const last = imports[imports.length - 1];
    const pos = last.index + last[0].length;
    s = s.slice(0, pos) + '\n' + HELPERS + s.slice(pos);
  } else {
    s = HELPERS + '\n' + s;
  }

  /*
   * 把装载 config 的表达式包起来。
   * 覆盖三种写法：
   *   vm.runInContext(CONFIG_SRC, ...)          ← 变量已读过源码
   *   vm.runInContext(readFileSync(...), ...)
   *   vm.runInContext(configSrc, ...)
   */
  s = s.replace(/vm\.runInContext\(\s*(configSrc|cfgSrc|CONFIG_SRC|src)\s*,/g,
    'vm.runInContext(exposeConfigGlobally($1),');

  if (s !== before) {
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}fixed ${f}`);
    fixed++;
  }
}
console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${fixed} 个`);
