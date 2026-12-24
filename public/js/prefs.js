// Choices shared by Settings on the screen and the settings page on a phone.
import { pad, possessive } from './util.js';

export const ZONES = [['America/New_York', 'Eastern'], ['America/Chicago', 'Central'], ['America/Denver', 'Mountain'], ['America/Phoenix', 'Arizona'],
  ['America/Los_Angeles', 'Pacific'], ['America/Anchorage', 'Alaska'], ['Pacific/Honolulu', 'Hawaii']];
export const zoneName = (tz) => ZONES.find(([id]) => id === tz)?.[1] || String(tz || '').split('/').pop().replace(/_/g, ' ');
// The current zone first if it isn't one of the usual ones.
export const zoneOptions = (tz) => (ZONES.some(([id]) => id === tz) ? ZONES : [[tz, zoneName(tz)], ...ZONES]);

export const QUIET_FROM = ['20:00', '20:30', '21:00', '21:30', '22:00', '22:30', '23:00'];
export const QUIET_TO = ['05:00', '05:30', '06:00', '06:30', '07:00', '07:30', '08:00'];
export const RETURN = [1, 2, 5, 10, 30];
export const minutes = (n) => (n === 1 ? '1 minute' : `${n} minutes`);

// "21:30" as the screen shows it: 9:30 PM, or 21:30 on a 24-hour clock.
export function hm(t, h24) {
  const [h, m] = t.split(':').map(Number);
  return h24 ? `${pad(h)}:${pad(m)}` : `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

function nextDate(month, day, today) {
  const y = +today.slice(0, 4);
  for (const yy of [y, y + 1]) {
    const leap = (yy % 4 === 0 && yy % 100 !== 0) || yy % 400 === 0;
    const d = `${yy}-${pad(month)}-${pad(month === 2 && day === 29 && !leap ? 28 : day)}`;
    if (d >= today) return d;
  }
}

// Birthdays and countdowns, soonest first. Round-number birthdays say which one it is.
export function upcomingDates(birthdays = [], countdowns = [], today) {
  const bdays = birthdays.map((b) => {
    const date = nextDate(b.month, b.day, today);
    const turns = b.year ? +date.slice(0, 4) - b.year : 0;
    return { kind: 'birthday', key: b.name, date, label: turns && turns % 10 === 0 ? `${possessive(b.name)} ${ordinal(turns)} birthday` : `${possessive(b.name)} birthday` };
  });
  const cds = countdowns.filter((c) => c.date >= today).map((c) => ({ kind: 'countdown', key: c.label, date: c.date, label: c.label }));
  return [...bdays, ...cds].sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

// What a birthday or countdown sheet saves. A birth year is kept only if it's before this year.
export function dateChange({ kind, label, date, today, birthday, countdown, countdowns }) {
  if (!label) return { error: kind === 'birthday' ? 'Add a name.' : 'Add what it’s for.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'Pick a date.' };
  if (kind === 'countdown' && date < today) return { error: 'Pick a date that’s still to come.' };
  if (kind === 'birthday') {
    const year = +date.slice(0, 4) < +today.slice(0, 4) ? +date.slice(0, 4) : null;
    return { birthdays: { ...(birthday && birthday.name !== label ? { delete: birthday.name } : {}), birthdays: [{ name: label, month: +date.slice(5, 7), day: +date.slice(8, 10), year }] } };
  }
  return { countdowns: [...countdowns.filter((x) => x !== countdown), { label, date }] };
}

export const dateValue = (b, c, today) => (b ? `${b.year || today.slice(0, 4)}-${pad(b.month)}-${pad(b.day)}` : c ? c.date : '');
export const namePlaceholder = (kind) => (kind === 'birthday' ? 'Whose birthday?' : 'What’s coming up?');
export const dateNote = (kind) => (kind === 'birthday' ? 'Add the year they were born to count the milestone birthdays.' : 'Counts down on Home until the day.');
