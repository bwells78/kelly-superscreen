// Calendar: month and week (as mocked), plus day and agenda built from the same pieces.
// The side panel shows the chosen day and the one after it; "Jump to" picks any month.
import { S, statusHtml, redraw } from '../core.js';
import { icon, wxIcon } from '../icons.js';
import { holidayOn } from '../holidays.js';
import {
  api, esc, wall, DOW, DOW3, MONTHS, MON3, ymdParts, dowOf, addDays, daysBetween, monthStart, addMonths,
  evStart, evEnd, minutesBetween, timeShort, tcol, timeTerse, longDate,
} from '../util.js';

const MODES = [['month', 'Month'], ['week', 'Week'], ['day', 'Day'], ['agenda', 'Agenda']];
const HOUR_PX = 58;
const HOURS = 14;
const AGENDA_DAYS = 14;
const C = { mode: 'month', anchor: null, sel: null, year: null };
const ranges = new Map(); // "from|to" → { events, at }
let pending = '';

// ── events ──────────────────────────────────────────────────────────────────
// /api/state carries yesterday to two weeks out; anything else is fetched once and kept for 10 minutes.
function eventsFor(from, to) {
  const st = S.state;
  if (from >= addDays(st.today, -1) && to <= addDays(st.today, 15)) return st.events;
  const key = `${from}|${to}`;
  const hit = ranges.get(key);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.events;
  if (pending !== key) {
    pending = key;
    api(`calendar?from=${from}&to=${to}`).then((r) => {
      ranges.set(key, { events: r.events, at: Date.now() });
      if (pending === key) pending = '';
      if (S.view === 'calendar') draw();
    }).catch(() => { if (pending === key) pending = ''; });
  }
  return hit?.events || st.events;
}

const firstDay = (e) => evStart(e).slice(0, 10);
// The last day an event touches (all-day ends are exclusive; a timed event ending at midnight doesn't touch the next day).
const lastDay = (e) => {
  const end = evEnd(e);
  return end.endsWith('T00:00') && end.slice(0, 10) > firstDay(e) ? addDays(end, -1) : end.slice(0, 10);
};
const spans = (e) => lastDay(e) > firstDay(e);
const short = (title) => title.split(' · ')[0];
const byStart = (a, b) => (evStart(a) < evStart(b) ? -1 : evStart(a) > evStart(b) ? 1 : 0);

// Everything on one day, in the order the panels list it.
function dayEvents(events, ymd) {
  const all = [], timed = [], long = [];
  for (const e of events) {
    if (firstDay(e) > ymd || lastDay(e) < ymd) continue;
    if (spans(e)) long.push(e);
    else if (e.allDay) all.push(e);
    else timed.push(e);
  }
  timed.sort(byStart);
  return { all, timed, long };
}

// Lowest free row for each event that runs across several days.
function slots(list, from, to) {
  const rows = [];
  const placed = [];
  for (const e of [...list].sort((a, b) => byStart(a, b) || (lastDay(b) > lastDay(a) ? 1 : -1))) {
    const a = firstDay(e) < from ? from : firstDay(e);
    const z = lastDay(e) > to ? to : lastDay(e);
    let r = 0;
    while ((rows[r] || []).some(([x, y]) => !(z < x || a > y))) r++;
    (rows[r] = rows[r] || []).push([a, z]);
    placed.push({ e, a, z, slot: r });
  }
  return placed;
}

// ── header ──────────────────────────────────────────────────────────────────
function weekStartOf(ymd) {
  const ws = S.state.settings.general.weekStart || 0;
  return addDays(ymd, -((dowOf(ymd) - ws + 7) % 7));
}

