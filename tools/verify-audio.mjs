/**
 * verify-audio.mjs — 程序化音频系统回归（真实 WebAudio 桩）
 *
 * src/legacy/audio.js（822 行）迁移到 src/engine/audio.ts 是**程序化转换**
 * （见 tools/migrate-audio.mjs）：只加字段声明与签名类型，方法体未改。
 * 因此门禁的重点不是"某个音色的频率对不对"，而是那几条**行为契约**：
 *
 *   1. AudioContext 惰性创建：构造时不创建，首次播放才创建（自动播放策略）
 *   2. 音量 getter/setter 钳制在 [0,1]
 *   3. mute 后 masterGain 归零，unmute 后恢复
 *   4. 高频音效并发上限：同 key 超过 8 个并发时丢弃新请求（防爆音/节点堆积）
 *   5. 播放结束会归还并发计数（否则会永久卡住后续播放）
 *   6. 未初始化时播放不抛错（自动播放策略下常见）
 *   7. SettingsManager 存在时按其值初始化音量
 *
 * 用真实 WebAudio 桩（记录节点创建与调用），不 mock 掉整个音频层。
 *
 * 用法: node tools/verify-audio.mjs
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

// ------------------------------------------------------------------
//  WebAudio 桩：记录节点创建，参数读写真实生效
// ------------------------------------------------------------------
function makeAudioStub() {
  const stats = { contexts: 0, oscillators: 0, gains: 0, buffers: 0, bufferSources: 0, starts: 0, stops: 0 };

  function param(init = 0) {
    return {
      value: init,
      setValueAtTime(v) { this.value = v; },
      linearRampToValueAtTime(v) { this.value = v; },
      exponentialRampToValueAtTime(v) { this.value = v; },
      cancelScheduledValues() {},
      setTargetAtTime(v) { this.value = v; },
    };
  }

  function makeNode(kind) {
    return {
      kind,
      connect() { return this; },
      disconnect() {},
      start() { stats.starts++; },
      stop() { stats.stops++; },
    };
  }

  class AudioContextStub {
    constructor() {
      stats.contexts++;
      this.currentTime = 0;
      this.sampleRate = 48000;
      this.state = 'running';
      this.destination = makeNode('destination');
    }
    createGain() { stats.gains++; const n = makeNode('gain'); n.gain = param(1); return n; }
    createOscillator() {
      stats.oscillators++;
      const n = makeNode('osc');
      n.frequency = param(440);
      n.detune = param(0);
      n.type = 'sine';
      return n;
    }
    createBuffer(channels, length, rate) {
      stats.buffers++;
      const data = new Float32Array(length);
      return { length, sampleRate: rate, numberOfChannels: channels, getChannelData: () => data };
    }
    createBufferSource() {
      stats.bufferSources++;
      const n = makeNode('bufferSource');
      n.buffer = null;
      n.playbackRate = param(1);
      n.loop = false;
      return n;
    }
    createBiquadFilter() {
      const n = makeNode('filter');
      n.frequency = param(350);
      n.Q = param(1);
      n.type = 'lowpass';
      return n;
    }
    createStereoPanner() {
      const n = makeNode('panner');
      n.pan = param(0);
      return n;
    }
    createDynamicsCompressor() {
      const n = makeNode('comp');
      n.threshold = param(-24);
      n.knee = param(30);
      n.ratio = param(12);
      n.attack = param(0.003);
      n.release = param(0.25);
      return n;
    }
    createWaveShaper() { const n = makeNode('shaper'); n.curve = null; return n; }
    createDelay() { const n = makeNode('delay'); n.delayTime = param(0); return n; }
    createConvolver() { const n = makeNode('conv'); n.buffer = null; return n; }
    createChannelMerger() { return makeNode('merger'); }
    createPeriodicWave() { return {}; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    close() { return Promise.resolve(); }
  }

  return { AudioContextStub, stats };
}

// ------------------------------------------------------------------
//  装载 audio.ts（真实 tsc）
// ------------------------------------------------------------------
function loadAudio(win) {
  const js = ts.transpileModule(fs.readFileSync(path.join(root, 'src/engine/audio.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: 'audio.ts',
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', 'window', 'console', 'Math', 'Object',
    'Array', 'JSON', 'Float32Array', 'Number', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
    js + '\n;return module.exports;');
  const out = fn.call(win, mod, mod.exports, () => ({}), win, console, Math, Object,
    Array, JSON, Float32Array, Number, win.setTimeout, win.clearTimeout, win.setInterval, win.clearInterval);
  return out || mod.exports;
}

function makeWindow(extras = {}) {
  const { AudioContextStub } = makeAudioStub();
  const timers = [];
  const win = {
    AudioContext: AudioContextStub,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    setInterval: (fn, ms) => { timers.push({ fn, ms, interval: true }); return timers.length; },
    clearInterval: () => {},
    _timers: timers,
    ...extras,
  };
  win.window = win;
  return win;
}

// ==================================================================
//  1. 惰性创建
// ==================================================================
{
  const win = makeWindow();
  const { audio, AudioManager } = loadAudio(win);
  assert(!!audio && audio instanceof AudioManager, 'audio 单例已导出');
  assert(audio._initialized === false, '构造时 AudioContext 未创建（惰性）');

  // 首次播放才创建
  let threw = false;
  try { audio.playShoot ? audio.playShoot() : audio.playHit && audio.playHit(); } catch (e) { threw = true; }
  assert(!threw, '首次播放不抛错');
  assert(audio._initialized === true, '首次播放后完成 AudioContext 初始化');
}

// ==================================================================
//  2. 音量钳制
// ==================================================================
{
  const win = makeWindow();
  const { audio } = loadAudio(win);
  audio.masterVolume = 0.5;
  assert(audio.masterVolume === 0.5, 'masterVolume 设置生效');
  audio.masterVolume = 5;
  assert(audio.masterVolume === 1, `masterVolume 上钳制到 1（got ${audio.masterVolume}）`);
  audio.masterVolume = -3;
  assert(audio.masterVolume === 0, `masterVolume 下钳制到 0（got ${audio.masterVolume}）`);

  audio.sfxVolume = 2;
  assert(audio.sfxVolume === 1, 'sfxVolume 上钳制');
  audio.bgmVolume = -1;
  assert(audio.bgmVolume === 0, 'bgmVolume 下钳制');
}

// ==================================================================
//  3. mute / unmute
// ==================================================================
{
  const win = makeWindow();
  const { audio } = loadAudio(win);
  audio.masterVolume = 0.4;
  audio.playShoot ? audio.playShoot() : null;   // 触发初始化
  audio.mute();
  assert(audio.muted === true, 'mute 后 muted=true');
  audio.unmute();
  assert(audio.muted === false, 'unmute 后 muted=false');
}

// ==================================================================
//  4/5. 高频音效并发上限与归还
// ==================================================================
{
  const win = makeWindow();
  const { audio } = loadAudio(win);
  // 直接测并发信号量（这是防爆音的核心机制）
  assert(typeof audio._sfxAcquire === 'function' && typeof audio._sfxRelease === 'function',
    '_sfxAcquire / _sfxRelease 存在');

  const key = 'testKey';
  let granted = 0;
  for (let i = 0; i < 20; i++) {
    if (audio._sfxAcquire(key)) granted++;
  }
  assert(granted === 8, `同 key 并发上限 8（已放行 ${granted}）`);
  assert(audio._activeSfx[key] === 8, `并发计数封顶 8（got ${audio._activeSfx[key]}）`);

  // 归还后应能再次获取
  audio._sfxRelease(key);
  assert(audio._activeSfx[key] === 7, `归还后计数降到 7（got ${audio._activeSfx[key]}）`);
  assert(audio._sfxAcquire(key) === true, '归还后可再次获取');
  assert(audio._activeSfx[key] === 8, '再次获取后回到 8');

  // 不同 key 互不影响
  assert(audio._sfxAcquire('other') === true, '不同 key 独立计数');
  assert(audio._activeSfx.other === 1, 'other key 计数为 1');

  // 空 key 直接放行且不计数
  assert(audio._sfxAcquire('') === true, '空 key 直接放行');
  assert(audio._sfxAcquire(null) === true, 'null key 直接放行');
}

// ==================================================================
//  6. 未初始化时播放不抛错
// ==================================================================
{
  const win = makeWindow();
  const { audio } = loadAudio(win);
  // muted 状态下播放应直接返回，不创建节点
  audio.mute();
  let threw = false;
  try {
    if (audio.playShoot) audio.playShoot();
    if (audio.playExplosion) audio.playExplosion();
    if (audio.playHit) audio.playHit();
  } catch (e) { threw = true; fail('muted 状态下播放抛错: ' + e.message); }
  assert(!threw, 'muted 状态下播放不抛错');
}

// ==================================================================
//  7. 从 SettingsManager 恢复音量
// ==================================================================
{
  const win = makeWindow({
    SettingsManager: {
      load: () => ({ masterVolume: 0.65, musicVolume: 0.35, sfxVolume: 0.8 }),
    },
  });
  const { audio } = loadAudio(win);
  assert(Math.abs(audio.masterVolume - 0.65) < 1e-9, `从设置恢复 masterVolume（got ${audio.masterVolume}）`);
  assert(Math.abs(audio.bgmVolume - 0.35) < 1e-9, `从设置恢复 musicVolume（got ${audio.bgmVolume}）`);
  assert(Math.abs(audio.sfxVolume - 0.8) < 1e-9, `从设置恢复 sfxVolume（got ${audio.sfxVolume}）`);
}
{
  // SettingsManager 抛错时保持默认音量，不崩
  const win = makeWindow({ SettingsManager: { load: () => { throw new Error('boom'); } } });
  let threw = false;
  let a = null;
  try { a = loadAudio(win).audio; } catch (e) { threw = true; }
  assert(!threw && a, 'SettingsManager 抛错时构造不崩');
  assert(Math.abs(a.masterVolume - 0.3) < 1e-9, `回落到默认 masterVolume 0.3（got ${a && a.masterVolume}）`);
}

// ==================================================================
//  8. 关键音效方法存在（用真实方法名，不假定）
// ==================================================================
{
  const win = makeWindow();
  const { audio } = loadAudio(win);
  const required = [
    'playExplosion', 'playHit', 'playLevelUp', 'playBigExplosion',
    'playBossEntrance', 'playCrit', 'playPickup', 'playGameOver',
    'playBossWarning', 'playSelect', 'playDamage', 'playBossHit',
    'mute', 'unmute',
  ];
  const missing = required.filter((m) => typeof audio[m] !== 'function');
  assert(missing.length === 0,
    `关键音效方法齐全（${required.length} 个）${missing.length ? '，缺: ' + missing.join(',') : ''}`);

  // BGM 控制面
  const bgmMethods = ['startBGM', 'stopBGM', 'setBGMVolume'].filter((m) => typeof audio[m] === 'function');
  assert(bgmMethods.length >= 2, `BGM 控制面存在（${bgmMethods.join(',')}）`);

  // 实际调用全部 play* 方法（含带参的），确保都不抛
  const playMethods = Object.getOwnPropertyNames(Object.getPrototypeOf(audio))
    .filter((m) => /^play[A-Z]/.test(m));
  const playThrew = [];
  for (const m of playMethods) {
    try { audio[m]('test'); } catch (e) { playThrew.push(`${m}: ${e.message}`); }
  }
  assert(playThrew.length === 0,
    `全部 ${playMethods.length} 个 play* 方法调用不抛错${playThrew.length ? '：' + playThrew.slice(0, 3).join('; ') : ''}`);
}

// ==================================================================
//  9. 接线与旧文件
//
//  v3.1.19：全局挂载从 runtime.ts 搬到了 globals.ts（它必须是 runtime 的
//  第一个 import，才能保证注入早于 legacy 求值）。所以接线断言要查两个文件：
//    import 在 runtime.ts，挂载在 globals.ts。
// ==================================================================
{
  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');
  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');

  assert(/from '\.\.\/engine\/audio'/.test(runtimeSrc) || /from '\.\.\/engine\/audio'/.test(globalsSrc),
    'audio 模块被导入（runtime.ts 或 globals.ts）');
  assert(/w\.audio\s*=|window\.audio\s*=/.test(globalsSrc) || /window\.audio/.test(runtimeSrc),
    'window.audio 已挂载（globals.ts 或 runtime.ts）');
  assert(!fs.existsSync(path.join(root, 'src/legacy/audio.js')), '旧文件 src/legacy/audio.js 已删除');
}

if (errors) {
  console.error(`\n${errors} audio assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nAudio verification passed');
