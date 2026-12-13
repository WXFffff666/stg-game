/**
 * Verify the "融合剂" (catalyst) material chain: shop → drop → inventory → fusion recipes.
 * Run: node tools/verify-catalysts.mjs
 *
 * Checks:
 *  1. SHOP.items sells catalystFire (150) and catalystVoid (200).
 *  2. ITEMS drop table contains catalyst_fire / catalyst_void pickups.
 *  3. skills.js tracks catalyst counts and exposes addCatalyst / hasCatalyst / catalyst-aware fusion execution.
 *  4. main.js wave-shop purchase handles both catalysts.
 *  5. items.js pickup effect handles both catalysts.
 *  6. ui.js fusion panel + backpack display catalyst counts.
 *  7. FUSION_RECIPES has >= 5 recipes with a `catalyst` field whose result / ingredients exist.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadGameConfig } from './load-game-config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src', 'legacy');

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log('  ✔ ' + name);
  } else {
    failures++;
    console.error('  ✘ ' + name + (detail ? ' — ' + detail : ''));
  }
}

// ---- Load GAME_CONFIG from legacy config.js (plain script, no imports) ----

const GAME_CONFIG = loadGameConfig();
if (!GAME_CONFIG) {
  console.error('FATAL: could not load GAME_CONFIG from config.js');
  process.exit(1);
}

// ---- Build the set of known weapon ids (config + weapons 注册的融合武器) ----
const allWeaponIds = new Set(Object.keys(GAME_CONFIG.WEAPONS || {}));
// weapons.js 已迁到 src/engine/weapons.ts（v3.1.21）
const weaponsSrc = readFileSync(path.join(ROOT, 'src', 'engine', 'weapons.ts'), 'utf8');
for (const m of weaponsSrc.matchAll(/W\.(\w+)\s*=\s*\{/g)) allWeaponIds.add(m[1]);

const allSkillIds = new Set((GAME_CONFIG.SKILLS || []).map((s) => s.id));
const allItemIds = new Set((GAME_CONFIG.ITEMS || []).map((i) => i.id));

console.log('== 1. 商店 (SHOP.items) ==');
const shop = GAME_CONFIG.SHOP && GAME_CONFIG.SHOP.items ? GAME_CONFIG.SHOP.items : [];
const shopFire = shop.find((i) => i.id === 'catalystFire');
const shopVoid = shop.find((i) => i.id === 'catalystVoid');
check('SHOP 出售 catalystFire', !!shopFire, 'missing catalystFire');
check('SHOP 出售 catalystVoid', !!shopVoid, 'missing catalystVoid');
check('catalystFire 价格 150', shopFire && shopFire.cost === 150, JSON.stringify(shopFire));
check('catalystVoid 价格 200', shopVoid && shopVoid.cost === 200, JSON.stringify(shopVoid));
check('融合核心仍在商店', !!shop.find((i) => i.id === 'fusionCore'), 'fusionCore removed!');

console.log('== 2. 掉落 (ITEMS) ==');
const dropFire = (GAME_CONFIG.ITEMS || []).find((i) => i.id === 'catalyst_fire');
const dropVoid = (GAME_CONFIG.ITEMS || []).find((i) => i.id === 'catalyst_void');
check('ITEMS 有 catalyst_fire 掉落', !!dropFire);
check('ITEMS 有 catalyst_void 掉落', !!dropVoid);
check('catalyst_fire 小概率 weight 存在', dropFire && typeof dropFire.weight === 'number' && dropFire.weight > 0, JSON.stringify(dropFire));
check('catalyst_void 小概率 weight 存在', dropVoid && typeof dropVoid.weight === 'number' && dropVoid.weight > 0, JSON.stringify(dropVoid));

console.log('== 3. 背包/融合执行 (skills.js) ==');
const skillsSrc = readFileSync(path.join(SRC, 'skills.js'), 'utf8');
check('skills.js 初始化 catalystFireCount', /this\.catalystFireCount\s*=\s*0/.test(skillsSrc));
check('skills.js 初始化 catalystVoidCount', /this\.catalystVoidCount\s*=\s*0/.test(skillsSrc));
check('skills.js 有 addCatalyst', /addCatalyst\s*\(/.test(skillsSrc));
check('skills.js 有 hasCatalyst', /hasCatalyst\s*\(/.test(skillsSrc));
check('checkFusions 校验 catalyst', /_hasCatalystFor\(/.test(skillsSrc));
check('executeWeaponFusion 消耗 catalyst', /_consumeCatalyst\(recipe\)/.test(skillsSrc) && skillsSrc.indexOf('executeWeaponFusion') < skillsSrc.indexOf('_consumeCatalyst(recipe)', skillsSrc.indexOf('executeWeaponFusion')));
check('executeSkillFusion 消耗 catalyst', /_consumeCatalyst\(recipe\)/.test(skillsSrc));

console.log('== 4. 商店购买 (main.js) ==');
const mainSrc = readFileSync(path.join(SRC, 'main.js'), 'utf8');
check('main.js 处理 catalystFire 购买', /case 'catalystFire':/.test(mainSrc));
check('main.js 处理 catalystVoid 购买', /case 'catalystVoid':/.test(mainSrc));
check('main.js 调用 addCatalyst', /addCatalyst\(item\.id,\s*1\)/.test(mainSrc));

console.log('== 5. 掉落拾取 (items) ==');
// items.js 已迁到 src/engine/items.ts（v3.1.22）。skillManager 的引用也收敛到
// __deps() —— 断言要允许两种写法（判据锁行为，不锁写法）。
const itemsSrc = readFileSync(path.join(ROOT, 'src', 'engine', 'items.ts'), 'utf8');
check('items 处理 catalystFire 拾取', /case 'catalystFire':/.test(itemsSrc));
check('items 处理 catalystVoid 拾取', /case 'catalystVoid':/.test(itemsSrc));
check('items 调用 addCatalyst',
  /skillManager\.addCatalyst\(effect,\s*1\)/.test(itemsSrc)
  || /\.skillManager\)?\.addCatalyst\(effect,\s*1\)/.test(itemsSrc));

console.log('== 6. 背包/融合面板 UI (ui.js) ==');
const uiSrc = readFileSync(path.join(SRC, 'ui.js'), 'utf8');
check('ui.js 融合面板显示融合剂', /元素融合剂: '\s*\+ catFire/.test(uiSrc) || /元素融合剂: '\s*\+ catFire/.test(uiSrc));
check('ui.js 背包显示融合剂数量', /catalystFireCount \|\| 0/.test(uiSrc));
check('ui.js 配方卡显示融合剂消耗', /recipe\.catalyst \? ' \+ 1 ' \+\s*\(recipe\.catalyst === 'catalystFire'/.test(uiSrc));

console.log('== 7. 融合配方 (FUSION_RECIPES) ==');
const recipes = GAME_CONFIG.FUSION_RECIPES || { weapons: [], skills: [] };
const allRecipes = (recipes.weapons || []).concat(recipes.skills || []);
const catalystRecipes = allRecipes.filter((r) => r && r.catalyst);
check('至少 5 个配方消耗融合剂', catalystRecipes.length >= 5, 'found ' + catalystRecipes.length);
const ids = new Set();
let dupId = '';
for (const r of allRecipes) {
  if (ids.has(r.id)) dupId = r.id;
  ids.add(r.id);
}
check('配方 id 无重复', dupId === '', dupId);

for (const r of catalystRecipes) {
  const isSkill = (recipes.skills || []).indexOf(r) >= 0;
  const resultOk = isSkill ? allSkillIds.has(r.result) : allWeaponIds.has(r.result);
  const ingAOk = isSkill ? allSkillIds.has(r.ingredientA) : allWeaponIds.has(r.ingredientA);
  const ingBOk = isSkill ? allSkillIds.has(r.ingredientB) : allWeaponIds.has(r.ingredientB);
  const catOk = r.catalyst === 'catalystFire' || r.catalyst === 'catalystVoid';
  check(`${r.id}: result 存在`, resultOk, `${isSkill ? 'skill' : 'weapon'} '${r.result}' not found`);
  check(`${r.id}: ingredientA 存在`, ingAOk, `'${r.ingredientA}' not found`);
  check(`${r.id}: ingredientB 存在`, ingBOk, `'${r.ingredientB}' not found`);
  check(`${r.id}: catalyst 定义合法`, catOk, `'${r.catalyst}'`);
}

console.log('');
if (failures > 0) {
  console.error(`FAILED: ${failures} check(s) failed`);
  process.exit(1);
}
console.log('ALL PASS — 融合剂链路完整 (商店/掉落/背包/配方)');