function title() {
  const { y, m } = ymdParts(C.anchor);
  if (C.mode === 'month' || C.mode === 'agenda') return `${MONTHS[m - 1]} ${y}`;
  if (C.mode === 'day') return `${DOW3[dowOf(C.anchor)]}, ${MON3[m - 1]} ${ymdParts(C.anchor).d}, ${y}`;
  const a = weekStartOf(C.anchor), z = addDays(a, 6);
  const pa = ymdParts(a), pz = ymdParts(z);
  if (pa.y !== pz.y) return `${MON3[pa.m - 1]} ${pa.d}, ${pa.y} – ${MON3[pz.m - 1]} ${pz.d}, ${pz.y}`;
  if (pa.m !== pz.m) return `${MON3[pa.m - 1]} ${pa.d} – ${MON3[pz.m - 1]} ${pz.d}, ${pz.y}`;
  return `${MON3[pa.m - 1]} ${pa.d} – ${pz.d}, ${pz.y}`;
}

function header() {
  const what = { month: 'month', week: 'week', day: 'day', agenda: 'two weeks' }[C.mode];
  return `<header class="hdr">
    <div class="hdr-t"><h1>${title()}${icon('cd')}</h1></div>
    <div class="pair">
      <button class="btn btn--icon" data-act="prev" aria-label="Previous ${what}">${icon('cl')}</button>
      <button class="btn btn--icon" data-act="next" aria-label="Next ${what}">${icon('cr')}</button>
    </div>
    <button class="btn" data-act="today">Today</button>
    <div class="hdr-end">
      <div class="seg">${MODES.map(([id, label]) => `<button${C.mode === id ? ' class="on"' : ''} data-act="mode" data-mode="${id}">${label}</button>`).join('')}</div>
      <div class="status">${statusHtml()}</div>
    </div></header>`;
}

// ── month ───────────────────────────────────────────────────────────────────
let rowHeight = 0;

function month() {
  const today = S.state.today;
  const first = monthStart(C.anchor);
  const start = weekStartOf(first);
  const inMonth = daysBetween(start, addMonths(first, 1));
  const weeks = Math.ceil(inMonth / 7);
  const end = addDays(start, weeks * 7 - 1);
  const events = eventsFor(start, end);
  const ws = S.state.settings.general.weekStart || 0;
  const dow = [0, 1, 2, 3, 4, 5, 6].map((i) => `<span class="eyebrow">${DOW3[(i + ws) % 7]}</span>`).join('');
  // Room for event lines under the date (the date line takes 44px).
  const room = (rowHeight || (weeks === 6 ? 147 : weeks === 4 ? 220 : 176)) - 46;
  const long = slots(events.filter(spans), start, end);
  let html = `<div class="dow">${dow}</div>`;
  for (let w = 0; w < weeks; w++) {
    const wa = addDays(start, w * 7), wz = addDays(wa, 6);
    html += '<div class="wkrow">';
    for (let c = 0; c < 7; c++) {
      const ymd = addDays(wa, c);
      const { all, timed } = dayEvents(events, ymd);
      const used = long.filter((b) => b.a <= ymd && b.z >= ymd).reduce((n, b) => Math.max(n, b.slot + 1), 0);
      const lines = [...all, ...timed];
      const max = Math.max(1, Math.floor((room - used * 26) / 24));
      const show = lines.length > max ? max - 1 : lines.length;
      const hol = holidayOn(ymd, 17);
      const cls = `cell${ymd.slice(0, 7) !== first.slice(0, 7) ? ' out' : ''}${ymd < today ? ' past' : ''}${ymd === today ? ' today' : ymd === C.sel ? ' sel-d' : ''}`;
      html += `<div class="${cls}" data-act="pick" data-day="${ymd}"><div class="cell-h"><span class="num t2 tn">${ymdParts(ymd).d}</span>${hol ? `<span class="hol">${esc(hol)}</span>` : ''}</div>`
        + (used ? `<div style="height:${used * 26}px"></div>` : '')
        + lines.slice(0, show).map((e) => `<div class="e">${esc(e.title)}</div>`).join('')
        + (lines.length > show ? `<div class="more">${lines.length - show} more</div>` : '') + '</div>';
    }
    for (const b of long) {
      const a = b.a > wa ? b.a : wa, z = b.z < wz ? b.z : wz;
      if (a > z || b.slot * 26 + 22 > room + 26) continue;
      const from = firstDay(b.e) < a, to = lastDay(b.e) > z;
      const col = daysBetween(wa, a), span = daysBetween(a, z) + 1;
      const l = from ? 0 : 4, r = to ? 0 : 4;
      html += `<div class="bar${from ? ' from' : ''}${to ? ' on-to' : ''}" style="top:${45 + b.slot * 26}px;left:calc(100% / 7 * ${col} + ${l}px);width:calc(100% / 7 * ${span} - ${l + r}px)">${esc(short(b.e.title))}</div>`;
    }
    html += '</div>';
  }
  return `<section class="panel month">${html}</section>`;
}

