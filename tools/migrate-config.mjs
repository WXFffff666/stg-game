/**
 * migrate-config.mjs — 把 src/legacy/config.js 转成 TS
 *
 * 与 audio / particles 同一策略：**程序化转换，不手写**。
 *
 * 理由：这是 4065 行的纯配置表（47 个顶层键，含 SKILLS/WEAPONS/ENEMIES/
 * FACTIONS 等大表）。手抄任何一张表都可能出现"某个敌人血量差 5"这种
 * 无法用肉眼发现、也无法用门禁轻易定位的漂移。脚本只做包装，**数据一个
 * 字符都不动**。
 *
 * 数据里嵌着配置驱动的函数（costFormula / calcHp / statMod / effectDesc 等
 * 21 个），这些**必须原样保留** —— 它们是运行时真正被调用的逻辑，
 * 不是可以"提取成纯数据"的东西。
 *
 * 迁移后由 verify-config-parity.mjs 从 git 历史取原始实现做深比对，
 * 逐键证明零漂移。
 *
 * 用法: node tools/migrate-config.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src/legacy/config.js');
const OUT = path.join(root, 'src/data/game-config.ts');
const DRY = process.argv.includes('--dry');

const src = fs.readFileSync(SRC, 'utf8');

// ---- 切出 GAME_CONFIG 对象字面量与 mulberry32 ----
const cfgStart = src.indexOf('const GAME_CONFIG = {');
const rngStart = src.indexOf('function mulberry32');
if (cfgStart < 0 || rngStart < 0) {
  console.error('无法定位 GAME_CONFIG 或 mulberry32');
  process.exit(1);
}

/** 从 `const X = {` 起找平衡大括号。 */
function objEnd(text, from) {
  let i = text.indexOf('{', from);
  let depth = 0;
  for (; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') { depth--; if (depth === 0) return i + 1; }
  }
  return -1;
}
const cfgEnd = objEnd(src, cfgStart);
if (cfgEnd < 0) { console.error('GAME_CONFIG 括号不配平'); process.exit(1); }

// 对象字面量体（去掉 `const GAME_CONFIG = ` 前缀与外层大括号）
const cfgBody = src.slice(cfgStart, cfgEnd)
  .replace(/^const GAME_CONFIG = \{/, '')
  .replace(/\}\s*$/, '')
  .trimEnd();

// mulberry32 到文件尾
const rngBody = src.slice(rngStart).trimEnd();

/*
 * 对象字面量**之外**的追加赋值。
 *
 * 原文件在 `};` 之后还有一段：
 *     GAME_CONFIG.RARITY_WEIGHTS = { common: 45, ... };
 *
 * 只切字面量会漏掉它 —— 而门禁（verify-config-parity 的顶层键比对）
 * 立刻报"新实现缺少 RARITY_WEIGHTS"。这是"程序化转换"最典型的漏洞：
 * 以为数据都在字面量里，实际上有人用赋值追加过。
 *
 * 做法：把字面量结束到 rngStart 之间的 `GAME_CONFIG.X = ...;` 语句收集起来，
 * 迁移后在对象字面量里补成普通属性（保持"同一个对象上能看到该键"的语义）。
 */
const between = src.slice(cfgEnd, rngStart);
const appended = [];
{
  const re = /GAME_CONFIG\.([A-Za-z_]\w*)\s*=\s*([\s\S]*?);\s*(?=GAME_CONFIG\.|$|\/\/|if\s*\()/g;
  let m;
  while ((m = re.exec(between)) !== null) {
    let value = m[2].trim();
    // 去掉尾部分号残留
    value = value.replace(/;\s*$/, '').trim();
    if (value.startsWith('{')) appended.push({ key: m[1], value });
  }
  if (appended.length) {
    console.log(`  发现 ${appended.length} 处字面量外的追加赋值：${appended.map((a) => a.key).join(', ')}`);
  }
}

// ---- 生成 TS ----
// ------------------------------------------------------------------
//  类型收窄（只加类型标注，**不改任何数据与逻辑**）
// ------------------------------------------------------------------
let cfgTyped = cfgBody;

/**
 * 给函数字面量补 `: any` 形参。
 *
 * 这些是配置驱动的逻辑（costFormula / calcHp / statMod / effectDesc …），
 * 参数类型本可精确建模（多数是 number），但精确建模属于后续工作；
 * 本轮目标是"能编译且数据零漂移"，所以统一标 any。
 * **只动签名，不动函数体**。
 */
cfgTyped = cfgTyped.replace(
  /(\bfunction\s*\(?[A-Za-z_$]?[\w$]*\s*)\(([^)]*)\)/g,
  (m, head, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean)
      .map((a) => `${a}: any`).join(', ');
    return `${head}(${typed})`;
  },
);

// 箭头函数参数补 any
cfgTyped = cfgTyped.replace(
  /\(([A-Za-z_$][\w$]*)\)\s*=>/g,
  (m, a) => (m.includes(':') ? m : `(${a}: any) =>`),
);
cfgTyped = cfgTyped.replace(
  /\(([A-Za-z_$][\w$]*),\s*([A-Za-z_$][\w$]*)\)\s*=>/g,
  (m, a, b) => (m.includes(':') ? m : `(${a}: any, ${b}: any) =>`),
);

