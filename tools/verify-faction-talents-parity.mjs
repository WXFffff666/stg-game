/**
 * verify-faction-talents-parity.mjs — 流派天赋树的零漂移门禁
 *
 * 这份数据有 3600+ 行、约 100 个分支、上千个天赋节点，是项目里最大的
 * 纯数据块。手抄必然出错，所以迁移用程序化转换（tools/migrate-faction-talents.mjs）。
 * 但"用脚本转换"本身也需要被验证 —— 脚本可能截断、可能漏掉尾部、可能把
 * 转义写坏。本门禁从 git 历史取原表，与新的 TS 表做**逐节点深比对**。
 *
 * 比对维度：
 *   1. 流派集合一致
 *   2. 每个流派的分支集合一致
 *   3. 每个分支的 id / name / icon / color 一致
 *   4. 层级数一致，且每层的节点数一致
 *   5. 每个节点的 id / name / description / icon 一致
 *   6. 每个节点的 effect 深相等（含 multi 数组的顺序与内容）
 *   7. 节点总数为正（防"全空但结构一致"的假通过）
 *
 * 用法: node tools/verify-faction-talents-parity.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { compareTables, loadLegacyGlobal, loadTsExport, REPO_ROOT } from './lib/data-parity.mjs';

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

// ---- 旧表（git 历史）----
const legacy = loadLegacyGlobal({
  gitPath: 'src/legacy/faction-talents.js',
  globalName: 'FactionTalents',
});
if (!legacy) {
  fail('无法从 git 历史取到迁移前的 legacy 天赋表');
}
// legacy 导出的是 { getBranches }，需要展开成表
let legacyTable = null;
if (legacy && legacy.value && typeof legacy.value.getBranches === 'function') {
  // 用 alpha 已知的流派 id 逐个探；更稳的做法是从源码里取键，
  // 这里直接在 VM 里重跑一次拿到原始 FACTION_TALENT_DATA
  const { loadLegacyGlobal: reload } = await import('./lib/data-parity.mjs');
  const raw = reload({
    gitPath: 'src/legacy/faction-talents.js',
    globalName: 'FACTION_TALENT_DATA',
  });
  if (raw && raw.value) {
    legacyTable = raw.value;
    ok(`取到 legacy 天赋表（来源：${raw.from}，${Object.keys(legacyTable).length} 个流派）`);
  } else {
    fail('legacy 文件中未暴露 FACTION_TALENT_DATA');
  }
}

// ---- 新表（真实 tsc 转译）----
const newTable = loadTsExport({
  tsPath: 'src/data/faction-talents.ts',
  exportName: 'FACTION_TALENT_DATA',
});
const FactionTalents = loadTsExport({
  tsPath: 'src/data/faction-talents.ts',
  exportName: 'FactionTalents',
});
assert(!!newTable, '新表已导出 FACTION_TALENT_DATA');
assert(!!FactionTalents && typeof FactionTalents.getBranches === 'function',
  'FactionTalents.getBranches 访问面已导出');

// ---- 逐节点深比对 ----
if (legacyTable && newTable) {
  const diffs = [];

  const legacyFactions = Object.keys(legacyTable).sort();
  const newFactions = Object.keys(newTable).sort();
  if (legacyFactions.join(',') !== newFactions.join(',')) {
    const missing = legacyFactions.filter((k) => !(k in newTable));
    const extra = newFactions.filter((k) => !(k in legacyTable));
    if (missing.length) diffs.push(`缺流派: ${missing.join(',')}`);
    if (extra.length) diffs.push(`多流派: ${extra.join(',')}`);
  } else {
    ok(`流派集合一致（${legacyFactions.length} 个）`);
  }

  let branchCount = 0;
  let layerCount = 0;
  let nodeCount = 0;

  for (const fid of legacyFactions) {
    const lb = legacyTable[fid] || {};
    const nb = newTable[fid] || {};
    const lKeys = Object.keys(lb).sort();
    const nKeys = Object.keys(nb).sort();
    if (lKeys.join(',') !== nKeys.join(',')) {
      diffs.push(`${fid}: 分支集合不同 legacy[${lKeys.join(',')}] vs new[${nKeys.join(',')}]`);
      continue;
    }
    for (const bkey of lKeys) {
      branchCount++;
      const L = lb[bkey];
      const N = nb[bkey];
      for (const f of ['id', 'name', 'icon', 'color']) {
        if (L[f] !== N[f]) diffs.push(`${fid}.${bkey}.${f}: ${L[f]} vs ${N[f]}`);
      }
      const lLayers = L.layers || [];
      const nLayers = N.layers || [];
      if (lLayers.length !== nLayers.length) {
        diffs.push(`${fid}.${bkey}: 层级数 ${lLayers.length} vs ${nLayers.length}`);
        continue;
      }
      for (let i = 0; i < lLayers.length; i++) {
        layerCount++;
        const lNodes = lLayers[i] || [];
        const nNodes = nLayers[i] || [];
        if (lNodes.length !== nNodes.length) {
          diffs.push(`${fid}.${bkey}.layer${i}: 节点数 ${lNodes.length} vs ${nNodes.length}`);
          continue;
        }
        for (let j = 0; j < lNodes.length; j++) {
          nodeCount++;
          const ln = lNodes[j];
          const nn = nNodes[j];
          for (const f of ['id', 'name', 'description', 'icon']) {
            if (ln[f] !== nn[f]) diffs.push(`${fid}.${bkey}.L${i}.${ln.id}.${f}: ${ln[f]} vs ${nn[f]}`);
          }
          // effect 深相等（含 multi 的顺序）
          const le = JSON.stringify(ln.effect);
          const ne = JSON.stringify(nn.effect);
          if (le !== ne) diffs.push(`${fid}.${bkey}.L${i}.${ln.id}.effect: ${le} vs ${ne}`);
        }
      }
    }
  }

  if (diffs.length) {
    for (const d of diffs.slice(0, 25)) fail('天赋漂移 ' + d);
    if (diffs.length > 25) fail(`…共 ${diffs.length} 处漂移`);
  } else {
    ok(`逐节点深比对零漂移：${branchCount} 分支 / ${layerCount} 层级 / ${nodeCount} 节点`);
  }

  // 防"全空但结构一致"的假通过
  assert(nodeCount > 500, `节点总数合理（${nodeCount} > 500，排除空壳假通过）`);

  // getBranches 行为
  const anyFaction = legacyFactions[0];
  const viaApi = FactionTalents.getBranches(anyFaction);
  assert(viaApi && Object.keys(viaApi).length === Object.keys(newTable[anyFaction]).length,
    `getBranches('${anyFaction}') 返回完整分支`);
  assert(FactionTalents.getBranches('__nope__') === null, 'getBranches 对未知流派返回 null');

  // multi 修正结构抽样（这类嵌套最容易在转换中被写坏）
  let multiCount = 0;
  for (const fid of newFactions) {
    for (const b of Object.values(newTable[fid])) {
      for (const layer of (b.layers || [])) {
        for (const node of layer) {
          if (node.effect && Array.isArray(node.effect.multi)) multiCount++;
        }
      }
    }
  }
  assert(multiCount > 0, `multi 组合修正被保留（${multiCount} 个节点）`);
}

// ---- 接线 ----
{
  const skillsSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/legacy/skills.js'), 'utf8');
  assert(/window\.FactionTalents/.test(skillsSrc),
    'skills.js 仍通过 window.FactionTalents 访问（接线契约未变）');
  assert(!fs.existsSync(path.join(REPO_ROOT, 'src/legacy/faction-talents.js')),
    '旧文件已删除（双份实现会发散）');
}

if (errors) {
  console.error(`\n${errors} faction-talents parity assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nFaction talents parity verification passed');
