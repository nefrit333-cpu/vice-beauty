import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequest} from '../functions/api/admin/[[path]].js';

test('OAuth callback проверяет state и владельца при подмене GitHub', async () => {
  const state = 'a'.repeat(64);
  let calls = 0;
  let inserts = 0;
  const env = {
    ADMIN_OWNER_ID:'12345', ADMIN_ORIGIN:'https://example.test',
    GITHUB_CLIENT_ID:'local-test', GITHUB_CLIENT_SECRET:'local-test',
    REQUEST_LIMITER:{fetch:async () => new Response(null, {status:204})},
    DB:{prepare:() => ({bind:() => ({run:async () => { inserts++; }})})}
  };
  const original = globalThis.fetch;
  let owner = 12345;
  globalThis.fetch = async () => {
    calls++;
    return Response.json(calls % 2 ? {access_token:'test-token'} : {id:owner});
  };
  const callback = cookie => onRequest({env, params:{path:['callback']}, request:new Request(`https://example.test/api/admin/callback?code=test&state=${state}`, {headers:{Cookie:cookie}})});
  try {
    assert.equal((await callback('vice_oauth=wrong')).status,403);
    assert.equal(calls,0);
    owner = 999;
    assert.equal((await callback(`vice_oauth=${state}`)).status,403);
    assert.equal(inserts,0);
    owner = 12345;
    const response = await callback(`vice_oauth=${state}`);
    assert.equal(response.status,302);
    assert.equal(response.headers.get('location'),'/admin');
    assert.match(response.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Lax/);
    assert.equal(inserts,1);
  } finally { globalThis.fetch = original; }
});
