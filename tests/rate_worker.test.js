import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/rate-limiter/worker.js';
import {onRequest as client} from '../functions/api/[[path]].js';

const req = body => new Request('https://limiter.internal/check', {method:'POST', body:JSON.stringify(body)});
test('эквивалентные IP имеют один ключ, разные IP — разные', async () => {
  const keys = [];
  const env = {CLIENT_LIMITER:{limit:async ({key}) => {keys.push(key); return {success:true};}}};
  for (const ip of ['2001:db8::1','2001:0db8:0:0:0:0:0:1','2001:db8::2','192.0.2.1','::ffff:192.0.2.1','::ffff:c000:201','192.0.2.2']) {
    assert.equal((await worker.fetch(req({group:'client',ip}),env)).status,204,ip);
  }
  assert.equal(keys[0],keys[1]);
  assert.notEqual(keys[0],keys[2]);
  assert.equal(keys[3],keys[4]);
  assert.equal(keys[3],keys[5]);
  assert.notEqual(keys[3],keys[6]);
});

test('некорректный адрес отклоняется до ограничения и D1', async () => {
  let calls = 0;
  const env = {DB:{prepare() {calls++;}}, REQUEST_LIMITER:{fetch:request => worker.fetch(request,{CLIENT_LIMITER:{limit:async () => {calls++; return {success:true};}}})}};
  for (const ip of ['example.com','999.1.2.3','2001:::1','192.0.2.1:80','2001:db8::1%eth0','0x7f000001']) {
    const request = new Request('https://example.test/api/services',{headers:{'CF-Connecting-IP':ip}});
    assert.equal((await client({request,env,params:{path:['services']}})).status,503,ip);
  }
  assert.equal(calls,0);
});
test('Worker разделяет лимиты и закрывается при ошибках', async () => {
  const calls = [];
  const make = (name, limit) => ({limit:async ({key}) => { calls.push([name,key]); return {success:calls.filter(x => x[0] === name).length <= limit}; }});
  const env = {CLIENT_LIMITER:make('client',2), ADMIN_LIMITER:make('admin',1)};
  for (const status of [204,204,429]) assert.equal((await worker.fetch(req({group:'client',ip:'192.0.2.1'}),env)).status,status);
  for (const status of [204,429]) assert.equal((await worker.fetch(req({group:'admin',ip:'192.0.2.1'}),env)).status,status);
  assert.equal((await worker.fetch(req({group:'client',ip:'2001:db8::1'}),env)).status,429);
  for (const ip of [null,'999.1.2.3','example.com','2001:::1']) assert.equal((await worker.fetch(req({group:'admin',ip}),env)).status,503);
  assert.equal((await worker.fetch(req({group:'unknown',ip:'192.0.2.1'}),env)).status,503);
  assert.equal((await worker.fetch(req({group:'client',ip:'192.0.2.1'}),{})).status,503);
  assert.equal((await worker.fetch(req({group:'client',ip:'192.0.2.1'}),{CLIENT_LIMITER:{limit:async () => {throw Error('offline');}}})).status,503);
});

test('цепочка отказывает до D1 при отсутствии IP и не использует X-Forwarded-For', async () => {
  let dbCalls = 0;
  const env = {DB:{prepare() {dbCalls++;}}, REQUEST_LIMITER:{fetch:request => worker.fetch(request,{CLIENT_LIMITER:{limit:async () => ({success:true})}})}};
  const request = new Request('https://example.test/api/services',{headers:{'X-Forwarded-For':'192.0.2.1'}});
  assert.equal((await client({request,env,params:{path:['services']}})).status,503);
  assert.equal(dbCalls,0);
});

test('цепочка передаёт адрес Cloudflare и не обращается к D1 при 429', async () => {
  let dbCalls = 0;
  let seenKey;
  let allowed = true;
  const env = {
    DB:{prepare() { dbCalls++; return {all:async () => ({results:[]})}; }},
    REQUEST_LIMITER:{fetch:request => worker.fetch(request,{CLIENT_LIMITER:{limit:async ({key}) => {seenKey = key; return {success:allowed};}}})}
  };
  const request = new Request('https://example.test/api/services',{headers:{'CF-Connecting-IP':'192.0.2.7','X-Forwarded-For':'192.0.2.99'}});
  assert.equal((await client({request,env,params:{path:['services']}})).status,200);
  assert.equal(seenKey,'192.0.2.7');
  const before = dbCalls;
  assert.ok(before > 0);
  allowed = false;
  assert.equal((await client({request,env,params:{path:['services']}})).status,429);
  assert.equal(dbCalls,before);
});
