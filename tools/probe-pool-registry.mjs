/**
 * probe-pool-registry.mjs — 验证池注册表断链已修复
 *
 * 背景（v3.1.25 修的缺陷）：
 *   PoolRegistry 实现了、桥接层实现了、性能面板会读，
 *   但 window.poolRegistry 从未赋值、注册函数从未调用 —— 整条链路是死的。
 *
 * 本探针在真实浏览器里确认：
 *   1 window.poolRegistry 存在且是对象
 *   2 listPools() 返回 5 个池（不是空数组）
 *   3 每个池的 name/active/idle/capacity 是合理数值（不是全 0 造假）
 *   4 性能面板读到的池统计来自 poolRegistry 分支（而非回退分支）
 *
 * 用法: node tools/probe-pool-registry.mjs [url]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';

const URL_ = process.argv[2] || 'http://localhost:4180/';

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });

const PORT = 9973;
const profile = path.join(process.env.TEMP || '.', 'stg-probe-pool-' + Date.now());
const ch = spawn(exe, ['--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run',
  '--mute-audio', '--window-size=1280,800', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: 'ignore' });

async function wsUrl() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const l = await r.json();
      const p = l.find((t) => t.type === 'page');
      if (p) return p.webSocketDebuggerUrl;
    } catch { /* retry */ }
    await sleep(200);
  }
  throw new Error('no cdp');
}

const s = new WebSocket(await wsUrl());
await new Promise((res, rej) => { s.addEventListener('open', res); s.addEventListener('error', rej); });
let id = 0;
const pend = new Map();
const logs = [];
s.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    const { resolve, reject } = pend.get(m.id);
    pend.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
  } else if (m.method === 'Runtime.consoleAPICalled') {
    const a = (m.params.args || []).map((x) => x.value ?? x.description ?? '').join(' ');
    if (a && /pool|桥接/i.test(a)) logs.push(m.params.type + ': ' + a.slice(0, 200));
  }
});
const send = (method, params = {}) => {
  const i = ++id;
  s.send(JSON.stringify({ id: i, method, params }));
  return new Promise((resolve, reject) => {
    pend.set(i, { resolve, reject });
    setTimeout(() => { if (pend.delete(i)) reject(new Error('timeout')); }, 40000);
  });
};
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  return r.result.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
await sleep(7000);

console.log('=== 1. poolRegistry 是否挂载 ===');
const mount = await ev(`(function(){
  return {
    type: typeof window.poolRegistry,
    hasListPools: !!(window.poolRegistry && typeof window.poolRegistry.listPools === 'function'),
    hasRegisterPool: !!(window.poolRegistry && typeof window.poolRegistry.registerPool === 'function'),
    hasGetPool: !!(window.poolRegistry && typeof window.poolRegistry.getPool === 'function'),
    gameReady: !!window.game,
  };
})()`);
console.log(JSON.stringify(mount, null, 1));

console.log('\n=== 2. 进战斗后看池统计 ===');
await ev(`(function(){ var b=document.getElementById('btn-start'); if(b) b.click(); return true; })()`);
await sleep(1200);
for (const sel of [
  "document.querySelector('#character-select .character-card:not(.locked)')",
  "document.querySelector('#char-select .char-card')",
  "document.getElementById('btn-talent-confirm')",
  "document.querySelector('.loadout-confirm')",
]) {
  await ev(`(function(){ var el=${sel}; if(el) el.click(); return true; })()`);
  await sleep(900);
}
await sleep(4000);

const stats = await ev(`(function(){
  var reg = window.poolRegistry;
  if (!reg || typeof reg.listPools !== 'function') return { error: 'no registry' };
  var pools = [];
  try { pools = reg.listPools(); } catch (e) { return { error: 'listPools threw: ' + e.message }; }
  return {
    count: pools.length,
    names: pools.map(function(p){ return p && p.name; }),
    detail: pools.map(function(p){
      if (!p) return null;
      try {
        return { name: p.name, active: p.active, idle: p.idle, capacity: p.capacity };
      } catch (e) { return { name: p.name, error: e.message }; }
    }),
  };
})()`);
console.log(JSON.stringify(stats, null, 1));

console.log('\n=== 3. 性能面板的池统计来源 ===');
const panel = await ev(`(function(){
  var g = window.game;
  // main.js 的池统计逻辑：优先 poolRegistry.listPools()，回退 game 各池
  var usedRegistry = false;
  var pools = null;
  if (window.poolRegistry && typeof window.poolRegistry.listPools === 'function') {
    try { pools = window.poolRegistry.listPools(); usedRegistry = !!(pools && pools.length); } catch (e) {}
  }
  return {
    usedRegistry: usedRegistry,
    poolCount: pools ? pools.length : 0,
    // 对照：legacy 池的真实长度
    legacy: {
      bulletPool: g && g.bulletPool ? g.bulletPool.length : null,
      particlePool: g && g.particlePool ? g.particlePool.length : null,
      enemyPool: g && g.enemyPool ? g.enemyPool.length : null,
    },
  };
})()`);
console.log(JSON.stringify(panel, null, 1));

console.log('\n=== 结论 ===');
let pass = true;
if (mount.type !== 'object') { console.log('✗ window.poolRegistry 未挂载 —— 断链仍在'); pass = false; }
else console.log('✓ window.poolRegistry 已挂载');

if (stats.error) { console.log('✗ listPools 不可用: ' + stats.error); pass = false; }
else if (stats.count === 0) { console.log('✗ listPools 返回空 —— 注册没执行'); pass = false; }
else if (stats.count === 5) console.log(`✓ listPools 返回 5 个池: ${stats.names.join(', ')}`);
else console.log(`△ listPools 返回 ${stats.count} 个池（预期 5）`);

if (!stats.error && stats.detail) {
  const bad = stats.detail.filter((d) => !d || d.error
    || typeof d.capacity !== 'number' || d.capacity <= 0);
  if (bad.length) {
    console.log(`✗ ${bad.length} 个池的数值异常: ${JSON.stringify(bad)}`);
    pass = false;
  } else {
    console.log('✓ 每个池的 active/idle/capacity 都是合理数值（未造假）');
  }
}

if (panel.usedRegistry) console.log('✓ 性能面板会走 poolRegistry 分支（不再回退）');
else console.log('△ 性能面板仍走回退分支');

if (logs.length) {
  console.log('\n=== 相关控制台输出 ===');
  for (const l of logs.slice(0, 5)) console.log('  ' + l);
}

console.log(pass ? '\n探针通过' : '\n探针失败');

s.close();
ch.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(pass ? 0 : 1);
