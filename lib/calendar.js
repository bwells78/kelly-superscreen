// One family calendar: an iCloud public calendar link (webcal://…), or any iCal feed.
// Only titles and times are kept. Notes, locations and attendees are never read, so they can't reach the screen.
import IcalExpander from 'ical-expander';

const DAY = 86400000;
// The window kept in the cache: enough history and future for the month view.
const BACK_DAYS = 100;
const AHEAD_DAYS = 400;

const pad = (n) => String(n).padStart(2, '0');
const ymdOf = (t) => `${t.year}-${pad(t.month)}-${pad(t.day)}`;

export const normalizeFeedUrl = (url) => String(url || '').trim().replace(/^webcals?:\/\//i, 'https://');

// "link ending 7Qk2": all the screen ever learns about a private link.
export const maskLink = (url) => {
  const s = String(url || '').replace(/[/#?]+$/, '');
  return s ? `link ending ${s.slice(-4)}` : '';
};

function toEvent(item, startDate, endDate) {
  const allDay = startDate.isDate;
  const start = allDay ? ymdOf(startDate) : startDate.toJSDate().toISOString();
  return {
    id: `${item.uid}|${start}`,
    title: (item.summary || '').trim() || 'Busy',
    allDay,
    start,
    end: allDay ? ymdOf(endDate || startDate) : (endDate || startDate).toJSDate().toISOString(),
  };
}

// The calendar's own name, from X-WR-CALNAME (iCloud sets it to the calendar's title).
export function feedName(ics) {
  const m = String(ics).match(/^X-WR-CALNAME(?:;[^:\r\n]*)?:(.*(?:\r?\n[ \t].*)*)/m);
  return m ? m[1].replace(/\r?\n[ \t]/g, '').replace(/\\([,;\\])/g, '$1').trim() : '';
}

export function parseFeed(ics, now = Date.now()) {
  if (!String(ics).includes('BEGIN:VCALENDAR')) throw new Error('That link is not a calendar.');
  const from = new Date(now - BACK_DAYS * DAY);
  const to = new Date(now + AHEAD_DAYS * DAY);
  const { events, occurrences } = new IcalExpander({ ics, maxIterations: 3000 }).between(from, to);
  const seen = new Set();
  const out = [];
  for (const e of [
    ...events.map((x) => toEvent(x, x.startDate, x.endDate)),
    ...occurrences.map((o) => toEvent(o.item, o.startDate, o.endDate)),
  ]) {
    if (seen.has(e.id) || /^(declined|canceled|cancelled)\b/i.test(e.title)) continue;
    seen.add(e.id);
    out.push(e);
  }
  out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return { name: feedName(ics), events: out };
}

export async function loadCalendar(url) {
  let res;
  try {
    res = await fetch(normalizeFeedUrl(url), { headers: { 'User-Agent': 'superscreen/2.0' }, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new Error('Couldn’t reach that link.');
  }
  if (res.status === 404 || res.status === 403) throw new Error('That calendar isn’t public, or the link is wrong.');
  if (!res.ok) throw new Error(`The calendar server answered ${res.status}.`);
  return parseFeed(await res.text());
}

// Events that touch [from, to], both YYYY-MM-DD and inclusive. All-day end dates are exclusive (iCal).
export function eventsBetween(events, from, to) {
  const lo = new Date(`${from}T00:00:00`).getTime() - DAY; // a day of slack for time zones
  const hi = new Date(`${to}T00:00:00`).getTime() + 2 * DAY;
  return events.filter((e) => {
    if (e.allDay) return e.start <= to && e.end > from;
    return Date.parse(e.start) < hi && Date.parse(e.end) >= lo;
  });
}

// What step 3 of "Switch to another calendar" shows: the name, how many events are coming up and the next three.
export function previewCalendar(cal, now = Date.now()) {
  const soon = cal.events.filter((e) => (e.allDay ? Date.parse(`${e.end}T00:00:00`) > now : Date.parse(e.end) > now));
  const horizon = now + 60 * DAY;
  return {
    name: cal.name || 'Calendar',
    count: soon.filter((e) => Date.parse(e.allDay ? `${e.start}T00:00:00` : e.start) < horizon).length,
    next: soon.filter((e) => !e.allDay && Date.parse(e.start) > now).slice(0, 3).map(({ title, start }) => ({ title, start })),
  };
}

export const todayInTz = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
