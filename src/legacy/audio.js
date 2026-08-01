/**
 * STG 游戏 - 程序化音频系统
 * 无外部音频文件,所有声音均由 Web Audio API 生成。
 * 
 * 全局对象: window.audio = new AudioManager()
 * (为满足自动播放策略,AudioContext 在首次用户交互时创建)
 */

class AudioManager {
  constructor() {
    this._ctx = null;
    this._masterGain = null;
    this._muted = false;
    this._volume = 0.3;
    this._bgmNodes = [];
    this._bgmRunning = false;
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
      if (typeof window === 'undefined' || !window.SettingsManager ||
          typeof window.SettingsManager.load !== 'function') return;
      const s = window.SettingsManager.load();
      if (!s) return;
      if (typeof s.masterVolume === 'number') this._volume = Math.max(0, Math.min(1, s.masterVolume));
      if (typeof s.musicVolume === 'number') this._bgmVolume = Math.max(0, Math.min(1, s.musicVolume));
      if (typeof s.sfxVolume === 'number') this._sfxVolume = Math.max(0, Math.min(1, s.sfxVolume));
    } catch (e) {
      // 设置读取失败时保持引擎默认音量
    }
  }

  // ─── 惰性初始化 ───────────────────────────────────────────────
  _ensureContext() {
    if (this._ctx) return;
    this._ctx = new (window.AudioContext || window.webkitAudioContext)();
    this._masterGain = this._ctx.createGain();
    this._masterGain.gain.value = this._volume;
    this._masterGain.connect(this._ctx.destination);
    this._initialized = true;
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
  _sfxAcquire(key) {
    if (!key) return true;
    const n = (this._activeSfx[key] || 0) + 1;
    if (n > this._sfxLimit) return false;
    this._activeSfx[key] = n;
    return true;
  }

  _sfxRelease(key) {
    if (!key) return;
    if (this._activeSfx[key] > 0) this._activeSfx[key]--;
  }

  /** 基于振荡器的简单音效(带频率扫描) */
  _playTone(type, startFreq, endFreq, duration, vol, sfxKey) {
    this._ensureContext();
    if (this._muted) return;
    // 若 AudioContext 创建失败(_ctx 为 null),应在获取信号量之前退出,以免
    // 并发计数器永远卡住(M4)。
    if (!this._ctx) return;
    if (!this._sfxAcquire(sfxKey)) return;
    try {
      const ctx = this._ctx;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(startFreq, 0.01), now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 0.01), now + duration);
      gain.gain.setValueAtTime(vol * this._sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(this._masterGain);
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
  _playNoise(duration, vol, filterCutoff, sfxKey) {
    this._ensureContext();
    if (this._muted) return;
    // 若 AudioContext 不可用,在获取信号量之前退出(M4)。
    if (!this._ctx) return;
    if (!this._sfxAcquire(sfxKey)) return;
    try {
      const ctx = this._ctx;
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

      gain.connect(this._masterGain);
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
  playShoot() {
    this._playTone('square', 800, 400, 0.05, 0.08, 'shoot');
  }

  playExplosion() {
    this._playNoise(0.2, 0.12, 1000, 'explosion');
  }

  /** C2: 暴击时更高音调的重击音 */
  playCrit() {
    this._ensureContext();
    if (this._muted) return;
    if (!this._sfxAcquire('crit')) return;
    var ctx = this._ctx;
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
    gain.connect(this._masterGain);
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
    noiseGain.connect(this._masterGain);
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
    if (this._muted) return;
    const ctx = this._ctx;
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
    gain.connect(this._masterGain);

    // 第 2 层: 超低音重击
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(20, now + duration);
    oscGain.gain.setValueAtTime(0.2, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(oscGain);
    oscGain.connect(this._masterGain);

    source.start(now);
    source.stop(now + duration + 0.01);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  playHit() {
    this._playTone('sine', 1000, 200, 0.03, 0.1, 'hit');
  }

  playPickup() {
    this._playTone('sine', 400, 800, 0.1, 0.1, 'pickup');
  }

  playLevelUp() {
    this._ensureContext();
    if (this._muted) return;
    const ctx = this._ctx;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
    const noteDuration = 0.1;

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = now + i * noteDuration;
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + noteDuration);
      osc.connect(gain);
      gain.connect(this._masterGain);
      osc.start(t);
      osc.stop(t + noteDuration + 0.01);
    });
  }

  playGameOver() {
    this._playTone('sawtooth', 400, 100, 0.6, 0.12);
  }

  playBossWarning() {
    this._ensureContext();
    if (this._muted) return;
    const ctx = this._ctx;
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
      gain.connect(this._masterGain);
      osc.start(t);
      osc.stop(t + beepDuration + 0.01);
    }
  }

  playSelect() {
    this._playTone('sine', 600, 600, 0.02, 0.06);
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
    this._bgmRunning = true;

    const ctx = this._ctx;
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
    bassGain.connect(this._masterGain);
    bassOsc.start(now);
    this._bgmNodes.push(bassOsc, bassGain);

    // 低音节奏脉冲(120bpm 四分音符, 进行曲式)
    const pulseGain = ctx.createGain();
    pulseGain.gain.value = 0;
    bassOsc.connect(pulseGain);
    pulseGain.connect(this._masterGain);
    this._bgmNodes.push(pulseGain);
    this._scheduleBassPulse(pulseGain, now);

    // 大调琶音(8 分音符) + 低音根音随和弦变化
    this._scheduleArp(bassOsc, now);

    // 英雄旋律线(正弦, 四分音符)
    this._scheduleMelody(now);
  }

  _scheduleBassPulse(pulseGain, startTime) {
    if (!this._bgmRunning) return;
    const ctx = this._ctx;
    const now = ctx.currentTime;
    const beatDuration = 0.5; // 120bpm 下的四分音符

    pulseGain.gain.cancelScheduledValues(now);
    pulseGain.gain.setValueAtTime(0, now);
    pulseGain.gain.linearRampToValueAtTime(this._bgmVolume * 0.15, now + 0.02);
    pulseGain.gain.exponentialRampToValueAtTime(0.001, now + beatDuration);

    setTimeout(() => this._scheduleBassPulse(pulseGain, startTime), beatDuration * 1000);
  }

  _scheduleArp(bassOsc, startTime) {
    if (!this._bgmRunning) return;
    const ctx = this._ctx;
    const now = ctx.currentTime;
    const eighth = 0.25; // 120bpm 下的八分音符
    const chordDur = eighth * this._chords[0].arp.length; // 4 个 8 分音符 = 每和弦 1.0s
    const loopDur = chordDur * this._chords.length; // C-F-G-C 全循环 4.0s

    this._chords.forEach((chord, ci) => {
      // 低音根音跟随和弦进行(非固定 drone)
      bassOsc.frequency.setValueAtTime(chord.root, now + ci * chordDur);
      // 和弦琶音: 根音-三音-五音-八度, 8 分音符
      chord.arp.forEach((freq, ni) => {
        const t = now + ci * chordDur + ni * eighth;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(this._bgmVolume * 0.14, t);
        gain.gain.setValueAtTime(this._bgmVolume * 0.14, t + eighth * 0.7);
        gain.gain.exponentialRampToValueAtTime(0.001, t + eighth);
        osc.connect(gain);
        gain.connect(this._masterGain);
        osc.start(t);
        osc.stop(t + eighth + 0.01);
      });
    });

    setTimeout(() => this._scheduleArp(bassOsc, startTime), loopDur * 1000);
  }

  _scheduleMelody(startTime) {
    if (!this._bgmRunning) return;
    const ctx = this._ctx;
    const now = ctx.currentTime;
    const noteDur = 0.5; // 120bpm 下的四分音符
    const loopDur = noteDur * this._melodyFreqs.length; // 4.0s, 对齐 C-F-G-C 循环

    this._melodyFreqs.forEach((freq, i) => {
      const t = now + i * noteDur;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(this._bgmVolume * 0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + noteDur);
      osc.connect(gain);
      gain.connect(this._masterGain);
      osc.start(t);
      osc.stop(t + noteDur + 0.01);
    });

    setTimeout(() => this._scheduleMelody(startTime), loopDur * 1000);
  }

  stopBGM() {
    this._bgmRunning = false;
    const ctx = this._ctx;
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
    }, 400);
  }

  setBGMVolume(v) {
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
  playFactionUltimate(factionId) {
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

  // ─── SFX: 新武器射击音效 ────────────────────────────────────
  /**
   * 播放武器专属射击音效
   * @param {string} weaponId - 武器ID
   */
  playWeaponShoot(weaponId) {
    switch (weaponId) {
      case 'missile':
        // 导弹：推进器点火
        this._playNoise(0.15, 0.1, 2000);
        this._playTone('sawtooth', 200, 100, 0.12, 0.08);
        break;
      case 'needle':
        // 针弹：极速穿刺
        this._playTone('sine', 2000, 1500, 0.04, 0.06);
        break;
      case 'gravityWell':
        // 重力井：引力波
        this._playTone('sine', 150, 80, 0.3, 0.1);
        this._playTone('triangle', 100, 50, 0.25, 0.08);
        break;
      case 'flame':
        // 火焰喷射：灼烧声
        this._playNoise(0.1, 0.08, 3000);
        this._playTone('sawtooth', 300, 200, 0.08, 0.06);
        break;
      case 'shuriken':
        // 手里剑：旋转飞出
        this._playTone('square', 600, 400, 0.08, 0.07);
        this._playNoise(0.05, 0.05, 4000);
        break;
      case 'voidRift':
        // 虚空裂隙：空间撕裂
        this._playTone('sine', 100, 200, 0.2, 0.1);
        this._playNoise(0.15, 0.08, 1000);
        this._playTone('triangle', 80, 160, 0.18, 0.06);
        break;
      case 'lightningBolt':
        // 雷电：电击声
        this._playNoise(0.08, 0.12, 7000);
        this._playTone('square', 1200, 400, 0.06, 0.1);
        break;
      case 'iceShard':
        // 冰晶：冰冻碎裂
        this._playTone('sine', 1500, 800, 0.1, 0.08);
        this._playNoise(0.06, 0.06, 6000);
        break;
      case 'rocketBarrage':
        // 火箭弹幕：多发火箭齐射
        this._playNoise(0.2, 0.12, 1500);
        this._playTone('sawtooth', 300, 100, 0.18, 0.1);
        this._playTone('square', 200, 80, 0.15, 0.08);
        break;
      case 'photonBeam':
        // 光子束：高频能量束
        this._playTone('sine', 1800, 2000, 0.08, 0.06);
        this._playTone('triangle', 1200, 1400, 0.06, 0.05);
        break;
      default:
        this.playShoot();
        break;
    }
  }

  // ─── SFX: Boss出场音效 ──────────────────────────────────────
  /**
   * 播放Boss出场音效
   * @param {string} bossId - Boss ID
   */
  playBossEntrance(bossId) {
    this._ensureContext();
    if (this._muted) return;
    const ctx = this._ctx;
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
window.audio = new AudioManager();
