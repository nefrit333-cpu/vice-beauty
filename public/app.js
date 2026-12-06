const $ = id => document.getElementById(id);
const form = $('booking-form');
const service = $('service');
const master = $('master');
const date = $('date');
const name = $('name');
name.disabled = true;
name.placeholder = 'Ввод имени временно недоступен';
const timeOptions = $('time-options');
const timeMessage = $('time-message');
const timeFieldset = $('time-fieldset');
const message = $('form-message');
const submit = $('submit');
document.querySelector('.booking-intro .eyebrow').remove();
const locationPreview = document.createElement('div');
locationPreview.className = 'location-preview';
locationPreview.innerHTML = '<div class="location-map" aria-hidden="true"><span>МОСКВА</span><strong>✳</strong></div><div><h3>Как нас найти</h3><p>Москва, Красная площадь</p><a href="https://yandex.ru/maps/?rtext=~55.753930,37.620795&rtt=auto" target="_blank" rel="noopener noreferrer">Проложить маршрут ↗</a></div>';
document.querySelector('.booking-intro').append(locationPreview);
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
    row.classList.add(`service-photo-${index + 1}`);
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
form.addEventListener('submit', event => {
  event.preventDefault();
  setMessage('Онлайн-запись временно недоступна.');
});
document.querySelectorAll('.header-link, .hero .button-primary, #submit').forEach((link) => {
  link.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse') return;
    const bounds = link.getBoundingClientRect();
    link.style.setProperty('--entry-x', `${event.clientX - bounds.left}px`);
    link.style.setProperty('--entry-y', `${event.clientY - bounds.top}px`);
  });
});
function enhanceSelect(select) {
  const wrapper = document.createElement('div');
  wrapper.className = 'select-wrapper';
  select.before(wrapper);
  wrapper.append(select);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'select-trigger';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  const fieldLabel = select.id === 'service' ? 'Услуга' : 'Мастер';
  const list = document.createElement('div');
  list.className = 'select-menu';
  list.setAttribute('role', 'listbox');
  list.id = `${select.id}-menu`;
  list.setAttribute('aria-label', fieldLabel);
  button.setAttribute('aria-controls', list.id);
  wrapper.append(button, list);
  select.classList.add('select-native');
  select.setAttribute('aria-hidden', 'true');
  select.tabIndex = -1;

  function close() {
    wrapper.classList.remove('is-open');
    button.setAttribute('aria-expanded', 'false');
  }
  function sync() {
    button.disabled = select.disabled;
    button.textContent = select.selectedOptions[0]?.textContent || '';
    button.setAttribute('aria-label', `${fieldLabel}: ${button.textContent}`);
    list.replaceChildren();
    for (const item of select.options) {
      if (!item.value) continue;
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.setAttribute('role', 'option');
      choice.setAttribute('aria-selected', String(item.selected));
      choice.textContent = item.textContent;
      choice.addEventListener('click', () => {
        select.value = item.value;
        select.dispatchEvent(new Event('change', {bubbles:true}));
        close();
        button.focus();
      });
      list.append(choice);
    }
    if (select.disabled) close();
  }
  button.addEventListener('click', () => {
    const opening = !wrapper.classList.contains('is-open');
    document.querySelectorAll('.select-wrapper.is-open').forEach(element => {
      element.classList.remove('is-open');
      element.querySelector('.select-trigger').setAttribute('aria-expanded', 'false');
    });
    wrapper.classList.toggle('is-open', opening);
    button.setAttribute('aria-expanded', String(opening));
  });
  wrapper.addEventListener('keydown', event => {
    const choices = [...list.querySelectorAll('button')];
    if (event.key === 'Escape') { close(); button.focus(); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      wrapper.classList.add('is-open');
      button.setAttribute('aria-expanded', 'true');
      const current = choices.indexOf(document.activeElement);
      const next = event.key === 'ArrowDown' ? Math.min(current + 1, choices.length - 1) : current <= 0 ? choices.length - 1 : current - 1;
      choices[next]?.focus();
    }
  });
  wrapper.addEventListener('focusout', event => { if (!wrapper.contains(event.relatedTarget)) close(); });
  document.addEventListener('click', event => { if (!wrapper.contains(event.target)) close(); });
  select.addEventListener('change', sync);
  new MutationObserver(sync).observe(select, {childList:true, attributes:true, subtree:true});
  sync();
}
enhanceSelect(service);
enhanceSelect(master);

const reviewExamples = [
  ['Алиса Морозова', 'Прекрасная стрижка и укладка — именно то, что хотелось.'],
  ['Алиса Морозова', 'Алиса внимательно выслушала пожелания и подобрала форму.'],
  ['Алиса Морозова', 'Волосы выглядят свежо, укладку легко повторить дома.'],
  ['Мира Белова', 'Аккуратный маникюр и красивый оттенок покрытия.'],
  ['Мира Белова', 'Мира помогла определиться с цветом и формой ногтей.'],
  ['Мира Белова', 'Очень понравились внимание к деталям и результат.'],
  ['Ева Соколова', 'Ева бережно оформила брови, результат выглядит естественно.'],
  ['Ева Соколова', 'Ресницы выглядят выразительно и при этом натурально.'],
  ['Ева Соколова', 'Комфортная процедура и аккуратная работа мастера.']
];
const reviewBlock = document.querySelector('.reviews-preview');
reviewBlock.remove();
const teamGrid = document.querySelector('.team-grid');
for (const card of teamGrid.querySelectorAll('.team-card')) {
  const masterName = card.querySelector('h3').textContent;
  const examples = reviewExamples.filter(([master]) => master === masterName);
  const section = document.createElement('section');
  section.className = 'master-reviews';
  section.setAttribute('aria-label', `Отзывы: ${masterName}`);
  section.innerHTML = '<h4>Отзывы гостей</h4><div class="master-review-text"></div><div class="reviews-controls"><button type="button" aria-label="Предыдущий отзыв"><span class="review-button-fill" aria-hidden="true"></span></button><span class="review-count"></span><button type="button" aria-label="Следующий отзыв"><span class="review-button-fill" aria-hidden="true"></span></button></div>';
  card.append(section);
  const text = section.querySelector('.master-review-text');
  const count = section.querySelector('.review-count');
  const [previous, next] = section.querySelectorAll('button');
  for (const button of [previous, next]) {
    button.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'mouse') return;
      const bounds = button.getBoundingClientRect();
      button.style.setProperty('--entry-x', `${event.clientX - bounds.left}px`);
      button.style.setProperty('--entry-y', `${event.clientY - bounds.top}px`);
    });
  }
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0;
  let timer;
  function showReview(nextIndex) {
    index = (nextIndex + examples.length) % examples.length;
    text.textContent = `«${examples[index][1]}»`;
    count.textContent = `${index + 1} / ${examples.length}`;
    if (!reducedMotion.matches) text.animate([{opacity:0}, {opacity:1}], {duration:1000, easing:'ease-in-out'});
  }
  function start() {
    clearInterval(timer);
    if (!reducedMotion.matches) timer = setInterval(() => showReview(index + 1), 6000);
  }
  previous.addEventListener('click', () => { showReview(index - 1); });
  next.addEventListener('click', () => { showReview(index + 1); });
  section.addEventListener('mouseenter', () => clearInterval(timer));
  section.addEventListener('mouseleave', start);
  section.addEventListener('focusin', () => clearInterval(timer));
  section.addEventListener('focusout', event => { if (!section.contains(event.relatedTarget)) start(); });
  showReview(0);
  start();
}
loadServices();
