/**
 * Verify the 一次性道具 (one-shot active item) system chain.
 * Run: node tools/verify-active-items.mjs
 *
 * TDD 阶段:本脚本是 RED 门禁。当前代码尚无 ACTIVE_ITEMS 系统,
 * 运行应 exit 1(红)。待 T1.2(config+items)/T1.3(ActiveItemManager+
 * main.js keydown+index.html HUD)/T1.4(verify 挂链)实现后转绿。
 *
 * Checks:
 *  1. GAME_CONFIG.ACTIVE_ITEMS 存在且 >= 12 个;每项含
 *     { id, name, icon, effect, cooldownMs, desc };name/desc 全中文
 *     (无 Latin 字母);effect 来自合法集合;cooldownMs 在 20000-30000。
 *  2. window.ActiveItemManager 存在且有 equip / use / isOnCooldown 方法。
 *  3. 每个 effect 值在 items.js 或 ActiveItemManager 实现处有分发 case。
 *  4. main.js keydown 注册 Q/E(或 7/8/9)道具槽快捷键。
 *  5. index.html 存在道具栏 HUD 容器(id 形如 hud-item-slot)。
 *  6. package.json verify 链包含 verify-active-items(此项 T1.4 才绿;
 *     脚本现可先断言该脚本自身存在)。
 */
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadGameConfig } from './load-game-config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log('OK: ' + name);
  } else {
    failures++;
    console.error('FAIL: ' + name + (detail ? ' — ' + detail : ''));
  }
}

/** 读取 ROOT 下相对路径文件,缺失返回 null(不抛异常)。 */
function readSrc(rel) {
  try {
    return readFileSync(path.join(ROOT, rel), 'utf8');
  } catch {
    return null;
  }
}

/** 一次性道具 effect 的合法取值集合。 */
const VALID_EFFECTS = new Set([
  'heal', 'shield', 'invincible', 'slowField', 'damageUp', 'speedUp',
  'fireRateUp', 'xpBoost', 'scoreBoost', 'critBoost', 'magnet',
  'smartBomb', 'timeSlow', 'summon', 'revive', 'cleanse',
]);

// ---- Load GAME_CONFIG from legacy config.js (plain script, no imports) ----
// config 已迁到 src/data/game-config.ts（TS），vm 无法直接执行 `export` 语法。
// 用共享加载器转译后求值（tools/load-game-config.mjs）。
const GAME_CONFIG = loadGameConfig();
if (!GAME_CONFIG) {
  console.error('FATAL: could not load GAME_CONFIG from config.js');
  process.exit(1);
}

const itemsSrc = readSrc('src/engine/items.ts') || '';
const mainSrc = readSrc('src/legacy/main.js') || '';
const htmlSrc = readSrc('index.html') || '';

// ---- 找到定义 ActiveItemManager 的实现文件(若存在) ----
let aiSrc = '';
for (const rel of ['src/legacy/active-items.js', 'src/engine/items.ts']) {
  const s = readSrc(rel);
  if (s !== null && /ActiveItemManager/.test(s)) {
    aiSrc = s;
    break;
  }
}

console.log('== 1. ACTIVE_ITEMS 数据 (config.js) ==');
const active = GAME_CONFIG.ACTIVE_ITEMS;
check('GAME_CONFIG.ACTIVE_ITEMS 存在', Array.isArray(active));
const list = Array.isArray(active) ? active : [];
check('ACTIVE_ITEMS 数量 >= 12', list.length >= 12, 'found ' + list.length);

/** 是否含 Latin 字母(A-Za-z)。 */
function hasLatin(s) {
  return /[A-Za-z]/.test(s || '');
}

const ids = new Set();
let dupId = '';
for (const it of list) {
  if (!it || typeof it !== 'object') continue;
  if (ids.has(it.id)) dupId = it.id;
  ids.add(it.id);
  check(`[${it.id}] 字段齐全 {id,name,icon,effect,cooldownMs,desc}`,
    it.id && it.name && it.icon && it.effect && typeof it.cooldownMs === 'number' && it.desc,
    JSON.stringify(it));
  if (it.name) check(`[${it.id}] name 全中文`, !hasLatin(it.name), 'contains Latin letters: ' + it.name);
  if (it.desc) check(`[${it.id}] desc 全中文`, !hasLatin(it.desc), 'contains Latin letters: ' + it.desc);
  check(`[${it.id}] effect 合法`, VALID_EFFECTS.has(it.effect), 'invalid effect: ' + it.effect);
  check(`[${it.id}] cooldownMs 在 20000-30000`, typeof it.cooldownMs === 'number' && it.cooldownMs >= 20000 && it.cooldownMs <= 30000,
    'cooldownMs=' + it.cooldownMs);
}
check('item id 无重复', dupId === '', dupId || 'ok');

