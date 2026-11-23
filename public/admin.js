import { latestRequest } from './latest-request.js';
const $ = id => document.getElementById(id);
const beginRefresh = latestRequest();
const notice = $('notice');
function show(text, error = false) { notice.textContent = text; notice.classList.toggle('error', error); }
async function api(path, options = {}) {
  const response = await fetch('/api/admin/' + path, { ...options, headers:{'Content-Type':'application/json','X-Vice-Action':'1'} });
  if (response.status === 401) { location.assign('/api/admin/login'); throw new Error('Сессия завершилась.'); }
  if (response.status === 204) return {};
  const data = await response.json();
  if (!response.ok) { const error = new Error(data.error || 'Не удалось выполнить действие.'); error.status = response.status; throw error; }
  return data;
}
const time = minute => `${String(Math.floor(minute / 60)).padStart(2,'0')}:${String(minute % 60).padStart(2,'0')}`;
const minutes = text => { const [h,m] = text.split(':').map(Number); return h*60+m; };
const endInput = $('end');
const endSelect = document.createElement('select');
endSelect.id = 'end'; endSelect.required = true;
endSelect.append(new Option('Выберите время', ''));
for (let minute = 30; minute <= 1440; minute += 30) endSelect.append(new Option(time(minute), time(minute)));
endInput.replaceWith(endSelect);
const filters = document.createElement('form');
filters.className = 'filters';
const dateLabel = document.createElement('label'); dateLabel.textContent = 'Дата записи';
const filterDate = document.createElement('input'); filterDate.type = 'date'; dateLabel.append(filterDate);
const masterLabel = document.createElement('label'); masterLabel.textContent = 'Мастер';
const filterMaster = document.createElement('select'); masterLabel.append(filterMaster);
const filterSubmit = document.createElement('button'); filterSubmit.type = 'submit'; filterSubmit.textContent = 'Показать';
const filterReset = document.createElement('button'); filterReset.type = 'button'; filterReset.textContent = 'Сбросить';
filters.append(dateLabel, masterLabel, filterSubmit, filterReset);
$('bookings').before(filters);
const scheduleFeedback = document.createElement('p'); scheduleFeedback.className = 'schedule-feedback'; scheduleFeedback.setAttribute('role','status'); scheduleFeedback.setAttribute('aria-live','polite');
$('schedule-form').after(scheduleFeedback);
filters.addEventListener('submit', event => { event.preventDefault(); refresh(); });
filterReset.addEventListener('click', () => { filterDate.value = ''; filterMaster.value = ''; refresh(); });
function entry(title, detail, button) {
  const row = document.createElement('div'); row.className = 'entry';
  const content = document.createElement('div'); const strong = document.createElement('strong'); strong.textContent = title;
  const p = document.createElement('p'); p.textContent = detail; content.append(strong,p); row.append(content);
  if (button) row.append(button); return row;
}
async function refresh() {
  const isCurrent = beginRefresh();
  try {
    const query = new URLSearchParams(); if (filterDate.value) query.set('date', filterDate.value); if (filterMaster.value) query.set('master', filterMaster.value);
    const [bookings, schedule] = await Promise.all([api('bookings' + (query.size ? '?' + query : '')),api('schedule')]);
    if (!isCurrent()) return;
    const list = $('bookings'); list.replaceChildren();
    for (const booking of bookings.bookings) {
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Отменить';
      cancel.setAttribute('aria-label', `Отменить запись: ${booking.visitor_name}, ${booking.day}, ${time(booking.start_minute)}`);
      cancel.addEventListener('click', async () => { if (!confirm('Отменить демозапись и освободить время?')) return; cancel.disabled = true; try { await api('bookings/'+encodeURIComponent(booking.id),{method:'DELETE'}); show('Демозапись отменена, время освобождено.'); await refresh(); } catch (err) { show(err.message,true); cancel.disabled = false; } });
      list.append(entry(`${booking.day} · ${time(booking.start_minute)} · ${booking.visitor_name}`,`${booking.service} · ${booking.master} · ${booking.duration} мин`,cancel));
    }
    if (!bookings.bookings.length) list.textContent = 'По выбранным условиям записей нет.';
    const select = $('master'); const previous = select.value; select.replaceChildren(new Option('Выберите мастера',''),...schedule.masters.map(master => new Option(master.name,master.id))); select.value = previous;
    const selectedFilter = filterMaster.value; filterMaster.replaceChildren(new Option('Все мастера',''), ...schedule.masters.map(master => new Option(master.name,master.id))); filterMaster.value = selectedFilter;
    const scheduleList = $('schedule'); scheduleList.replaceChildren();
    for (const row of schedule.schedule) { const master = schedule.masters.find(m => m.id === row.master_id); scheduleList.append(entry(`${row.day} · ${master?.name || 'Мастер'}`,`${time(row.start_minute)}–${time(row.end_minute)}`)); }
    if (!schedule.schedule.length) scheduleList.textContent = 'Расписание отсутствует.';
  } catch (err) { if (isCurrent()) show(err.message,true); }
}
function selection() { return {masterId:Number($('master').value),date:$('day').value}; }
$('schedule-form').addEventListener('submit', async event => {
  event.preventDefault(); const data = {...selection(),startMinute:minutes($('start').value),endMinute:minutes($('end').value)};
  try { await api('schedule',{method:'PUT',body:JSON.stringify(data)}); scheduleFeedback.textContent = 'Расписание сохранено.'; scheduleFeedback.classList.remove('error'); await refresh(); } catch (err) { scheduleFeedback.textContent = err.message; scheduleFeedback.classList.add('error'); }
});
$('close-day').addEventListener('click', async () => {
  const data = selection(); if (!data.masterId || !data.date) { show('Выберите мастера и дату.',true); return; }
  if (!confirm('Закрыть этот день для записи?')) return;
  try { await api('schedule',{method:'DELETE',body:JSON.stringify(data)}); scheduleFeedback.textContent = 'День закрыт.'; scheduleFeedback.classList.remove('error'); await refresh(); } catch (err) { scheduleFeedback.textContent = err.message; scheduleFeedback.classList.add('error'); }
});
$('logout').addEventListener('click', async () => { try { await api('logout',{method:'POST'}); location.assign('/'); } catch (err) { show(err.message,true); } });
refresh();