// ------------------------------------------------------------------
//  重复顶层键处理
//
// 原 config.js 里 `PERMANENT_UPGRADES` 被定义了**两次**（约 2636 行与 4080 行）。
// JS 对象字面量中后者静默覆盖前者，所以运行时生效的只有第二次。
//
// TS 不允许重复属性（TS1117），必须显式处理。两种做法：
//   a) 删掉第一次 —— 但它有 6 个升级项（damageBoost/hpBoost/…），
//      删掉等于"我改变了文件内容"，且将来若有人想恢复就无从查起
//   b) 把第一次改名为 DEAD_PERMANENT_UPGRADES —— 保留全部数据，
//      同时**保持运行时语义完全不变**（GAME_CONFIG.PERMANENT_UPGRADES
//      仍指向第二次定义）
//
// 选 b：迁移的职责是不改变行为，不是顺手清理。死数据的存在本身是信息，
// 记录在注释里比删掉更有价值。
//
// 注意：`src/data/shop.ts` 已经独立迁移了生效的那一份，本文件的
// PERMANENT_UPGRADES 与它一致（由 verify-config-parity 交叉校验）。
// ------------------------------------------------------------------
let duplicateNotes = [];
{
  // 统计每个顶层键出现次数
  const seen = new Map();
  for (const line of cfgTyped.split('\n')) {
    const m = line.match(/^  ([A-Za-z_]\w*)\s*:\s*/);
    if (m) seen.set(m[1], (seen.get(m[1]) || 0) + 1);
  }
  const dups = [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k);
  for (const key of dups) {
    // 把**第一次**出现改名为 DEAD_<KEY>（保留数据，语义不变）
    let count = 0;
    cfgTyped = cfgTyped.replace(
      new RegExp(`^(  )${key}(\\s*:)`, 'gm'),
      (m, indent, colon) => {
        count++;
        // 只改第一次
        return count === 1 ? `${indent}DEAD_${key}${colon}` : m;
      },
    );
    duplicateNotes.push(key);
  }
}

const header = `/**
 * 游戏配置表（单一事实源）。
 *
 * TS 化说明（v3.1.19）：原先在 src/legacy/config.js（4065 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-config.mjs）。
 * 这是 47 个顶层键的纯配置表（含 SKILLS / WEAPONS / ENEMIES / FACTIONS
 * 等大表）。手抄任何一张表都可能出现"某个敌人血量差 5"这种肉眼不可见、
 * 门禁也难以定位的漂移。脚本只做包装，**数据一个字符都没动**。
 *
 * ⚠️ 数据里嵌着 **配置驱动的函数**（costFormula / calcHp / calcStatMod /
 * effectDesc / statMod / starCoinFormula 等 21 个）。这些是运行时真正被
 * 调用的逻辑，必须原样保留，不能"提取成纯数据"。
 *
 * 零漂移由 tools/verify-config-parity.mjs 保证：它从 git 历史取出迁移前的
 * 原始实现，与本文档做**深度逐键比对**（含函数调用结果）。
 *
 * 导出面保持 window.GAME_CONFIG 不变（legacy 全部调用方按全局访问）。
 */

`;

const body = `export const GAME_CONFIG = {
${cfgTyped}
${appended.map((a) => `
  // 原文件在对象字面量**之外**用 \`GAME_CONFIG.${a.key} = ...\` 追加，
  // 迁移后并入字面量（运行时语义相同：都在同一个对象上）。
  ${a.key}: ${a.value},`).join('')}
};
${duplicateNotes.length ? `
/*
 * 死数据说明（迁移时发现，非本次引入）
 *
 * 原 config.js 里这些顶层键被定义了两次：
${duplicateNotes.map((k) => ` *   - ${k}`).join('\n')}
 *
 * JS 对象字面量中后者静默覆盖前者，所以运行时生效的一直是第二次定义。
 * 上面把第一次改名为 DEAD_${duplicateNotes[0] || 'X'} 是为了：
 *   1 满足 TS 的"不允许重复属性"
 *   2 **保留全部数据**（不因为迁移而丢内容）
 *   3 运行时语义完全不变（GAME_CONFIG.${duplicateNotes[0] || 'X'} 仍指向第二次）
 *
 * 这些死数据本身是个值得记录的发现：第 2636 行那批（damageBoost / hpBoost …）
 * 从来没有生效过，任何依赖它们的代码都会拿到 undefined。
 */` : ''}

/**
 * 确定性伪随机数生成器（seedable PRNG）。
 *
 * 用于需要可复现随机的场景（每日挑战、回放）。保留在 config 模块里
 * 是因为它与配置同属"内容层"的确定性来源。
 */
${rngBody
  .replace(/^function mulberry32/, 'export function mulberry32')
  .replace(/^export function mulberry32\(seed\)/, 'export function mulberry32(seed: number)')}
`;

const out = header + body;

if (DRY) {
  console.log(`[dry] 将写出 ${OUT}`);
  console.log(`  配置体 ${cfgBody.split('\n').length} 行`);
  console.log(`  合计 ${out.split('\n').length} 行`);
  process.exit(0);
}

fs.writeFileSync(OUT, out);
console.log(`written ${OUT}`);
console.log(`  合计 ${out.split('\n').length} 行`);
