/**
 * verify-buckets-cdp.mjs — 绘制层桶一致性门禁（真机 CDP）
 *
 * 锁的是 core.js 的 layerBuckets 三条不变量：
 *   I1 无孤儿：bucket 里的每个实体都必须在 entities 数组里
 *   I2 无重复：同一实体在全部 8 个 bucket 中最多出现一次
 *   I3 索引自洽：bucket[i]._layerIdx === i
 * 外加：
 *   I4 桶条目总量 ≈ 实体数（ratio ≤ 1.5）
 *   I5 敌机/Boss 的层语义正确（enemy 在 layer 3、敌弹在 2、玩家在 5）
 *
 * 为什么必须单独一个门禁：
 *   §0.5 的缺陷在静态断言里完全看不见（代码看起来"有 indexOf fallback，很稳"），
 *   在 Node 假 Canvas 里也只能跑到"不抛错"。只有真实浏览器 + 真实池复用 + 真实
 *   粒子生成，才会让 drawLayer 在入桶后被改写，从而暴露孤儿与重复。
 *   实测：144 实体 → 541 桶条目（3.76×）、141 孤儿、358 重复、399 处 _layerIdx 错位。
 *
 * 自检（防假通过）：
 *   脚本会人为把 5 个实体重复塞进桶、并制造 3 个孤儿，要求 I1/I2 立刻报警。
 *   自检不报警 → 门禁失效 → 直接 FAIL。
 *
 * 用法：
 *   node tools/verify-buckets-cdp.mjs [url] [--seconds 8] [--json out.json]
 * 前置：npm run build && npm run preview
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt;
};
const URL_UNDER_TEST = argv.find((a) => /^https?:\/\//.test(a)) || 'http://localhost:4173/';
const SECONDS = Number(flag('seconds', 8));
const JSON_OUT = flag('json', 'artifacts/buckets-report.json');
const RATIO_MAX = Number(flag('max-ratio', 1.5));

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.BUCKETS_CDP_PORT || 9336);
const profileDir = path.join(os.tmpdir(), 'stg-buckets-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
const ok = (m) => console.log('OK:', m);
const bad = (m) => { console.error('FAIL:', m); failures++; };
const info = (m) => console.log('    ' + m);

function launch() {
  return spawn(CHROME, [
    '--headless=new', '--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--mute-audio', '--hide-scrollbars',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profileDir,
    '--window-size=1280,900', 'about:blank',
  ], { stdio: 'ignore' });
}

async function fetchJson(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error('CDP not reachable: ' + url);
}

class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; }
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    const cdp = new Cdp(ws);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && cdp.pending.has(msg.id)) {
        const { resolve, reject } = cdp.pending.get(msg.id);
        cdp.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) cdp.events.push(msg);
    };
    return cdp;
  }
  send(method, params = {}, timeoutMs = 20000) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => { if (this.pending.delete(id)) reject(new Error('timeout: ' + method)); }, timeoutMs);
    });
  }
  async evaluate(expression, timeoutMs = 20000) {
    const r = await this.send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true, userGesture: true,
    }, timeoutMs);
    if (r.exceptionDetails) {
      throw new Error('eval: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

/** 桶一致性普查（不含注入）。 */
const CENSUS = `(function(){
  var g = window.game;
  if (!g) return { error: 'no game' };
  var buckets = g.layerBuckets || [], entities = g.entities || [];
  var entSet = new Set(entities);
  var counts = new Map();
  var total = 0, orphan = 0, idxMismatch = 0, perLayer = [];
  var orphanByCat = {};
  for (var L = 0; L < buckets.length; L++) {
    var b = buckets[L] || [];
    total += b.length; perLayer.push(b.length);
    for (var i = 0; i < b.length; i++) {
      var e = b[i];
      counts.set(e, (counts.get(e) || 0) + 1);
      if (!entSet.has(e)) {
        orphan++;
        var c = (e && e.category) || 'null';
        orphanByCat[c] = (orphanByCat[c] || 0) + 1;
      }
      if (e && e._layerIdx !== i) idxMismatch++;
    }
  }
  var dupExtra = 0;
  counts.forEach(function (v) { if (v > 1) dupExtra += v - 1; });
  // 层语义抽样：敌机应主要在 layer 3
  var enemyInWrongLayer = 0, enemyTotal = 0;
  for (var k = 0; k < (g.enemies || []).length; k++) {
    var en = g.enemies[k];
    if (!en || !en.active) continue;
    enemyTotal++;
    var lay = (en._layerBucket != null) ? en._layerBucket : (en.drawLayer || 0);
    if (lay !== 3) enemyInWrongLayer++;
  }
  return {
    entities: entities.length, bucketTotal: total, perLayer: perLayer,
    orphan: orphan, dupExtra: dupExtra, idxMismatch: idxMismatch,
    orphanByCat: orphanByCat,
    ratio: entities.length ? +(total / entities.length).toFixed(2) : 0,
    enemyTotal: enemyTotal, enemyInWrongLayer: enemyInWrongLayer,
    particles: (g.particles || []).length, enemies: (g.enemies || []).length,
    playerBullets: (g.playerBullets || []).length, enemyBullets: (g.enemyBullets || []).length
  };
})()`;

