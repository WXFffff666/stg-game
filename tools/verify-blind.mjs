/**
 * blind 致盲减益修复验证脚本。
 *
 * 保证 main.js 中 drawUIOverlay 的 blind 分支:
 *   - 全屏遮罩不再近全黑(alpha ≤ 0.35,保留战场/敌方弹幕可见性)
 *   - 绘制了屏幕中文文字提示(包含 '致盲中')
 *
 * 运行: node tools/verify-blind.mjs
 * 退出码 0 = 全部检查通过。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const mainSrc = readFileSync(join(root, 'src', 'legacy', 'main.js'), 'utf8');

const failures = [];
function check(name, cond, detail) {
  if (cond) console.log(`  PASS  ${name}`);
  else { failures.push(name); console.log(`  FAIL  ${name}  ${detail || ''}`); }
}

// ---------- 提取 drawUIOverlay 函数体 ----------
function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) return '';
  const open = src.indexOf('{', start);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  return '';
}
const overlay = extractFunction(mainSrc, 'drawUIOverlay');
console.log(`[main.js] drawUIOverlay 提取长度: ${overlay.length} 字符`);
if (!overlay) {
  check('drawUIOverlay 存在', false, '未找到该函数');
} else {
  // ---------- 1. blind 分支存在且遮罩已弱化 ----------
  const hasBlind = /hasBuff\('blind'\)/.test(overlay);
  check("blind 减益分支存在", hasBlind, "drawUIOverlay 中应有 hasBuff('blind') 判断");

  // 提取全屏遮罩(fillRect 覆盖整个 game.width/height)的 fillStyle
  const maskMatches = [];
  const fillRectRe = /fillStyle\s*=\s*'([^']*)'[\s\S]{0,120}?fillRect\s*\(\s*0\s*,\s*0\s*,\s*game\.width\s*,\s*game\.height\s*\)/g;
  let fm;
  while ((fm = fillRectRe.exec(overlay)) !== null) {
    const m = fm[1].match(/rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*([0-9.]+)\s*\)/i);
    if (m) maskMatches.push(parseFloat(m[1]));
  }
  console.log(`[main.js] blind 分支内全屏遮罩 alpha 值: ${maskMatches.join(', ') || '(无)'}`);

  // 旧的全黑遮罩(alpha ≥ 0.5)必须不存在
  const heavy = maskMatches.filter((a) => a >= 0.5);
  check('不再使用近全黑遮罩(alpha≥0.5)', heavy.length === 0,
    heavy.length ? `发现遮罩 alpha: ${heavy.join(', ')}` : '');

  check('遮罩 alpha ≤ 0.35(战场仍可见)',
    maskMatches.length > 0 && maskMatches.every((a) => a <= 0.35),
    `alpha=${maskMatches.join(', ')}, 需 ≤ 0.35`);

  // ---------- 2. 屏幕中文文字提示 ----------
  check('包含中文提示「致盲中」', /致盲中/.test(overlay), '应调用 fillText 绘制中文提示');
  check('提示使用 fillText 绘制', /fillText\s*\(/.test(overlay), 'drawUIOverlay 中应有 fillText 调用');
}

console.log('');
if (failures.length === 0) {
  console.log(`✅ 全部通过 (${'blind 弱化'})`);
  process.exit(0);
} else {
  console.log(`❌ ${failures.length} 项失败: ${failures.join(', ')}`);
  process.exit(1);
}
