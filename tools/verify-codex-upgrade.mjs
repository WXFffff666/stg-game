/**
 * verify-codex-upgrade.mjs — 已 TS 化模块的行为回归
 *
 * 锁住 src/data/codex.ts 与 src/data/upgrade-track.ts 的行为契约。
 * 这两个模块是本轮双轨拆除的首批迁移对象（原 src/legacy/codex.js、
 * src/legacy/upgrade-track.js），迁移的唯一合法性前提是**行为不变**，
 * 所以这里不测实现细节，只测对外可观察的行为。
 *
 * CodexProgress 契约:
 *   1. 首次 discover 返回 true，重复返回 false
 *   2. 分类互不干扰
 *   3. localStorage 缺失 / 内容损坏 → 回落空对象，不抛
 *   4. 首次发现才 toast，重复发现不打扰
 *   5. 名字优先取 GAME_CONFIG，缺失回落 id
 *   6. discoveredAt 来自注入时钟
 *
 * UpgradeTrack 契约:
 *   1. getLevel 初始 0，increment 逐级 +1
 *   2. 只在 3/5/8 触发里程碑
 *   3. 武器里程碑写入 weaponSlots.milestoneBonuses（配置驱动）
 *   4. 显示名优先取 GAME_CONFIG（武器/技能），否则回落 id
 *   5. isFusionReady / getFusionReadyPairs 依赖 requiredLevel 与融合核心数
 *   6. reset 清空全部轨道
 *
 * 用法: node tools/verify-codex-upgrade.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

// ---- 用真实 TS 编译器转译 + 迷你 CommonJS，装载 src/data/*.ts ----
function loadTsModule(relPath, windowObj) {
  const src = fs.readFileSync(path.join(root, relPath), 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: path.basename(relPath),
  }).outputText;
  const mod = { exports: {} };
  const require = (id) => {
    if (/legacy-bridge/.test(id)) return loadTsModule('src/data/legacy-bridge.ts', windowObj);
    throw new Error('unexpected require: ' + id);
  };
  const fn = new Function('module', 'exports', 'require', 'window', 'localStorage', 'Date',
    js + '\n;return module.exports;');
  const out = fn.call(windowObj, mod, mod.exports, require, windowObj, windowObj.localStorage, Date);
  return out || mod.exports;
}

function makeWindow(overrides = {}) {
  const w = { ...overrides };
  w.window = w;
  return w;
}

const GAME_CONFIG = {
  WEAPONS: {
    iceShard: { name: '冰晶' },
    plainWeapon: {},
  },
  SKILLS: [{ id: 'atk_up_1', name: '攻击强化 I' }],
  FACTIONS: { crystal: { name: '晶能流' } },
  WEAPON_UPGRADE: {
    milestoneBonuses: {
      3: { type: 'bulletCount', value: 1 },
      5: { type: 'specialMult', value: 1.5 },
      8: { type: 'ultimate', value: 1 },
    },
  },
  FUSION_RECIPES: {
    requiredLevel: 5,
    weapons: [{ ingredientA: 'iceShard', ingredientB: 'plainWeapon' }],
  },
};

// ---- 内存 localStorage ----
function memStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    _store: store,
  };
}

// ====================================================================
//  CodexProgress
// ====================================================================
{
  const toasts = [];
  const storage = memStorage();
  const w = makeWindow({
    GAME_CONFIG,
    ui: { showToast: (m, d) => toasts.push({ m, d }) },
    localStorage: storage,
  });
  const { codex, CodexProgress } = loadTsModule('src/data/codex.ts', w);

  assert(typeof CodexProgress === 'function', 'CodexProgress 类已导出');
  assert(!!codex, 'codex 单例已导出');

  const cx = new CodexProgress({
    storage,
    config: GAME_CONFIG,
    toast: (m, d) => toasts.push({ m, d }),
    now: () => 1234567,
  });

  // 1. 首次/重复
  assert(cx.discover('enemies', 'e1', '小兵') === true, '首次 discover 返回 true');
  assert(cx.discover('enemies', 'e1', '小兵') === false, '重复 discover 返回 false');
  assert(cx.isDiscovered('enemies', 'e1') === true, 'isDiscovered 命中');
  assert(cx.isDiscovered('enemies', 'nope') === false, 'isDiscovered 未命中');

  // 2. 分类互不干扰
  cx.discover('weapons', 'w1', '武器1');
  assert(cx.isDiscovered('enemies', 'w1') === false, '同名 id 在不同分类互不干扰');

  // 3. discoveredAt 来自注入时钟
  const d = cx.getDiscoveries();
  assert(d.enemies.e1.discoveredAt === 1234567, 'discoveredAt 使用注入时钟');

  // 4. 存储损坏回落空
  storage.setItem('stg_codex_discoveries', '{not json');
  assert(Object.keys(cx.getDiscoveries()).length === 0, '存储内容损坏 → 回落空对象且不抛');
  storage.setItem('stg_codex_discoveries', '[1,2,3]');
  assert(Object.keys(cx.getDiscoveries()).length === 0, '存储是数组 → 回落空对象');

  // 5. 存储不可用
  const noStore = new CodexProgress({ storage: null, config: GAME_CONFIG, toast: () => {} });
  assert(noStore.discover('enemies', 'x', 'x') === true, '无存储时 discover 仍返回 true（不崩）');
  assert(noStore.isDiscovered('enemies', 'x') === false, '无存储时读回为空（不持久化）');

  // 6. toast 只在首次
  toasts.length = 0;
  const cx2 = new CodexProgress({ storage: memStorage(), config: GAME_CONFIG, toast: (m) => toasts.push({ m }) });
  cx2.discoverEnemy('e2', '精英');
  cx2.discoverEnemy('e2', '精英');
  assert(toasts.length === 1, `重复发现只 toast 一次（got ${toasts.length}）`);
  assert(/图鉴解锁/.test(toasts[0].m), 'toast 文案含「图鉴解锁」');

  // 7. 名字解析
  const cx3 = new CodexProgress({ storage: memStorage(), config: GAME_CONFIG, toast: () => {} });
  cx3.discoverWeapon('iceShard');
  assert(cx3.getDiscoveries().weapons.iceShard.name === '冰晶', '武器名取自 GAME_CONFIG');
  cx3.discoverWeapon('plainWeapon');
  assert(cx3.getDiscoveries().weapons.plainWeapon.name === 'plainWeapon', '缺 name 时回落 id');
  cx3.discoverSkill('atk_up_1');
  assert(cx3.getDiscoveries().skills.atk_up_1.name === '攻击强化 I', '技能名取自 GAME_CONFIG');
  cx3.discoverFaction('crystal');
  assert(cx3.getDiscoveries().factions.crystal.name === '晶能流', '流派名取自 GAME_CONFIG');
  cx3.discoverBoss('boss_x');
  assert(cx3.getDiscoveries().bosses.boss_x.name === 'boss_x', 'Boss 缺名时回落 id');

  // 8. counts
  const counts = cx3.counts();
  assert(counts.weapons === 2 && counts.skills === 1 && counts.factions === 1 && counts.bosses === 1,
    `counts 正确 (${JSON.stringify(counts)})`);

  // 9. 空 id 被拒绝
  assert(cx3.discover('enemies', '', '空') === false, '空 id 被拒绝');
}

// ====================================================================
//  UpgradeTrack
// ====================================================================
{
  const toasts = [];
  const events = [];
  const slots = [{ weaponId: 'iceShard' }];
  const w = makeWindow({
    GAME_CONFIG,
    ui: { showToast: (m) => toasts.push(m) },
    eventBus: { emit: (n, p) => events.push({ n, p }) },
    weaponManager: { weaponSlots: slots },
    _fusionCores: 0,
  });
  const { UpgradeTrack } = loadTsModule('src/data/upgrade-track.ts', w);

  assert(!!UpgradeTrack, 'UpgradeTrack 已导出');
  UpgradeTrack.reset();

  // 1. 初始 0，increment 逐级
  assert(UpgradeTrack.getLevel('weapons', 'iceShard') === 0, '初始等级 0');
  assert(UpgradeTrack.increment('weapons', 'iceShard') === 1, 'increment 返回 1');
  assert(UpgradeTrack.increment('weapons', 'iceShard') === 2, 'increment 返回 2');
  assert(UpgradeTrack.getLevel('weapons', 'iceShard') === 2, 'getLevel 读回 2');

  // 2. 里程碑只在 3/5/8
  toasts.length = 0;
  events.length = 0;
  UpgradeTrack.increment('weapons', 'iceShard'); // → 3
  assert(toasts.length === 1, `Lv3 触发一次 toast（got ${toasts.length}）`);
  assert(toasts[0].includes('冰晶'), 'toast 用真实武器名（冰晶）');
  assert(!toasts[0].includes('iceShard'), 'toast 不出现原始 id');
  assert(toasts[0].includes('弹数+1'), 'Lv3 加成文案为「弹数+1」');
  assert(events.length === 1 && events[0].n === 'upgradeMilestone', 'emit upgradeMilestone 事件');

  toasts.length = 0;
  UpgradeTrack.increment('weapons', 'iceShard'); // → 4，非里程碑
  assert(toasts.length === 0, 'Lv4 不触发 toast');

  UpgradeTrack.increment('weapons', 'iceShard'); // → 5
  assert(toasts.length === 1 && toasts[0].includes('特殊属性×1.5'), 'Lv5 加成文案为「特殊属性×1.5」');

  // 3. 加成写入 weaponSlots
  assert(slots[0].milestoneBonuses && slots[0].milestoneBonuses.bulletCount === 1,
    'Lv3 加成写入 weaponSlots.milestoneBonuses');
  assert(slots[0].milestoneBonuses.specialMult === 1.5, 'Lv5 加成写入 weaponSlots');

  UpgradeTrack.increment('weapons', 'iceShard'); // 6
  UpgradeTrack.increment('weapons', 'iceShard'); // 7
  toasts.length = 0;
  UpgradeTrack.increment('weapons', 'iceShard'); // 8
  assert(toasts.length === 1 && toasts[0].includes('解锁终极清屏'), 'Lv8 加成文案为「解锁终极清屏」');

  // 4. 技能名解析
  toasts.length = 0;
  const skId = GAME_CONFIG.SKILLS[0].id;
  for (let i = 0; i < 3; i++) UpgradeTrack.increment('skills', skId);
  assert(toasts.length === 1 && toasts[0].includes('攻击强化 I'), '技能里程碑用真实技能名');

  // 5. 流派标签
  toasts.length = 0;
  for (let i = 0; i < 3; i++) UpgradeTrack.increment('factions', 'chaos');
  assert(toasts.length === 1 && toasts[0].includes('流派'), '流派里程碑标注「流派」');
  assert(toasts[0].includes('chaos'), '流派无配置时回落 id');

  // 6. 融合就绪
  UpgradeTrack.reset();
  assert(UpgradeTrack.isFusionReady('iceShard') === false, '未达等级时 isFusionReady false');
  for (let i = 0; i < 5; i++) {
    UpgradeTrack.increment('weapons', 'iceShard');
    UpgradeTrack.increment('weapons', 'plainWeapon');
  }
  assert(UpgradeTrack.isFusionReady('iceShard') === true, '达到 requiredLevel 后 isFusionReady true');
  assert(UpgradeTrack.getFusionReadyPairs().length === 0, '融合核心为 0 时无可融合对');
  w._fusionCores = 2;
  assert(UpgradeTrack.getFusionReadyPairs().length === 1, '有融合核心且材料达标时返回 1 对');

  // 7. reset 清空
  UpgradeTrack.reset();
  assert(UpgradeTrack.getLevel('weapons', 'iceShard') === 0, 'reset 后等级归零');

  // 8. snapshot 只读快照
  UpgradeTrack.increment('weapons', 'iceShard');
  const snap = UpgradeTrack.snapshot();
  assert(snap.weapons.iceShard === 1 && Object.keys(snap.skills).length === 0, 'snapshot 结构正确');
}

if (errors) {
  console.error(`\n${errors} codex/upgrade-track assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nCodex + UpgradeTrack verification passed');
