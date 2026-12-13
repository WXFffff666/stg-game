/**
 * 天赋/技能描述国际化校验 — Plan T5: 所有天赋描述必须纯中文,无英文 stat 名
 * Usage: node tools/verify-i18n.mjs
 *
 * 零依赖:直接读文件 + 正则断言。覆盖:
 *   1. faction-talents.js 每条天赋描述中不出现任何 effect stat 名(拉丁 camelCase)
 *   2. config.js TALENTS 区(name/description)不出现 camelCase stat 名
 *   3. 已知英文 stat 描述格式(如 dodgeChance+12%)在天赋描述中为零
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

let errors = 0;
function ok(msg) { console.log('OK:', msg); }
function fail(msg) { console.error('FAIL:', msg); errors++; }
function assert(cond, msg) { cond ? ok(msg) : fail(msg); }

// v3.1.2: 天赋表已迁到 src/data/faction-talents.ts（程序化转换，数据未改字符）。
// 本脚本靠 t('id','name','desc','icon',{...}) 的正则提取天赋条目，
// TS 版保留了同样的 t() 调用形态，所以提取逻辑无需改动，只换路径。
const talentsSrc = fs.readFileSync(path.join(root, 'src/data/faction-talents.ts'), 'utf8');
const configSrc = fs.readFileSync(path.join(root, 'src/data/game-config.ts'), 'utf8');

// ---- 通用工具:提取从 line 起始的括号平衡块 ----
function extractBalanced(src, startIdx) {
  let depth = 0;
  for (let i = startIdx; i < src.length; i++) {
    const ch = src[i];
    if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) return src.slice(startIdx, i + 1);
    }
  }
  return src.slice(startIdx);
}

// ---- 1. faction-talents.js: 提取所有天赋条目 (id, name, description, effect) ----
const talentRe = /t\(\s*'([^']+)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'[^']*'\s*,\s*(\{[\s\S]*?\})\s*\)/g;
let m;
const talents = [];
while ((m = talentRe.exec(talentsSrc))) {
  talents.push({ id: m[1], name: m[2], desc: m[3], effect: m[4], line: talentsSrc.slice(0, m.index).split('\n').length });
}

// 收集全部 stat 名(effect 里 stat: 'xxx')
const statNameRe = /stat:\s*'([A-Za-z][A-Za-z0-9]*)'/g;
const statNames = new Set();
for (const t of talents) {
  let sm;
  while ((sm = statNameRe.exec(t.effect))) statNames.add(sm[1]);
}
console.log(`共 ${talents.length} 条天赋, ${statNames.size} 个 stat 名`);

// ---- 2. 断言:每条天赋描述不含任何英文 stat 名 ----
console.log('--- 天赋描述中英文 stat 名检查 ---');
let latinDescCount = 0;
for (const t of talents) {
  for (const stat of statNames) {
    if (t.desc.includes(stat)) {
      fail(`L${t.line} ${t.id}(${t.name}): 描述含英文 stat "${stat}" → ${t.desc}`);
      latinDescCount++;
    }
  }
  // 兜底:描述出现 camelCase(小写开头的英文 stat 名,如 dodgeChance/freezeChance)
  // HP/Boss/ms/px/s 等标准缩写不匹配 camelCase,允许保留
  if (/([a-z][A-Z])/.test(t.desc)) {
    fail(`L${t.line} ${t.id}(${t.name}): 描述疑似英文 stat 格式 → ${t.desc}`);
    latinDescCount++;
  }
}
assert(latinDescCount === 0, `faction-talents.js 全部 ${talents.length} 条天赋描述均为纯中文`);

// ---- 3. 已知英文 stat 描述格式清零 ----
console.log('--- 已知英文 stat 描述格式清零 ---');
assert(!/dodgeChance\+/.test(talentsSrc), 'faction-talents.js 无 "dodgeChance+" 描述');
assert(!/(?:shieldReflect|poisonSpread|freezeChance|slowAmount|extraBullets|bulletSize|gravityRadius|gravitySlow|voidExecuteChance|voidDamage|cooldownReduction|luckBonus|decayRate|decayDuration)\+/.test(talentsSrc),
  'faction-talents.js 无其他英文 stat 描述格式');

// ---- 4. config.js TALENTS 区(name/description)无 camelCase stat 名 ----
console.log('--- config.js name/description 英文 stat 检查 ---');
const configLines = configSrc.split('\n');
let configBad = 0;
configLines.forEach((line, i) => {
  const v = line.match(/(?:name|description)\s*:\s*'([^']*)'/);
  if (v && /[a-z][A-Z]/.test(v[1])) {
    fail(`config.js L${i + 1}: name/description 含 camelCase → ${v[1]}`);
    configBad++;
  }
});
assert(configBad === 0, 'config.js 全部 name/description 无 camelCase stat 名');

// ================= Plan T8: i18n 引擎模块校验 =================
// 断言 STAT_ZH 覆盖 mass-content-ext.ts + config.js SKILLS effects 的全部 stat key;
// ACTION_ZH 覆盖 mass-content-ext ACTIVE_ACTIONS / FACTION_SIG_ACTIVES / FACTION_KITS 全部 action;
// STG_I18N 由 bootstrap.ts 在 mass-content-ext 运行前注册。
console.log('\n--- Plan T8: i18n 模块映射覆盖 ---');

const i18nPath = path.join(root, 'src/engine/i18n.ts');
const massPath = path.join(root, 'src/engine/mass-content-ext.ts');
const bootstrapPath = path.join(root, 'src/engine/bootstrap.ts');
if (!fs.existsSync(i18nPath)) {
  fail('src/engine/i18n.ts 不存在(尚未创建)');
  console.log(errors === 0 ? '\n✔ 全部通过' : `\n✘ ${errors} 项失败`);
  process.exit(errors === 0 ? 0 : 1);
}
const i18nSrc = fs.readFileSync(i18nPath, 'utf8');
const massSrc = fs.readFileSync(massPath, 'utf8');
const bootstrapSrc = fs.readFileSync(bootstrapPath, 'utf8');

const keyRe = /'([A-Za-z][A-Za-z0-9]*)':/g;

// ---- 提取 i18n 各映射表的 key ----
const zhMap = (name) => {
  const start = i18nSrc.indexOf(`const ${name}`);
  if (start === -1) return new Set();
  const open = i18nSrc.indexOf('{', start);
  if (open === -1) return new Set();
  return new Set([...extractBalanced(i18nSrc, open).matchAll(keyRe)].map((m) => m[1]));
};
const zhStats = zhMap('STAT_ZH');
const zhActions = zhMap('ACTION_ZH');
const zhTriggers = zhMap('TRIGGER_ZH');

// ---- mass-content-ext 引用全集 ----
const massStats = new Set([...massSrc.matchAll(/stat:\s*'([A-Za-z][A-Za-z0-9]*)'/g)].map((m) => m[1]));
// FACTION_THEMES 的 stat 字段:{ id, name, color, stat: 'x', val }
for (const m of massSrc.matchAll(/stat:\s*'([A-Za-z][A-Za-z0-9]*)'\s*,/g)) massStats.add(m[1]);
// 签名技能 baseStats 键(attackSpeed/attack/hp/speed/critRate/critMult + 主题 stat)
const sigStart = massSrc.indexOf('baseStats: {');
if (sigStart !== -1) {
  const open = massSrc.indexOf('{', sigStart);
  const block = extractBalanced(massSrc, open);
  for (const m of block.matchAll(/([A-Za-z][A-Za-z0-9]*):/g)) massStats.add(m[1]);
}
const massActions = new Set([...massSrc.matchAll(/\baction:\s*'([A-Za-z][A-Za-z0-9]*)'/g)].map((m) => m[1]));
const massTriggers = new Set([...massSrc.matchAll(/\btrigger:\s*'([A-Za-z][A-Za-z0-9]*)'/g)].map((m) => m[1]));
// CONDITIONAL_TRIGGERS = ['onKill', ...] 数组字面量
const ctStart = massSrc.indexOf("CONDITIONAL_TRIGGERS = [");
if (ctStart !== -1) {
  const block = extractBalanced(massSrc, massSrc.indexOf('[', ctStart));
  for (const m of block.matchAll(/'([A-Za-z][A-Za-z0-9]*)'/g)) massTriggers.add(m[1]);
}

// ---- config.js SKILLS effects 引用全集 ----
const skillsStart = configSrc.indexOf('SKILLS: [');
let skillsStats = new Set();
let skillsTriggers = new Set();
if (skillsStart !== -1) {
  const block = extractBalanced(configSrc, configSrc.indexOf('[', skillsStart));
  skillsStats = new Set([...block.matchAll(/stat:\s*'([A-Za-z][A-Za-z0-9]*)'/g)].map((m) => m[1]));
  skillsTriggers = new Set([...block.matchAll(/\btrigger:\s*'([A-Za-z][A-Za-z0-9]*)'/g)].map((m) => m[1]));
}

const allStats = new Set([...massStats, ...skillsStats]);
const allTriggers = new Set([...massTriggers, ...skillsTriggers]);

// ---- 断言 ----
const missingStats = [...allStats].sort().filter((s) => !zhStats.has(s));
assert(missingStats.length === 0,
  `STAT_ZH 覆盖全部 stat (${zhStats.size}/${allStats.size})` +
  (missingStats.length ? ` 缺失: ${missingStats.join(', ')}` : ''));
assert(massStats.size > 0, 'mass-content-ext 中提取到 stat 引用');
assert(allStats.size >= 100, `config SKILLS + mass-ext stat 规模合理 (${allStats.size})`);

const missingActions = [...massActions].sort().filter((s) => !zhActions.has(s));
assert(missingActions.length === 0,
  `ACTION_ZH 覆盖 mass-content-ext 全部 action (${zhActions.size}/${massActions.size})` +
  (missingActions.length ? ` 缺失: ${missingActions.join(', ')}` : ''));

const missingTriggers = [...allTriggers].sort().filter((s) => !zhTriggers.has(s));
assert(missingTriggers.length === 0,
  `TRIGGER_ZH 覆盖全部 trigger (${zhTriggers.size}/${allTriggers.size})` +
  (missingTriggers.length ? ` 缺失: ${missingTriggers.join(', ')}` : ''));

// ---- fmt 函数源码断言(轻量行为检查) ----
assert(/export function fmtStat\(/.test(i18nSrc), 'i18n.ts 导出 fmtStat');
assert(/export function fmtAction\(/.test(i18nSrc), 'i18n.ts 导出 fmtAction');
assert(/export function fmtTrigger\(/.test(i18nSrc), 'i18n.ts 导出 fmtTrigger');
assert(/export function fmtWeapon\(/.test(i18nSrc), 'i18n.ts 导出 fmtWeapon');
const fmtStatBlock = i18nSrc.slice(i18nSrc.indexOf('export function fmtStat'), i18nSrc.indexOf('export function fmtAction'));
assert(/\* 100/.test(fmtStatBlock) && /'add'/.test(fmtStatBlock) && /'multiply'/.test(fmtStatBlock) && /'set'/.test(fmtStatBlock),
  'fmtStat 处理 add/multiply/set 三种 op(含 value<1 乘 100)');

// ---- STG_I18N 注册 ----
assert(/STG_I18N/.test(i18nSrc), 'i18n.ts 挂载 window.STG_I18N');
assert(/import\s*\{[^}]*registerI18n[^}]*\}\s*from\s*['"]\.\/i18n['"]/.test(bootstrapSrc),
  'bootstrap.ts 导入 registerI18n (from ./i18n)');
const regIdx = bootstrapSrc.indexOf('registerI18n()');
const massIdx = bootstrapSrc.indexOf('applyMassContentExtension()');
assert(regIdx !== -1 && massIdx !== -1 && regIdx < massIdx,
  'registerI18n() 在 applyMassContentExtension() 之前调用');

// ================= Plan T10: 优先级 1 硬英文玩家可见文本清零 =================
console.log('\n--- Plan T10: 硬英文玩家可见文本清零 ---');

const enemiesSrc = fs.readFileSync(path.join(root, 'src/legacy/enemies.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const uiSrc = fs.readFileSync(path.join(root, 'src/legacy/ui.js'), 'utf8');

// ---- enemies.js: 事件横幅(玩家可见 toast)全中文 ----
// 仅断言 label/description 字符串字面量(开发注释等非玩家可见文本不参与)
const eventBannerBads = [
  "label: '💰 Gold Rain!'", "description: 'Double gold for 15s'",
  "label: '✨ XP Boost!'", "description: 'Double XP for 20s'",
  "label: '👾 Enemy Frenzy!'", "description: 'Massive enemy wave incoming!'",
  "label: '💀 Early Boss!'", "description: 'A boss appears early!'",
];
for (const bad of eventBannerBads) {
  assert(!enemiesSrc.includes(bad), `enemies.js 无事件横幅英文 "${bad}"`);
}

// ---- index.html: 菜单/结算/图鉴副标题与标签全中文(STAR DOMAIN STG / STG 品牌除外) ----
for (const bad of ['SELECT CHARACTER', 'SELECT FACTION', 'TALENT TREE', 'LEADERBOARD', 'SEASON PASS', 'CHALLENGE MODE', 'SETTLEMENT', '>SHOP<']) {
  assert(!indexHtml.includes(bad), `index.html 无英文界面文本 "${bad}"`);
}
assert(/STAR DOMAIN STG/.test(indexHtml), 'index.html 保留品牌 STAR DOMAIN STG');
assert(!/BOSS每20000分/.test(indexHtml), 'index.html BOSS每20000分出现 → 首领每20000分出现');

// ---- ui.js: NEW!/SELECT LOADOUT/HP: 清零 + AI 行为走 STG_I18N.AI_ZH ----
assert(!uiSrc.includes("'NEW!'"), 'ui.js 无 "NEW!" 徽标');
assert(!uiSrc.includes("'SELECT LOADOUT'"), 'ui.js 无 "SELECT LOADOUT" 副标题');
assert(!/HP:/.test(uiSrc), 'ui.js 无 "HP:" 标签');
assert(!/\'行为: \' \+ e\.ai/.test(uiSrc), 'ui.js 行为展示不再直接拼接英文 AI id');
assert(/STG_I18N\.AI_ZH/.test(uiSrc), 'ui.js 行为展示使用 STG_I18N.AI_ZH 中文映射');
assert(/\'行为: \' \+/.test(uiSrc), 'ui.js 行为展示保留中文前缀 "行为: "');

// ---- config.js: 混合技能名(中文+英文)清零 + 首领名全中文 ----
const configT10Src = fs.readFileSync(path.join(root, 'src/data/game-config.ts'), 'utf8');
for (const bad of ['弓术 barrage', '狮群 pride', '虎威 fury', '狐火 trick', '恐惧 terror', '萦绕 haunt']) {
  assert(!configT10Src.includes(bad), `config.js 无混合技能名 "${bad}"`);
}
assert(!/name: 'BOSS'/.test(configT10Src), 'config.js 敌人首领 name 为 "首领" 而非 "BOSS"');

// ---- i18n.ts: AI_ZH 映射表存在且注册 ----
assert(/export const AI_ZH/.test(i18nSrc), 'i18n.ts 导出 AI_ZH');
assert(/AI_ZH/.test(i18nSrc.slice(i18nSrc.indexOf('registerI18n'))), 'registerI18n() 注册 AI_ZH 到 STG_I18N');
assert(/AI_ZH: Record<string, string>/.test(i18nSrc), 'StgI18n 接口声明 AI_ZH 字段');

// ================= Plan T9: mass-content-ext 描述真实中文 =================
// 断言扩展内容描述已由 i18n fmt 函数生成,无英文 stat/action/trigger 残留。
console.log('\n--- Plan T9: mass-content-ext 描述中文化 ---');

assert(/import\s*\{[^}]*fmt(?:Weapon|Stat|Action|Trigger)[^}]*\}\s*from\s*['"]\.\/i18n['"]/.test(massSrc),
  'mass-content-ext 导入 i18n fmt 函数');
assert(/description:\s*fmtWeapon\(/.test(massSrc), '武器描述使用 fmtWeapon');
assert(/description:\s*`[^`]*fmtStat\(/.test(massSrc), '被动技能描述使用 fmtStat');
assert(/description:\s*fmtAction\(/.test(massSrc), '主动技能描述使用 fmtAction');
assert(/description:\s*fmtTrigger\(/.test(massSrc), '条件技能描述使用 fmtTrigger');
assert(!massSrc.includes('扩展武器 #'), '无 "扩展武器 #" 占位描述');
assert(!massSrc.includes('${fac.stat}'), '无 ${fac.stat} 残留');
assert(!massSrc.includes('${tpl.action}'), '无 ${tpl.action} 残留');
assert(!massSrc.includes('${trigger}时触发'), '无 ${trigger} 残留');

// ================= Plan T11: 混合 token 中文规范化 =================
// 断言玩家可见字符串无混合 token(HP/Boss/px/Lv./XP/Wave/Seed/ON/Debuff/DMG)，
// 统一为 i18n.ts TOKEN_ZH 中文值。范围: config.js 描述、ui.js/main.js 显示串、season-pass.ts。
console.log('\n--- Plan T11: 混合 token 中文规范化 ---');

const mainSrcT11 = fs.readFileSync(path.join(root, 'src/legacy/main.js'), 'utf8');
const seasonSrcT11 = fs.readFileSync(path.join(root, 'src/features/season-pass.ts'), 'utf8');

// 每个条目 = [来源名, 源码, 禁用的混合短语正则列表]
const tokenChecks = [
  ['config.js', configSrc, [
    /恢复30HP/, /恢复80HP/, /恢复全部HP/, /清除Debuff/, /HP低于/, /最大HP/,
    /HP减半/, /敌人HP-30%/, /50%HP/, /Boss强化/, /对Boss伤害/, /转化为HP/,
    /拾取范围\+50px/, /拾取范围\+100px/, /拾取范围\+150px/, /半径150px/, /周围150px/,
    /体型x2，HP/, /最大HP的护盾/, /每秒恢复1HP/, /每秒恢复3HP/, /每秒恢复5HP/,
    /每秒恢复3%最大HP/, /初始武器 Lv\./, /50%HP\)/, /Boss猎手/, /Boss屠杀者/,
    /首次击败Boss/, /击败所有5种Boss/, /15分钟内击败Boss/,
  ]],
  ['ui.js', uiSrc, [
    /'Lv/, /Lv\./, /Boss击杀/, /Boss: /, /HP: /, /恢复全部 HP/, /' HP'/,
    /'BOSS'/, /'Boss/, /堆叠 Lv/, /'Seed/, /'Wave /,
  ]],
  ['main.js', mainSrcT11, [
    /'Lv/, /Lv\./, /无尽模式 ON/, /背包 I 使用/, /Seed: /, /Boss 击败/, /BOSS 来袭/,
    /'BOSS'/, /升级Lv/, /'Wave /, /'🌱 Seed/,
  ]],
  ['season-pass.ts', seasonSrcT11, [/Lv\./, /} XP</]],
];

let tokenBad = 0;
for (const [name, src, pats] of tokenChecks) {
  for (const re of pats) {
    if (re.test(src)) {
      const m = src.match(re);
      fail(`${name}: 玩家可见字符串仍含混合 token "${m ? m[0] : re}"`);
      tokenBad++;
    }
  }
}
assert(tokenBad === 0, '4 个目标文件无混合 token(HP/Boss/px/Lv./XP/Wave/Seed/ON/Debuff/DMG)残留');

// ---- BUFF_ZH: buff tooltip 英文 type → 中文 ----
const buffM = i18nSrc.match(/const BUFF_ZH: Record<string, string> = \{([\s\S]*?)\};/);
assert(!!buffM, 'i18n.ts 导出 BUFF_ZH 映射');
if (buffM) {
  for (const t of ['poison', 'speedDown', 'damageDown', 'blind', 'curse', 'reverseControl']) {
    assert(new RegExp(`'${t}':\\s*'`).test(buffM[1]), `BUFF_ZH 含 ${t} → 中文映射`);
  }
}
assert(/BUFF_ZH,/.test(i18nSrc), 'BUFF_ZH 已注册到 STG_I18N');
assert(/STG_I18N\.BUFF_ZH/.test(uiSrc), 'ui.js buff tooltip 使用 STG_I18N.BUFF_ZH 映射');

console.log(errors === 0 ? '\n✔ 全部通过' : `\n✘ ${errors} 项失败`);
process.exit(errors === 0 ? 0 : 1);
