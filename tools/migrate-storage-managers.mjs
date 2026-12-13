/**
 * migrate-storage-managers.mjs — 把 storage.js 剩余的 6 个管理器转成 TS
 *
 * storage.js（1229 行）里有 8 个存储管理器，其中 2 个已经在 v3.1.18 迁成
 * 门面（StorageManager → SaveSlotStore、WeaponLoadoutManager → WeaponLoadoutStore，
 * 实现在 src/data/weapon-loadout.ts）。剩下 6 个仍是完整实现：
 *
 *   LeaderboardManager    199 行 / 7 方法   排行榜
 *   UpgradeManager        179 行 / 10 方法  永久升级
 *   AchievementManager    255 行 / 10 方法  成就
 *   StatsManager          138 行 / 7 方法   统计
 *   UnlockManager         163 行 / 10 方法  解锁
 *   SettingsManager       131 行 / 7 方法   设置
 *
 * 共同特征：纯 localStorage 读写 + 校验和，**没有每帧调用、不碰 canvas、
 * 不产生实体** —— 是整批迁移里最安全的一类。
 *
 * 迁移方式：程序化转换。这些是 `var X = { ... }` 对象字面量（不是 class），
 * 只做"加类型 + 导出 + 依赖收敛"，逻辑一行不动。
 *
 * ⚠️ 关键约束：**存储格式不能变**。
 * 这些管理器里有的存 `{v,d,c}` 包装（版本+base64+校验和），有的存裸 JSON。
 * 本轮只换语言，不动格式 —— 否则所有玩家存档会静默失效
 * （load 里解析失败 → 返回默认值，表现为"我的数据没了"，且不报错）。
 * 格式差异由门禁逐个断言。
 *
 * 用法: node tools/migrate-storage-managers.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src/legacy/storage.js');
const OUT = path.join(root, 'src/data/storage-managers.ts');
const DRY = process.argv.includes('--dry');

const src = fs.readFileSync(SRC, 'utf8');

const MANAGERS = [
  'LeaderboardManager',
  'UpgradeManager',
  'AchievementManager',
  'StatsManager',
  'UnlockManager',
  'SettingsManager',
];

/** 取 `var X = { ... }` 的平衡大括号体。 */
function objBody(name) {
  const at = src.indexOf(`var ${name} = {`);
  if (at < 0) return null;
  let i = src.indexOf('{', at);
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(src.indexOf('{', at) + 1, i); }
  }
  return null;
}

// ------------------------------------------------------------------
//  类型收窄
// ------------------------------------------------------------------
function narrow(text) {
  let out = text;

  /*
   * 全局依赖收敛。顺序：具体模式在通用 window.\w+ 之前
   * （items 那轮把顺序写反过，产出 window.(__deps().config) 这种非法语法）。
   */
  out = out.replace(/window\.GAME_CONFIG/g, '(__deps().config)');
  out = out.replace(/window\.__storageCore/g, '(__deps().storageCore)');
  out = out.replace(/window\.__versionedStore/g, '(__deps().versionedStore)');
  out = out.replace(/window\.__weaponLoadout/g, '(__deps().weaponLoadout)');
  out = out.replace(/window\.ui\b/g, '(__deps().ui)');
  out = out.replace(/\bGAME_CONFIG\b/g, '(__deps().config)');
  // 其余 window.X 按 any 取（含 window.UpgradeManager 这类管理器互调）
  out = out.replace(/\bwindow\.([A-Za-z_$][\w$]*)/g, (m, name) => {
    if (name === 'localStorage' || name === 'performance' || name === 'setTimeout'
        || name === 'clearTimeout' || name === 'console') return m;
    return `((window as any).${name})`;
  });

  // function 形参补 any（含匿名）
  out = out.replace(/(\bfunction\s*[\w$]*\s*)\(([^)]*)\)/g, (m, head, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `${head}(${typed})`;
  });

  // 对象方法补 any（2 空格缩进）
  out = out.replace(/^(\s{2})([A-Za-z_$][\w$]*)\(([^)]*)\)\s*\{/gm, (m, indent, name, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `${indent}${name}(${typed}) {`;
  });

  // 箭头函数
  out = out.replace(/\((\w+),\s*(\w+)\)\s*=>/g, (m, a, b) => (m.includes(':') ? m : `(${a}: any, ${b}: any) =>`));
  out = out.replace(/\(([A-Za-z_$][\w$]*)\)\s*=>/g, (m, a) => (m.includes(':') ? m : `(${a}: any) =>`));

  // 空数组显式标注
  out = out.replace(/^(\s*)(var|let|const) (\w+) = \[\];/gm, '$1$2 $3: any[] = [];');

  return out;
}

