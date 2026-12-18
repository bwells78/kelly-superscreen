// The wall display. Plain ES modules, no build step.
import { api, token, ICONS, esc } from './shared.js';

const $ = (s, el = document) => el.querySelector(s);
const MIN = 60000;
const IDLE_TO_PHOTOS = 3 * MIN;   // Today → photo slideshow after this long untouched
const IDLE_TO_TODAY = 1 * MIN;    // any other view → Today
const NIGHT = { from: 21.5, to: 6 }; // 9:30 PM – 6 AM

let S = null;           // last /api/state
let view = 'today';
let lastTouch = Date.now();
let jokeOpen = false;
let nightPeek = 0;

// ── time helpers ─────────────────────────────────────────
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const hm = (d) => { const h = d.getHours() % 12 || 12; return d.getMinutes() ? `${h}:${pad(d.getMinutes())}` : `${h}`; };
const clk = (d) => `${d.getHours() % 12 || 12}:${pad(d.getMinutes())}`;
const ampm = (d) => (d.getHours() < 12 ? 'AM' : 'PM');
// "10 – 11:30 AM", or "11:30 AM – 1 PM" when it crosses noon.
const timeRange = (e) => {
  const s = new Date(e.start), en = new Date(e.end);
  if (en - s < 60000) return `${hm(s)} ${ampm(s)}`;
  return ampm(s) === ampm(en) ? `${hm(s)} – ${hm(en)} ${ampm(en)}` : `${hm(s)} ${ampm(s)} – ${hm(en)} ${ampm(en)}`;
};
// Multi-day all-day events: "thru Sat" (the end date is exclusive in iCal).
const thru = (e) => {
  const last = addDays(new Date(`${e.end}T00:00:00`), -1);
  return dayKey(last) > e.start ? ` · thru ${DOW[last.getDay()].slice(0, 3)}` : '';
};
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function onDay(e, key) {
  if (e.allDay) return e.start <= key && key < e.end;
  const s = new Date(e.start), en = new Date(e.end);
  const k0 = new Date(`${key}T00:00:00`), k1 = addDays(k0, 1);
  return s < k1 && en > k0;
}
const person = (id) => S.people.find((p) => p.id === id) || S.people.find((p) => p.id === S.family) || S.people[0];
const colorVars = (p) => `--c:${p.color};--c-rgb:${p.rgb};--c-ink:${p.ink}`;
const daysUntil = (ymd) => Math.round((new Date(`${ymd}T00:00:00`) - new Date(`${dayKey(new Date())}T00:00:00`)) / 86400000);

// ── today ────────────────────────────────────────────────
function renderClock() {
  const now = new Date();
  const cd = (S?.countdowns || []).map((c) => {
    const n = daysUntil(c.date);
    return `<span class="countdown">${c.emoji} ${esc(c.label)} ${n === 0 ? 'is today!' : n === 1 ? 'tomorrow' : `in ${n} days`}</span>`;
  }).concat((S?.birthdays || []).filter((b) => b.in > 0).slice(0, 3).map((b) =>
    `<span class="countdown">🎂 ${esc(b.name)} ${b.in === 1 ? 'tomorrow' : `in ${b.in} days`}</span>`)).join(' · ');
  return `<div class="clock top">
    <div class="clock-time num">${clk(now)}<sup>${ampm(now)}</sup></div>
    <div><div class="clock-date"><b>${DOW[now.getDay()]}</b><span class="serif">${MON[now.getMonth()]} ${now.getDate()}</span></div>${cd}</div>
  </div>`;
}

