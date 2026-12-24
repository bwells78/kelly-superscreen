// Calendar on the phone: a month to tap through, with the chosen day's events under it.
// The household's data carries two weeks of events; a month is fetched the first time it is opened, and again
// once the household's data has been refreshed (so never more often than that is).
import { M, register, top, call, draw } from './core.js';
import { dayOf, dayRows, addEvents } from './days.js';
import { icon } from '../icons.js';
import { wall, addDays, addMonths, monthStart, dowOf, ymdParts, longDate, DOW, DOW3, MONTHS } from '../util.js';

// `events` holds each month that has been opened; `got` the ones fetched since the household's data last arrived.
const C = { month: '', sel: '', got: new Set(), asking: '', events: new Map() };
const keep = () => addEvents([...C.events.values()].flat());

// The six weeks the month's grid shows.
function grid(month) {
  const lead = (dowOf(month) - M.state.settings.general.weekStart + 7) % 7;
  const first = addDays(month, -lead);
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

async function fetchMonth() {
  const month = C.month;
  const days = grid(month);
  if (C.got.has(month) || C.asking === month) return;
  C.asking = month;
  try {
    const { events } = await call(`calendar?from=${days[0]}&to=${days[41]}`);
    C.got.add(month);
    C.events.set(month, events);
    keep();
    if (M.view === 'calendar' && C.month === month) draw();
  } catch { /* the two weeks already here still show */ }
  if (C.asking === month) C.asking = '';
}

function show(month, sel) {
  C.month = month;
  C.sel = sel;
  draw();
}

register('calendar', {
  html() {
    const today = M.state.today;
    if (!C.month) { C.month = monthStart(today); C.sel = today; }
    const { y, m } = ymdParts(C.month);
    const start = M.state.settings.general.weekStart;
    const cells = grid(C.month).map((ymd) => {
      const d = dayOf(ymd);
      const dots = d.count ? `<span class="m-dots">${d.marks.length ? '<i class="a"></i>' : ''}${'<i></i>'.repeat(Math.min(3 - (d.marks.length ? 1 : 0), d.all.length + d.timed.length))}</span>` : '';
      const cls = `${ymd.slice(0, 7) === C.month.slice(0, 7) ? '' : ' out'}${ymd === today ? ' today' : ''}${ymd === C.sel ? ' sel' : ''}`;
      return `<button class="m-cell${cls}" data-act="day" data-d="${ymd}" aria-label="${longDate(ymd)}${d.count ? `, ${d.count} on the calendar` : ''}"${ymd === C.sel ? ' aria-pressed="true"' : ''}><span class="tn">${ymdParts(ymd).d}</span>${dots}</button>`;
    }).join('');
    return `${top('Calendar')}
      <section class="panel m-month">
        <div class="m-month-h"><span class="h3">${MONTHS[m - 1]} ${y}</span>
          <span class="m-month-nav">${C.month === monthStart(today) && C.sel === today ? '' : '<button class="btn btn--soft btn--xs" data-act="today">Today</button>'}
            <button class="btn btn--soft btn--icon btn--xs" data-act="month" data-by="-1" aria-label="Previous month">${icon('cl')}</button>
            <button class="btn btn--soft btn--icon btn--xs" data-act="month" data-by="1" aria-label="Next month">${icon('cr')}</button></span></div>
        <div class="m-dow">${Array.from({ length: 7 }, (_, i) => `<span class="eyebrow">${DOW3[(i + start) % 7]}</span>`).join('')}</div>
        <div class="m-grid">${cells}</div>
      </section>
      <section class="panel"><div class="ph ph--list"><span class="h3">${DOW[dowOf(C.sel)]}, ${longDate(C.sel)}</span>${C.sel === today ? '<span class="ph-end"><span class="tag accent">Today</span></span>' : ''}</div>
        ${dayRows(C.sel, { now: C.sel === today ? wall() : '' })}</section>`;
  },
  mounted() { fetchMonth(); },
  // New data: a month is asked for again the next time it is on show.
  fresh() { C.got.clear(); keep(); },
  act(name, t) {
    if (name === 'day') {
      const d = t.dataset.d;
      show(d.slice(0, 7) === C.month.slice(0, 7) ? C.month : monthStart(d), d);
    }
    if (name === 'month') {
      const month = addMonths(C.month, +t.dataset.by);
      show(month, month === monthStart(M.state.today) ? M.state.today : month);
    }
    if (name === 'today') show(monthStart(M.state.today), M.state.today);
  },
});
