import test from 'node:test';
import assert from 'node:assert/strict';

const base = process.env.API_URL || 'http://127.0.0.1:8791';
const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
async function call(path, body) {
  const response = await fetch(base + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
test('каталог доступен, запись отключена', async () => {
  const services = await call('/api/services');
  assert.equal(services.status, 200);
  assert.equal(services.body.timezone, 'Europe/Moscow');
  assert.equal(services.body.services.length, 4);
  const masters = await call('/api/masters?service=1');
  assert.equal(masters.body.masters[0].id, 1);
  const before = await call(`/api/availability?service=1&master=1&date=${day}`);
  assert.equal(before.status, 200);
  assert.ok(before.body.times.includes('10:00'));
  const booking = {serviceId:1, masterId:1, date:day, time:'10:00', name:'Вымышленная Алиса'};
  const outcomes = await Promise.all([call('/api/bookings', booking), call('/api/bookings', {...booking, time:'10:30'})]);
  assert.deepEqual(outcomes.map(x => x.status), [503,503]);
  assert.match(outcomes[0].body.error, /недоступна/);
  const after = await call(`/api/availability?service=1&master=1&date=${day}`);
  assert.deepEqual(after.body.times, before.body.times);
});
