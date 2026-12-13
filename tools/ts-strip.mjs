/**
 * ts-strip.mjs — 把 TS 源码转成可被 vm 执行的纯脚本
 *
 * 为什么需要单独一个工具：门禁里有 6+ 处要把「已迁移的 TS 模块」装进 vm
 * 沙箱（与 legacy 共存，因为 legacy 按裸标识符读全局）。手工正则剥类型
 * 反复失败，原因是不够通用：
 *
 *   · 多行返回类型注解：
 *       function __deps(): {
 *         config; layerBinding; ...
 *       } { ... }
 *     —— 单行正则 `\(([^()]*?):\s*T\)` 完全匹配不到
 *   · 泛型类型：`const X: Record<string, any> = {`
 *   · 可选参数 `a?: T`、联合类型 `A | B`、数组 `T[]`
 *
 * 正确做法：用 TypeScript 自己的 transpiler，`module: None` 会剥掉全部类型
 * 标注并保留声明。之后再手动去掉 `export` 关键字即可。
 *
 * 用法：
 *   import { tsToScript } from './ts-strip.mjs';
 *   const code = tsToScript(absPath, { expose: ['Player'] });
 */
import fs from 'node:fs';
import ts from 'typescript';

/**
 * @param {string} absPath  TS 文件绝对路径
 * @param {{ expose?: string[] }} [opts]
 *        expose: 剥完后要显式挂到 window 的顶层名字（因为 TS 模块的
 *                export 被剥掉后不会再自动挂全局，而 legacy 按 window.X 访问）
 * @returns {string} 可直接 vm.runInContext 的脚本
 */
export function tsToScript(absPath, opts = {}) {
  const src = fs.readFileSync(absPath, 'utf8');

  /*
   * 用 module: ES2020 而不是 None。
   *
   * 实测（tools/probe-ts-strip.mjs）：
   *   module: None      → 输出 `Object.defineProperty(exports, ...)` 与
   *                       `exports.X = X`，在 vm 里没有 exports 对象 →
   *                       "exports is not defined"。
   *   module: ES2020    → 保留 `export` 关键字，但**不生成** exports 对象。
   *
   * 所以正确的组合是：ES2020 输出 + 手动剥 `export`。这样既没有 exports
   * 对象，也没有残留的模块语法。
   */
  let out = ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.ES2020,
      removeComments: false,
    },
    fileName: absPath,
  }).outputText;

  // 剥掉 export 关键字（ES2020 输出里仍在）
  out = out
    .replace(/^export\s+default\s+/gm, '')
    .replace(/^export\s+(class|const|let|var|function|async\s+function)\s+/gm, '$1 ')
    .replace(/^export\s+\{[^}]*\};?\s*$/gm, '');

  // 需要挂到 window 的名字（legacy 按 window.X 访问）
  const expose = opts.expose || [];
  if (expose.length) {
    out += '\n;' + expose
      .map((n) => `if (typeof ${n} !== 'undefined') window.${n} = ${n};`)
      .join(' ');
  }

  return out;
}
