/**
 * verify-storage-managers.mjs — 6 个存储管理器
 *
 * src/legacy/storage.js（1229 行）→ src/data/storage-managers.ts 是
 * **程序化转换**（见 tools/migrate-storage-managers.mjs），逻辑一行未改。
 *
 * 本门禁的第一要务是**存储格式不变**：
 *   这些管理器有的存 `{v,d,c}` 包装（版本 + base64 + 校验和），
 *   有的存裸 JSON。格式一变，所有玩家存档会**静默失效**
 *   （load 里解析失败 → 返回默认值，表现为"我的数据没了"，且不报错、不掉帧）。
 *
 * 断言分组：
 *   A. 8 个管理器都在（6 个新迁 + 2 个旧门面），且各有 load/save
 *   B. 存储格式逐个核对：包装型 vs 裸 JSON，与迁移前一致
 *   C. 往返一致性：save 后 load 回来数据相同
 *   D. 容错：坏数据 / 缺 key / 空串 都不抛错，返回默认值
 *   E. 接线：globals 注入 __storageManagers、storage.js 是门面、全局名保留
 *
 * 用法: node tools/verify-storage-managers.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { tsToScript } from './ts-strip.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

const src = fs.readFileSync(path.join(root, 'src/data/storage-managers.ts'), 'utf8');
const legacySrc = fs.readFileSync(path.join(root, 'src/legacy/storage.js'), 'utf8');

const MANAGERS = [
  'LeaderboardManager',
  'UpgradeManager',
  'AchievementManager',
  'StatsManager',
  'UnlockManager',
  'SettingsManager',
];

// ==================================================================
//  A. 结构
// ==================================================================
{
  for (const name of MANAGERS) {
    assert(new RegExp(`export const ${name}: Record<string, any> = \\{`).test(src),
      `${name} 已导出`);
  }
  assert(/function __deps\(\)/.test(src), '存在 __deps() 单一取用点');

  /*
   * 每个管理器至少有"读"与"写"能力。
   *
   * ⚠️ 方法名不统一（原实现的历史形态，迁移不改）：
   *   读：load / _loadRaw
   *   写：save / _save / _saveRaw / saveScore / update
   * 所以断言"有读方法 + 有写方法"，而不是断言叫 load/save。
   * 第一版写死 load/save，导致 formats 全是 undefined —— 门禁的错。
   */
  for (const name of MANAGERS) {
    const at = src.indexOf(`export const ${name}`);
    const next = src.indexOf('export const ', at + 10);
    const body = src.slice(at, next < 0 ? undefined : next);
    const hasLoad = /\b(load|_loadRaw)\s*:\s*function/.test(body);
    const hasSave = /\b(save|_save|_saveRaw|saveScore|update)\s*:\s*function/.test(body);
    assert(hasLoad, `${name} 有读方法（load 或 _loadRaw）`);
    assert(hasSave, `${name} 有写方法（save/_save/_saveRaw/saveScore/update）`);
  }
}

// ==================================================================
//  E. 接线：storage.js 必须是门面（不再是完整实现）
// ==================================================================
{
  assert(/_managers\s*=\s*\(typeof window !== 'undefined' && window\.__storageManagers\)/.test(legacySrc),
    'storage.js 从 window.__storageManagers 取实现');

  for (const name of MANAGERS) {
    assert(new RegExp(`window\\.${name} = _managers\\.${name} \\|\\| \\{\\}`).test(legacySrc),
      `window.${name} 转发到 TS 实现（带空对象兜底）`);
  }

  // 旧的两个门面仍在
  assert(/window\.StorageManager = StorageManager;/.test(legacySrc),
    'window.StorageManager 仍保留（旧门面）');
  assert(/window\.WeaponLoadoutManager = WeaponLoadoutManager;/.test(legacySrc),
    'window.WeaponLoadoutManager 仍保留（旧门面）');

  /*
   * storage.js 应该显著变短（实现搬走了）。
   * 迁移前 1229 行，门面后约 320 行。这里用 600 作为宽松上界：
   * 目的是防"实现又被抄回来"，不是精确核对行数。
   */
  const lines = legacySrc.split('\n').length;
  assert(lines < 600,
    `storage.js 已瘦身为门面（${lines} 行 < 600；迁移前 1229 行）`);

  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  assert(/from '\.\.\/data\/storage-managers'/.test(globalsSrc),
    'globals.ts 从 src/data/storage-managers 导入');
  assert(/w\.__storageManagers\s*=/.test(globalsSrc),
    'globals.ts 注入 window.__storageManagers');
  for (const name of MANAGERS) {
    assert(new RegExp(`\\b${name}\\b`).test(globalsSrc), `globals 注入含 ${name}`);
  }
}

