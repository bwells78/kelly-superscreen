// The household note on Home: one row in frame_notes, read with the rest of the state and written when someone
// finishes editing. Whatever is sent is reduced to what a note can hold before it is stored.
import { sql } from './db.js';
import { cleanNote } from '../public/js/note.js';

const ID = 'home';

export async function loadNote() {
  const rows = await sql`SELECT body, updated FROM frame_notes WHERE id = ${ID}`;
  return rows[0] ? { ...cleanNote(rows[0].body), updated: rows[0].updated } : { blocks: [], updated: null };
}

export async function saveNote(note) {
  const clean = cleanNote(note);
  const rows = await sql`INSERT INTO frame_notes (id, body) VALUES (${ID}, ${JSON.stringify(clean)})
                         ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body, updated = now() RETURNING updated`;
  return { ...clean, updated: rows[0].updated };
}
