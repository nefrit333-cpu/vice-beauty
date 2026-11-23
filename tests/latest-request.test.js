import test from 'node:test';
import assert from 'node:assert/strict';
import {latestRequest} from '../public/latest-request.js';

test('задержанный первый ответ не заменяет последний результат', async () => {
  const start = latestRequest();
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  let displayed = '';
  const first = start();
  const firstResult = delayed.then(() => { if (first()) displayed = 'первый'; });
  const second = start();
  await Promise.resolve().then(() => { if (second()) displayed = 'второй'; });
  release();
  await firstResult;
  assert.equal(displayed, 'второй');
});
