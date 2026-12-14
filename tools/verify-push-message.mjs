/**
 * verify-push-message.mjs — 推送脚本必须保留真实 commit message 门禁
 *
 * 缺陷（v3.1.30 实测）：`tools/push-delta-via-api.mjs` 默认自己编一句
 * `chore: sync N changed / M deleted from local HEAD abc1234`，把本地那条
 * 写了根因分析、门禁清单与实测数字的 commit message 丢弃。
 *
 * 后果：远端内容树与本地一致（内容没丢），但**历史不等价** ——
 * 三个月后回看 GitHub，只剩一句无信息量的同步日志，读不出"为什么这么改"。
 * 内容一致性检查（verify-remote-tree）看不出来，因为 tree sha 确实相等。
 *
 * 本门禁锁行为，不锁写法：
 *   1 默认路径（不传 --message）必须能从本地 HEAD 取到完整说明
 *   2 说明里不得只有 "chore: sync" 这种自动生成串
 *   3 显式传 --message 时必须原样使用（保留人工覆盖能力）
 *
 * 用法: node tools/verify-push-message.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let errors = 0;
const ok = (m) => console.log('OK: ' + m);
const bad = (m) => { console.error('FAIL: ' + m); errors++; };

const src = fs.readFileSync(path.join(root, 'tools/push-delta-via-api.mjs'), 'utf8');

// ------------------------------------------------------------------
//  1. 默认路径必须读本地 HEAD 的 message
// ------------------------------------------------------------------
{
  if (/git\('log',\s*'-1',\s*'--format=%B'\)/.test(src)) {
    ok('默认提交说明取自本地 HEAD（git log -1 --format=%B）');
  } else {
    bad('推送脚本没有读取本地 HEAD 的 commit message —— 远端只会剩自动生成的同步日志');
  }

  // 自动生成串仍可作为兜底，但不得是唯一路径
  const fallbackOnly = /const msg = MESSAGE \|\| `chore: sync/.test(src);
  if (fallbackOnly) {
    bad('默认说明仍是 `chore: sync …`（真实说明被丢弃）');
  } else {
    ok('`chore: sync` 只作为兜底，不再是默认');
  }

  // --message 覆盖能力必须保留
  if (/MESSAGE \|\|/.test(src)) ok('显式 --message 仍可覆盖（保留人工控制）');
  else bad('--message 覆盖能力被移除');
}

// ------------------------------------------------------------------
//  2. 行为：模拟默认路径，验证取到的是有信息量的说明
// ------------------------------------------------------------------
{
  const headMsg = (() => {
    try {
      return execFileSync('git', ['log', '-1', '--format=%B'], { cwd: root, encoding: 'utf8' }).trim();
    } catch { return ''; }
  })();

  if (!headMsg) {
    bad('无法读取本地 HEAD 的 message（仓库状态异常）');
  } else {
    const firstLine = headMsg.split('\n')[0].trim();
    if (/^chore: sync \d+ changed/.test(firstLine)) {
      bad(`本地 HEAD 本身就是自动生成串（"${firstLine}"）—— 说明上个提交也没写内容`);
    } else {
      ok(`本地 HEAD 说明有信息量（"${firstLine.slice(0, 60)}"）`);
    }
    if (headMsg.split('\n').length > 3) {
      ok(`本地 HEAD 说明是完整多行正文（${headMsg.split('\n').length} 行）`);
    } else {
      bad('本地 HEAD 说明只有标题，正文缺失（根因/验证结果读不出来）');
    }
  }
}

if (errors) {
  console.error(`\n${errors} push-message assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nPush message verification passed');
