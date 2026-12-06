import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Miniflare } from 'miniflare';
import { onRequest as client } from '../functions/api/[[path]].js';
import { onRequest as admin } from '../functions/api/admin/[[path]].js';
import { maintain } from '../workers/maintenance/worker.js';
import { verifyPause } from '../scripts/verify-pause.mjs';

test('пауза защищает данные до и после миграции обслуживания', async () => {
  const mf = new Miniflare({workers:[{config:{name:'pause-test',compatibilityDate:'2026-11-01',manifest:{mainModule:'worker.js',modules:{'worker.js':{type:'esm',contents:'export default {fetch(){return new Response()}}'}}},env:{DB:{type:'d1',id:'pause-test'}}}}]});
  try {
    const db = await mf.getD1Database('DB');
    const run = (sql, ...args) => db.prepare(sql).bind(...args).run();
    const first = (sql, ...args) => db.prepare(sql).bind(...args).first();
    const apply = async path => {
      const sql = await readFile(new URL('../' + path, import.meta.url), 'utf8');
      for (const statement of sql.trim().split(/(?<=;)\s*\n(?=(?:CREATE|INSERT|WITH|PRAGMA)\b)/)) await run(statement);
    };
    for (const file of ['0001_initial.sql','0002_booking_integrity.sql','0003_demo_schedule.sql','0004_admin.sql']) await apply('migrations/' + file);
    await run("INSERT OR IGNORE INTO schedule(master_id,day,start_minute,end_minute) VALUES(1,'2026-12-05',600,1200),(1,'2026-12-06',600,1200),(1,'2026-12-07',600,1200)");
    const booking = (id,day) => run('INSERT INTO bookings(id,master_id,service_id,day,start_minute,duration,visitor_name) VALUES(?,1,1,?,600,90,?)', id,day,'Луна');
    await booking('before','2026-12-05');
    await apply('scripts/pause-before-0005.sql');
    await assert.rejects(booking('blocked','2026-12-06'), /demo paused/);
    await assert.rejects(run("DELETE FROM bookings WHERE id='before'"), /demo paused/);
    assert.equal((await first("SELECT COUNT(*) n FROM occupied WHERE booking_id='before'")).n,3);
    await apply('migrations/0005_maintenance.sql');
    await apply('migrations/0006_pause.sql');
    await apply('migrations/0007_schedule_compat.sql');
    assert.equal((await first('SELECT paused FROM demo_pause WHERE id=1')).paused,1);
    const expected = await readFile(new URL('../migrations/0006_pause.sql', import.meta.url), 'utf8');
    const verify = async () => {
      const triggers = await db.prepare("SELECT 'trigger' kind,name,sql,NULL value FROM sqlite_master WHERE type='trigger' AND name LIKE 'pause_%'").all();
      const flags = await db.prepare("SELECT 'flag' kind,NULL name,NULL sql,paused value FROM demo_pause WHERE id=1").all();
      return [...triggers.results,...flags.results];
    };
    assert.deepEqual(verifyPause(await verify(),expected,'full'),[]);
    const altered = await verify();
    altered.find(row => row.name === 'pause_schedule_delete').sql = 'CREATE TRIGGER pause_schedule_delete AFTER DELETE ON schedule BEGIN SELECT 1; END';
    assert.match(verifyPause(altered,expected,'full').join(),/Отличается триггер pause_schedule_delete/);
    await assert.rejects(run("INSERT INTO schedule_closed VALUES(1,'2026-12-07')"), /demo paused/);
    await assert.rejects(run("INSERT INTO schedule_maintenance VALUES(1,'2026-12-07',600,1200)"), /demo paused/);
    await assert.rejects(run("UPDATE schedule SET end_minute=900 WHERE master_id=1 AND day='2026-12-07'"), /demo paused/);
    const env={DB:db,REQUEST_LIMITER:{fetch:async()=>new Response(null,{status:204})}};
    const request=new Request('https://example.test/api/bookings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({serviceId:1,masterId:1,date:'2026-12-06',time:'10:00',name:'Луна'})});
    const response=await client({request,env,params:{path:['bookings']}});
    assert.equal(response.status,503);
    assert.match((await response.json()).error,/временно недоступна/);
    const token='a'.repeat(64);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
    await run('INSERT INTO admin_sessions VALUES(?,?,?)',hash,'123',Math.floor(Date.now()/1000)+3600);
    Object.assign(env,{ADMIN_ORIGIN:'https://example.test',ADMIN_OWNER_ID:'123',GITHUB_CLIENT_ID:'x',GITHUB_CLIENT_SECRET:'x'});
    const adminRequest=new Request('https://example.test/api/admin/schedule',{method:'PUT',headers:{Cookie:`vice_session=${token}`,Origin:'https://example.test','X-Vice-Action':'1','Content-Type':'application/json'},body:JSON.stringify({masterId:1,date:'2026-12-07',startMinute:600,endMinute:900})});
    const adminResponse=await admin({request:adminRequest,env,params:{path:['schedule']}});
    assert.equal(adminResponse.status,503);
    assert.match((await adminResponse.json()).error,/приостановлены/);
    await run('UPDATE demo_pause SET paused=0 WHERE id=1');
    await apply('scripts/pause-before-0005.sql');
    assert.equal((await first('SELECT paused FROM demo_pause WHERE id=1')).paused,1);
    await run('UPDATE demo_pause SET paused=0 WHERE id=1');
    await run("DELETE FROM schedule WHERE master_id=1 AND day='2099-01-01'");
    assert.equal((await first("SELECT COUNT(*) n FROM schedule_closed WHERE master_id=1 AND day='2099-01-01'")).n,0);
    await run("INSERT INTO schedule_maintenance VALUES(1,'2026-11-25',600,1200)");
    await Promise.all([run("DELETE FROM schedule WHERE master_id=1 AND day='2026-12-10'"),maintain(db,Date.parse('2026-11-26T12:00:00Z'))]);
    assert.equal((await first("SELECT COUNT(*) n FROM schedule WHERE master_id=1 AND day='2026-12-10'")).n,0);
    assert.equal((await first("SELECT COUNT(*) n FROM schedule_closed WHERE master_id=1 AND day='2026-12-10'")).n,1);
    await run("INSERT INTO schedule(master_id,day,start_minute,end_minute) VALUES(1,'2026-12-10',600,1200) ON CONFLICT(master_id,day) DO UPDATE SET start_minute=excluded.start_minute,end_minute=excluded.end_minute");
    assert.equal((await first("SELECT COUNT(*) n FROM schedule_closed WHERE master_id=1 AND day='2026-12-10'")).n,0);
    await run("UPDATE schedule_maintenance SET through_day='2026-11-25' WHERE master_id=1");
    await run('UPDATE demo_pause SET paused=1 WHERE id=1');
    await assert.rejects(maintain(db,Date.parse('2026-11-26T12:00:00Z')), /demo paused/);
    await run('UPDATE demo_pause SET paused=0 WHERE id=1');
    await run("DELETE FROM bookings WHERE id='before'");
    assert.equal((await first("SELECT COUNT(*) n FROM occupied WHERE booking_id='before'")).n,0);
    await booking('first','2026-12-22');
    await run('UPDATE demo_pause SET paused=1 WHERE id=1');
    assert.equal((await first("SELECT COUNT(*) n FROM occupied WHERE booking_id='first'")).n,3);
    await assert.rejects(booking('second','2026-12-23'),/demo paused/);
    for (let i=0;i<12;i++) {
      await run('UPDATE demo_pause SET paused=0 WHERE id=1');
      const day='2026-12-'+String(8+i).padStart(2,'0');
      const [result,pause]=await Promise.allSettled([booking('race'+i,day),run('UPDATE demo_pause SET paused=1 WHERE id=1')]);
      assert.equal(pause.status,'fulfilled');
      assert.equal((await first('SELECT COUNT(*) n FROM bookings WHERE id=?','race'+i)).n,result.status==='fulfilled'?1:0);
      assert.equal((await first('SELECT COUNT(*) n FROM occupied WHERE booking_id=?','race'+i)).n,result.status==='fulfilled'?3:0);
      await assert.rejects(booking('late'+i,day),/demo paused/);
    }
    await run('DELETE FROM demo_pause WHERE id=1');
    await assert.rejects(booking('missing','2026-12-21'),/demo paused/);
  } finally { await mf.dispose(); }
});

test('новая база закрыта до проверки и открывается после неё', async () => {
  const mf = new Miniflare({workers:[{config:{name:'fresh-pause',compatibilityDate:'2026-11-01',manifest:{mainModule:'worker.js',modules:{'worker.js':{type:'esm',contents:'export default {fetch(){return new Response()}}'}}},env:{DB:{type:'d1',id:'fresh-pause'}}}}]});
  try {
    const db = await mf.getD1Database('DB');
    const run = sql => db.prepare(sql).run();
    for (const name of ['0001_initial.sql','0002_booking_integrity.sql','0003_demo_schedule.sql','0004_admin.sql','0005_maintenance.sql','0006_pause.sql','0007_schedule_compat.sql','0008_start_paused.sql']) {
      const sql = await readFile(new URL('../migrations/' + name, import.meta.url), 'utf8');
      for (const statement of sql.trim().split(/(?<=;)\s*\n(?=(?:CREATE|INSERT|WITH|PRAGMA)\b)/)) await run(statement);
    }
    const triggers = await db.prepare("SELECT 'trigger' kind,name,sql,NULL value FROM sqlite_master WHERE type='trigger' AND name LIKE 'pause_%'").all();
    const flags = await db.prepare("SELECT 'flag' kind,NULL name,NULL sql,paused value FROM demo_pause WHERE id=1").all();
    const expected = await readFile(new URL('../migrations/0006_pause.sql', import.meta.url), 'utf8');
    assert.deepEqual(verifyPause([...triggers.results,...flags.results],expected,'full'),[]);
    for (const table of ['bookings','occupied','admin_sessions']) assert.equal((await db.prepare('SELECT count(*) n FROM '+table).first()).n,0);
    const day=(await db.prepare('SELECT day FROM schedule WHERE master_id=1 ORDER BY day LIMIT 1').first()).day;
    const booking = () => db.prepare("INSERT INTO bookings(id,master_id,service_id,day,start_minute,duration,visitor_name) VALUES('fresh',1,1,?,600,90,'Луна')").bind(day).run();
    await assert.rejects(booking(),/demo paused/);
    await run('UPDATE demo_pause SET paused=0 WHERE id=1');
    await booking();
    assert.equal((await db.prepare("SELECT count(*) n FROM occupied WHERE booking_id='fresh'").first()).n,3);
  } finally { await mf.dispose(); }
});
