// W4-42 UI audit b1/A13 — design-token verification.
// Asserts: (1) required tokens defined in :root of both CSS files,
//          (2) bare #ffdd00 / rgba(255,221,0,...) references halved vs baseline,
//          (3) token values match the original hardcoded colors (no drift).
// Usage: node tools/verify-design-tokens.mjs
import fs from 'node:fs';

const FILES = ['src/styles/main.css', 'src/styles/season-pass.css'];

// Baseline counts measured BEFORE tokenization (from git HEAD content).
const BASELINE = {
  'src/styles/main.css': { bareGold: 57, goldAlpha: 47 },
  'src/styles/season-pass.css': { bareGold: 5, goldAlpha: 0 },
};

// Required tokens and the exact original value they must hold.
const REQUIRED_TOKENS = {
  '--gold': '#ffdd00',
  '--gold-deep': '#ff8800',
  '--blue': '#44ddff',
  '--green': '#44ff44',
  '--red': '#ff4444',
  '--muted': '#888',
  '--muted-light': '#aaa',
  '--surface': 'rgba(255,255,255,0.05)',
  '--border': 'rgba(255,255,255,0.15)',
  '--white': '#fff',
  '--bg-base': '#000',
  '--bg-deep': '#050515',
  '--bg-panel': 'rgba(5,5,30,0.92)',
  '--bg-elevated': 'rgba(5,5,30,0.95)',
  '--bg-error': '#0a0a1a',
  '--bg-select': '#1a1a3a',
  '--s1': '4px', '--s2': '8px', '--s3': '12px', '--s4': '16px', '--s5': '20px', '--s6': '24px',
  '--r-sm': '6px', '--r-md': '8px', '--r-lg': '12px',
  '--t-fast': '0.12s', '--t-med': '0.2s', '--t-slow': '0.4s',
};

let failures = 0;
const fail = (msg) => { failures++; console.error('  FAIL: ' + msg); };
const ok = (msg) => console.log('  ok: ' + msg);

console.log('== Token definitions ==');
for (const file of FILES) {
  const src = fs.readFileSync(file, 'utf8');
  const rootMatch = src.match(/:root\s*\{([^}]*)\}/);
  if (!rootMatch) { fail(file + ': no :root block'); continue; }
  const rootBody = rootMatch[1];
  const defined = {};
  for (const m of rootBody.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) defined[m[1]] = m[2].trim();

  // 1) required tokens present + value-identical to original
  for (const [token, origValue] of Object.entries(REQUIRED_TOKENS)) {
    if (!(token in defined)) { fail(file + ': missing ' + token); continue; }
    const v = defined[token];
    if (v !== origValue) fail(file + ': ' + token + ' = ' + v + ' != ' + origValue);
  }
  ok(file + ': ' + Object.keys(defined).length + ' tokens defined, required values intact');
}

console.log('\n== Gold-reference reduction (bare #ffdd00 and rgba(255,221,0,...)) ==');
let totalBefore = 0, totalAfter = 0;
for (const file of FILES) {
  const src = fs.readFileSync(file, 'utf8');
  // strip :root block so token *definitions* are not counted as "bare references"
  const usage = src.replace(/:root\s*\{[^}]*\}/g, '');
  const bareGold = (usage.match(/#ffdd00/g) || []).length;
  const goldAlpha = (usage.match(/rgba\(\s*255\s*,\s*221\s*,\s*0\s*,/g) || []).length;
  const before = BASELINE[file].bareGold + BASELINE[file].goldAlpha;
  const after = bareGold + goldAlpha;
  totalBefore += before; totalAfter += after;
  console.log(`  ${file}: ${before} -> ${after} (bare ${BASELINE[file].bareGold}->${bareGold}, alpha ${BASELINE[file].goldAlpha}->${goldAlpha})`);
  if (after > before / 2) fail(file + ': gold references not halved (' + after + ' > ' + Math.floor(before / 2) + ')');
  else ok(file + ': gold references reduced by >= 50%');
}
console.log(`  TOTAL gold-family refs: ${totalBefore} -> ${totalAfter} (${(100 * (1 - totalAfter / totalBefore)).toFixed(1)}% reduction)`);
if (totalAfter > totalBefore / 2) fail('gold references not halved overall');
else ok('gold references halved overall');

console.log('\n== Dark-background unification (6 backgrounds -> --bg-* tokens) ==');
const bgLiteral = {
  '#050515': '--bg-deep', 'rgba(5,5,30,0.92)': '--bg-panel', 'rgba(5,5,30,0.95)': '--bg-elevated',
  '#0a0a1a': '--bg-error', '#1a1a3a': '--bg-select',
};
for (const file of FILES) {
  const usage = fs.readFileSync(file, 'utf8').replace(/:root\s*\{[^}]*\}/g, '');
  for (const [literal, token] of Object.entries(bgLiteral)) {
    const n = (usage.match(new RegExp(literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
    if (n > 0) fail(`${file}: ${literal} still used ${n}x (should be ${token})`);
  }
}
ok('6 dark backgrounds mapped to --bg-* tokens (only #000 remains for canvas body)');

console.log('\n== No accidental token self-reference ==');
for (const file of FILES) {
  const src = fs.readFileSync(file, 'utf8');
  const selfRef = src.match(/--([\w-]+)\s*:\s*var\(--\1\)/);
  if (selfRef) fail(file + ': self-referencing token ' + selfRef[0]);
}
ok('no self-referencing token definitions');

if (failures > 0) {
  console.error(`\nRESULT: FAILED (${failures} issue${failures > 1 ? 's' : ''})`);
  process.exit(1);
}
console.log('\nRESULT: PASS');
