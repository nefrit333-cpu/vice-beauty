const $ = id => document.getElementById(id);
const form = $('booking-form');
const service = $('service');
const master = $('master');
const date = $('date');
const name = $('name');
const timeOptions = $('time-options');
const timeMessage = $('time-message');
const timeFieldset = $('time-fieldset');
const message = $('form-message');
const submit = $('submit');
let services = [];
let masterRequest = 0;
let timeRequest = 0;

const option = (value, label) => new Option(label, value);
const today = new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Moscow', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
date.min = today;
form.noValidate = true;
const fields = {service, master, date, time: timeFieldset, name};
const errors = {};
for (const [key, field] of Object.entries(fields)) {
  const error = document.createElement('p');
  error.id = `${key}-error`;
  error.className = 'field-error';
  field.insertAdjacentElement('afterend', error);
  errors[key] = error;
  field.setAttribute('aria-describedby', key === 'time' ? 'time-message time-error' : key === 'name' ? 'name-hint name-error' : `${key}-error`);
}
const serviceSummary = document.createElement('p');
serviceSummary.id = 'service-summary';
serviceSummary.className = 'service-summary';
serviceSummary.setAttribute('aria-live', 'polite');
service.insertAdjacentElement('afterend', serviceSummary);
service.setAttribute('aria-describedby', 'service-summary service-error');
errors.name.nextElementSibling.id = 'name-hint';
timeMessage.setAttribute('role', 'status');
timeMessage.setAttribute('aria-live', 'polite');

