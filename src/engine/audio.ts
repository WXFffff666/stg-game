/**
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

export class AudioManager {
  // ---- WebAudio 节点/状态（类型收窄；运行时语义与 legacy 一致）----
  private _ctx: AudioContext | null = null;
  private _masterGain: GainNode | null = null;
  private _muted = false;
  private _volume = 0.3;
  private _bgmNodes: any[] = [];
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
  // BGM 音高/小节奏素材（由 _buildBgmMaterial 之类的方法在运行时写入）
  private _chords: any = null;
  private _melodyFreqs: any = null;
  private _barDur: any = 0;

  constructor() {
    this._ctx = null;
    this._masterGain = null;
    this._muted = false;
    this._volume = 0.3;
    this._bgmNodes = [];
    this._bgmRunning = false;
    // T30: BGM 时钟驱动前瞻调度状态
    // _nextBarTime: 下一小节起始的音频时钟绝对时间; _nextBarScheduled: 防止重复调用叠加排程
    // _bgmDamp / _dampDeadline: 冻结降载标志与自动恢复时限
    this._bgmTimers = [];
    this._nextBarTime = 0;
    this._nextBarScheduled = false;
    this._bgmDamp = false;
    this._dampDeadline = 0;
    // 持续低音振荡器与脉冲增益引用(供前瞻调度按音频时钟排程)
    this._bassOsc = null;
    this._pulseGain = null;
    // 前瞻窗口 2s:一次排满下一小节,单定时器每 1s 检查续排
    this._lookahead = 2.0;
    this._schedTimerMs = 1000;
    // 帧率低于该阈值视为冻结,暂停 BGM 小节调度(冻结降载)
    this._dampFpsThreshold = 15;
    this._bgmVolume = 0.15;
    // 音效音量系数(默认 1.0 = 不改变现有听感)
    this._sfxVolume = 1.0;
    this._initialized = false;
    // 高频音效并发计数(key -> 当前活跃数),超限丢弃新请求
    this._activeSfx = {};
    this._sfxLimit = 8;
    // 从持久化设置恢复音量(SettingsManager / stg_settings)
    this._applyPersistedSettings();
  }

  // ─── 持久化设置 ────────────────────────────────────────
  /**
   * 从 SettingsManager(stg_settings)恢复持久化的音量设置。
   * 无存档时 load() 返回 _DEFAULTS(master 1.0 / music 0.7 / sfx 1.0),
   * 同样作为启动音量应用;存档存在时按用户保存值应用。
   */
  _applyPersistedSettings() {
    try {
      /*
       * 用 (window as any) 取 SettingsManager。
       *
       * 之前能编译是因为 storage.js 里的 `var SettingsManager` 在全局作用域
       * 声明了这个名字（TS 会把 legacy 脚本的顶层 var 视作 global）。
       * v3.1.27 把实现迁到 src/data/storage-managers.ts 后，storage.js 只剩
       * 门面（`window.SettingsManager = _managers.SettingsManager || {}`），
       * 全局声明消失，于是这里报 Property does not exist。
       *
       * 语义没变（仍是"有就用、没有就保持默认"），只是类型来源变了。
       */
      const w = window as unknown as Record<string, any>;
      if (!w.SettingsManager || typeof w.SettingsManager.load !== 'function') return;
      const s = w.SettingsManager.load() as { masterVolume?: number; musicVolume?: number; sfxVolume?: number } | null;
      if (!s) return;
      if (typeof s.masterVolume === 'number') this._volume = Math.max(0, Math.min(1, s.masterVolume));
      if (typeof s.musicVolume === 'number') this._bgmVolume = Math.max(0, Math.min(1, s.musicVolume));
      if (typeof s.sfxVolume === 'number') this._sfxVolume = Math.max(0, Math.min(1, s.sfxVolume));
    } catch (e) {
      // 设置读取失败时保持引擎默认音量
    }
  }

  // ─── 惰性初始化 ───────────────────────────────────────────────
  /**
   * 惰性创建 AudioContext（自动播放策略要求首次用户交互后才可创建）。
   *
   * 返回 ctx 而不是 void：调用方随后会大量访问 ctx 的属性，而 TS 的跨语句
   * 流分析不会把"本方法给 this._ctx 赋过值"传播出去，于是每个访问都报
   * "possibly null"。返回引用把不变量交还给类型系统，**不改变运行时语义**。
   */
  _ensureContext(): AudioContext {
    if (this._ctx) return this._ctx;
    this._ctx = new ((window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext))();
    this._masterGain = this._ctx.createGain();
    this._masterGain.gain.value = this._volume;
    this._masterGain!.connect(this._ctx.destination);
    this._initialized = true;
    return this._ctx;
  }

  // ─── 音量控制 ─────────────────────────────────────────
  get masterVolume() { return this._volume; }
  set masterVolume(v) {
    this._volume = Math.max(0, Math.min(1, v));
    if (this._masterGain) {
      this._masterGain.gain.value = this._muted ? 0 : this._volume;
    }
  }

  get sfxVolume() { return this._sfxVolume; }
  set sfxVolume(v) {
    this._sfxVolume = Math.max(0, Math.min(1, v));
  }

  get bgmVolume() { return this._bgmVolume; }
  set bgmVolume(v) {
    this.setBGMVolume(v);
  }

  get muted() { return this._muted; }

  mute() {
    this._muted = true;
    if (this._masterGain) this._masterGain.gain.value = 0;
  }

  unmute() {
    this._muted = false;
    if (this._masterGain) this._masterGain.gain.value = this._volume;
  }

  // ─── 声音辅助 ──────────────────────────────────────────
  /**
   * 高频音效并发节制：同 key 并发超过限制时丢弃新请求。
   * @param {string} key 音效类型
   * @returns {boolean} true 表示放行
   */
  _sfxAcquire(key: any) {
    if (!key) return true;
    const n = (this._activeSfx[key] || 0) + 1;
    if (n > this._sfxLimit) return false;
    this._activeSfx[key] = n;
    return true;
  }

  _sfxRelease(key: any) {
    if (!key) return;
    if (this._activeSfx[key] > 0) this._activeSfx[key]--;
  }

  /** 基于振荡器的简单音效(带频率扫描) */
  _playTone(type: any, startFreq: any, endFreq: any, duration: any, vol: any, sfxKey?: any) {
    this._ensureContext();
    if (this._muted) return;
    // 若 AudioContext 创建失败(_ctx 为 null),应在获取信号量之前退出,以免
    // 并发计数器永远卡住(M4)。
    if (!this._ctx) return;
    if (!this._sfxAcquire(sfxKey)) return;
    try {      const ctx = this._ensureContext();
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(startFreq, 0.01), now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 0.01), now + duration);
      gain.gain.setValueAtTime(vol * this._sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(this._masterGain!);
      osc.start(now);
      osc.stop(now + duration + 0.01);
      osc.onended = () => {
        try { osc.disconnect(); } catch (e) { /* 已停止 */ }
        try { gain.disconnect(); } catch (e) { /* 已停止 */ }
        this._sfxRelease(sfxKey);
      };
    } catch (e) {
      // 若 start/stop 或初始化抛出异常,onended 永远不会触发——手动释放,
      // 以免并发计数泄漏(M4)。
      this._sfxRelease(sfxKey);
    }
  }

  /** 噪声爆发(使用随机数据作为缓冲区源) */
  _playNoise(duration: any, vol: any, filterCutoff: any, sfxKey?: any) {
    this._ensureContext();
    if (this._muted) return;
    // 若 AudioContext 不可用,在获取信号量之前退出(M4)。
    if (!this._ctx) return;
    if (!this._sfxAcquire(sfxKey)) return;
    try {      const ctx = this._ensureContext();
      const now = ctx.currentTime;

      const sampleRate = ctx.sampleRate;
      const length = Math.floor(sampleRate * duration);
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1);
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(vol * this._sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      let filter = null;
      if (filterCutoff !== undefined) {
        filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(filterCutoff, now);
        filter.frequency.exponentialRampToValueAtTime(filterCutoff * 0.1, now + duration);
        filter.Q.value = 1;
        source.connect(filter);
        filter.connect(gain);
      } else {
        source.connect(gain);
      }

      gain.connect(this._masterGain!);
      source.start(now);
      source.stop(now + duration + 0.01);
      source.onended = () => {
        try { source.disconnect(); } catch (e) { /* 已停止 */ }
        try { gain.disconnect(); } catch (e) { /* 已停止 */ }
        if (filter) { try { filter.disconnect(); } catch (e) { /* 已停止 */ } }
        this._sfxRelease(sfxKey);
      };
    } catch (e) {
      // 若 start/stop 抛出异常,onended 不会触发——手动释放(M4)。
      this._sfxRelease(sfxKey);
    }
  }

  // ─── 音效: 战斗 ────────────────────────────────────────────
  playExplosion() {
    this._playNoise(0.2, 0.12, 1000, 'explosion');
  }

  /** C2: 暴击时更高音调的重击音 */
  playCrit() {
    this._ensureContext();
    if (this._muted) return;
    if (!this._sfxAcquire('crit')) return;
    var ctx = this._ensureContext();
    var now = ctx.currentTime;

    // 高音调的尖锐音
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1200, now);
    osc.frequency.exponentialRampToValueAtTime(800, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(200, now + 0.15);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this._masterGain!);
    osc.start(now);
    osc.stop(now + 0.2);

    // 叠加层: 短促噪声爆发用于冲击感
    var sampleRate = ctx.sampleRate;
    var bufLen = Math.floor(sampleRate * 0.1);
    var buffer = ctx.createBuffer(1, bufLen, sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufLen);
    }
    var noiseSource = ctx.createBufferSource();
    noiseSource.buffer = buffer;
    var noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.06, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    noiseSource.connect(noiseGain);
    noiseGain.connect(this._masterGain!);
    noiseSource.start(now);
    noiseSource.stop(now + 0.11);

    // 播放结束后将节点从音频图移除
    osc.onended = () => {
      try { osc.disconnect(); } catch (e) { /* already stopped */ }
      try { gain.disconnect(); } catch (e) { /* already stopped */ }
      try { noiseSource.disconnect(); } catch (e) { /* 已停止 */ }
      try { noiseGain.disconnect(); } catch (e) { /* 已停止 */ }
      this._sfxRelease('crit');
    };
  }

  playBigExplosion() {
    this._ensureContext();
    if (this._muted) return;      const ctx = this._ensureContext();
    const now = ctx.currentTime;
    const duration = 0.4;

    // 第 1 层: 带滤波扫描的噪声爆发
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(800, now);
    filter.frequency.exponentialRampToValueAtTime(40, now + duration);
    filter.Q.value = 0.5;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this._masterGain!);

    // 第 2 层: 超低音重击
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(20, now + duration);
    oscGain.gain.setValueAtTime(0.2, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(oscGain);
    oscGain.connect(this._masterGain!);

    source.start(now);
    source.stop(now + duration + 0.01);
    osc.start(now);
    osc.stop(now + duration + 0.01);

    // 播放结束后将节点从音频图移除(T30: onended disconnect 补齐)
    source.onended = () => {
      try { source.disconnect(); } catch (e) { /* 已停止 */ }
      try { filter.disconnect(); } catch (e) { /* 已停止 */ }
      try { gain.disconnect(); } catch (e) { /* 已停止 */ }
    };
    osc.onended = () => {
      try { osc.disconnect(); } catch (e) { /* 已停止 */ }
      try { oscGain.disconnect(); } catch (e) { /* 已停止 */ }
    };
  }

  playHit() {
    this._playTone('sine', 1000, 200, 0.03, 0.1, 'hit');
  }

  playPickup() {
    this._playTone('sine', 400, 800, 0.1, 0.1, 'pickup');
  }

  playLevelUp() {
    this._ensureContext();
    if (this._muted) return;      const ctx = this._ensureContext();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
    const noteDuration = 0.1;

    notes.forEach((freq: any, i: any) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = now + i * noteDuration;
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + noteDuration);
      osc.connect(gain);
      gain.connect(this._masterGain!);
      osc.start(t);
      osc.stop(t + noteDuration + 0.01);
      // 播放结束后将节点从音频图移除(T30)
      osc.onended = () => {
        try { osc.disconnect(); } catch (e) { /* 已停止 */ }
        try { gain.disconnect(); } catch (e) { /* 已停止 */ }
      };
    });
  }

  playGameOver() {
    this._playTone('sawtooth', 400, 100, 0.6, 0.12);
  }

  playBossWarning() {
    this._ensureContext();
    if (this._muted) return;      const ctx = this._ensureContext();
    const now = ctx.currentTime;
    const beeps = 4;
    const beepDuration = 0.08;
    const gap = 0.12;

    for (let i = 0; i < beeps; i++) {
      const freq = i % 2 === 0 ? 800 : 600;
      const t = now + i * (beepDuration + gap);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.1, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + beepDuration);
      osc.connect(gain);
      gain.connect(this._masterGain!);
      osc.start(t);
      osc.stop(t + beepDuration + 0.01);
      // 播放结束后将节点从音频图移除(T30)
      osc.onended = () => {
        try { osc.disconnect(); } catch (e) { /* 已停止 */ }
        try { gain.disconnect(); } catch (e) { /* 已停止 */ }
      };
    }
  }

  playSelect() {
    this._playTone('sine', 600, 600, 0.02, 0.06);
  }

  // v4.1 街机触感音效层次：擦弹 / 冰冻 / 碎冰 / Boss二阶段转场
  playGraze() {
    this._playTone('triangle', 1480, 2150, 0.025, 0.055, 'graze');
  }

  playFreeze() {
    this._playTone('sine', 1180, 1760, 0.08, 0.075, 'freeze');
  }

  playShatter() {
    this._playNoise(0.065, 0.085, 4200, 'shatter');
    this._playTone('triangle', 1620, 640, 0.07, 0.065, 'shatterTone');
  }

  playPhaseShift() {
    this._playTone('sawtooth', 310, 72, 0.36, 0.11, 'phaseShift');
    this._playTone('triangle', 880, 440, 0.22, 0.07, 'phaseShiftHi');
  }

  // v5.0 战术悬赏击杀专属升调金币落袋音效
  playBountyClaim() {
    this._playTone('triangle', 880, 1175, 0.08, 0.085, 'bountyLo');
    this._playTone('sine', 1318, 1760, 0.12, 0.09, 'bountyHi');
  }

  // v5.2 首领高危技能蓄力预警音效（上扬锁定扫频）
  playTelegraph() {
    this._playTone('sawtooth', 420, 960, 0.14, 0.075, 'telegraphLo');
    this._playTone('triangle', 840, 1480, 0.11, 0.06, 'telegraphHi');
  }

  playDamage() {
    this._playNoise(0.1, 0.1, 3000, 'damage');
  }

  // ─── 背景音乐 ───────────────────────────────────────
  /**
   * Plan T2: 明亮英雄主题 BGM(替换原 60Hz drone + Em7 阴间氛围)
   *  - 大调进行 I-IV-V-I (C-F-G-C), 120bpm
   *  - 移动低音根音: C3-F3-G3-C3(非固定 drone), 跟随和弦进行
   *  - 三角波琶音: 各和弦 根音-三音-五音-八度(8 分音符)
   *  - 正弦波英雄旋律: C5 G4 A4 G4 C5 E5 D5 C5(四分音符, playLevelUp 模板)
   */
  startBGM() {
    this._ensureContext();
    if (this._bgmRunning) return;
    this._bgmRunning = true;      const ctx = this._ensureContext();
    const now = ctx.currentTime;

    // C 大调 I-IV-V-I 和弦进行(根音 + 升序琶音 根音-三音-五音-八度)
    this._chords = [
      { root: 130.81, arp: [261.63, 329.63, 392.00, 523.25] }, // C (I)  C4-E4-G4-C5
      { root: 174.61, arp: [349.23, 440.00, 523.25, 698.46] }, // F (IV) F4-A4-C5-F5
      { root: 196.00, arp: [392.00, 493.88, 587.33, 783.99] }, // G (V)  G4-B4-D5-G5
      { root: 130.81, arp: [261.63, 329.63, 392.00, 523.25] }, // C (I)
    ];
    // 英雄旋律线(正弦, playLevelUp C5-E5-G5 模板的延长版本)
    this._melodyFreqs = [523.25, 392.00, 440.00, 392.00, 523.25, 659.26, 587.33, 523.25];

    // 移动低音根音: 跟随 C-F-G-C 进行(不再固定 60Hz drone)
    const bassOsc = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bassOsc.type = 'sine';
    bassOsc.frequency.value = this._chords[0].root;
    bassGain.gain.value = this._bgmVolume * 0.18;
    bassOsc.connect(bassGain);
    bassGain.connect(this._masterGain!);
    bassOsc.start(now);
    this._bgmNodes.push(bassOsc, bassGain);

    // 低音节奏脉冲(120bpm 四分音符, 进行曲式)
    const pulseGain = ctx.createGain();
    pulseGain.gain.value = 0;
    bassOsc.connect(pulseGain);
    pulseGain.connect(this._masterGain!);
    this._bgmNodes.push(pulseGain);

    // T30: 时钟驱动前瞻调度(替代原 3 个 setTimeout 自链)
    // 先排满第一小节,之后由 scheduleNextBar 的单定时器按音频时钟续排。
    this._bgmTimers = [];
    this._nextBarScheduled = false;
    this._bgmDamp = false;
    this._bassOsc = bassOsc;
    this._pulseGain = pulseGain;
    // 小节时长 = 4 和弦 × 4 个 8 分音符 × 0.25s = 4.0s(C-F-G-C 全循环)
    this._barDur = 0.25 * this._chords[0].arp.length * this._chords.length;
    this._nextBarTime = now; // 第一小节立即从当前音频时钟开始
    this.scheduleNextBar();
  }

  /**
   * 时钟驱动前瞻调度:单定时器链,由 ctx.currentTime 驱动。
   * 仅当下一小节起始落在前瞻窗口内才排程(_nextBarScheduled + 时间比较,
   * 重复调用不叠加排程);主线程被饿死时,已排好的音符照常按音频时钟播放,
   * 不再产生"每 500ms 强制重排"的嘟嘟故障音;恢复后调度自然接续。
   */
  scheduleNextBar() {
    if (!this._bgmRunning) return;
    if (this._nextBarScheduled) return;
    this._nextBarScheduled = true;      const ctx = this._ensureContext();
    if (!ctx) { this._nextBarScheduled = false; return; }

    // ─── 冻结降载(_bgmDamp)─────────────────────────────────
    // fps < _dampFpsThreshold(约 15)时由 setFrameStats/onFrameBudgetExceeded 置位降载:
    // 暂停下一小节排程,期间每 2s 慢速重试(_armBgmTimer(2000));
    // 超出 3s 降载期限(_dampDeadline)后自动恢复排程。
    // 由此产生的音乐停顿是"有意的"主线程过载权衡:避免 RAF 循环被饿死时
    // 继续按音频时钟排程造成节拍错乱。修复它需要重构排程器,不应直接"修掉"该行为。
    if (this._bgmDamp) {
      if (performance.now() < this._dampDeadline) {
        this._armBgmTimer(2000);
        return;
      }
      this._bgmDamp = false; // 降载超时,自动恢复调度
    }

    const now = ctx.currentTime;
    if (this._nextBarTime <= now + this._lookahead) {
      // 冻结恢复后 _nextBarTime 可能落在过去:钳到当前音频时钟,自然接续
      const start = Math.max(this._nextBarTime, now);
      this._scheduleBar(start);
      this._nextBarTime = start + this._barDur;
    }
    this._armBgmTimer(this._schedTimerMs);
  }

  /** 挂一个调度定时器并登记到 _bgmTimers(stopBGM 可统一清除) */
  _armBgmTimer(delayMs: any) {
    const id = setTimeout(() => {
      this._nextBarScheduled = false;
      this.scheduleNextBar();
    }, delayMs);
    this._bgmTimers.push(id);
  }

  /**
   * 排满一小节(C-F-G-C):低音脉冲 8 个、和弦琶音 16 个、旋律 8 个,
   * osc.start(t)/stop(t+dur) 全部按音频时钟绝对时间定排。
   */
  _scheduleBar(startTime: any) {
    if (!this._bgmRunning) return;      const ctx = this._ensureContext();
    if (!ctx || !this._bassOsc || !this._pulseGain) return;
    const beat = 0.5; // 120bpm 四分音符
    const eighth = 0.25; // 八分音符
    const chordDur = eighth * this._chords[0].arp.length; // 每和弦 1.0s

    // 低音节奏脉冲:整小节 8 个脉冲一次性按音频时钟排布(替代 0.5s setTimeout 自链)
    const pulseGain = this._pulseGain;
    pulseGain.gain.cancelScheduledValues(startTime);
    for (let i = 0; i < 8; i++) {
      const t = startTime + i * beat;
      pulseGain.gain.setValueAtTime(0, t);
      pulseGain.gain.linearRampToValueAtTime(this._bgmVolume * 0.15, t + 0.02);
      pulseGain.gain.exponentialRampToValueAtTime(0.001, t + beat);
    }

    // 和弦琶音: 根音-三音-五音-八度, 8 分音符;低音根音跟随和弦进行
    const bassOsc = this._bassOsc;
    this._chords.forEach((chord: any, ci: any) => {
      bassOsc.frequency.setValueAtTime(chord.root, startTime + ci * chordDur);
      chord.arp.forEach((freq: any, ni: any) => {
        const t = startTime + ci * chordDur + ni * eighth;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(this._bgmVolume * 0.14, t);
        gain.gain.setValueAtTime(this._bgmVolume * 0.14, t + eighth * 0.7);
        gain.gain.exponentialRampToValueAtTime(0.001, t + eighth);
        osc.connect(gain);
        gain.connect(this._masterGain!);
        osc.start(t);
        osc.stop(t + eighth + 0.01);
        // 音符节点 stop 后 disconnect,防止节点滞留(T30)
        osc.onended = () => {
          try { osc.disconnect(); } catch (e) { /* 已停止 */ }
          try { gain.disconnect(); } catch (e) { /* 已停止 */ }
        };
      });
    });

    // 英雄旋律线(正弦, 四分音符)
    const noteDur = 0.5;
    this._melodyFreqs.forEach((freq: any, i: any) => {
      const t = startTime + i * noteDur;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(this._bgmVolume * 0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + noteDur);
      osc.connect(gain);
      gain.connect(this._masterGain!);
      osc.start(t);
      osc.stop(t + noteDur + 0.01);
      osc.onended = () => {
        try { osc.disconnect(); } catch (e) { /* 已停止 */ }
        try { gain.disconnect(); } catch (e) { /* 已停止 */ }
      };
    });
  }

  stopBGM() {
    this._bgmRunning = false;
    // 清空所有挂起的调度定时器,防止 stop 后调度链继续排程(T30-D)
    this._bgmTimers.forEach(id => clearTimeout(id));
    this._bgmTimers = [];
    this._nextBarScheduled = false;      const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 淡出低音增益
    const bassGain = this._bgmNodes[1]; // 第二个节点是 bassGain
    if (bassGain) {
      bassGain.gain.cancelScheduledValues(now);
      bassGain.gain.setValueAtTime(bassGain.gain.value, now);
      bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    }

    // 淡出后停止所有振荡器
    setTimeout(() => {
      this._bgmNodes.forEach(node => {
        try { node.stop(); } catch (e) { /* 已停止或为增益节点 */ }
      });
      this._bgmNodes = [];
      this._bassOsc = null;
      this._pulseGain = null;
    }, 400);
  }

  // ─── 冻结降载(T30-B):帧耗时超预算时暂停 BGM 小节调度 ───
  /**
   * 帧耗时超预算时调用(如 game 循环检测到单帧耗时 > 100ms):
   * 暂停下一小节调度,已排好的音符照常播放;降载时限过后自动续排。
   * 可配合 setFrameStats(fps) 精确控制恢复时机;不接入也能自愈。
   */
  onFrameBudgetExceeded() {
    if (!this._bgmRunning) return;
    this._bgmDamp = true;
    this._dampDeadline = performance.now() + 3000;
  }

  /**
   * 帧率回馈(可选接入):game 循环每帧调用 setFrameStats(fps)。
   * fps 低于阈值(_dampFpsThreshold)时暂停 BGM 小节调度;
   * 帧率恢复后自动续排下一小节。
   */
  setFrameStats(fps: any) {
    if (!this._bgmRunning) return;
    // 帧率回馈降载:fps < _dampFpsThreshold(约 15)时暂停 BGM 下一小节排程
    // (_bgmDamp 置位并设 3s 降载期限 _dampDeadline),期间 scheduleNextBar 只做 2s 慢速重试;
    // 帧率恢复后立即解除降载并续排下一小节。
    // 卡顿期间的音乐停顿是有意的主线程过载权衡(避免 RAF 被饿死时继续排程造成节拍错乱),
    // 属已知行为,修复需重构排程器,不要直接"修掉"。
    if (fps < this._dampFpsThreshold) {
      this._bgmDamp = true;
      this._dampDeadline = performance.now() + 3000;
    } else if (this._bgmDamp) {
      this._bgmDamp = false;
      this.scheduleNextBar();
    }
  }

  setBGMVolume(v: any) {
    this._bgmVolume = Math.max(0, Math.min(1, v));
    // 若正在播放则更新低音增益
    if (this._bgmRunning && this._bgmNodes.length >= 2) {
      const bassGain = this._bgmNodes[1];
      bassGain.gain.value = this._bgmVolume * 0.18;
    }
  }

  // ─── SFX: 流派终极技能音效 ──────────────────────────────────
  /**
   * 播放流派专属终极技能音效
   * @param {string} factionId - 流派ID
   */
  playFactionUltimate(factionId: any) {
    switch (factionId) {
      case 'gravity':
        // 重力流：深沉低频轰鸣 + 下降音调
        this._playTone('sine', 120, 30, 0.8, 0.15);
        this._playTone('triangle', 80, 20, 0.6, 0.1);
        this._playNoise(0.3, 0.08, 200);
        break;
      case 'void':
        // 虚空流：空灵回响 + 诡异嗡鸣
        this._playTone('sine', 200, 180, 1.0, 0.12);
        this._playTone('sine', 300, 280, 0.8, 0.08);
        this._playNoise(0.5, 0.06, 400);
        break;
      case 'thunder':
        // 雷电流：雷电劈裂声
        this._playNoise(0.15, 0.18, 6000);
        this._playTone('sawtooth', 1500, 100, 0.2, 0.12);
        this._playTone('square', 800, 50, 0.15, 0.1);
        break;
      case 'wind':
        // 风之流：疾风呼啸
        this._playNoise(0.6, 0.1, 2000);
        this._playTone('sine', 600, 1200, 0.4, 0.06);
        break;
      case 'shadow':
        // 暗影流：暗影低语
        this._playTone('sine', 150, 100, 0.5, 0.1);
        this._playTone('triangle', 200, 150, 0.4, 0.08);
        this._playNoise(0.3, 0.04, 800);
        break;
      case 'holy':
        // 圣光流：圣洁钟声和弦
        this._playTone('sine', 523, 523, 0.6, 0.12); // C5
        this._playTone('sine', 659, 659, 0.5, 0.1);  // E5
        this._playTone('sine', 784, 784, 0.4, 0.08);  // G5
        break;
      case 'blood':
        // 血祭流：血红脉冲
        this._playTone('sawtooth', 100, 80, 0.4, 0.12);
        this._playTone('sine', 60, 40, 0.6, 0.15);
        this._playNoise(0.2, 0.08, 1500);
        break;
      case 'magnet':
        // 磁力流：电磁嗡鸣
        this._playTone('sine', 180, 220, 0.5, 0.1);
        this._playTone('triangle', 360, 440, 0.4, 0.08);
        this._playTone('square', 90, 110, 0.3, 0.06);
        break;
      case 'mirror':
        // 镜之流：玻璃碎裂 + 反射回音
        this._playNoise(0.15, 0.14, 8000);
        this._playTone('sine', 1200, 800, 0.3, 0.1);
        this._playTone('sine', 800, 1200, 0.25, 0.08);
        break;
      case 'time':
        // 时之流：时空扭曲
        this._playTone('sine', 400, 200, 0.7, 0.1);
        this._playTone('triangle', 600, 300, 0.5, 0.08);
        this._playTone('sine', 300, 600, 0.4, 0.06);
        break;
      case 'fury':
        // 狂怒流：怒吼爆发
        this._playTone('sawtooth', 200, 80, 0.4, 0.15);
        this._playNoise(0.3, 0.12, 3000);
        this._playTone('square', 150, 60, 0.3, 0.1);
        break;
      case 'luck':
        // 幸运流：幸运叮当声
        this._playTone('sine', 800, 1200, 0.15, 0.1);
        this._playTone('sine', 1000, 1500, 0.12, 0.08);
        this._playTone('sine', 1200, 1800, 0.1, 0.06);
        break;
      case 'sonic':
        // 音波流：音爆冲击
        this._playNoise(0.2, 0.15, 5000);
        this._playTone('sine', 1000, 200, 0.3, 0.12);
        this._playTone('square', 500, 100, 0.25, 0.1);
        break;
      case 'minion':
        // 魔仆流：魔仆召唤
        this._playTone('sawtooth', 150, 300, 0.4, 0.1);
        this._playTone('triangle', 200, 400, 0.35, 0.08);
        this._playNoise(0.2, 0.06, 2000);
        break;
      case 'data':
        // 数据流：数据流脉冲
        this._playTone('square', 800, 1200, 0.1, 0.08);
        this._playTone('square', 1000, 1500, 0.08, 0.06);
        this._playTone('sine', 600, 900, 0.15, 0.1);
        break;
    }
  }

  // ─── SFX: Boss出场音效 ──────────────────────────────────────
  /**
   * 播放Boss出场音效
   * @param {string} bossId - Boss ID
   */
  playBossEntrance(bossId: any) {
    this._ensureContext();
    if (this._muted) return;      const ctx = this._ensureContext();
    const now = ctx.currentTime;

    switch (bossId) {
      case 'boss_tank':
        // 钢铁巨兽：沉重脚步 + 金属撞击
        this._playTone('sine', 60, 40, 0.8, 0.15);
        this._playNoise(0.4, 0.12, 500);
        this._playTone('triangle', 100, 60, 0.6, 0.1);
        break;
      case 'boss_summoner':
        // 召唤之主：魔法阵启动 + 召唤光环
        this._playTone('sine', 300, 600, 0.5, 0.1);
        this._playTone('triangle', 400, 800, 0.4, 0.08);
        this._playTone('sine', 500, 1000, 0.3, 0.06);
        this._playNoise(0.3, 0.06, 2000);
        break;
      case 'boss_dragon':
        // 龙王：龙啸 + 火焰呼吸
        this._playTone('sawtooth', 150, 80, 0.6, 0.15);
        this._playNoise(0.5, 0.12, 1500);
        this._playTone('sawtooth', 200, 100, 0.4, 0.1);
        break;
      case 'boss_phantom':
        // 幽灵领主：幽灵低语 + 空间扭曲
        this._playTone('sine', 200, 150, 0.7, 0.1);
        this._playTone('triangle', 150, 100, 0.6, 0.08);
        this._playNoise(0.4, 0.06, 800);
        break;
      case 'boss_void':
        // 虚空领主：虚空坍缩 + 次元撕裂
        this._playTone('sine', 80, 30, 1.0, 0.18);
        this._playTone('triangle', 120, 40, 0.8, 0.12);
        this._playNoise(0.6, 0.1, 600);
        this._playTone('sawtooth', 200, 50, 0.5, 0.1);
        break;
      default:
        // 通用Boss出场
        this.playBossWarning();
        break;
    }
  }

  // ─── SFX: Boss受击音效 ──────────────────────────────────────
  /**
   * 播放Boss受击音效(短促低频重击 + 金属噪声)。
   * 调用方已在敌人侧做 150ms 节流,此处仅负责发声。
   */
  playBossHit() {
    this._ensureContext();
    if (this._muted) return;
    // 若 AudioContext 创建失败,直接退出(M4)
    if (!this._ctx) return;
    // 低频重击 + 短促噪声(共享 bossHit 并发额度,防刷屏)
    this._playTone('sawtooth', 180, 90, 0.08, 0.18, 'bossHit');
    this._playNoise(0.06, 0.08, 1200, 'bossHit');
  }

  // ─── 恢复(用户手势恢复) ─────────────────────────
  resume() {
    if (this._ctx && this._ctx.state === 'suspended') {
      this._ctx.resume();
    }
  }
}

// 导出单例


/** 全局单例（legacy 通过 window.audio 访问）。 */
export const audio = new AudioManager();
