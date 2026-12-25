// Home: clock and weather, the photo, today's verse, what's coming up, this week, the household note and the next
// 12 hours.
import { S, save, toast } from '../core.js';
import { icon, wxIcon } from '../icons.js';
import { play, decoded, overlay, motionLevel, EASE } from '../motion.js';
import { noteHtml } from '../note.js';
import { openNotepad, closeNotepad, notepadRedrawn } from '../notepad.js';
import { homePhoto, nextSwitchIn, canStep, stepPhoto } from '../slideshow.js';
import { backdropPhoto } from '../backdrop.js';
import { holidayOn } from '../holidays.js';
import photos from './photos.js';
import {
  esc, wall, clock, timeShort, tcol, hourLabel, longDate, shortDate, dowShortDate, addDays, dowOf,
  DOW, DOW3, MONTHS, MON3, ymdParts, eventsOn, evStart, evEnd, minutesBetween, curve, wallMs,
} from '../util.js';

let root;
let photoTimer = null;
let photoHtml = '';

// The household name with a small, raised "The": "The Kellys".
export function wordmark(name) {
  const m = /^(the)\s+(.+)$/i.exec(name.trim());
  return m ? `<span class="the">${esc(m[1])}</span>${esc(m[2])}` : esc(name);
}

// ── header ─────────────────────────────────────────────────────────────────
function header() {
  const now = wall();
  const c = clock(now);
  const w = S.state.weather;
  const unit = (t) => `${t}°`;
  const wx = w ? `<a class="h-wx" data-go="weather">${wxIcon(w.now.icon)}<span class="fig cap tn">${unit(w.now.t)}</span>
      <span class="lock"><span class="cap t3 w6">${esc(w.now.text)}</span><span class="cap t2 w5 c2 tn">H ${unit(w.hi)} · L ${unit(w.lo)} · Feels ${unit(w.now.feels)}</span></span>
      <span class="lock sun t2 w5 tn"><span class="cap">${icon('sunrise')}${timeFull(w.sunrise)}</span><span class="cap">${icon('sunset')}${timeFull(w.sunset)}</span></span></a>`
    : '<a class="h-wx" data-go="weather"></a>';
  return `<div class="h-time"><span class="mark">${wordmark(S.state.settings.general.name)}</span>
      <a class="h-clock" data-go="calendar"><span class="fig cap tn">${c.t}${c.ap ? `<small>${c.ap}</small>` : ''}</span>
      <span class="lock"><span class="cap t3 w6">${DOW[dowOf(now)]}</span><span class="cap t2 w5 c2">${longDate(now)}</span></span></a></div>
    ${wx}
    <div class="h-tools"><button class="btn btn--icon" data-act="mode" aria-label="Light, Auto or Dark">${icon('mode')}</button></div>`;
}
const timeFull = (w) => { const c = clock(w); return c.ap ? `${c.t} ${c.ap}` : c.t; };

// ── left column ────────────────────────────────────────────────────────────
// The photo tile is in two parts: the picture with its date, which changes with the photo, and the buttons over its
// corner (back and on through the rotation, and open), which stay as they are so a finger is never on a button that
// is being replaced.
function photoPic() {
  const p = homePhoto();
  if (!p) {
    const src = S.state.sources.photos;
    const say = src.set && src.loading ? 'Loading photos from your shared album' : src.set && !src.ok ? 'Couldn’t load the photos. Settings says why.' : 'Photos from your shared album show here';
    return `<span class="photo-none">${icon('image')}<span class="t2 w5">${say}</span></span>`;
  }
  const when = p.d && S.state.settings.slideshow.showDate ? (() => { const d = wall(p.d); return `${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`; })() : '';
  return `<img class="cover" src="${esc(p.u)}" alt="" style="object-position:50% 42%">${when ? `<span class="photo-cap">${when}</span>` : ''}`;
}
function photoTools() {
  if (!homePhoto()) return '';
  const step = canStep() ? `<span class="photo-step"><span data-act="step-photo" data-by="-1" role="button" aria-label="Previous photo">${icon('cl')}</span><span data-act="step-photo" data-by="1" role="button" aria-label="Next photo">${icon('cr')}</span></span>` : '';
  return `${step}<span class="photo-open" data-act="open-photo" role="button" aria-label="Open photo">${icon('expand')}</span>`;
}
const photoTile = (pic) => `<a class="tile photo" data-go="photos"><span class="photo-pic">${pic}</span><span class="photo-tools">${photoTools()}</span></a>`;

