import { readPublicData } from './public-data.js';
import { setupMap } from './class-map.js?v=agenda2';
import { openReservation, syncReservation } from './reservation.js?v=agenda3';

const endpoint = 'https://portal-xdaw.vercel.app/api/clases';
const timeZone = 'America/Santiago';
const calendar = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });

// Match the date input's ISO value regardless of browser locale or device time zone.
function dayKey(date) {
  const parts = Object.fromEntries(calendar.formatToParts(date).map(part => [part.type, part.value]));
  return [parts.year, parts.month, parts.day].join('-');
}

const dayLabel = new Intl.DateTimeFormat('es-CL', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const clock = new Intl.DateTimeFormat('es-CL', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const pesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });
const fold = value => value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

function node(tag, text, className) {
  const item = document.createElement(tag);
  item.textContent = text;
  if (className) item.className = className;
  return item;
}

function classCard(row, showProfile) {
  const start = new Date(row.starts_at);
  const end = new Date(start.getTime() + row.duration_minutes * 60000);
  const price = row.price_clp == null ? 'Precio sin informar' : row.price_clp === 0 ? 'Gratis' : pesos.format(row.price_clp);
  const card = document.createElement('article');
  const date = node('time', dayLabel.format(start));
  date.dateTime = row.starts_at;
  const when = node('div', '', 'class-time');
  const info = node('div', '', 'class-info');
  const actions = node('div', '', 'class-actions');
  info.append(node('h3', row.title));
  if (showProfile) {
    const teacher = node('button', row.instructor_name + ' ↗');
    teacher.setAttribute('aria-haspopup', 'dialog');
    teacher.onclick = () => showProfile(row.public_id);
    info.append(teacher);
  }

  const nextDay = dayKey(start) !== dayKey(end) ? ' (+1 día)' : '';
  const hours = clock.format(start) + ' – ' + clock.format(end) + nextDay;
  const place = row.modality === 'online' ? 'Online' : 'Presencial · ' + row.location;
  const duration = row.duration_minutes + ' min';
  when.append(date, node('strong', hours), node('span', duration));
  info.append(node('p', place));
  const details = node('div', '', 'class-details');
  details.hidden = true;
  details.append(node('h4', 'Sobre la clase'),
    node('p', row.description || 'El instructor aún no ha añadido una descripción.'),
    node('p', row.instructor_name + ' · ' + place),
    node('p', hours + ' (Santiago) · ' + duration + ' · ' + price));
  const toggle = node('button', 'Ver detalles', 'details-toggle');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.onclick = () => {
    details.hidden = !details.hidden;
    toggle.setAttribute('aria-expanded', String(!details.hidden));
    toggle.textContent = details.hidden ? 'Ver detalles' : 'Ocultar detalles';
  };
  actions.append(toggle);
  const footer = node('div', '', 'schedule-meta');
  const seats = row.available === 0 ? 'Sin cupos' : row.available === 1 ? '1 cupo disponible' : row.available + ' cupos disponibles';
  footer.append(node('strong', price), node('span', seats));
  card.append(when, info, footer, actions, details);
  if (row.available > 0 && start.getTime() > Date.now()) {
    const reserve = node('button', 'Reservar', 'button');
    reserve.setAttribute('aria-haspopup', 'dialog');
    reserve.onclick = () => openReservation(row, date.textContent + '\n' + hours + ' (Santiago) · ' + duration + '\n' + place + ' · ' + price);
    actions.append(reserve);
  }
  return card;
}

