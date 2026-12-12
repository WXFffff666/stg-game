/**
 * push-via-api.mjs — 在 git 协议被重置时用 GitHub API 推送本地 HEAD
 *
 * 背景：某些网络环境下 `git push` 会稳定失败（`Recv failure: Connection was
 * reset`），而 `api.github.com` 正常。本脚本用 Git 数据 API 手工重建提交：
 *
 *   1. 取远端 ref 的当前 commit 作为 parent
 *   2. 对每个改动文件建 blob（base64 上传内容）
 *   3. 建 tree（base_tree = parent 的 tree，只覆盖改动路径）
 *   4. 建 commit（message 取本地 HEAD 的）
 *   5. 更新 ref
 *
 * 只推送**单个** commit 的增量，不重建历史。适用于"本地已提交、远端落后 1 个
 * commit"的恢复场景；不是通用推送替代品（多 commit 请走 git 协议或镜像）。
 *
 * 用法:
 *   node tools/push-via-api.mjs --token TOKEN [--remote master] [--dry]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d;
};
const flag = (n) => argv.includes('--' + n);

const TOKEN = arg('token', process.env.GH_TOKEN || '');
const REMOTE = arg('remote', 'master');
const DRY = flag('dry');
const OWNER = arg('owner', 'WXFffff666');
const REPO = arg('repo', 'stg-game');

if (!TOKEN) {
  console.error('缺少 --token（或 GH_TOKEN）');
  process.exit(2);
}

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

async function api(pathname, init = {}) {
  const res = await fetch(`https://api.github.com${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${init.method || 'GET'} ${pathname} → ${res.status}: ${text.slice(0, 400)}`);
  }
  return text ? JSON.parse(text) : null;
}

// ---- 1. 本地 HEAD 与改动 ----
const headSha = git('rev-parse', 'HEAD');
const headMsg = git('log', '-1', '--format=%B', 'HEAD');
const parentLocal = git('rev-parse', 'HEAD~1');
const changed = git('diff', '--name-status', 'HEAD~1', 'HEAD')
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [status, ...rest] = line.split('\t');
    return { status: status[0], path: rest.join('\t') };
  });

console.log(`本地 HEAD  ${headSha.slice(0, 7)}  ${headMsg.split('\n')[0]}`);
console.log(`改动 ${changed.length} 个文件：`);
for (const c of changed) console.log(`  ${c.status} ${c.path}`);

// ---- 2. 远端状态 ----
const ref = await api(`/repos/${OWNER}/${REPO}/git/ref/heads/${REMOTE}`);
const remoteSha = ref.object.sha;
console.log(`\n远端 ${REMOTE}  ${remoteSha.slice(0, 7)}`);

if (remoteSha === headSha) {
  console.log('\n远端已是最新，无需推送。');
  process.exit(0);
}
if (remoteSha !== parentLocal) {
  console.error(`\n远端 ${remoteSha.slice(0, 7)} 与本地父提交 ${parentLocal.slice(0, 7)} 不一致，`);
  console.error('本脚本只处理"落后 1 个 commit"的恢复场景。请先同步远端再试。');
  process.exit(1);
}

if (DRY) {
  console.log('\n[dry] 校验通过：远端正好是本地 HEAD 的父提交，可安全推送。');
  process.exit(0);
}

// ---- 3. 建 blob ----
//
// ⚠️ 关键：必须上传**git 对象里的内容**（`git show HEAD:path`），而不是工作区文件。
// 工作区可能因 autocrlf 而带 CRLF，而仓库对象里是 LF —— 传工作区内容会让
// 远端 blob sha 与本地 tree 不同（内容看着一样，tree 却不一致），
// 后续 `git fetch` 会出现"凭空多出一个提交"的假象。实测踩过这个坑。
const blobs = [];
for (const c of changed) {
  if (c.status === 'D') {
    // 删除：tree 里用 null 表示（不建 blob）
    blobs.push({ path: c.path, sha: null, mode: '100644' });
    continue;
  }
  // 从 git 对象读取，而不是 fs.readFileSync
  const content = Buffer.from(
    execFileSync('git', ['show', `HEAD:${c.path}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 }),
  );
  const b64 = content.toString('base64');
  const blob = await api(`/repos/${OWNER}/${REPO}/git/blobs`, {
    method: 'POST',
    body: JSON.stringify({ content: b64, encoding: 'base64' }),
  });
  blobs.push({ path: c.path, sha: blob.sha, mode: '100644' });
  console.log(`  blob ${c.path} → ${blob.sha.slice(0, 7)}`);
}

// ---- 4. 建 tree ----
const tree = await api(`/repos/${OWNER}/${REPO}/git/trees`, {
  method: 'POST',
  body: JSON.stringify({
    base_tree: ref.object.sha ? (await api(`/repos/${OWNER}/${REPO}/git/commits/${remoteSha}`)).tree.sha : undefined,
    tree: blobs.map((b) => ({
      path: b.path,
      mode: b.mode,
      type: 'blob',
      sha: b.sha,          // null 表示删除该路径
    })),
  }),
});
console.log(`\ntree ${tree.sha.slice(0, 7)}`);

// ---- 5. 建 commit ----
const commit = await api(`/repos/${OWNER}/${REPO}/git/commits`, {
  method: 'POST',
  body: JSON.stringify({
    message: headMsg,
    tree: tree.sha,
    parents: [remoteSha],
  }),
});
console.log(`commit ${commit.sha.slice(0, 7)}`);

// ---- 6. 更新 ref ----
await api(`/repos/${OWNER}/${REPO}/git/refs/heads/${REMOTE}`, {
  method: 'PATCH',
  body: JSON.stringify({ sha: commit.sha, force: false }),
});
console.log(`\n已更新 ${REMOTE} → ${commit.sha.slice(0, 7)}`);

if (commit.sha !== headSha) {
  console.log('\n注意：远端 commit sha 与本地不同（API 重建的提交不含原始 committer 签名/时间）。');
  console.log('内容树一致；后续请用 git fetch 对齐本地引用。');
}
