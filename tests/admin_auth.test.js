import test from 'node:test';
import assert from 'node:assert/strict';
import { authorized } from '../functions/api/admin/[[path]].js';

const request = new Request('http://localhost/admin', {headers:{Cookie:`vice_session=${'a'.repeat(64)}`}});
const env = {ADMIN_OWNER_ID:'12345', ADMIN_ORIGIN:'https://example.test', GITHUB_CLIENT_ID:'local-test', GITHUB_CLIENT_SECRET:'local-test', DB:{prepare:()=>({bind:()=>({first:async()=>({owner_id:'12345'})})})}};
test('административная сессия требует настройки и совпадающий числовой ID', async () => {
  assert.equal(await authorized(request, env), true);
  for (const field of ['ADMIN_OWNER_ID','ADMIN_ORIGIN','GITHUB_CLIENT_ID','GITHUB_CLIENT_SECRET']) assert.equal(await authorized(request, {...env,[field]:''}), false);
  assert.equal(await authorized(request, {...env,ADMIN_OWNER_ID:'other'}), false);
  assert.equal(await authorized(request, {...env,ADMIN_ORIGIN:'http://example.test'}), false);
  assert.equal(await authorized(request, {...env,ADMIN_OWNER_ID:'999'}), false);
  assert.equal(await authorized(new Request('http://localhost/admin'), env), false);
});
