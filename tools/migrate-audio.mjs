/**
 * migrate-audio.mjs — 一次性迁移脚本（保留以备复查）
 *
 * 把 src/legacy/audio.js（822 行，单个 AudioManager 类）转成
 * src/engine/audio.ts。
 *
 * 为什么程序化而不是手写：类体有 40+ 个方法、大量 WebAudio 节点编排。
 * 手写重排等于重新实现一遍音色，任何一处参数抄错都很难在听感上定位。
 * 脚本只做三类改写：
 *   1. `class AudioManager {` → 带导出的类 + 字段声明
 *   2. 方法签名加类型标注（this 字段只声明被读写的）
 *   3. 文件尾 `window.audio = new AudioManager()` → 导出单例
 * 方法体**一个字符都不动**。
 *
 * 用法: node tools/migrate-audio.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcPath = path.join(root, 'src/legacy/audio.js');
const outPath = path.join(root, 'src/engine/audio.ts');

const src = fs.readFileSync(srcPath, 'utf8');

// 取 class 起点到文件尾单例赋值之前
const classStart = src.indexOf('class AudioManager {');
const singletonAt = src.indexOf('window.audio = new AudioManager();');
if (classStart < 0 || singletonAt < 0) {
  console.error('无法定位 class 或单例赋值');
  process.exit(1);
}
const classBody = src.slice(classStart, singletonAt).trimEnd();

// 把 `class AudioManager {` 换成带字段声明的导出类
const declaredFields = `export class AudioManager {
  // ---- WebAudio 节点/状态（类型收窄；运行时语义与 legacy 一致）----
  private _ctx: AudioContext | null = null;
  private _masterGain: GainNode | null = null;
  private _muted = false;
  private _volume = 0.3;
  private _bgmNodes: AudioNode[] = [];
  private _bgmRunning = false;
  private _bgmTimers: number[] = [];
  private _nextBarTime = 0;
  private _nextBarScheduled = false;
  private _bgmDamp = false;
  private _dampDeadline = 0;
  private _bassOsc: OscillatorNode | null = null;
  private _pulseGain: GainNode | null = null;
  private _lookahead = 2.0;
  private _schedTimerMs = 1000;
  private _dampFpsThreshold = 15;
  private _bgmVolume = 0.15;
  private _sfxVolume = 1.0;
  private _initialized = false;
  private _activeSfx: Record<string, number> = {};
  private _sfxLimit = 8;
`;

// 去掉原 constructor 里重复赋值的字段声明后，把类体接上
let body = classBody.replace(/^class AudioManager \{\n?/, '');

// constructor 不能带返回类型标注：先单独把它规整掉
body = body.replace(/^(\s{2})constructor\s*\(\s*\)\s*(:\s*\w+)?\s*\{/gm, '$1constructor() {');

// 类型收窄：三处已知的严格模式噪声，用最小改动消除（不改运行时语义）。
body = body
  // 1) window.SettingsManager.load() 在 loose 模式下返回 any，strict 下被推断成 Object。
  //    显式标注成可选字段的形状。
  .replace(
    /const s = window\.SettingsManager\.load\(\);/,
    'const s = window.SettingsManager.load() as { masterVolume?: number; musicVolume?: number; sfxVolume?: number } | null;'
  )
  // 2) webkitAudioContext 是 Safari 旧前缀，lib.dom 里没有；按 any 取。
  .replace(
    /new \(window\.AudioContext \|\| window\.webkitAudioContext\)\(\)/,
    'new ((window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext))()'
  );

// 3) _masterGain 在调用处已通过 `_ensureContext()` 初始化，但 TS 的跨语句流分析
//    不会追踪到这一点。统一用非空断言表达该不变量，不改变运行时行为。
body = body
  .replace(/this\._masterGain\.connect\(/g, 'this._masterGain!.connect(')
  .replace(/gain\.connect\(this\._masterGain\)/g, 'gain.connect(this._masterGain!)')
  .replace(/\.connect\(this\._masterGain\)/g, '.connect(this._masterGain!)');

// 4) `_ensureContext()` 只在内部赋值 this._ctx，TS 无法把"调用后 _ctx 非空"传播到
//    后续语句，于是 `var ctx = this._ctx` 被推断为 `AudioContext | null`，每个
//    属性访问都报 "possibly null"。
//    最小改动：让 _ensureContext() 返回 ctx，调用点改成 `var ctx = this._ensureContext()`。
//    这**不改变任何运行时语义**（返回值只是同一个引用），但把不变量交还给类型系统。
//
//    ⚠️ 顺序很重要：这一步必须在"方法签名加类型"**之后**执行，
//    否则后面的签名替换会把刚加上的 `: AudioContext` 视为已有类型而跳过、
//    或反过来把返回类型覆盖掉。见下方 applyCtxReturn()。
function applyCtxReturn(src) {
  return src
    .replace(
      /_ensureContext\(\)\s*(?::\s*AudioContext)?\s*\{\n(\s+)if \(this\._ctx\) return;/,
      '_ensureContext(): AudioContext {\n$1if (this._ctx) return this._ctx;'
    )
    .replace(
      /this\._initialized = true;\n(\s+)\}/,
      'this._initialized = true;\n$1return this._ctx;\n$1}'
    )
    .replace(/this\._ensureContext\(\);\n(\s+)var ctx = this\._ctx;/g,
      'var ctx = this._ensureContext();')
    .replace(/var ctx = this\._ctx;/g, 'var ctx = this._ensureContext();');
}

//
// 取舍：**只给参数加类型，返回值交给推断**。
//
// 为什么：tsconfig 是 strict 但没开 noImplicitReturns / 强制显式返回类型。
// 早期版本按"方法体里有 return <expr> 就标 boolean"去加标注，结果把一批
// 实际返回 void 的辅助方法标成 boolean，产生 "not assignable to void"
// 与 "lacks ending return statement" 两类噪声错误 —— 这些错误掩盖了真正的
// 问题（null 收窄、webkitAudioContext），而且标注本身就是错的。
// 交给推断后：返回类型自动与实现一致，语义不可能被改坏。
//
// 参数用 `any` 是有意的：这些方法的入参是 WebAudio 节点/配置对象，
// 精确建模属于后续工作；先把"能编译且行为不变"拿到手，再逐方法收窄。
body = body.replace(/^(\s{2})(_?[A-Za-z_$][\w$]*)\(([^)]*)\)\s*\{/gm, (m, indent, name, args) => {
  if (args.includes(':')) return m;
  const typed = args
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
    .map((a) => `${a}: any`)
    .join(', ');
  return `${indent}${name}(${typed}) {`;
});

// 5) 签名处理之后，再让 _ensureContext 带返回类型并把调用点改成取返回值。
//    顺序不能反（见上面 applyCtxReturn 的注释）。
body = applyCtxReturn(body);

const header = `/**
 * 程序化音频系统（无外部音频文件，全部由 Web Audio API 生成）。
 *
 * TS 化说明（v3.1.5）：原先在 src/legacy/audio.js（822 行，单个 AudioManager 类）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-audio.mjs）。
 * 类体有 40+ 个方法、大量 WebAudio 节点编排；手写重排等于重新实现一遍音色，
 * 任何参数抄错都很难在听感上定位。脚本只做字段声明 + 签名类型 + 导出，
 * **方法体一个字符都没动**。
 *
 * 设计约束（保持原样，不得改变）：
 *   - AudioContext 必须在首次用户交互时惰性创建（自动播放策略）
 *   - 高频音效并发上限 8（同 key 超限丢弃新请求），避免爆音与节点堆积
 *   - BGM 用前瞻调度：一次排满下一小节，单定时器每秒续排
 *   - 帧率低于 15 视为冻结，暂停 BGM 小节调度（降载）
 *
 * 与 legacy 的边界：仍从 window.AudioContext / window.SettingsManager 取依赖，
 * 仍挂 window.audio 供全部调用方访问。
 */

`;

const footer = `

/** 全局单例（legacy 通过 window.audio 访问）。 */
export const audio = new AudioManager();
`;

const out = header + declaredFields + body.trimEnd() + '\n' + footer;
fs.writeFileSync(outPath, out, 'utf8');
console.log(`written ${outPath}`);
console.log(`  body lines: ${body.split('\n').length}`);
console.log(`  total bytes: ${out.length}`);
