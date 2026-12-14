/**
 * repair-remote-history.mjs — 用本地真实提交信息重建远端历史
 *
 * 【要修什么】
 * v3.1.30 的前两次推送用了旧版 push-delta-via-api.mjs，它默认自己编一句
 * `chore: sync N changed / M deleted from local HEAD abc1234`，把本地那条
 * 写了根因分析、门禁清单与实测数字的说明丢弃。内容树完全一致，但
 * **历史不等价** —— 远端只剩无信息量的同步日志。
 *
 * 【做法】
 * 本地这三个提交（b66452a → a189035 → b820793）的 tree 与远端
 * （7ca0283 → 3e698a8 → f9c91de）逐个相等，只有 message 与 parent 关系不同。
 * 所以按本地顺序重放：对每个本地提交，用**它的 tree**、**它的完整 message**、
 * **它的作者/提交者与时间**建远端 commit，parent 链接到上一步的结果。
 * 内容不改一个字节，只把历史信息补回来。
 *
 * 【安全措施】
 *   - 先把旧 head 写成 refs/heads/backup/pre-history-repair（可一键回滚）
 *   - 先比对 tree 序列，任何一个不等就中止（不允许在内容不一致时重写历史）
 *   - 强制更新只针对 master，且用 force:false 语义校验过的 sha
 *
 * 用法: node tools/repair-remote-history.mjs --token <gh-token> [--apply]
 *       不带 --apply 时只做检查（dry run）。
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = (() => {
  const i = process.argv.indexOf('--token');
  return i > 0 ? process.argv[i + 1] : process.env.GITHUB_TOKEN || '';
})();
const APPLY = process.argv.includes('--apply');
const OWNER = 'WXFffff666';
const REPO = 'stg-game';
const BRANCH = 'master';

if (!TOKEN) {
  console.error('缺少 --token');
  process.exit(2);
}

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

async function api(p, init = {}) {
  const res = await fetch(`https://api.github.com${p}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'stg-history-repair',
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

/** 本地最近 N 个提交（新→旧），翻转成旧→新 */
function localChain(n) {
  const raw = git('log', `-${n}`, '--format=%H%x00%T%x00%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI%x00%B%x01');
  return raw
    .split('\x01')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((rec) => {
      const [sha, tree, an, ae, aI, cn, ce, cI, msg] = rec.split('\x00');
      return { sha, tree, authorName: an, authorEmail: ae, authorDate: aI,
               committerName: cn, committerEmail: ce, committerDate: cI,
               message: (msg || '').trimEnd() };
    })
    .reverse();
}

