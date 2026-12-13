/**
 * probe-vm-config.mjs — 验证 vm 沙箱里 config 的全局可见性
 *
 * 沙箱型门禁（verify-enemy-art 等）需要 config 与 legacy 共存于同一 context，
 * 且 legacy 以**裸标识符**访问 GAME_CONFIG。
 *
 * 本探针验证 exposeConfigGlobally 的做法是否真的有效。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function stripExport(src) {
  return src
    .replace(/^export\s+const\s+/gm, 'const ')
    .replace(/^export\s+function\s+/gm, 'function ')
    .replace(/^export\s+\{[^}]*\};?\s*$/gm, '')
    .replace(/\(([^()]*?):\s*[A-Za-z_$][\w$<>[\]|\s.]*\)/g, (m, inner) =>
      '(' + inner.replace(/:\s*[A-Za-z_$][\w$<>[\]|\s.]*/g, '').replace(/\?/g, '') + ')')
    .replace(/(\b(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*[A-Za-z_$][\w$<>[\]|\s.]*(\s*=)/g, '$1$2')
    .replace(/:\s*(?:any|number|string|boolean|void|unknown|never)\b/g, '');
}

const cfgSrc = stripExport(read('src/data/game-config.ts'));

console.log('=== 方案 A：const + this 挂载 ===');
{
  const ctx = vm.createContext({ console });
  try {
    vm.runInContext(cfgSrc + '\n;this.GAME_CONFIG = GAME_CONFIG;', ctx, { filename: 'config.js' });
    console.log('  context.GAME_CONFIG:', typeof ctx.GAME_CONFIG,
      ctx.GAME_CONFIG ? Object.keys(ctx.GAME_CONFIG).length + ' keys' : '');
    // 裸标识符访问（模拟 legacy）
    const r = vm.runInContext('typeof GAME_CONFIG === "undefined" ? "UNDEF" : "OK"', ctx);
    console.log('  裸标识符访问:', r);
  } catch (e) {
    console.log('  ERR:', e.message);
  }
}

console.log('\n=== 方案 B：var（会挂到 context 全局） ===');
{
  const ctx = vm.createContext({ console });
  try {
    const asVar = cfgSrc.replace(/^const GAME_CONFIG = /m, 'var GAME_CONFIG = ');
    vm.runInContext(asVar, ctx, { filename: 'config.js' });
    console.log('  context.GAME_CONFIG:', typeof ctx.GAME_CONFIG,
      ctx.GAME_CONFIG ? Object.keys(ctx.GAME_CONFIG).length + ' keys' : '');
    const r = vm.runInContext('typeof GAME_CONFIG === "undefined" ? "UNDEF" : "OK"', ctx);
    console.log('  裸标识符访问:', r);
  } catch (e) {
    console.log('  ERR:', e.message);
  }
}

console.log('\n=== 方案 B + 装载 legacy（模拟真实门禁） ===');
{
  const ctx = vm.createContext({ console, window: undefined, Math, Object, Array, JSON, Date });
  try {
    const asVar = cfgSrc.replace(/^const GAME_CONFIG = /m, 'var GAME_CONFIG = ');
    vm.runInContext(asVar, ctx, { filename: 'config.js' });
    const enemies = read('src/legacy/enemies.js')
      .replace(/\/\/ @config-shim[\s\S]*?var GAME_CONFIG = \(typeof window[^\n]*\n/, '');
    vm.runInContext(enemies, ctx, { filename: 'enemies.js' });
    console.log('  enemies.js 装载: OK');
    console.log('  Enemy 类型:', vm.runInContext('typeof Enemy', ctx));
    console.log('  GAME_CONFIG.ENEMIES 条目:', vm.runInContext('GAME_CONFIG.ENEMIES ? Object.keys(GAME_CONFIG.ENEMIES).length : 0', ctx));
  } catch (e) {
    console.log('  ERR:', e.message);
    console.log('  stack:', String(e.stack).split('\n').slice(0, 4).join('\n'));
  }
}
