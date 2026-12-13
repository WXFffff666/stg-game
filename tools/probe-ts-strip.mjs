/**
 * probe-ts-strip.mjs — 检查 tsToScript 的实际输出
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'src/engine/player.ts'), 'utf8');

for (const modName of ['None', 'ES2015', 'ES2020']) {
  const mod = ts.ModuleKind[modName];
  const out = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: mod },
    fileName: 'player.ts',
  }).outputText;
  const hasExports = /exports\./.test(out);
  const hasExportKw = /^export\s/m.test(out);
  const hasRequire = /require\(/.test(out);
  console.log(`module=${modName}: exports.= ${hasExports}, ^export= ${hasExportKw}, require= ${hasRequire}, 行数 ${out.split('\n').length}`);
  if (modName === 'None') {
    console.log('  首 6 行:');
    out.split('\n').slice(0, 6).forEach((l) => console.log('    ' + l));
    console.log('  含 "exports" 的行（前 3）:');
    out.split('\n').filter((l) => /exports/.test(l)).slice(0, 3).forEach((l) => console.log('    ' + l));
  }
}
