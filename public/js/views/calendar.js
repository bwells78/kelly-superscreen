// Calendar: month and week (as mocked), plus day and agenda built from the same pieces.
// The side panel shows the chosen day and the one after it; "Jump to" picks any month. A tap on an event opens
// a sheet about it.
import { S, statusHtml, redraw, sheet } from '../core.js';
import { icon, wxIcon } from '../icons.js';
import { holidayOn } from '../holidays.js';
import { play, EASE } from '../motion.js';
import {
  api, esc, wall, DOW, DOW3, MONTHS, MON3, ymdParts, dowOf, addDays, daysBetween, monthStart, addMonths,
  evStart, evEnd, minutesBetween, clock, timeShort, timeFull, tcol, timeTerse, longDate, shortDate, dowShortDate, plural,
} from '../util.js';

const MODES = [['month', 'Month'], ['week', 'Week'], ['day', 'Day'], ['agenda', 'Agenda']];
const HOUR_PX = 58;
const HOURS = 14;
const AGENDA_DAYS = 14;
const C = { mode: 'month', anchor: null, sel: null, year: null };
const ranges = new Map(); // "from|to" → { events, at }
let pending = '';

// ── events ──────────────────────────────────────────────────────────────────
// Every event the last draw looked at, by id, so a tap can find its event again without asking the server.
const known = new Map();
function eventsFor(from, to) {
  const list = rangeOf(from, to);
  for (const e of list) known.set(e.id, e);
  return list;
}

