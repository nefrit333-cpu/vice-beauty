import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Miniflare} from 'miniflare';

test('миграция 0009 запрещает новые записи и сохраняет обслуживание', async () => {
  const mf = new Miniflare({workers:[{config:{name:'booking-disabled-test',compatibilityDate:'2026-11-01',manifest:{mainModule:'worker.js',modules:{'worker.js':{type:'esm',contents:'export default {fetch(){return new Response()}}'}}},env:{DB:{type:'d1',id:'booking-disabled-test'}}}}]});
  try {
    const db = await mf.getD1Database('DB');
    const run = (sql, ...args) => db.prepare(sql).bind(...args).run();
    const first = (sql, ...args) => db.prepare(sql).bind(...args).first();
    for (const name of ['0001_initial.sql','0002_booking_integrity.sql','0003_demo_schedule.sql','0004_admin.sql','0005_maintenance.sql','0006_pause.sql','0007_schedule_compat.sql','0008_start_paused.sql']) {
      const sql = await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
      for (const statement of sql.trim().split(/(?<=;)\s*\n(?=(?:CREATE|INSERT|WITH|PRAGMA|UPDATE)\b)/)) await run(statement);
    }
    await run('UPDATE demo_pause SET paused=0 WHERE id=1');
    await run("INSERT OR IGNORE INTO schedule VALUES(1,'2099-01-01',600,1200)");
    await run("INSERT INTO bookings(id,master_id,service_id,day,start_minute,duration,visitor_name) VALUES('existing',1,1,'2099-01-01',600,90,'Тест')");
    assert.equal((await first("SELECT COUNT(*) AS n FROM occupied WHERE booking_id='existing'")).n, 3);
    await run(await readFile(new URL('../migrations/0009_disable_booking.sql', import.meta.url), 'utf8'));
    await assert.rejects(run("INSERT INTO bookings(id,master_id,service_id,day,start_minute,duration,visitor_name) VALUES('new',1,1,'2099-01-01',780,90,'Тест')"), /booking disabled/);
    assert.equal((await first('SELECT COUNT(*) AS n FROM bookings')).n, 1);
    assert.equal((await first('SELECT COUNT(*) AS n FROM occupied')).n, 3);
    await run("UPDATE schedule SET end_minute=1170 WHERE master_id=1 AND day='2099-01-01'");
    assert.equal((await first("SELECT end_minute AS n FROM schedule WHERE master_id=1 AND day='2099-01-01'")).n, 1170);
    await run("DELETE FROM bookings WHERE id='existing'");
    assert.equal((await first('SELECT COUNT(*) AS n FROM occupied')).n, 0);
  } finally { await mf.dispose(); }
});
