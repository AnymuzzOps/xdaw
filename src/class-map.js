const base = 'https://unpkg.com/leaflet@1.9.4/dist/';
let library;

function loadLeaflet() {
  if (!library) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = base + 'leaflet.css';
    const js = document.createElement('script');
    js.src = base + 'leaflet.js';
    js.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
    js.crossOrigin = 'anonymous';
    library = Promise.all([css, js].map(asset => new Promise((resolve, reject) => {
      asset.onload = resolve;
      asset.onerror = reject;
      document.head.append(asset);
    }))).then(() => window.L).catch(error => {
      library = null;
      css.remove();
      js.remove();
      throw error;
    });
  }
  return library;
}

export function setupMap(makeCard) {
  const toggle = document.querySelector('#map-toggle');
  const panel = document.querySelector('#class-map');
  const canvas = document.querySelector('#map-canvas');
  const status = panel.querySelector('[role=status]');
  let matches;
  let map;
  let revision = 0;

  async function draw() {
    const token = ++revision;
    map?.remove();
    map = null;
    canvas.hidden = true;
    if (panel.hidden) return;
    if (!matches) {
      status.textContent = matches === null ? 'No se pudieron consultar las clases.' : 'Cargando clases…';
      return;
    }
    const groups = new Map();
    for (const row of matches) {
      const { latitude, longitude } = row;
      if (row.modality !== 'presencial' || !Number.isFinite(latitude) || !Number.isFinite(longitude)
        || Math.abs(latitude) > 85.05112878 || Math.abs(longitude) > 180) continue;
      const key = latitude + ',' + longitude;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    if (!groups.size) {
      status.textContent = 'No hay clases presenciales con coordenadas verificadas para estos filtros. Consulta el listado.';
      return;
    }
    status.textContent = 'Cargando mapa…';
    try {
      const L = await loadLeaflet();
      if (token !== revision) return;
      canvas.hidden = false;
      // Measure only after the panel is visible, even on a rapid close/reopen.
      await new Promise(requestAnimationFrame);
      if (token !== revision) return;
      map = L.map(canvas, { scrollWheelZoom: false, maxZoom: 19 });
      const bounds = L.latLngBounds([]);
      const icon = L.divIcon({ className: 'class-pin', iconSize: [36, 36], iconAnchor: [18, 33], popupAnchor: [0, -30] });
      for (const rows of groups.values()) {
        const first = rows[0];
        const point = [first.latitude, first.longitude];
        bounds.extend(point);
        const title = first.location + ' · ' + rows.map(row => row.title).join(', ');
        const marker = L.marker(point, { icon, title });
        marker.once('add', () => marker.getElement().setAttribute('aria-label', title));
        marker.addTo(map);
        marker.bindPopup(() => {
          const cards = document.createElement('div');
          cards.className = 'schedule-list';
          cards.append(...rows.map(makeCard));
          return cards;
        }, { maxWidth: Math.min(310, canvas.clientWidth - 56), maxHeight: Math.floor(canvas.clientHeight * .58) });
      }
      map.invalidateSize({ pan: false });
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
      status.textContent = 'Selecciona un marcador para ver las clases. Solo se muestran ubicaciones verificadas.';
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).on('tileerror', () => {
        if (token === revision) status.textContent = 'No se pudo cargar parte del mapa. El listado sigue disponible.';
      }).addTo(map);
    } catch {
      if (token !== revision) return;
      map?.remove();
      map = null;
      canvas.hidden = true;
      status.textContent = 'No se pudo cargar el mapa. Puedes seguir usando el listado.';
    }
  }

  function setOpen(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    toggle.textContent = panel.hidden ? 'Explorar mapa' : 'Cerrar mapa';
    draw();
    if (open) panel.scrollIntoView({ block: 'start' });
  }
  toggle.onclick = () => setOpen(panel.hidden);
  document.querySelector('.directory-links a[href="#agenda"]').addEventListener('click', () => {
    if (!panel.hidden) setOpen(false);
  });
  return rows => { matches = rows; draw(); };
}
