/**
 * Verify the T2.1/T2.2 shop & season-drop work:
 *   1. MYSTERY_POOL is config-driven (no hardcoded mystery ids in main.js).
 *   2. MYSTERY_POOL has >= 8 entries, with >= 5 `activeItem` entries referencing ACTIVE_ITEMS ids.
 *   3. Buying an activeItem mystery slots into ActiveItemManager.equip.
 *   4. WAVE_SHOP_CONFIG.PASSIVES has >= 4 entries, each with an effect function.
 *   5. Season rewards really grant consumables via grantConsumableReward (star-coin fallback only).
 *   6. New copy contains Chinese.
 * Run: node tools/verify-shop.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src', 'legacy');
const FEATURES = path.join(ROOT, 'src', 'features');

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log('  ✔ ' + name);
  } else {
    failures++;
    console.error('  ✘ ' + name + (detail ? ' — ' + detail : ''));
  }
}

const CJK = /[\u4e00-\u9fff]/;

// ---- Load GAME_CONFIG from legacy config.js (plain script, no imports) ----
const cfgSrc = readFileSync(path.join(SRC, 'config.js'), 'utf8');
const cfgContext = vm.createContext({ console, window: undefined });
vm.runInContext(cfgSrc + '\n;globalThis.__GAME_CONFIG__ = GAME_CONFIG;', cfgContext, { filename: 'config.js' });
const GAME_CONFIG = cfgContext.__GAME_CONFIG__;
if (!GAME_CONFIG) {
  console.error('FATAL: could not load GAME_CONFIG from config.js');
  process.exit(1);
}

const mainSrc = readFileSync(path.join(SRC, 'main.js'), 'utf8');

console.log('== 1. 神秘池配置化 ==');
check('config.js 定义 MYSTERY_POOL', /MYSTERY_POOL\s*:/.test(cfgSrc));
check('main.js _pickMysteryItem 读取 cfg.MYSTERY_POOL', /_pickMysteryItem\s*\(/.test(mainSrc) && /cfg\.MYSTERY_POOL/.test(mainSrc));
check('main.js 无旧硬编码 mystery_weapon/mystery_damage', !/mystery_weapon|mystery_damage/.test(mainSrc), 'found old hardcoded id');

console.log('== 2. MYSTERY_POOL 条目 ==');
const pool = GAME_CONFIG.MYSTERY_POOL || [];
check('MYSTERY_POOL ≥ 8 条', pool.length >= 8, 'found ' + pool.length);
const activeItemIds = new Set((GAME_CONFIG.ACTIVE_ITEMS || []).map((i) => i.id));
const activeItems = pool.filter((e) => e && e.type === 'activeItem');
check('≥ 5 条 activeItem', activeItems.length >= 5, 'found ' + activeItems.length);
const badRefs = activeItems.filter((e) => !activeItemIds.has(e.itemId)).map((e) => e.itemId || e.id);
check('activeItem 全部引用 ACTIVE_ITEMS 的 id', badRefs.length === 0, 'invalid refs: ' + badRefs.join(', '));

console.log('== 3. activeItem 入槽 ==');
check('main.js 购买 activeItem 调 ActiveItemManager.equip', /ActiveItemManager\.equip\(/.test(mainSrc));

console.log('== 4. 波次商店被动 (WAVE_SHOP_CONFIG.PASSIVES) ==');
const passives = (GAME_CONFIG.WAVE_SHOP_CONFIG && GAME_CONFIG.WAVE_SHOP_CONFIG.PASSIVES) || [];
check('PASSIVES ≥ 4 条', passives.length >= 4, 'found ' + passives.length);
const noEffect = passives.filter((p) => !p || typeof p.effect !== 'function').map((p) => (p ? p.id : '<null>'));
check('每条 PASSIVE 有 effect 函数', noEffect.length === 0, 'missing effect: ' + noEffect.join(', '));
check('main.js 波次商店并入 PASSIVES 商品', /_pickRandomPassives\(1\)/.test(mainSrc));

console.log('== 5. 赛季真实发放 ==');
const rewardsPath = path.join(FEATURES, 'season-pass-rewards.ts');
const seasonPath = path.join(FEATURES, 'season-pass.ts');
check('season-pass-rewards.ts 存在', existsSync(rewardsPath));
const rewardsSrc = existsSync(rewardsPath) ? readFileSync(rewardsPath, 'utf8') : '';
check('season-pass-rewards.ts 含 grantConsumableReward', /grantConsumableReward/.test(rewardsSrc));
check('season-pass.ts 存在', existsSync(seasonPath));
const seasonSrc = existsSync(seasonPath) ? readFileSync(seasonPath, 'utf8') : '';
check('season-pass.ts import grantConsumableReward', /import\s*\{[^}]*grantConsumableReward/.test(seasonSrc));
check('season-pass.ts claim 调用 grantConsumableReward', /grantConsumableReward\(/.test(seasonSrc));
check('season-pass.ts 兜底折算星币(非纯折算)', /FALLBACK_CONSUMABLE_COINS/.test(seasonSrc));

console.log('== 6. 中文文案 ==');
check('season-pass-rewards.ts 含中文', CJK.test(rewardsSrc));
check('season-pass.ts 含中文', CJK.test(seasonSrc));
check('MYSTERY_POOL 含中文', pool.some((e) => e && CJK.test((e.name || '') + (e.desc || ''))));
check('PASSIVES 含中文', passives.some((p) => p && CJK.test(p.name || '')));

console.log('');
if (failures > 0) {
  console.error(`FAILED: ${failures} check(s) failed`);
  process.exit(1);
}
console.log('ALL PASS — 商店神秘池/波次被动/赛季发放落地完整');
