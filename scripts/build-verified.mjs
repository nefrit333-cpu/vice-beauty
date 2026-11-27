import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdtemp, mkdir, readFile, realpath, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildEvidence, sourceFiles } from './build-evidence.mjs';

const exec = promisify(execFile);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const allowedVirtual = new Set([
  'wrangler/_virtual_unenv_global_polyfill-@cloudflare-unenv-preset-node-console',
  'wrangler/_virtual_unenv_global_polyfill-@cloudflare-unenv-preset-node-process'
]);
const within = (parent, path) => { const rel = relative(parent,path); return rel !== '' && rel !== '..' && !rel.startsWith('..'+sep) && !isAbsolute(rel); };
async function requireGenerated(path) {
  try { await lstat(path); }
  catch (err) { if (err.code === 'ENOENT') return; throw err; }
  throw new Error('Ожидался виртуальный или временный вход, но найден файл: ' + path);
}

export function checkDependency(approved, name, contents) {
  if (!Object.hasOwn(approved,name)) throw new Error('Неподтверждённая зависимость: ' + name);
  const hash = digest(contents);
  if (approved[name] !== hash) throw new Error('Сумма зависимости не совпадает: ' + name);
  return hash;
}

export async function buildVerified(input, options = {}) {
  const root = resolve(input);
  const project = resolve(dirname(fileURLToPath(import.meta.url)),'..');
  const toolchain = resolve(options.toolchainRoot || project);
  const wrangler = resolve(toolchain,'node_modules/wrangler/bin/wrangler.js');
  if (digest(await readFile(resolve(toolchain,'package-lock.json'))) !== digest(await readFile(resolve(project,'package-lock.json')))) throw new Error('Lockfile инструментов не совпадает.');
  if (digest(await readFile(wrangler)) !== digest(await readFile(resolve(project,'node_modules/wrangler/bin/wrangler.js')))) throw new Error('Файл запуска Wrangler не совпадает.');
  const approvedDependencies = JSON.parse(await readFile(resolve(project,'scripts/build-dependencies.json'),'utf8'));
  const before = await sourceFiles(root);
  const snapshot = await mkdtemp(join(tmpdir(),'vice-build-verified-'));
  for (const file of before) {
    const bytes = await readFile(join(root,file.path));
    if (digest(bytes) !== file.sha256) throw new Error('Исходник изменился во время копирования: ' + file.path);
    const target = join(snapshot,file.path);
    await mkdir(dirname(target),{recursive:true});
    await writeFile(target,bytes,{flag:'wx'});
  }
  if (JSON.stringify(await sourceFiles(snapshot)) !== JSON.stringify(before)) throw new Error('Снимок исходников не совпал.');
  const output = join(snapshot,'worker-bundle');
  const metaPath = join(output,'metafile.json');
  try {
    await exec(process.execPath,[wrangler,'pages','functions','build',join(snapshot,'functions'),'--project-directory',snapshot,'--outdir',output,'--compatibility-date','2026-11-01','--minify','--metafile',metaPath],{cwd:snapshot,timeout:60000,maxBuffer:1024*1024,env:{...process.env,GIT_CEILING_DIRECTORIES:dirname(snapshot)}});
    const metafile = JSON.parse(await readFile(metaPath,'utf8'));
    if (!metafile.inputs || !Object.keys(metafile.inputs).length) throw new Error('Сборщик не предоставил список входов.');
    const sourceRoot = await realpath(join(snapshot,'functions'));
    const depsRoot = await realpath(join(toolchain,'node_modules'));
    const generatedRoot = resolve(snapshot,'.wrangler','tmp');
    const tracked = new Set(before.map(file=>file.path));
    const dependencies = [];
    const generated = [];
    const resolvedInputs = new Set(Object.keys(metafile.inputs).map(input=>resolve(sourceRoot,input)));
    const allowedRuntime = new Set(['<runtime>','node:events','node:stream']);
    const runtimeModules = new Set();
    for (const [input,details] of Object.entries(metafile.inputs)) {
      for (const dependency of details.imports || []) {
        if (!dependency.external) continue;
        if (allowedRuntime.has(dependency.path)) runtimeModules.add(dependency.path);
        else if (!resolvedInputs.has(resolve(sourceRoot,dependency.path))) throw new Error('Неподтверждённый внешний импорт: ' + dependency.path);
      }
      const path = resolve(sourceRoot,input);
      const dep = relative(depsRoot,path).replaceAll('\\','/');
      if (allowedVirtual.has(dep)) { await requireGenerated(path); generated.push({name:dep,bytes:details.bytes}); continue; }
      if (within(generatedRoot,path) && /^pages-[^/]+\/functionsRoutes-[^/]+\.mjs$/.test(relative(generatedRoot,path).replaceAll('\\','/'))) {
        await requireGenerated(path); generated.push({name:'functionsRoutes',bytes:details.bytes}); continue;
      }
      const actual = await realpath(path);
      if (within(sourceRoot,actual)) {
        const key = 'functions/' + relative(sourceRoot,actual).replaceAll('\\','/');
        if (!tracked.has(key)) throw new Error('Вход отсутствует в снимке: ' + input);
      } else if (within(depsRoot,actual)) {
        const key = relative(depsRoot,actual).replaceAll('\\','/');
        const contents = await readFile(actual);
        if (contents.length !== details.bytes) throw new Error('Размер зависимости изменился во время сборки: ' + key);
        dependencies.push({path:key,sha256:checkDependency(approvedDependencies,key,contents)});
      } else throw new Error('Неподтверждённый внешний вход: ' + input);
    }
    if (generated.filter(item=>item.name==='functionsRoutes').length !== 1) throw new Error('Не найден однозначный вход маршрутов.');
    for (const name of allowedVirtual) if (generated.filter(item=>item.name===name).length !== 1) throw new Error('Не найден виртуальный вход сборщика: ' + name);
    const evidence = await buildEvidence(snapshot,join(output,'index.js'));
    if (JSON.stringify(evidence.files) !== JSON.stringify(before)) throw new Error('Исходники снимка изменились во время сборки.');
    const version = JSON.parse(await readFile(resolve(toolchain,'node_modules/wrangler/package.json'),'utf8')).version;
    const lockSha256 = digest(await readFile(resolve(toolchain,'package-lock.json')));
    const wranglerEntrySha256 = digest(await readFile(wrangler));
    return {snapshot,wranglerVersion:version,wranglerEntrySha256,lockSha256,nodeVersion:process.version,dependencies,generated,runtimeModules:[...runtimeModules].sort(),...evidence};
  } catch (err) {
    await unlink(join(output,'index.js')).catch(() => {});
    throw err;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  if (!process.argv[2]) throw new Error('Укажите папку проверяемых исходников.');
  console.log(JSON.stringify(await buildVerified(process.argv[2]),null,2));
}
