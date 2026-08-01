// T6 HUD 布局重构 —— 三端无重叠静态断言（Plan T6，替代 Playwright）
// 运行：node tools/verify-ui-layout.mjs
//
// 断点划分：
//   - 桌面 (>=769px)     : 技能栏右下角横排、武器栏左8垂直居中、fs-toggle 上移
//   - 移动 (<=480px)     : 顶部 HP/wave/hud-top 堆叠，底部技能/武器堆叠，buff 移至顶部
//   - 平板 (481-768px)   : 顶部同移动(更大偏移)，底部技能4列/武器6列
//   - 触控查询拆分       : 布局规则不再命中 >=769px 触控笔记本
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(ROOT, 'src/styles/main.css'), 'utf8');

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
};

// ---------- CSS 解析工具 ----------
/** 提取所有顶层 @media 块（括号平衡扫描） */
function extractMediaBlocks(src) {
  const blocks = [];
  const re = /@media\s*([^{]+)\{/g;
  let m;
  while ((m = re.exec(src))) {
    const open = m.index + m[0].indexOf('{');
    let depth = 1, i = open + 1;
    while (i < src.length && depth > 0) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') depth--;
      i++;
    }
    blocks.push({ query: m[1].trim(), body: src.slice(open + 1, i - 1) });
    re.lastIndex = i;
  }
  return blocks;
}

/** 在片段中提取某选择器的第一条规则声明体（不含花括号） */
function extractRule(body, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = body.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
}

/** 从声明体提取 `+ Npx` 数字之和（用于比较 bottom 偏移） */
function sumPlusPx(decls) {
  if (!decls) return -1;
  const nums = [...decls.matchAll(/\+ (\d+)px/g)].map((x) => parseInt(x[1], 10));
  return nums.length ? nums.reduce((a, b) => a + b, 0) : -1;
}

/** 提取 `top: calc(Npx` 或 `top: Npx` 中的数值 */
function topCalcPx(decls) {
  if (!decls) return -1;
  const m = decls.match(/top:\s*(?:calc\()?(\d+)px/);
  return m ? parseInt(m[1], 10) : -1;
}

/** 从 @media 块中取满足 queryIncludes 且包含 selector 规则的块 */
function findBlock(blocks, queryIncludes, selector) {
  return blocks.find((b) => b.query.includes(queryIncludes) && extractRule(b.body, selector) !== null) || null;
}

const blocks = extractMediaBlocks(css);
const desktopBlock = findBlock(blocks, 'min-width: 769px', '.hud-skill-bar');
const mobileBlock = findBlock(blocks, 'max-width: 480px', '.hud-skill-bar');
const tabletBlock = findBlock(blocks, 'min-width: 481px', '.hud-skill-bar');

// 基础规则（无媒体查询，取全文首个匹配）
const baseSkill = extractRule(css, '.hud-skill-bar');
const baseWeapon = extractRule(css, '.hud-weapon-bar');

// ---------- 1. 触控查询拆分 ----------
check(
  '触控拆分: 布局块不再使用 "(hover:none) and (pointer:coarse), (max-width:480px)"',
  !css.includes('(hover: none) and (pointer: coarse), (max-width: 480px)'),
  '937 行旧查询已拆分'
);
check(
  '触控拆分: 布局块为纯 "@media (max-width: 480px)"',
  /@media \(max-width: 480px\)\s*\{/.test(css)
);
check(
  '触控拆分: 触控特效(backdrop-filter)保留 coarse 查询',
  /@media \(hover: none\) and \(pointer: coarse\)/.test(css),
  '2240 行毛玻璃禁用块'
);

// ---------- 2. 桌面 (>=769px) ----------
const dSkill = desktopBlock ? extractRule(desktopBlock.body, '.hud-skill-bar') : null;
check('桌面: 存在 >=769px 技能栏布局块', !!desktopBlock);
check(
  '桌面: skill-bar 右下角横排 (top:auto + bottom + transform:none + flex-direction:row)',
  !!dSkill && /top:\s*auto/.test(dSkill) && /bottom:/.test(dSkill) &&
    /transform:\s*none/.test(dSkill) && /flex-direction:\s*row/.test(dSkill),
  dSkill ? dSkill.replace(/\s+/g, ' ').trim().slice(0, 120) : ''
);
check('桌面: skill-bar 无 top:50% 与 right:8 并存', !!dSkill && !/top:\s*50%/.test(dSkill));
check(
  '桌面: skill-bar bottom 使用 calc(24px + safe-area)',
  !!dSkill && /bottom:\s*calc\(24px \+ env\(safe-area-inset-bottom, 0px\)\)/.test(dSkill)
);
check(
  '桌面: skill-bar right:8px',
  !!dSkill && /right:\s*8px/.test(dSkill)
);
const dRow = desktopBlock ? extractRule(desktopBlock.body, '.hud-skill-row') : null;
check(
  '桌面: skill-row 横向 flex-direction:row',
  !!dRow && /flex-direction:\s*row/.test(dRow),
  dRow ? dRow.replace(/\s+/g, ' ').trim().slice(0, 80) : ''
);
check(
  '桌面: weapon-bar 保持左 8 垂直居中 (base left:8 + top:50%)',
  !!baseWeapon && /left:\s*8px/.test(baseWeapon) && /top:\s*50%/.test(baseWeapon)
);
const dWeaponGrid = desktopBlock ? extractRule(desktopBlock.body, '.hud-weapon-grid') : null;
let weaponW = -1;
if (dWeaponGrid && /repeat\(6, 50px\)/.test(dWeaponGrid)) weaponW = 6 * 50 + 5 * 6; // 330px
check(
  '桌面: weapon-grid 6列50px 宽度 330px 不超右半屏 (338 <= 769/2)',
  weaponW > 0 && weaponW + 8 <= Math.floor(769 / 2),
  weaponW > 0 ? `${weaponW + 8}px vs ${Math.floor(769 / 2)}px` : ''
);
// fs-toggle 上移避开右下技能栏 (24 + 44 = 68 => bottom 72)
const fsDesktop = blocks.some(
  (b) => b.query.includes('min-width: 769px') && (extractRule(b.body, '.fs-toggle') || '').includes('bottom: calc(72px + env(safe-area-inset-bottom, 0px))')
);
check(
  '桌面: fs-toggle 上移至 bottom:72px 避开技能栏 (24+44=68)',
  fsDesktop
);

// ---------- 3. 移动 (<=480px) ----------
check('移动: 存在 <=480px 布局块', !!mobileBlock);
const mSkill = mobileBlock ? extractRule(mobileBlock.body, '.hud-skill-bar') : null;
const mWeapon = mobileBlock ? extractRule(mobileBlock.body, '.hud-weapon-bar') : null;
const mHp = mobileBlock ? extractRule(mobileBlock.body, '.hud-hp-container') : null;
const mWave = mobileBlock ? extractRule(mobileBlock.body, '.hud-wave-progress') : null;
const mTop = mobileBlock ? extractRule(mobileBlock.body, '.hud-top') : null;
const mBuff = mobileBlock ? extractRule(mobileBlock.body, '.hud-buff-bar') : null;
const mSkillRow = mobileBlock ? extractRule(mobileBlock.body, '.hud-skill-row') : null;

const mSkillOff = sumPlusPx(mSkill);   // toolbar + 8
const mWeaponOff = sumPlusPx(mWeapon); // toolbar + 80
check('移动: skill-bar 有 top:auto (消除 base top:50% 拉伸)', !!mSkill && /top:\s*auto/.test(mSkill));
check(
  '移动: 技能栏 bottom = toolbar + 8px',
  mSkillOff === 8,
  mSkillOff >= 0 ? `offset=${mSkillOff}` : ''
);
check(
  '移动: 武器栏 bottom = toolbar + 80px (8+72)',
  mWeaponOff === 80,
  mWeaponOff >= 0 ? `offset=${mWeaponOff}` : ''
);
check(
  '移动: 武器 bottom != 技能 bottom 且差 >= 60px',
  mSkillOff >= 0 && mWeaponOff >= 0 && mWeaponOff !== mSkillOff && (mWeaponOff - mSkillOff) >= 60,
  `skill=${mSkillOff} weapon=${mWeaponOff} diff=${mWeaponOff - mSkillOff}`
);
check('移动: 武器栏有 top:auto', !!mWeapon && /top:\s*auto/.test(mWeapon));
check(
  '移动: 技能栏 4 列网格 repeat(4, 60px)',
  !!mSkillRow && /grid-template-columns:\s*repeat\(4, 60px\)/.test(mSkillRow)
);

// 顶部堆叠：HP(8) < wave(44) < hud-top(70) < buff-top(140)
const mHpTop = topCalcPx(mHp);       // 8
const mWaveTop = topCalcPx(mWave);   // 44
const mTopTop = topCalcPx(mTop);     // 70
const mBuffTop = topCalcPx(mBuff);   // 140
const HP_H = 24, WAVE_H = 10, HUD_H = 54; // 估算高度（含 padding/行高），注释于下
check(
  '移动: 顶部堆叠 HP(8) < wave(44) < hud-top(70)',
  mHpTop === 8 && mWaveTop === 44 && mTopTop === 70 && mHpTop < mWaveTop && mWaveTop < mTopTop,
  `hp=${mHpTop} wave=${mWaveTop} hudTop=${mTopTop}`
);
check(
  '移动: HP 底 (8+24=32) 不压 wave (top:44)',
  mHpTop >= 0 && mHpTop + HP_H <= mWaveTop
);
check(
  '移动: wave 底 (44+10=54) 不压 hud-top (top:70)',
  mWaveTop >= 0 && mWaveTop + WAVE_H <= mTopTop
);
check(
  '移动: hud-top 底 (70+54=124) 不压 buff (top:140)',
  mTopTop >= 0 && mBuffTop >= 0 && mTopTop + HUD_H <= mBuffTop,
  `hudBottom=${mTopTop + HUD_H} buffTop=${mBuffTop}`
);
check(
  '移动: buff-bar 用 top 而非 bottom:104',
  !!mBuff && /top:\s*calc\(140px/.test(mBuff) && /bottom:\s*auto/.test(mBuff) && !/bottom:\s*calc\(104px/.test(mBuff)
);

// ---------- 4. 平板 (481-768px) ----------
check('平板: 存在 481-768px 布局块', !!tabletBlock);
const tSkill = tabletBlock ? extractRule(tabletBlock.body, '.hud-skill-bar') : null;
const tWeapon = tabletBlock ? extractRule(tabletBlock.body, '.hud-weapon-bar') : null;
const tHp = tabletBlock ? extractRule(tabletBlock.body, '.hud-hp-container') : null;
const tWave = tabletBlock ? extractRule(tabletBlock.body, '.hud-wave-progress') : null;
const tTop = tabletBlock ? extractRule(tabletBlock.body, '.hud-top') : null;
const tBuff = tabletBlock ? extractRule(tabletBlock.body, '.hud-buff-bar') : null;
const tSkillRow = tabletBlock ? extractRule(tabletBlock.body, '.hud-skill-row') : null;
const tWeaponGrid = tabletBlock ? extractRule(tabletBlock.body, '.hud-weapon-grid') : null;

const tSkillOff = sumPlusPx(tSkill);   // 10
const tWeaponOff = sumPlusPx(tWeapon); // 10+64 = 74
check('平板: skill-bar 有 top:auto + right:8', !!tSkill && /top:\s*auto/.test(tSkill) && /right:\s*8px/.test(tSkill));
check(
  '平板: 技能栏 bottom = toolbar + 10px',
  tSkillOff === 10,
  tSkillOff >= 0 ? `offset=${tSkillOff}` : ''
);
check(
  '平板: 武器栏 bottom = toolbar + 74px (10+64)',
  tWeaponOff === 74,
  tWeaponOff >= 0 ? `offset=${tWeaponOff}` : ''
);
check(
  '平板: 武器 bottom != 技能 bottom 且差 >= 60px',
  tSkillOff >= 0 && tWeaponOff >= 0 && tWeaponOff !== tSkillOff && (tWeaponOff - tSkillOff) >= 60,
  `skill=${tSkillOff} weapon=${tWeaponOff} diff=${tWeaponOff - tSkillOff}`
);
check('平板: 武器栏有 top:auto + left:8', !!tWeapon && /top:\s*auto/.test(tWeapon) && /left:\s*8px/.test(tWeapon));
check(
  '平板: 技能栏 4 列 48px 网格',
  !!tSkillRow && /grid-template-columns:\s*repeat\(4, 48px\)/.test(tSkillRow)
);
check(
  '平板: 武器栏 6 列 48px 网格',
  !!tWeaponGrid && /grid-template-columns:\s*repeat\(6, 48px\)/.test(tWeaponGrid)
);
const tHpTop = topCalcPx(tHp);       // 8
const tWaveTop = topCalcPx(tWave);   // 48
const tTopTop = topCalcPx(tTop);     // 78
const tBuffTop = topCalcPx(tBuff);   // 140
check(
  '平板: 顶部堆叠 HP(8) < wave(48) < hud-top(78)',
  tHpTop === 8 && tWaveTop === 48 && tTopTop === 78 && tHpTop < tWaveTop && tWaveTop < tTopTop,
  `hp=${tHpTop} wave=${tWaveTop} hudTop=${tTopTop}`
);
check('平板: HP 移至顶部 (top:8 + bottom:auto)', !!tHp && /top:\s*calc\(8px/.test(tHp) && /bottom:\s*auto/.test(tHp));
check(
  '平板: buff-bar 用 top 而非 bottom:104',
  !!tBuff && /top:\s*calc\(140px/.test(tBuff) && /bottom:\s*auto/.test(tBuff)
);

// ---------- 汇总 ----------
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) {
  console.log(`FAILED: ${failed} check(s) — 见上方 FAIL 行`);
  process.exit(1);
}
console.log('ALL GREEN — HUD 三端布局断言通过');
