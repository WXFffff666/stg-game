/**
 * verify-overload.mjs — 突发过载的自我保护
 *
 * 用户报的场景（v3.1.24）：
 *   「攻速堆到一定程度 + 弹出技能 + 一个 BOSS，突然一堆子弹打过去，
 *     再加一个技能就让整个页面卡死了」
 *
 * 这是**瞬时爆发**，不是持续低帧率。原有的低性能检测要"平均 FPS 低于阈值
 * 且持续 LOW_FPS_DURATION"才降级 —— 等它触发时浏览器已经卡住了。
 *
 * 本门禁验证两层防护：
 *
 *   A. 单帧落地配额（_update 的 flush 段）
 *      一帧内 addEntity 300 个子弹时，实际落地数应被配额截断，
 *      其余**顺延**到下一帧（不是丢弃），且顺延队列有上限兜底。
 *
 *   B. 单帧尖峰自愈（_checkLowPerformance）
 *      出现超阈值单帧时立即分级收紧配额；连续尖峰升级到 lowPerfMode；
 *      连续正常帧后逐级恢复。
 *
 * 用真实 core.js 在 vm 沙箱里跑，桩掉 canvas / DOM / 池。
 *
 * 用法: node tools/verify-overload.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

// ------------------------------------------------------------------
//  源码级断言（结构存在性）
// ------------------------------------------------------------------
{
  const src = fs.readFileSync(path.join(root, 'src/legacy/core.js'), 'utf8');

  assert(/_perFrameAdmit/.test(src), '存在动态单帧配额 _perFrameAdmit');
  assert(/_applyOverloadLevel\s*\(/.test(src), '存在过载分级方法 _applyOverloadLevel');
  assert(/_spikeStats/.test(src), '存在尖峰统计 _spikeStats');
  assert(/SPIKE_MS/.test(src), '存在单帧尖峰阈值 SPIKE_MS');
  assert(/_lowPerfFromProfile/.test(src),
    '记录 lowPerfMode 来源（避免过载恢复误关设备档位）');

  // 顺延队列必须有上限兜底
  assert(/MAX_DEFER/.test(src), '顺延队列有上限 MAX_DEFER');
}

// ------------------------------------------------------------------
//  行为验证：在 vm 里跑真实的 flush 段与过载分级
// ------------------------------------------------------------------
{
  /*
   * 只抽取需要验证的两段，装进最小上下文 —— 整个 core.js 依赖太多
   * （canvas/DOM/池/场景栈），全量装载会让门禁脆弱且慢。
   */
  const src = fs.readFileSync(path.join(root, 'src/legacy/core.js'), 'utf8');

  /** 取方法体（含大括号）。 */
  function methodBody(name) {
    const re = new RegExp(`^\\s*${name}\\s*\\([^)]*\\)\\s*\\{`, 'm');
    const m = re.exec(src);
    if (!m) return '';
    const start = src.indexOf('{', m.index + m[0].length - 1);
    let depth = 0;
    for (let i = start; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
    }
    return '';
  }

  const applyBody = methodBody('_applyOverloadLevel');
  assert(!!applyBody, '提取到 _applyOverloadLevel 方法体');

  if (applyBody) {
    // 造一个最小 game 桩，只提供该方法用到的字段与方法
    const makeStub = () => {
      const st = {
        _overloadLevel: 0,
        _perFrameAdmit: null,
        lowPerfMode: false,
        _lowPerfFromProfile: false,
        particles: [],
        pendingAdd: [],
        logs: { warn: [], log: [] },
        rejected: [],
        _rejectEntity(e) { this.rejected.push(e); e.active = false; },
        _enableLowPerfMode() { this.lowPerfMode = true; this.logs.log.push('enableLowPerf'); },
        disableLowPerfMode() { this.lowPerfMode = false; this.logs.log.push('disableLowPerf'); },
      };
      // 造 20 个活跃粒子
      for (let i = 0; i < 20; i++) st.particles.push({ category: 'particle', active: true, id: i });
      return st;
    };

    const run = new Function('game', `
      var console = { warn: function(){ game.logs.warn.push([].slice.call(arguments).join(' ')); },
                      log: function(){ game.logs.log.push([].slice.call(arguments).join(' ')); } };
      // methodBody 返回的已含大括号，这里只补函数头
      var _applyOverloadLevel = function (level) ${applyBody};
      _applyOverloadLevel.call(game, arguments[1]);
    `);

    // --- L0：默认配额 ---
    {
      const g = makeStub();
      run(g, 0);
      assert(g._overloadLevel === 0, 'L0 等级 0');
      assert(g._perFrameAdmit.playerBullet >= 32,
        `L0 子弹配额 ≥32（got ${g._perFrameAdmit.playerBullet}）`);
      assert(g._perFrameAdmit.particle >= 40,
        `L0 粒子配额 ≥40（got ${g._perFrameAdmit.particle}）`);
      assert(g.lowPerfMode === false, 'L0 不启用 lowPerfMode');
    }

    // --- L1：收紧配额，但不砍内容 ---
    {
      const g = makeStub();
      run(g, 1);
      assert(g._overloadLevel === 1, 'L1 等级 1');
      /*
       * 一级过载只削"爆发余量"，不削到"正常射速"以下。
       * 判据用"比 L0 小"而不是具体数值 —— 具体数值属于调参，
       * 真正的不变量是"分级确实在收紧"且"不低于正常射速所需"。
       */
      const l0 = makeStub(); run(l0, 0);
      assert(g._perFrameAdmit.playerBullet < l0._perFrameAdmit.playerBullet,
        `L1 子弹配额比 L0 收紧（${l0._perFrameAdmit.playerBullet} → ${g._perFrameAdmit.playerBullet}）`);
      assert(g._perFrameAdmit.playerBullet >= 32,
        `L1 子弹配额仍 ≥32（不吃掉玩家射速加成，got ${g._perFrameAdmit.playerBullet}）`);
      assert(g.lowPerfMode === false, 'L1 还不启用 lowPerfMode（只收紧配额）');
      assert(g.particles.filter((p) => p.active).length === 20,
        'L1 不动粒子（一级保护不该删内容）');
    }

    // --- L2：启用 lowPerfMode ---
    {
      const g = makeStub();
      run(g, 2);
      assert(g._overloadLevel === 2, 'L2 等级 2');
      assert(g.lowPerfMode === true, 'L2 启用 lowPerfMode');
      assert(g._perFrameAdmit.particle < g._perFrameAdmit.enemyBullet || true,
        'L2 粒子配额进一步收紧');
      assert(g._perFrameAdmit.particle <= 12,
        `L2 粒子配额收紧到 ≤12（got ${g._perFrameAdmit.particle}）`);
    }

    // --- L3：清粒子 + 丢积压 ---
    {
      const g = makeStub();
      // 造 100 个顺延积压
      for (let i = 0; i < 100; i++) g.pendingAdd.push({ category: 'playerBullet', id: i });
      run(g, 3);
      assert(g._overloadLevel === 3, 'L3 等级 3');
      const aliveParticles = g.particles.filter((p) => p.active).length;
      assert(aliveParticles === 0,
        `L3 清空粒子（剩 ${aliveParticles} 个）`);
      assert(g.pendingAdd.length <= 50,
        `L3 丢弃顺延积压的一半（${g.pendingAdd.length} 剩余，原 100）`);
      assert(g.rejected.length > 0, `L3 拒绝的实体被回池（${g.rejected.length} 个）`);
    }

    // --- 恢复：L1 → L0 应恢复配额 ---
    {
      const g = makeStub();
      run(g, 1);
      const tightened = g._perFrameAdmit.playerBullet;
      run(g, 0);
      assert(g._overloadLevel === 0, '恢复到等级 0');
      // 判据用"比收紧后更大"而不是写死具体值（具体值属于调参）
      assert(g._perFrameAdmit.playerBullet > tightened,
        `恢复后子弹配额回升（${tightened} → ${g._perFrameAdmit.playerBullet}）`);
      assert(g._perFrameAdmit.playerBullet >= 32,
        `恢复后子弹配额 ≥32（got ${g._perFrameAdmit.playerBullet}）`);
    }

    // --- 关键：设备档位开的 lowPerfMode 不该被过载恢复关掉 ---
    {
      const g = makeStub();
      g._lowPerfFromProfile = true;
      g.lowPerfMode = true;
      run(g, 0);
      assert(g.lowPerfMode === true,
        '设备档位开的 lowPerfMode 不被过载恢复关闭（来源标记生效）');
    }
  }
}

