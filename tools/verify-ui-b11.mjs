// W4b-44 UI audit b10/b11 assertions — skill card / shop / backpack-fusion class extraction
// Usage: node tools/verify-ui-b11.mjs
// Fails (exit 1) if any assertion is not satisfied. No dependencies.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const uiJs = read('src/legacy/ui.js');
const mainJs = read('src/legacy/main.js');
const css = read('src/styles/main.css');

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) { failures++; console.error(`FAIL: ${name}${detail ? ' — ' + detail : ''}`); }
  else console.log(`ok: ${name}`);
};

// ---- 1. Skill card rarity glow (box-shadow per rarity) ----
for (const r of ['common', 'uncommon', 'rare', 'epic', 'legendary']) {
  check(`css rarity ${r} box-shadow glow`, new RegExp(`\\.rarity-${r}\\s*\\{[^}]*box-shadow\\s*:`).test(css), `missing box-shadow for .rarity-${r}`);
}

// ---- 2. Key badge 1/2/3 ----
check('ui.js key badge element created', /createElement\('div'\);\s*\n\s*keyBadge\.className = 'skill-key-badge'/.test(uiJs), 'skill-key-badge not created in showLevelUp');
check('ui.js key badge shows 1/2/3', /keyBadge\.textContent = String\(i \+ 1\)/.test(uiJs), 'badge text not i+1');
check('css .skill-key-badge rule', /\.skill-key-badge\s*\{/.test(css));

// ---- 3. Entrance stagger animation ----
check('ui.js per-card animation delay', /card\.style\.animationDelay = \(i \* 60\) \+ 'ms'/.test(uiJs), 'stagger delay missing');
check('css skillCardIn keyframes', /@keyframes skillCardIn\s*\{/.test(css));

// ---- 4. Inline style → class extraction (skill card) ----
check('ui.js icon no inline fontSize', !/iconEl\.style\.fontSize\s*=/.test(uiJs), 'inline fontSize still present');
check('ui.js type badge no inline color', !/typeEl\.style\.(fontSize|color)\s*=/.test(uiJs), 'inline typeEl styles still present');
check('css .skill-icon class', /\.skill-card \.skill-icon\s*\{[^}]*font-size:\s*24px/.test(css));
check('css .skill-type.weapon-upgrade', /\.skill-card \.skill-type\.weapon-upgrade\s*\{[^}]*#ffdd44/.test(css));
check('css .skill-type.weapon-new', /\.skill-card \.skill-type\.weapon-new\s*\{[^}]*#44ddff/.test(css));
check('css .skill-type.stack-badge', /\.skill-card \.skill-type\.stack-badge\s*\{[^}]*#ffaa44/.test(css));
check('css .weapon-upgrade-info', /\.weapon-upgrade-info\s*\{[^}]*#88ff88/.test(css));

// ---- 5. Reroll disabled when gold < cost ----
check('main.js reroll disabled logic', /rerollBtn\.disabled = !canReroll/.test(mainJs), 'reroll disabled assignment missing');
check('main.js canReroll comparison', /var canReroll = inRunGold >= state\.rerollCost/.test(mainJs), 'gold-vs-cost comparison missing');

// ---- 6. Lock button ≥ 40px via class ----
check('main.js lock btn uses class only', /class="shop-lock-btn' \+ \(item\.locked \? ' locked' : ' unlocked'\)/.test(mainJs), 'lock btn class build missing');
check('main.js lock btn no inline style', !/shop-lock-btn[^>]*style=/.test(mainJs), 'lock btn still has inline style');
check('css .shop-lock-btn min-width 40px', /\.shop-lock-btn\s*\{[^}]*min-width:\s*40px[^}]*min-height:\s*40px/.test(css), 'lock btn < 40px');

// ---- 7. 买不起的反馈（T9 现行语义，非 v2 的 inflated 常驻红）----
// 历史冲突: 本脚本曾断言 main.js 保留 `inflated` 变量与 `.shop-item-btn.inflated`
// CSS，而 verify-shop-afford 断言它们已被删除（T9 改配色时删的）。两者直接互斥，
// 只能有一个绿。以 verify-shop-afford + main.css 的现行实现为准：
// 不再用 inflated 常驻标红，改为"点击买不起 → flash-red 爆红闪烁 + toast"。
check('main.js 不再有 inflated 常驻标红变量', !/var inflated = getInflationMultiplier\(\) > 1\.001/.test(mainJs), 'inflated 变量又回来了（与 T9 配色冲突）');
check('main.js 未按 inflated 拼接按钮类', !/\+\s*\(inflated \? ' inflated' : ''\)/.test(mainJs), '按钮又按 inflated 标红');
check('css 已移除 .shop-item-btn.inflated', !/\.shop-item-btn\.inflated\s*\{/.test(css), '旧 inflated 规则残留');
check('css 买不起反馈为 .shop-item-btn.flash-red', /\.shop-item-btn\.flash-red\s*\{[^}]*#ff4444/.test(css), 'flash-red 反馈缺失');
check('css flash-red 关键帧存在', /@keyframes\s+flash-red\s*\{/.test(css), 'flash-red 动画缺失');
check('main.js inflation display high toggle', /inflEl\.classList\.toggle\('high', inflPct >= 40\)/.test(mainJs), 'inflation display .high toggle missing');
check('css #shop-inflation-display.high', /#shop-inflation-display\.high\s*\{[^}]*#ff5555/.test(css));

// ---- 8. Shop buttons into real CSS classes (no inline cssText) ----
check('main.js _ensureShopDOM no inline cssText', !/inflEl\.style\.cssText|rerollBtn\.style\.cssText|waveBtns\.style\.cssText|contBtn\.style\.cssText|skipBtn\.style\.cssText|actionRow\.style\.cssText/.test(mainJs), 'inline cssText remains in _ensureShopDOM');
check('css #shop-action-row', /#shop-action-row\s*\{/.test(css));
check('css #shop-reroll-btn', /#shop-reroll-btn\s*\{/.test(css));
check('css #shop-wave-buttons', /#shop-wave-buttons\s*\{/.test(css));
check('css #shop-wave-continue, #shop-wave-skip width 200px', /#shop-wave-continue, #shop-wave-skip\s*\{[^}]*width:\s*200px/.test(css));
check('main.js buy btn no inline min-width', !/shop-item-btn[^>]*style="min-width:80px"/.test(mainJs), 'inline min-width remains on buy/upgrade buttons');

// ---- 9. Backpack / fusion inline → class (main panels) ----
check('ui.js fusion title class', /title\.className = 'fs-title'/.test(uiJs));
check('ui.js fusion card class', /card\.className = 'fs-card'/.test(uiJs));
check('ui.js backpack title class', /title\.className = 'bp-title'/.test(uiJs));
check('ui.js stat panel class', /statPanel\.className = 'bp-panel'/.test(uiJs));
check('ui.js weapon item class', /itemEl\.className = 'bp-weapon-item'/.test(uiJs));
check('ui.js weapon slot class', /slotEl\.className = 'bp-slot' \+ \(slot \? ' filled' : ' empty'\)/.test(uiJs));
check('ui.js passive slot class', /pSlotEl\.className = 'bp-passive-slot'/.test(uiJs));
check('ui.js fusion btn class', /fBtn\.className = 'bp-fusion-btn'/.test(uiJs));
check('ui.js inventory selection uses classList', /el\.classList\.toggle\('selected', isSelected\)/.test(uiJs));
check('ui.js no bp-weapon-item inline cssText', !/itemEl\.style\.cssText\s*=/.test(uiJs), 'weapon item inline cssText remains');
check('ui.js no bp-slot inline cssText', !/slotEl\.style\.cssText\s*=/.test(uiJs), 'slot inline cssText remains');
check('ui.js fusion card no inline cssText', !/card\.style\.cssText\s*='display:block;width:100%;max-width:480px/.test(uiJs), 'fusion card inline cssText remains');

if (failures > 0) {
  console.error(`\n${failures} assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nAll b11 assertions passed.');
