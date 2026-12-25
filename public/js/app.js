// The wall screen: rail, views, and the loops that keep it current.
// The database is only touched by the state refresh (every 15 minutes, hourly in quiet hours), by what follows a
// state (loading the shared album's photos when it says they're due, see albumPhotos in core.js, and asking for the
// addresses of the photos Home shows next, see slideshow.js) and by taps.
import { token } from '/shared.js';
import { installSprite, icon } from './icons.js';
import { api, wall } from './util.js';
import { S, register, mount, go, setState, tickView, applyLook, sheetAct, sheetOpen, closeSheet, inQuietHours, view, preloadPhotos, onPhotos, onAddresses } from './core.js';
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

window.FRAME_STARTED = true;
// The backdrop follows Home's photo from whichever view the screen is on, also when the album's photos arrive.
onPhotos(() => { if (S.view !== 'home') backdropPhoto(homePhoto()); });
onAddresses(() => { if (S.state && S.view !== 'home') backdropPhoto(homePhoto()); });

// Until the first state arrives the view area says what's happening, so the screen is never just the rail.
const boot = document.getElementById('boot');
const booting = (text) => { if (!S.state) { boot.hidden = false; boot.querySelector('p').textContent = text; } };

let lastLoad = 0;
let tries = 0;
let followed = false;
async function load() {
  lastLoad = Date.now();
  try {
    const state = await api('state', { timeout: 30000 });
    // ?view=weather opens a view first (handy for previews).
    const start = new URLSearchParams(location.search).get('view');
    if (!S.state && start) go(start);
    if (!S.state) await preloadPhotos(state.sources?.photos);
    setState(state);
    boot.hidden = true;
    tries = 0;
    // The calendar took too long to answer for this state: ask once more a minute later, not every minute.
    if (state.sources?.calendar?.loading && !followed) { followed = true; setTimeout(load, MIN); }
    else if (!state.sources?.calendar?.loading) followed = false;
    // The backdrop follows Home's photo from whichever view the screen is on.
    if (S.view !== 'home') backdropPhoto(homePhoto());
    window.FRAME_READY = true;
  } catch (err) {
    if (err.status === 401) { boot.hidden = true; document.getElementById('setup').hidden = false; window.FRAME_READY = true; return; }
    // The first try again comes quickly (a database waking up), then once a minute.
    tries++;
    booting(tries === 1 ? 'Still connecting…' : 'Couldn’t load the screen. Trying again every minute.');
    setTimeout(load, tries === 1 ? 10000 : MIN);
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

if (!token()) { boot.hidden = true; document.getElementById('setup').hidden = false; window.FRAME_READY = true; }
else load();
