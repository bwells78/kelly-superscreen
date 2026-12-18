import { neon } from '@neondatabase/serverless';

// Every table is prefixed frame_, so it's safe to share a database with other projects.
export const sql = neon(process.env.DATABASE_URL);

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS frame_items (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    list       text NOT NULL CHECK (list IN ('shopping', 'todo')),
    text       text NOT NULL,
    done       boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    done_at    timestamptz
  )`,
  `CREATE TABLE IF NOT EXISTS frame_lanes (
    uid     text PRIMARY KEY,
    lane    text NOT NULL,
    title   text,
    updated timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS frame_notes (
    id           bigserial PRIMARY KEY,
    kind         text NOT NULL,
    title        text,
    body         text,
    who          text,
    urgent       boolean NOT NULL DEFAULT false,
    created_at   timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL,
    dismissed_at timestamptz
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
