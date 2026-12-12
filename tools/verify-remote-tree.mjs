#!/usr/bin/env node
/**
 * verify-remote-tree.mjs — 核对远端某个 commit 的内容树与本地 HEAD 完全一致
 *
 * 用途：当 `git push` 因网络失败、改用 GitHub API 重建提交后，远端 commit 的
 * sha 必然与本地不同（committer 签名/时间不同），但**内容树必须一致**。
 * 本脚本逐层比对 tree，任何差异都会列出。
 *
 * 用法:
 *   node tools/verify-remote-tree.mjs --token TOKEN --remote-sha SHA
 *   node tools/verify-remote-tree.mjs --token TOKEN --remote master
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

const TOKEN = arg('token', process.env.GH_TOKEN || '');
const OWNER = arg('owner', 'WXFffff666');
const REPO = arg('repo', 'stg-game');
const BRANCH = arg('remote', 'master');
const REMOTE_SHA = arg('remote-sha', '');

if (!TOKEN) { console.error('缺少 --token'); process.exit(2); }

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

async function api(p) {
  const res = await fetch(`https://api.github.com${p}`, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  const t = await res.text();
  if (!res.ok) throw new Error(`GET ${p} → ${res.status}: ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}

// 远端 commit
let sha = REMOTE_SHA;
if (!sha) {
  const ref = await api(`/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
  sha = ref.object.sha;
}
const commit = await api(`/repos/${OWNER}/${REPO}/git/commits/${sha}`);
const remoteTreeSha = commit.tree.sha;

const localTreeSha = git('rev-parse', 'HEAD^{tree}');
console.log(`远端 commit ${sha.slice(0, 7)}  tree ${remoteTreeSha.slice(0, 7)}`);
console.log(`本地 HEAD           tree ${localTreeSha.slice(0, 7)}`);

if (remoteTreeSha === localTreeSha) {
  console.log('\n内容树完全一致（sha 不同只因 committer 签名/时间不同）。');
  process.exit(0);
}

// 不一致时逐文件定位
console.log('\n内容树不同，逐文件比对：');
const localListing = git('ls-tree', '-r', 'HEAD').split('\n').filter(Boolean).map((l) => {
  const [meta, p] = l.split('\t');
  const [mode, type, sha2] = meta.split(' ');
  return { path: p, mode, type, sha: sha2 };
});

async function listTree(treeSha, prefix = '', out = []) {
  const t = await api(`/repos/${OWNER}/${REPO}/git/trees/${treeSha}`);
  for (const e of t.tree) {
    const full = prefix ? `${prefix}/${e.path}` : e.path;
    if (e.type === 'tree') await listTree(e.sha, full, out);
    else out.push({ path: full, mode: e.mode, type: e.type, sha: e.sha });
  }
  return out;
}
const remoteListing = await listTree(remoteTreeSha);

const localMap = new Map(localListing.map((x) => [x.path, x]));
const remoteMap = new Map(remoteListing.map((x) => [x.path, x]));

let missing = 0, extra = 0, diff = 0;
for (const [p, l] of localMap) {
  const r = remoteMap.get(p);
  if (!r) { console.log(`  MISSING  ${p}`); missing++; continue; }
  if (r.sha !== l.sha) { console.log(`  DIFF     ${p}  local=${l.sha.slice(0, 7)} remote=${r.sha.slice(0, 7)}`); diff++; }
}
for (const p of remoteMap.keys()) {
  if (!localMap.has(p)) { console.log(`  EXTRA    ${p}`); extra++; }
}

console.log(`\n合计: missing=${missing} extra=${extra} diff=${diff} (本地 ${localMap.size} / 远端 ${remoteMap.size} 个文件)`);
process.exit(missing + extra + diff === 0 ? 0 : 1);
