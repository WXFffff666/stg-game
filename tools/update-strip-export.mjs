/**
 * update-strip-export.mjs — 更新已注入的 stripExport 到支持类型标注的版本
 *
 * patch-sandbox-config-gates.mjs 首版的 stripExport 只去掉 `export` 关键字，
 * 但 config.ts 里还有函数形参的类型标注（`(level: any)`），vm 执行时报
 * `Unexpected token ':'`。
 *
 * 本脚本把 6 个门禁里已有的旧版 stripExport 整体替换成新版。
 *
 * 用法: node tools/update-strip-export.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

const NEW_HELPER = `/**
 * 把 TS 源码还原成可被 vm 执行的普通脚本。
 *
 * 为什么需要：这些门禁把 config 与 core/enemies 装进**同一个** vm context，
 * legacy 文件按裸标识符读 GAME_CONFIG。用 ES import 加载器会把两者隔到
 * 不同 realm，legacy 就读不到了。所以只能把 config 还原成脚本形态。
 *
 * 要处理的 TS 语法（都是 config 里实际出现的）：
 *   1 \`export const X\`              → \`const X\`
 *   2 \`export function f()\`         → \`function f()\`
 *   3 函数形参类型标注 \`(a: any)\`    → \`(a)\`
 *   4 非 any 的类型 \`(seed: number)\` → \`(seed)\`   ← 漏了这条会报 Unexpected token ':'
 *   5 变量声明标注 \`const x: T =\`    → \`const x =\`
 *
 * 用**通用类型模式**而不是只匹配 any —— 本轮就是因为只处理 any，
 * mulberry32 的 \`seed: number\` 漏网，而报错位置指向函数体中间，很难定位。
 */
function stripExport(src) {
  return src
    .replace(/^export\\s+const\\s+/gm, 'const ')
    .replace(/^export\\s+function\\s+/gm, 'function ')
    .replace(/^export\\s+\\{[^}]*\\};?\\s*$/gm, '')
    .replace(/\\(([^()]*?):\\s*[A-Za-z_$][\\w$<>[\\]|\\s.]*\\)/g, (m, inner) => {
      const cleaned = inner
        .replace(/:\\s*[A-Za-z_$][\\w$<>[\\]|\\s.]*/g, '')
        .replace(/\\?/g, '');
      return '(' + cleaned + ')';
    })
    .replace(/(\\b(?:const|let|var)\\s+[A-Za-z_$][\\w$]*)\\s*:\\s*[A-Za-z_$][\\w$<>[\\]|\\s.]*(\\s*=)/g, '$1$2')
    .replace(/:\\s*(?:any|number|string|boolean|void|unknown|never)\\b/g, '');
}

/**
 * 剥掉 legacy 模块顶部的 GAME_CONFIG 垫片，换成沙箱安全的写法。
 *
 * 沙箱型门禁把 config 与 legacy 装进**同一个** vm context：
 *   config 里是 \`const GAME_CONFIG = {...}\` —— vm 的 **const 不会挂到全局**，
 *     所以 legacy 里的裸标识符读不到它。
 *   legacy 顶部有垫片 \`var GAME_CONFIG = window.GAME_CONFIG || {}\` ——
 *     与 config 的 const 同名 → \`Identifier 'GAME_CONFIG' has already been declared\`。
 *
 * 两难。解法：装载 config 时**把它显式挂到沙箱全局**，装载 legacy 时
 * 把垫片整段删掉（legacy 里所有裸引用会解析到那个全局）。
 *
 * 即：
 *   1 stripExport 之后追加 \`this.GAME_CONFIG = GAME_CONFIG;\`
 *      （vm 的 runInContext 里 this 是 context 的全局对象）
 *   2 stripConfigShim 直接删掉垫片块
 */
function stripConfigShim(src) {
  return src.replace(
    /\\/\\/ @config-shim[\\s\\S]*?var GAME_CONFIG = \\(typeof window[^\\n]*\\n/,
    '// [sandbox] 垫片已剥离：GAME_CONFIG 由 config 挂到沙箱全局\\n',
  );
}

/**
 * 让 config 的声明能被同 context 的其他脚本以裸标识符访问。
 *
 * 关键：把顶层 const GAME_CONFIG 改成 var GAME_CONFIG。
 *
 * 原因：vm 的 runInContext 里，**顶层 const 是脚本级绑定，不会挂到
 * context 全局对象**，所以后装载的 legacy 脚本读裸标识符会得到 undefined；
 * 而 var 会挂到全局，正好是 legacy 期望的语义。
 *
 * 实测（tools/probe-vm-config.mjs）：两种做法都能工作，var 更直接。
 */
function exposeConfigGlobally(src) {
  return stripExport(src).replace(/^const GAME_CONFIG = /m, 'var GAME_CONFIG = ');
}`;

let fixed = 0;
for (const f of fs.readdirSync(TOOLS)) {
  if (!f.endsWith('.mjs')) continue;
  if (f === 'update-strip-export.mjs') continue;
  const abs = path.join(TOOLS, f);
  let s = fs.readFileSync(abs, 'utf8');
  if (!/function stripExport\(src\)/.test(s)) continue;

  // 替换从注释块开头到 stripExport 函数结束（含新增的 stripConfigShim）
  const startMarker = s.indexOf('/**\n * 把 TS');
  if (startMarker < 0) {
    const alt = s.indexOf('/**\n * 把 TS 的');
    if (alt < 0) { console.log(`SKIP ${f}（找不到注释起点）`); continue; }
    const fnEnd = s.indexOf('\n}', s.indexOf('function stripExport', alt));
    if (fnEnd < 0) { console.log(`SKIP ${f}（找不到函数结尾）`); continue; }
    s = s.slice(0, alt) + NEW_HELPER + s.slice(fnEnd + 2);
  } else {
    const fnEnd = s.indexOf('\n}', s.indexOf('function stripExport', startMarker));
    if (fnEnd < 0) { console.log(`SKIP ${f}（找不到函数结尾）`); continue; }
    s = s.slice(0, startMarker) + NEW_HELPER + s.slice(fnEnd + 2);
  }

  /*
   * 装载 config 的那一行改用 exposeConfigGlobally（剥 export + 挂全局）。
   */
  if (!/exposeConfigGlobally\(/.test(s)) {
    s = s.replace(/stripExport\(read\('src\/data\/game-config\.ts'\)\)/g,
      "exposeConfigGlobally(read('src/data/game-config.ts'))");
  }

  /*
   * 装载 legacy 时也要剥垫片：把 read('src/legacy/*.js') 包进 stripConfigShim。
   * 只包 legacy 的，不要包 config 自己。
   */
  if (!/stripConfigShim\(read\('src\/legacy/.test(s)) {
    s = s.replace(/read\('(src\/legacy\/[^']+\.js)'\)/g, "stripConfigShim(read('$1'))");
  }

  if (!DRY) fs.writeFileSync(abs, s);
  console.log(`${DRY ? '[dry] ' : ''}updated ${f}`);
  fixed++;
}
console.log(`\n${DRY ? '[dry] 将更新' : '已更新'} ${fixed} 个`);
