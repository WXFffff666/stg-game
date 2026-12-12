/**
 * migrate-faction-talents.mjs — 一次性迁移脚本（保留以备复查）
 *
 * 把 src/legacy/faction-talents.js（3622 行纯字面量）转成 src/data/faction-talents.ts。
 *
 * 为什么用脚本而不是手抄：3600 行手抄必然漂移，而漂移的后果是"某个天赋
 * 静默变弱"——不报错、不掉帧、难以发现。脚本只做结构性改写：
 *   1. 给字面量加类型标注
 *   2. var → export const
 *   3. t() 辅助函数加类型
 * 数据本身一个字符都不动，由 parity 门禁从 git 历史深比对证明。
 *
 * 用法: node tools/migrate-faction-talents.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcPath = path.join(root, 'src/legacy/faction-talents.js');
const outPath = path.join(root, 'src/data/faction-talents.ts');

const src = fs.readFileSync(srcPath, 'utf8');

const dataStart = src.indexOf('var FACTION_TALENT_DATA = {');
const exportStart = src.indexOf('window.FactionTalents = {');
if (dataStart < 0 || exportStart < 0) {
  console.error('无法定位数据字面量或导出块');
  process.exit(1);
}

// 取出对象字面量（去掉 `var X = ` 前缀与结尾分号）
const dataBlock = src.slice(dataStart, exportStart).trim();
const literal = dataBlock
  .replace(/^var FACTION_TALENT_DATA = /, '')
  .replace(/;\s*$/, '');

const header = `/**
 * 流派天赋树数据（纯数据）。
 *
 * TS 化说明（v3.1.2）：原先在 src/legacy/faction-talents.js。该文件是
 * 3622 行纯字面量 —— window 引用只有 2 处（一处注释、一处导出），
 * 是双轨拆除里最安全的迁移对象之一。
 *
 * 迁移方式：**程序化转换，不手抄**（见 tools/migrate-faction-talents.mjs）。
 * 3600 行手抄必然漂移，而这类错误不报错、不掉帧，只让某个天赋静默变弱。
 * 转换只做三件事：
 *   1. 给字面量加类型标注（TalentEffect / TalentNode / TalentBranch）
 *   2. 把 \`var FACTION_TALENT_DATA = {...}\` 改成 \`export const ...\`
 *   3. 把 \`t()\` 辅助函数改成带类型的版本
 * 数据本身**一个字符都没动**，并由 tools/verify-faction-talents-parity.mjs
 * 从 git 历史取原表做深比对证明这一点。
 *
 * 字段语义：
 *   - effect：单条属性修正（stat/op/value）或 \`multi\` 多修正组合
 *   - layers：天赋层级，外层数组是层级，内层是该层可选项
 */

/** 单条属性修正。 */
export interface TalentEffect {
  stat?: string;
  op?: 'add' | 'multiply' | 'set';
  value?: number;
  /** 多修正组合（与 stat/op/value 互斥）。 */
  multi?: TalentEffect[];
}

/** 一个天赋节点。 */
export interface TalentNode {
  id: string;
  name: string;
  description: string;
  icon: string;
  effect: TalentEffect;
}

/** 单个分支：id/name/icon/color + 层级。 */
export interface TalentBranch {
  id: string;
  name: string;
  icon: string;
  color: string;
  /** 层级数组：layers[i] 是第 i 层的可选项。 */
  layers: TalentNode[][];
}

/** 流派 id → 分支名 → 分支。 */
export type FactionTalentTable = Record<string, Record<string, TalentBranch>>;

/** 天赋节点构造辅助（保留原文件的三参数风格 + 类型）。 */
function t(id: string, name: string, description: string, icon: string, effect: TalentEffect): TalentNode {
  return { id, name, description, icon, effect };
}

export const FACTION_TALENT_DATA: FactionTalentTable = `;

const footer = `;

/** legacy 访问面：FactionTalents.getBranches(factionId)。 */
export const FactionTalents = {
  getBranches(factionId: string): Record<string, TalentBranch> | null {
    return FACTION_TALENT_DATA[factionId] ?? null;
  },
};
`;

const out = header + literal + footer;
fs.writeFileSync(outPath, out, 'utf8');
console.log(`written ${outPath}`);
console.log(`  literal lines: ${literal.split('\n').length}`);
console.log(`  total bytes:   ${out.length}`);
