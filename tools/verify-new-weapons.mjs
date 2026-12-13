/**
 * W3-30 新武器校验 — 20 把新武器
 * 断言:
 *   1. 恰好 20 把新武器
 *   2. id 全局唯一(不与 config.js / weapons.js / mass-content-ext 冲突)
 *   3. 名称唯一、description 非模板("扩展武器 #N" 等)
 *   4. pattern 在 weapons.js _fireWeapon 有 case
 *   5. 每个新武器 id/name/pattern 均合法
 * Usage: node tools/verify-new-weapons.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

const contentExt = fs.readFileSync(path.join(root, 'src/engine/content-ext.ts'), 'utf8');

// ---- 提取 W3-30 标记后的新武器块 ----
const marker = '---- W3-30: 20 把新武器';
const markerIdx = contentExt.indexOf(marker);
if (markerIdx < 0) fail('content-ext.ts 缺少 W3-30 标记');
const blockStart = contentExt.indexOf('\n', markerIdx) + 1;
if (blockStart < 0) fail('无法定位 W3-30 新武器块起始');
const blockEnd = contentExt.indexOf('});', blockStart);
if (blockEnd < 0) fail('无法定位 W3-30 新武器块结束');
const block = contentExt.slice(blockStart, blockEnd).replace(/\r\n/g, '\n');

// ---- 解析块内武器对象 ----
function parseWeaponObjects(src) {
  const objs = [];
  const re = /^\s{4}([a-zA-Z0-9_]+):\s*\{([\s\S]*?)\n\s{4}\},?\n/gm;
  let m;
  while ((m = re.exec(src)) !== null) {
    const id = m[1];
    const body = m[2];
    const get = (key) => {
      const km = body.match(new RegExp(`\\b${key}:\\s*'([^']*)'`));
      return km ? km[1] : null;
    };
    const getNum = (key) => {
      const km = body.match(new RegExp(`\\b${key}:\\s*([0-9.]+)`));
      return km ? parseFloat(km[1]) : null;
    };
    objs.push({
      id,
      name: get('name'),
      icon: get('icon'),
      rarity: get('rarity'),
      description: get('description'),
      pattern: get('pattern'),
      fireRate: getNum('fireRate'),
      damage: getNum('damage'),
      bulletSpeed: getNum('bulletSpeed'),
    });
  }
  return objs;
}

const newWeapons = parseWeaponObjects(block);

// ---- 断言 1: 数量 = 20 ----
if (newWeapons.length !== 20) fail(`新武器数量 = ${newWeapons.length}, 期望 20`);
else ok(`新武器数量 = ${newWeapons.length}`);

// ---- 断言 2: 新武器 id 内部唯一 ----
const ids = newWeapons.map((w) => w.id);
if (new Set(ids).size !== ids.length) fail('新武器 id 存在重复');
else ok('新武器 id 内部唯一');

// ---- 断言 2b: id 不与既有武器池冲突 ----
const existingIds = new Set();
// config.js WEAPONS 对象键
const configJs = fs.readFileSync(path.join(root, 'src/data/game-config.ts'), 'utf8');
const wepStart = configJs.indexOf('WEAPONS: {');
const wepEndRel = configJs.indexOf('\n  },\n', wepStart);
const wepBlock = configJs.slice(wepStart, wepEndRel > wepStart ? wepEndRel : wepStart + 40000);
for (const mm of wepBlock.matchAll(/^\s{4}([a-zA-Z0-9_]+):\s*\{/gm)) existingIds.add(mm[1]);
// weapons.js 动态注册的 id: W.xxx = { 以及 id: 'xxx'
for (const mm of weaponsJsOf(root).matchAll(/W\.([a-zA-Z0-9_]+)\s*=/g)) existingIds.add(mm[1]);
for (const mm of weaponsJsOf(root).matchAll(/id:\s*'([^']+)'/g)) existingIds.add(mm[1]);
// mass-content-ext ext_wep_N
for (const mm of fs.readFileSync(path.join(root, 'src/engine/mass-content-ext.ts'), 'utf8').matchAll(/ext_wep_\d+/g)) existingIds.add(mm[0]);
// content-ext 原有武器 id (只取 W3-30 标记之前的)
const contentExtBefore = contentExt.slice(0, markerIdx);
for (const mm of contentExtBefore.matchAll(/id:\s*'([^']+)'/g)) existingIds.add(mm[1]);

const dup = ids.filter((i) => existingIds.has(i));
if (dup.length) fail(`新武器 id 与既有武器池冲突: ${dup.join(', ')}`);
else ok('新武器 id 与既有武器池无冲突');

// ---- 断言 3: 名称唯一 + 非模板 ----
const names = newWeapons.map((w) => w.name);
if (names.some((n) => !n)) fail('存在空名称');
if (new Set(names).size !== names.length) fail('新武器名称重复');
else ok('新武器名称唯一');

const templateRe = /扩展武器|武器 #|NEW_WEAPON|测试|占位|TODO/i;
const tpl = newWeapons.filter((w) => !w.description || templateRe.test(w.description) || w.description.length < 6);
if (tpl.length) fail(`description 为空/模板化: ${tpl.map((w) => `${w.id}(${w.description})`).join(', ')}`);
else ok('description 非模板且长度充足');

// ---- 断言 4: pattern 在 _fireWeapon 有 case ----
const switchCases = new Set([...weaponsJsOf(root).matchAll(/case '([^']+)':/g)].map((m) => m[1]));
const badPatterns = newWeapons.filter((w) => !switchCases.has(w.pattern));
if (badPatterns.length) fail(`pattern 无 _fireWeapon case: ${badPatterns.map((w) => `${w.id}->${w.pattern}`).join(', ')}`);
else ok('全部 pattern 在 _fireWeapon 有对应 case');

// ---- 断言 5: 数值字段齐全 ----
const missingStats = newWeapons.filter((w) => w.fireRate == null || w.damage == null || w.bulletSpeed == null);
if (missingStats.length) fail(`缺少 fireRate/damage/bulletSpeed: ${missingStats.map((w) => w.id).join(', ')}`);
else ok('fireRate/damage/bulletSpeed 齐全');

const rarityOk = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
const badRarity = newWeapons.filter((w) => !rarityOk.includes(w.rarity));
if (badRarity.length) fail(`稀有度非法: ${badRarity.map((w) => `${w.id}->${w.rarity}`).join(', ')}`);
else ok('稀有度合法');

function weaponsJsOf(rootDir) {
  return fs.readFileSync(path.join(rootDir, 'src/legacy/weapons.js'), 'utf8');
}

// ---- 汇总 ----
console.log('\n=== W3-30 新武器清单 ===');
for (const w of newWeapons) {
  console.log(`  ${w.id.padEnd(20)} ${String(w.name).padEnd(10)} ${String(w.rarity).padEnd(10)} ${String(w.pattern).padEnd(16)} ${w.fireRate}/${w.damage}/${w.bulletSpeed}`);
}
console.log(errors ? `\n${errors} error(s)` : '\nW3-30 新武器校验通过');
process.exit(errors ? 1 : 0);
