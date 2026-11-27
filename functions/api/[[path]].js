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
  const limited = await limitResponse(env, 'client', request);
  if (limited) return limited;
  const path = (params.path || []).join('/');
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
    if (request.method === 'POST' && path === 'bookings') {
      let data;
      try { data = await request.json(); } catch { return error('Некорректные данные записи.'); }
      if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).some(k => !['serviceId','masterId','date','time','name'].includes(k))) return error('Некорректные данные записи.');
      const { serviceId, masterId, date, time, name } = data;
      if (!positiveId(serviceId) || !positiveId(masterId) || !validDay(date) || typeof time !== 'string' || !/^([01]\d|2[0-3]):(00|30)$/.test(time) || typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 40 || !/^[\p{L}\p{M} -]+$/u.test(name.trim())) return error('Проверьте услугу, мастера, дату, время и вымышленное имя.');
      const [hour, minute] = time.split(':').map(Number);
      const start = hour * 60 + minute;
      if (!futureTime(date, start)) return error('Выберите будущее время.');
      const service = await env.DB.prepare('SELECT duration FROM services WHERE id=?').bind(serviceId).first();
      if (!service) return error('Услуга не найдена.');
      const schedule = await env.DB.prepare('SELECT sc.start_minute,sc.end_minute FROM schedule sc JOIN master_services ms ON ms.master_id=sc.master_id WHERE sc.master_id=? AND sc.day=? AND ms.service_id=?').bind(masterId, date, serviceId).first();
      if (!schedule || start < schedule.start_minute || start + service.duration > schedule.end_minute) return error('Выбранное время вне расписания мастера.');
      const id = crypto.randomUUID();
      try {
        await env.DB.prepare('INSERT INTO bookings(id,master_id,service_id,day,start_minute,duration,visitor_name) VALUES (?,?,?,?,?,?,?)').bind(id,masterId,serviceId,date,start,service.duration,name.trim()).run();
      } catch (err) {
        if (/UNIQUE constraint failed: occupied/i.test(String(err))) return error('Это время уже занято. Выберите другое.', 409);
        if (/invalid booking/i.test(String(err))) return error('Расписание изменилось. Выберите другое время.', 409);
        throw err;
      }
      return json({ id, message: 'Демозапись создана.', timezone: 'Europe/Moscow' }, 201);
    }
    return error('Маршрут не найден.', 404);
  } catch (err) {
    if (String(err).includes('demo paused')) return error('Запись временно приостановлена. Попробуйте позже.', 503);
    return error('Сервис временно недоступен. Попробуйте позже.', 503);
  }
}