export function mountSchedule(root, { profile, signal, filters, showProfile }) {
  const updateMap = filters && setupMap(row => {
    const card = classCard(row);
    card.querySelector('.details-toggle').remove();
    card.querySelector('.class-details').remove();
    card.querySelector('.class-info h3').after(node('p', row.instructor_name));
    return card;
  });
  const status = node('p', 'Cargando clases…');
  status.setAttribute('role', 'status');
  const list = node('div', '', 'schedule-list');
  const more = node('button', 'Mostrar más clases', 'button');
  const retry = node('button', 'Reintentar', 'button');
  more.hidden = retry.hidden = true;
  root.replaceChildren(status, list, more, retry);
  let rows = [];
  let limit = 6;
  let ready = false;
  let loading = false;
  let expiry;

  function render() {
    if (!ready) return;
    clearTimeout(expiry);
    const now = Date.now();
    rows = rows.filter(row => Date.parse(row.starts_at) > now);
    if (rows.length) {
      expiry = setTimeout(render, Math.min(2147483647, Date.parse(rows[0].starts_at) - now + 1));
    }
    syncReservation(rows, profile);
    const query = filters ? new FormData(filters) : null;
    const teacher = fold(query?.get('teacher') || '');
    const place = fold(query?.get('place') || '');
    const day = query?.get('day');
    const mode = query?.get('mode');
    const matches = rows.filter(row =>
      (!mode || row.modality === mode) &&
      fold(row.instructor_name).includes(teacher) &&
      fold(row.location + ' ' + row.modality).includes(place) &&
      (!day || dayKey(new Date(row.starts_at)) === day)
    );
    status.textContent = !rows.length ? 'Aún no hay clases programadas. Vuelve a consultar más adelante.'
      : !matches.length ? 'No encontramos clases con esos filtros. Prueba otra fecha o limpia los filtros.'
      : matches.length === 1 ? '1 clase' : matches.length + ' clases';
    status.classList.toggle('empty-schedule', !matches.length);
    list.replaceChildren(...matches.slice(0, limit).map(row => classCard(row, showProfile)));
    more.hidden = matches.length <= limit;
    updateMap?.(matches);
  }

  async function refresh() {
    if (loading || signal?.aborted) return;
    loading = true;
    retry.hidden = true;
    if (!ready) {
      status.textContent = 'Cargando clases…';
      updateMap?.(undefined);
    }
    const result = new Map();
    try {
      for (let offset = 0; ; offset += 100) {
        const url = new URL(endpoint);
        if (profile) url.searchParams.set('public_id', profile);
        if (offset) url.searchParams.set('offset', offset);
        const page = await readPublicData(url, signal);
        if (!Array.isArray(page)) throw new Error('Respuesta inválida');
        const previous = result.size;
        for (const row of page) {
          if (row.id && row.public_id && (!profile || row.public_id === profile)) result.set(row.id, row);
        }
        if (page.length < 100) break;
        if (result.size === previous) throw new Error('Página repetida');
      }
      if (signal?.aborted) return;
      const updated = [...result.values()];
      // Preserve keyboard focus and scroll position when polling returns the same classes.
      if (ready && JSON.stringify(updated) === JSON.stringify(rows)) return;
      rows = updated;
      ready = true;
      render();
    } catch {
      if (signal?.aborted) return;
      ready = false;
      updateMap?.(null);
      list.replaceChildren();
      more.hidden = true;
      retry.hidden = false;
      status.textContent = 'No pudimos actualizar las clases. Inténtalo de nuevo.';
    } finally {
      loading = false;
    }
  }

  function filter() {
    limit = 6;
    render();
  }
  filters?.addEventListener('input', filter);
  // A native reset finishes restoring the controls after the event handlers.
  filters?.addEventListener('reset', () => requestAnimationFrame(filter));
  filters?.addEventListener('submit', event => { event.preventDefault(); filter(); });
  more.onclick = () => { limit += 6; render(); };
  retry.onclick = refresh;
  document.addEventListener('reservation-refresh', refresh, { signal });
  const timer = setInterval(() => { if (!document.hidden) refresh(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); }, { signal });
  signal?.addEventListener('abort', () => {
    clearInterval(timer);
    clearTimeout(expiry);
  }, { once: true });
  refresh();
}
