import { neon } from '@neondatabase/serverless';

// Every table is prefixed frame_, so it's safe to share a database with other projects.
export let sql = neon(process.env.DATABASE_URL);
// For tests: a stand-in with the same shape (tagged queries, query() and transaction()).
export const useSql = (stand) => { sql = stand; };

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS frame_items (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    list       text NOT NULL CHECK (list IN ('shopping', 'todo')),
    text       text NOT NULL,
    done       boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    done_at    timestamptz
  )`,
  `CREATE TABLE IF NOT EXISTS frame_birthdays (
    id     bigserial PRIMARY KEY,
    name   text NOT NULL UNIQUE,
    month  smallint NOT NULL,
    day    smallint NOT NULL,
    year   smallint,
    who    text NOT NULL DEFAULT 'family',
    note   text,
    source text
  )`,
  `CREATE TABLE IF NOT EXISTS frame_cache (
    key     text PRIMARY KEY,
    data    jsonb NOT NULL,
    updated timestamptz NOT NULL DEFAULT now()
  )`,
  // Choices made on the screen (appearance, place, the calendar and album links…). They win over
  // lib/config.js and the env vars, which stay the defaults. Links in here are never sent to the screen.
  `CREATE TABLE IF NOT EXISTS frame_settings (
    key     text PRIMARY KEY,
    value   jsonb NOT NULL,
    updated timestamptz NOT NULL DEFAULT now()
  )`,
  // Favorites and hidden photos: kind is 'verse', 'photo' or 'hidden'.
  `CREATE TABLE IF NOT EXISTS frame_flags (
    kind    text NOT NULL,
    key     text NOT NULL,
    data    jsonb,
    created timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, key)
  )`,
  // Verses the family added. show is 'mix' (joins the daily rotation), 'date' (every year on show_date's
  // month and day) or 'today' (once, on show_date). label is an optional reason ("First day of school").
  // The text is kept exactly as added.
  `CREATE TABLE IF NOT EXISTS frame_verses (
    id          bigserial PRIMARY KEY,
    ref         text NOT NULL,
    text        text NOT NULL,
    translation text,
    who         text,
    show        text NOT NULL DEFAULT 'mix',
    show_date   date,
    label       text,
    created     timestamptz NOT NULL DEFAULT now()
  )`,
  // Short-lived codes for sending a link (or a verse reference) to the screen from a phone.
  `CREATE TABLE IF NOT EXISTS frame_pairing (
    code      text PRIMARY KEY,
    kind      text NOT NULL,
    value     text,
    device    text,
    preview   jsonb,
    created   timestamptz NOT NULL DEFAULT now(),
    expires   timestamptz NOT NULL,
    submitted timestamptz
  )`,
  // The household note on Home (id 'home'). body is the note as data: lines of text with bold, italic and
  // underline runs, bullets and alignment (see public/js/note.js). Never HTML.
  `CREATE TABLE IF NOT EXISTS frame_notes (
    id      text PRIMARY KEY,
    body    jsonb NOT NULL,
    updated timestamptz NOT NULL DEFAULT now()
  )`,
  // Only the link in use is kept (forget, in api/index.js). These clear a link kept under 'previous' and the links
  // in finished pairings, from before that; they run with the tables, so they cost no wake-up of their own.
  `UPDATE frame_settings SET value = value - 'previous' WHERE key IN ('calendar_source', 'photos_source') AND value ? 'previous'`,
  `UPDATE frame_pairing SET value = NULL WHERE kind IN ('calendar', 'photos') AND expires <= now() AND value IS NOT NULL`,
];

// Tables are created on first use, so there's no migration step.
let ready;
export const ensureSchema = () => (ready ||= (async () => { for (const q of SCHEMA) await sql.query(q); })().catch((e) => { ready = null; throw e; }));

export async function cacheGet(key) {
  const rows = await sql`SELECT data, updated FROM frame_cache WHERE key = ${key}`;
  return rows[0] ? { data: rows[0].data, updated: new Date(rows[0].updated) } : null;
}

export async function cacheSet(key, data) {
  await sql`INSERT INTO frame_cache (key, data, updated) VALUES (${key}, ${JSON.stringify(data)}, now())
            ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated = now()`;
}

// Returns the cached value if it's younger than maxAgeMs, otherwise refreshes it.
// If the refresh fails, the last good value is kept and served.
export async function cached(key, maxAgeMs, load) {
  const hit = await cacheGet(key);
  if (hit && Date.now() - hit.updated.getTime() < maxAgeMs) return hit.data;
  try {
    const data = await load(hit?.data);
    await cacheSet(key, data);
    return data;
  } catch (err) {
    console.error(`refresh ${key} failed:`, err.message);
    if (hit) return hit.data;
    throw err;
  }
}

// Like cached(), but also reports when the value was last fetched and whether the last try failed. set writes the
// fresh value (cacheForSource, for a calendar's, writes it only while its link is still the one in use).
export async function cachedWithMeta(key, maxAgeMs, load, set = cacheSet) {
  const hit = await cacheGet(key);
  if (hit && Date.now() - hit.updated.getTime() < maxAgeMs) return { data: hit.data, updated: hit.updated, ok: true };
  try {
    const data = await load(hit?.data);
    await set(key, data);
    return { data, updated: new Date(), ok: true };
  } catch (err) {
    console.error(`refresh ${key} failed:`, err.message);
    if (hit) return { data: hit.data, updated: hit.updated, ok: false, error: err.message };
    throw err;
  }
}