console.log('== 2. 运行时 API (ActiveItemManager) ==');
check('ActiveItemManager 存在',
  // 迁移后的写法：export const ActiveItemManager: any = function (...)
  // 原写法：window.ActiveItemManager = ... 或 ActiveItemManager = function/class
  /window\.ActiveItemManager\s*=/.test(aiSrc || cfgSrc + itemsSrc + mainSrc)
  || /ActiveItemManager\s*=\s*(function|class|\{)/.test(aiSrc || cfgSrc + itemsSrc + mainSrc)
  || /export\s+const\s+ActiveItemManager\b/.test(aiSrc));
const aiDefined = aiSrc !== '' && /ActiveItemManager/.test(aiSrc);
check('ActiveItemManager 有 equip 方法', aiDefined && /\bequip\s*\(/.test(aiSrc));
check('ActiveItemManager 有 use 方法', aiDefined && /\buse\s*\(/.test(aiSrc));
check('ActiveItemManager 有 isOnCooldown 方法', aiDefined && /\bisOnCooldown\s*\(/.test(aiSrc));

console.log('== 3. effect 分发 (items.js / ActiveItemManager) ==');
const dispatchSrc = itemsSrc + '\n' + aiSrc;
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
for (const it of list) {
  const e = it && it.effect;
  check(`effect '${e}' 有分发 case`,
    typeof e === 'string' && new RegExp('case\\s*[\'"]' + escapeRegExp(e) + '[\'"]\\s*:').test(dispatchSrc),
    'no case for ' + e);
}

console.log('== 4. 快捷键 (main.js keydown) ==');
const qeOk = /e\.key\s*===\s*['"]q['"]/i.test(mainSrc) && /e\.key\s*===\s*['"]e['"]/i.test(mainSrc);
const numOk = /e\.key\s*===\s*['"]7['"]/.test(mainSrc) || /e\.key\s*===\s*['"]8['"]/.test(mainSrc) || /e\.key\s*===\s*['"]9['"]/.test(mainSrc);
check('main.js keydown 注册 Q/E 道具槽快捷键', qeOk, 'missing Q/E handlers');
check('main.js keydown 注册 7/8/9 道具槽快捷键', numOk, 'missing 7/8/9 handlers');
check('keydown 中调用 ActiveItemManager', /ActiveItemManager/.test(mainSrc), 'no ActiveItemManager reference');

console.log('== 5. HUD 容器 (index.html) ==');
const hudOk = /id\s*=\s*['"][^'"]*(?:hud-item-slot|active-item-slot|active-item-bar|item-slot-bar)[^'"]*['"]/.test(htmlSrc)
  || /\bhud-item-slot\b/.test(htmlSrc)
  || /\bactive-item-bar\b/.test(htmlSrc);
check('index.html 存在道具栏 HUD 容器', hudOk, 'no hud-item-slot / active-item-bar id found');

console.log('== 6. verify 挂链 (package.json) ==');
const pkgSrc = readSrc('package.json');
let pkg = null;
if (pkgSrc !== null) {
  try { pkg = JSON.parse(pkgSrc); } catch { pkg = null; }
}
const verifyCmd = (pkg && pkg.scripts && pkg.scripts.verify) || '';
check('tools/verify-active-items.mjs 自身存在', existsSync(path.join(ROOT, 'tools', 'verify-active-items.mjs')));
check('package.json verify 链包含 verify-active-items', verifyCmd.includes('verify-active-items.mjs'), 'missing from verify chain');

console.log('');
if (failures > 0) {
  console.error(`FAILED: ${failures} check(s) failed — ACTIVE_ITEMS 系统尚未实现 (RED, 待 T1.2/T1.3 实现)`);
  process.exit(1);
}
console.log('ALL PASS — 一次性道具系统链路完整');
