import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequest as client} from '../functions/api/[[path]].js';
import {onRequest as admin} from '../functions/api/admin/[[path]].js';
import {onRequestGet as page} from '../functions/admin.js';

function setup(outcome) {
  let calls = 0;
  const groups = [];
  const DB = {prepare() { calls++; return {bind() { return {first:async () => ({owner_id:'12345'})}; }, all:async () => ({results:[]})}; }};
  const env = {DB, ADMIN_OWNER_ID:'12345', ADMIN_ORIGIN:'https://example.test', GITHUB_CLIENT_ID:'fake', GITHUB_CLIENT_SECRET:'fake'};
  if (outcome !== 'missing') env.REQUEST_LIMITER = {fetch:async request => {
    const {group} = await request.json(); groups.push(group);
    if (outcome === 'error') throw new Error('offline');
    return new Response(null, {status: outcome === 'allow' ? 204 : outcome === 'block' ? 429 : 500});
  }};
  return {env, groups, calls:() => calls};
}
const request = new Request('https://example.test/api/admin/bookings',{headers:{Cookie:`vice_session=${'a'.repeat(64)}`}});
const scenarios = [
  ['client services', ctx => client({...ctx,request:new Request('https://example.test/api/services'),params:{path:['services']}}), 'client'],
  ['client booking', ctx => client({...ctx,request:new Request('https://example.test/api/bookings',{method:'POST',body:JSON.stringify({serviceId:1,masterId:1,date:'2099-01-01',time:'10:00',name:'Луна'})}),params:{path:['bookings']}}), 'client'],
  ['admin API', ctx => admin({...ctx,request,params:{path:['bookings']}}), 'admin'],
  ['admin page', ctx => page({...ctx,request}), 'admin']
];
for (const [label, run, group] of scenarios) {
  test(`${label}: отказ ограничителя не обращается к D1`, async () => {
    for (const [outcome,status] of [['missing',503],['error',503],['unexpected',503],['block',429]]) {
      const fixture = setup(outcome);
      const response = await run({env:fixture.env});
      assert.equal(response.status,status,outcome);
      assert.equal(fixture.calls(),0,outcome);
      if (outcome !== 'missing') assert.deepEqual(fixture.groups,[group]);
      assert.ok((await response.json()).error);
    }
  });
  test(`${label}: разрешённый запрос обрабатывается`, async () => {
    const fixture = setup('allow');
    await run({env:fixture.env});
    assert.deepEqual(fixture.groups,[group]);
    if (label === 'client booking') assert.equal(fixture.calls(), 0);
    else assert.ok(fixture.calls()>0);
  });
}

test('лимиты клиентских и административных запросов независимы', async () => {
  const fixture = setup('allow');
  const counts = new Map();
  fixture.env.REQUEST_LIMITER = {fetch:async request => {
    const {group} = await request.json();
    const count = (counts.get(group) ?? 0) + 1;
    counts.set(group, count);
    return new Response(null, {status:count === 1 ? 204 : 429});
  }};
  const runClient = scenarios[0][1];
  const runAdmin = scenarios[2][1];
  await runClient({env:fixture.env});
  const afterClient = fixture.calls();
  assert.ok(afterClient > 0);
  assert.equal((await runClient({env:fixture.env})).status,429);
  assert.equal(fixture.calls(),afterClient);
  await runAdmin({env:fixture.env});
  const afterAdmin = fixture.calls();
  assert.ok(afterAdmin > afterClient);
  assert.equal((await runAdmin({env:fixture.env})).status,429);
  assert.equal(fixture.calls(),afterAdmin);
});
