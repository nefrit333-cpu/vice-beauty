import { authorized } from './api/admin/[[path]].js';
import { limitResponse } from './limit.js';

export async function onRequestGet({request, env}) {
  const limited = await limitResponse(env, 'admin', request);
  if (limited) return limited;
  try {
    if (!await authorized(request, env)) return new Response(null,{status:302,headers:{Location:'/api/admin/login','Cache-Control':'no-store'}});
    return new Response(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>VICE BEAUTY — управление</title><link rel="stylesheet" href="/admin.css"><script type="module" src="/admin.js"></script></head><body><header><div><a href="/">VICE BEAUTY</a><span>Управление демосалоном</span></div><button id="logout" type="button">Выйти</button></header><main><h1>Расписание и записи</h1><p>Все имена и записи вымышлены. Время московское.</p><div id="notice" role="status" aria-live="polite"></div><section><h2>Демозаписи</h2><div id="bookings">Загрузка…</div></section><section><h2>Управление расписанием</h2><p>Один рабочий интервал на день. Чтобы закрыть день с записями, сначала отмените их.</p><form id="schedule-form"><label>Мастер<select id="master" required></select></label><label>Дата<input id="day" type="date" required></label><label>Начало<input id="start" type="time" min="00:00" max="23:30" step="1800" required></label><label>Окончание<input id="end" type="time" min="00:30" max="23:30" step="1800" required></label><div class="actions"><button type="submit">Сохранить время</button><button type="button" id="close-day">Закрыть день</button></div></form><h3>Ближайшее расписание</h3><div id="schedule">Загрузка…</div></section></main></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",'Referrer-Policy':'no-referrer'}});
  } catch { return new Response('Сервис временно недоступен.',{status:503,headers:{'Cache-Control':'no-store'}}); }
}