// /api/state carries yesterday to two weeks out; anything else is fetched once and kept for 10 minutes.
function rangeOf(from, to) {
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
// What makes a drawn event open its details. `day` is the day it was tapped on: the sheet's heading, and the day
// whose other events the sheet steps through.
const tap = (e, day) => ` data-act="event" data-id="${esc(e.id)}" data-day="${day}"`;
// The day a bar that runs from a to z stands for: today if it's in there, or the chosen day, or its first.
const dayIn = (a, z) => [S.state.today, C.sel].find((d) => d >= a && d <= z) || a;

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
        + lines.slice(0, show).map((e) => `<div class="e"${tap(e, ymd)}>${esc(e.title)}</div>`).join('')
        + (lines.length > show ? `<div class="more">${lines.length - show} more</div>` : '') + '</div>';
    }
    for (const b of long) {
      const a = b.a > wa ? b.a : wa, z = b.z < wz ? b.z : wz;
      if (a > z || b.slot * 26 + 22 > room + 26) continue;
      const from = firstDay(b.e) < a, to = lastDay(b.e) > z;
      const col = daysBetween(wa, a), span = daysBetween(a, z) + 1;
      const l = from ? 0 : 4, r = to ? 0 : 4;
      html += `<div class="bar${from ? ' from' : ''}${to ? ' on-to' : ''}"${tap(b.e, dayIn(a, z))} style="top:${45 + b.slot * 26}px;left:calc(100% / 7 * ${col} + ${l}px);width:calc(100% / 7 * ${span} - ${l + r}px)">${esc(short(b.e.title))}</div>`;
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
    bars += `<div class="bar${from ? ' from' : ''}${to ? ' on-to' : ''}"${tap(p.e, dayIn(p.a, p.z))} style="top:${8 + p.slot * 26}px;${col(daysBetween(days[0], p.a), daysBetween(p.a, p.z) + 1, l, r)}">${esc(short(p.e.title))}</div>`;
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
      s += `<div class="blk${depth ? ' over' : ''}${done ? ' done' : ''}"${tap(e, d)} style="top:${((a - h0) * HOUR_PX + 1).toFixed(1)}px;height:${(tall - 3).toFixed(1)}px;left:${depth ? `${4 + depth * 28}%` : '4px'};right:4px">`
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
      ...[...long.filter((e) => firstDay(e) === d), ...all].map((e) => `<div class="se"${tap(e, d)}><span class="c3">All day</span><span class="w5 ell">${esc(e.title)}</span><span></span></div>`),
      ...timed.map((e) => (evEnd(e) <= now
        ? `<div class="se done"${tap(e, d)}><span class="tn">${tcol(timeShort(evStart(e)))}</span><span class="ell">${esc(e.title)}</span><span class="t1 tn c3">to ${timeShort(evEnd(e))}</span></div>`
        : `<div class="se"${tap(e, d)}><span class="tn c2">${tcol(timeShort(evStart(e)))}</span><span class="w5 ell">${esc(e.title)}</span><span class="t1 tn c3">to ${timeShort(evEnd(e))}</span></div>`)),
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
  const head = [...long, ...all][0];
  const label = head?.title || hol || '';
  const f = S.state.weather?.days?.find((x) => x.date === d);
  const wx = f ? `<span class="tn">${wxIcon(f.icon)}<b class="w6">${f.hi}°</b><span class="c3">${f.lo}°</span></span>` : '';
  const tag = d === today ? '<span class="tag accent">Today</span>' : d === addDays(today, 1) ? '<span class="tag">Tomorrow</span>' : d === addDays(today, -1) ? '<span class="tag">Yesterday</span>' : '';

  const rows = timed.map((e, i) => {
    const s = evStart(e), z = evEnd(e);
    if (d !== today) return `<div class="se${d < today ? ' done' : ''}"${tap(e, d)}><span class="tn${d < today ? '' : ' c2'}">${tcol(timeShort(s))}</span><span class="${d < today ? '' : 'w5 '}ell">${esc(e.title)}</span><span class="t1 tn c3">to ${timeShort(z)}</span></div>`;
    if (z <= now) return `<div class="se done"${tap(e, d)}><span class="tn">${tcol(timeShort(s))}</span><span class="ell">${esc(e.title)}</span><span class="t1 tn c3">to ${timeShort(z)}</span></div>`;
    if (s <= now) return `<div class="se now"${tap(e, d)}><span class="tn ca">${tcol('<span class="w6 now">Now</span>')}</span><span class="w6 ell">${esc(e.title)}</span><span class="t1 tn c3">until ${timeShort(z)}</span></div>`;
    const mins = minutesBetween(now, s);
    const first = timed.findIndex((x) => evStart(x) > now) === i;
    const soon = first && mins <= 90;
    const tail = soon ? `<span class="t1 tn w6 ca">in ${mins < 60 ? `${mins} min` : `1 hr${mins > 60 ? ` ${mins - 60} min` : ''}`}</span>` : `<span class="t1 tn c3">to ${timeShort(z)}</span>`;
    return `<div class="se${soon ? ' soon' : ''}"${tap(e, d)}><span class="tn c2">${tcol(timeShort(s))}</span><span class="w5 ell">${esc(e.title)}</span>${tail}</div>`;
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
  let lines = nx.timed.map((e) => `<div class="dl"${tap(e, n)}><span class="tm tn">${tcol(timeShort(evStart(e)))}</span><span>${esc(e.title)}</span></div>`);
  if (lines.length > 3) lines = [...lines.slice(0, 2), `<div class="dl more"><span></span><span>${nx.timed.length - 2} more</span></div>`];
  if (!lines.length) lines = ['<div class="dl"><span></span><span class="c3">Nothing planned</span></div>'];
  const nName = d === today ? 'Tomorrow' : DOW[dowOf(n)];

  return `<div class="panel sel">
    <div class="ph"><span class="h3">${DOW[dowOf(d)]}, ${longDate(d)}</span><span class="ph-end">${tag}</span></div>
    ${label || wx ? `<div class="sel-sub"><span class="w6 ca"${head ? tap(head, d) : ''}>${esc(label)}</span>${wx}</div>` : ''}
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

// ── event details ───────────────────────────────────────────────────────────
// The sheet holds only what the screen already has: the title and the times, and what follows from them (how soon,
// how long, the forecast for that hour or day, and what is on either side of it that day). The calendar's notes,
// places and guests never leave lib/calendar.js, so they can't be shown here.
let shown = null; // the open sheet: { e, day, box, minute, timer }

const nameOf = (e) => e.title || 'Busy';
const hrMin = (mins) => (mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} hr${mins % 60 ? ` ${mins % 60} min` : ''}`);
// How far off a day is, in words: n days from today, and never today itself.
function away(n) {
  const k = Math.abs(n);
  if (k === 1) return n > 0 ? 'Tomorrow' : 'Yesterday';
  const span = k < 32 ? `${k} days` : k < 70 ? `${Math.round(k / 7)} weeks` : k < 345 ? `${Math.round(k / 30.44)} months` : plural(Math.max(1, Math.round(k / 365)), 'year');
  return n > 0 ? `In ${span}` : `${span} ago`;
}

// One line on where the event stands against now, and the colour it is set in.
function standing(e) {
  const now = wall(), today = now.slice(0, 10);
  const a = firstDay(e), z = lastDay(e), many = z > a;
  const off = (day, verb) => (many ? `${verb} ${away(daysBetween(today, day)).toLowerCase()}` : away(daysBetween(today, day)));
  if (e.allDay) {
    if (z < today) return [off(z, 'Ended'), 'c3'];
    if (a > today) return [off(a, 'Starts'), 'c2'];
    return [many ? `Happening now · day ${daysBetween(a, today) + 1} of ${daysBetween(a, z) + 1}` : 'All day today', 'ca'];
  }
  const s = evStart(e), end = evEnd(e);
  if (end <= now) {
    const ago = minutesBetween(end, now);
    return [end.slice(0, 10) !== today ? off(z, 'Ended') : ago ? `Ended ${hrMin(ago)} ago` : 'Just ended', 'c3'];
  }
  if (s <= now) {
    const left = minutesBetween(now, end);
    return [`Happening now · ${left < 1440 ? `${hrMin(left)} left` : `until ${dowShortDate(end)}`}`, 'ca'];
  }
  if (a !== today) return [off(a, 'Starts'), 'c2'];
  const mins = minutesBetween(now, s);
  return [`Today · in ${hrMin(mins)}`, mins <= 90 ? 'ca' : 'c2'];
}

// The forecast for the hour a timed event starts (or for now, if it's under way) while that hour is in the hourly
// forecast, and otherwise for its day. Nothing for an event that's over or too far off.
function forecast(e, day) {
  const w = S.state.weather;
  const now = wall();
  if (!w || evEnd(e) <= now) return null;
  const timed = !e.allDay && !spans(e);
  if (timed) {
    const at = evStart(e) <= now ? now : evStart(e);
    const h = w.hourly?.find((x) => x.time.slice(0, 13) === at.slice(0, 13));
    if (h) return { icon: h.icon, fig: `${h.t}°`, pop: h.pop };
  }
  const d = w.days?.find((x) => x.date === (timed ? firstDay(e) : day));
  return d ? { icon: d.icon, fig: `${d.hi}°<span class="lo">${d.lo}°</span>`, pop: d.pop } : null;
}

// The figures in the sheet's well, as [label, figure] pairs.
function facts(e, day) {
  const a = firstDay(e), z = lastDay(e);
  const unit = (n, u) => `${n}<small class="u">${u}</small>`;
  const out = [];
  if (e.allDay && z > a) {
    out.push([`Starts · ${DOW3[dowOf(a)]}`, shortDate(a)], [`Ends · ${DOW3[dowOf(z)]}`, shortDate(z)], ['Lasts', unit(daysBetween(a, z) + 1, 'days')]);
  } else if (e.allDay) {
    out.push(['Date', shortDate(a)], ['Lasts', 'All day']);
  } else {
    const s = evStart(e), end = evEnd(e);
    const time = (w) => { const c = clock(w); return `${c.t}${c.ap ? `<small>${c.ap}</small>` : ''}`; };
    // An event that runs into another day says which day each time is on.
    const on = (w) => (end.slice(0, 10) > a ? ` · ${DOW3[dowOf(w)]}` : '');
    const mins = Math.round((Date.parse(e.end) - Date.parse(e.start)) / 60000);
    const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
    out.push([mins > 0 ? `Starts${on(s)}` : 'Time', time(s)]);
    if (mins > 0) out.push([`Ends${on(end)}`, time(end)], ['Lasts', [d && unit(d, d === 1 ? 'day' : 'days'), h && unit(h, 'hr'), m && !d && unit(m, 'min')].filter(Boolean).join(' ')]);
  }
  const f = forecast(e, day);
  if (f) out.push([f.pop >= 30 ? `<span class="cr">${f.pop}% rain</span>` : 'Forecast', `${wxIcon(f.icon)}${f.fig}`]);
  return out;
}

// The day's events in the order the sheet steps through them: the ones that run across days, all-day, then by time.
function dayList(day) {
  const { all, timed, long } = dayEvents([...known.values()], day);
  return [...long.sort(byStart), ...all, ...timed];
}

// A button to the event before or after this one on the same day. It says when that one is, and whether the two
// overlap.
function beside(o, e, dir, day) {
  if (!o) return '<span></span>';
  const timed = (x) => !x.allDay && !spans(x);
  const over = timed(o) && timed(e) && o.start < e.end && o.end > e.start;
  const when = timed(o) ? `${over ? 'Overlaps' : dir < 0 ? 'Earlier' : 'Later'} · ${timeFull(evStart(o))}` : lastDay(o) > day ? `Through ${shortDate(lastDay(o))}` : 'All day';
  return `<button class="evd-go${dir > 0 ? ' fwd' : ''}" data-sheet="step" data-id="${esc(o.id)}" data-dir="${dir}">${icon(dir < 0 ? 'cl' : 'cr')}`
    + `<span class="sub"><span class="eyebrow${over ? ' ca' : ''}">${when}</span><span class="w6 ell">${esc(nameOf(o))}</span></span></button>`;
}

function detail(e, day) {
  const list = dayList(day);
  const i = list.findIndex((x) => x.id === e.id);
  const [text, tone] = standing(e);
  return `<div class="evd-t"><h2>${esc(nameOf(e))}</h2></div><p class="evd-s t3 w6 ${tone}">${text}</p>
    <div class="well evd-f">${facts(e, day).map(([k, v]) => `<div><span class="eyebrow">${k}</span><b class="t5 tn">${v}</b></div>`).join('')}</div>`
    + (i < 0 || list.length < 2 ? '' : `<div class="evd-nav">${beside(list[i - 1], e, -1, day)}<span class="t1 c3 tn">${i + 1} of ${list.length}</span>${beside(list[i + 1], e, 1, day)}</div>`);
}

// The title is set as large as it fits in its row: on one line at the two largest sizes, then on two lines at the
// next two. A title too long even for that (some 140 letters) is worth more than a sheet that keeps its size: it
// gets up to four lines, the sheet grows to hold them, and only what is longer still ends in an ellipsis.
const TITLE_SIZES = ['t6', 't5', 't4 two', 't3 two', 't3 four'];
function fill() {
  const { e, day, box } = shown;
  box.querySelector('.evd').innerHTML = detail(e, day);
  const h = box.querySelector('.evd-t h2');
  for (const size of TITLE_SIZES) {
    h.className = size;
    // A line's letters can reach a pixel or two past its box; a line too many is 30px or more.
    if (h.scrollWidth <= h.clientWidth && h.scrollHeight <= h.clientHeight + 4) break;
  }
}

// dir: −1 or +1 when stepping from the event before or after. The sheet stays where it is and its contents change,
// with a nudge from the side the new event came from.
function openEvent(e, day, dir = 0) {
  if (shown && dir) {
    shown.e = e;
    fill();
    play(shown.box.parentElement, { transform: [`translateX(${dir * 16}px)`, 'none'] }, { duration: 0.24, ease: EASE.out });
    return;
  }
  const year = ymdParts(day).y;
  const box = sheet(`${DOW[dowOf(day)]}, ${longDate(day)}${year === ymdParts(S.state.today).y ? '' : `, ${year}`}`, '<div class="evd"></div>', {
    onAct(name, el) {
      const next = name === 'step' && known.get(el.dataset.id);
      if (next) openEvent(next, day, Number(el.dataset.dir));
    },
    onClose() {
      clearInterval(shown?.timer);
      shown = null;
    },
  });
  box.classList.add('evd-box');
  // The view isn't redrawn under an open sheet, so the sheet keeps its own "in 48 min" current. No server calls.
  const timer = setInterval(() => {
    if (!shown || shown.minute === wall()) return;
    shown.minute = wall();
    fill();
  }, 15000);
  shown = { e, day, box, minute: wall(), timer };
  fill();
}

// ── drawing ─────────────────────────────────────────────────────────────────
let root;

function draw() {
  if (!root) return;
  known.clear();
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
    if (name === 'event') {
      const e = known.get(el.dataset.id);
      const day = el.dataset.day;
      if (!e) return;
      openEvent(e, day);
      // An event tapped in the grid or the agenda chooses its day as well, so the side panel is on it afterwards.
      if (!el.closest('.stack') && C.sel !== day) {
        C.sel = day;
        draw();
      }
      return;
    }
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
