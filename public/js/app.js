// The wall screen: rail, views, and the loops that keep it current.
// The database is only touched by the state refresh (every 15 minutes, hourly in quiet hours) and by taps.
import { token } from '/shared.js';
import { installSprite, icon } from './icons.js';
import { api, wall } from './util.js';
import { S, register, mount, go, setState, tickView, applyLook, sheetAct, sheetOpen, closeSheet, inQuietHours, view } from './core.js';
import home from './views/home.js';
import calendar from './views/calendar.js';
import photos from './views/photos.js';
import verses from './views/verses.js';
import weather from './views/weather.js';
import settings from './views/settings.js';
import { homePhoto } from './slideshow.js';
import { backdropPhoto } from './backdrop.js';
import { notepadOpen, closeNotepad } from './notepad.js';

const MIN = 60000;
const NAV = [['home', 'Home'], ['calendar', 'Calendar'], ['photos', 'Photos'], ['verses', 'Verses'], ['weather', 'Weather']];
const navItem = ([id, label]) => `<a class="nav${id === 'home' ? ' on' : ''}" data-go="${id}">${icon(id)}${label}</a>`;

installSprite();
document.getElementById('rail').innerHTML = NAV.map(navItem).join('') + '<div class="rail-fill"></div>' + navItem(['settings', 'Settings']);
register({ home, calendar, photos, verses, weather, settings });
mount(document.querySelector('.view'));

let lastLoad = 0;
async function load() {
  lastLoad = Date.now();
  try {
    const state = await api('state');
    // ?view=weather opens a view first (handy for previews).
    const start = new URLSearchParams(location.search).get('view');
    if (!S.state && start) go(start);
    setState(state);
    // The backdrop follows Home's photo from whichever view the screen is on.
    if (S.view !== 'home') backdropPhoto(homePhoto());
    window.FRAME_READY = true;
  } catch (err) {
    if (err.status === 401) { document.getElementById('setup').hidden = false; window.FRAME_READY = true; }
    else setTimeout(load, MIN);
  }
}

// One tap handler for the whole screen. The nearest data-act or data-go wins.
document.addEventListener('click', (ev) => {
  S.lastTouch = Date.now();
  const s = ev.target.closest('[data-sheet]');
  if (s) return sheetAct(s.dataset.sheet, s, ev);
  if (ev.target.classList.contains('sheet-scrim')) return closeSheet();
  const t = ev.target.closest('[data-act], [data-go]');
  if (!t) return;
  ev.preventDefault();
  if (t.dataset.act) {
    const owner = t.closest('#viewer') ? view('photos') : view(S.view);
    owner?.act?.(t.dataset.act, t, ev);
  } else if (!sheetOpen()) go(t.dataset.go, t.dataset.arg);
});
document.addEventListener('pointerdown', () => { S.lastTouch = Date.now(); }, true);
// Typing counts as touching the screen (an on-screen keyboard may send no key events, only input).
document.addEventListener('input', () => { S.lastTouch = Date.now(); }, true);
document.addEventListener('keydown', (ev) => {
  S.lastTouch = Date.now();
  if (ev.key === 'Escape') { closeSheet(); closeNotepad(); }
}, true);

// Quiet hours: the first tap only wakes the screen.
document.getElementById('night').addEventListener('click', (ev) => {
  ev.stopPropagation();
  S.woke = Date.now();
  S.lastTouch = Date.now();
  applyLook();
});

// Every 15 seconds: redraw when the minute changes, follow sunset, go back Home when idle.
let lastMinute = '';
setInterval(() => {
  if (!S.state) return;
  const now = wall();
  if (now.slice(0, 10) !== S.state.today) return load();
  if (now === lastMinute) return;
  lastMinute = now;
  applyLook();
  const idle = Date.now() - S.lastTouch > S.state.settings.screen.returnHome * MIN;
  // Left alone, an open note is saved and put away, like any other view going back to Home.
  if (idle) closeNotepad();
  if (idle && S.view !== 'home' && !view(S.view).keepAwake?.()) go('home');
  else if (!sheetOpen()) tickView();
  if (Date.now() - lastLoad > (inQuietHours() ? 60 : 15) * MIN) load();
}, 15000);

// A new deploy reloads the screen within 2 minutes (once nobody is in the middle of writing a note).
// /api/version doesn't touch the database.
setInterval(async () => {
  try {
    const { version } = await api('version');
    if (S.state && version !== S.state.version && !notepadOpen()) location.reload();
  } catch {}
}, 2 * MIN);

if (!token()) { document.getElementById('setup').hidden = false; window.FRAME_READY = true; }
else load();
