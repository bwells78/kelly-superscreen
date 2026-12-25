// The screen's shared state and plumbing: which view is showing and how one gives way to the next, the look
// (light or dark), going back to Home when nobody's touching it, quiet hours, sheets and toasts.
import { api, esc, wall, todayYmd, setLocale, clock, shortDate, DOW3, dowOf } from './util.js';
import { icon, wxIcon } from './icons.js';
import { sunTimes } from './astro.js';
import { play, halt, playing, motionLevel, EASE } from './motion.js';
import { paintBackdrop } from './backdrop.js';

export const S = { state: null, view: 'home', arg: null, lastTouch: Date.now(), woke: 0 };
const views = {};

let root; // the box the current view is drawn in
let drawn = false; // the first view has been drawn
let arriving = null; // a change of view whose new view isn't built yet: { from, at }
const leaving = new Set(); // old boxes on their way out

export const register = (v) => Object.assign(views, v);
export const mount = (el) => { root = el; };
export const setting = (key) => S.state.settings[key];

// ── views ──────────────────────────────────────────────────────────────────
// Each view is drawn in a box of its own (.view), which is one compositor layer. A change of view lets the old box
// fall away and the new one rise into place, in the direction the rail runs. The old view starts leaving in the
// frame after the tap and the new one is built once that frame is on screen, so a tap is answered at once however
// long the building takes. Taps in quick succession build only the last view asked for, and there is never more
// than one old box on screen.
const LEAVE = { duration: 0.14, ease: EASE.in };
const ARRIVE_AFTER = 0.07;
const arriveIn = (delay) => ({
  opacity: { duration: 0.24, delay, ease: EASE.fade },
  transform: { duration: 0.32, delay, ease: EASE.out },
});
const DISSOLVE = { duration: 0.2, ease: EASE.fade };
// The panels are glass, so they don't hide the view underneath while the old one dissolves, and two sheets of glass
// are denser than one. So the new view fades in as the old one fades out, ahead of it by just enough that the two
// together stay as dense as one panel (worked out for a panel that is two-thirds opaque).
const GLASS_IN = [0, 0.55, 0.79, 0.92, 1];
// Whole pixels only, so a view's text is never drawn between two pixel rows at either end of its travel.
const shift = (px) => `translateY(${px}px)`;
// +1 when `to` is further down the rail than `from` (the rail lists the views in the order they were registered).
const way = (from, to) => Math.sign(Object.keys(views).indexOf(to) - Object.keys(views).indexOf(from));

function draw(fresh, was) {
  root.className = `view v-${S.view}`;
  views[S.view].render(root, { fresh, arg: S.arg, was });
}

function remove(box) {
  halt(box);
  box.remove();
  leaving.delete(box);
}

// Puts a new, empty box under the current one and takes the current one out of use. Returns the old box.
function swap(how = '') {
  for (const box of leaving) remove(box);
  const old = root;
  old.inert = true;
  if (how) old.dataset.out = how;
  leaving.add(old);
  root = document.createElement('div');
  root.className = 'view';
  old.before(root);
  return old;
}
const leave = (box, to, timing) => play(box, to, timing).then((done) => { if (done) remove(box); });

export function go(view, arg) {
  if (!views[view]) return;
  closeSheet();
  const from = S.view;
  if (view !== from && !arriving) views[from]?.leave?.();
  S.view = view;
  S.arg = arg;
  for (const a of document.querySelectorAll('.rail .nav')) a.classList.toggle('on', a.dataset.go === view);
  if (!S.state || !root || arriving) return;
  if (view === from || motionLevel() === 'off') return render(true);
  arriving = { from, at: performance.now() };
  leave(swap(), { opacity: 0, transform: shift(-10 * way(from, view)) }, LEAVE);
  requestAnimationFrame(() => setTimeout(arrive, 0));
  setTimeout(arrive, 100); // a tab in the background gets no animation frames
}

function arrive() {
  if (!arriving) return;
  const { from, at } = arriving;
  arriving = null;
  draw(true);
  const wait = Math.max(0, ARRIVE_AFTER - (performance.now() - at) / 1000);
  play(root, { opacity: [0, 1], transform: [shift(20 * way(from, S.view)), 'none'] }, arriveIn(wait));
}

// fresh: the view was just opened (it can reset scroll position and similar).
export function render(fresh = false) {
  if (!S.state || !root) return;
  if (arriving) return arrive();
  draw(fresh || !drawn);
  if (drawn) return;
  drawn = true;
  play(root, { opacity: [0, 1], transform: [shift(12), 'none'] }, arriveIn(0));
}

// Draws the current view again and dissolves from what was showing: for a change to the whole view, like another
// month. The view's render() gets the old box as `was`, in case it wants to carry a scroll position across.
export function redraw() {
  if (!S.state || !root) return;
  if (arriving) return arrive();
  if (motionLevel() === 'off' || playing(root)) return draw(false);
  const old = swap('dissolve');
  draw(false, old);
  leave(old, { opacity: 0 }, DISSOLVE);
  play(root, { opacity: GLASS_IN }, DISSOLVE);
}

// Called when new state arrives. Doesn't redraw under someone typing.
export function setState(st) {
  S.state = st;
  setLocale({ tz: st.settings.general.place.tz || st.tz, clock: st.settings.general.clock });
  applyLook();
  const typing = document.activeElement && root?.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
  if (!typing) render();
  albumPhotos(st.sources?.photos);
}

