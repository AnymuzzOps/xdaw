const dialog = document.querySelector('#reservation');
const form = dialog.querySelector('form');
const close = dialog.querySelector('.booking-close');
const submit = form.querySelector('[type=submit]');
const message = dialog.querySelector('#booking-message');
const quantity = form.elements.namedItem('participants');
const guest = form.elements.namedItem('name');
const email = form.elements.namedItem('email');
let selected;
let sending = false;
let retryAt = 0;
let cooldown;

function updateControls() {
  clearTimeout(cooldown);
  const wait = retryAt - Date.now();
  const unavailable = !selected?.available || Date.parse(selected.starts_at) <= Date.now();
  form.setAttribute('aria-busy', String(sending));
  close.disabled = sending;
  for (const input of [guest, email, quantity]) input.disabled = sending;
  submit.disabled = sending || unavailable || wait > 0;
  submit.textContent = sending ? 'Enviando…' : 'Enviar solicitud';
  if (sending || form.hidden) return;
  if (unavailable) {
    message.textContent = 'Esta clase ya no está disponible para reservar.';
  } else if (wait > 0) {
    message.textContent = 'Límite de solicitudes alcanzado. Vuelve a intentarlo en ' + Math.ceil(wait / 60000) + ' min.';
    cooldown = setTimeout(() => {
      message.textContent = '';
      updateControls();
    }, Math.min(wait, 60000));
  }
}

function updateQuantity(available) {
  quantity.max = Math.min(available, 10000);
  quantity.setCustomValidity('');
  dialog.querySelector('#seat-help').textContent = 'Cupos disponibles: ' + available;
}

quantity.oninput = () => quantity.setCustomValidity('');
quantity.oninvalid = () => {
  quantity.setCustomValidity('Indica una cantidad entera entre 1 y ' + quantity.max + '.');
};
email.oninput = () => email.setCustomValidity('');
email.oninvalid = () => email.setCustomValidity('Ingresa un correo válido, por ejemplo nombre@dominio.cl.');

export function openReservation(row, schedule) {
  if (dialog.open || sending) return;
  selected = row;
  form.reset();
  form.hidden = false;
  guest.setCustomValidity('');
  email.setCustomValidity('');
  updateQuantity(row.available);
  dialog.querySelector('#reservation-title').textContent = 'Reservar cupo';
  message.textContent = '';
  dialog.querySelector('#booking-class').textContent =
    row.title + ' · ' + row.instructor_name + '\n' + schedule;
  updateControls();
  dialog.showModal();
  guest.focus();
}

// Keep the form separate from cards replaced by the agenda's background refresh.
export function syncReservation(rows, profile) {
  if (!dialog.open || form.hidden || (profile && profile !== selected.public_id)) return;
  const current = rows.find(row => row.id === selected.id);
  const available = current?.available ?? 0;
  if (available === selected.available) return;
  selected = { ...selected, available };
  updateQuantity(available);
  if (!sending && available) message.textContent = 'Cupos disponibles ahora: ' + available;
  updateControls();
}

close.onclick = () => dialog.close();
dialog.oncancel = event => { if (sending) event.preventDefault(); };
dialog.onclose = () => {
  clearTimeout(cooldown);
  form.reset();
  message.textContent = '';
  selected = null;
};
guest.oninput = () => guest.setCustomValidity('');

form.onsubmit = async event => {
  event.preventDefault();
  if (sending || form.hidden) return;
  updateControls();
  if (submit.disabled) return;
  const name = guest.value.trim();
  if (name.length < 2 || /\p{Cc}/u.test(name)) {
    guest.setCustomValidity('Ingresa un nombre válido de al menos dos caracteres.');
    guest.reportValidity();
    return;
  }
  if (!form.reportValidity()) return;
  const payload = {
    class_id: selected.id, name, email: email.value.trim(), participants: quantity.valueAsNumber
  };
  sending = true;
  updateControls();
  message.textContent = 'Enviando tu solicitud…';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch('https://portal-xdaw.vercel.app/api/reservas', {
      method: 'POST', credentials: 'omit', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: controller.signal
    });
    if (response.status === 201) {
      const receipt = await response.json();
      if (receipt.status !== 'pending' || !receipt.code) throw new Error('Respuesta inesperada');
      dialog.querySelector('#reservation-title').textContent = 'Solicitud recibida';
      form.hidden = true;
      form.reset();
      const code = document.createElement('code');
      code.textContent = receipt.code;
      message.replaceChildren('Tu reserva queda pendiente de confirmación. Guarda tu código.', code);
    } else if (response.status === 409) {
      message.textContent = 'La clase no está disponible, faltan cupos o ya enviaste una solicitud con este correo.';
    } else if (response.status === 429) {
      const seconds = Number(response.headers.get('Retry-After'));
      retryAt = Date.now() + (seconds > 0 ? seconds : 600) * 1000;
    } else if ([400, 415].includes(response.status)) {
      message.textContent = 'Revisa el nombre, el correo y la cantidad de participantes.';
    } else {
      message.textContent = 'El servicio de reservas no está disponible. Inténtalo más tarde.';
    }
    if ([201, 409].includes(response.status)) document.dispatchEvent(new Event('reservation-refresh'));
  } catch {
    message.textContent = 'No pudimos verificar el envío. Consulta con el instructor antes de volver a solicitar la reserva.';
  } finally {
    clearTimeout(timer);
    sending = false;
    updateControls();
    if (form.hidden) { close.focus(); dialog.scrollTop = 0; }
  }
};