function renderWeather() {
  const w = S.weather;
  if (!w) return `<div class="wx top"><div class="wx-advice">Weather is taking a nap.</div></div>`;
  return `<div class="wx top">
    <div class="wx-now">${ICONS[w.now.icon]}<span class="wx-temp num">${w.now.t}°</span></div>
    <div class="wx-meta"><b>${esc(w.now.text)}</b><span>H ${w.hi}° · L ${w.lo}° · feels ${w.now.feels}°</span></div>
    <div class="wx-advice">${esc(w.advice)}</div>
    <div class="wx-hours">${w.hours.map((h) => `<div class="wx-hour"><span class="lbl">${h.label}</span>${ICONS[h.icon]}<span class="num">${h.t}°</span><span class="pop">${h.pop >= 30 ? `${h.pop}%` : ''}</span></div>`).join('')}</div>
  </div>`;
}

function renderJoke() {
  const j = S.joke;
  if (!j) return `<div class="joke"></div>`;
  return `<button class="joke ${jokeOpen ? 'open' : ''}" data-act="joke">
    <div class="label"><span>Joke of the day</span></div>
    <div class="joke-q">${esc(j.setup)}</div>
    <div class="joke-a">${jokeOpen ? esc(j.punchline) : 'Tap for the answer'}</div>
    <div class="joke-emoji">${esc(j.emoji || '😄')}</div>
  </button>`;
}

function renderNext() {
  const now = new Date();
  const timed = S.events.filter((e) => !e.allDay);
  const cur = timed.find((e) => new Date(e.start) <= now && new Date(e.end) > now && dayKey(new Date(e.start)) === dayKey(now));
  const next = timed.find((e) => new Date(e.start) > now && dayKey(new Date(e.start)) === dayKey(now));
  const e = next || null;
  if (!e) {
    const tmrw = timed.find((x) => dayKey(new Date(x.start)) === dayKey(addDays(now, 1)));
    return `<div class="next next--calm">
      <div><div class="label">${cur ? `Now · ${esc(person(cur.lane).name)}` : 'The rest of today'}</div>
      <div class="next-title">${cur ? esc(cur.title) : 'Nothing else scheduled.'}</div>
      <div class="next-sub">${tmrw ? `Tomorrow starts with ${esc(tmrw.title)} at ${hm(new Date(tmrw.start))} ${ampm(new Date(tmrw.start))}` : 'Enjoy the quiet.'}</div></div>
    </div>`;
  }
  const p = person(e.lane);
  const mins = Math.round((new Date(e.start) - now) / MIN);
  const count = mins < 90 ? `<b class="num">${mins}</b><span>min</span>` : `<b class="num">${hm(new Date(e.start))}</b><span>${ampm(new Date(e.start))}</span>`;
  return `<button class="next" style="${colorVars(p)}" data-ev="${esc(e.id)}">
    <div style="min-width:0;text-align:left"><div class="label">Next up · ${esc(p.name)}${e.kind === 'work' ? ' · work' : ''}</div>
    <div class="next-title">${esc(e.title)}</div>
    <div class="next-sub">${timeRange(e)}${e.loc ? ` · ${esc(e.loc)}` : ''}</div></div>
    <div class="next-count">${count}</div>
  </button>`;
}

let remIdx = 0;
function renderNextRow() {
  const rs = S.notes?.reminders || [];
  const lead = isTodayDispatch(S.notes?.digest) ? renderDispatch() : renderNext();
  if (!rs.length) return lead;
  const r = rs[remIdx % rs.length];
  const p = S.people.find((x) => x.name.toLowerCase() === (r.who || '').toLowerCase());
  return `<div class="next-row">${lead}
    <div class="remind ${r.urgent ? 'urgent' : ''}" ${p ? `style="${colorVars(p)}"` : ''}>
      <div class="remind-head"><span>🔔 ${r.urgent ? 'Important' : 'Reminder'}${p ? ` · ${esc(p.name)}` : ''}</span>
        ${rs.length > 1 ? `<button class="remind-more" data-rem-next>${(remIdx % rs.length) + 1} of ${rs.length} ›</button>` : ''}</div>
      <div class="remind-title">${esc(r.title || r.body)}</div>
      ${r.title && r.body ? `<div class="remind-body">${esc(r.body)}</div>` : ''}
      <button class="remind-x" data-rem-dismiss="${r.id}" aria-label="Dismiss">✕</button>
    </div></div>`;
}