function verse() {
  const v = S.state.verse;
  return `<a class="panel vs" data-go="verses"><div class="ph ph--list"><span class="eyebrow">Verse of the day</span><span class="ph-end"><span class="t2 w6 go">${esc(v.ref)}${icon('cr')}</span></span></div>
    <p class="verse">“${esc(v.text)}”</p></a>`;
}

function comingUp() {
  const today = S.state.today;
  const list = S.state.countdowns.slice(0, 4);
  if (!list.length) return '<a class="panel up" data-go="calendar"></a>';
  return `<a class="panel up" data-go="calendar">${list.map((c, i) => {
    const when = c.in <= 6 ? (c.in === 0 ? 'Today' : c.in === 1 ? 'Tomorrow' : DOW[dowOf(c.date)]) : dowShortDate(c.date);
    const n = c.in === 0 ? '<span class="t5 w6 ca">Today</span>' : `<span class="t5 w6 tn${i === 0 ? ' ca' : ''}">${c.in}</span><small>${c.in === 1 ? 'day' : 'days'}</small>`;
    return `<div><span class="up-n">${n}</span><span class="t2 w6 ell">${esc(c.label)}</span><span class="t1 c3">${c.in === 0 ? esc(dowShortDate(today)) : when}</span></div>`;
  }).join('')}</a>`;
}

// ── this week ───────────────────────────────────────────────────────────────
// Which day labels an all-day event that runs several days: "through Thursday" or "through Jan 4".
function through(e, from) {
  const last = addDays(e.end, -1);
  if (last <= from) return '';
  return addDays(from, 6) >= last ? DOW[dowOf(last)] : shortDate(last);
}

function dayLines(ymd, today) {
  const { all, timed } = eventsOn(S.state.events, ymd);
  const lines = [];
  const hol = holidayOn(ymd);
  if (hol) lines.push(`<div class="dl all hol">${esc(hol)}</div>`);
  for (const e of all) {
    if (e.start < ymd && ymd !== today) continue; // multi-day events show on their first day (and on Today)
    const thru = through(e, ymd);
    if (ymd === today) lines.push(`<div class="dl all hol">${esc(e.title)}</div>`);
    else lines.push(`<div class="dl all">${esc(e.title)} <span class="tm">· all day${thru ? `, through ${thru}` : ''}</span></div>`);
  }
  return { lines, timed };
}

function todayWell() {
  const today = S.state.today;
  const now = wall();
  const { lines, timed } = dayLines(today, today);
  const past = timed.filter((e) => evEnd(e) <= now);
  const live = timed.filter((e) => evStart(e) <= now && evEnd(e) > now);
  const next = timed.filter((e) => evStart(e) > now);
  let html = lines.join('');
  if (past.length) html += `<div class="dl early"><span>Earlier</span><span class="ell">${past.map((e) => esc(e.title)).join(' · ')}</span></div>`;
  const rows = [];
  for (const e of live) rows.push(`<div class="ev"><span class="ca tn">${tcol('<span class="w6 now">Now</span>')}</span><span class="w6">${esc(e.title)}</span><span class="t1 c3 tn">until ${timeShort(evEnd(e))}</span></div>`);
  next.forEach((e, i) => {
    const mins = minutesBetween(now, evStart(e));
    const soon = i === 0 && mins <= 90;
    const endsToday = evEnd(e).slice(0, 10) === today;
    const tail = soon ? `<span class="t1 w6 ca tn">in ${mins < 60 ? `${mins} min` : `1 hr${mins > 60 ? ` ${mins - 60} min` : ''}`}</span>`
      : `<span class="t1 c3 tn">${endsToday ? `to ${timeShort(evEnd(e))}` : ''}</span>`;
    rows.push(`<div class="ev"><span class="c2 tn">${tcol(timeShort(evStart(e)))}</span><span class="w5">${esc(e.title)}</span>${tail}</div>`);
  });
  if (!rows.length) rows.push(`<div class="ev"><span></span><span class="c3">${timed.length ? 'Nothing else today' : 'Nothing on the calendar today'}</span><span></span></div>`);
  const { d } = ymdParts(today);
  return { head: `<div class="td-d"><div class="day-n"><span class="t3 w6 tn">${d}</span><span class="eyebrow">${DOW3[dowOf(today)]}</span></div><span class="eyebrow ca">Today</span></div>`, html, rows };
}

