// Sending something to the screen from a phone: the screen asks for a short code, shows it as a QR code,
// and checks every few seconds whether a phone has sent a link. It only checks while the step is on screen,
// and stops when the code runs out (10 minutes). A settings code is "claimed" by the phone that opens it; the screen
// keeps checking for that phone's changes until the same 10 minutes are up, then leaves it to the usual refresh.
// Once a link has arrived the status is "checking" and the screen stops asking: it makes one long call that checks
// the link (a big shared album can keep iCloud busy for most of a minute), and asks once more if iCloud was slow.
import { api } from './util.js';

const EVERY = 4000;
const LIFETIME = 10 * 60000 - 15000;
const TRIES = 2;

export function pairing(kind, onChange) {
  const p = { kind, status: 'starting', code: '', url: '', expires: 0, device: '', submitted: '', preview: null, error: '', changed: '', since: 0, tries: 0 };
  let timer = 0;
  let alive = true;
  let run = 0;
  const changed = () => { if (alive) onChange(p); };
  const take = (r) => Object.assign(p, { status: r.status, device: r.device || p.device || '', submitted: r.submitted || p.submitted || '', preview: r.preview || null, error: r.preview?.error || '', changed: r.changed || '' });

  async function check(r) {
    const mine = ++run;
    take(r);
    Object.assign(p, { status: 'checking', preview: null, error: '', since: p.since || Date.now(), tries: p.tries + 1 });
    changed();
    let x;
    try {
      x = await api('pair/check', { body: { code: p.code } });
    } catch (err) {
      // The function ran out of time or the connection dropped; the link is still there to check again.
      x = err.status === 400 || err.status === 401 ? { status: 'error', preview: { error: 'Couldn’t check that link. Send it again.' } } : { status: 'slow' };
    }
    if (!alive || mine !== run) return;
    if (x.status === 'slow' && p.tries < TRIES) return check(x);
    if (x.status === 'slow') x = { ...x, status: 'error', preview: { error: 'iCloud took too long to answer. Wait a minute, then send the link again.' } };
    take(x);
    p.since = 0;
    changed();
  }

  async function poll() {
    timer = 0;
    if (!alive || !p.code) return;
    if (Date.now() > p.expires) { p.status = p.status === 'claimed' ? 'ended' : 'expired'; return changed(); }
    try {
      const r = await api(`pair/status?c=${p.code}`);
      if (!alive) return;
      if (r.status === 'waiting') { timer = setTimeout(poll, EVERY); return; }
      if (r.status === 'checking') return check(r);
      const quiet = r.status === 'claimed' && p.status === 'claimed' && r.changed === p.changed;
      take(r);
      if (r.status === 'claimed') timer = setTimeout(poll, EVERY);
      if (!quiet) changed();
    } catch {
      if (alive) timer = setTimeout(poll, EVERY * 2);
    }
  }

  p.start = async () => {
    clearTimeout(timer);
    run++;
    Object.assign(p, { status: 'starting', code: '', preview: null, error: '', device: '', changed: '', since: 0, tries: 0 });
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
    run++;
    const r = await api('pair/typed', { method: 'POST', body: { kind, value } });
    if (!alive) return;
    if (r.code) p.code = r.code;
    Object.assign(p, { since: 0, tries: 0, device: 'this screen', submitted: new Date().toISOString() });
    if (r.status === 'checking') return check(r);
    take(r);
    changed();
  };

  p.stop = () => { alive = false; run++; clearTimeout(timer); };
  return p;
}

// "4F7K 2Q": easier to read across a room.
export const spaced = (code) => `${code.slice(0, 4)} ${code.slice(4)}`;
