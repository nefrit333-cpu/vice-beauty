import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Miniflare } from 'miniflare';
import { maintain, moscowDay } from '../workers/maintenance/worker.js';
import { onRequest } from '../functions/api/admin/[[path]].js';

test('обслуживание сохраняет закрытия, записи и удаляет истекшие данные в локальной D1', async () => {
  const mf = new Miniflare({ workers: [{ config: { name:'test', compatibilityDate:'2026-11-01', manifest:{mainModule:'worker.js',modules:{'worker.js':{type:'esm',contents:'export default {fetch(){return new Response()}}'}}}, env:{DB:{type:'d1',id:'test'}} } }] });
  try {
    const db = await mf.getD1Database('DB');
    for (const name of ['0001_initial.sql', '0002_booking_integrity.sql', '0003_demo_schedule.sql', '0004_admin.sql', '0005_maintenance.sql']) {
      const sql = await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
      for (const statement of sql.trim().split(/(?<=;)\s*\n(?=(?:CREATE|INSERT|WITH|PRAGMA)\b)/)) await db.prepare(statement).run();
    }
    const run = (sql, ...args) => db.prepare(sql).bind(...args).run();
    const first = (sql, ...args) => db.prepare(sql).bind(...args).first();
    const now = Date.parse('2026-11-24T21:00:00Z');
    assert.equal(moscowDay(now - 1), '2026-11-24');
    assert.equal(moscowDay(now), '2026-11-25');
    await run("INSERT INTO schedule_maintenance VALUES(1,'2026-11-25',600,1200)");
    await run("INSERT OR IGNORE INTO schedule VALUES(1,'2026-10-26',600,1200),(1,'2026-10-27',600,1200),(1,'2026-12-05',600,1200),(1,'2026-12-06',600,1200)");
    await run("INSERT INTO bookings(id,master_id,service_id,day,start_minute,duration,visitor_name) VALUES('old',1,1,'2026-10-26',600,90,'Луна'),('keep',1,1,'2026-10-27',600,90,'Луна')");
    await run("INSERT INTO schedule_closed VALUES(1,'2026-12-05')");
    await run("DELETE FROM schedule WHERE master_id=1 AND day='2026-12-05'");
    await run("UPDATE schedule SET end_minute=900 WHERE master_id=1 AND day='2026-12-06'");
    await run("INSERT INTO bookings(id,master_id,service_id,day,start_minute,duration,visitor_name) VALUES('future',1,1,'2026-12-06',600,90,'Луна')");
    await maintain(db, now);
    assert.equal((await first("SELECT COUNT(*) AS n FROM bookings WHERE id='old'")).n, 0);
    assert.equal((await first("SELECT COUNT(*) AS n FROM occupied WHERE booking_id='old'")).n, 0);
    assert.equal((await first("SELECT COUNT(*) AS n FROM bookings WHERE id='keep'")).n, 1);
    assert.equal((await first("SELECT COUNT(*) AS n FROM bookings WHERE id='future'")).n, 1);
    assert.equal((await first("SELECT COUNT(*) AS n FROM occupied WHERE booking_id='future'")).n, 3);
    assert.equal((await first("SELECT COUNT(*) AS n FROM schedule WHERE master_id=1 AND day='2026-12-05'")).n, 0);
    assert.equal((await first("SELECT end_minute AS n FROM schedule WHERE master_id=1 AND day='2026-12-06'")).n, 900);
    assert.equal((await first("SELECT through_day AS n FROM schedule_maintenance WHERE master_id=1")).n, '2027-01-24');
    const before = (await first('SELECT COUNT(*) AS n FROM schedule')).n;
    await maintain(db, now);
    assert.equal((await first('SELECT COUNT(*) AS n FROM schedule')).n, before);
    await run("INSERT INTO masters VALUES(4,'Тест','Тест')");
    await maintain(db, now);
    assert.equal((await first('SELECT COUNT(*) AS n FROM schedule WHERE master_id=4')).n, 0);
    const token = 'a'.repeat(64);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), b => b.toString(16).padStart(2, '0')).join('');
    await run('INSERT INTO admin_sessions VALUES(?,?,?)', hash, '123', Math.floor(Date.now()/1000)+3600);
    const env = { DB: db, REQUEST_LIMITER: { fetch: async () => new Response(null,{status:204}) }, ADMIN_ORIGIN:'https://example.test', ADMIN_OWNER_ID:'123', GITHUB_CLIENT_ID:'x', GITHUB_CLIENT_SECRET:'x' };
    const request = new Request('https://example.test/api/admin/schedule', {method:'DELETE',headers:{Cookie:`vice_session=${token}`,Origin:'https://example.test','X-Vice-Action':'1','Content-Type':'application/json'},body:JSON.stringify({masterId:1,date:'2027-01-25'})});
    const [response] = await Promise.all([onRequest({request,env,params:{path:['schedule']}}), maintain(db, Date.parse('2026-11-25T21:00:00Z'))]);
    assert.equal(response.status, 200);
    assert.equal((await first("SELECT COUNT(*) AS n FROM schedule WHERE master_id=1 AND day='2027-01-25'")).n, 0);
    assert.equal((await first("SELECT COUNT(*) AS n FROM schedule_closed WHERE master_id=1 AND day='2027-01-25'")).n, 1);
  } finally { await mf.dispose(); }
});