// The shared album's photos come from a call of their own (album/load), never with the state: iCloud can take most
// of a minute over a big album. Whenever a state says they're due, this asks in the background (at most every
// 5 minutes for the same album, at once for a newly linked one), then fetches the state again if they changed.
// Each call does one slow thing, so a big album that needs listing again takes two.
let albumBusy = false;
let albumAsked = { at: 0, src: '' };
async function albumPhotos(src) {
  if (!src?.set || !src.due || albumBusy) return;
  const which = `${src.masked}|${src.code}`;
  if (which === albumAsked.src && Date.now() - albumAsked.at < 5 * 60000) return;
  albumBusy = true;
  albumAsked = { at: Date.now(), src: which };
  let changed = false;
  try {
    for (let i = 0; i < 3; i++) {
      const r = await api('album/load', { method: 'POST' });
      changed = !!r.changed;
      if (!r.more) break;
    }
    if (changed) {
      albumBusy = false;
      return setState(await api('state'));
    }
  } catch {
    // The next state tries again.
  } finally {
    albumBusy = false;
  }
}

export function tickView() {
  if (arriving) return arrive();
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

export function isNight() {
  const now = wall();
  const s = sun();
  return now < s.rise || now >= s.set;
}

export function inQuietHours() {
  const { quietFrom, quietTo } = S.state.settings.screen;
  const hm = wall().slice(11, 16);
  return quietFrom < quietTo ? hm >= quietFrom && hm < quietTo : hm >= quietFrom || hm < quietTo;
}

// ?mode=dark previews light or dark without saving it.
const preview = new URLSearchParams(location.search);

export function applyLook() {
  const mode = preview.get('mode') || S.state.settings.appearance.mode;
  const html = document.documentElement;
  const quiet = inQuietHours() && !preview.get('mode');
  const dark = mode === 'dark' || (mode === 'auto' && isNight()) || quiet;
  html.dataset.mode = dark ? 'dark' : 'light';
  paintBackdrop();
  // Quiet hours: dim the whole screen until it's touched, then dim again after the idle time.
  const night = document.getElementById('night');
  const asleep = quiet && Date.now() - S.woke > S.state.settings.screen.returnHome * 60000;
  night.classList.toggle('on', asleep);
  document.body.classList.toggle('dim-photos', dark && quiet && S.state.settings.screen.dimPhotos);
}

// ── settings ───────────────────────────────────────────────────────────────
// Applies a change at once, then saves it; the server's answer replaces the guess.
export async function save(key, value) {
  const cur = S.state.settings[key];
  S.state.settings[key] = Array.isArray(value) ? value : { ...cur, ...value };
  setState(S.state);
  try {
    setState(await api('settings', { body: { key, value } }));
  } catch (err) {
    S.state.settings[key] = cur;
    setState(S.state);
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
// A sheet is a scrim that fades and a panel that rises into place; closing reverses both, faster. closeSheet()
// still closes at once as far as the rest of the screen can tell: only the picture of the sheet lingers.
const SHEET_IN = { opacity: { duration: 0.18, ease: EASE.fade }, transform: { duration: 0.32, ease: EASE.out } };
const SHEET_OUT = { duration: 0.16, ease: EASE.in };
const SCRIM_IN = { duration: 0.22, ease: EASE.fade };
const SCRIM_OUT = { duration: 0.18, ease: EASE.fade };

let sheetHandler = null;
let sheetClosed = null;
export function sheet(title, body, { onAct, onClose, wide = false, end = '' } = {}) {
  closeSheet();
  const el = document.getElementById('sheet');
  // A sheet opened while another is still fading away takes its place, and the scrim stays where it is.
  const follows = el.classList.contains('closing');
  for (const old of el.querySelectorAll('.sheet-pos')) { halt(old); old.remove(); }
  const scrim = el.querySelector('.sheet-scrim') || el.appendChild(Object.assign(document.createElement('div'), { className: 'sheet-scrim' }));
  const pos = document.createElement('div');
  pos.className = 'sheet-pos';
  pos.innerHTML = `<div class="sheet-box panel${wide ? ' wide' : ''}"><div class="ph"><span class="h3">${esc(title)}</span><span class="ph-end ph-c">${end}<button class="btn btn--soft btn--icon btn--xs" data-sheet="close" aria-label="Close">${icon('x')}</button></span></div>${body}</div>`;
  el.append(pos);
  el.classList.remove('closing');
  el.classList.add('on');
  sheetHandler = onAct || null;
  sheetClosed = onClose || null;
  play(scrim, { opacity: follows ? 1 : [0, 1] }, SCRIM_IN);
  play(pos, { opacity: [0, 1], transform: ['translateY(16px) scale(.97)', 'none'] }, SHEET_IN);
  return pos.firstElementChild;
}
export function closeSheet() {
  const el = document.getElementById('sheet');
  if (!el.classList.contains('on')) return;
  el.classList.remove('on');
  el.classList.add('closing');
  sheetHandler = null;
  const done = sheetClosed;
  sheetClosed = null;
  const pos = el.querySelector('.sheet-pos');
  const scrim = el.querySelector('.sheet-scrim');
  if (pos) {
    pos.inert = true;
    play(pos, { opacity: 0, transform: 'translateY(8px) scale(.985)' }, SHEET_OUT).then((over) => { if (over) pos.remove(); });
  }
  if (scrim) {
    play(scrim, { opacity: 0 }, SCRIM_OUT).then((over) => {
      if (!over || !el.classList.contains('closing')) return;
      el.classList.remove('closing');
      el.innerHTML = '';
    });
  }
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
