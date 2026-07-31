/**
 * Talent-tree CSS audit (W4b-45) — asserts the visual redesign is CSS-driven:
 * connectors are styled via CSS (no inline div styles), the selected glow uses
 * --branch-color, and no inline visual styles remain in the talent-tree code path.
 * Usage: node tools/verify-talent-tree-css.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const ui = fs.readFileSync(path.join(root, 'src/legacy/ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/styles/main.css'), 'utf8');

let errors = 0;

function fail(msg) {
  console.error('FAIL:', msg);
  errors++;
}

function pass(msg) {
  console.log('PASS:', msg);
}

// Slice the two talent-tree functions: _buildTalentTree(...) up to the next method.
const treeStart = ui.indexOf('_buildTalentTree(branchId) {');
const treeEnd = ui.indexOf('\n  _updateTalentPointsDisplay() {');
if (treeStart < 0 || treeEnd < 0 || treeEnd <= treeStart) {
  fail('could not locate talent-tree functions in ui.js');
  process.exit(1);
}
const treeCode = ui.slice(treeStart, treeEnd);

// --- 1. Connector is CSS-driven: no inline styles on the connector div ---
if (/connector\.style\./.test(treeCode)) {
  fail('connector still receives inline styles (connector.style.*)');
} else {
  pass('connector has no inline style writes');
}
if (!/talent-connector/.test(css)) {
  fail('no .talent-connector rule in main.css');
} else {
  pass('.talent-connector rule exists in main.css');
}

// --- 2. Selected glow uses --branch-color, 12px, and ultimate pulse exists ---
const selectedRule = css.match(/\.talent-node\.selected\s*\{[^}]*\}/);
if (!selectedRule) {
  fail('no .talent-node.selected rule');
} else if (!/box-shadow:\s*0 0 12px\s+var\(--branch-color/.test(selectedRule[0])) {
  fail('.talent-node.selected box-shadow is not "0 0 12px var(--branch-color)"');
} else {
  pass('.talent-node.selected uses box-shadow: 0 0 12px var(--branch-color)');
}
if (!/talentUltimatePulse/.test(css)) {
  fail('no talentUltimatePulse keyframes');
} else {
  pass('ultimate pulse keyframes (talentUltimatePulse) exist');
}
if (!/\.talent-node\.ultimate\s*\{[^}]*animation:\s*talentUltimatePulse/.test(css)) {
  fail('.talent-node.ultimate does not run talentUltimatePulse');
} else {
  pass('.talent-node.ultimate runs the slow pulse animation');
}

// --- 3. No inline visual style residue inside the talent-tree code path ---
// Allowed: custom-property token (--branch-color) and textContent/classList.
const inlinePatterns = [
  /style\.cssText/, /style\.borderColor/, /style\.boxShadow/, /style\.background/,
  /style\.opacity/, /style\.width/, /style\.display/, /style\.color/,
  /style\.cursor/, /style\.fontSize/, /style\.height/, /style\.transform/,
];
let residue = [];
for (const re of inlinePatterns) {
  const m = treeCode.match(re);
  if (m) residue.push(m[0]);
}
if (residue.length) {
  fail('inline style residue in talent-tree path: ' + [...new Set(residue)].join(', '));
} else {
  pass('no inline style writes remain in the talent-tree code path');
}

// --- 4. Node size: 110-120px wide + 24px icon ---
const nodeRule = css.match(/\.talent-node\s*\{[^}]*\}/);
if (!nodeRule || !/width:\s*11[0-9]px/.test(nodeRule[0])) {
  fail('.talent-node width is not in the 110-120px range');
} else {
  pass('.talent-node width is 110-120px (' + (nodeRule[0].match(/width:\s*\d+px/) || ['?'])[0] + ')');
}
if (!/\.talent-node-icon\s*\{\s*font-size:\s*24px/.test(css)) {
  fail('.talent-node-icon is not 24px');
} else {
  pass('.talent-node-icon is 24px');
}

// --- 5. Stack badge / lock overlay / progress are CSS classes, not inline ---
for (const cls of ['talent-node-stack', 'talent-node-lock', 'talent-layer-progress-fill', 'talent-connector.unlocked']) {
  if (!css.includes('.' + cls)) {
    fail('missing CSS rule .' + cls);
  } else {
    pass('.' + cls + ' is fully defined in CSS');
  }
}

if (errors > 0) {
  console.error(`\n${errors} assertion(s) failed.`);
  process.exit(1);
}
console.log('\nAll talent-tree CSS assertions passed.');
