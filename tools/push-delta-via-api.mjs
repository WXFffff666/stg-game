/**
 * push-delta-via-api.mjs — 在 git 协议不可用时，把本地相对**远端**的差异推上去
 *
 * 与 push-via-api.mjs 的区别：
 *   push-via-api       假设"远端正好是本地 HEAD 的父提交"（落后 1 个 commit）
 *   push-delta-via-api 直接比对"本地工作树 vs 远端 tree"，把差异文件推上去。
 *                      用于：远端已被 API 重建过（sha 与本地不同、历史分叉），
 *                      而 `git fetch` 又连不上、无法对齐引用的场景。
 *
 * 做法：
 *   1. 取远端 ref → commit → tree，递归展开成 path→blob 映射
 *   2. 扫描本地 HEAD 的 ls-tree，算出增/改/删
 *   3. 只为"内容不同"的文件建 blob（内容从 `git show HEAD:path` 取，不用工作区，
 *      避免 CRLF 差异）
 *   4. 用远端 tree 作 base_tree 建新 tree、建 commit、更新 ref
 *
 * 用法:
 *   node tools/push-delta-via-api.mjs --token TOKEN [--remote master] [--dry]
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d;
};
const DRY = argv.includes('--dry');

const TOKEN = arg('token', process.env.GH_TOKEN || '');
const OWNER = arg('owner', 'WXFffff666');
const REPO = arg('repo', 'stg-game');
const BRANCH = arg('remote', 'master');
const MESSAGE = arg('message', '');

if (!TOKEN) { console.error('缺少 --token'); process.exit(2); }

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

async function api(p, init = {}) {
  const res = await fetch(`https://api.github.com${p}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
  });
  const t = await res.text();
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${p} → ${res.status}: ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}

// ---- 远端 tree 展开 ----
async function listRemoteTree(treeSha, prefix = '', out = new Map()) {
  const t = await api(`/repos/${OWNER}/${REPO}/git/trees/${treeSha}`);
  for (const e of t.tree) {
    const full = prefix ? `${prefix}/${e.path}` : e.path;
    if (e.type === 'tree') await listRemoteTree(e.sha, full, out);
    else out.set(full, e.sha);
  }
  return out;
}

const ref = await api(`/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
const remoteCommitSha = ref.object.sha;
const remoteCommit = await api(`/repos/${OWNER}/${REPO}/git/commits/${remoteCommitSha}`);
const remoteTreeSha = remoteCommit.tree.sha;
const remoteFiles = await listRemoteTree(remoteTreeSha);
console.log(`远端 ${BRANCH} ${remoteCommitSha.slice(0, 7)}  ${remoteFiles.size} 个文件`);

// ---- 本地 tree ----
const localListing = git('ls-tree', '-r', 'HEAD').split('\n').filter(Boolean).map((l) => {
  const [meta, p] = l.split('\t');
  const [, , sha] = meta.split(' ');
  return { path: p, sha };
});
const localMap = new Map(localListing.map((x) => [x.path, x.sha]));
console.log(`本地 HEAD    ${git('rev-parse', '--short', 'HEAD')}  ${localMap.size} 个文件`);

// ---- 算差异 ----
const toWrite = [];
const toDelete = [];
for (const [p, sha] of localMap) {
  if (remoteFiles.get(p) !== sha) toWrite.push({ path: p, sha });
}
for (const p of remoteFiles.keys()) {
  if (!localMap.has(p)) toDelete.push(p);
}

console.log(`\n需写入 ${toWrite.length} 个，需删除 ${toDelete.length} 个`);
for (const w of toWrite) console.log(`  W ${w.path}`);
for (const d of toDelete) console.log(`  D ${d}`);

if (toWrite.length === 0 && toDelete.length === 0) {
  console.log('\n远端内容已与本地一致，无需推送。');
  process.exit(0);
}
if (DRY) {
  console.log('\n[dry] 上述差异将被推送。');
  process.exit(0);
}

// ---- 建 blob（内容取自 git 对象，避免工作区 CRLF 差异）----
const treeEntries = [];
for (const w of toWrite) {
  const buf = Buffer.from(execFileSync('git', ['show', `HEAD:${w.path}`], {
    cwd: root, maxBuffer: 64 * 1024 * 1024,
  }));
  const blob = await api(`/repos/${OWNER}/${REPO}/git/blobs`, {
    method: 'POST',
    body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' }),
  });
  treeEntries.push({ path: w.path, mode: '100644', type: 'blob', sha: blob.sha });
  console.log(`  blob ${w.path} → ${blob.sha.slice(0, 7)}`);
}
for (const d of toDelete) {
  // 删除：tree 条目 sha 置 null
  treeEntries.push({ path: d, mode: '100644', type: 'blob', sha: null });
}

// ---- 建 tree / commit / 更新 ref ----
const tree = await api(`/repos/${OWNER}/${REPO}/git/trees`, {
  method: 'POST',
  body: JSON.stringify({ base_tree: remoteTreeSha, tree: treeEntries }),
});
console.log(`\ntree ${tree.sha.slice(0, 7)}`);

/*
 * 提交说明：默认沿用**本地 HEAD 的真实 commit message**，而不是自己编一句
 * "chore: sync N changed …"。
 *
 * 教训（v3.1.30 实测）：前两次推送只把变更内容搬过去了，说明被替换成
 * "chore: sync 21 changed / 0 deleted from local HEAD b66452a" —— 远端历史里
 * 那条精心写的根因分析、门禁清单、实测数字全部丢失。内容树一致 ≠ 历史等价：
 * 三个月后回看，只剩一句无信息量的同步日志。
 *
 * 所以默认取 HEAD 的完整 message（`git log -1 --format=%B`），需要覆盖时
 * 才显式传 --message。
 */
const headMsg = (() => {
  try { return git('log', '-1', '--format=%B').trim(); } catch { return ''; }
})();
const headSha = git('rev-parse', '--short', 'HEAD');
const msg = MESSAGE ||
  (headMsg
    ? headMsg + `\n\n（本提交经 GitHub Git 数据 API 落库，内容对应本地 ${headSha}）`
    : `chore: sync ${toWrite.length} changed / ${toDelete.length} deleted from local HEAD ${headSha}\n\n通过 GitHub Git 数据 API 推送（git push 在当前网络下不可用）。`);
const commit = await api(`/repos/${OWNER}/${REPO}/git/commits`, {
  method: 'POST',
  body: JSON.stringify({ message: msg, tree: tree.sha, parents: [remoteCommitSha] }),
});
console.log(`commit ${commit.sha.slice(0, 7)}`);

await api(`/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, {
  method: 'PATCH',
  body: JSON.stringify({ sha: commit.sha, force: false }),
});
console.log(`\n已更新 ${BRANCH} → ${commit.sha.slice(0, 7)}`);