// ── week and day ────────────────────────────────────────────────────────────
function grid(days) {
  const n = days.length;
  const today = S.state.today;
  const now = wall();
  const events = eventsFor(days[0], days[n - 1]);
  const cols = `grid-template-columns:72px repeat(${n}, 1fr)`;
  const col = (a, k, l, r) => `left:calc(72px + (100% - 72px) / ${n} * ${a} + ${l}px);width:calc((100% - 72px) / ${n} * ${k} - ${l + r}px)`;
  const isToday = (d) => (d === today ? ' today' : '');

  // The hours shown: 7 AM to 9 PM, moved earlier or later when this week's events need it.
  const timed = events.filter((e) => !e.allDay && !spans(e) && firstDay(e) >= days[0] && firstDay(e) <= days[n - 1]);
  const hourOf = (w) => +w.slice(11, 13) + +w.slice(14, 16) / 60;
  const earliest = Math.min(7, ...timed.map((e) => hourOf(evStart(e))));
  const latest = Math.max(21, ...timed.map((e) => (lastDay(e) > firstDay(e) ? 24 : hourOf(evEnd(e)) || 24)));
  let h0 = 7;
  if (latest > h0 + HOURS) h0 = Math.min(Math.ceil(latest) - HOURS, Math.floor(earliest));
  if (earliest < h0) h0 = Math.floor(earliest);

  let s = `<div class="wk-h" style="${cols}"><span></span>${days.map((d) => `<div class="wk-d${isToday(d)}" data-act="pick" data-day="${d}"><span class="num t3 tn">${ymdParts(d).d}</span><span class="eyebrow">${DOW3[dowOf(d)]}</span></div>`).join('')}</div>`;

  // All day: events that span days or have no time, then holidays, two rows at most.
  const allDay = events.filter((e) => (e.allDay || spans(e)) && lastDay(e) >= days[0] && firstDay(e) <= days[n - 1]);
  const placed = slots(allDay, days[0], days[n - 1]);
  const taken = (d, r) => placed.some((p) => p.slot === r && p.a <= d && p.z >= d);
  let bars = '';
  for (const p of placed) {
    if (p.slot > 1) continue;
    const from = firstDay(p.e) < p.a, to = lastDay(p.e) > p.z;
    const l = from ? 0 : 4, r = to ? 0 : 4;
    bars += `<div class="bar${from ? ' from' : ''}${to ? ' on-to' : ''}" style="top:${8 + p.slot * 26}px;${col(daysBetween(days[0], p.a), daysBetween(p.a, p.z) + 1, l, r)}">${esc(short(p.e.title))}</div>`;
  }
  days.forEach((d, i) => {
    const hol = holidayOn(d);
    if (!hol) return;
    const r = [0, 1].find((k) => !taken(d, k));
    if (r !== undefined) bars += `<div class="bar hl" style="top:${8 + r * 26}px;${col(i, 1, 4, 4)}">${esc(hol)}</div>`;
  });
  s += `<div class="wk-all" style="${cols}"><span class="eyebrow">All day</span><span></span>${days.map((d) => `<i class="${isToday(d).trim()}"></i>`).join('')}${bars}</div>`;

  s += `<div class="wk-g" style="${cols}"><div class="wk-t">`;
  for (let h = h0 + 1; h < h0 + HOURS; h++) s += `<span style="top:${(h - h0) * HOUR_PX - 10}px">${timeLabel(h)}</span>`;
  s += '</div>';
  for (const d of days) {
    s += `<div class="wk-c${isToday(d)}" data-act="pick" data-day="${d}">`;
    const list = timed.filter((e) => firstDay(e) === d);
    list.forEach((e, i) => {
      const a = Math.max(h0, hourOf(evStart(e)));
      const z = Math.min(h0 + HOURS, lastDay(e) > d ? 24 : hourOf(evEnd(e)) || 24);
      if (z <= h0 || a >= h0 + HOURS) return;
      const depth = Math.min(2, list.slice(0, i).filter((o) => evEnd(o) > evStart(e)).length);
      const tall = Math.max(z - a, 0.5) * HOUR_PX;
      const done = evEnd(e) <= now;
      s += `<div class="blk${depth ? ' over' : ''}${done ? ' done' : ''}" style="top:${((a - h0) * HOUR_PX + 1).toFixed(1)}px;height:${(tall - 3).toFixed(1)}px;left:${depth ? `${4 + depth * 28}%` : '4px'};right:4px">`
        + `<b${tall < 70 ? ' class="ell"' : ''}>${esc(e.title)}</b>${tall >= 56 ? `<span>${timeTerse(evStart(e))} to ${timeTerse(evEnd(e))}</span>` : ''}</div>`;
    });
    if (d === today) {
      const h = hourOf(now);
      if (h >= h0 && h <= h0 + HOURS) s += `<div class="nowline" style="top:${((h - h0) * HOUR_PX).toFixed(1)}px"></div>`;
    }
    s += '</div>';
  }
  return `<section class="panel month">${s}</div></section>`;
}