function dayRow(ymd, { cut = 0 } = {}) {
  const { lines, timed } = dayLines(ymd, S.state.today);
  const items = [...lines, ...timed.map((e) => `<div class="dl"><span class="tm tn">${tcol(timeShort(evStart(e)))}</span><span>${esc(e.title)}</span></div>`)];
  const shown = cut ? items.slice(0, items.length - cut - 1) : items;
  if (cut) shown.push(`<div class="dl more"><span></span><span>+${cut + 1} more</span></div>`);
  const f = S.state.weather?.days?.find((x) => x.date === ymd);
  const wx = f ? `<span>${wxIcon(f.icon)}<b class="w6">${f.hi}°</b><span class="c3">${f.lo}°</span></span>${f.pop >= 30 ? `<span class="w5 cr">${f.pop}% rain</span>` : ''}` : '';
  return `<div class="day"><div class="day-n"><span class="t3 w6 tn">${ymdParts(ymd).d}</span><span class="eyebrow">${DOW3[dowOf(ymd)]}</span></div>
    <div>${shown.join('')}</div><div class="day-wx tn">${wx}</div></div>`;
}

function weekRange(from) {
  const to = addDays(from, 6);
  const a = ymdParts(from), b = ymdParts(to);
  return a.m === b.m ? `${MON3[a.m - 1]} ${a.d} – ${b.d}` : `${MON3[a.m - 1]} ${a.d} – ${MON3[b.m - 1]} ${b.d}`;
}

function renderWeek(el) {
  const today = S.state.today;
  const t = todayWell();
  const wk = el.querySelector('.wk');
  wk.innerHTML = `<div class="ph"><a class="h3 go" data-go="calendar">This week${icon('cr')}</a><span class="ph-end t2 c3 tn">${weekRange(today)}</span></div>
    <div class="well td">${t.head}<div class="td-x">${t.html}${t.rows.join('')}</div></div><div class="days"></div>`;
  const days = wk.querySelector('.days');
  const cuts = {};
  const draw = () => { days.innerHTML = [1, 2, 3, 4, 5, 6].map((i) => dayRow(addDays(today, i), { cut: cuts[i] || 0 })).join(''); };
  draw();
  // Too much to fit: fold the busiest day's last lines into "+N more", one line at a time.
  for (let guard = 0; guard < 40 && days.scrollHeight > days.clientHeight + 1; guard++) {
    let best = 0, most = 2;
    for (let i = 1; i <= 6; i++) {
      const n = days.children[i - 1].children[1].children.length;
      if (n > most) { most = n; best = i; }
    }
    if (!best) {
      // Every day is down to two lines; shorten today's list instead.
      const rows = wk.querySelectorAll('.td-x .ev');
      if (rows.length <= 2) break;
      const extra = wk.querySelector('.td-x .dl.more') || wk.querySelector('.td-x').appendChild(Object.assign(document.createElement('div'), { className: 'dl more' }));
      rows[rows.length - 1].remove();
      extra.dataset.n = String(+(extra.dataset.n || 0) + 1);
      extra.innerHTML = `<span></span><span>+${extra.dataset.n} more today</span>`;
      continue;
    }
    cuts[best] = (cuts[best] || 0) + 1;
    draw();
  }
}

