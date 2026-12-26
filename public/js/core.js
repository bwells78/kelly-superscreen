// The screen's shared state and plumbing: which view is showing and how one gives way to the next, the look
// (light or dark), going back to Home when nobody's touching it, quiet hours, sheets and toasts.
import { api, esc, wall, todayYmd, setLocale, clock, shortDate, DOW3, dowOf } from './util.js';
import { icon, wxIcon } from './icons.js';
import { sunTimes } from './astro.js';
import { paintBackdrop, backdropSource } from './backdrop.js';
import { photoList } from './photo-list.js';
import { quietStart, lookAt } from './look.js';

export const S = { state: null, view: 'home', arg: null, lastTouch: Date.now(), woke: 0 };
const views = {};

let root; // the box the current view is drawn in (.view)

export const register = (v) => Object.assign(views, v);
export const mount = (el) => { root = el; };
export const setting = (key) => S.state.settings[key];

// ── views ──────────────────────────────────────────────────────────────────
// Nothing on the screen moves: a change of view, a sheet or anything else just appears. Each view is drawn in a box
// of its own, and a change of view puts a new one in the old one's place, so a view that draws again after an answer
// arrives late draws into its old box, which is no longer on the screen.
function draw(fresh) {
  root.className = `view v-${S.view}`;
  views[S.view].render(root, { fresh, arg: S.arg });
}

export function go(view, arg) {
  if (!views[view]) return;
  closeSheet();
  if (view !== S.view) {
    views[S.view]?.leave?.();
    if (root) {
      const box = document.createElement('div');
      root.replaceWith(box);
      root = box;
    }
  }
  S.view = view;
  S.arg = arg;
  for (const a of document.querySelectorAll('.rail .nav')) a.classList.toggle('on', a.dataset.go === view);
  render(true);
}

// fresh: the view was just opened (it can reset scroll position and similar).
export function render(fresh = false) {
  if (!S.state || !root) return;
  draw(fresh);
}

// Called when new state arrives. Doesn't redraw under someone typing.
// local: the state is the one in hand with a change made to it here, not one the server has just sent.
export function setState(st, { local = false } = {}) {
  // The album's photos don't come with the state (see photo-list.js): the list in hand is carried over, and fetched
  // again when the state names a set of photos we don't have.
  const fetched = album.sync(st.sources?.photos);
  st.photos = album.photos();
  if (!local) for (const key in saving) st.settings[key] = S.state.settings[key];
  S.state = st;
  setLocale({ tz: st.settings.general.place.tz || st.tz, clock: st.settings.general.clock });
  applyLook();
  freshen();
  fetched.then(photosFetched);
  albumPhotos(st.sources?.photos);
  if (!local) stateCame();
}
function freshen() {
  const typing = document.activeElement && root?.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
  if (!typing) render();
}

// ── the shared album's photos ───────────────────────────────────────────────
const MIN = 60000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const album = photoList((path, opts) => api(path, { timeout: 30000, ...opts }));
let photosChanged = null;
// app.js points the backdrop at Home's photo when the photos change.
export const onPhotos = (fn) => { photosChanged = fn; };

// A photo's image addresses last 20 minutes, so they are kept apart from the photo and asked for as they are needed
// (the address book in photo-list.js). photoSrc() is a photo's address if one that still works is in hand, else '';
// needPhotos() asks the server for the ones that are missing; photoImg() and fillPhotos() write a picture into a
// page and give it its address when it comes into view. Asking reaches the database, so nothing asks on a timer of
// its own: a view asks for what is on screen when someone opens it, and whatever shows photos by itself (Home, a
// slideshow) asks for the next ones when a state arrives (afterState), which has just woken the database anyway.
export const photoSrc = album.src;
export const photoImg = album.img;
export const fillPhotos = album.fill;
export const dropPhoto = album.drop;
const addressHooks = [];
const stateHooks = [];
export const onAddresses = (fn) => { addressHooks.push(fn); };
export const afterState = (fn) => { stateHooks.push(fn); };
export async function needPhotos(ids, opts) {
  const came = await album.need(ids, opts);
  if (came) for (const fn of addressHooks) fn();
  return came;
}
function stateCame() {
  for (const fn of stateHooks) fn();
}
backdropSource((p) => photoSrc(p.id, 't'));
// Before the first view is drawn: wait (a few seconds at most) for the photos, so Home opens with its picture.
export const preloadPhotos = (src) => Promise.race([album.sync(src), sleep(8000)]);