const timeLabel = (h) => (S.state.settings.general.clock === '24' ? `${String(h % 24).padStart(2, '0')}:00` : `${h % 12 || 12} ${h % 24 < 12 ? 'AM' : 'PM'}`);

// ── agenda ──────────────────────────────────────────────────────────────────
function agenda() {
  const from = C.anchor, to = addDays(from, AGENDA_DAYS - 1);
  const events = eventsFor(from, to);
  const today = S.state.today;
  const now = wall();
  const out = [];
  for (let i = 0; i < AGENDA_DAYS; i++) {
    const d = addDays(from, i);
    const { all, timed, long } = dayEvents(events, d);
    const hol = holidayOn(d);
    const rows = [
      ...(hol ? [`<div class="se"><span></span><span class="w6 ca ell">${esc(hol)}</span><span></span></div>`] : []),
      ...[...long.filter((e) => firstDay(e) === d), ...all].map((e) => `<div class="se"><span class="c3">All day</span><span class="w5 ell">${esc(e.title)}</span><span></span></div>`),
      ...timed.map((e) => (evEnd(e) <= now
        ? `<div class="se done"><span class="tn">${tcol(timeShort(evStart(e)))}</span><span class="ell">${esc(e.title)}</span><span class="t1 tn c3">to ${timeShort(evEnd(e))}</span></div>`
        : `<div class="se"><span class="tn c2">${tcol(timeShort(evStart(e)))}</span><span class="w5 ell">${esc(e.title)}</span><span class="t1 tn c3">to ${timeShort(evEnd(e))}</span></div>`)),
    ];
    if (!rows.length) continue;
    const label = d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow' : DOW[dowOf(d)];
    out.push(`<div class="ag-d" data-act="pick" data-day="${d}"><div class="ag-n"><span class="t2 w6${d === today ? ' ca' : ''}">${label}</span><span class="t1 c3">${longDate(d)}</span></div><div>${rows.join('')}</div></div>`);
  }
  return `<section class="panel month"><div class="agenda" data-scroll>${out.join('') || '<div class="se"><span></span><span class="c3">Nothing on the calendar for these two weeks</span><span></span></div>'}</div></section>`;
}

// ── side panel ──────────────────────────────────────────────────────────────
const MAX_ROWS = 7;