// ── right column ─────────────────────────────────────────────────────────────
// The household note (see note.js), as it was last saved. Tapping the panel or its Edit button opens the editor,
// which grows out of the panel (notepad.js).
function notes() {
  const html = noteHtml(S.state.note);
  return `<div class="ph"><span class="h3">Notes</span><span class="ph-end ph-c"><button class="btn btn--soft btn--xs" data-act="edit-note">${icon('pencil')}Edit</button></span></div>
    ${html ? `<div class="nt nt-view">${html}</div>` : `<div class="nt-none">${icon('pencil')}<span class="w5">Nothing written yet</span><span class="t1">Tap to leave a note for the family</span></div>`}`;
}
// The note fades out at the bottom of the panel when there's more of it than fits.
function fitNote(panel) {
  const view = panel?.querySelector('.nt-view');
  if (view) view.classList.toggle('more', view.scrollHeight > view.clientHeight + 1);
}
const notesPanel = () => (S.view === 'home' && root?.isConnected ? root.querySelector('.body .notes') : null);
function redrawNotes() {
  const panel = notesPanel();
  if (!panel) return null;
  panel.innerHTML = notes();
  fitNote(panel);
  return panel;
}

// Now, then every three hours: the first mark at least 45 minutes away.
function nextHours() {
  const w = S.state.weather;
  if (!w) return '<div class="ph ph--list"><span class="h3">Next 12 hours</span></div><p>Weather isn’t available right now.</p>';
  const now = wall();
  const byTime = Object.fromEntries(w.hourly.map((h) => [h.time.slice(0, 13), h]));
  const pts = [{ ...w.hourly[0], t: w.now.t, icon: w.now.icon, label: 'Now' }];
  let t = wallMs(now) + 45 * 60000;
  const first = new Date(t);
  first.setUTCMinutes(0, 0, 0);
  if (first.getTime() < t) first.setUTCHours(first.getUTCHours() + 1);
  while (first.getUTCHours() % 3) first.setUTCHours(first.getUTCHours() + 1);
  for (let k = 0; k < 4; k++) {
    const key = new Date(first.getTime() + k * 3 * 3600000).toISOString().slice(0, 13);
    const h = byTime[key];
    if (h) pts.push({ ...h, label: hourLabel(`${key}:00`) });
  }
  const temps = pts.map((p) => p.t), hi = Math.max(...temps), lo = Math.min(...temps), span = Math.max(hi - lo, 6);
  const X = (i) => 33.6 + i * 67.2, Y = (v) => 52 + (hi - v) / span * 84;
  const P = pts.map((p, i) => [X(i), Y(p.t)]);
  const d = curve(P);
  let s = '<defs><linearGradient id="hf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent);stop-opacity:.16"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></linearGradient></defs>' +
    `<path d="${d}V180H${P[0][0]}Z" fill="url(#hf)"/><path d="${d}" fill="none" style="stroke:var(--accent)" stroke-width="3" stroke-linecap="round"/>`;
  pts.forEach((p, i) => {
    const y = Y(p.t);
    s += `<text x="${X(i)}" y="${(y - 16).toFixed(1)}">${p.t}°</text>` + (i
      ? `<circle cx="${X(i)}" cy="${y.toFixed(1)}" r="3.5" style="fill:var(--paper);stroke:var(--accent)" stroke-width="2.5"/>`
      : `<circle cx="${X(i)}" cy="${y.toFixed(1)}" r="6.5" style="fill:var(--accent);stroke:var(--paper)" stroke-width="3"/>`);
  });
  return `<div class="ph ph--list"><span class="h3 go">Next 12 hours${icon('cr')}</span></div><p>${esc(w.advice)}</p>
    <svg class="curve" viewBox="0 0 336 180">${s}</svg>
    <div class="hrs-g tn">${pts.map((p) => wxIcon(p.icon)).join('')}${pts.map((p) => `<b>${p.pop >= 10 ? `${p.pop}%` : ''}</b>`).join('')}${pts.map((p, i) => `<span${i ? '' : ' class="ca" style="font-weight:600"'}>${p.label}</span>`).join('')}</div>`;
}

// The verse steps down the type scale (30, 24, 20) until it fits its panel.
function fitVerse(el) {
  const p = el.querySelector('.vs p');
  const room = el.querySelector('.vs').clientHeight - 24 - 40 - 24;
  for (const cls of ['fit-1', 'fit-2']) {
    if (p.scrollHeight <= room) return;
    p.className = `verse ${cls}`;
  }
}

