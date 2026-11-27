import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { basename, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const allowedExtensions = new Set(['.js','.css','.html','.png','.jpg','.jpeg','.webp','.svg','.woff2']);

export async function sourceFiles(root) {
  root = resolve(root);
  const rootNames = new Set(await readdir(root));
  for (const name of ['wrangler.toml','wrangler.json','wrangler.jsonc','.dev.vars']) {
    if (rootNames.has(name)) throw new Error('Неожиданная конфигурация в папке сборки: ' + name);
  }
  for (const name of rootNames) if (/^\.(?:dev\.vars|env)(?:\.|$)/i.test(name)) throw new Error('Неожиданная конфигурация в папке сборки: ' + name);
  if ((await readdir(join(root,'public'))).includes('_worker.js')) throw new Error('Обнаружен public/_worker.js: он может заменить Functions.');
  const files = [];
  async function visit(path) {
    const stat = await lstat(path);
    if (stat.isSymbolicLink()) throw new Error('Символические ссылки в исходниках запрещены.');
    if (stat.isDirectory()) {
      for (const name of (await readdir(path)).sort()) {
        if (name.startsWith('.')) throw new Error('Скрытый файл в исходниках: ' + name);
        await visit(join(path,name));
      }
    } else {
      if (!stat.isFile() || !allowedExtensions.has(extname(path).toLowerCase())) throw new Error('Неожиданный файл: ' + basename(path));
      files.push({path:relative(root,path).replaceAll('\\','/'),sha256:digest(await readFile(path))});
    }
  }
  await visit(join(root,'functions'));
  await visit(join(root,'public'));
  return files;
}

export async function buildEvidence(root, bundle) {
  const files = await sourceFiles(root);
  const bytes = await readFile(bundle);
  return {files, bundle:{sha256:digest(bytes)}};
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const [root,bundle] = process.argv.slice(2);
  if (!root || !bundle) throw new Error('Укажите папку подготовленного проекта и локальный пакет Worker.');
  console.log(JSON.stringify(await buildEvidence(root,bundle),null,2));
}
