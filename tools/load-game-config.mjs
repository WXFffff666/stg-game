/**
 * load-game-config.mjs — 门禁共用的 GAME_CONFIG 加载器
 *
 * 背景：config 迁到 src/data/game-config.ts（v3.1.19）后，约 30 个门禁
 * 原来用 `vm.runInContext(cfgSrc)` 直接执行 legacy/config.js 的源码。
 * 但 TS 文件带 `export const` 语法，vm 里跑会报 `Unexpected token 'export'`。
 *
 * 本模块提供两种加载方式：
 *   loadGameConfig()      转译后求值，返回完整对象（**推荐**：能拿到函数）
 *   readGameConfigSource() 返回源码文本（用于纯静态断言，如 grep 某个字段）
 *
 * 为什么不各门禁自己写：30 份重复的转译/求值逻辑必然分叉，
 * 而且 TypeScript 的 transpile 参数很容易写错（module 类型、target 版本）。
 * 统一在这里，改一次全部生效。
 *
 * 用法：
 *   import { loadGameConfig } from './load-game-config.mjs';
 *   const GAME_CONFIG = loadGameConfig();
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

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
    .replace(/^export\s+const\s+/gm, 'const ')
    .replace(/^export\s+function\s+/gm, 'function ')
    .replace(/^export\s+\{[^}]*\};?\s*$/gm, '')
    .replace(/\(([^()]*?):\s*[A-Za-z_$][\w$<>[\]|\s.]*\)/g, (m, inner) =>
      '(' + inner.replace(/:\s*[A-Za-z_$][\w$<>[\]|\s.]*/g, '').replace(/\?/g, '') + ')')
    .replace(/(\b(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*[A-Za-z_$][\w$<>[\]|\s.]*(\s*=)/g, '$1$2')
    .replace(/:\s*(?:any|number|string|boolean|void|unknown|never)\b/g, '');
}

function exposeConfigGlobally(src) {
  return stripExport(src).replace(/^const GAME_CONFIG = /m, 'var GAME_CONFIG = ');
}


const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
const CONFIG_PATH = path.join(ROOT, 'src/data/game-config.ts');

/** 读取配置源码文本（静态断言用）。 */
export function readGameConfigSource() {
  return fs.readFileSync(CONFIG_PATH, 'utf8');
}

/** 配置文件的绝对路径（需要自己 readFileSync 时用）。 */
export const GAME_CONFIG_PATH = CONFIG_PATH;

/** 项目根目录（门禁里常用的 root/ROOT 统一到这里）。 */
export const PROJECT_ROOT = ROOT;

/**
 * 转译并求值，返回 GAME_CONFIG 对象。
 *
 * 注意：返回的是**每次新建**的对象。调用方可以随意修改它而不影响其他门禁
 * （有些门禁会往配置里塞测试数据）。
 */
export function loadGameConfig() {
  const src = fs.readFileSync(CONFIG_PATH, 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
    },
    fileName: 'game-config.ts',
  }).outputText;

  const mod = { exports: {} };
  const fn = new Function(
    'module', 'exports', 'require', 'console',
    'Math', 'Object', 'Array', 'JSON', 'Number', 'String', 'Boolean',
    'isFinite', 'isNaN', 'window',
    js + '\n;return module.exports;',
  );
  const out = fn(
    mod, mod.exports, () => ({}),
    { warn: () => {}, error: () => {}, log: () => {} },
    Math, Object, Array, JSON, Number, String, Boolean,
    isFinite, isNaN, undefined,
  ) || mod.exports;

  if (!out || !out.GAME_CONFIG) {
    throw new Error('loadGameConfig: 求值后未取到 GAME_CONFIG');
  }
  return out.GAME_CONFIG;
}

/** 同时取配置对象与 mulberry32（有些门禁要验证随机可复现）。 */
export function loadGameConfigModule() {
  const src = fs.readFileSync(CONFIG_PATH, 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: 'game-config.ts',
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function(
    'module', 'exports', 'require', 'console',
    'Math', 'Object', 'Array', 'JSON', 'Number', 'String', 'Boolean',
    'isFinite', 'isNaN', 'window',
    js + '\n;return module.exports;',
  );
  return fn(mod, mod.exports, () => ({}),
    { warn: () => {}, error: () => {}, log: () => {} },
    Math, Object, Array, JSON, Number, String, Boolean, isFinite, isNaN, undefined) || mod.exports;
}
