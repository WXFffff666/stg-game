/**
 * gate.mjs — 分阶段门禁执行器
 *
 * 为什么需要它：
 *   `npm run verify` 是 39 段串行链（含 verify-new-weapons 共 40 个脚本口径），
 *   全量跑一次要串完所有脚本。重构期每个阶段只关心「本阶段可能打破的契约」，
 *   全量跑既慢又掩盖了"到底是哪条门禁挡住了我"。
 *   本脚本把 verify 脚本按「阶段 → 契约面」分组，只跑该阶段相关的门禁，
 *   并输出结构化结果（供 CI / 人工判断）。
 *
 * 设计约束：
 *   - 不新增依赖，只用 node 内置；
 *   - 不修改任何 verify 脚本的行为，只做调度；
 *   - 默认遇到失败继续跑完（--bail 可提前中止），最后汇总；
 *   - 每个脚本都有独立超时，防止某个脚本挂死拖住整条门禁。
 *
 * 用法：
 *   node tools/gate.mjs --stage P1
 *   node tools/gate.mjs --stage P1,P2          # 多阶段合并
 *   node tools/gate.mjs --list                 # 列出所有阶段与脚本
 *   node tools/gate.mjs --stage P2 --bail      # 首个失败即停
 *   node tools/gate.mjs --stage P2 --json out.json
 *   node tools/gate.mjs --script verify-perf,verify-loop   # 直接点名
 *
 * 退出码：0 = 全绿；1 = 有失败；2 = 参数错误。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------------------
// 阶段 → 门禁映射
//
// 分组原则：每个阶段只跑「本阶段改动的契约面」+「跨阶段的不可破坏底线」。
// 底线（每个阶段都跑）：
//   verify-perf        热路径分配纪律（任何改动都可能引入每帧分配）
//   verify-loop        单一 RAF / GameLoop 契约（黑屏与双循环的第一道防线）
//   verify-render      渲染器与渐变缓存
//   verify-pools       对象池契约
//   verify-lifecycle   实体生命周期契约
// ---------------------------------------------------------------------------
const BASE = ['verify-perf', 'verify-loop', 'verify-render', 'verify-pools', 'verify-lifecycle'];

const STAGES = {
  P0: {
    title: 'P0 基线冻结',
    goal: '把 build/verify/soak/黑屏的当前结果固化为可回滚基线，不改任何 src 代码',
    scripts: [...BASE, 'verify-migration', 'verify-data', 'verify-device'],
    notes: '基线阶段不新增断言；重点是记录退出码与 soak 曲线，作为后续阶段"是否变差"的参照。',
  },
  P1: {
    title: 'P1 数据层收口',
    goal: 'src/data 与 legacy config 保持零差异，类型化数据成为唯一事实来源',
    scripts: ['verify-data', 'verify-migration', 'verify-skills', 'verify-content-new',
      'verify-content-ext', 'verify-fusion', 'verify-i18n', 'verify-catalysts',
      'verify-active-items', 'verify-faction-bullet-mods'],
    notes: 'verify-data 是这一阶段的主门禁（逐字段深比对 legacy 与 src/data）；其余是内容完整性。',
  },
  P2: {
    title: 'P2 核心容器与主循环',
    goal: 'GameLoop/EntityManager/SpatialGrid/ObjectPool 接管，legacy 只做兼容',
    scripts: [...BASE, 'verify-recalc', 'verify-homing', 'verify-nodrops', 'verify-bulletcaps'],
    notes: '黑屏高发阶段：主循环改造必须同时过 verify-blackscreen-cdp。',
  },
  P3: {
    title: 'P3 渲染与视觉零分配',
    goal: '渐变/星图缓存收口，绘制路径无每帧分配',
    scripts: ['verify-render', 'verify-perf', 'verify-enemy-art', 'verify-hazard',
      'verify-blind', 'verify-shop-color'],
    notes: '绘制改动必须过 verify-blackscreen-cdp（像素通道能抓到"绘制抛错被吞"）。',
  },
  P4: {
    title: 'P4 实体与碰撞',
    goal: 'Player 增量重算、Bullet/Enemy 池化、碰撞走网格',
    scripts: ['verify-recalc', 'verify-pools', 'verify-lifecycle', 'verify-obstacle',
      'verify-multispawn', 'verify-bulletcount', 'verify-bulletcaps', 'verify-homing',
      'verify-affixes'],
    notes: 'verify-affixes 覆盖池复用无残留；这一阶段最容易出现"复用对象带脏状态"。',
  },
  P5: {
    title: 'P5 系统层与经济',
    goal: 'Skill/Weapon/Wave/Shop 系统化，经济叠乘封顶',
    scripts: ['verify-economy', 'verify-shop-afford', 'verify-shop-color', 'verify-skills',
      'verify-dodge', 'verify-multifaction', 'verify-focus-fire', 'verify-freeze-residue',
      'verify-catalysts'],
    notes: 'verify-economy 锁 costGrowth 几何递增与 fireRate 线性乘算；改经济必须同步它。',
  },
  P6: {
    title: 'P6 UI 与音频',
    goal: 'HUD 脏标记差量更新、BGM 单次调度',
    scripts: ['verify-audio', 'verify-responsive', 'verify-char-select', 'verify-bossbar-audio',
      'verify-shop-color', 'verify-blind'],
    notes: 'verify-audio 断言 setTimeout 自链已删除（"嘟嘟"声根因）。',
  },
  P7: {
    title: 'P7 收尾与交付',
    goal: '删死代码、旧 verify 升级为行为断言、拆包与部署校验',
    scripts: ['verify-migration', 'verify-data', 'verify-perf', 'verify-render',
      'verify-loop', 'verify-lifecycle', 'verify-pools', 'verify-device',
      'verify-responsive', 'verify-endless-load'],
    notes: '这一阶段要跑全量链 + soak + 黑屏三件套作为发布门禁。',
  },
};

// 真机门禁（需要 build + preview，不在 node 串行链里）
const BROWSER_GATES = {
  'smoke-cdp': 'node tools/smoke-cdp.mjs',
  'verify-buckets-cdp': 'node tools/verify-buckets-cdp.mjs',
  'verify-blackscreen-cdp': 'node tools/verify-blackscreen-cdp.mjs',
  'verify-soak-cdp': 'node tools/verify-soak-cdp.mjs',
};

/**
 * 每个阶段必须跑的真机门禁。
 * 依据：该阶段改动的契约面是否会被这些门禁覆盖。
 *   - P2 动主循环/实体/池 → 桶一致性 + 黑屏 + soak 全要
 *   - P3 只动绘制 → 黑屏（像素通道）+ 桶（绘制层语义）
 *   - P4 动实体与池 → 桶 + soak
 *   - P6 只动 UI/音频 → smoke 足够
 */
