/**
 * verify-hud-url.mjs — HUD 缓存守卫 + /ulw 重定向静态回归断言(TDD 红阶段)
 *
 * 断言(当前缺陷代码应全部 FAIL/RED):
 *  1. src/legacy/ui.js:
 *     - updateWeaponBar 函数体内 _getFusionGlowSlots 出现次数 ≤ 1
 *       (当前 2 次: 1 次进 cacheKey 构建, 1 次进渲染, 每帧双调浪费);
 *     - updateHUD 武器栏区含缓存守卫字段(_weaponSlotsSig / _fusionSig
 *       或等效"插槽+融合签名"字段; 当前无 → 仅靠 _weaponBarCache
 *       JSON 比较, 每次刷新仍重建全量 cacheKey)。
 *  2. src/main.ts:
 *     - 必须含 '/ulw' 与 location.replace(旧书签/子路径客户端重定向,
 *       当前无 → 旧链接直达子路径无兜底)。
 *
 * 用法: node tools/verify-hud-url.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(root, p), 'utf8'); }
  catch { return ''; }
};

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

// 括号匹配: 从起始 '{' 提取到配对的 '}'
function braceBody(src, start) {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
}
// 方法/函数定义定位: 行首(或缩进)后的 name(...) {
function defStart(src, name) {
  const re = new RegExp('(?:^|\\n)\\s*(?:function\\s+)?' + name + '\\s*\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return -1;
  return m.index + m[0].indexOf('{');
}

// --- 1. ui.js: updateWeaponBar 双调 fusionGlow + updateHUD 无缓存签名 ---
{
  const src = read('src/legacy/ui.js');
  // 1a. updateWeaponBar 内 _getFusionGlowSlots ≤ 1
  const wbStart = defStart(src, 'updateWeaponBar');
  if (wbStart === -1) {
    fail('src/legacy/ui.js 未找到 updateWeaponBar 定义');
  } else {
    const wbBody = braceBody(src, wbStart);
    const fusionCalls = (wbBody.match(/_getFusionGlowSlots\s*\(/g) || []).length;
    if (fusionCalls <= 1) {
      ok(`ui.js updateWeaponBar 内 _getFusionGlowSlots 调用 ${fusionCalls} 次(≤ 1)`);
    } else {
      fail(`ui.js updateWeaponBar 内 _getFusionGlowSlots 调用 ${fusionCalls} 次(应 ≤ 1, 每帧双调浪费)`);
    }
  }
  // 1b. updateHUD 武器栏区缓存守卫(_weaponSlotsSig / _fusionSig 或等效签名)
  const hudStart = defStart(src, 'updateHUD');
  if (hudStart === -1) {
    fail('src/legacy/ui.js 未找到 updateHUD 定义');
  } else {
    const hudBody = braceBody(src, hudStart);
    if (/_(weaponSlotsSig|fusionSig|weaponBarSig|fusionGlowSig)\b/.test(hudBody)) {
      ok('ui.js updateHUD 武器栏区含插槽/融合签名缓存守卫');
    } else {
      fail('ui.js updateHUD: 武器栏区缺少缓存守卫字段(_weaponSlotsSig/_fusionSig 或等效签名, 当前无)');
    }
  }
}

// --- 2. main.ts: /ulw 旧路径客户端重定向 ---
{
  const src = read('src/main.ts');
  if (src.includes("'/ulw'")) {
    ok("src/main.ts 含 '/ulw' 路径处理");
  } else {
    fail("src/main.ts 缺少 '/ulw'(旧书签/子路径无兜底处理)");
  }
  if (/location\.replace\s*\(/.test(src)) {
    ok('src/main.ts 含 location.replace(客户端重定向)');
  } else {
    fail('src/main.ts 缺少 location.replace(旧 /ulw 路径未重定向回根路径)');
  }
}

console.log(errors ? `\n${errors} hud-url verification error(s)` : '\nHud-url verification passed');
process.exit(errors ? 1 : 0);
