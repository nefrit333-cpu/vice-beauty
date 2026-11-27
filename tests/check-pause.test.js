import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkPause } from '../scripts/check-pause.mjs';
import { verifyPause } from '../scripts/verify-pause.mjs';

test('проверка не принимает старый ответ, другую базу или неполный список триггеров', async () => {
  const id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const expected = await readFile(new URL('../migrations/0006_pause.sql',import.meta.url),'utf8');
  const rows = expected.split(/\r?\n/).filter(line=>line.startsWith('CREATE TRIGGER ')).map(sql=>({kind:'trigger',name:sql.match(/^CREATE TRIGGER(?: IF NOT EXISTS)? (\w+)/)[1],sql}));
  rows.push({kind:'flag',value:1});
  const info = JSON.stringify({uuid:id});
  const query = JSON.stringify([{success:true,results:rows}]);
  let calls = 0;
  const ok = async args => { calls++; assert.equal(args[2],id); return args[1] === 'info' ? info : query; };
  assert.equal((await checkPause(id,'full',ok,expected)).databaseId,id);
  assert.equal(calls,3);
  await assert.rejects(checkPause(id,'full',async args => args[1] === 'info' ? info : Promise.reject(new Error('Wrangler failed')),expected),/Wrangler failed/);
  await assert.rejects(checkPause(id,'full',async()=>JSON.stringify({uuid:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'}),expected),/ID базы/);
  let count=0;
  await assert.rejects(checkPause(id,'full',async args => { if(args[1] === 'execute') return query; return ++count === 1 ? info : JSON.stringify({uuid:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'}); },expected),/ID базы/);
  assert.match(verifyPause(rows,'','full').join(),/Неполный/);
  assert.match(verifyPause(rows,expected.replace(/^CREATE TRIGGER.*pause_schedule_delete.*\n/m,''),'full').join(),/Неполный/);
  const changed = rows.map(row => row.name === 'pause_bookings_insert' ? {...row,sql:row.sql.replace("'demo paused'","'demo  paused'")} : row);
  assert.match(verifyPause(changed,expected,'full').join(),/Отличается триггер pause_bookings_insert/);
});
