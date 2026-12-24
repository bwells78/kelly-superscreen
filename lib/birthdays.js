// Birthdays of close friends and family. Rows live in frame_birthdays (added in Settings on the screen,
// or via POST /api/birthdays; see the README). They count down in "Coming up" on Home (lib/countdowns.js).
import { sql } from './db.js';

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

export const allBirthdays = () => sql`SELECT id, name, month, day, year, who, note, source FROM frame_birthdays ORDER BY month, day`;
export const deleteBirthday = (name) => sql`DELETE FROM frame_birthdays WHERE name = ${name}`;