function photosFetched(what) {
  if (!S.state) return;
  if (what === 'moved') return api('state', { timeout: 30000 }).then(setState, () => {});
  if (what !== 'new' || S.state.photos === album.photos()) return;
  S.state.photos = album.photos();
  freshen();
  photosChanged?.();
  stateCame();
}

// iCloud can take minutes over a big album, so its photos are loaded by calls of their own (album/load), never with
// the state. Whenever a state says they're due, this asks in the background (at most every 5 minutes for the same
// album, at once for a newly linked one) and keeps asking for as long as the answer says there is more: each call
// does one step and keeps what it got. It then fetches the state again if the photos changed or the server gave up.
// Nothing here runs on a timer: it starts from a state, or from Try again in Settings.
let albumBusy = false;
let albumAsked = { at: 0, src: '' };
let albumOffline = 0;
let albumSince = 0;
// For Settings: whether a load is running and since when, and when album/load itself last couldn't be reached
// (the server keeps every other failure, and the state carries it).
export const albumStatus = () => ({ busy: albumBusy, since: albumSince, offline: albumOffline });
export const retryAlbum = () => albumPhotos(S.state?.sources?.photos, { retry: true });

async function albumPhotos(src, { retry = false } = {}) {
  if (!src?.set || (!src.due && !retry) || albumBusy) return;
  const which = `${src.masked}|${src.code}`;
  if (!retry && which === albumAsked.src && Date.now() - albumAsked.at < 5 * MIN) return;
  albumBusy = true;
  albumSince = Date.now();
  albumAsked = { at: Date.now(), src: which };
  const first = !src.gen;
  const same = () => { const now = S.state?.sources?.photos; return now && `${now.masked}|${now.code}` === which ? now : null; };
  const show = () => { if (S.view === 'settings') freshen(); };
  let news = false;
  let done = null;
  let dropped = 0;
  let waits = 0;
  // Try again: say it is loading at once; whatever happens, the state that follows says how it went.
  if (retry) Object.assign(src, { error: '', loading: !src.gen, ok: !!src.gen });
  if (albumOffline || retry) { albumOffline = 0; show(); }
  try {
    for (const until = Date.now() + 12 * MIN; Date.now() < until && same();) {
      let r;
      try {
        r = await api('album/load', { body: { retry: retry && !dropped && !waits && !done }, timeout: 65000 });
      } catch {
        // The call itself failed (no connection, or the function ran out of time): ask again, twice at most.
        if (++dropped > 2) { albumOffline = Date.now(); break; }
        await sleep(10000);
        continue;
      }
      dropped = 0;
      // Another screen is loading the same album: wait for it rather than doing the work twice.
      if (r.busy && ++waits > 12) break;
      if (r.busy) await sleep(8000);
      if (r.changed || r.failed) news = true;
      if (r.changed) done = r;
      const now = same();
      if (now && first && r.total) {
        now.progress = { done: r.done || 0, total: r.total };
        show();
      }
      if (!r.more) break;
    }
  } finally {
    albumBusy = false;
  }
  if (!same()) return;
  if (!news) return show();
  try {
    setState(await api('state', { timeout: 30000 }));
    if (first && done?.count) toast(`${S.state.sources.photos.name || 'The album'}: ${done.count.toLocaleString('en-US')} ${done.count === 1 ? 'photo is' : 'photos are'} ready`);
  } catch {
    show();
  }
}

export function tickView() {
  if (views[S.view]?.tick) views[S.view].tick(root);
  else render();
}
export const view = (name) => views[name];

// ── look ───────────────────────────────────────────────────────────────────
// Today's sunrise and sunset as wall-clock strings: from the forecast, or worked out locally if there's none.
export function sun(ymd = todayYmd()) {
  const w = S.state?.weather;
  const day = w?.days?.find((d) => d.date === ymd);
  if (day?.sunrise) return { rise: day.sunrise, set: day.sunset };
  const { lat, lon } = S.state.settings.general.place;
  const t = sunTimes(Date.parse(`${ymd}T12:00:00Z`), lat, lon);
  return { rise: t.rise ? wall(t.rise) : `${ymd}T07:00`, set: t.set ? wall(t.set) : `${ymd}T18:00` };
}

export function inQuietHours() {
  const { quietFrom, quietTo } = S.state.settings.screen;
  return !!quietStart(wall(), quietFrom, quietTo);
}

// The choice as look.js wants it (see there for the rule), with `mode` and `at` changed if given.
export function lookOpts({ mode, at } = {}) {
  const a = S.state.settings.appearance;
  const { quietFrom, quietTo } = S.state.settings.screen;
  const t = at ?? a.at;
  return { mode: mode || a.mode, at: t ? wall(t) : '', quietFrom, quietTo, sun };
}

