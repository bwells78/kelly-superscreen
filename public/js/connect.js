// Sending something to the screen from a phone: the screen asks for a short code, shows it as a QR code,
// and checks every few seconds whether a phone has sent a link. It only checks while the step is on screen,
// and stops when the code runs out (10 minutes). A settings code is "claimed" by the phone that opens it; the screen
// keeps checking for that phone's changes until the same 10 minutes are up, then leaves it to the usual refresh.
import { api } from './util.js';

const EVERY = 4000;
const LIFETIME = 10 * 60000 - 15000;

export function pairing(kind, onChange) {
  const p = { kind, status: 'starting', code: '', url: '', expires: 0, device: '', submitted: '', preview: null, error: '', changed: '' };
  let timer = 0;
  let alive = true;
  const changed = () => { if (alive) onChange(p); };

  async function poll() {
    timer = 0;
    if (!alive || !p.code) return;
    if (Date.now() > p.expires) { p.status = p.status === 'claimed' ? 'ended' : 'expired'; return changed(); }
    try {
      const r = await api(`pair/status?c=${p.code}`);
      if (!alive) return;
      if (r.status === 'waiting') { timer = setTimeout(poll, EVERY); return; }
      const quiet = r.status === 'claimed' && p.status === 'claimed' && r.changed === p.changed;
      Object.assign(p, { status: r.status, device: r.device || '', submitted: r.submitted || '', preview: r.preview || null, error: r.preview?.error || '', changed: r.changed || '' });
      if (r.status === 'claimed') timer = setTimeout(poll, EVERY);
      if (!quiet) changed();
    } catch {
      if (alive) timer = setTimeout(poll, EVERY * 2);
    }
  }

  p.start = async () => {
    clearTimeout(timer);
    Object.assign(p, { status: 'starting', code: '', preview: null, error: '', device: '', changed: '' });
    changed();
    try {
      const r = await api('pair/start', { method: 'POST', body: { kind } });
      if (!alive) return;
      // Timed on this device's clock, which may not agree with the server's.
      Object.assign(p, { status: 'waiting', code: r.code, url: r.url, expires: Date.now() + LIFETIME });
      changed();
      timer = setTimeout(poll, EVERY);
    } catch {
      p.status = 'offline';
      changed();
    }
  };

  // Typed on the screen instead: the same check, straight away.
  p.typed = async (value) => {
    clearTimeout(timer);
    const r = await api('pair/typed', { method: 'POST', body: { kind, value } });
    if (!alive) return;
    if (r.code) p.code = r.code;
    Object.assign(p, { status: r.status, device: r.device || 'this screen', submitted: r.submitted || new Date().toISOString(), preview: r.preview || null, error: r.preview?.error || '' });
    changed();
  };

  p.stop = () => { alive = false; clearTimeout(timer); };
  return p;
}

// "4F7K 2Q": easier to read across a room.
export const spaced = (code) => `${code.slice(0, 4)} ${code.slice(4)}`;
