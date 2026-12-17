import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildSync } from 'esbuild';

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1. Runtime test previewItemSynergies in synergy.ts
const bundled = buildSync({
  entryPoints: [path.join(root, 'src/data/synergy.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  write: false,
});
const mod = { exports: {} };
vm.runInNewContext(bundled.outputFiles[0].text, { module: mod, exports: mod.exports });
const { computeSynergies, previewItemSynergies } = mod.exports;

assert.equal(typeof previewItemSynergies, 'function', 'synergy.ts 应导出 previewItemSynergies');
const snap1 = computeSynergies({ skillIds: ['cryoNova'], weaponIds: [], factionId: 'laser' });
const tags1 = previewItemSynergies('frostSpike', snap1);
assert.ok(tags1.length >= 1, '冰霜技能应匹配极寒共振');
assert.equal(tags1[0].id, 'frost_pulse');
assert.equal(tags1[0].currentCount, 1);
assert.equal(tags1[0].nextCount, 2);
assert.equal(tags1[0].willUnlockTier, 1, '1/2 再拿 1 件应预告激活 I 阶');

const snap3 = computeSynergies({ skillIds: ['cryoNova', 'frostSpike', 'glacialWall'], weaponIds: [], factionId: 'laser' });
const tags3 = previewItemSynergies('blizzardCore', snap3);
assert.equal(tags3[0].willUnlockTier, 2, '3/4 再拿 1 件应预告激活 II 阶');

// 2. Bootstrap exposes previewItemSynergies
const bootSrc = read('src/engine/bootstrap.ts');
assert.ok(bootSrc.includes('previewItemSynergies'), 'bootstrap.ts 应将 previewItemSynergies 挂载到 SynergySystem');

// 3. UI level-up card polish, XSS-safe _formatRichDesc, listener cleanup, 1..N hotkey
const uiSrc = read('src/legacy/ui.js');
assert.ok(uiSrc.includes('_formatRichDesc(rawText)'), 'ui.js 应提供 _formatRichDesc 数值高亮方法');
assert.ok(uiSrc.includes('synergy-pill-row') && uiSrc.includes('will-unlock'), '升级选卡应渲染战术羁绊预览徽章');
assert.ok(uiSrc.includes('if (this._levelUpKeyHandler)'), 'showLevelUp 应先清理旧的键盘监听防止泄漏');
assert.ok(uiSrc.includes('var maxKey = String(Math.min(9, choices.length))'), '升级选卡应支持 1~N 快捷键选择');

// 4. Item hotkey 7 -> Slot 2 fix + shop rich desc / synergy preview
const mainSrc = read('src/legacy/main.js');
assert.ok(mainSrc.includes("_useActiveItemSlot(e.key === '7' ? 2"), '快捷键 7 应触发道具槽 2 以与 HUD 徽章一致');
assert.ok(mainSrc.includes('window._formatRichDesc'), '商店卡片应接入数值高亮');
assert.ok(mainSrc.includes('previewItemSynergies'), '商店武器卡片应展示羁绊共鸣预览');

console.log('OK: v3.8 synergy preview, stat highlight, hotkey 7 fix & level-up UX verified');
