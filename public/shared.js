// Shared by the frame and the phone page.

// The access key arrives once as ?k=… and is kept in localStorage.
export function token() {
  const url = new URL(location.href);
  const k = url.searchParams.get('k');
  if (k) {
    try { localStorage.setItem('frame-token', k); } catch {}
    url.searchParams.delete('k');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    return k;
  }
  try { return localStorage.getItem('frame-token'); } catch { return null; }
}

// The key out of a pasted link, or the pasted text itself when it is just the key. '' when it is neither.
export function keyFrom(text) {
  const t = String(text || '').trim();
  const m = /[?&]k=([^&#\s]+)/.exec(t);
  if (m) { try { return decodeURIComponent(m[1]); } catch { return m[1]; } }
  return /^[^\s/?#&=]+$/.test(t) ? t : '';
}

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const svg = (body) => `<svg viewBox="0 0 24 24">${body}</svg>`;
export const ICONS = {
  sun: svg('<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: svg('<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>'),
  partly: svg('<path d="M8 3.5v1.2M3.6 5.6l.9.9M2 10h1.2M12.4 5.6l-.9.9"/><path d="M5.3 12.2A3.5 3.5 0 1 1 11 8.4"/><path d="M8.5 20h9a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.7 1.1A3 3 0 0 0 8.5 20z"/>'),
  cloud: svg('<path d="M7 19h10a4.5 4.5 0 0 0 .5-9 6 6 0 0 0-11.6 1.4A3.8 3.8 0 0 0 7 19z"/>'),
  fog: svg('<path d="M5 9h14M3 13h18M5 17h14M8 21h8"/>'),
  rain: svg('<path d="M7 15h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.3A3.4 3.4 0 0 0 7 15z"/><path d="M8 18l-1 2.5M12 18l-1 2.5M16 18l-1 2.5"/>'),
  snow: svg('<path d="M7 14h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.3A3.4 3.4 0 0 0 7 14z"/><path d="M8 18h.01M12 20h.01M16 18h.01M10 22h.01M14 22h.01"/>'),
  storm: svg('<path d="M7 14h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.3A3.4 3.4 0 0 0 7 14z"/><path d="M12 15l-2 4h4l-2 4"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
};
