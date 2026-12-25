// Photos on the phone: the album as a grid, and one photo at a time to swipe through.
import { M, register, top, call, go, draw, toast, photoImg, fillPhotos, needPhotos } from './core.js';
import { icon } from '../icons.js';
import { esc, wall, plural, longDate } from '../util.js';

const P = { filter: 'all', fromGrid: false };
const viewer = () => document.getElementById('viewer');

function shown() {
  const hidden = new Set(M.state.flags.hidden);
  const fav = new Set(M.state.flags.fav);
  return M.state.photos.filter((p) => !hidden.has(p.id) && (P.filter === 'all' || fav.has(p.id)));
}

// ── one photo ───────────────────────────────────────────────────────────────
function openViewer() {
  const el = viewer();
  const list = shown();
  let i = list.findIndex((p) => p.id === M.arg);
  // A photo that isn't among the favourites being shown: look in the whole album.
  if (i < 0 && P.filter !== 'all' && M.state.photos.some((p) => p.id === M.arg)) { P.filter = 'all'; return openViewer(); }
  if (i < 0) { closeViewer(); return go('photos', '', { replace: true }); }
  const p = list[i];
  const fav = M.state.flags.fav.includes(p.id);
  const when = p.d ? longDate(wall(p.d)) + `, ${wall(p.d).slice(0, 4)}` : '';
  el.className = 'm-viewer on';
  el.innerHTML = `${photoImg(p, 'u')}
    <div class="mv-top"><button class="mv-btn" data-act="v-close" aria-label="Close">${icon('x')}</button><span class="tn">${i + 1} of ${list.length}</span>
      <button class="mv-btn${fav ? ' on' : ''}" data-act="v-fav" aria-label="Favourite" aria-pressed="${fav}">${icon('heart', fav ? 'fill' : '')}</button></div>
    ${list.length > 1 ? `<button class="mv-btn mv-step mv-prev" data-act="v-step" data-by="-1" aria-label="Previous photo">${icon('cl')}</button><button class="mv-btn mv-step mv-next" data-act="v-step" data-by="1" aria-label="Next photo">${icon('cr')}</button>` : ''}
    ${when || p.by ? `<div class="mv-cap">${when ? `<span class="w6">${when}</span>` : ''}${p.by ? `<span>Added by ${esc(p.by)}</span>` : ''}</div>` : ''}`;
  document.documentElement.classList.add('m-locked');
  // The photo's address is asked for with its neighbours', so a swipe either way finds the next one ready.
  if (list.length > 1) needPhotos([-2, -1, 0, 1, 2].map((k) => list[(i + k + 2 * list.length) % list.length].id));
  fillPhotos(el);
}
function closeViewer() {
  const el = viewer();
  el.className = 'm-viewer';
  el.innerHTML = '';
  document.documentElement.classList.remove('m-locked');
}
function step(by) {
  const list = shown();
  const i = list.findIndex((p) => p.id === M.arg);
  if (i < 0 || list.length < 2) return;
  go('photos', list[(i + by + list.length) % list.length].id, { replace: true });
}

async function favourite() {
  const id = M.arg;
  const flags = M.state.flags;
  const on = !flags.fav.includes(id);
  const before = flags.fav;
  flags.fav = on ? [...before, id] : before.filter((x) => x !== id);
  openViewer();
  try {
    M.state.flags = await call('photos/flag', { body: { id, kind: 'photo', on } });
  } catch {
    flags.fav = before;
    toast('Couldn’t save that. Try again.');
  }
  if (M.view === 'photos' && M.arg) openViewer();
}

// A swipe across the photo steps through the album; one down closes it.
let touch = null;
function swipes(el) {
  el.addEventListener('touchstart', (ev) => { touch = ev.touches.length === 1 ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY } : null; }, { passive: true });
  el.addEventListener('touchend', (ev) => {
    if (!touch || !el.classList.contains('on')) return;
    const dx = ev.changedTouches[0].clientX - touch.x, dy = ev.changedTouches[0].clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    else if (dy > 96 && dy > Math.abs(dx) * 1.5) close();
  }, { passive: true });
}
function close() {
  if (P.fromGrid) history.back();
  else go('photos', '', { replace: true });
}

let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  swipes(viewer());
  document.addEventListener('keydown', (ev) => {
    if (M.view !== 'photos' || !M.arg) return;
    if (ev.key === 'Escape') close();
    if (ev.key === 'ArrowLeft') step(-1);
    if (ev.key === 'ArrowRight') step(1);
  });
}

register('photos', {
  html() {
    const s = M.state;
    const all = s.photos.length - s.flags.hidden.filter((id) => s.photos.some((p) => p.id === id)).length;
    const src = s.sources.photos;
    if (!s.photos.length) {
      return `${top('Photos')}<section class="panel state">${icon('image')}<h1>${src.set && src.loading ? 'Loading photos' : 'No photos yet'}</h1><p class="c2">${!src.set ? 'Connect a shared album in Settings on the screen, and its photos show here.'
        : src.loading ? `The screen is loading the album’s photos${src.progress?.total ? ` (${src.progress.done.toLocaleString('en-US')} of ${src.progress.total.toLocaleString('en-US')} so far)` : ''}. Open this page again in a few minutes.`
          : src.ok ? 'The shared album is empty.' : `The screen couldn’t load the album’s photos. ${esc(src.error || '')} Settings on the screen has Try again.`}</p></section>`;
    }
    const list = shown();
    return `${top('Photos', `${esc(s.sources.photos.name || 'Shared album')} · ${plural(all, 'photo')}`)}
      <div class="seg seg--fill m-seg">${[['all', 'All'], ['fav', 'Favourites']].map(([v, l]) => `<button${P.filter === v ? ' class="on"' : ''} data-act="filter" data-v="${v}">${l}</button>`).join('')}</div>
      ${list.length ? `<div class="m-photos" data-more="60">${list.map((p) => `<a class="m-ph" data-act="open" data-id="${esc(p.id)}">${photoImg(p, 't', 'loading="lazy"')}</a>`).join('')}</div>`
    : `<section class="panel"><p class="c3">No favourites yet. Open a photo and tap the heart.</p></section>`}`;
  },
  mounted() { wire(); if (M.arg) openViewer(); else closeViewer(); },
  arg() { if (M.arg) openViewer(); else { closeViewer(); P.fromGrid = false; } },
  leave() { closeViewer(); P.fromGrid = false; },
  act(name, t) {
    if (name === 'filter') { P.filter = t.dataset.v; draw(); }
    if (name === 'open') { P.fromGrid = true; go('photos', t.dataset.id); }
    if (name === 'v-close') close();
    if (name === 'v-step') step(+t.dataset.by);
    if (name === 'v-fav') favourite();
  },
});
