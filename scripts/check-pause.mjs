import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { verifyPause } from './verify-pause.mjs';

const query = "SELECT 'trigger' AS kind,name,sql,NULL AS value FROM sqlite_master WHERE type='trigger' AND name LIKE 'pause_%' UNION ALL SELECT 'flag',NULL,NULL,paused FROM demo_pause WHERE id=1";
const exec = promisify(execFile);

export async function checkPause(databaseId, phase, run, expectedSql) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(databaseId)) throw new Error('Укажите полный ID целевой D1.');
  if (!['pre','full'].includes(phase)) throw new Error('Укажите этап pre или full.');
  const info = async () => {
    const result = JSON.parse(await run(['d1','info',databaseId,'--json']));
    if (result.uuid?.toLowerCase() !== databaseId.toLowerCase()) throw new Error('ID базы не совпадает.');
  };
  await info();
  const result = JSON.parse(await run(['d1','execute',databaseId,'--remote','--json','--command',query]));
  if (!Array.isArray(result) || result.length !== 1 || result[0].success !== true || !Array.isArray(result[0].results)) throw new Error('Не получен успешный свежий ответ D1.');
  await info();
  const errors = verifyPause(result[0].results,expectedSql,phase);
  if (errors.length) throw new Error(errors.join('; '));
  return {databaseId,phase,checkedAt:new Date().toISOString()};
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const [databaseId,phase] = process.argv.slice(2);
  const root = resolve(dirname(fileURLToPath(import.meta.url)),'..');
  const wrangler = resolve(root,'node_modules/wrangler/bin/wrangler.js');
  const expected = await readFile(resolve(root,phase === 'pre' ? 'scripts/pause-before-0005.sql' : 'migrations/0006_pause.sql'),'utf8');
  const run = async args => (await exec(process.execPath,[wrangler,...args],{cwd:root,timeout:30000,maxBuffer:1024*1024})).stdout;
  console.log(JSON.stringify(await checkPause(databaseId,phase,run,expected)));
}