const STAGE_BROWSER = {
  P0: ['smoke-cdp', 'verify-buckets-cdp', 'verify-blackscreen-cdp', 'verify-soak-cdp'],
  P1: ['verify-blackscreen-cdp'],
  P2: ['verify-buckets-cdp', 'verify-blackscreen-cdp', 'verify-soak-cdp'],
  P3: ['verify-blackscreen-cdp', 'verify-buckets-cdp'],
  P4: ['verify-buckets-cdp', 'verify-soak-cdp'],
  P5: ['smoke-cdp'],
  P6: ['smoke-cdp'],
  P7: ['smoke-cdp', 'verify-buckets-cdp', 'verify-blackscreen-cdp', 'verify-soak-cdp'],
};

const DEFAULT_TIMEOUT_MS = 180000;

// ---------------------------------------------------------------------------
// 参数
// ---------------------------------------------------------------------------
const argv = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt;
};
const has = (name) => argv.includes('--' + name);

if (has('help')) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace('/**', ''));
  process.exit(0);
}

if (has('list')) {
  console.log('阶段门禁映射\n');
  for (const [id, s] of Object.entries(STAGES)) {
    console.log(`${id}  ${s.title}`);
    console.log(`    目标: ${s.goal}`);
    console.log(`    门禁 (${s.scripts.length}): ${s.scripts.join(', ')}`);
    console.log(`    真机 (${(STAGE_BROWSER[id] || []).length}): ${(STAGE_BROWSER[id] || []).join(', ') || '无'}`);
    console.log(`    备注: ${s.notes}\n`);
  }
  console.log('真机门禁（需 build + preview）:');
  for (const [k, v] of Object.entries(BROWSER_GATES)) console.log(`    ${k.padEnd(24)} ${v}`);
  console.log('\n提示: --browser 会打印该阶段必须跑的真机门禁命令，但不代为启动 preview。');
  process.exit(0);
}