function fieldError(key, text = '') {
  errors[key].textContent = text;
  if (text) fields[key].setAttribute('aria-invalid', 'true');
  else fields[key].removeAttribute('aria-invalid');
  if (key === 'time') for (const input of timeOptions.querySelectorAll('input')) {
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
}
for (const key of ['service', 'master', 'date', 'name']) fields[key].addEventListener(key === 'name' ? 'input' : 'change', () => fieldError(key));
timeOptions.addEventListener('change', () => fieldError('time'));

async function api(path, options) {
  const response = await fetch(path, options);
  let data;
  try { data = await response.json(); } catch { throw new Error('Не удалось получить ответ сервера. Попробуйте ещё раз.'); }
  if (!response.ok) { const err = new Error(data.error || 'Сервис временно недоступен.'); err.status = response.status; throw err; }
  return data;
}
function setMessage(text = '', success = false) {
  message.textContent = text;
  message.classList.toggle('success', success);
}
function resetTimes(text = 'Выберите мастера и дату') {
  timeRequest++;
  fieldError('time');
  timeOptions.replaceChildren();
  timeMessage.textContent = text;
  timeFieldset.disabled = true;
}
function formatPrice(value) { return new Intl.NumberFormat('ru-RU').format(value) + ' ₽'; }
function renderServices() {
  const list = $('service-list');
  list.replaceChildren();
  for (const [index, item] of services.entries()) {
    const row = document.createElement('article');
    row.className = 'service-row';
    const number = document.createElement('span'); number.className = 'number'; number.textContent = String(index + 1).padStart(2, '0');
    const title = document.createElement('div');
    const heading = document.createElement('h3'); heading.textContent = item.name;
    const category = document.createElement('span'); category.className = 'category'; category.textContent = item.category;
    title.append(heading, category);
    const duration = document.createElement('span'); duration.className = 'duration'; duration.textContent = `${item.duration} мин`;
    const price = document.createElement('span'); price.className = 'price'; price.textContent = formatPrice(item.price);
    const link = document.createElement('a'); link.href = '#booking'; link.setAttribute('aria-label', `Записаться: ${item.name}`);
    link.textContent = 'Записаться';
    link.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'mouse') return;
      const bounds = link.getBoundingClientRect();
      link.style.setProperty('--entry-x', `${event.clientX - bounds.left}px`);
      link.style.setProperty('--entry-y', `${event.clientY - bounds.top}px`);
    });
    link.addEventListener('click', () => { service.value = String(item.id); service.dispatchEvent(new Event('change')); });
    row.append(number, title, duration, price, link); list.append(row);
  }
}
async function loadServices() {
  try {
    const data = await api('/api/services'); services = data.services;
    renderServices();
    service.replaceChildren(option('', 'Выберите услугу'), ...services.map(item => option(item.id, item.name)));
    if (!services.length) $('service-list').textContent = 'Сейчас услуги недоступны.';
  } catch (err) {
    const text = err.status === 429 || err.status === 503 ? err.message : 'Не удалось загрузить услуги. Обновите страницу и попробуйте снова.';
    $('service-list').textContent = text;
    setMessage(text);
    service.disabled = true;
  }
}
service.addEventListener('change', async () => {
  const selectedService = services.find(item => item.id === Number(service.value));
  serviceSummary.textContent = selectedService ? `${selectedService.name} · ${formatPrice(selectedService.price)} · ${selectedService.duration} мин` : '';
  const request = ++masterRequest;
  setMessage(); resetTimes(); date.value = ''; date.disabled = true;
  master.disabled = true; master.replaceChildren(option('', service.value ? 'Загружаем мастеров…' : 'Сначала выберите услугу'));
  if (!service.value) return;
  try {
    const data = await api(`/api/masters?service=${encodeURIComponent(service.value)}`);
    if (request !== masterRequest) return;
    master.replaceChildren(option('', data.masters.length ? 'Выберите мастера' : 'Нет доступных мастеров'), ...data.masters.map(item => option(item.id, item.name)));
    master.disabled = !data.masters.length;
  } catch (err) {
    if (request !== masterRequest) return;
    master.replaceChildren(option('', 'Не удалось загрузить мастеров'));
    setMessage(err.status === 429 || err.status === 503 ? err.message : 'Не удалось загрузить мастеров. Выберите услугу ещё раз.');
  }
});
master.addEventListener('change', () => { setMessage(); date.value = ''; date.disabled = !master.value; resetTimes(); });
date.addEventListener('change', () => { setMessage(); loadTimes(); });
async function loadTimes(notice = '') {
  resetTimes('Загружаем свободное время…');
  const request = timeRequest;
  if (!service.value || !master.value || !date.value) { resetTimes(); return; }
  try {
    const data = await api(`/api/availability?service=${encodeURIComponent(service.value)}&master=${encodeURIComponent(master.value)}&date=${encodeURIComponent(date.value)}`);
    if (request !== timeRequest) return;
    timeMessage.textContent = data.times.length ? (notice || 'Выберите удобное время') : 'На эту дату свободного времени нет. Выберите другую дату.';
    for (const time of data.times) {
      const label = document.createElement('label');
      const input = document.createElement('input'); input.type = 'radio'; input.name = 'time'; input.value = time; input.required = true; input.setAttribute('aria-describedby', 'time-message time-error');
      const text = document.createElement('span'); text.textContent = time;
      label.append(input, text); timeOptions.append(label);
    }
    timeFieldset.disabled = !data.times.length;
  } catch (err) {
    if (request !== timeRequest) return;
    timeMessage.textContent = err.status === 429 || err.status === 503 ? err.message : 'Не удалось загрузить время. Измените дату и попробуйте снова.';
  }
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  for (const key of Object.keys(fields)) fieldError(key);
  const problems = [];
  if (!service.value) problems.push(['service', 'Выберите услугу.']);
  if (service.value && !master.value) problems.push(['master', 'Выберите мастера.']);
  if (master.value && (!date.value || !date.validity.valid)) problems.push(['date', 'Выберите корректную дату не раньше сегодняшнего дня.']);
  const selected = form.querySelector('input[name="time"]:checked');
  if (master.value && date.value && date.validity.valid && !selected) problems.push(['time', 'Выберите свободное время.']);
  if (!/^[\p{L}\p{M} -]{2,40}$/u.test(name.value.trim())) problems.push(['name', 'Введите имя: от 2 до 40 букв.']);
  if (problems.length) {
    setMessage('Проверьте заполнение формы.');
    for (const [key, text] of problems) fieldError(key, text);
    const first = problems[0][0];
    (first === 'time' ? timeOptions.querySelector('input') || date : fields[first]).focus();
    return;
  }
  submit.disabled = true; setMessage('Сохраняем запись…');
  const payload = {serviceId:Number(service.value), masterId:Number(master.value), date:date.value, time:selected.value, name:name.value.trim()};
  try {
    await api('/api/bookings', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
    setMessage(`Готово! Запись на ${payload.date.split('-').reverse().join('.')} в ${payload.time} сохранена.`, true);
    await loadTimes();
  } catch (err) {
    if (err.status === 409) {
      setMessage('Это время уже занято. Имя сохранено — выберите другое время.');
      await loadTimes('Выберите другое свободное время');
      fieldError('time', 'Выберите другое свободное время.');
      (timeOptions.querySelector('input') || date).focus();
    } else setMessage(err.message || 'Не удалось создать запись. Попробуйте ещё раз.');
  } finally { submit.disabled = false; }
});
document.querySelectorAll('.header-link, .hero .button-primary').forEach((link) => {
  link.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse') return;
    const bounds = link.getBoundingClientRect();
    link.style.setProperty('--entry-x', `${event.clientX - bounds.left}px`);
    link.style.setProperty('--entry-y', `${event.clientY - bounds.top}px`);
  });
});
loadServices();
