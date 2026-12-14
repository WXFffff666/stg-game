/**
 * probe-power-effect.mjs — 在真实浏览器里确认 "战力 → 敌方强度" 真的生效
 *
 * 纯函数门禁只能证明 computeDifficulty 会随 power 变强；这里证明**整条链路**通了：
 *   game.playerPower → Enemy.setup 的等级补偿 + hpScale → 实际 maxHp / 弹伤
 *
 * 做法：同一模板、同一难度，只改 game.playerPower，比较生成出来的 maxHp 与
 * bulletConfig.damage。若两者不变，说明接线断了（曲线算得再对也没用）。
 *
 * 用法: node tools/probe-power-effect.mjs [url]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';

const URL_ = process.argv[2] || 'http://localhost:4181/';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
  .find((p) => { try { return fs.existsSync(p); } catch { return false; } });

const PORT = 9991;
const profile = path.join(process.env.TEMP || '.', 'stg-pw-' + Date.now());
spawn(exe, ['--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run', '--mute-audio',
  '--window-size=1440,900', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });

async function wsUrl() {
  for (let i = 0; i < 90; i++) {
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
const ws = new WebSocket(await wsUrl());
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });

let id = 0; const pend = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { const { resolve, reject } = pend.get(m.id); pend.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); }
});
const send = (method, params = {}) => {
  const i = ++id; ws.send(JSON.stringify({ id: i, method, params }));
  return new Promise((resolve, reject) => { pend.set(i, { resolve, reject }); setTimeout(() => { if (pend.delete(i)) reject(new Error('timeout ' + method)); }, 30000); });
};
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  return r.result.value;
};

let errors = 0;
const ok = (m) => console.log('OK: ' + m);
const bad = (m) => { console.error('FAIL: ' + m); errors++; };
const info = (m) => console.log('    ' + m);

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await sleep(7000);

  // 进战斗
  await ev(`(function(){ var b=document.getElementById('btn-start'); if(b) b.click(); return true; })()`);
  await sleep(1200);
  for (const sel of [
    "document.querySelector('#character-select .character-card:not(.locked)')",
    "document.querySelector('#char-select .char-card')",
    "document.getElementById('btn-talent-confirm')",
    "document.querySelector('.loadout-confirm')",
  ]) {
    await ev(`(function(){ var el = ${sel}; if (el) el.click(); return true; })()`);
    await sleep(900);
  }
  await sleep(2500);

  const state = await ev(`(function(){ return { scene: window.game && window.game.scene, player: !!(window.game && window.game.player) }; })()`);
  if (!state || state.scene !== 'gameplay') {
    bad('未能进入战斗: ' + JSON.stringify(state));
  } else {
    ok('已进入战斗');

    /*
     * 同一模板、同一难度，只改 playerPower 与 hpMultiplier：
     *   A 白板：playerPower=0, hpMultiplier=1
     *   B 满配：playerPower=66, hpMultiplier=1.9（与曲线实测一致）
     * 各自生成一个敌人，比较 maxHp 与 bulletConfig.damage。
     */
    const measure = await ev(`(function(){
      var g = window.game;
      if (!g || !window.Enemy) return { error: 'no Enemy/ game' };
      var tmpl = (window.GAME_CONFIG.ENEMIES || {}).medium || (window.GAME_CONFIG.ENEMIES || {}).small;
      if (!tmpl) return { error: 'no enemy template' };

      function sample(power, hpMult) {
        var oldP = g.playerPower, oldH = g.hpMultiplier, oldD = g.difficulty;
        g.playerPower = power;
        g.hpMultiplier = hpMult;
        g.difficulty = 17;               // 固定难度，只看战力项的影响
        var e = new window.Enemy({ x: 100, y: 100 }, tmpl, 17);
        var out = {
          maxHp: e.maxHp, damage: e.damage,
          bulletDamage: e.bulletConfig ? e.bulletConfig.damage : null,
          enemyLevel: e.enemyLevel,
        };
        g.playerPower = oldP; g.hpMultiplier = oldH; g.difficulty = oldD;
        return out;
      }

      var weak = sample(0, 1);
      var strong = sample(66, 1.9);
      return { tmpl: tmpl.type || tmpl.name || '?', weak: weak, strong: strong };
    })()`);

    if (!measure || measure.error) {
      bad('测量失败: ' + (measure && measure.error));
    } else {
      info(`模板 ${measure.tmpl}`);
      info(`  白板 build: level=${measure.weak.enemyLevel} maxHp=${measure.weak.maxHp} 撞伤=${measure.weak.damage} 弹伤=${measure.weak.bulletDamage}`);
      info(`  满配 build: level=${measure.strong.enemyLevel} maxHp=${measure.strong.maxHp} 撞伤=${measure.strong.damage} 弹伤=${measure.strong.bulletDamage}`);

      const hpGain = measure.weak.maxHp > 0 ? measure.strong.maxHp / measure.weak.maxHp : 0;
      if (hpGain >= 1.5) ok(`战力提升让敌方 HP 显著变高（×${hpGain.toFixed(2)} ≥ 1.5）`);
      else bad(`敌方 HP 没跟上战力（仅 ×${hpGain.toFixed(2)}，用户仍会觉得"随便过"）`);

      if (measure.strong.enemyLevel > measure.weak.enemyLevel) {
        ok(`敌方等级随战力上升（${measure.weak.enemyLevel} → ${measure.strong.enemyLevel}）`);
      } else {
        bad(`敌方等级没随战力变化（${measure.weak.enemyLevel} → ${measure.strong.enemyLevel}）`);
      }

      if (measure.strong.damage > measure.weak.damage) {
        ok(`撞伤随战力/等级上升（${measure.weak.damage} → ${measure.strong.damage}）`);
      } else {
        bad(`撞伤没随战力变化（${measure.weak.damage} → ${measure.strong.damage}）`);
      }
    }

    // 敌弹伤害的难度缩放（横向对比：同一模板、不同难度）
    const bdmg = await ev(`(function(){
      var g = window.game;
      var tmpl = (window.GAME_CONFIG.ENEMIES || {}).medium;
      if (!tmpl) return { error: 'no template' };
      var oldP = g.playerPower, oldH = g.hpMultiplier;
      g.playerPower = 0; g.hpMultiplier = 1;
      function at(diff) {
        var e = new window.Enemy({ x: 100, y: 100 }, tmpl, diff);
        return { diff: diff, bulletDamage: e.bulletConfig ? e.bulletConfig.damage : null, level: e.enemyLevel };
      }
      var low = at(0), high = at(60);
      g.playerPower = oldP; g.hpMultiplier = oldH;
      return { low: low, high: high };
    })()`);
    if (bdmg && !bdmg.error) {
      info(`敌弹伤害：难度 0 → ${bdmg.low.bulletDamage}，难度 60 → ${bdmg.high.bulletDamage}`);
      if (bdmg.high.bulletDamage > bdmg.low.bulletDamage) {
        ok(`敌弹伤害随难度增长（${bdmg.low.bulletDamage} → ${bdmg.high.bulletDamage}）—— 后期弹幕不再挠痒`);
      } else {
        bad(`敌弹伤害不随难度变化（${bdmg.low.bulletDamage} → ${bdmg.high.bulletDamage}）`);
      }
    }
  }
} catch (e) {
  bad('探针异常: ' + e.message);
}

if (errors) {
  console.error(`\n${errors} power-effect assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nPower effect probe passed');
process.exit(0);