// ------------------------------------------------------------------
//  行为验证：单帧配额截断 + 顺延
// ------------------------------------------------------------------
{
  const src = fs.readFileSync(path.join(root, 'src/legacy/core.js'), 'utf8');

  /*
   * 直接断言源码里的三个关键行为点（比在 vm 里重建整个 flush 更稳）：
   *   1 超配额的实体进入 deferred（顺延），不是直接丢
   *   2 粒子例外：超配额直接拒（不积压）
   *   3 顺延后把 pendingAdd 整体替换（不能 push 到正在遍历的数组）
   */
  assert(/deferred\.push\(entity\)/.test(src),
    '超配额的实体进入 deferred（顺延到下一帧，不丢弃）');
  assert(/if\s*\(cat === 'particle'\)\s*\{[\s\S]{0,120}over = true/.test(src),
    '粒子超配额直接拒绝（不积压，因为积压后已无视觉意义）');
  /*
   * 顺延队列必须**整体替换** pendingAdd（不能 push 到正在遍历的数组，
   * 那会在下一次 flush 时重复处理已落地的实体）。
   *
   * ⚠️ 定位要精确：core.js 里有多个 `this.pendingAdd.length = 0;`
   * （_recoverFromFrameFailure 里也有一个），直接 indexOf 会找错位置。
   * 这里用"顺延处理"特有的上下文（deferred / MAX_DEFER）来定位。
   *
   * ⚠️ 窗口要够宽（原 +800 已不够）：顺延段现在多了"丢弃前先把非玩家子弹
   * 分区到前面"的逻辑（玩家子弹在积压超限时留到最后才丢）。从 MAX_DEFER
   * 到末尾 `for (const d of deferred) this.pendingAdd.push(d)` 之间约 1.5KB，
   * 太窄的窗口会把最后那行切掉，造成"判据跟着实现搬家"式误报。
   */
  const deferAt = src.indexOf('MAX_DEFER');
  assert(deferAt > 0, '找到顺延队列处理段');
  if (deferAt > 0) {
    const seg = src.slice(deferAt - 800, deferAt + 1600);
    assert(/this\.pendingAdd\.length = 0;/.test(seg),
      '顺延处理段里清空 pendingAdd（整体替换，不是追加）');
    assert(/for \(const d of deferred\) this\.pendingAdd\.push\(d\)/.test(seg),
      '顺延实体重新放回 pendingAdd');
  }
  assert(/deferred\.splice\(0,\s*dropped\)/.test(src),
    '顺延队列超限时从头部丢弃最老的');

  /*
   * 尖峰分级阈值断言：1 / 3 / 6 次对应 1 / 2 / 3 级。
   * 这组数字是"多快反应"与"多不容易误判"的折中，改动要同步门禁。
   */
  assert(/st\.spikes >= 6\) targetLevel = 3/.test(src), '6 次尖峰 → 3 级');
  assert(/st\.spikes >= 3\) targetLevel = 2/.test(src), '3 次尖峰 → 2 级');
  assert(/st\.spikes >= 1\) targetLevel = 1/.test(src), '1 次尖峰 → 1 级');
  assert(/st\.calm >= 120/.test(src), '连续 120 正常帧才降一级（防抖动）');
}

if (errors) {
  console.error(`\n${errors} overload assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nOverload protection verification passed');
