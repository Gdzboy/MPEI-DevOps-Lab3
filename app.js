'use strict';

const API = '/api/v1';
const ZONE = 'Europe/Moscow';
const GENRES = {
  concert: 'Концерт', theatre: 'Театр', standup: 'Стендап', lecture: 'Лекция',
  exhibition: 'Выставка', festival: 'Фестиваль', cinema: 'Кино',
  workshop: 'Мастер-класс', excursion: 'Экскурсия',
};
// Черновики и архивные события посетителю не показываем
const VISIBLE = new Set(['published', 'cancelled']);

const $ = (id) => document.getElementById(id);
const state = { artistId: '', events: [], monday: '', home: '', loading: true, request: 0 };

// Дни храним строками YYYY-MM-DD и считаем в UTC, чтобы не зависеть от пояса браузера
const toDate = (day) => new Date(`${day}T00:00:00Z`);
const addDays = (day, n) => {
  const date = toDate(day);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
};
const mondayOf = (day) => addDays(day, -((toDate(day).getUTCDay() + 6) % 7));
const moscowDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date(iso));
const time = (iso) => new Date(iso).toLocaleTimeString('ru-RU', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' });
const dayLabel = (day, options) => toDate(day).toLocaleDateString('ru-RU', { timeZone: 'UTC', ...options });
const price = (rub) => (rub === 0 ? 'Бесплатно' : `${rub.toLocaleString('ru-RU')} ₽`);

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function get(path, params) {
  const query = params ? `?${new URLSearchParams(params)}` : '';
  const response = await fetch(`${API}${path}${query}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function getAll(path, params = {}) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const { data, meta } = await get(path, { ...params, page, page_size: 100 });
    items.push(...data);
    if (!data.length || items.length >= meta.total) return items;
  }
}

const eventsOfWeek = () => {
  const end = addDays(state.monday, 7);
  return state.events.filter((e) => e.day >= state.monday && e.day < end);
};
const previousEvent = () => state.events.filter((e) => e.day < state.monday).at(-1);
const nextEvent = () => state.events.find((e) => e.day >= addDays(state.monday, 7));

function render() {
  const sunday = addDays(state.monday, 6);
  $('range').textContent = `${dayLabel(state.monday, { day: 'numeric', month: 'long' })} — ${dayLabel(sunday, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  $('date').value = state.monday;
  $('prevEvent').disabled = state.loading || !previousEvent();
  $('nextEvent').disabled = state.loading || !nextEvent();

  const week = eventsOfWeek();
  $('week').replaceChildren(...Array.from({ length: 7 }, (_, i) => {
    const day = addDays(state.monday, i);
    const cell = el('li', undefined, 'day');
    cell.append(el('h3', dayLabel(day, { weekday: 'short', day: 'numeric', month: 'short' })));
    for (const event of week.filter((e) => e.day === day)) {
      const button = el('button', undefined, `event ${event.status}`);
      button.type = 'button';
      button.append(el('span', time(event.starts_at)), el('strong', event.title), el('span', event.venue.name));
      if (event.status === 'cancelled') button.append(el('span', 'Отменено', 'badge'));
      button.addEventListener('click', () => showDetails(event.id));
      cell.append(button);
    }
    return cell;
  }));

  if (!state.loading) {
    $('status').textContent = week.length ? `Выступлений на неделе: ${week.length}`
      : state.events.length ? 'На этой неделе выступлений нет.' : 'У артиста пока нет выступлений.';
  }
}

function showWeek(day) {
  if (!day) return;
  state.monday = mondayOf(day);
  render();
}

function fail(error, retry) {
  $('status').textContent = `Не удалось загрузить данные (${error.message}).`;
  $('retry').hidden = false;
  $('retry').onclick = retry;
}

async function selectArtist(id) {
  const request = (state.request += 1);
  Object.assign(state, { artistId: id, events: [], loading: true });
  $('retry').hidden = true;
  $('status').textContent = 'Загрузка…';
  render();
  try {
    const events = await getAll('/events', { artist_id: id, include: 'venue', sort: 'starts_at' });
    if (request !== state.request) return; // пока грузили, выбрали другого артиста
    state.events = events.filter((e) => VISIBLE.has(e.status)).map((e) => ({ ...e, day: moscowDay(e.starts_at) }));
    state.loading = false;
    render();
  } catch (error) {
    if (request === state.request) fail(error, () => selectArtist(id));
  }
}

async function showDetails(id) {
  const body = $('detailsBody');
  body.dataset.id = id;
  body.replaceChildren(el('p', 'Загрузка…'));
  $('details').showModal();
  try {
    const event = await get(`/events/${encodeURIComponent(id)}`, { include: 'venue,artist' });
    if (body.dataset.id !== id) return;
    const date = new Date(event.starts_at).toLocaleDateString('ru-RU', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const list = el('dl');
    const rows = [
      ['Артист', event.artist.name],
      ['Когда', `${date}, ${time(event.starts_at)}–${time(event.ends_at)}`],
      ['Площадка', event.venue.name],
      ['Адрес', event.venue.formatted_address],
      ['Жанр', GENRES[event.genre_code] ?? event.genre_code],
      ['Цена', price(event.price_rub)],
      ['Возраст', `${event.age_rating}+`],
      ['Свободных билетов', event.status === 'cancelled' ? '—' : `${event.available_tickets} из ${event.ticket_quota}`],
      ['Метки', event.tags.join(', ')],
      ['Описание', event.description],
    ];
    for (const [term, value] of rows) {
      if (value) list.append(el('dt', term), el('dd', value));
    }
    body.replaceChildren(el('h2', event.title));
    if (event.status === 'cancelled') body.append(el('p', 'Выступление отменено', 'badge'));
    body.append(list);
  } catch (error) {
    if (body.dataset.id === id) body.replaceChildren(el('p', `Не удалось загрузить событие (${error.message}).`));
  }
}

async function start() {
  $('retry').hidden = true;
  $('status').textContent = 'Загрузка…';
  try {
    const [meta, artists] = await Promise.all([get('/meta'), getAll('/artists', { sort: 'name' })]);
    // Демоданные привязаны к reference_time, поэтому открываем эту неделю, а не сегодняшнюю
    state.home = moscowDay(meta.reference_time);
    state.monday = mondayOf(state.home);
    if (!artists.length) {
      state.loading = false;
      render();
      $('status').textContent = 'Артистов пока нет.';
      return;
    }
    $('artist').replaceChildren(...artists.map((a) => new Option(a.name, a.id)));
    $('artist').disabled = false;
    await selectArtist(artists[0].id);
  } catch (error) {
    fail(error, start);
  }
}

$('artist').addEventListener('change', (e) => selectArtist(e.target.value));
$('prev').addEventListener('click', () => state.monday && showWeek(addDays(state.monday, -7)));
$('next').addEventListener('click', () => state.monday && showWeek(addDays(state.monday, 7)));
$('home').addEventListener('click', () => showWeek(state.home));
$('prevEvent').addEventListener('click', () => showWeek(previousEvent()?.day));
$('nextEvent').addEventListener('click', () => showWeek(nextEvent()?.day));
$('date').addEventListener('change', (e) => showWeek(e.target.value));

start();