function evHtml(e, now) {
  const p = person(e.lane);
  if (e.allDay) return `<button class="ev ev--all" style="${colorVars(p)}" data-ev="${esc(e.id)}"><div class="ev-title">${esc(e.title)}${thru(e)}</div></button>`;
  const s = new Date(e.start), en = new Date(e.end);
  const cls = ['ev', e.kind === 'work' && 'ev--work', en <= now && 'ev--past', s <= now && en > now && 'ev--now'].filter(Boolean).join(' ');
  return `<button class="${cls}" style="${colorVars(p)}" data-ev="${esc(e.id)}"><div class="ev-time num">${timeRange(e)}</div><div class="ev-title">${esc(e.title)}</div></button>`;
}

// Today, one column per person. Family events show in every column; each person's work is
// folded into one line. The Week tab has everything else.
function todayColumn(p, evs, now) {
  const left = evs.filter((e) => e.allDay || new Date(e.end) > now);
  const rows = [];
  for (const e of left.filter((x) => x.allDay)) {
    rows.push(`<button class="c-row c-all" style="${colorVars(person(e.lane))}" data-ev="${esc(e.id)}">${esc(e.title)}${thru(e)}</button>`);
  }
  const timed = left.filter((e) => !e.allDay);
  const work = timed.filter((e) => e.kind === 'work' && e.lane === p.id);
  const rest = timed.filter((e) => !work.includes(e));
  const items = rest.map((e) => ({ at: +new Date(e.start), e }));
  if (work.length) items.push({ at: +new Date(work[0].start), work });
  items.sort((x, y) => x.at - y.at);
  const MAX = 5 - Math.min(2, rows.length);
  for (const it of items.slice(0, MAX)) {
    if (it.work) {
      const w = it.work, a = new Date(w[0].start), z = new Date(Math.max(...w.map((e) => +new Date(e.end))));
      const range = w.length === 1 ? timeRange(w[0]) : `${hm(a)}${ampm(a) === ampm(z) ? '' : ` ${ampm(a)}`} – ${hm(z)} ${ampm(z)}`;
      rows.push(`<button class="c-row c-work" data-go="week"><span class="c-time">${range}</span><span class="c-title">💼 ${w.length === 1 ? esc(w[0].title) : `${w.length} work events`}</span></button>`);
      continue;
    }
    const e = it.e, st = new Date(e.start), live = st <= now;
    const fam = e.lane !== p.id;
    rows.push(`<button class="c-row${live ? ' c-now' : ''}${fam ? ' c-fam' : ''}" style="${colorVars(person(e.lane))}" data-ev="${esc(e.id)}"><span class="c-time">${live ? 'Now' : `${hm(st)} ${ampm(st)}`}</span><span class="c-title">${esc(e.title)}</span></button>`);
  }
  if (items.length > MAX) rows.push(`<button class="c-more" data-go="week">+${items.length - MAX} more</button>`);
  const empty = p.kid ? 'Free to play!' : evs.length ? 'Done for the day.' : 'Free day.';
  return `<div class="c-col" style="${colorVars(p)}">
    <div class="c-head"><div class="avatar">${p.name[0]}</div><div class="c-name">${esc(p.name)}</div></div>
    ${rows.join('') || `<div class="c-empty">${empty}</div>`}
  </div>`;
}

function renderLanes() {
  const now = new Date();
  const key = dayKey(now);
  const today = S.events.filter((e) => onDay(e, key));
  const cols = S.people.filter((p) => p.id !== S.family).map((p) =>
    todayColumn(p, today.filter((e) => e.lane === p.id || e.lane === S.family), now)).join('');
  return `<div class="glance" style="--cols:${S.people.filter((p) => p.id !== S.family).length}">
    <div class="g-head"><div class="label">Today</div><button class="g-week" data-go="week">See the week ›</button></div>
    <div class="c-cols">${cols}</div>
  </div>`;
}

