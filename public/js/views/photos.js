// Photos: the shared album by day, month or year; "On this day"; slideshow settings; and the full-screen viewer.
import { S, statusHtml, save, sheet, toast, photoSrc, photoImg, fillPhotos, needPhotos, dropPhoto, onAddresses, afterState } from '../core.js';
import { icon } from '../icons.js';
import { play, halt, decoded, EASE } from '../motion.js';
import { pin, pinned, homePhoto } from '../slideshow.js';
import { backdropPhoto } from '../backdrop.js';
import { api, esc, wall, timeFull, MONTHS, ymdParts, DOW, dowOf, longDate, plural } from '../util.js';

const P = { filter: 'all', group: 'month' };
const STRIP = 9;
const CALM_AFTER = 4000;
const MIN = 60000;
let root;

const fav = () => new Set(S.state.flags.fav);
const hiddenSet = () => new Set(S.state.flags.hidden);
// A photo's day in the household's zone. Intl is slow on the frame and the library asks this of every photo, several
// times a draw, so each photo keeps its answer for as long as the zone is the same.
const days = new WeakMap();
const dayOf = (p) => {
  const tz = S.state.settings.general.place.tz || S.state.tz;
  let d = days.get(p);
  if (!d || d.tz !== tz) days.set(p, d = { tz, ymd: wall(p.d).slice(0, 10) });
  return d.ymd;
};
// The days are worked out while the screen is idle after a state or the photos arrive, a few at a time, so the first
// visit to Photos doesn't wait for them and a tap meanwhile isn't held up.
const idle = window.requestIdleCallback || ((fn) => setTimeout(() => fn({ timeRemaining: () => 8 }), 50));
afterState(() => {
  const list = S.state?.photos || [];
  let i = 0;
  const some = (deadline) => {
    if (list !== S.state?.photos) return;
    while (i < list.length && deadline.timeRemaining() > 2) for (const end = Math.min(i + 50, list.length); i < end;) dayOf(list[i++]);
    if (i < list.length) idle(some);
  };
  idle(some);
});
const shown = () => {
  const h = hiddenSet(), f = fav();
  return S.state.photos.filter((p) => !h.has(p.id) && (P.filter === 'all' || f.has(p.id)));
};

// ── library ─────────────────────────────────────────────────────────────────
const MORE = 80;
function groupKey(p) {
  const d = dayOf(p);
  return P.group === 'day' ? d : P.group === 'year' ? d.slice(0, 4) : d.slice(0, 7);
}
function groupTitle(key) {
  if (P.group === 'year') return key;
  const { y, m } = ymdParts(`${key.slice(0, 7)}-01`);
  if (P.group === 'month') return `${MONTHS[m - 1]} ${y}`;
  return `${DOW[dowOf(key)]}, ${longDate(key)}${y === ymdParts(S.state.today).y ? '' : `, ${y}`}`;
}

// A big album is thousands of pictures, and putting them all in the page at once held the frame up for seconds
// whenever the library was drawn. So it starts with a few screens of them and adds more as it is scrolled towards
// the end (more()). L is the library being drawn: the photos in it, in groups, and how many of them are in the page.
const FIRST = 192; // 24 rows: three and a half screens
const STEP = 192;
const L = { list: [], groups: [], upto: 0 };

function groupsOf(list) {
  const groups = [];
  list.forEach((p, i) => {
    const k = groupKey(p);
    if (!groups.length || groups[groups.length - 1].key !== k) groups.push({ key: k, at: i, photos: [] });
    groups[groups.length - 1].photos.push(p);
  });
  return groups;
}

// The library's pictures from..to (places in L.list): `rest` belongs in the last group already in the page, and
// `html` is the groups that start after it, with their titles.
function libraryHtml(from, to) {
  const f = fav();
  const thumb = (p) => `<a class="th" data-act="open" data-id="${esc(p.id)}">${photoImg(p, 't', 'loading="lazy" decoding="async"')}${f.has(p.id) ? `<span class="th-fav">${icon('heart', 'fill')}</span>` : ''}</a>`;
  let rest = '', html = '';
  for (const g of L.groups) {
    if (g.at + g.photos.length <= from) continue;
    if (g.at >= to) break;
    const part = g.photos.slice(Math.max(0, from - g.at), to - g.at).map(thumb).join('');
    if (g.at < from) rest = part;
    else html += `<div class="ph" data-year="${g.key.slice(0, 4)}"><span class="h3">${groupTitle(g.key)}</span><span class="t2 c3 tn">${plural(g.photos.length, 'photo')}</span></div><div class="grp">${part}</div>`;
  }
  return { rest, html };
}