function selected() {
  const today = S.state.today;
  const d = C.sel;
  const now = wall();
  const events = eventsFor(addDays(d, -1), addDays(d, 1));
  const { all, timed, long } = dayEvents(events, d);
  const hol = holidayOn(d);
  const label = [...long, ...all].map((e) => e.title)[0] || hol || '';
  const f = S.state.weather?.days?.find((x) => x.date === d);
  const wx = f ? `<span class="tn">${wxIcon(f.icon)}<b class="w6">${f.hi}°</b><span class="c3">${f.lo}°</span></span>` : '';
  const tag = d === today ? '<span class="tag accent">Today</span>' : d === addDays(today, 1) ? '<span class="tag">Tomorrow</span>' : d === addDays(today, -1) ? '<span class="tag">Yesterday</span>' : '';

  const rows = timed.map((e, i) => {
    const s = evStart(e), z = evEnd(e);
    if (d !== today) return `<div class="se${d < today ? ' done' : ''}"><span class="tn${d < today ? '' : ' c2'}">${tcol(timeShort(s))}</span><span class="${d < today ? '' : 'w5 '}ell">${esc(e.title)}</span><span class="t1 tn c3">to ${timeShort(z)}</span></div>`;
    if (z <= now) return `<div class="se done"><span class="tn">${tcol(timeShort(s))}</span><span class="ell">${esc(e.title)}</span><span class="t1 tn c3">to ${timeShort(z)}</span></div>`;
    if (s <= now) return `<div class="se now"><span class="tn ca">${tcol('<span class="w6 now">Now</span>')}</span><span class="w6 ell">${esc(e.title)}</span><span class="t1 tn c3">until ${timeShort(z)}</span></div>`;
    const mins = minutesBetween(now, s);
    const first = timed.findIndex((x) => evStart(x) > now) === i;
    const soon = first && mins <= 90;
    const tail = soon ? `<span class="t1 tn w6 ca">in ${mins < 60 ? `${mins} min` : `1 hr${mins > 60 ? ` ${mins - 60} min` : ''}`}</span>` : `<span class="t1 tn c3">to ${timeShort(z)}</span>`;
    return `<div class="se${soon ? ' soon' : ''}"><span class="tn c2">${tcol(timeShort(s))}</span><span class="w5 ell">${esc(e.title)}</span>${tail}</div>`;
  });
  // On today, finished events give way first when the list is too long.
  let list = rows;
  if (rows.length > MAX_ROWS) {
    const extra = rows.length - MAX_ROWS + 1;
    const past = d === today ? timed.filter((e) => evEnd(e) <= now).length : 0;
    const drop = Math.min(extra, past);
    list = rows.slice(drop, drop + MAX_ROWS - 1);
    const left = rows.length - list.length;
    list.push(`<div class="se"><span></span><span class="c3 w6">${left} more</span><span></span></div>`);
  }
  if (!list.length) list = [`<div class="se"><span></span><span class="c3">${label ? 'Nothing else planned' : 'Nothing planned'}</span><span></span></div>`];

  const n = addDays(d, 1);
  const nx = dayEvents(eventsFor(n, n), n);
  const nLabel = holidayOn(n) || [...nx.long, ...nx.all].map((e) => e.title)[0] || '';
  let lines = nx.timed.map((e) => `<div class="dl"><span class="tm tn">${tcol(timeShort(evStart(e)))}</span><span>${esc(e.title)}</span></div>`);
  if (lines.length > 3) lines = [...lines.slice(0, 2), `<div class="dl more"><span></span><span>${nx.timed.length - 2} more</span></div>`];
  if (!lines.length) lines = ['<div class="dl"><span></span><span class="c3">Nothing planned</span></div>'];
  const nName = d === today ? 'Tomorrow' : DOW[dowOf(n)];

  return `<div class="panel sel">
    <div class="ph"><span class="h3">${DOW[dowOf(d)]}, ${longDate(d)}</span><span class="ph-end">${tag}</span></div>
    ${label || wx ? `<div class="sel-sub"><span class="w6 ca">${esc(label)}</span>${wx}</div>` : ''}
    <div>${list.join('')}</div>
    <div class="next"><div class="ph"><span class="eyebrow">${nName}</span><span class="ph-end">${nLabel ? `<span class="t1 w6 ca">${esc(nLabel)}</span>` : ''}</span></div>${lines.join('')}</div>
    <div class="note">${icon('info')}Add or change events in Apple Calendar.</div></div>`;
}