function renderList(list, title) {
  const items = S.items.filter((i) => i.list === list);
  const open = items.filter((i) => !i.done).length;
  const done = items.length - open;
  return `<div class="card card--${list}">
    <div class="card-head"><div class="label">${title}<span class="count">${open || ''}</span></div>
      <div class="card-acts">${done ? `<button class="clear-btn" data-clear="${list}">Clear ${done} ✓</button>` : ''}
      <button class="add-btn" data-add="${list}" aria-label="Add">${ICONS.plus}</button></div></div>
    <div class="items ${list === 'shopping' ? 'items--two' : ''}">${items.map((i) => `<button class="item ${i.done ? 'done' : ''}" data-item="${i.id}"><span class="check">${ICONS.check}</span><span class="item-t">${esc(i.text)}</span></button>`).join('')
      || `<div class="empty">${list === 'shopping' ? 'Nothing to buy.' : 'All done. Nice.'}</div>`}</div>
  </div>`;
}

// Biggest type that still fits the dispatch card.
function fitDispatch() {
  const card = document.querySelector('.dispatch');
  if (!card) return;
  const body = card.querySelector('.d-body');
  for (let fs = 36; fs >= 18; fs -= 1) {
    card.style.setProperty('--dfs', `${fs}px`);
    if (body.scrollHeight <= body.clientHeight + 1) break;
  }
}

function renderToday() {
  $('#view-today').innerHTML = `<div class="today">
    ${renderClock()}${renderWeather()}${renderJoke()}
    <div class="main">${renderNextRow()}${renderLanes()}</div>
    <div class="side">${renderList('shopping', 'Shopping')}${renderList('todo', 'To-do')}</div>
  </div>`;
  fitDispatch();
}

// ── the dispatch (a digest your AI assistant posts to /api/inbox), on the Today screen ──
const md = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
function dispatchParts(text) {
  const sentences = [], todos = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line || /:$/.test(line) || /^#/.test(line)) continue; // section headings aren't shown
    const bullet = line.match(/^[-*•]\s+(?:\[[ x]\]\s*)?(.*)/i);
    (bullet ? todos : sentences).push(bullet ? bullet[1] : line);
  }
  return { sentences, todos };
}
// Only today's dispatch (posted after 4 AM) shows; a stale one gives way to the Next Up card.
function isTodayDispatch(d) {
  if (!d) return false;
  const t = new Date(d.created_at), now = new Date();
  return dayKey(t) === dayKey(now) && t.getHours() >= 4;
}

function nextLine() {
  const now = new Date();
  const e = S.events.find((x) => !x.allDay && new Date(x.start) > now && dayKey(new Date(x.start)) === dayKey(now));
  if (!e) return '';
  const p = person(e.lane);
  const mins = Math.round((new Date(e.start) - now) / MIN);
  const when = mins < 90 ? `in ${mins} min` : `${hm(new Date(e.start))} ${ampm(new Date(e.start))}`;
  return `<button class="d-next" style="${colorVars(p)}" data-ev="${esc(e.id)}"><span class="d-dot"></span>Next: <b>${esc(e.title)}</b> · ${when}</button>`;
}

function renderDispatch() {
  const d = S.notes?.digest;
  const { sentences, todos } = dispatchParts(d.body);
  return `<div class="dispatch">
    <div class="d-head"><div class="d-title">${md(d.title || 'Today')}</div>${nextLine()}</div>
    <div class="d-body">
      ${sentences.length ? `<div class="d-text">${sentences.map((t) => `<p>${md(t)}</p>`).join('')}</div>` : ''}
      ${todos.length ? `<ul class="d-todos">${todos.slice(0, 6).map((t) => `<li>${md(t)}</li>`).join('')}</ul>` : ''}
    </div>
  </div>`;
}