// Puts the library's pictures up to `to` in the page.
function grow(to) {
  const lib = root?.querySelector('.lib-scroll');
  to = Math.min(to, L.list.length);
  if (!lib || to <= L.upto) return;
  const { rest, html } = libraryHtml(L.upto, to);
  if (rest) lib.lastElementChild.insertAdjacentHTML('beforeend', rest);
  lib.insertAdjacentHTML('beforeend', html);
  L.upto = to;
  if (!V.open) fillPhotos(lib);
}

// More pictures once fewer than two screens of them are left below the ones showing.
function more() {
  const lib = root?.querySelector('.lib-scroll');
  if (lib && L.upto < L.list.length && lib.scrollTop + 3 * lib.clientHeight >= lib.scrollHeight) grow(L.upto + STEP);
}

function library() {
  const list = shown();
  L.list = list;
  L.groups = groupsOf(list);
  L.upto = Math.min(list.length, Math.max(FIRST, L.upto));
  const { html } = libraryHtml(0, L.upto);
  const years = [...new Set(L.groups.map((g) => g.key.slice(0, 4)))];
  const src = S.state.sources.photos;
  const empty = P.filter === 'fav' ? 'Tap Favorite on a photo to keep it here.'
    : src.set && src.loading ? 'The album’s photos are loading. They show up here by themselves; Settings shows how far it has got.'
      : src.set && !src.ok ? 'Couldn’t load the album’s photos. Settings says why, and has Try again.'
        : 'No photos yet. Add some to the shared album and they show up here within the hour.';
  // The pictures get their addresses as they are scrolled into view, with the next ${MORE} after them (fillPhotos).
  return `<section class="panel lib"><div class="lib-scroll" data-scroll data-more="${MORE}">${html || `<p class="lib-empty">${empty}</p>`}</div>
    <div class="years t2 tn">${years.slice(0, 18).map((y, i) => `<button${i ? '' : ' class="on"'} data-act="year" data-y="${y}">${y}</button>`).join('')}</div></section>`;
}

// ── right column ────────────────────────────────────────────────────────────
const AGO = ['', 'One year ago', 'Two years ago', 'Three years ago', 'Four years ago', 'Five years ago', 'Six years ago', 'Seven years ago', 'Eight years ago', 'Nine years ago', 'Ten years ago'];

// Photos from this date in an earlier year, the most recent year first.
function onThisDay() {
  const md = S.state.today.slice(5);
  const h = hiddenSet();
  const byYear = {};
  for (const p of S.state.photos) {
    const d = dayOf(p);
    if (d.slice(5) === md && d < S.state.today && !h.has(p.id)) (byYear[d.slice(0, 4)] = byYear[d.slice(0, 4)] || []).push(p);
  }
  const y = Object.keys(byYear).sort().pop();
  return y ? { year: +y, photos: byYear[y].slice().reverse() } : null;
}

function memory() {
  const m = onThisDay();
  if (m) {
    const n = ymdParts(S.state.today).y - m.year;
    return `<a class="tile mem" data-act="play-memory">${photoImg(m.photos[0], 'u', 'class="cover"')}
      <div class="mem-x"><div><span class="eyebrow">On this day</span><span class="t4 w6">${AGO[n] || `${n} years ago`}</span><span class="t2">${longDate(`${m.year}${S.state.today.slice(4)}`)}, ${m.year} · ${plural(m.photos.length, 'photo')}</span></div>
      <button class="btn">${icon('play', 'fill')}Play</button></div></a>`;
  }
  const latest = shown()[0];
  if (!latest) return '<div class="tile mem"></div>';
  const d = dayOf(latest);
  return `<a class="tile mem" data-act="open" data-id="${esc(latest.id)}">${photoImg(latest, 'u', 'class="cover"')}
    <div class="mem-x"><div><span class="eyebrow">Newest photo</span><span class="t4 w6">${longDate(d)}, ${d.slice(0, 4)}</span><span class="t2">${latest.by ? `Added by ${esc(latest.by)}` : ''}</span></div>
    <button class="btn" data-act="play">${icon('play', 'fill')}Play</button></div></a>`;
}