// ==================================================================
//  B/C/D. 行为：在 vm 里跑真实实现
// ==================================================================
{
  /** 内存版 localStorage。 */
  function makeStorage() {
    const map = new Map();
    return {
      map,
      getItem(k) { return map.has(k) ? map.get(k) : null; },
      setItem(k, v) { map.set(k, String(v)); },
      removeItem(k) { map.delete(k); },
    };
  }

  /**
   * 构造沙箱。
   *
   * 需要注入 __storageCore（safeStorage / crc32 / encodePayload / decodePayload）
   * 与 __versionedStore（VersionedStore 等）—— 这些在真实运行时由 globals.ts
   * 提供，门禁里用等价的最小实现。
   */
  function makeSandbox() {
    const store = makeStorage();
    const sandbox = {
      console: { warn: () => {}, log: () => {}, error: () => {} },
      isFinite, isNaN, parseInt, parseFloat, Math, Date, JSON,
      encodeURIComponent, decodeURIComponent, atob, btoa,
      // 内联回落路径用 unescape（历史实现），vm 里没有，必须补
      unescape, escape,
      window: {},
    };
    sandbox.window = sandbox;
    sandbox.localStorage = store;

    // crc32（与真实实现同算法，够用即可）
    const crcTable = (() => {
      const t = new Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[n] = c >>> 0;
      }
      return t;
    })();
    const crc32 = (str) => {
      let c = 0xFFFFFFFF;
      for (let i = 0; i < str.length; i++) c = crcTable[(c ^ str.charCodeAt(i)) & 0xFF] ^ (c >>> 8);
      return ((c ^ 0xFFFFFFFF) >>> 0).toString(16);
    };
    const encodePayload = (obj) => {
      try { return btoa(encodeURIComponent(JSON.stringify(obj))); } catch { return ''; }
    };
    const decodePayload = (b64) => {
      try { return JSON.parse(decodeURIComponent(atob(b64))); } catch { return null; }
    };

    sandbox.__storageCore = {
      safeStorage: store,
      crc32,
      encodePayload,
      decodePayload,
    };

    /*
     * 最小 VersionedStore —— 必须与**真实构造参数**一致。
     *
     * 真实契约（src/data/versioned-store.ts）：
     *   new VersionedStore({ key, version, checksum(data), defaultValue(), storage, warn })
     * 第一版我按 { key, version, defaults } 写，参数名对不上，于是 _store()
     * 建出来的实例 load 永远返回 undefined、save 也没写对 —— 门禁误报
     * "存储格式 none"。这不是实现的错，是桩写错了。
     */
    sandbox.__versionedStore = {
      VersionedStore: class {
        constructor(opts) {
          this.key = opts.key;
          this.version = opts.version;
          this._checksum = opts.checksum || (() => 'x');
          this._default = opts.defaultValue || (() => ({}));
          this.storage = opts.storage || store;
        }
        load() {
          const raw = this.storage.getItem(this.key);
          if (!raw) return this._default();
          try {
            const box = JSON.parse(raw);
            if (!box || typeof box !== 'object') return this._default();
            // 校验和验证：不匹配说明存档损坏或被改，回默认值
            if (box.c !== undefined) {
              let data;
              try { data = decodePayload(box.d); } catch { return this._default(); }
              let c;
              try { c = this._checksum(data); } catch { c = undefined; }
              if (c !== undefined && box.c !== c) return this._default();
              return data ?? this._default();
            }
            return this._default();
          } catch { return this._default(); }
        }
        save(data) {
          const d = encodePayload(data);
          let c;
          try { c = this._checksum(data); } catch { c = undefined; }
          this.storage.setItem(this.key, JSON.stringify({ v: this.version, d, c }));
          return true;
        }
        clear() { this.storage.removeItem(this.key); }
      },
      checksumEntries: () => 'x',
      checksumUpgrades: () => 'x',
      /*
       * 各管理器调的是各自的 checksum 函数（checksumSettings / checksumAchievements
       * / checksumStats / checksumUnlocks / checksumEntries / checksumUpgrades）。
       * 第一版只给了 checksumEntries/checksumUpgrades，其余管理器调 _checksum
       * 时抛错 → save 失败 → 检测到 bare/none，误报"格式漂移"。
       * 这里全部提供（返回稳定值即可，本门禁验的是格式不是校验算法）。
       */
      checksumSettings: () => 'cs',
      checksumAchievements: () => 'ca',
      checksumStats: () => 'cst',
      checksumUnlocks: () => 'cu',
      checksumLeaderboard: () => 'cl',
      encodeJson: (o) => JSON.stringify(o),
      decodeJson: (s) => { try { return JSON.parse(s); } catch { return null; } },
    };

    sandbox.GAME_CONFIG = {
      BALANCE: {},
      UPGRADES: {},
      ACHIEVEMENTS: [],
      UNLOCKS: [],
    };

    return sandbox;
  }

  const code = tsToScript(path.join(root, 'src/data/storage-managers.ts'),
    { expose: MANAGERS });

  const run = (sandbox) => {
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'storage-managers.js' });
    return sandbox;
  };

  // --- 全部管理器可用 ---
  {
    const sandbox = makeSandbox();
    let s;
    try { s = run(sandbox); } catch (e) { fail('求值抛错: ' + e.message); }

    if (s) {
      for (const name of MANAGERS) {
        assert(s[name] && typeof s[name] === 'object', `${name} 可取得`);
      }

      // --- C. 往返一致性（每个管理器都试 save → load） ---
      for (const name of MANAGERS) {
        const m = s[name];
        if (!m) continue;
        const saveFn = ['save', '_save', '_saveRaw'].find((n) => typeof m[n] === 'function');
        const loadFn = ['load', '_loadRaw'].find((n) => typeof m[n] === 'function');
        if (!saveFn || !loadFn) continue;

        let roundTripOk = true;
        let detail = '';
        try {
          const before = m[loadFn]();
          m[saveFn](before);
          const after = m[loadFn]();
          // 深比较（JSON 序列化后比字符串，避免引用差异）
          const a = JSON.stringify(before);
          const b = JSON.stringify(after);
          roundTripOk = a === b;
          if (!roundTripOk) detail = `before=${String(a).slice(0, 80)} after=${String(b).slice(0, 80)}`;
        } catch (e) {
          roundTripOk = false;
          detail = e.message;
        }
        assert(roundTripOk, `${name} save→load 往返一致${detail ? '（' + detail + '）' : ''}`);
      }

      // --- D. 容错：坏数据不抛错 ---
      for (const name of MANAGERS) {
        const m = s[name];
        if (!m || typeof m.load !== 'function') continue;
        let threw = false;
        try {
          // 往所有可能的 key 塞坏数据
          const keys = [m._KEY, m._key, m.key].filter(Boolean);
          for (const k of keys) sandbox.localStorage.setItem(k, '{{{broken');
          m.load();
        } catch (e) {
          threw = true;
        }
        assert(!threw, `${name} 遇坏数据不抛错（返回默认值）`);
      }
    }
  }

  // --- B. 存储格式核对 ---
  {
    /*
     * 逐个断言格式。判定依据：save 后**该管理器自己的 key** 存的是什么形态。
     *   · envelope：JSON 解析后含 v/d/c 三个字段（版本 + base64 + 校验和）
     *   · bare：解析后就是数据本身（裸 JSON）
     *
     * 第一版遍历了 localStorage 里所有 key，结果拿到的是别的管理器写的条目，
     * formats 全是 undefined —— 应该只看该管理器 _KEY 对应的那条。
     */
    const sandbox = makeSandbox();
    const s = run(sandbox);

    const formats = {};
    for (const name of MANAGERS) {
      const m = s[name];
      if (!m) { formats[name] = 'none'; continue; }

      /*
       * 方法名不统一（这是原实现的历史形态，迁移不改）：
       *   SettingsManager     : load / _save / update
       *   LeaderboardManager  : _loadRaw / _saveRaw / saveScore
       *   StatsManager 等     : load / save
       * 所以这里按优先级探测，而不是假定都叫 save。
       */
      const saveFn = ['save', '_save', '_saveRaw'].find((n) => typeof m[n] === 'function');
      const loadFn = ['load', '_loadRaw'].find((n) => typeof m[n] === 'function');
      if (!saveFn) { formats[name] = 'no-save-method'; continue; }

      const key = m._KEY;
      try {
        // 有 load 就先取一份当前值再写回，保证写的是合法数据
        const data = loadFn ? m[loadFn]() : undefined;
        if (data !== undefined) m[saveFn](data);
      } catch { /* 写失败则格式记 none */ }

      const raw = key ? sandbox.localStorage.getItem(key) : null;
      if (!raw) { formats[name] = 'none'; continue; }
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object'
            && 'v' in parsed && 'd' in parsed && 'c' in parsed) {
          formats[name] = 'envelope';
        } else {
          formats[name] = 'bare';
        }
      } catch {
        formats[name] = 'raw';
      }
    }

    console.log('    存储格式：' + Object.entries(formats).map(([k, v]) => `${k}=${v}`).join(', '));

    for (const name of MANAGERS) {
      assert(formats[name] !== 'none', `${name} save 确实写入存储（${formats[name]}）`);
    }

    /*
     * 格式快照：记录当前形态，将来改动会在这里显形。
     * 更新快照时必须同时写迁移（把旧存档转成新格式），否则玩家数据丢失。
     *
     * 这 6 个都走 VersionedStore，所以都是 envelope。如果哪天有人把某个
     * 改成裸 JSON（像 weapon-loadout 那样），这里会立刻报出来 ——
     * 而那正是需要写迁移的时刻。
     */
    const EXPECTED = {
      LeaderboardManager: 'envelope',
      UpgradeManager: 'envelope',
      AchievementManager: 'envelope',
      StatsManager: 'envelope',
      UnlockManager: 'envelope',
      SettingsManager: 'envelope',
    };
    for (const [name, want] of Object.entries(EXPECTED)) {
      const got = formats[name];
      if (got === want) {
        ok(`${name} 存储格式 = ${want}（与原实现一致）`);
      } else {
        fail(`${name} 存储格式漂移：期望 ${want}，实际 ${got}`
          + `（改格式必须同时写迁移，否则玩家存档静默失效）`);
      }
    }
  }
}

if (errors) {
  console.error(`\n${errors} storage-managers assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nStorage managers verification passed');
