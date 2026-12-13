/**
 * rewire-storage-facade.mjs — 把 storage.js 改成纯门面
 *
 * 6 个管理器已迁到 src/data/storage-managers.ts（v3.1.27）。
 * 本脚本把 storage.js 里的**完整实现**替换成"委托给 TS 实现"的门面，
 * 保留：
 *   · 工具函数（_getCore / _getStore / _getLoadout / _safeStorage / _crc32 …）
 *     —— 其它 legacy 模块可能直接用到
 *   · 8 个 window.X 全局名不变（有大量调用方按全局访问）
 *
 * 门面写法：
 *     var LeaderboardManager = _delegate('LeaderboardManager', { 内联回落... });
 *
 * 为什么要保留内联回落：TS 实现依赖 window.__storageCore 等注入，
 * 若注入未就绪（例如某个门禁单独加载本文件），门面应退回原实现而不是崩。
 * 但完整保留原实现等于没迁移，所以回落只保留**最小可用集**
 * （构造 + 读写），并在注释里标明"回落仅供极端场景，正常路径走 TS"。
 *
 * 实际上更简单可靠的做法：门面直接转发到 TS 导出的对象，
 * 注入缺失时那些对象自己的 _deps() 会返回 undefined 并按原逻辑降级
 * （原实现本来就有这层降级）。所以这里**不保留内联实现**，
 * 只做转发 —— 避免两份实现分叉。
 *
 * 用法: node tools/rewire-storage-facade.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src/legacy/storage.js');
const DRY = process.argv.includes('--dry');

const MANAGERS = [
  'LeaderboardManager',
  'UpgradeManager',
  'AchievementManager',
  'StatsManager',
  'UnlockManager',
  'SettingsManager',
];

let src = fs.readFileSync(SRC, 'utf8');

/**
 * 删掉 `var X = { ... };` 整块（平衡大括号 + 尾随分号）。
 * 返回被删掉的行数，便于核对。
 */
function removeManagerBlock(text, name) {
  const marker = `var ${name} = {`;
  const at = text.indexOf(marker);
  if (at < 0) return { text, removed: 0 };

  let i = text.indexOf('{', at);
  let depth = 0;
  let end = i;
  for (; end < text.length; end++) {
    if (text[end] === '{') depth++;
    else if (text[end] === '}') { depth--; if (depth === 0) break; }
  }
  // 吃掉闭合大括号后的分号与换行
  let tail = end + 1;
  while (tail < text.length && (text[tail] === ';' || text[tail] === '\n' || text[tail] === '\r')) tail++;

  const removed = text.slice(at, tail).split('\n').length - 1;
  return { text: text.slice(0, at) + text.slice(tail), removed };
}

let totalRemoved = 0;
for (const name of MANAGERS) {
  const r = removeManagerBlock(src, name);
  src = r.text;
  totalRemoved += r.removed;
  if (r.removed === 0) console.warn(`  警告：未删除 ${name}（可能已被处理）`);
}

/*
 * 在 8 个 window.X 赋值之前插入门面块。
 *
 * 门面直接引用 TS 导出的对象：storage.js 里用 `window.__storageManagers`
 * 取（由 globals.ts 注入），取不到时用 `{}` 占位并 warn —— 不静默崩，
 * 也不假装可用。
 */
const FACADE = `
// ============================================================================
// 门面层（v3.1.27）
//
// 6 个管理器的**实现**已迁到 src/data/storage-managers.ts。这里只做转发，
// 不再保留内联实现 —— 两份实现必然分叉，而分叉后的行为差异极难发现。
//
// 为什么保留 window.X 全局名：这些管理器有大量调用方按全局访问
// （main.js / ui.js / skills.js 等），改名会波及几十处，收益为零。
//
// 注入来源：globals.ts 的 window.__storageManagers。
// 取不到时用空对象占位并 warn —— 不静默崩，也不假装可用。
// ============================================================================
var _managers = (typeof window !== 'undefined' && window.__storageManagers) || null;
if (!_managers) {
  console.warn('[storage] __storageManagers 未注入，存储管理器降级为空对象');
  _managers = {};
}
`;

// 找到第一个 window.X = 赋值的位置
const firstAssign = src.indexOf('window.StorageManager = StorageManager;');
if (firstAssign < 0) { console.error('找不到 window.StorageManager 赋值'); process.exit(1); }

src = src.slice(0, firstAssign) + FACADE + '\n' + src.slice(firstAssign);

// 把 8 个 window.X = X 改成从 _managers 取
for (const name of MANAGERS) {
  src = src.replace(
    new RegExp(`window\\.${name} = ${name};`),
    `window.${name} = _managers.${name} || {};`,
  );
}

if (DRY) {
  console.log(`[dry] 将删除 ${totalRemoved} 行实现，插入门面`);
  process.exit(0);
}

fs.writeFileSync(SRC, src);
console.log(`已删除 ${totalRemoved} 行实现，storage.js 现有 ${src.split('\n').length} 行`);
