import { limitResponse } from '../../limit.js';
const reply = (data, status = 200) => Response.json(data, {status, headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail = (message, status) => reply({error:message}, status);
const cookie = (request, key) => request.headers.get('Cookie')?.split(';').map(x => x.trim()).find(x => x.startsWith(key+'='))?.slice(key.length+1);
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), x => x.toString(16).padStart(2,'0')).join('');
const hash = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), x => x.toString(16).padStart(2,'0')).join('');
const sessionCookie = (value, age) => `vice_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10) === value;
const id = value => Number.isSafeInteger(value) && value > 0;
function configured(env) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !/^[1-9]\d*$/.test(env.ADMIN_OWNER_ID || '') || !env.ADMIN_ORIGIN) return false;
  try { const origin = new URL(env.ADMIN_ORIGIN); return origin.origin === env.ADMIN_ORIGIN && (origin.protocol === 'https:' || (origin.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(origin.hostname))); } catch { return false; }
}

export async function authorized(request, env) {
  if (!configured(env)) return false;
  const token = cookie(request, 'vice_session');
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return false;
  const row = await env.DB.prepare('SELECT owner_id FROM admin_sessions WHERE token_hash=? AND expires_at>?').bind(await hash(token), Math.floor(Date.now()/1000)).first();
  return row?.owner_id === env.ADMIN_OWNER_ID;
}

export async function onRequest({request, env, params}) {
  const limited = await limitResponse(env, 'admin', request);
  if (limited) return limited;
  const path = (params.path || []).join('/');
  const url = new URL(request.url);
  try {
    if (path === 'login' && request.method === 'GET') {
      if (!configured(env) || url.origin !== env.ADMIN_ORIGIN) return fail('Вход не настроен.', 503);
      const state = random();
      const authorize = new URL('https://github.com/login/oauth/authorize');
      authorize.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
      authorize.searchParams.set('redirect_uri', `${env.ADMIN_ORIGIN}/api/admin/callback`);
      authorize.searchParams.set('state', state);
      return new Response(null,{status:302,headers:{Location:authorize.toString(),'Set-Cookie':`vice_oauth=${state}; Path=/api/admin/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=300`,'Cache-Control':'no-store'}});
    }
    if (path === 'callback' && request.method === 'GET') {
      if (!configured(env) || url.origin !== env.ADMIN_ORIGIN) return fail('Вход не настроен.', 503);
      const state = url.searchParams.get('state');
      const code = url.searchParams.get('code');
      if (!state || !/^[a-f0-9]{64}$/.test(state) || state !== cookie(request,'vice_oauth') || !code) return fail('Не удалось подтвердить вход.', 403);
      const tokenResponse = await fetch('https://github.com/login/oauth/access_token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,code,redirect_uri:`${env.ADMIN_ORIGIN}/api/admin/callback`})});
      const tokenData = await tokenResponse.json();
      if (!tokenResponse.ok || !tokenData.access_token) return fail('Не удалось подтвердить вход.', 403);
      const userResponse = await fetch('https://api.github.com/user',{headers:{Authorization:`Bearer ${tokenData.access_token}`,'User-Agent':'vice-beauty-admin',Accept:'application/vnd.github+json'}});
      const user = await userResponse.json();
      if (!userResponse.ok || !Number.isSafeInteger(user.id) || user.id <= 0 || String(user.id) !== env.ADMIN_OWNER_ID) return fail('Доступ запрещён.', 403);
      const token = random();
      await env.DB.prepare('INSERT INTO admin_sessions(token_hash,owner_id,expires_at) VALUES(?,?,?)').bind(await hash(token),env.ADMIN_OWNER_ID,Math.floor(Date.now()/1000)+28800).run();
      const headers = new Headers({Location:'/admin','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
      headers.append('Set-Cookie',sessionCookie(token,28800));
      headers.append('Set-Cookie','vice_oauth=; Path=/api/admin/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
      return new Response(null,{status:302,headers});
    }
    if (!await authorized(request, env)) return fail('Требуется вход владельца.', 401);
    if (request.method !== 'GET' && (request.headers.get('Origin') !== env.ADMIN_ORIGIN || request.headers.get('X-Vice-Action') !== '1')) return fail('Запрос отклонён.', 403);
    if (path === 'me' && request.method === 'GET') return reply({authorized:true});
    if (path === 'bookings' && request.method === 'GET') {
      const day = url.searchParams.get('date');
      const master = url.searchParams.get('master');
      if ((day !== null && !validDate(day)) || (master !== null && (!/^\d+$/.test(master) || !id(Number(master))))) return fail('Проверьте дату и мастера.',400);
      const rows = await env.DB.prepare('SELECT b.id,b.day,b.start_minute,b.duration,b.visitor_name,s.name AS service,m.name AS master FROM bookings b JOIN services s ON s.id=b.service_id JOIN masters m ON m.id=b.master_id WHERE (? IS NULL OR b.day=?) AND (? IS NULL OR b.master_id=?) ORDER BY b.day,b.start_minute').bind(day,day,master === null ? null : Number(master),master === null ? null : Number(master)).all();
      return reply({bookings:rows.results});
    }
    if (path === 'schedule' && request.method === 'GET') {
      const masters = await env.DB.prepare('SELECT id,name FROM masters ORDER BY id').all();
      const schedules = await env.DB.prepare('SELECT master_id,day,start_minute,end_minute FROM schedule WHERE day >= date(\'now\',\'+3 hours\') ORDER BY day,master_id').all();
      return reply({masters:masters.results,schedule:schedules.results});
    }
    if (path === 'schedule' && request.method === 'PUT') {
      const data = await request.json();
      if (!data || !id(data.masterId) || !validDate(data.date) || !Number.isInteger(data.startMinute) || !Number.isInteger(data.endMinute) || data.startMinute < 0 || data.endMinute > 1440 || data.startMinute >= data.endMinute || data.startMinute%30 || data.endMinute%30) return fail('Проверьте расписание.',400);
      try { await env.DB.batch([env.DB.prepare('DELETE FROM schedule_closed WHERE master_id=? AND day=?').bind(data.masterId,data.date), env.DB.prepare('INSERT INTO schedule(master_id,day,start_minute,end_minute) VALUES(?,?,?,?) ON CONFLICT(master_id,day) DO UPDATE SET start_minute=excluded.start_minute,end_minute=excluded.end_minute').bind(data.masterId,data.date,data.startMinute,data.endMinute)]); }
      catch (err) { if (String(err).includes('schedule has bookings')) return fail('Расписание пересекается с существующей записью.',409); throw err; }
      return reply({ok:true});
    }
    if (path === 'schedule' && request.method === 'DELETE') {
      const data = await request.json();
      if (!data || !id(data.masterId) || !validDate(data.date)) return fail('Проверьте мастера и дату.',400);
      try { await env.DB.batch([env.DB.prepare('DELETE FROM schedule WHERE master_id=? AND day=?').bind(data.masterId,data.date), env.DB.prepare('INSERT OR IGNORE INTO schedule_closed(master_id,day) VALUES(?,?)').bind(data.masterId,data.date)]); }
      catch (err) { if (String(err).includes('schedule has bookings')) return fail('На этот день есть записи.',409); throw err; }
      return reply({ok:true});
    }
    if (path.startsWith('bookings/') && request.method === 'DELETE') {
      const bookingId = path.slice(9);
      if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return fail('Некорректная запись.',400);
      const result = await env.DB.prepare('DELETE FROM bookings WHERE id=?').bind(bookingId).run();
      return result.meta.changes ? reply({ok:true}) : fail('Запись не найдена.',404);
    }
    if (path === 'logout' && request.method === 'POST') {
      await env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash=? OR expires_at<=?').bind(await hash(cookie(request,'vice_session')),Math.floor(Date.now()/1000)).run();
      return new Response(null,{status:204,headers:{'Set-Cookie':sessionCookie('',0),'Cache-Control':'no-store'}});
    }
    return fail('Маршрут не найден.',404);
  } catch (err) {
    if (String(err).includes('demo paused')) return fail('Изменения временно приостановлены.',503);
    return fail('Сервис временно недоступен.',503);
  }
}