// ── week ─────────────────────────────────────────────────
function renderWeek() {
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, i) => addDays(now, i));
  $('#view-week').innerHTML = `<div class="week">${days.map((d, i) => {
    const key = dayKey(d);
    const wx = S.weather?.days.find((x) => x.date === key);
    const evs = S.events.filter((e) => onDay(e, key)).sort((a, b) => (b.allDay - a.allDay) || (a.start < b.start ? -1 : 1));
    return `<div class="day ${i === 0 ? 'is-today' : ''}">
      <div class="day-head"><div><b>${i === 0 ? 'Today' : DOW[d.getDay()].slice(0, 3)}</b><span class="serif">${d.getDate()}</span></div>
      ${wx ? `<div class="day-wx">${ICONS[wx.icon]}<b class="num">${wx.hi}°</b> <span class="num">${wx.lo}°</span></div>` : ''}</div>
      <div class="day-list">${evs.slice(0, 11).map((e) => evHtml(e, i === 0 ? now : new Date(0))).join('') || '<div class="lane-empty">Open day.</div>'}
      ${evs.length > 11 ? `<div class="lane-more">+${evs.length - 11} more</div>` : ''}</div>
    </div>`;
  }).join('')}</div>`;
}

// ── photos ───────────────────────────────────────────────
let photoIdx = -1;
let photoTimer = null;
const isPortrait = (p) => p.h > p.w * 1.05;
const loadImg = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Smarter slideshow: a shuffled deck (no repeats until everything's shown), landscapes dealt twice
// as often, a nudge toward "on this day" photos, and portraits paired with a shot from the same outing.
let deck = [];
const shown = new Set();
function dealFirst(photos) {
  const now = new Date();
  const onThisDay = photos.filter((p) => {
    if (!p.taken || shown.has(p.url)) return false;
    const t = new Date(p.taken);
    return t.getFullYear() < now.getFullYear() && t.getMonth() === now.getMonth() && t.getDate() === now.getDate();
  });
  if (onThisDay.length && Math.random() < 0.35) return pick(onThisDay);
  if (!deck.length) {
    if (shown.size >= photos.length * 0.9) shown.clear();
    deck = photos.filter((p) => !shown.has(p.url)).flatMap((p) => (isPortrait(p) ? [p] : [p, p]));
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  }
  let p;
  do { p = deck.pop(); } while (p && shown.has(p.url) && deck.length);
  return p || pick(photos);
}
function partnerFor(first, photos) {
  const BURST = 90 * 1000, SAME_OUTING = 36 * 3600 * 1000;
  const cands = photos.filter((p) => isPortrait(p) && p !== first && !shown.has(p.url)
    && !(first.taken && p.taken && Math.abs(p.taken - first.taken) < BURST));
  if (!cands.length) return null;
  if (!first.taken) return pick(cands);
  const near = cands.filter((p) => p.taken && Math.abs(p.taken - first.taken) < SAME_OUTING);
  if (near.length) return pick(near);
  return cands.reduce((best, p) => (p.taken && Math.abs(p.taken - first.taken) < Math.abs((best.taken || 0) - first.taken) ? p : best));
}

async function showNextPhoto() {
  const el = $('#view-photos');
  const photos = S?.photos || [];
  if (!photos.length) {
    el.innerHTML = `<div class="photo-empty">Add photos to your shared Google Photos album and they’ll show up here.</div>`;
    return;
  }
  const first = dealFirst(photos);
  photoIdx = photos.indexOf(first);
  // Portraits go side by side in pairs so they fill the landscape screen; landscapes go solo.
  const partner = isPortrait(first) ? partnerFor(first, photos) : null;
  const shots = partner ? [first, partner].sort((a, b) => (a.taken || 0) - (b.taken || 0)) : [first];
  shots.forEach((p) => shown.add(p.url));
  const size = shots.length === 2 ? '=w960-h1080' : '=w1920-h1080';
  try { await Promise.all(shots.map((p) => loadImg(p.url + size))); } catch { return; }
  const div = document.createElement('div');
  div.className = `photo ${shots.length === 2 ? 'pair' : !isPortrait(first) && Math.abs(first.w / first.h - 16 / 9) < 0.35 ? 'fill' : ''}`;
  div.innerHTML = shots.length === 2
    ? shots.map((p) => `<img src="${p.url}${size}" alt="">`).join('')
    : `<div class="bg" style="background-image:url('${first.url}${size}')"></div><img src="${first.url}${size}" alt="">`;
  el.querySelector('.photo-empty')?.remove();
  el.prepend(div);
  requestAnimationFrame(() => requestAnimationFrame(() => div.classList.add('is-on')));
  const old = [...el.querySelectorAll('.photo')].slice(1);
  setTimeout(() => old.forEach((o) => o.remove()), 1800);
  renderPhotoHud(first);
}
function renderPhotoHud(p) {
  const el = $('#view-photos');
  el.querySelector('.photo-hud')?.remove();
  const now = new Date();
  const next = S.events.find((e) => !e.allDay && new Date(e.start) > now && dayKey(new Date(e.start)) === dayKey(now));
  let when = '';
  if (p?.taken) {
    const t = new Date(p.taken);
    const yrs = now.getFullYear() - t.getFullYear();
    when = yrs > 0 && t.getMonth() === now.getMonth() && t.getDate() === now.getDate() ? `${yrs} year${yrs > 1 ? 's' : ''} ago today` : `${MON[t.getMonth()]} ${t.getFullYear()}`;
  }
  const hud = document.createElement('div');
  hud.className = 'photo-hud';
  hud.innerHTML = `<div><div class="t num">${clk(now)}</div>
    <div class="serif">${next ? `Next: ${esc(next.title)} at ${hm(new Date(next.start))}` : `${DOW[now.getDay()]}, ${MON[now.getMonth()]} ${now.getDate()}`}</div></div>
    <div class="r">${S.weather ? `<b class="num">${S.weather.now.t}°</b>${esc(S.weather.now.text)}` : ''}${when ? `<div style="opacity:.75;font-size:22px;margin-top:8px">${when}</div>` : ''}</div>`;
  el.append(hud);
}

// ── night ────────────────────────────────────────────────
function isNight() {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  return h >= NIGHT.from || h < NIGHT.to;
}
function renderNight() {
  const el = $('#night');
  const on = isNight() && Date.now() > nightPeek;
  el.classList.toggle('is-on', on);
  if (!on) return;
  const now = new Date();
  const tmrwKey = dayKey(now.getHours() < 12 ? now : addDays(now, 1));
  const first = S?.events.find((e) => !e.allDay && dayKey(new Date(e.start)) === tmrwKey && new Date(e.start) > now);
  el.innerHTML = `<div class="t num">${clk(now)}</div>
    <div class="serif">${first ? `First up: ${esc(first.title)} at ${hm(new Date(first.start))} ${ampm(new Date(first.start))}` : `Goodnight, ${esc(S.household || 'everyone')}.`}</div>`;
}

// ── navigation + render ─────────────────────────────────
function go(v) {
  view = v;
  document.querySelectorAll('.view').forEach((el) => el.classList.toggle('is-on', el.id === `view-${v}`));
  document.querySelectorAll('.rail-btn[data-go]').forEach((b) => b.classList.toggle('is-on', b.dataset.go === v));
  clearInterval(photoTimer);
  if (v === 'photos') { showNextPhoto(); photoTimer = setInterval(showNextPhoto, 15000); }
  render();
}

function render() {
  if (!S) return;
  if (view === 'today') renderToday();
  if (view === 'week') renderWeek();

  if (view === 'photos' && (S.photos || []).length) renderPhotoHud(S.photos[photoIdx]);
  renderNight();
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('is-on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('is-on'), 2600);
}

// ── sheets ───────────────────────────────────────────────
function closeSheet() { $('#sheet').classList.remove('is-on'); $('#sheet').innerHTML = ''; }

function openAdd(list) {
  const sheet = $('#sheet');
  const usuals = list === 'shopping' ? S.usuals : (S.chores || []);
  sheet.innerHTML = `<div class="sheet-card">
    <h2>${list === 'shopping' ? 'Add to shopping' : 'Add a to-do'}</h2>
    <form class="sheet-row"><input id="addText" autocomplete="off" placeholder="${list === 'shopping' ? 'e.g. oat milk' : 'e.g. call the plumber'}"><button class="btn">Add</button><button type="button" class="btn btn--ghost" data-close>Done</button></form>
    <div class="label" style="margin-bottom:12px">Quick add</div>
    <div class="chips">${usuals.map((u) => `<button class="chip" data-chip="${esc(u)}">${esc(u)}</button>`).join('')}</div>
  </div>`;
  sheet.classList.add('is-on');
  const add = async (text) => {
    const res = await api('items', { method: 'POST', body: { list, text } });
    S.items = res.items;
    render();
  };
  sheet.querySelector('form').onsubmit = async (ev) => {
    ev.preventDefault();
    const input = $('#addText');
    if (!input.value.trim()) return;
    await add(input.value);
    toast(`Added ${input.value.trim()}`);
    input.value = '';
  };
  sheet.querySelectorAll('[data-chip]').forEach((b) => { b.onclick = async () => { b.classList.add('added'); await add(b.dataset.chip); }; });
  sheet.querySelector('[data-close]').onclick = closeSheet;
  sheet.onclick = (ev) => { if (ev.target === sheet) closeSheet(); };
}

function openEvent(id) {
  const e = S.events.find((x) => x.id === id);
  if (!e) return;
  const p = person(e.lane);
  const s = new Date(e.start);
  const when = e.allDay ? `All day${thru(e)}` : `${DOW[s.getDay()]} · ${timeRange(e)}`;
  const sheet = $('#sheet');
  sheet.innerHTML = `<div class="sheet-card sheet-ev" style="${colorVars(p)};border-top:10px solid var(--c)">
    <div class="label">${esc(p.name)}${e.kind === 'work' ? ' · work' : ''}</div>
    <h2>${esc(e.title)}</h2>
    <div class="meta">${when}${e.loc ? `<br>${esc(e.loc)}` : ''}</div>
    <div class="label" style="margin:26px 0 12px">Show in</div>
    <div class="chips lane-pick">${S.people.map((x) => `<button class="chip ${x.id === e.lane ? 'on' : ''}" style="${colorVars(x)}" data-lane="${x.id}">${esc(x.name)}</button>`).join('')}
      <button class="chip chip--auto" data-lane="auto">Auto</button></div>
  </div>`;
  sheet.classList.add('is-on');
  sheet.onclick = async (ev) => {
    const b = ev.target.closest('[data-lane]');
    if (!b) return closeSheet();
    sheet.querySelectorAll('[data-lane]').forEach((c) => c.classList.toggle('on', c === b));
    try {
      S = await api('lane', { method: 'POST', body: { uid: e.uid, lane: b.dataset.lane, title: e.title } });
      toast(b.dataset.lane === 'auto' ? 'Back to automatic' : `Moved to ${person(b.dataset.lane).name}`);
    } catch { toast('Couldn’t save that'); }
    closeSheet();
    render();
  };
}

// ── events ───────────────────────────────────────────────
document.addEventListener('pointerdown', () => {
  lastTouch = Date.now();
  if (S && Date.now() - lastState > 3 * MIN) loadState(); // someone walked up: catch up on anything missed
  if ($('#night').classList.contains('is-on')) { nightPeek = Date.now() + 2 * MIN; renderNight(); }
}, true);

document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button');
  if (!t) return;
  if (t.dataset.go) return go(t.dataset.go);
  if (t.dataset.remNext !== undefined) { remIdx++; return renderToday(); }
  if (t.dataset.remDismiss) {
    S.notes.reminders = S.notes.reminders.filter((r) => String(r.id) !== t.dataset.remDismiss);
    renderToday();
    try { S.notes = (await api('notes/dismiss', { method: 'POST', body: { id: Number(t.dataset.remDismiss) } })).notes; } catch {}
    return;
  }
  if (t.dataset.act === 'joke') {
    jokeOpen = !jokeOpen;
    renderToday();
    if (jokeOpen) { clearTimeout(renderJoke.t); renderJoke.t = setTimeout(() => { jokeOpen = false; if (view === 'today') renderToday(); }, 30000); }
    return;
  }
  if (t.dataset.add) return openAdd(t.dataset.add);
  if (t.dataset.ev) return openEvent(t.dataset.ev);
  if (t.dataset.item) {
    const item = S.items.find((i) => i.id === t.dataset.item);
    item.done = !item.done;
    t.classList.toggle('done', item.done);
    try { S.items = (await api('items/toggle', { method: 'POST', body: { id: item.id } })).items; } catch { toast('Couldn’t save that'); }
    setTimeout(() => view === 'today' && renderToday(), 500);
    return;
  }
  if (t.dataset.clear) {
    const list = t.dataset.clear;
    const n = S.items.filter((i) => i.list === list && i.done).length;
    S.items = S.items.filter((i) => !(i.list === list && i.done));
    renderToday();
    try { S.items = (await api('items/clear', { method: 'POST', body: { list } })).items; toast(`Cleared ${n}`); } catch { toast('Couldn’t clear'); }
    if (view === 'today') renderToday();
    return;
  }
  if (t.id === 'sync') {
    t.classList.add('spin');
    try { S = await api('refresh', { method: 'POST' }); render(); toast('Up to date'); } catch { toast('Couldn’t refresh'); }
    t.classList.remove('spin');
  }
});

