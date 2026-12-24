// What is on a given day, for Home and Calendar on the phone: holidays, birthdays and countdowns first, then
// all-day events, then timed ones.
import { M } from './core.js';
import { holidayOn } from '../holidays.js';
import { esc, eventsOn, evStart, evEnd, addDays, dowOf, shortDate, timeFull, timeShort, possessive, DOW } from '../util.js';

// Events fetched for months outside the two weeks the household's data carries (Calendar asks for them).
let extra = [];
export function addEvents(list) { extra = list; }
export function allEvents() {
  // Months overlap at their edges, and the two weeks overlap the months: each event once.
  const seen = new Set();
  return [...M.state.events, ...extra].filter((e) => !seen.has(e.id) && seen.add(e.id));
}

export function dayOf(ymd) {
  const marks = [];
  const hol = holidayOn(ymd);
  if (hol) marks.push(hol);
  for (const b of M.state.birthdays) if (b.month === +ymd.slice(5, 7) && b.day === +ymd.slice(8, 10)) marks.push(`${possessive(b.name)} birthday`);
  for (const c of M.state.settings.countdowns) if (c.date === ymd) marks.push(c.label);
  const { all, timed } = eventsOn(allEvents(), ymd);
  return { marks, all, timed, count: marks.length + all.length + timed.length };
}

// "through Thursday" or "through Jan 4" for an all-day event that runs on past this day.
function through(e, ymd) {
  const last = addDays(e.end, -1);
  if (last <= ymd) return '';
  return `, through ${addDays(ymd, 6) >= last ? DOW[dowOf(last)] : shortDate(last)}`;
}

// One day as rows. `now` (a wall-clock time) marks what is on now and greys what is over.
export function dayRows(ymd, { now = '', empty = 'Nothing on the calendar' } = {}) {
  const d = dayOf(ymd);
  const rows = [
    ...d.marks.map((m) => `<div class="m-ev"><span class="m-ev-t ca">All day</span><span class="w6 ca">${esc(m)}</span></div>`),
    ...d.all.map((e) => `<div class="m-ev"><span class="m-ev-t c3">All day</span><span class="w5">${esc(e.title)}<span class="c3 w4">${through(e, ymd)}</span></span></div>`),
    ...d.timed.map((e) => {
      const from = evStart(e), to = evEnd(e);
      const live = now && from <= now && to > now;
      const over = now && to <= now;
      const ends = to.slice(0, 10) === ymd ? `<span class="t1 c3 tn">${live ? 'until' : 'to'} ${timeShort(to)}</span>` : '';
      return `<div class="m-ev${over ? ' over' : ''}"><span class="m-ev-t tn${live ? ' ca w6' : ' c2'}">${live ? 'Now' : timeFull(from)}</span><span class="${live ? 'w6' : 'w5'}">${esc(e.title)}</span>${ends}</div>`;
    }),
  ];
  return rows.join('') || `<div class="m-ev none">${empty}</div>`;
}