// ?mode=dark previews light or dark without saving it.
const preview = new URLSearchParams(location.search);

export function applyLook() {
  const html = document.documentElement;
  const p = preview.get('mode');
  const l = p ? { dark: p === 'dark', quiet: false } : lookAt(wall(), lookOpts());
  html.dataset.mode = l.dark ? 'dark' : 'light';
  paintBackdrop();
  // Quiet hours, while the screen is dark: dim the whole screen until it's touched, then dim again after the idle
  // time. Light picked during quiet hours keeps the screen bright.
  const night = document.getElementById('night');
  const asleep = l.quiet && l.dark && Date.now() - S.woke > S.state.settings.screen.returnHome * 60000;
  night.classList.toggle('on', asleep);
  document.body.classList.toggle('dim-photos', l.dark && l.quiet && S.state.settings.screen.dimPhotos);
}

// ── settings ───────────────────────────────────────────────────────────────
// Applies a change at once, then saves it; the server's answer replaces the guess.
// One save per setting is on its way at a time: changes made meanwhile (two quick taps on Home's look button) are
// sent together once it's answered, and until then no answer or state can undo them. Otherwise two answers could
// cross, and the older one would put back what the second tap had changed.
const saving = {}; // key → { value, again, was }
export function save(key, value) {
  const cur = S.state.settings[key];
  const list = Array.isArray(value);
  S.state.settings[key] = list ? value : { ...cur, ...value };
  setState(S.state, { local: true });
  const job = saving[key];
  if (job) {
    job.value = list ? value : { ...job.value, ...value };
    job.again = true;
    return job.done;
  }
  const mine = saving[key] = { value, again: false, was: cur };
  return (mine.done = send(key, mine));
}
async function send(key, job) {
  try {
    let st;
    do {
      job.again = false;
      st = await api('settings', { body: { key, value: job.value } });
    } while (job.again);
    delete saving[key];
    setState(st);
  } catch {
    delete saving[key];
    S.state.settings[key] = job.was;
    setState(S.state, { local: true });
    toast('Couldn’t save that. Try again.');
  }
}

// ── header status: date, clock and temperature on every view but Home ─────────
export function statusHtml({ noWx = false } = {}) {
  const now = wall();
  const c = clock(now);
  const w = S.state.weather;
  return `<span class="t2 w5 c3">${DOW3[dowOf(now)]}, ${shortDate(now)}</span>` +
    `<span class="big tn">${c.t}${c.ap ? `<small>${c.ap}</small>` : ''}</span>` +
    (noWx || !w ? '' : `<span class="big wx tn" data-go="weather">${wxIcon(w.now.icon)}${w.now.t}°</span>`);
}

// ── sheets and toasts ─────────────────────────────────────────────────────
// A sheet is one panel over a scrim.
let sheetHandler = null;
let sheetClosed = null;
export function sheet(title, body, { onAct, onClose, wide = false, end = '' } = {}) {
  closeSheet();
  const el = document.getElementById('sheet');
  el.innerHTML = `<div class="sheet-scrim"></div><div class="sheet-pos"><div class="sheet-box panel${wide ? ' wide' : ''}"><div class="ph"><span class="h3">${esc(title)}</span><span class="ph-end ph-c">${end}<button class="btn btn--soft btn--icon btn--xs" data-sheet="close" aria-label="Close">${icon('x')}</button></span></div>${body}</div></div>`;
  el.classList.add('on');
  sheetHandler = onAct || null;
  sheetClosed = onClose || null;
  return el.querySelector('.sheet-box');
}
export function closeSheet() {
  const el = document.getElementById('sheet');
  if (!el.classList.contains('on')) return;
  el.classList.remove('on');
  el.innerHTML = '';
  sheetHandler = null;
  const done = sheetClosed;
  sheetClosed = null;
  done?.();
}
export const sheetOpen = () => document.getElementById('sheet').classList.contains('on');
export function sheetAct(name, target, ev) {
  if (name === 'close') return closeSheet();
  sheetHandler?.(name, target, ev);
}

let toastTimer;
export function toast(text, { action, onAction, ms = 5000 } = {}) {
  const el = document.getElementById('toast');
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button class="btn btn--sm" data-toast="1">${esc(action)}</button>` : ''}`;
  el.classList.add('on');
  el.classList.toggle('act', !!action);
  el.onclick = (ev) => { if (ev.target.closest('[data-toast]')) { el.classList.remove('on'); onAction?.(); } };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}
