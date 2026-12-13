/**
 * rewire-runtime-globals.mjs — 把 runtime.ts 的全局注入迁到 globals.ts
 *
 * 背景：见 src/app/globals.ts 头注释。核心是 ES 模块 import 按声明顺序求值，
 * 所以把注入放进 runtime.ts 的第一个 import 是唯一可靠手段。
 *
 * 本脚本做两件事：
 *   1 在 runtime.ts 的 import 段最前面插入 `import './globals';`
 *   2 删掉 runtime.ts 里原有的 window.* 注入语句（已迁到 globals.ts）
 *
 * 幂等：已插入过则跳过第 1 步。
 *
 * 用法: node tools/rewire-runtime-globals.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(root, 'src/app/runtime.ts');
const DRY = process.argv.includes('--dry');

let src = fs.readFileSync(FILE, 'utf8');

// ---- 1. 在第一个 import 之前插入 import './globals' ----
const GLOBALS_IMPORT = "import './globals';\n\n";
if (!src.includes("import './globals';")) {
  // 找第一个 import 语句的位置
  const m = src.match(/^import\s/m);
  if (!m) { console.error('找不到 import 语句'); process.exit(1); }
  const at = m.index;
  const note = `// ⚠️ 第一行必须是 globals：它完成 GAME_CONFIG / __storageCore 等全局注入。
// ES 模块的 import 按**声明顺序**求值，所以 globals 的顶层代码一定先于
// 下面所有 legacy import 执行 —— 这是解决"legacy 求值期读不到配置"的
// 唯一可靠手段（动态 import 与"写在文件顶部"两种做法都实测失败）。
// 详见 src/app/globals.ts 的头注释。
`;
  src = src.slice(0, at) + note + GLOBALS_IMPORT + src.slice(at);
  console.log('已插入 import ./globals');
} else {
  console.log('已存在 import ./globals，跳过');
}

// ---- 2. 删掉已迁到 globals.ts 的注入块 ----
//
// 特征：以 `(window as unknown as { GAME_CONFIG` 开头到
// `UpgradeTrack.reset();` 之前的那一大段 window.* 赋值。
const injectionStart = src.indexOf('(window as unknown as { GAME_CONFIG');
if (injectionStart >= 0) {
  // 找到这段注入的结尾：最后一个连续的 window 赋值之后
  const tailMarker = 'UpgradeTrack.reset();';
  const tailAt = src.indexOf(tailMarker, injectionStart);
  if (tailAt > injectionStart) {
    const removed = src.slice(injectionStart, tailAt);
    // 只在这段确实全是注入语句时才删（含 window as unknown as）
    if ((removed.match(/window as unknown as/g) || []).length >= 3) {
      src = src.slice(0, injectionStart)
        + '// 全局注入已由 ./globals 完成（见该文件头注释）。\n'
        + '// 这里保留必须在 legacy 定义**之后**才能挂的导出面。\n\n'
        + src.slice(tailAt);
      console.log('已移除迁走的注入块');
    } else {
      console.log('注入块特征不符，保留原样（需人工确认）');
    }
  }
} else {
  console.log('未找到旧注入块，跳过');
}

if (!DRY) fs.writeFileSync(FILE, src);
console.log(`${DRY ? '[dry] ' : ''}完成`);
