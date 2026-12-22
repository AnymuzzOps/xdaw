import { mountSchedule } from './schedule.js?v=reservas';

const endpoint = 'https://portal-xdaw.vercel.app/api/directorio';
const search = document.querySelector('#class-search');
const grid = document.querySelector('.class-grid');
const status = document.querySelector('#class-status');
const retry = document.querySelector('#class-retry');
const dialog = document.querySelector('#class-profile');
const content = dialog.querySelector('.profile-content');
let instructors = [];
let request;

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function https(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.href;
  } catch { /* Campo opcional sin URL válida. */ }
}

function portrait(person) {
  const frame = element('span', person.name.trim()[0]);
  frame.className = 'portrait';
  frame.setAttribute('aria-hidden', 'true');
  const url = https(person.photo);
  if (url) {
    const image = new Image();
    image.alt = '';
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => image.remove();
    image.src = url;
    frame.append(image);
  }
  return frame;
}

function summary(person) {
  const location = [person.city, person.region].filter(Boolean).join(', ');
  return [portrait(person), element('strong', person.name),
    element('span', location || 'Ubicación sin indicar'), element('span', person.specialties || '')];
}

async function read(path = '', signal) {
  const response = await fetch(endpoint + path, {
    credentials: 'omit', cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000)
  });
  if (path && response.status === 404) return null;
  if (!response.ok) throw new Error('Directorio no disponible');
  return response.json();
}

function valid(person) {
  return typeof person?.name === 'string' && person.name.trim() &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(person.public_id);
}

async function showProfile(id) {
  request?.abort();
  request = new AbortController();
  const { signal } = request;
  content.textContent = 'Cargando perfil…';
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  try {
    const person = await read('/' + encodeURIComponent(id), signal);
    if (signal.aborted) return;
    if (!person) {
      content.textContent = 'Este perfil ya no está disponible.';
      instructors = instructors.filter(item => item.public_id !== id);
      render();
      return;
    }
    if (!valid(person) || person.public_id !== id) throw new Error('Perfil inválido');
    content.replaceChildren(...summary(person));
    if (person.venue) content.append(element('p', person.venue));
    if (person.bio) content.append(element('p', person.bio));
    for (const url of new Set([person.social, ...(person.socials || [])].map(https).filter(Boolean))) {
      const link = element('a', new URL(url).hostname + ' ↗');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      content.append(link);
    }
    const schedule = element('div', '');
    content.append(element('h2', 'Próximas clases'), element('small', 'Hora de Santiago · CLP'), schedule);
    mountSchedule(schedule, { profile: id, signal });
  } catch {
    if (signal.aborted) return;
    const again = element('button', 'Reintentar');
    again.className = 'button';
    again.onclick = () => showProfile(id);
    content.replaceChildren(element('p', 'No pudimos cargar el perfil.'), again);
  }
}

const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

function render() {
  const words = normalize(search.value.trim()).split(/\s+/);
  const matches = instructors.filter(({ name, city, region, specialties }) => {
    const text = normalize([name, city, region, specialties].join(' '));
    return words.every(word => text.includes(word));
  });
  status.textContent = !instructors.length ? 'Aún no hay instructores publicados.'
    : !matches.length ? 'Sin coincidencias. Prueba otra ciudad o especialidad.'
    : matches.length === 1 ? '1 instructor' : matches.length + ' instructores';
  grid.replaceChildren(...matches.map(person => {
    const card = element('button', '');
    card.append(...summary(person), element('b', 'Ver perfil ↗'));
    card.onclick = () => showProfile(person.public_id);
    return card;
  }));
}

async function load() {
  retry.hidden = true;
  search.disabled = true;
  status.textContent = 'Cargando instructores…';
  try {
    const list = await read();
    if (!Array.isArray(list) || !list.every(valid)) throw new Error('Respuesta inválida');
    instructors = list;
    render();
    search.disabled = false;
  } catch {
    status.textContent = 'No pudimos cargar el directorio. Revisa tu conexión e inténtalo de nuevo.';
    retry.hidden = false;
  }
}

dialog.onclose = () => request?.abort();
search.oninput = render;
retry.onclick = load;
load();

mountSchedule(document.querySelector('#schedule'), {
  filters: document.querySelector('.schedule-filters'),
  showProfile
});