function jump() {
  const shown = ymdParts(C.anchor);
  return `<div class="panel jump"><div class="ph"><span class="h3">Jump to</span>
    <span class="ph-end"><button class="btn btn--soft btn--icon btn--xs" data-act="year" data-d="-1" aria-label="Previous year">${icon('cl')}</button><b class="t2 w6 tn">${C.year}</b><button class="btn btn--soft btn--icon btn--xs" data-act="year" data-d="1" aria-label="Next year">${icon('cr')}</button></span></div>
    <div class="jump-g">${MON3.map((m, i) => `<button class="chip${C.year === shown.y && i === shown.m - 1 ? ' on' : ''}" data-act="jump" data-m="${i + 1}">${m}</button>`).join('')}</div></div>`;
}

// ── drawing ─────────────────────────────────────────────────────────────────
let root;

function draw() {
  if (!root) return;
  let main;
  if (C.mode === 'month') main = month();
  else if (C.mode === 'week') { const a = weekStartOf(C.anchor); main = grid([0, 1, 2, 3, 4, 5, 6].map((i) => addDays(a, i))); }
  else if (C.mode === 'day') main = grid([C.anchor]);
  else main = agenda();
  root.innerHTML = `${header()}<main class="body">${main}<section class="stack">${selected()}${jump()}</section></main>`;
  // Month rows share whatever height the panel has; measure once and redraw if the guess was off.
  if (C.mode === 'month') {
    const row = root.querySelector('.wkrow');
    const h = row ? row.offsetHeight : 0;
    if (h && Math.abs(h - rowHeight) > 1) { rowHeight = h; draw(); }
  }
}

function reset() {
  C.anchor = S.state.today;
  C.sel = S.state.today;
  C.year = ymdParts(S.state.today).y;
}

const STEP = { month: (d, k) => addMonths(monthStart(d), k), week: (d, k) => addDays(d, 7 * k), day: (d, k) => addDays(d, k), agenda: (d, k) => addDays(d, AGENDA_DAYS * k) };

export default {
  render(el, { fresh }) {
    root = el;
    if (fresh || !C.anchor) reset();
    draw();
  },
  tick() { draw(); },
  act(name, el) {
    if (name === 'prev' || name === 'next') {
      C.anchor = STEP[C.mode](C.anchor, name === 'next' ? 1 : -1);
      if (C.mode !== 'month') C.sel = C.mode === 'week' ? addDays(weekStartOf(C.anchor), Math.min(daysBetween(weekStartOf(C.sel), C.sel), 6)) : C.anchor;
      C.year = ymdParts(C.anchor).y;
    } else if (name === 'today') reset();
    else if (name === 'mode') {
      C.mode = el.dataset.mode;
      C.anchor = C.sel;
    } else if (name === 'pick') {
      C.sel = el.dataset.day;
      if (C.mode === 'month' && C.sel.slice(0, 7) !== C.anchor.slice(0, 7)) C.anchor = C.sel;
      if (C.mode === 'day') C.anchor = C.sel;
    } else if (name === 'year') C.year += Number(el.dataset.d);
    else if (name === 'jump') {
      const m = String(el.dataset.m).padStart(2, '0');
      C.mode = 'month';
      C.anchor = `${C.year}-${m}-01`;
      const today = S.state.today;
      C.sel = today.slice(0, 7) === C.anchor.slice(0, 7) ? today : C.anchor;
    }
    // Picking a day or a year changes one corner of the view at once; anything else shows another stretch of
    // time, and the view dissolves into it.
    if (name === 'pick' || name === 'year') draw();
    else redraw();
  },
};
