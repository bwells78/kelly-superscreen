// Home on the phone: the day at a glance. Each card opens the view it belongs to.
import { M, register, photoImg } from './core.js';
import { dayOf, dayRows } from './days.js';
import { icon, wxIcon } from '../icons.js';
import { noteHtml } from '../note.js';
import { esc, wall, addDays, dowOf, ymdParts, longDate, dowShortDate, evStart, timeShort, DOW, DOW3, MONTHS } from '../util.js';

// "The Kellys" with a small italic "The", as on the screen.
function wordmark(name) {
  const m = /^(the)\s+(.+)$/i.exec(name.trim());
  return m ? `<span class="the">${esc(m[1])}</span>${esc(m[2])}` : esc(name);
}

// A photo for this visit: a favourite if there are any, and the same one until the page is opened again.
let photoId = '';
function photo() {
  const hidden = new Set(M.state.flags.hidden);
  const shown = M.state.photos.filter((p) => !hidden.has(p.id));
  let p = shown.find((x) => x.id === photoId);
  if (!p && shown.length) {
    const fav = new Set(M.state.flags.fav);
    const pool = shown.some((x) => fav.has(x.id)) ? shown.filter((x) => fav.has(x.id)) : shown;
    p = pool[Math.floor(Math.random() * pool.length)];
    photoId = p.id;
  }
  if (!p) return '';
  const d = p.d ? wall(p.d) : '';
  return `<a class="tile m-photo" data-go="photos" data-arg="${esc(p.id)}">${photoImg(p, 'u', 'class="cover"')}${d && M.state.settings.slideshow.showDate ? `<span class="m-photo-cap">${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}</span>` : ''}</a>`;
}

function weather() {
  const w = M.state.weather;
  if (!w) return '';
  return `<a class="panel m-now" data-go="weather">${wxIcon(w.now.icon)}<span class="m-temp tn">${w.now.t}°</span>
    <span class="sub"><span class="w6">${esc(w.now.text)}</span><span class="t1 c2 tn">H ${w.hi}° · L ${w.lo}° · Feels ${w.now.feels}°</span></span>${icon('cr')}
    ${w.advice ? `<span class="m-now-tip t1 c2">${esc(w.advice)}</span>` : ''}</a>`;
}

const today = () => `<a class="panel" data-go="calendar"><div class="ph ph--list"><span class="h3">Today</span><span class="ph-end"><span class="t1 c3 go">${dowShortDate(M.state.today)}${icon('cr')}</span></span></div>
  ${dayRows(M.state.today, { now: wall(), empty: 'Nothing on the calendar today' })}</a>`;

function note() {
  const html = noteHtml(M.state.note);
  return `<a class="panel" data-go="notes"><div class="ph ph--list"><span class="h3">Notes</span><span class="ph-end ph-c"><span class="btn btn--soft btn--xs">${icon('pencil')}Edit</span></span></div>
    ${html ? `<div class="nt nt-view m-note-peek">${html}</div>` : '<p class="c3">Nothing written yet. Tap to leave a note for the family.</p>'}</a>`;
}

function verse() {
  const v = M.state.verse;
  return `<a class="panel" data-go="verses"><div class="ph ph--list"><span class="eyebrow">Verse of the day</span><span class="ph-end"><span class="w6 go">${esc(v.ref)}${icon('cr')}</span></span></div>
    <p class="verse m-verse">“${esc(v.text)}”</p></a>`;
}

function comingUp() {
  const list = M.state.countdowns.slice(0, 4);
  if (!list.length) return '';
  return `<section class="panel m-up">${list.map((c, i) => {
    const when = c.in === 0 ? dowShortDate(c.date) : c.in <= 6 ? (c.in === 1 ? 'Tomorrow' : DOW[dowOf(c.date)]) : dowShortDate(c.date);
    const n = c.in === 0 ? '<span class="m-up-n ca">Today</span>' : `<span class="m-up-n tn${i === 0 ? ' ca' : ''}">${c.in}<small>${c.in === 1 ? 'day' : 'days'}</small></span>`;
    return `<div>${n}<span class="w6 ell">${esc(c.label)}</span><span class="t1 c3">${when}</span></div>`;
  }).join('')}</section>`;
}

// The six days after today, each with its forecast.
function week() {
  const wx = new Map((M.state.weather?.days || []).map((d) => [d.date, d]));
  const days = Array.from({ length: 6 }, (_, i) => addDays(M.state.today, i + 1));
  return `<a class="panel" data-go="calendar"><div class="ph ph--list"><span class="h3">This week</span><span class="ph-end"><span class="t1 c3 go">${longDate(days[0]).replace(/^(\w{3})\w*/, '$1')} – ${ymdParts(days[5]).d}${icon('cr')}</span></span></div>
    ${days.map((ymd) => {
      const d = dayOf(ymd), w = wx.get(ymd);
      const lines = [...d.marks.map((m) => `<span class="w6 ca ell">${esc(m)}</span>`),
        ...d.all.filter((e) => e.start === ymd).map((e) => `<span class="ell">${esc(e.title)} <span class="c3">· all day</span></span>`),
        ...d.timed.map((e) => `<span class="ell"><span class="c3 tn">${timeShort(evStart(e))}</span> ${esc(e.title)}</span>`)];
      return `<div class="m-day"><span class="m-day-d"><span class="w6 tn">${ymdParts(ymd).d}</span><span class="eyebrow">${DOW3[dowOf(ymd)]}</span></span>
        <span class="m-day-l t1">${lines.join('') || '<span class="c4">Nothing planned</span>'}</span>
        ${w ? `<span class="m-day-w t1 tn">${wxIcon(w.icon)}<span class="w6">${w.hi}°</span><span class="c3">${w.lo}°</span></span>` : ''}</div>`;
    }).join('')}</a>`;
}

register('home', {
  html() {
    const s = M.state;
    return `<header class="top m-top"><div class="m-top-t"><span class="m-mark">${wordmark(s.settings.general.name)}</span></div>
      <a class="btn btn--soft btn--icon btn--sm" data-go="settings" aria-label="Settings">${icon('settings')}</a></header>
      ${verse()}${today()}${weather()}${note()}${photo()}${comingUp()}${week()}`;
  },
  mounted(el) {
    const peek = el.querySelector('.m-note-peek');
    if (peek) peek.classList.toggle('more', peek.scrollHeight > peek.clientHeight + 1);
  },
});