document.getElementById('view-photos').addEventListener('click', () => go('today'));

// ── data loop ────────────────────────────────────────────
let lastState = 0;
async function loadState() {
  lastState = Date.now();
  try {
    const next = await api('state');
    // New deploy: reload with a fresh address so nothing stale survives.
    if (S && S.version !== next.version && next.version !== 'dev') { location.replace(`/?v=${encodeURIComponent(next.version.slice(-8))}`); return; }
    S = next;
    if (S.household) document.title = `Superscreen · ${S.household}`;
    const tag = document.getElementById('build'); if (tag) tag.textContent = String(S.version).slice(-5);
    render();
  } catch (err) {
    console.error(err);
    if (err.status === 401) $('#setup').hidden = false;
  }
}
async function checkVersion() {
  try {
    const { version } = await api('version');
    if (S && version !== S.version && version !== 'dev') location.replace(`/?v=${encodeURIComponent(version.slice(-8))}`);
  } catch {}
}
async function loadItems() {
  if (!S || $('#sheet').classList.contains('is-on')) return;
  try {
    const { items } = await api('items');
    if (JSON.stringify(items) !== JSON.stringify(S.items)) { S.items = items; if (view === 'today') renderToday(); }
  } catch {}
}

function tick() {
  const idle = Date.now() - lastTouch;
  if (view === 'today' && idle > IDLE_TO_PHOTOS && (S?.photos || []).length && !isNight()) go('photos');
  else if (view === 'week' && idle > IDLE_TO_TODAY) go('today');
  else if ($('#sheet').classList.contains('is-on') && idle > IDLE_TO_TODAY) closeSheet();
  else render();
}

if (!token()) $('#setup').hidden = false;
else {
  await loadState();
  window.FRAME_READY = true;
  // Neon (the database) sleeps after 5 quiet minutes and its free plan counts awake time, so the full
  // refresh runs every 15 minutes by day and hourly at night. List and deploy checks are cheap.
  setInterval(() => { if (Date.now() - lastState > (isNight() ? 60 : 15) * MIN) loadState(); }, MIN);
  // Todoist-backed lists are checked every 30 seconds (it doesn't wake the database). Database-backed
  // lists ride along with the full refresh, and the screen catches up whenever someone touches it.
  setInterval(() => { if (!isNight() && S?.listsLive) loadItems(); }, 30000);
  setInterval(checkVersion, 2 * MIN);
  setInterval(tick, 20000);
}
