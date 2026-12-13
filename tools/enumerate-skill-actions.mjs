/**
 * 枚举所有技能 action,与 skills.js _applyEffect 的 case 对比,输出缺失清单。
 * 用法: node tools/enumerate-skill-actions.mjs [--assert]
 *   --assert: 缺失数 > 0 时以非零退出码退出(供 CI/验收断言)
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assert = process.argv.includes('--assert');

const SKILLS_FILE = path.join(root, 'src', 'legacy', 'skills.js');
const CONFIG_FILE = path.join(root, 'src', 'data', 'game-config.ts');
const EXT_FILES = [
  path.join(root, 'src', 'engine', 'mass-content-ext.ts'),
  path.join(root, 'src', 'engine', 'content-ext.ts'),
];

function read(p) {
  try {
    return readFileSync(p, 'utf8');
  } catch (e) {
    console.error(`无法读取 ${p}: ${e.message}`);
    return '';
  }
}

// --- 提取 config.js SKILLS 数组内全部 action 字符串 ---
// 在 "SKILLS: [" 到 "]," (数组结束) 之间匹配 action: 'xxx'
function extractSkillActions(src) {
  const actions = new Set();
  const start = src.indexOf('SKILLS: [');
  if (start === -1) return actions;
  // 找到数组结束:从 start 开始找配对的 ']'
  let depth = 0;
  let end = src.length;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === '[') depth++;
    else if (c === ']') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  const block = src.slice(start, end);
  const re = /\baction\s*:\s*['"]([A-Za-z0-9_]+)['"]/g;
  let m;
  while ((m = re.exec(block)) !== null) actions.add(m[1]);
  return actions;
}

// --- 提取 TS 扩展文件里的 action ---
function extractExtActions(src) {
  const actions = new Set();
  const re = /\baction\s*:\s*['"]([A-Za-z0-9_]+)['"]/g;
  let m;
  while ((m = re.exec(src)) !== null) actions.add(m[1]);
  return actions;
}

// --- 提取 skills.js 中 _applyEffect 的 case 标签 ---
function extractSwitchCases(src) {
  const cases = new Set();
  // _applyEffect 函数体内的 case 标签(排除其他 switch,但 _doXxx 内基本无 case)
  const fnStart = src.indexOf('_applyEffect(fx, x, y, skill) {');
  if (fnStart === -1) return cases;
  const fnBlock = src.slice(fnStart, src.length);
  // 到 _applyEffect 结束:找下一个顶层方法定义 "  }" 之后的 "  _do" 或 "  // ==="
  const fnEnd = fnBlock.indexOf('  // =======');
  const body = fnEnd === -1 ? fnBlock : fnBlock.slice(0, fnEnd);
  const re = /case\s+['"]([A-Za-z0-9_]+)['"]\s*:/g;
  let m;
  while ((m = re.exec(body)) !== null) cases.add(m[1]);
  return cases;
}
const skillsSrc = read(SKILLS_FILE);
const configSrc = read(CONFIG_FILE);
const extSrcs = EXT_FILES.map(read).join('\n');

const used = new Set();
for (const a of extractSkillActions(configSrc)) used.add(a);
for (const a of extractExtActions(extSrcs)) used.add(a);

const cases = extractSwitchCases(skillsSrc);

const missing = [...used].filter((a) => !cases.has(a)).sort();
const covered = [...used].filter((a) => cases.has(a));

console.log(`config.js SKILLS 引用 action: ${extractSkillActions(configSrc).size}`);
console.log(`ext 文件引用 action: ${extractExtActions(extSrcs).size}`);
console.log(`合计使用 action: ${used.size}`);
console.log(`skills.js _applyEffect 已有 case: ${cases.size}`);
console.log(`已覆盖: ${covered.length}`);
console.log(`缺失: ${missing.length}`);
if (missing.length) {
  console.log('\n缺失 action 清单:');
  for (const a of missing) console.log(`  - ${a}`);
}

if (assert && missing.length > 0) {
  console.error(`\n[FAIL] 仍有 ${missing.length} 个 action 无 case`);
  process.exit(1);
}
if (assert) {
  console.log('\n[PASS] 全部 action 均有 case');
}