let sections = [];
for (const name of MANAGERS) {
  const body = objBody(name);
  if (!body) { console.error(`无法定位 ${name}`); process.exit(1); }
  // 去掉首尾空行，保留内部缩进
  const trimmed = body.replace(/^\s*\n/, '').replace(/\s+$/, '');
  const narrowed = narrow(trimmed);
  sections.push(`/**
 * ${name}
 */
export const ${name}: Record<string, any> = {
${narrowed}
};`);
}

const header = `/**
 * 存储管理器集合（6 个）。
 *
 * TS 化说明（v3.1.27）：原先在 src/legacy/storage.js（1229 行）。
 *
 * storage.js 里共有 8 个管理器，其中 2 个已在 v3.1.18 迁成门面
 * （StorageManager → SaveSlotStore、WeaponLoadoutManager → WeaponLoadoutStore，
 * 实现在 src/data/weapon-loadout.ts）。本文件承接剩余 6 个：
 *
 *   LeaderboardManager    排行榜
 *   UpgradeManager        永久升级
 *   AchievementManager    成就
 *   StatsManager          统计
 *   UnlockManager         解锁
 *   SettingsManager       设置
 *
 * 它们的共同特征：纯 localStorage 读写 + 校验和，**没有每帧调用、
 * 不碰 canvas、不产生实体** —— 是整批迁移里最安全的一类。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-storage-managers.mjs）。
 * 逻辑一行未改，只做类型声明与导出。
 *
 * ⚠️⚠️ 存储格式**刻意不动**：
 *   这些管理器有的存 \`{v,d,c}\` 包装（版本 + base64 + 校验和），
 *   有的存裸 JSON。本轮只换语言，不改格式 —— 改格式会让所有玩家存档
 *   静默失效（load 里解析失败 → 返回默认值，表现为"我的数据没了"，
 *   且不报错、不掉帧）。
 *   格式差异由 tools/verify-storage-managers.mjs 逐个断言。
 *
 * 依赖（config / storageCore / versionedStore / weaponLoadout / ui）
 * 全部收敛到 __deps()。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 这些是 legacy 注入的全局（window.__storageCore 等），TS 的 Window 类型里
 * 没有它们。包一层既满足类型检查，也把"全局耦合"集中到可搜索、可替换的点。
 *
 * 注意 __storageCore / __versionedStore / __weaponLoadout 三者都是
 * **延迟注入**的（见 src/app/globals.ts），所以这里每次调用都重新读，
 * 不在模块顶层缓存 —— 缓存会在注入完成前拿到 undefined。
 */
function __deps(): {
  config: any;
  storageCore: any;
  versionedStore: any;
  weaponLoadout: any;
  ui: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    config: w.GAME_CONFIG,
    storageCore: w.__storageCore,
    versionedStore: w.__versionedStore,
    weaponLoadout: w.__weaponLoadout,
    ui: w.ui,
  };
}

`;

const out = header + sections.join('\n\n') + '\n';

if (DRY) {
  console.log(`[dry] 将写出 ${OUT}`);
  for (const name of MANAGERS) {
    const b = objBody(name);
    console.log(`  ${name.padEnd(22)} ${b.split('\n').length} 行`);
  }
  console.log(`  合计 ${out.split('\n').length} 行`);
  process.exit(0);
}

fs.writeFileSync(OUT, out);
console.log(`written ${OUT}`);
console.log(`  合计 ${out.split('\n').length} 行`);
