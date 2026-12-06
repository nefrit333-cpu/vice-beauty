import { limitResponse } from '../limit.js';
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const error = (message, status = 400) => json({ error: message }, status);
const todayMoscow = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const validDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day + 'T00:00:00Z')) && new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) === day && day >= todayMoscow();
const positiveId = value => Number.isSafeInteger(value) && value > 0;
const timeString = minute => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const futureTime = (day, minute) => Date.parse(`${day}T${timeString(minute)}:00+03:00`) > Date.now();

async function available(db, serviceId, masterId, day) {
  const row = await db.prepare(`SELECT s.duration, sc.start_minute, sc.end_minute FROM services s JOIN master_services ms ON ms.service_id=s.id JOIN schedule sc ON sc.master_id=ms.master_id WHERE s.id=? AND ms.master_id=? AND sc.day=?`).bind(serviceId, masterId, day).first();
  if (!row) return [];
  const occupied = await db.prepare('SELECT minute FROM occupied WHERE master_id=? AND day=?').bind(masterId, day).all();
  const taken = new Set(occupied.results.map(item => item.minute));
  const result = [];
  for (let start = row.start_minute; start + row.duration <= row.end_minute; start += 30) {
    if (futureTime(day, start) && Array.from({length: row.duration / 30}, (_, i) => start + i * 30).every(slot => !taken.has(slot))) result.push(timeString(start));
  }
  return result;
}

export async function onRequest({ request, env, params }) {
  const path = (params.path || []).join('/');
  const limited = await limitResponse(env, 'client', request);
  if (limited) return limited;
  if (request.method === 'POST' && path === 'bookings') return error('Онлайн-запись временно недоступна.', 503);
  const url = new URL(request.url);
  try {
    if (request.method === 'GET' && path === 'services') {
      const result = await env.DB.prepare('SELECT id,name,category,price,duration FROM services ORDER BY id').all();
      return json({ services: result.results, timezone: 'Europe/Moscow' });
    }
    if (request.method === 'GET' && path === 'masters') {
      const service = Number(url.searchParams.get('service'));
      if (!positiveId(service)) return error('Укажите услугу.');
      const result = await env.DB.prepare('SELECT m.id,m.name,m.description FROM masters m JOIN master_services ms ON ms.master_id=m.id WHERE ms.service_id=? ORDER BY m.id').bind(service).all();
      return json({ masters: result.results });
    }
    if (request.method === 'GET' && path === 'availability') {
      const service = Number(url.searchParams.get('service'));
      const master = Number(url.searchParams.get('master'));
      const day = url.searchParams.get('date');
      if (!positiveId(service) || !positiveId(master) || !validDay(day)) return error('Укажите услугу, мастера и корректную дату.');
      return json({ date: day, timezone: 'Europe/Moscow', times: await available(env.DB, service, master, day) });
    }
    return error('Маршрут не найден.', 404);
  } catch (err) {
    if (String(err).includes('demo paused')) return error('Запись временно приостановлена. Попробуйте позже.', 503);
    return error('Сервис временно недоступен. Попробуйте позже.', 503);
  }
}
