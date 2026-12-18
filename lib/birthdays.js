// Birthdays of close friends and family. Rows live in frame_birthdays (loaded via POST /api/birthdays;
// see the README).
// The frame shows a "🎂 … in N days" pill for the coming week, and a reminder card on the day.
import { sql, cacheGet, cacheSet } from './db.js';
import { postNote } from './notes.js';

const HEADS_UP_DAYS = 7;

const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

// Next date (on or after today) this birthday falls on. Feb 29 is celebrated Feb 28 in other years.
function nextOccurrence(b, today) {
  const ty = Number(today.slice(0, 4));
  for (const y of [ty, ty + 1]) {
    const d = b.month === 2 && b.day === 29 && !leap(y) ? 28 : b.day;
    const date = ymd(y, b.month, d);
    if (date >= today) return { date, year: y };
  }
}
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const possessive = (name) => (name.endsWith('s') ? `${name}’` : `${name}’s`);

export async function upcomingBirthdays(today) {
  const rows = await sql`SELECT id, name, month, day, year, who, note FROM frame_birthdays`;
  const soon = rows.map((b) => {
    const { date, year } = nextOccurrence(b, today);
    return { id: b.id, name: b.name, who: b.who, note: b.note, date, in: daysBetween(today, date), turns: b.year ? year - b.year : null };
  }).filter((b) => b.in <= HEADS_UP_DAYS).sort((a, b) => a.in - b.in || a.name.localeCompare(b.name));

  // On the day, post a reminder card once (dismissing it on the frame keeps it gone).
  const todays = soon.filter((b) => b.in === 0);
  if (todays.length) {
    const posted = (await cacheGet('bday_posted'))?.data || {};
    let changed = false;
    for (const b of todays) {
      const key = `${b.id}:${today}`;
      if (posted[key]) continue;
      await postNote({
        kind: 'reminder',
        title: `🎂 It’s ${possessive(b.name)} birthday!`,
        text: [b.turns && b.turns < 110 ? `Turning ${b.turns}.` : '', b.note || 'Send a happy birthday.'].filter(Boolean).join(' '),
        who: b.who && b.who !== 'family' ? b.who : '',
        expires: 1,
      });
      posted[key] = true; changed = true;
    }
    if (changed) {
      for (const k of Object.keys(posted)) if (!k.endsWith(today)) delete posted[k]; // keep it small
      await cacheSet('bday_posted', posted);
    }
  }
  return soon;
}

// Replace-or-add by name. Each row: { name, month, day, year?, who?, note? }
export async function saveBirthdays(list) {
  for (const b of list) {
    const name = String(b.name || '').trim().slice(0, 60);
    const month = Number(b.month), day = Number(b.day);
    if (!name || !(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) throw new Error(`bad birthday: ${JSON.stringify(b)}`);
    const year = Number(b.year) > 1900 ? Number(b.year) : null;
    await sql`INSERT INTO frame_birthdays (name, month, day, year, who, note, source)
              VALUES (${name}, ${month}, ${day}, ${year}, ${String(b.who || 'family')}, ${String(b.note || '').slice(0, 140)}, ${String(b.source || '').slice(0, 60)})
              ON CONFLICT (name) DO UPDATE SET month = EXCLUDED.month, day = EXCLUDED.day, year = EXCLUDED.year,
                who = EXCLUDED.who, note = EXCLUDED.note, source = EXCLUDED.source`;
  }
}

export const allBirthdays = () => sql`SELECT name, month, day, year, who, note, source FROM frame_birthdays ORDER BY month, day`;
export const deleteBirthday = (name) => sql`DELETE FROM frame_birthdays WHERE name = ${name}`;
