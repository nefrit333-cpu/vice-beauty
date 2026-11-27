import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { buildEvidence } from '../scripts/build-evidence.mjs';
import { buildVerified, checkDependency } from '../scripts/build-verified.mjs';

test('контрольные суммы различают изменения пакета и исходников', async () => {
  const root = await mkdtemp(join(tmpdir(),'vice-evidence-test-'));
  try {
    await mkdir(join(root,'functions'));
    await mkdir(join(root,'public'));
    await writeFile(join(root,'functions','api.js'),'export const x=1;');
    await writeFile(join(root,'public','index.html'),'<p>Demo</p>');
    const bundle = join(root,'bundle.js');
    await writeFile(bundle,'// ../.wrangler/tmp/pages-a/functionsRoutes-0.1.mjs\nexport const x=1;');
    const first = await buildEvidence(root,bundle);
    await writeFile(bundle,'// ../.wrangler/tmp/pages-b/functionsRoutes-0.2.mjs\nexport const x=1;');
    const second = await buildEvidence(root,bundle);
    assert.notEqual(first.bundle.sha256,second.bundle.sha256);
    await writeFile(join(root,'public','index.html'),'<p>Changed</p>');
    const changed = await buildEvidence(root,bundle);
    assert.notEqual(first.files.find(file=>file.path==='public/index.html').sha256,changed.files.find(file=>file.path==='public/index.html').sha256);
    await writeFile(join(root,'functions','.env'),'test');
    await assert.rejects(buildEvidence(root,bundle),/Скрытый файл/);
    await unlink(join(root,'functions','.env'));
    await writeFile(join(root,'wrangler.toml'),'name = "test"');
    await assert.rejects(buildEvidence(root,bundle),/Неожиданная конфигурация/);
    await unlink(join(root,'wrangler.toml'));
    await writeFile(join(root,'.dev.vars.production'),'test');
    await assert.rejects(buildEvidence(root,bundle),/Неожиданная конфигурация/);
  } finally {
    for (const path of ['functions/.env','functions/api.js','public/index.html','bundle.js','wrangler.toml','.dev.vars.production']) await unlink(join(root,path)).catch(() => {});
    for (const path of ['functions','public']) await rmdir(join(root,path)).catch(() => {});
    await rmdir(root).catch(() => {});
  }
});

test('проверяемая сборка компилирует снимок исходников, а не переданный пакет', async () => {
  const root = await mkdtemp(join(tmpdir(),'vice-build-input-'));
  const other = await mkdtemp(join(tmpdir(),'vice-build-input-other-'));
  try {
    for (const dir of [root,other]) {
      await mkdir(join(dir,'functions'));
      await mkdir(join(dir,'public'));
      await writeFile(join(dir,'functions','api.js'),'export function onRequest() { return new Response("original"); }');
      await writeFile(join(dir,'public','index.html'),'<p>Demo</p>');
    }
    await writeFile(join(root,'bundle.js'),'unrelated');
    const first = await buildVerified(root);
    const same = await buildVerified(other);
    assert.equal(first.bundle.sha256,same.bundle.sha256);
    await writeFile(join(other,'functions','api.js'),'export function onRequest() { return new Response("changed"); }');
    const second = await buildVerified(other);
    assert.notEqual(first.bundle.sha256,second.bundle.sha256);
    assert.notEqual(first.files.find(file=>file.path==='functions/api.js').sha256,second.files.find(file=>file.path==='functions/api.js').sha256);
    const tick=String.fromCharCode(96);
    const literal=path=>'export function onRequest() { return new Response('+tick+'first\n// '+path+'\nlast'+tick+'); }';
    await writeFile(join(other,'functions','api.js'),literal('../../tool-A/node_modules/pkg/file.js'));
    const literalA=await buildVerified(other);
    await writeFile(join(other,'functions','api.js'),literal('../../tool-B/node_modules/pkg/file.js'));
    const literalB=await buildVerified(other);
    assert.notEqual(literalA.bundle.sha256,literalB.bundle.sha256);
  } finally {
    for (const dir of [root,other]) {
      for (const path of ['functions/api.js','public/index.html','bundle.js']) await unlink(join(dir,path)).catch(() => {});
      for (const path of ['functions','public']) await rmdir(join(dir,path)).catch(() => {});
      await rmdir(dir).catch(() => {});
    }
  }
});

test('сборка отклоняет абсолютный внешний файл и неподтверждённую зависимость', async () => {
  const root = await mkdtemp(join(tmpdir(),'vice-external-input-'));
  try {
    await mkdir(join(root,'functions'));
    await mkdir(join(root,'public'));
    await writeFile(join(root,'public','index.html'),'<p>Demo</p>');
    const external = join(root,'outside.js');
    await writeFile(external,'export const marker = "external";');
    const source = path => `import { marker } from '${path.replaceAll('\\','/')}'; export function onRequest() { return new Response(marker); }`;
    await writeFile(join(root,'functions','api.js'),source(external));
    await assert.rejects(buildVerified(root),/Неподтверждённый внешний вход/);
    const dependency = resolve('node_modules/ipaddr.js/lib/ipaddr.js').replaceAll('\\','/');
    await writeFile(join(root,'functions','api.js'),`import ipaddr from '${dependency}'; export function onRequest() { return new Response(String(!!ipaddr)); }`);
    await assert.rejects(buildVerified(root),/Неподтверждённая зависимость/);
    await writeFile(join(root,'functions','api.js'),"import value from 'https://example.test/external.js'; export function onRequest() { return new Response(value); }");
    await assert.rejects(buildVerified(root),/Неподтверждённый внешний импорт/);
  } finally {
    for (const path of ['functions/api.js','public/index.html','outside.js']) await unlink(join(root,path)).catch(() => {});
    for (const path of ['functions','public']) await rmdir(join(root,path)).catch(() => {});
    await rmdir(root).catch(() => {});
  }
});

test('изменение содержимого разрешённой зависимости не проходит проверку', () => {
  const good = Buffer.from('approved');
  const approved = {'package/file.js':createHash('sha256').update(good).digest('hex')};
  assert.equal(checkDependency(approved,'package/file.js',good),approved['package/file.js']);
  assert.throws(()=>checkDependency(approved,'package/file.js',Buffer.from('changed')),/Сумма зависимости не совпадает/);
  assert.throws(()=>checkDependency(approved,'package/other.js',good),/Неподтверждённая зависимость/);
});
