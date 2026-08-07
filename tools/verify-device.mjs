/**
 * verify-device.mjs — 设备分级/DPR 模块校验 (T40)
 *
 * 断言:
 *  1. src/core/DeviceProfile.ts 含 detect()/effectiveDpr()/maxDpr()/
 *     qualityTier()/feedFps() 五个核心方法(含档位分级与 FPS 反馈降档);
 *  2. src/legacy/core.js _onResize 具备 DPR 感知:
 *     - 现状(legacy 直用): _onResize 内含 window.devicePixelRatio;
 *     - 若后续接入新架构: 含 effectiveDpr / maxDpr 亦通过(二者取其一)。
 *
 * 用法: node tools/verify-device.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(root, p), 'utf8'); }
  catch { return ''; }
};

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

// --- 1. DeviceProfile.ts 核心方法 ---
{
  const src = read('src/core/DeviceProfile.ts');
  if (!src) {
    fail('src/core/DeviceProfile.ts 不存在');
  } else {
    for (const [name, re] of [
      ['detect()', /detect\s*\(\s*\)\s*:\s*void/],
      ['effectiveDpr()', /effectiveDpr\s*\(\s*\)\s*:\s*number/],
      ['maxDpr()', /maxDpr\s*\(\s*\)\s*:\s*number/],
      ['qualityTier()', /qualityTier\s*\(\s*\)\s*:\s*QualityLevel/],
      ['feedFps()', /feedFps\s*\(\s*fps\s*:\s*number\s*\)\s*:\s*void/],
    ]) {
      if (re.test(src)) ok(`DeviceProfile.ts 含 ${name}`);
      else fail(`DeviceProfile.ts 缺少 ${name}`);
    }
    // 档位上限约束: effectiveDpr = min(devicePixelRatio, maxDpr())
    if (/Math\.min\s*\(\s*this\._env\.devicePixelRatio/.test(src)) {
      ok('effectiveDpr 受 maxDpr 上限约束(min(devicePixelRatio, maxDpr))');
    } else {
      fail('effectiveDpr 未实现 maxDpr 上限约束');
    }
    // FPS 滑动窗口反馈
    if (/_fpsWindow/.test(src) && /FPS_WINDOW_SIZE/.test(src)) ok('feedFps 使用滑动窗口(FPS_WINDOW_SIZE)');
    else fail('feedFps 缺少滑动窗口(_fpsWindow/FPS_WINDOW_SIZE)');
  }
}

// --- 2. core.js _onResize DPR 感知 ---
{
  const core = read('src/legacy/core.js');
  const m = core.match(/_onResize\s*\(\s*\)\s*\{[\s\S]{0,2500}/);
  if (!m) {
    fail('core.js 未找到 _onResize() 方法');
  } else {
    const body = m[0];
    if (/window\.devicePixelRatio/.test(body)) ok('_onResize 含 devicePixelRatio(DPR 感知缩放)');
    else if (/effectiveDpr|maxDpr/.test(body)) ok('_onResize 接入新架构 effectiveDpr/maxDpr');
    else fail('_onResize 缺少 DPR 感知(devicePixelRatio / effectiveDpr / maxDpr 均无)');
  }
}

console.log(errors ? `\n${errors} device verification error(s)` : '\nDevice verification passed');
process.exit(errors ? 1 : 0);
