// Settings on a phone, opened from Settings → Change settings from a phone on the screen.
// The code in the link works once and turns into a session that lasts 30 minutes. Only General, Screen and
// Birthdays and countdowns can be read or changed here (js/phone-settings.js draws them). The page never checks
// back on its own: it loads once and saves each change as it's made, so it doesn't keep the database awake.
import { installSprite, icon } from './icons.js';
import { esc } from './util.js';
import { look, toast, closeSheet, sheetClick } from './phone-ui.js';
import { settingsUi } from './phone-settings.js';

const KEY = 'superscreen-phone';
const P = { data: null, session: '' };
const app = document.getElementById('app');

class Ended extends Error {}

async function call(path, body) {
  const res = await fetch(`/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Phone-Session': P.session, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { stopped('timeout'); throw new Ended(); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

// ── the page ────────────────────────────────────────────────────────────────
const ui = settingsUi({
  data: () => P.data,
  save,
  saveBirthdays,
  geocode: async (q) => (await call(`phone/geocode?q=${encodeURIComponent(q)}`)).places,
});

function draw() {
  const { settings: s, expires } = P.data;
  const until = new Date(expires).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: s.general.clock !== '24' });
  app.innerHTML = `<header class="top"><span class="eyebrow">${esc(s.general.name)} · Superscreen</span><h1>Settings</h1><span class="c3">Changes show on the screen as you make them.</span></header>
    ${ui.html()}
    <footer class="foot"><div class="note">${icon('lock')}<span>This page works until ${until}. After that, scan the code on the screen again.</span></div>
      <button class="btn btn--soft" data-act="done">Done</button></footer>`;
}

function stopped(why, message = '') {
  closeSheet();
  sessionStorage.removeItem(KEY);
  const copy = {
    done: ['circlecheck', 'All set', 'Your changes are on the screen. You can close this page.'],
    timeout: ['timer', 'This page has timed out', 'To change more, open <b>Settings</b> on the screen, tap <b>Change settings from a phone</b> and scan the new code.'],
    code: ['timer', 'This code has run out', `${esc(message) || 'Codes work once and last 10 minutes.'} Open <b>Settings</b> on the screen, tap <b>Change settings from a phone</b> and scan the new code.`],
    none: ['qr', 'Scan the code on the screen', 'Open <b>Settings</b> on the screen, tap <b>Change settings from a phone</b> and point your camera at the code.'],
    offline: ['info', 'Couldn’t reach the screen', 'Check your connection, then reload this page.'],
  }[why];
  app.innerHTML = `<header class="top"><span class="eyebrow">Superscreen</span></header>
    <section class="panel state${why === 'done' ? ' ok' : ''}">${icon(copy[0])}<h1>${copy[1]}</h1><p class="c2">${copy[2]}</p></section>`;
}

// ── saving ──────────────────────────────────────────────────────────────────
async function save(key, value) {
  const s = P.data.settings;
  const before = s[key];
  s[key] = Array.isArray(value) ? value : { ...before, ...value };
  draw();
  try {
    P.data = await call('phone/settings', { key, value });
  } catch (err) {
    if (err instanceof Ended) return;
    P.data.settings[key] = before;
    toast('Couldn’t save that. Try again.');
  }
  draw();
}

async function saveBirthdays(body) {
  try {
    P.data = await call('phone/birthdays', body);
    draw();
  } catch (err) {
    if (!(err instanceof Ended)) toast('Couldn’t save that. Try again.');
  }
}

// ── taps ────────────────────────────────────────────────────────────────────
document.addEventListener('click', async (ev) => {
  if (sheetClick(ev)) return;
  const t = ev.target.closest('[data-act]');
  if (!t || !P.data) return;
  if (ui.act(t.dataset.act, t)) return;
  if (t.dataset.act === 'done') {
    t.disabled = true;
    try { await call('phone/done', {}); } catch (err) { if (err instanceof Ended) return; }
    stopped('done');
  }
});

document.addEventListener('change', (ev) => {
  const set = ev.target.dataset?.set;
  if (set) ui.change(set, ev.target.value);
});

// ── start ───────────────────────────────────────────────────────────────────
async function start() {
  installSprite();
  look();
  const code = String(new URLSearchParams(location.search).get('c') || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6);
  try {
    if (code) {
      // A fresh code wins over an older session in this tab.
      const res = await fetch('/api/phone/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return stopped('code', data.error);
      P.session = data.session;
      delete data.session;
      P.data = data;
      sessionStorage.setItem(KEY, P.session);
      history.replaceState(null, '', location.pathname);
    } else {
      P.session = sessionStorage.getItem(KEY) || '';
      if (!P.session) return stopped('none');
      P.data = await call('phone/state');
    }
  } catch (err) {
    if (!(err instanceof Ended)) stopped('offline');
    return;
  }
  draw();
}

start();