/** 制造负载：注入真实敌机并推进若干帧，让粒子/拖尾/池复用真实发生。 */
const PRESSURE = (frames) => `(function(){
  var g = window.game;
  if (typeof g.resume === 'function') { try { g.resume(); } catch (e) {} }
  g.isPaused = false;
  var EnemyCtor = window.Enemy, CFG = window.GAME_CONFIG;
  var types = CFG ? Object.keys(CFG.ENEMIES || {}) : [];
  var injected = 0;
  for (var i = 0; i < 40; i++) {
    var t = types[i % types.length];
    if (!t) continue;
    try {
      g.addEntity(new EnemyCtor({ x: 50 + Math.random() * 500, y: 50 + Math.random() * 500 }, CFG.ENEMIES[t], 30));
      injected++;
    } catch (e) {}
  }
  for (var f = 0; f < ${frames}; f++) g._update(0.0167);
  return { injected: injected, entities: (g.entities || []).length };
})()`;

/** 自检注入：制造重复 + 孤儿，验证普查真的能看见。 */
const SELF_INJECT = `(function(){
  var g = window.game;
  var buckets = g.layerBuckets || [], entities = g.entities || [];
  if (!entities.length) return { error: 'no entities to inject' };
  var b5 = buckets[5];
  var before = b5.length;
  /*
   * 重复：从**同一个桶里已有的条目**复制，而不是从 entities 头部随便挑。
   *
   * 原实现从 entities[0..4] 取前 5 个实体塞进 layer5 桶 —— 但这些实体很可能
   * 本来就在 layer 3（敌机）。把它们放进 layer5 只是"换了个桶"，同桶计数仍是
   * 1，dupExtra 根本不涨，于是自检时真时假（实测 3 次里 1 次报"人造 5 只检出 4"）。
   * 自检要证明的是"重复检测能看见同桶内的重复条目"，那就必须真的制造同桶重复。
   */
  var src = [];
  for (var s = 0; s < b5.length && src.length < 5; s++) {
    var cand = b5[s];
    if (cand && cand.active && !cand.__fake) src.push(cand);
  }
  for (var i = 0; i < src.length; i++) b5.push(src[i]);
  // 孤儿：塞 3 个不在 entities 里的假对象
  for (var k = 0; k < 3; k++) b5.push({ category: 'particle', drawLayer: 5, active: true, __fake: true });
  return { before: before, after: b5.length, injectedDup: src.length, injectedOrphan: 3 };
})()`;

