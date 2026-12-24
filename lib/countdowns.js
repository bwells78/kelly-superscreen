// "Coming up" on Home: holidays, birthdays and one-off countdowns, soonest first. No database here,
// so the local app (scripts/app.mjs) can use it too.
import { upcomingHolidays } from '../public/js/holidays.js';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
export const possessive = (name) => (name.endsWith('s') ? `${name}’` : `${name}’s`);

// Next date (on or after today) a birthday falls on. Feb 29 is celebrated Feb 28 in other years.
export function nextOccurrence(b, today) {
  const ty = Number(today.slice(0, 4));
  for (const y of [ty, ty + 1]) {
    const d = b.month === 2 && b.day === 29 && !leap(y) ? 28 : b.day;
    const date = ymd(y, b.month, d);
    if (date >= today) return { date, year: y };
  }
}

export function birthdayCountdowns(rows, today, days = 366) {
  return rows.map((b) => {
    const { date, year } = nextOccurrence(b, today);
    return { id: b.id, name: b.name, who: b.who, note: b.note, date, in: daysBetween(today, date), turns: b.year ? year - b.year : null };
  }).filter((b) => b.in <= days).sort((a, b) => a.in - b.in || a.name.localeCompare(b.name));
}

export const birthdayLabel = (b) => (b.turns && b.turns < 110 ? `${b.name} turns ${b.turns}` : `${possessive(b.name)} birthday`);

export function buildCountdowns(today, { birthdays = [], countdowns = [] } = {}) {
  return [
    ...upcomingHolidays(today, 120).map((h) => ({ label: h.short, date: h.date, kind: 'holiday' })),
    ...birthdayCountdowns(birthdays, today).map((b) => ({ label: birthdayLabel(b), date: b.date, kind: 'birthday' })),
    ...countdowns.filter((c) => c.date >= today).map((c) => ({ label: c.label, date: c.date, kind: 'countdown' })),
  ].map((c) => ({ ...c, in: daysBetween(today, c.date) }))
    .sort((a, b) => a.in - b.in || a.label.localeCompare(b.label))
    .slice(0, 8);
}