// The slideshow: the next photo fades in over the one showing. It does so in a box laid over the tile, outside
// .body, and once it has faded in the tile underneath is changed to match and the box is taken away.
// Taps on the arrows can ask for photos faster than they fade. A box that is already showing is left to finish,
// and the next one fades in on top of it, so the picture never jumps back to an earlier photo; a box whose photo
// hasn't loaded yet has shown nothing, and is dropped for the newer one. The last photo asked for always ends on top.
const PHOTO = { duration: 0.4, ease: EASE.fade };

function nextPhoto() {
  const tile = root.querySelector('.body .photo');
  const pic = photoPic();
  if (!tile || pic === photoHtml) return;
  photoHtml = pic;
  for (const fx of root.querySelectorAll('.fx-fade.wait')) fx.remove();
  if (motionLevel() === 'off') {
    for (const fx of root.querySelectorAll('.fx-fade')) fx.remove();
    tile.querySelector('.photo-pic').innerHTML = pic;
    backdropPhoto(homePhoto());
    return;
  }
  const fx = overlay(root, tile, 'fx-fade wait');
  fx.innerHTML = photoTile(pic);
  const img = fx.querySelector('img');
  (img ? decoded(img) : Promise.resolve()).then(() => {
    if (!fx.isConnected) return;
    fx.classList.remove('wait');
    backdropPhoto(homePhoto());
    play(fx, { opacity: [0, 1] }, PHOTO).then(async (done) => {
      if (!done || !fx.isConnected) return;
      const under = root.querySelector('.body .photo .photo-pic');
      under.innerHTML = pic;
      if (under.firstElementChild?.tagName === 'IMG') await decoded(under.firstElementChild, 500);
      setTimeout(() => {
        // This box and any still under it (each has been covered since this one finished).
        for (const box of root.querySelectorAll('.fx-fade')) {
          box.remove();
          if (box === fx) break;
        }
      }, 50);
    });
  });
}

function schedulePhoto() {
  clearTimeout(photoTimer);
  photoTimer = setTimeout(() => {
    if (S.view !== 'home' || !root?.isConnected) return;
    nextPhoto();
    schedulePhoto();
  }, nextSwitchIn());
}

export default {
  render(el) {
    root = el;
    photoHtml = photoPic();
    backdropPhoto(homePhoto());
    el.innerHTML = `<header class="hdr">${header()}</header>
      <main class="body">
        <section class="stack">${photoTile(photoHtml)}${verse()}${comingUp()}</section>
        <section class="panel wk"></section>
        <section class="stack"><div class="panel notes np-face" data-act="edit-note">${notes()}</div><a class="panel hrs" data-go="weather">${nextHours()}</a></section>
      </main>`;
    renderWeek(el);
    fitVerse(el);
    fitNote(el.querySelector('.notes'));
    notepadRedrawn();
    schedulePhoto();
  },
  tick(el) {
    el.querySelector('.hdr').innerHTML = header();
    renderWeek(el);
    el.querySelector('.hrs').innerHTML = nextHours();
  },
  // A photo that was on its way in when Home was left is still Home's photo, so the backdrop goes on to it.
  leave() {
    clearTimeout(photoTimer);
    closeNotepad();
    if (S.state) backdropPhoto(homePhoto());
  },

  async act(name, t) {
    if (name === 'edit-note') openNotepad({ panel: notesPanel, redraw: redrawNotes });
    else if (name === 'mode') {
      const order = ['light', 'auto', 'dark'];
      const cur = S.state.settings.appearance.mode;
      const next = order[(order.indexOf(cur) + 1) % 3];
      save('appearance', { mode: next });
      toast(next === 'auto' ? 'Auto: light by day, dark after sunset' : next === 'dark' ? 'Dark' : 'Light');
    } else if (name === 'open-photo') {
      const p = homePhoto();
      if (p) photos.openViewer(p.id, { from: t.closest('.photo') });
    } else if (name === 'step-photo') {
      stepPhoto(+t.dataset.by);
      nextPhoto();
      schedulePhoto();
    }
  },
};