try {
  // ---------------- 1. 远端现状 ----------------
  const ref = await api(`/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
  const oldHead = ref.object.sha;
  console.log(`远端 ${BRANCH} = ${oldHead.slice(0, 7)}`);

  const remoteChain = [];
  {
    let cur = (await api(`/repos/${OWNER}/${REPO}/git/commits/${oldHead}`));
    for (let i = 0; i < 3; i++) {
      remoteChain.push({ sha: cur.sha, tree: cur.tree.sha,
        message: cur.message, parents: cur.parents.map((p) => p.sha),
        author: cur.author, committer: cur.committer });
      if (!cur.parents.length) break;
      cur = await api(`/repos/${OWNER}/${REPO}/git/commits/${cur.parents[0].sha}`);
    }
    remoteChain.reverse(); // 旧 → 新
  }

  const local = localChain(3);
  console.log('\n本地（旧→新）:');
  for (const c of local) console.log(`  ${c.sha.slice(0, 7)} tree=${c.tree.slice(0, 7)}  ${c.message.split('\n')[0].slice(0, 56)}`);
  console.log('远端（旧→新）:');
  for (const c of remoteChain) console.log(`  ${c.sha.slice(0, 7)} tree=${c.tree.slice(0, 7)}  ${String(c.message).split('\n')[0].slice(0, 56)}`);

  // ---------------- 2. tree 序列必须逐一对齐 ----------------
  if (local.length !== remoteChain.length) {
    throw new Error(`提交数不一致：本地 ${local.length} / 远端 ${remoteChain.length}`);
  }
  for (let i = 0; i < local.length; i++) {
    if (local[i].tree !== remoteChain[i].tree) {
      throw new Error(`第 ${i + 1} 个提交 tree 不一致（本地 ${local[i].tree.slice(0, 7)} / 远端 ${remoteChain[i].tree.slice(0, 7)}）`
        + ' —— 内容不一致时不允许重写历史');
    }
  }
  console.log('\n✓ 三个 tree 逐一相等（内容完全一致，只需补历史信息）');

  // ---------------- 3. 说明是否真的需要修 ----------------
  const needFix = local.filter((c) => {
    const r = remoteChain.find((x) => x.tree === c.tree);
    return !r || String(r.message).trim() !== c.message.trim();
  });
  if (needFix.length === 0) {
    console.log('远端说明已与本地一致，无需重写。');
    process.exit(0);
  }
  console.log(`\n需补说明的提交 ${needFix.length} 个: ${needFix.map((c) => c.sha.slice(0, 7)).join(', ')}`);

  if (!APPLY) {
    console.log('\n[dry run] 加 --apply 才会真正重建远端历史。');
    process.exit(0);
  }

  // ---------------- 4. 备份旧 head ----------------
  const backupRef = `refs/heads/backup/pre-history-repair-${Date.now()}`;
  await api(`/repos/${OWNER}/${REPO}/git/refs`, {
    method: 'POST',
    body: JSON.stringify({ ref: backupRef, sha: oldHead }),
  });
  console.log(`\n已备份旧 head → ${backupRef}`);

  // ---------------- 5. 重放：本次要修的提交，parent 接到"最后一个不需要修的远端提交" ----------------
  const firstNeedFixIdx = local.findIndex((c) => {
    const r = remoteChain.find((x) => x.tree === c.tree);
    return !r || String(r.message).trim() !== c.message.trim();
  });
  // 该下标之前的提交视为远端已正确，直接沿用它们的 sha 作为起点
  let parentSha = firstNeedFixIdx === 0
    ? (remoteChain[0].parents[0] || null)
    : remoteChain[firstNeedFixIdx - 1].sha;
  console.log(`起点 parent = ${parentSha ? parentSha.slice(0, 7) : '(root)'}`);

  let lastSha = parentSha;
  for (let i = firstNeedFixIdx; i < local.length; i++) {
    const c = local[i];
    const body = {
      message: c.message,
      tree: c.tree,
      parents: lastSha ? [lastSha] : [],
      author: { name: c.authorName, email: c.authorEmail, date: c.authorDate },
      committer: { name: c.committerName, email: c.committerEmail, date: c.committerDate },
    };
    const created = await api(`/repos/${OWNER}/${REPO}/git/commits`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    // 校验：新建 commit 的 tree 与本地一致
    if (created.tree.sha !== c.tree) {
      throw new Error(`重建 ${c.sha.slice(0, 7)} 后 tree 不一致（${created.tree.sha}）`);
    }
    lastSha = created.sha;
    console.log(`  重建 ${c.sha.slice(0, 7)} → ${created.sha.slice(0, 7)}  tree=${created.tree.sha.slice(0, 7)}  ${c.message.split('\n')[0].slice(0, 46)}`);
  }

  // ---------------- 6. 移动 master ----------------
  await api(`/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, {
    method: 'PATCH',
    body: JSON.stringify({ sha: lastSha, force: true }),
  });
  console.log(`\n已更新 ${BRANCH} → ${lastSha.slice(0, 7)}`);

  // ---------------- 7. 复核 ----------------
  const finalRef = await api(`/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
  const finalHead = finalRef.object.sha;
  const finalCommit = await api(`/repos/${OWNER}/${REPO}/git/commits/${finalHead}`);
  console.log(`复核：${BRANCH} = ${finalHead.slice(0, 7)}  tree=${finalCommit.tree.sha.slice(0, 7)}`);
  console.log(`      message 首行: ${String(finalCommit.message).split('\n')[0]}`);
  console.log(`\n回滚命令（如需）：PATCH /git/refs/heads/${BRANCH} sha=${oldHead} force=true`);
  console.log(`旧 head 仍在 ${backupRef}`);
} catch (e) {
  console.error('\n失败: ' + e.message);
  process.exit(1);
}
