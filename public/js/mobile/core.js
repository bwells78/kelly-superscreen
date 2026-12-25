// The phone site (/m): what the wall screen shows, laid out for a phone. This file holds what its views share:
// the household's data, moving between views, and when the data is fetched again.
//
// It asks the server for everything in one call (/api/state), like the screen does: when it opens, every 15 minutes
// while it is showing, and when someone comes back to it after 5 minutes or more. Nothing here checks more often
// than that, so a phone left open doesn't keep the database awake.
import { token, keyFrom } from '/shared.js';
import { icon } from '../icons.js';
import { api, esc, setLocale, todayYmd } from '../util.js';
import { look, toast, closeSheet } from '../phone-ui.js';
import { photoList } from '../photo-list.js';

const MIN = 60000;
const FRESH = 5 * MIN; // nothing is fetched again by itself within this long
const EVERY = 15 * MIN;

export const M = { state: null, view: 'home', arg: '', loaded: 0, stopped: false };
export const VIEWS = [['home', 'Home'], ['calendar', 'Calendar'], ['photos', 'Photos'], ['verses', 'Verses'], ['weather', 'Weather'], ['notes', 'Notes']];
const views = {};
export const register = (name, v) => { views[name] = v; };
export const view = (name) => views[name];

const app = () => document.getElementById('app');

// ── the frame around every view ─────────────────────────────────────────────
// The title block at the top of a view, with the way into Settings beside it.
export const top = (title, sub = '') => `<header class="top m-top"><div class="m-top-t"><span class="eyebrow">${esc(M.state.settings.general.name)} · Superscreen</span><h1>${title}</h1>${sub ? `<span class="c3">${sub}</span>` : ''}</div>
  ${M.view === 'settings' ? '' : `<a class="btn btn--soft btn--icon btn--sm" data-go="settings" aria-label="Settings">${icon('settings')}</a>`}</header>`;

function tabs() {
  const el = document.getElementById('tabs');
  // Hidden while something is being typed (the note): the keyboard needs the room, and Done or Cancel ends it.
  el.hidden = !M.state || !!views[M.view].busy?.();
  el.innerHTML = VIEWS.map(([id, label]) => `<a class="m-tab${M.view === id ? ' on' : ''}" data-go="${id}"${M.view === id ? ' aria-current="page"' : ''}>${icon(id === 'notes' ? 'pencil' : id)}<span>${label}</span></a>`).join('');
}

// Draws the view that is showing. Views that are being typed in say so, and are left alone when new data arrives.
export function draw() {
  if (M.stopped || !M.state) return;
  const v = views[M.view];
  app().dataset.view = M.view;
  app().innerHTML = v.html();
  tabs();
  v.mounted?.(app());
  fillPhotos(app());
}

// ── moving between views ────────────────────────────────────────────────────
// The address is #view or #view/arg, so the phone's back button works.
function parse() {
  const [view, arg = ''] = decodeURIComponent(location.hash.slice(1)).split('/');
  return { view: views[view] ? view : 'home', arg };
}
export function go(view, arg = '', { replace = false } = {}) {
  const hash = `#${view}${arg ? `/${encodeURIComponent(arg)}` : ''}`;
  if (hash === location.hash) return;
  if (replace) { history.replaceState(null, '', hash); route(); } else location.hash = hash;
}
function route() {
  const to = parse();
  const same = to.view === M.view;
  if (!same) views[M.view]?.leave?.();
  Object.assign(M, to);
  if (!M.state || M.stopped) return;
  closeSheet();
  // The same view with something else open in it (a photo, say) keeps its page and its place.
  if (same && views[M.view].arg) return views[M.view].arg(app());
  draw();
  if (!same) scrollTo(0, 0);
}

// ── the household's data ────────────────────────────────────────────────────
// The album's photos don't come with the state (see photo-list.js): the list in hand is carried over, and fetched
// again, once, when the state names a set of photos this phone doesn't have.
// Their image addresses last 20 minutes, so they are asked for as pictures come into view (photoImg and fillPhotos;
// see photo-list.js), never on a timer.
const album = photoList((path, opts) => call(path, opts));
export const photoImg = album.img;
export const fillPhotos = album.fill;
export const needPhotos = album.need;
export function setState(st) {
  const fetched = album.sync(st.sources?.photos);
  st.photos = album.photos();
  M.state = st;
  M.loaded = Date.now();
  setLocale({ tz: st.settings.general.place.tz || st.tz, clock: st.settings.general.clock });
  document.title = st.settings.general.name;
  for (const v of Object.values(views)) v.fresh?.();
  if (!views[M.view].busy?.()) draw();
  fetched.then((what) => {
    if (M.stopped || !M.state) return;
    if (what === 'moved') return load();
    if (what !== 'new' || M.state.photos === album.photos()) return;
    M.state.photos = album.photos();
    for (const v of Object.values(views)) v.fresh?.();
    if (!views[M.view].busy?.()) draw();
  });
}

