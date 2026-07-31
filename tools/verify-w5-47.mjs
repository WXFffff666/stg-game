/**
 * W5-47 verification script — storage hardening.
 *
 * Loads the real src/legacy/storage.js in a sandboxed browser-like VM and
 * asserts:
 *   1. CRC-32 implementation matches the standard known vectors
 *      ("123456789" → 0xCBF43926, "The quick brown fox jumps over the lazy
 *      dog" → 0x414FA339, "" → 0x00000000).
 *   2. v2 save/load round-trips and restores learnedSkills as a Map.
 *   3. Old v1 saves (legacy XOR checksum) still load and are migrated.
 *   4. Tampered checksum / tampered payload data are rejected (return null).
 *   5. Corrupted v1 saves are rejected too.
 *   6. Future versions (v > _VERSION) are rejected.
 *   7. QuotaExceededError on setItem surfaces a toast/warning and does NOT
 *      silently fall back to memory.
 *   8. Non-quota setItem failures fall back to memory symmetrically (loadGame
 *      can read back what was written).
 *
 * Run: node tools/verify-w5-47.mjs
 * Exit code 0 = all checks green.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const storageSrc = readFileSync(join(root, 'src', 'legacy', 'storage.js'), 'utf8');

const failures = [];
function check(name, cond, detail) {
  if (cond) console.log(`  PASS  ${name}`);
  else { failures.push(name); console.log(`  FAIL  ${name}  ${detail || ''}`); }
}

// ------------------------------------------------------------------
//  Sandbox factory: browser globals storage.js depends on
// ------------------------------------------------------------------

function makeSandbox(localStorageImpl, extra = {}) {
  const sandbox = {
    console,
    btoa, atob, escape, unescape, encodeURIComponent, decodeURIComponent,
    Map, Date, Math, JSON, Object, Array, String, parseInt,
    localStorage: localStorageImpl,
    ...extra,
  };
  sandbox.window = sandbox; // storage.js exports to window.*
  vm.createContext(sandbox);
  vm.runInContext(storageSrc, sandbox);
  return sandbox;
}

function memoryLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
}

function quotaThrowingLocalStorage() {
  return {
    getItem: () => null,
    // The tiny init probe must succeed (real quota is hit by large saves only)
    setItem: (k) => {
      if (k === '__stg_test__') return;
      const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e;
    },
    removeItem: () => {},
  };
}

function genericThrowingLocalStorage() {
  return {
    getItem: () => null,
    setItem: () => { const e = new Error('storage disabled'); throw e; },
    removeItem: () => {},
  };
}

function encodeData(jsonStr) {
  return btoa(unescape(encodeURIComponent(jsonStr)));
}

// ------------------------------------------------------------------
//  Tests
// ------------------------------------------------------------------

// 1. CRC-32 known vectors
{
  const sb = makeSandbox(memoryLocalStorage());
  check('CRC32("") = 0x00000000', sb._crc32('') === 0x00000000,
    `got 0x${sb._crc32('').toString(16)}`);
  check('CRC32("123456789") = 0xCBF43926', sb._crc32('123456789') === 0xCBF43926,
    `got 0x${sb._crc32('123456789').toString(16)}`);
  check('CRC32("The quick brown fox jumps over the lazy dog") = 0x414FA339',
    sb._crc32('The quick brown fox jumps over the lazy dog') === 0x414FA339,
    `got 0x${sb._crc32('The quick brown fox jumps over the lazy dog').toString(16)}`);
}

// 2. v2 save/load round-trip (learnedSkills restored as Map)
{
  const sb = makeSandbox(memoryLocalStorage());
  const SM = sb.StorageManager;
  const state = {
    score: 1000, level: 5, xp: 42, kills: 10, gameTime: 120,
    faction: 'sol',
    learnedSkills: new Map([['rapidFire', 3], ['shield', 1]]),
  };
  check('v2 saveGame returns true', SM.saveGame(state) === true);
  const loaded = SM.loadGame();
  check('v2 save loads', loaded !== null);
  if (loaded) {
    check('v2 loaded score preserved', loaded.score === 1000, `got ${loaded.score}`);
    check('v2 learnedSkills restored as Map', loaded.learnedSkills instanceof Map);
    check('v2 learnedSkills values preserved',
      loaded.learnedSkills.get('rapidFire') === 3 && loaded.learnedSkills.get('shield') === 1);
  }
}

// 3. Old v1 save (legacy XOR checksum) loads + migrates
{
  const sb = makeSandbox(memoryLocalStorage());
  const SM = sb.StorageManager;
  const legacyState = {
    score: 500, level: 3, xp: 10, kills: 7, gameTime: 60, faction: 'sol',
    learnedSkills: [['shield', 1], ['rapidFire', 2]],
  };
  const payload = JSON.stringify({
    v: 1,
    d: encodeData(JSON.stringify(legacyState)),
    c: SM._checksumLegacy(legacyState),
  });
  sb.localStorage.setItem(SM._KEY, payload);
  const loaded = SM.loadGame();
  check('v1 old save loads', loaded !== null);
  if (loaded) {
    check('v1 loaded score preserved', loaded.score === 500, `got ${loaded.score}`);
    check('v1 learnedSkills restored as Map', loaded.learnedSkills instanceof Map);
    check('v1 learnedSkills values preserved',
      loaded.learnedSkills.get('rapidFire') === 2 && loaded.learnedSkills.get('shield') === 1);
  }
}

// 4a. Tampered checksum rejected
{
  const sb = makeSandbox(memoryLocalStorage());
  const SM = sb.StorageManager;
  SM.saveGame({ score: 1000, level: 5, xp: 42, kills: 10, gameTime: 120 });
  const payload = JSON.parse(sb.localStorage.getItem(SM._KEY));
  payload.c = (payload.c + 1) >>> 0;
  sb.localStorage.setItem(SM._KEY, JSON.stringify(payload));
  check('tampered checksum rejected (null)', SM.loadGame() === null);
}

// 4b. Tampered payload data rejected
{
  const sb = makeSandbox(memoryLocalStorage());
  const SM = sb.StorageManager;
  SM.saveGame({ score: 1000, level: 5, xp: 42, kills: 10, gameTime: 120 });
  const payload = JSON.parse(sb.localStorage.getItem(SM._KEY));
  payload.d = payload.d[0] === 'A' ? 'B' + payload.d.slice(1) : 'A' + payload.d.slice(1);
  sb.localStorage.setItem(SM._KEY, JSON.stringify(payload));
  check('tampered payload data rejected (null)', SM.loadGame() === null);
}

// 5. Corrupted v1 save rejected
{
  const sb = makeSandbox(memoryLocalStorage());
  const SM = sb.StorageManager;
  const legacyState = {
    score: 500, level: 3, xp: 10, kills: 7, gameTime: 60, faction: 'sol',
    learnedSkills: [['shield', 1]],
  };
  // Tamper: change score but keep the v1 checksum of the original state
  const tampered = Object.assign({}, legacyState, { score: 999 });
  const payload = JSON.stringify({
    v: 1,
    d: encodeData(JSON.stringify(tampered)),
    c: SM._checksumLegacy(legacyState),
  });
  sb.localStorage.setItem(SM._KEY, payload);
  check('corrupted v1 save rejected (null)', SM.loadGame() === null);
}

// 6. Future version rejected
{
  const sb = makeSandbox(memoryLocalStorage());
  const SM = sb.StorageManager;
  const payload = JSON.stringify({ v: 3, d: encodeData('{}'), c: 0 });
  sb.localStorage.setItem(SM._KEY, payload);
  check('v > _VERSION rejected (null)', SM.loadGame() === null);
}

// 7. QuotaExceededError → toast/warning, NO silent memory fallback
{
  let toastShown = false;
  let warned = false;
  const sb = makeSandbox(quotaThrowingLocalStorage(), {
    ui: { showToast: () => { toastShown = true; } },
    console: Object.assign(Object.create(console), {
      warn: (...a) => { warned = true; console.warn(...a); },
    }),
  });
  const SM = sb.StorageManager;
  check('quota write did not throw through to saveGame (wrapper swallows)',
    SM.saveGame({ score: 1 }) === true);
  check('quota error surfaced as toast', toastShown === true);
  check('quota error logged a warning', warned === true);
  check('quota write NOT silently kept in memory', SM.loadGame() === null);
}

// 8. Non-quota failure → symmetric memory fallback (loadGame reads it back)
{
  const sb = makeSandbox(genericThrowingLocalStorage());
  const SM = sb.StorageManager;
  check('generic failure saveGame returns true (memory fallback)',
    SM.saveGame({ score: 777, level: 2 }) === true);
  const loaded = SM.loadGame();
  check('memory-fallback save is readable back (symmetric)', loaded !== null && loaded.score === 777);
}

// ------------------------------------------------------------------
//  Report
// ------------------------------------------------------------------

if (failures.length) {
  console.log(`\n${failures.length} check(s) FAILED: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nAll W5-47 storage checks passed');
