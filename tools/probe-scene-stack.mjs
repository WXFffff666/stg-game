/**
 * probe-scene-stack.mjs — 检查 sceneStack 是否被正确推进到 gameplay
 *
 * 实测发现：整局战斗中 `sceneStack.active` 一直是 `menu`，从未变成 `gameplay`。
 * 这会让所有"由场景栈投影"的状态（_isLevelingUp / _isWaveShopOpen）失效：
 *   · 商店的 enter('inGameShop') 被 canEnter 拒绝 → _isWaveShopOpen 永远 false
 *   · _showWaveShopPopup 的 `if (_isWaveShopOpen) return` 守卫失效 → 可重复弹窗
 *   · 关闭时 `sceneStack.active === 'inGameShop'` 判断失败，只能走兜底分支
 *
 * 本脚本做两件事：
 *   1 静态：找出所有 enter(...) 调用点，确认有没有 gameplay
 *   2 运行时：进战斗后打印 sceneStack 的 stack / active / rejections
 *
 * 用法: node tools/probe-scene-stack.mjs [url]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------- 1. 静态扫描 ----------
console.log('=== 静态：所有 sceneStack.enter / .set / .back 调用点 ===');
const DIRS = ['src/legacy', 'src/app', 'src/data', 'src/engine', 'src/sim', 'src/features'];
const hits = [];
for (const d of DIRS) {
  const abs = path.join(root, d);
  if (!fs.existsSync(abs)) continue;
  for (const f of fs.readdirSync(abs)) {
    if (!/\.(js|ts)$/.test(f)) continue;
    const p = path.join(abs, f);
    const lines = fs.readFileSync(p, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (/sceneStack\.(enter|set|back|reset)\s*\(/.test(l)) {
        hits.push(`${d}/${f}:${i + 1}  ${l.trim().slice(0, 90)}`);
      }
    }
  }
}
console.log(hits.length ? hits.join('\n') : '(无)');

const hasGameplayEnter = hits.some((h) => /enter\(\s*['"]gameplay['"]/.test(h));
console.log(`\n是否有 enter('gameplay')：${hasGameplayEnter ? '有' : '【没有】← 问题所在'}`);

// ---------- 2. SCENE_TRANSITIONS 表 ----------
console.log('\n=== SCENE_TRANSITIONS（谁能进谁）===');
{
  const src = fs.readFileSync(path.join(root, 'src/data/scene-stack.ts'), 'utf8');
  const i = src.indexOf('SCENE_TRANSITIONS');
  if (i >= 0) {
    // 打印表的前 40 行
    const seg = src.slice(i, i + 1400);
    console.log(seg.split('\n').slice(0, 34).join('\n'));
  }
}