// 只打印真机门禁命令（不执行，因为需要 preview 常驻）
if (has('browser')) {
  const ids = (flag('stage', '') || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (!ids.length) { console.error('--browser 需要配合 --stage'); process.exit(2); }
  const unknown = ids.filter((id) => !STAGES[id]);
  if (unknown.length) { console.error(`未知阶段: ${unknown.join(', ')}`); process.exit(2); }
  const gates = [];
  for (const id of ids) for (const g of (STAGE_BROWSER[id] || [])) if (!gates.includes(g)) gates.push(g);
  console.log(`阶段 ${ids.join(',')} 的真机门禁（先确保 npm run build && npm run preview 已就绪）:\n`);
  for (const g of gates) console.log(`  ${BROWSER_GATES[g]}`);
  console.log('\n或一次跑完: npm run verify:browser');
  process.exit(0);
}

let selected = [];
const stageArg = flag('stage', null);
const scriptArg = flag('script', null);

if (scriptArg) {
  selected = scriptArg.split(',').map((s) => s.trim()).filter(Boolean);
} else if (stageArg) {
  const ids = stageArg.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const unknown = ids.filter((id) => !STAGES[id]);
  if (unknown.length) {
    console.error(`未知阶段: ${unknown.join(', ')}（可用: ${Object.keys(STAGES).join(', ')}）`);
    process.exit(2);
  }
  // 合并去重，保持 BASE 优先、便于快速失败
  const seen = new Set();
  for (const id of ids) for (const s of STAGES[id].scripts) if (!seen.has(s)) { seen.add(s); selected.push(s); }
} else {
  console.error('用法: node tools/gate.mjs --stage P2 | --script verify-perf,verify-loop | --list');
  process.exit(2);
}

// 校验脚本存在
const missing = selected.filter((n) => !fs.existsSync(path.join(root, 'tools', `${n}.mjs`)));
if (missing.length) {
  console.error(`脚本不存在: ${missing.join(', ')}`);
  process.exit(2);
}

const bail = has('bail');
const jsonOut = flag('json', null);
const timeoutMs = Number(flag('timeout', DEFAULT_TIMEOUT_MS));

// ---------------------------------------------------------------------------
// 执行
// ---------------------------------------------------------------------------
function runOne(name) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [path.join('tools', `${name}.mjs`)], {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    let killed = false;
    const timer = setTimeout(() => { killed = true; try { child.kill(); } catch { /* ignore */ } }, timeoutMs);
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const ms = Date.now() - started;
      const status = killed ? 'TIMEOUT' : code === 0 ? 'PASS' : 'FAIL';
      resolve({ name, status, code, ms, out, err });
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ name, status: 'ERROR', code: -1, ms: Date.now() - started, out, err: String(e) });
    });
  });
}

console.log(`门禁执行：${selected.length} 个脚本${stageArg ? `（阶段 ${stageArg.toUpperCase()}）` : ''}\n`);

const results = [];
for (const name of selected) {
  process.stdout.write(`  ${name.padEnd(30)} `);
  const r = await runOne(name);
  results.push(r);
  console.log(`${r.status.padEnd(8)} ${String(r.ms).padStart(6)}ms`);
  if (r.status !== 'PASS') {
    // 只打印失败脚本的关键行，避免刷屏
    const lines = (r.err + '\n' + r.out).split('\n')
      .filter((l) => /FAIL|✘|Error|error:|assert/i.test(l) && l.trim())
      .slice(0, 6);
    for (const l of lines) console.log('        │ ' + l.trim().slice(0, 160));
  }
  if (bail && r.status !== 'PASS') {
    console.log('\n--bail：遇到失败即停');
    break;
  }
}

// ---------------------------------------------------------------------------
// 汇总
// ---------------------------------------------------------------------------
const pass = results.filter((r) => r.status === 'PASS').length;
const fail = results.filter((r) => r.status === 'FAIL').length;
const other = results.filter((r) => r.status !== 'PASS' && r.status !== 'FAIL');
const totalMs = results.reduce((a, r) => a + r.ms, 0);

console.log(`\n${'='.repeat(60)}`);
console.log(`通过 ${pass}/${results.length}｜失败 ${fail}｜异常 ${other.length}｜总耗时 ${(totalMs / 1000).toFixed(1)}s`);
if (fail || other.length) {
  console.log('\n未通过的脚本：');
  for (const r of results.filter((x) => x.status !== 'PASS')) {
    console.log(`  - ${r.name} [${r.status}]${r.code !== 0 ? ` exit=${r.code}` : ''}`);
  }
}
console.log('='.repeat(60));

if (jsonOut) {
  try {
    const dir = path.dirname(jsonOut);
    if (dir && dir !== '.') fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(jsonOut, JSON.stringify({
      stage: stageArg, scripts: selected,
      results: results.map(({ name, status, code, ms }) => ({ name, status, code, ms })),
      summary: { pass, fail, other: other.length, totalMs },
    }, null, 2));
    console.log(`结果已写入 ${jsonOut}`);
  } catch (e) {
    console.error('写入 JSON 失败: ' + e.message);
  }
}

process.exit(fail || other.length ? 1 : 0);