const SELF_RESTORE = `(function(){
  var g = window.game;
  var b5 = g.layerBuckets[5];
  for (var i = b5.length - 1; i >= 0; i--) {
    var e = b5[i];
    if (e && (e.__fake || (e._layerIdx !== i && !e.active))) { /* 保守：只删明显伪造的 */ }
    if (e && e.__fake) b5.splice(i, 1);
  }
  // 去重：保留每个实体第一次出现
  var seen = new Set();
  for (var j = b5.length - 1; j >= 0; j--) {
    if (seen.has(b5[j])) b5.splice(j, 1); else seen.add(b5[j]);
  }
  for (var n = 0; n < b5.length; n++) if (b5[n]) b5[n]._layerIdx = n;
  return { restored: b5.length };
})()`;

let child, cdp;
const report = { url: URL_UNDER_TEST, census: {}, selfTest: {} };

try {
  child = launch();
  const tabs = await fetchJson(`http://127.0.0.1:${PORT}/json/list`);
  cdp = await Cdp.connect(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');

  await cdp.send('Page.navigate', { url: URL_UNDER_TEST });
  await sleep(2800);

  if (!(await cdp.evaluate('!!(window.game && window.game.layerBuckets)'))) {
    bad('运行时未就绪：window.game.layerBuckets 缺失（先 npm run build + preview）');
    throw new Error('runtime missing');
  }

  // 进入战斗
  await cdp.evaluate(`(function(){ var b=document.getElementById('btn-start'); if(b){b.click();return true;} return false; })()`);
  await sleep(1200);
  for (const [label, sel] of [
    ['角色选择', '#character-select .character-card:not(.locked)'],
    ['流派选择', '#char-select .char-card'],
    ['天赋确认', '#btn-talent-confirm'],
    ['起始武器', '.loadout-confirm'],
  ]) {
    const r = await cdp.evaluate(`(function(){
      var el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return 'missing';
      if (el.offsetParent === null && el.getClientRects().length === 0) return 'hidden';
      el.click(); return 'clicked';
    })()`);
    if (r !== 'clicked') bad(`${label}: ${r}`);
    await sleep(850);
  }
  await sleep(1500);

  // ---------- 实况：真实负载下的桶一致性 ----------
  console.log(`\n--- L. 实况（真实敌机 + 真实粒子，${SECONDS}s 压力）---`);
  const pressure = await cdp.evaluate(PRESSURE(90));
  info(`注入 ${pressure.injected} 敌机，推进 90 帧后实体 ${pressure.entities}`);
  await sleep(SECONDS * 1000);

  const c = await cdp.evaluate(CENSUS);
  report.census = c;
  console.log('');
  info(`entities=${c.entities}  bucketTotal=${c.bucketTotal}  ratio=${c.ratio}×  分层=[${c.perLayer.join(',')}]`);
  info(`orphan=${c.orphan} ${JSON.stringify(c.orphanByCat)}  dupExtra=${c.dupExtra}  idxMismatch=${c.idxMismatch}`);
  info(`particles=${c.particles} enemies=${c.enemies} pB=${c.playerBullets} eB=${c.enemyBullets}`);

  // ---------- 自检：确认普查真的能看见人造缺陷（必须在有实体之后跑）----------
  // 关键：自检期间必须冻结游戏。否则 RAF 会同时清理孤儿/重复，
  // 基线漂移会把"人造 3 个"淹没成负增量 —— 这正是第一次跑出现的假失败。
  console.log('\n--- S. 自检（冻结游戏 → 注入 → 普查 → 还原）---');
  await cdp.evaluate(`(function(){
    var g = window.game;
    g.isPaused = true;
    if (typeof g.pause === 'function') { try { g.pause(); } catch (e) {} }
    return { paused: g.isPaused };
  })()`);
  await sleep(400);

  const baseline = (await cdp.evaluate(CENSUS));
  const inj = await cdp.evaluate(SELF_INJECT);
  if (inj && inj.error) bad('自检注入失败: ' + inj.error);
  else {
    const afterInj = await cdp.evaluate(CENSUS);
    const dOrphan = afterInj.orphan - baseline.orphan;
    const dDup = afterInj.dupExtra - baseline.dupExtra;
    report.selfTest = { baseline, injected: inj, census: afterInj, deltaOrphan: dOrphan, deltaDup: dDup };
    info(`冻结态基线：orphan=${baseline.orphan} dupExtra=${baseline.dupExtra}`);
    info(`注入 ${inj.injectedDup} 重复 + ${inj.injectedOrphan} 孤儿 → orphan +${dOrphan}，dupExtra +${dDup}`);
    if (dOrphan >= 3) ok(`S1 孤儿检测有效：检出增量 ${dOrphan}（人造 3）`);
    else bad(`S1 孤儿检测失效：人造 3 个孤儿只检出增量 ${dOrphan}`);
    /*
     * 判据跟着"实际注入数"走，而不是写死 5。
     *
     * layer5 桶里当下可能没有 5 个可用条目（粒子生命周期短），此时能注入的
     * 重复数就是实际复制到的个数。断言要证明的是"注入多少就检出多少"，
     * 写死 5 会把"桶里只有 3 个可复用条目"误判成检测失效。
     */
    const wantDup = inj.injectedDup || 0;
    if (wantDup > 0 && dDup >= wantDup) ok(`S2 重复检测有效：检出增量 ${dDup}（人造 ${wantDup}）`);
    else bad(`S2 重复检测失效：人造 ${wantDup} 条重复只检出增量 ${dDup}`);
  }
  const rest = await cdp.evaluate(SELF_RESTORE);
  info(`自检清理后 layer5 条目 = ${rest.restored}`);
  await cdp.evaluate(`(function(){ var g = window.game; g.isPaused = false; if (typeof g.resume === 'function') { try { g.resume(); } catch (e) {} } return true; })()`);

  // I1 孤儿
  if (c.orphan === 0) ok('I1 无孤儿条目（bucket 里的实体都在 entities 中）');
  else bad(`I1 存在孤儿条目 ${c.orphan} 个 ${JSON.stringify(c.orphanByCat)}（永不释放引用 + 幽灵绘制）`);

  // I2 重复
  if (c.dupExtra === 0) ok('I2 无重复条目（每个实体在桶中最多一次）');
  else bad(`I2 存在重复条目 ${c.dupExtra} 条（同一实体被多次 push，摘除只摘一个）`);

  // I3 索引自洽
  if (c.idxMismatch === 0) ok('I3 _layerIdx 与桶下标全部自洽');
  else bad(`I3 ${c.idxMismatch} 处 _layerIdx 错位（摘除会摘错对象）`);

  // I4 总量比
  if (c.ratio <= RATIO_MAX) ok(`I4 桶条目/实体 = ${c.ratio}× ≤ ${RATIO_MAX}×`);
  else bad(`I4 桶条目膨胀 ${c.ratio}× > ${RATIO_MAX}×（bucket 孤儿堆积）`);

  // I5 层语义
  if (c.enemyTotal === 0) info('I5 无活跃敌机，跳过层语义断言');
  else if (c.enemyInWrongLayer === 0) ok(`I5 敌机层语义正确（${c.enemyTotal} 个全在 layer 3）`);
  else bad(`I5 ${c.enemyInWrongLayer}/${c.enemyTotal} 敌机不在 layer 3`);

  // 未捕获异常
  const exc = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown');
  if (exc.length) bad(`运行期未捕获异常 ${exc.length} 个`);
  else ok('运行期无未捕获异常');
} catch (e) {
  bad('桶一致性门禁异常: ' + e.message);
} finally {
  try { cdp?.close(); } catch { /* ignore */ }
  try { child?.kill(); } catch { /* ignore */ }
  try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch { /* ignore */ }
}

try {
  const dir = path.dirname(JSON_OUT);
  if (dir && dir !== '.') fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(JSON_OUT, JSON.stringify({ ...report, failures, ratioMax: RATIO_MAX }, null, 2));
  console.log('OK: 报告已写入 ' + JSON_OUT);
} catch (e) {
  console.error('FAIL: 写入报告失败: ' + e.message);
  failures++;
}

console.log(failures ? `\n${failures} bucket failure(s)` : '\nBucket gate passed');
process.exit(failures ? 1 : 0);
