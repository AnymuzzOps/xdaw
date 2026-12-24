// Some mobile browsers support AbortController but lack AbortSignal.any or timeout.
export async function readPublicData(url, signal, allowMissing = false) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 15000);
  try {
    const response = await fetch(url, {
      credentials: 'omit', cache: 'no-store', signal: controller.signal
    });
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) throw new Error('Servicio no disponible');
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
