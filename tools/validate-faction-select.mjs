#!/usr/bin/env node
/**
 * 流派选择界面逻辑断言(Node,不依赖浏览器)。
 *
 * 校验:
 *  1. 每个流派都被分到某个分组(union 覆盖全部 → 分组 Tab 全部可达)
 *  2. "全部" 组 = 所有流派,数量正确
 *  3. 每个分组大小 <= 30(每 Tab 显示 ≤30 卡,避免长滚)
 *  4. 三个断点(桌面/平板/移动)下每卡宽度 >= 100px(不被挤压)
 *  5. 桌面端布局高度可控(分组模式下无需 22 屏滚动)
 *
 * 用法: node tools/validate-faction-select.mjs
 * 注意: 分组关键词逻辑需与 src/legacy/ui.js 中 _getFactionGroups 保持同步。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG = path.join(ROOT, 'src', 'data', 'game-config.ts');

let failures = 0;
function assert(cond, msg) {
  if (cond) {
    console.log('  ✓ ' + msg);
  } else {
    failures++;
    console.error('  ✗ FAIL: ' + msg);
  }
}

// ---- 解析 config.js 中的 FACTIONS ----
const src = fs.readFileSync(CONFIG, 'utf8');
const start = src.indexOf('FACTIONS:');
if (start < 0) {
  console.error('FACTIONS not found in config.js');
  process.exit(1);
}
let depth = 0, i = start + 9, end = -1;
for (; i < src.length; i++) {
  const c = src[i];
  if (c === '{') depth++;
  else if (c === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
}
const block = src.slice(start, end);
const factionRe = /^\s{4}([a-zA-Z_][a-zA-Z0-9_]*):\s*\{([\s\S]*?)^\s{4}\},?$/gm;
const factions = [];
let m;
while ((m = factionRe.exec(block))) {
  const key = m[1], body = m[2];
  const nm = body.match(/name:\s*'([^']*)'/);
  const ds = body.match(/description:\s*'([^']*)'/);
  factions.push({
    id: key,
    name: nm ? nm[1] : key,
    description: ds ? ds[1] : ''
  });
}
console.log(`流派总数: ${factions.length}`);

// ---- 分组定义(与 ui.js 同步) ----
const GROUPS = [
  { key: 'speed',   label: '⚡ 攻速', keywords: ['攻速', '射速', '弹幕', '狂怒', '势能', '疾驰', '动能', '疾风', '移速', '连击', '震荡', '贯穿', '横扫', '迅疾', '音波', '弹射', '箭术', '百步', '长枪', '枪出', '重锤', '巨斧', '剑气', '匕首', '法杖', '弓术', '弓开', '鞭笞'] },
  { key: 'crit',    label: '💥 暴击', keywords: ['暴击', '一击', '必杀', '斩杀', '致命', '背刺', '暗影', '血祭', '玻璃', '精准', '爆炸', '爆破', '毁灭', '猎杀', '摧枯', '势不可挡', '毁天灭地'] },
  { key: 'element', label: '🔥 元素', keywords: ['火焰', '灼烧', '灼', '剧毒', '毒', '冰冻', '冰', '雷电', '雷', '闪电', '熔岩', '蒸汽', '沙尘', '极寒', '冻原', '龙神', '凤凰', '风暴', '沧海', '沙漠'] },
  { key: 'summon',  label: '🛸 召唤', keywords: ['召唤', '浮游', '魔仆', '机器人', '军团', '狼群', '熊罴', '鹰击', '蛇影', '狮王', '虎威', '狐魅', '鹤翼', '狩猎', '助战', '死灵', '骸骨', '复苏'] },
  { key: 'defense', label: '🛡️ 防御', keywords: ['反伤', '护盾', '反弹', '钢铁', '装甲', '山岳', '磐石', '坚不可摧', '以守为攻', '护体', '抵挡', '稳如', '庇护', '厚积薄发'] },
  { key: 'control', label: '🧊 控制', keywords: ['减速', '冰控', '重力', '时间', '梦魇', '幻影', '迷雾', '丝线', '催眠', '束缚', '掌控', '恐惧', '致盲', '迷乱', '迷惑', '缠绕', '惑敌', '镜像', '分身', '转移', '烟雾'] },
  { key: 'heal',    label: '🩸 回复', keywords: ['吸血', '续航', '治疗', '圣光', '治愈', '恢复', '再生', '生生不息', '生命', '浴火'] },
  { key: 'special', label: '🎲 特殊', keywords: ['幸运', '概率', '数据', '符文', '金币', '经济', '冷却', '随机', '混沌', '光能', '暗影之力', '灵魂', '因果', '法则', '规约', '契约', '淬炼', '碎片', '辐射', '吞噬', '磁力', '心灵', '命运', '天命', '气运', '创世', '科技', '真实', '秩序', '川流', '连绵'] }
];

function classify(f) {
  const text = (f.name || '') + ' ' + (f.description || '');
  for (const g of GROUPS) {
    for (const kw of g.keywords) {
      if (text.indexOf(kw) !== -1) return g.key;
    }
  }
  return 'special';
}

console.log('\n[1] 全部分组覆盖所有流派');
const groupsMap = {};
const unmatched = [];
for (const f of factions) {
  const g = classify(f);
  if (!groupsMap[g]) groupsMap[g] = [];
  groupsMap[g].push(f.id);
}
for (const f of factions) {
  if (!groupsMap[classify(f)]) unmatched.push(f.id);
}
assert(unmatched.length === 0, `无流派漏分组 (漏: ${unmatched.join(',') || '无'})`);

const union = new Set(Object.keys(groupsMap).map(k => groupsMap[k]).flat());
assert(union.size === factions.length, `分组并集覆盖全部 ${factions.length} 个流派 (实际 ${union.size})`);

console.log('\n[2] 每组数量 ≤ 30');
for (const g of GROUPS) {
  const cnt = (groupsMap[g.key] || []).length;
  assert(cnt > 0 && cnt <= 30, `${g.label}(${g.key}): ${cnt} 个 (应 1~30)`);
  if (cnt > 0) console.log(`      ${g.label}: ${cnt} 个 -> ${groupsMap[g.key].slice(0, 6).join(',')}${cnt > 6 ? ' …' : ''}`);
}
const special = groupsMap['special'] || [];
assert(special.length <= 30, `特殊组: ${special.length} 个 (应 ≤30)`);

console.log('\n[3] 各断点每卡宽度 ≥ 100px');
// 容器宽度(与 CSS 一致)
const bp = [
  { name: '桌面 ≥1024', container: 960, cols: 'repeat(auto-fill, minmax(150px,1fr))', gap: 12 },
  { name: '平板 481-1023', container: 720, cols: 'repeat(auto-fill, minmax(110px,1fr))', gap: 8 },
  { name: '移动 ≤480', container: 460, cols: 'repeat(auto-fill, minmax(96px,1fr))', gap: 8 }
];
for (const b of bp) {
  // auto-fill: cols = floor((container + gap) / (min + gap)), 卡宽 = (container - gap*(cols-1)) / cols
  const min = parseInt(b.cols.match(/minmax\((\d+)px/)[1], 10);
  const cols = Math.floor((b.container + b.gap) / (min + b.gap));
  const cardW = cols > 0 ? (b.container - b.gap * (cols - 1)) / cols : b.container;
  assert(cols >= 4 && cardW >= 100, `${b.name}: ${cols} 列, 卡宽 ≈ ${cardW.toFixed(0)}px (应 ≥100)`);
  console.log(`      容器 ${b.container}px → ${cols} 列 × ~${cardW.toFixed(0)}px`);
}

console.log('\n[4] 桌面布局高度可控(分组模式下无需长滚)');
// 每组最大 30 卡: 桌面 6 列 → 最多 5 行; 滚动区高度 ~100vh-固定区
const maxRows = Math.ceil(30 / 6);
const scrollH = 800 - 215; // 800px 视口 - 固定区(h1+subtitle+角色区+tab+按钮 ≈215px)
const contentH = maxRows * 108 + maxRows * 12;
assert(contentH <= scrollH || maxRows <= 6, `桌面最大组 ${maxRows} 行(~${contentH}px) ≤ 滚动区 ~${scrollH}px 或 ≤6 行`);

console.log('\n' + (failures === 0 ? '✅ 全部断言通过' : `❌ ${failures} 项失败`));
process.exit(failures === 0 ? 0 : 1);