function slideshowPanel() {
  const s = S.state.settings.slideshow;
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, label]) => `<button${s[key] === v ? ' class="on"' : ''} data-act="ss" data-k="${key}" data-v="${v}">${label}</button>`).join('')}</div>`;
  const tog = (key) => `<span class="tog${s[key] ? ' on' : ''}" data-act="ss-tog" data-k="${key}" role="switch" aria-checked="${!!s[key]}"></span>`;
  return `<div class="panel list"><div class="ph ph--list"><span class="h3">Slideshow on Home</span></div>
    <div class="row"><span class="w5">Change every</span>${seg('interval', [[15, '15 sec'], [60, '1 min'], [300, '5 min']])}</div>
    <div class="row"><span class="w5">Order</span>${seg('order', [['shuffle', 'Shuffle'], ['newest', 'Newest first']])}</div>
    <div class="row" data-act="ss-tog" data-k="favMore"><span class="w5">Show favorites more often</span>${tog('favMore')}</div>
    <div class="row" data-act="ss-tog" data-k="showDate"><span class="w5">Show the date on each photo</span>${tog('showDate')}</div></div>`;
}

function albumPanel() {
  const src = S.state.sources.photos;
  const n = S.state.flags.hidden.length;
  return `<div class="panel list"><div class="ph ph--list"><span class="h3">Album</span><span class="ph-end"><span class="t1 c3">${src.checked ? `Updated ${timeFull(wall(Date.parse(src.checked)))}` : ''}</span></span></div>
    <a class="row" data-go="settings"><span class="w5">Shared album</span><span class="end">${esc(src.name || 'Not connected')}${icon('cr')}</span></a>
    <a class="row" data-act="hidden"><span class="w5">Hidden from the frame</span><span class="end">${n ? plural(n, 'photo') : 'None'}${icon('cr')}</span></a></div>`;
}

function header() {
  const src = S.state.sources.photos;
  const total = S.state.photos.length;
  const favs = S.state.flags.fav.length;
  const sub = !src.name ? 'No album connected yet' : !total && src.loading ? `Loading photos from “${esc(src.name)}”` : `${plural(total, 'photo')} from “${esc(src.name)}”`;
  return `<header class="hdr"><div class="hdr-t"><h1>Photos</h1><span class="hdr-sub">${sub}</span></div>
    <div class="hdr-end">
      <div class="seg"><button${P.filter === 'all' ? ' class="on"' : ''} data-act="filter" data-v="all">All</button><button${P.filter === 'fav' ? ' class="on"' : ''} data-act="filter" data-v="fav">Favorites <span class="n tn">${favs}</span></button></div>
      <div class="seg">${[['day', 'Days'], ['month', 'Months'], ['year', 'Years']].map(([v, l]) => `<button${P.group === v ? ' class="on"' : ''} data-act="group" data-v="${v}">${l}</button>`).join('')}</div>
      <button class="btn btn--ink" data-act="play">${icon('play', 'fill')}Slideshow</button>
      <div class="status">${statusHtml()}</div>
    </div></header>`;
}

function draw() {
  if (!root) return;
  const scroll = root.querySelector('.lib-scroll')?.scrollTop || 0;
  root.innerHTML = `${header()}<main class="body">${library()}<section class="stack">${memory()}${slideshowPanel()}${albumPanel()}</section></main>`;
  const lib = root.querySelector('.lib-scroll');
  lib.scrollTop = scroll;
  lib.addEventListener('scroll', () => { more(); markYear(); }, { passive: true });
  markYear();
  // Not while the viewer covers the library (a slideshow can run for hours): closing it draws the library again.
  if (!V.open) fillPhotos(root);
}

// The year beside the library follows the scroll position.
function markYear() {
  const lib = root?.querySelector('.lib-scroll');
  if (!lib) return;
  const top = lib.getBoundingClientRect().top;
  let year = '';
  for (const h of lib.querySelectorAll('.ph[data-year]')) {
    if (h.getBoundingClientRect().top - top > 80 && year) break;
    year = h.dataset.year;
  }
  for (const b of root.querySelectorAll('.years button')) b.classList.toggle('on', b.dataset.y === year);
}

// ── viewer ──────────────────────────────────────────────────────────────────
// #viewer holds a stage of photo layers (.v-pic) and the controls over it (.v-ui). It opens by fading in while the
// stage grows from the thumbnail that was tapped, and closes back towards it. A change of photo fades the new
// layer in over the old one once its picture is ready to paint.
//
// A photo is put on the stage once there is an address to load it from (they last 20 minutes, see photo-list.js).
// The addresses of the open photo and the ones around it are asked for together, and a slideshow asks for as many
// as it will get through before they run out, so it reaches the server about as often as the state does.
const V = { list: [], i: 0, playing: false, open: false, shown: null, size: null, origin: '50% 50%', timer: 0, calmTimer: 0, failed: new Set() };
const vEl = () => document.getElementById('viewer');
const OPEN = { fade: { duration: 0.2, ease: EASE.fade }, grow: { duration: 0.34, ease: EASE.out } };
const CLOSE = { duration: 0.18, ease: EASE.in };
const CHANGE = { duration: 0.26, ease: EASE.fade };
const SLIDE = { duration: 0.4, ease: EASE.fade };

// Where an element's centre is on the screen, as a transform-origin for the stage.
function originOf(el) {
  const r = el?.isConnected && el.getBoundingClientRect();
  if (!r || !r.width) return '50% 50%';
  const b = document.body.getBoundingClientRect();
  return `${((r.left + r.width / 2 - b.left) / b.width * 100).toFixed(2)}% ${((r.top + r.height / 2 - b.top) / b.height * 100).toFixed(2)}%`;
}

// The thumbnail of a photo, if it's in the part of the library that's showing.
function thumbOf(id) {
  if (S.view !== 'photos' || !root) return null;
  const lib = root.querySelector('.lib-scroll');
  const th = [...lib.querySelectorAll('.th')].find((x) => x.dataset.id === id);
  if (!th) return null;
  const a = lib.getBoundingClientRect(), r = th.getBoundingClientRect();
  return r.bottom > a.top && r.top < a.bottom ? th : null;
}

function controls(p) {
  const f = fav().has(p.id);
  const home = pinned()?.id === p.id;
  const d = dayOf(p);
  const a = Math.max(0, Math.min(V.i - 4, V.list.length - STRIP));
  const strip = V.list.slice(a, a + STRIP).map((x, k) => {
    const t = photoSrc(x.id, 't');
    return `<img${a + k === V.i ? ' class="on"' : ''}${t ? ` src="${esc(t)}"` : ''} alt="" data-act="v-go" data-i="${a + k}">`;
  }).join('');
  return `<div class="v-top">
      <button class="v-btn" data-act="v-close">${icon('cl')}Photos</button>
      <button class="v-btn${f ? ' on' : ''}" data-act="v-fav">${icon('heart', 'fill')}Favorite</button>
      <button class="v-btn${home ? ' on' : ''}" data-act="v-home">${icon('home')}Show on Home</button>
      <button class="v-btn" data-act="v-hide">${icon('hide')}Hide</button>
      <button class="v-btn${V.playing ? ' on' : ''}" data-act="v-play">${icon(V.playing ? 'pause' : 'play', 'fill')}${V.playing ? 'Pause' : 'Slideshow'}</button>
    </div>
    <div class="v-cap"><span class="t3 w6">${longDate(d)}, ${d.slice(0, 4)}</span><span class="t2">${p.by ? `Added by ${esc(p.by)}` : ''}</span></div>
    <button class="v-nav" style="left:24px" data-act="v-prev" aria-label="Previous photo">${icon('cl')}</button>
    <button class="v-nav" style="right:24px" data-act="v-next" aria-label="Next photo">${icon('cr')}</button>
    <div class="v-strip">${strip}</div>
    <span class="v-count t2 tn">${V.i + 1} of ${V.list.length}</span>`;
}

// The date and who added the photo sit on the photo itself: in from its left edge and down from its top, wherever
// the photo's shape puts those on the screen (a photo is fitted whole into 1920×1080, so a 4:3 one starts 240px in,
// and a panorama starts part of the way down). The album says what shape each photo is; once the picture has loaded,
// its own size is used. The buttons keep their places, so the caption keeps clear of them: where it would be in the
// Photos button's row and run under it, it starts just past the button; where it would only touch the button from
// below, it drops under it; and on a very narrow photo it stops short of the buttons on the right. The darkened
// band behind the top of the picture starts at the photo's top edge, too.
const CAP_IN = { x: 32, y: 24 };
const CAP_CLEAR = { x: 24, y: 16 };
function placeCaption(p) {
  const el = vEl();
  const cap = el.querySelector('.v-cap'), top = el.querySelector('.v-top');
  if (!cap || !top) return;
  const { w, h } = V.size?.id === p.id ? V.size : { w: p.w || 16, h: p.h || 9 };
  const fit = Math.min(1920 / w, 1080 / h);
  const left = (1920 - w * fit) / 2, up = (1080 - h * fit) / 2;
  let x = left + CAP_IN.x, y = up + CAP_IN.y;
  const close = top.firstElementChild, rest = close.nextElementSibling;
  const under = close.offsetTop + close.offsetHeight;
  if (x < close.offsetLeft + close.offsetWidth + CAP_CLEAR.x && y < under + CAP_CLEAR.y) {
    if (y + cap.offsetHeight / 2 < under) x = close.offsetLeft + close.offsetWidth + CAP_CLEAR.x;
    else y = under + CAP_CLEAR.y;
  }
  if (y < under + CAP_CLEAR.y) x = Math.min(x, rest.offsetLeft - CAP_CLEAR.x - cap.offsetWidth);
  cap.style.left = `${Math.round(x)}px`;
  cap.style.top = `${Math.round(y)}px`;
  top.style.setProperty('--from', `${Math.round(up)}px`);
}
function sized(p, img) {
  if (!img.naturalWidth || V.shown !== p.id) return;
  V.size = { id: p.id, w: img.naturalWidth, h: img.naturalHeight };
  placeCaption(p);
}

// Puts a photo on the stage. The first one is there at once, its picture fading in if it's still loading. Any
// other waits, unseen, until its picture can be painted, then fades in over the rest, which are then taken away.
// One that's still waiting when the next is asked for is dropped, so quick taps can't pile layers up.
function showPhoto(p, timing) {
  // No address for it yet (vDraw has asked): what is on the stage stays until it comes.
  const u = photoSrc(p.id, 'u');
  if (!u) return;
  const stage = vEl().querySelector('.v-stage');
  V.shown = p.id;
  for (const w of stage.querySelectorAll('.v-pic.wait')) w.remove();
  const first = !stage.firstElementChild;
  const pic = document.createElement('div');
  pic.className = `v-pic${first ? '' : ' wait'}`;
  pic.innerHTML = `<div class="v-bg" style="background-image:url('${esc(photoSrc(p.id, 't'))}')"></div><img src="${esc(u)}" alt="">`;
  stage.append(pic);
  const img = pic.lastElementChild;
  // The picture didn't load: its address is dropped and the photo is tried once more with a new one.
  img.addEventListener('error', () => {
    dropPhoto(p.id);
    if (!pic.isConnected) return;
    pic.remove();
    if (V.shown === p.id) V.shown = null;
    if (V.failed.has(p.id)) return;
    V.failed.add(p.id);
    if (V.open && V.list[V.i]?.id === p.id) vDraw({ auto: true });
  });
  if (first) {
    if (img.complete) return sized(p, img);
    img.style.opacity = 0;
    decoded(img).then(() => { sized(p, img); img.style.opacity = ''; play(img, { opacity: [0, 1] }, OPEN.fade); });
    return;
  }
  decoded(img).then(() => {
    if (!pic.isConnected) return;
    sized(p, img);
    pic.classList.remove('wait');
    play(pic, { opacity: [0, 1] }, timing).then((done) => {
      if (!done) return;
      while (pic.previousElementSibling) { halt(pic.previousElementSibling); pic.previousElementSibling.remove(); }
    });
  });
}

// auto: the slideshow moved on by itself, so the controls stay as they are (hidden, if they've stepped back).
function vDraw({ auto = false } = {}) {
  if (!V.open) return;
  const el = vEl();
  const p = V.list[V.i];
  if (!p) return closeViewer();
  el.classList.toggle('playing', V.playing);
  el.classList.toggle('no-date', !S.state.settings.slideshow.showDate);
  el.querySelector('.v-ui').innerHTML = controls(p);
  placeCaption(p);
  if (V.shown !== p.id) showPhoto(p, auto ? SLIDE : CHANGE);
  if (!auto) calmLater();
  // The next photo loads ahead so the change is instant.
  const next = V.list[(V.i + 1) % V.list.length];
  const ahead = next && photoSrc(next.id, 'u');
  if (ahead) new Image().src = ahead;
  wantNear();
}

// Asks for addresses when the open photo or one of the next three has none: for the four before it (the strip) and
// the ones after, as many as a slideshow gets through in 17 minutes (100 at most), or a few when it isn't playing.
function wantNear() {
  const n = V.list.length;
  const at = (k) => V.list[((V.i + k) % n + n) % n];
  if ([0, 1, 2, 3].every((k) => photoSrc(at(k).id, 'u'))) return;
  const every = S.state.settings.slideshow.interval * 1000;
  const span = V.playing ? Math.min(100, Math.ceil(17 * MIN / every) + 2) : 6;
  const ids = [];
  for (let k = -4; k < Math.min(span, n); k++) ids.push(at(k).id);
  needPhotos(ids, { ahead: V.playing ? Math.min(10 * MIN, 2 * every) : 0 });
}
onAddresses(() => { if (V.open) vDraw({ auto: true }); });

function calmLater() {
  const el = vEl();
  el.classList.remove('calm');
  clearTimeout(V.calmTimer);
  if (V.playing) V.calmTimer = setTimeout(() => el.classList.add('calm'), CALM_AFTER);
}

function schedule() {
  clearTimeout(V.timer);
  if (V.playing) V.timer = setTimeout(() => { V.i = (V.i + 1) % V.list.length; vDraw({ auto: true }); schedule(); }, S.state.settings.slideshow.interval * 1000);
}

// from: the thumbnail or tile that was tapped, which the viewer grows out of.
function openViewer(id, { list, play: start = false, from } = {}) {
  V.list = list || shown();
  if (!V.list.length) return;
  V.i = Math.max(0, V.list.findIndex((p) => p.id === id));
  V.playing = start;
  const el = vEl();
  // Opened again while it was still fading away: carry on from however faded it is.
  const back = el.classList.contains('closing');
  el.className = 'viewer on';
  el.innerHTML = '<div class="v-stage"></div><div class="v-ui"></div>';
  V.open = true;
  V.shown = null;
  V.failed = new Set();
  V.origin = originOf(from);
  vDraw();
  schedule();
  el.onpointerdown = calmLater;
  const stage = el.firstElementChild;
  stage.style.transformOrigin = V.origin;
  play(el, { opacity: back ? 1 : [0, 1] }, OPEN.fade);
  play(stage, { transform: ['scale(.92)', 'none'] }, OPEN.grow);
}

function closeViewer() {
  if (!V.open) return;
  clearTimeout(V.timer);
  clearTimeout(V.calmTimer);
  V.playing = false;
  V.open = false;
  const el = vEl();
  el.classList.remove('on');
  el.classList.add('closing');
  if (S.view === 'photos') draw();
  const stage = el.querySelector('.v-stage');
  const thumb = thumbOf(V.shown);
  stage.style.transformOrigin = thumb ? originOf(thumb) : V.origin;
  play(stage, { transform: 'scale(.94)' }, CLOSE);
  play(el, { opacity: 0 }, CLOSE).then((done) => {
    if (!done || V.open) return;
    el.className = 'viewer';
    el.innerHTML = '';
  });
}

// Slideshow order follows the settings: newest first, or a shuffle that shows favorites more often.
function slideshowList(base = shown()) {
  const { order, favMore } = S.state.settings.slideshow;
  if (order === 'newest') return base;
  const f = fav();
  const pool = favMore ? [...base, ...base.filter((p) => f.has(p.id))] : base.slice();
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.filter((p, i) => i === 0 || pool[i - 1].id !== p.id);
}

async function flag(id, kind, on) {
  const key = kind === 'photo' ? 'fav' : 'hidden';
  const before = S.state.flags[key];
  S.state.flags[key] = on ? [...new Set([...before, id])] : before.filter((x) => x !== id);
  try {
    S.state.flags = await api('photos/flag', { body: { id, kind, on } });
  } catch {
    S.state.flags[key] = before;
    toast('Couldn’t save that. Try again.');
  }
}

function hiddenSheet() {
  const body = () => {
    const now = S.state.photos.filter((p) => S.state.flags.hidden.includes(p.id));
    return now.length
      ? `<p class="c2">These never show on the frame. Tap one to show it again.</p><div class="sheet-chips">${now.map((p) => `<button class="sheet-th" data-sheet="unhide" data-id="${esc(p.id)}">${photoImg(p, 't')}</button>`).join('')}</div>`
      : '<p class="c2">Nothing is hidden. Tap Hide on a photo to keep it off the frame.</p>';
  };
  const box = sheet('Hidden from the frame', `<div id="hid">${body()}</div>`, {
    wide: true,
    onAct: async (name, t) => {
      if (name !== 'unhide') return;
      await flag(t.dataset.id, 'hidden', false);
      box.querySelector('#hid').innerHTML = body();
      fillPhotos(box);
    },
    onClose: () => { if (S.view === 'photos') draw(); },
  });
  fillPhotos(box);
}

export default {
  openViewer,
  render(el, { fresh }) {
    root = el;
    if (fresh) { P.filter = 'all'; P.group = 'month'; L.upto = 0; }
    draw();
    if (fresh) root.querySelector('.lib-scroll').scrollTop = 0;
  },
  tick(el) {
    const s = el.querySelector('.hdr .status');
    if (s) s.innerHTML = statusHtml();
  },
  leave() { closeViewer(); },
  // A slideshow keeps going; an open photo goes back to Home like everything else.
  keepAwake: () => V.playing && V.open,
  async act(name, t) {
    if (name === 'filter') { P.filter = t.dataset.v; return draw(); }
    if (name === 'group') { P.group = t.dataset.v; L.upto = 0; draw(); root.querySelector('.lib-scroll').scrollTop = 0; return markYear(); }
    if (name === 'year') {
      const lib = root.querySelector('.lib-scroll');
      const g = L.groups.find((x) => x.key.startsWith(t.dataset.y));
      if (g) grow(g.at + FIRST);
      const h = lib.querySelector(`.ph[data-year="${t.dataset.y}"]`);
      if (h) lib.scrollTop = h.offsetTop - lib.offsetTop - 28;
      return markYear();
    }
    if (name === 'open') return openViewer(t.dataset.id, { from: t });
    if (name === 'play') { const l = slideshowList(); return openViewer(l[0]?.id, { list: l, play: true }); }
    if (name === 'play-memory') { const m = onThisDay(); return m && openViewer(m.photos[0].id, { list: m.photos, play: true, from: t }); }
    if (name === 'ss') {
      const v = t.dataset.k === 'interval' ? Number(t.dataset.v) : t.dataset.v;
      return save('slideshow', { [t.dataset.k]: v });
    }
    if (name === 'ss-tog') return save('slideshow', { [t.dataset.k]: !S.state.settings.slideshow[t.dataset.k] });
    if (name === 'hidden') return hiddenSheet();

    // viewer
    const p = V.list[V.i];
    if (name === 'v-close') return closeViewer();
    if (name === 'v-prev' || name === 'v-next') { V.i = (V.i + (name === 'v-next' ? 1 : -1) + V.list.length) % V.list.length; vDraw(); return schedule(); }
    if (name === 'v-go') { V.i = +t.dataset.i; vDraw(); return schedule(); }
    if (name === 'v-play') { V.playing = !V.playing; vDraw(); return schedule(); }
    if (name === 'v-fav') { await flag(p.id, 'photo', !fav().has(p.id)); return vDraw(); }
    if (name === 'v-home') {
      if (pinned()?.id === p.id) { pin(null); toast('Home goes back to the slideshow'); }
      else { pin(p.id); toast('This photo stays on Home for the rest of today'); }
      backdropPhoto(homePhoto());
      return vDraw();
    }
    if (name === 'v-hide') {
      const id = p.id;
      await flag(id, 'hidden', true);
      V.list = V.list.filter((x) => x.id !== id);
      V.i = Math.min(V.i, V.list.length - 1);
      vDraw();
      toast('Hidden from the frame', { action: 'Undo', onAction: async () => { await flag(id, 'hidden', false); if (S.view === 'photos') draw(); } });
    }
  },
};