// Without the household's key (or with one that no longer works) there is nothing to show. The key usually arrives
// in the link; it can also be pasted here, which is what a page saved to an iPhone's Home Screen needs, because
// that opens with a memory of its own.
function stopped(tried = false) {
  M.stopped = true;
  document.getElementById('tabs').hidden = true;
  closeSheet();
  document.getElementById('viewer').className = 'm-viewer';
  document.documentElement.classList.remove('m-locked');
  app().dataset.view = '';
  app().innerHTML = `<header class="top"><span class="eyebrow">Superscreen</span></header>
    <section class="panel state">${icon('lock')}<h1>This phone isn’t connected</h1>
      <p class="c2">Open this page once with the household’s full link (it ends in <b>?k=…</b>), or paste that link here. After that, this phone remembers it.</p>
      <form class="field m-key" id="key">${icon('link')}<input id="key-in" placeholder="Paste the household’s link" aria-label="The household’s link" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go"></form>
      ${tried ? '<p class="s-err">That link didn’t work. Check it is the whole link, with the part after ?k=.</p>' : ''}
      <button class="btn btn--ink" data-act="connect">Connect</button></section>`;
}
function connect() {
  const k = keyFrom(document.getElementById('key-in')?.value);
  if (!k) return stopped(true);
  try { localStorage.setItem('frame-token', k); } catch { return stopped(true); }
  M.stopped = false;
  app().innerHTML = '';
  pasted = true;
  load();
}
let pasted = false;
function unreachable() {
  app().dataset.view = '';
  app().innerHTML = `<header class="top"><span class="eyebrow">Superscreen</span></header>
    <section class="panel state">${icon('info')}<h1>Can’t reach the Superscreen</h1><p class="c2">Check your connection, then try again.</p><button class="btn btn--ink" data-act="retry">Try again</button></section>`;
}

// Every call the views make. A key that is no longer good ends the page.
export async function call(path, opts) {
  try {
    return await api(path, opts);
  } catch (err) {
    if (err.status === 401) {
      // A pasted key that the server turns down is forgotten again, and the page says so.
      if (pasted) { try { localStorage.removeItem('frame-token'); } catch {} }
      stopped(pasted);
    }
    throw err;
  }
}

let loading = null;
export function load() {
  if (loading) return loading;
  loading = (async () => {
    try {
      setState(await call('state'));
      pasted = false;
    } catch {
      if (M.stopped) return;
      if (M.state) M.loaded = Date.now(); // wait a full turn before trying again by itself
      else unreachable();
    } finally {
      loading = null;
    }
  })();
  return loading;
}
// Fetches again only if what is showing is at least `age` old.
const refresh = (age) => { if (!document.hidden && !M.stopped && M.state && Date.now() - M.loaded >= age) load(); };

export function forget() {
  try { localStorage.removeItem('frame-token'); } catch {}
  stopped();
}

// ── start ───────────────────────────────────────────────────────────────────
export function start() {
  look();
  Object.assign(M, parse());
  addEventListener('hashchange', route);
  document.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-act="retry"]')) { app().innerHTML = ''; load(); }
    if (ev.target.closest('[data-act="connect"]')) connect();
  });
  document.addEventListener('submit', (ev) => { if (ev.target.id === 'key') { ev.preventDefault(); connect(); } });
  if (token()) load(); else stopped();
  setInterval(() => refresh(EVERY), MIN);
  // A new day: the date, the verse and the countdowns are all yesterday's.
  setInterval(() => { if (M.state && todayYmd() !== M.state.today) refresh(FRESH); }, MIN);
  const back = () => refresh(FRESH);
  document.addEventListener('visibilitychange', back);
  addEventListener('pageshow', (ev) => { if (ev.persisted) back(); });
  addEventListener('focus', back);
}

export { toast };
