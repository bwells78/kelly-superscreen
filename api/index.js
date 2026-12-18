// Single API function. vercel.json rewrites /api/<path> here as ?path=<path>.
import { timingSafeEqual } from 'node:crypto';
import { sql, cached, cacheGet, ensureSchema } from '../lib/db.js';
import { loadCalendars, laneEvents, todayInTz } from '../lib/calendar.js';
import { loadWeather } from '../lib/weather.js';
import { jokeOfTheDay } from '../lib/joke.js';
import { loadAlbum } from '../lib/photos.js';
import { postNote, activeNotes, dismissNote } from '../lib/notes.js';
import { upcomingBirthdays, saveBirthdays, allBirthdays, deleteBirthday } from '../lib/birthdays.js';
import { listItems, addItem, toggleItem, deleteItem, clearChecked, useTodoist } from '../lib/lists.js';
import { PEOPLE, FAMILY, COUNTDOWNS, USUALS, CHORES, TZ, HOME, HOUSEHOLD } from '../lib/config.js';

const MIN = 60000;
const VERSION = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || 'dev';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// Your AI assistant gets its own key that can only post notes (see docs/ai-inbox.md).
function inboxAuthorized(request, url) {
  const given = Buffer.from((request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') || url.searchParams.get('k') || '');
  const expected = Buffer.from(process.env.INBOX_TOKEN || '');
  return expected.length > 0 && given.length === expected.length && timingSafeEqual(given, expected);
}

function authorized(request) {
  const header = request.headers.get('authorization') || '';
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ''));
  return [process.env.FRAME_TOKEN, process.env.CRON_SECRET].filter(Boolean).some((secret) => {
    const expected = Buffer.from(secret);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const settle = async (p, fallback = null) => { try { return await p; } catch (err) { console.error(err.message); return fallback; } };

async function state() {
  const today = todayInTz();
  const birthdays = await settle(upcomingBirthdays(today), []);
  const [cal, weather, joke, items, photos, lanes, notes] = await Promise.all([
    settle(cached('calendars', 10 * MIN, loadCalendars), { byCal: {}, errors: ['calendar unavailable'] }),
    settle(cached('weather', 15 * MIN, loadWeather)),
    settle(jokeOfTheDay(today)),
    settle(listItems(), []),
    process.env.ALBUM_URL ? settle(cached('photos', 6 * 60 * MIN, () => loadAlbum(process.env.ALBUM_URL)), []) : [],
    settle(sql`SELECT uid, lane FROM frame_lanes`, []),
    settle(activeNotes(), { digest: null, reminders: [] }),
  ]);
  return {
    version: VERSION, today, tz: TZ, place: HOME.name, household: HOUSEHOLD,
    people: PEOPLE, family: FAMILY,
    events: laneEvents(cal.byCal || {}, Object.fromEntries(lanes.map((r) => [r.uid, r.lane]))),
    calendars: { configured: cal.configured || 0, errors: cal.errors || [] },
    weather, items, usuals: USUALS, chores: CHORES, listsLive: useTodoist(),
    joke: joke && { setup: joke.setup, punchline: joke.punchline, emoji: joke.emoji },
    countdowns: COUNTDOWNS.filter((c) => c.date >= today),
    photos, notes,
    birthdays: birthdays.map(({ name, date, in: n, turns }) => ({ name, date, in: n, turns })),
  };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.searchParams.get('path') || '';
    if (path === 'version') return json({ version: VERSION });
    if (path === 'inbox' && request.method === 'POST') {
      if (!inboxAuthorized(request, url)) return json({ error: 'unauthorized' }, 401);
      try {
        await ensureSchema();
        const ct = request.headers.get('content-type') || '';
        const body = ct.includes('json') ? await request.json() : Object.fromEntries(await request.formData());
        const id = await postNote(body);
        if (!ct.includes('json')) return new Response('<!doctype html><meta name=viewport content="width=device-width"><body style="font:20px system-ui;padding:40px">Posted to the screen. ✓</body>', { headers: { 'Content-Type': 'text/html' } });
        return json({ ok: true, id });
      } catch (err) { return json({ error: err.message }, 400); }
    }
    if (!authorized(request)) return json({ error: 'unauthorized' }, 401);

    try {
      // List calls go straight to Todoist; skipping the schema check keeps them off the database.
      if (!(path.startsWith('items') && useTodoist())) await ensureSchema();
      if (path === 'state' && request.method === 'GET') return json(await state());
      if (path === 'items' && request.method === 'GET') return json({ items: await listItems() });

      if (path === 'items' && request.method === 'POST') {
        const { list, text } = await request.json();
        const clean = String(text || '').trim().slice(0, 120);
        if (!['shopping', 'todo'].includes(list) || !clean) return json({ error: 'bad item' }, 400);
        await addItem(list, clean); // no-op if it's already on the list
        return json({ items: await listItems() });
      }
      if (path === 'items/toggle' && request.method === 'POST') {
        const { id } = await request.json();
        await toggleItem(String(id));
        return json({ items: await listItems() });
      }
      if (path === 'items/clear' && request.method === 'POST') {
        const { list } = await request.json();
        if (!['shopping', 'todo'].includes(list)) return json({ error: 'bad list' }, 400);
        await clearChecked(list);
        return json({ items: await listItems() });
      }
      if (path === 'items/delete' && request.method === 'POST') {
        const { id } = await request.json();
        await deleteItem(String(id));
        return json({ items: await listItems() });
      }
      if (path === 'notes/dismiss' && request.method === 'POST') {
        const { id } = await request.json();
        await dismissNote(id);
        return json({ notes: await activeNotes() });
      }
      if (path === 'lane' && request.method === 'POST') {
        const { uid, lane, title } = await request.json();
        if (!uid) return json({ error: 'missing uid' }, 400);
        if (lane === 'auto') await sql`DELETE FROM frame_lanes WHERE uid = ${uid}`;
        else if (PEOPLE.some((p) => p.id === lane)) {
          await sql`INSERT INTO frame_lanes (uid, lane, title) VALUES (${uid}, ${lane}, ${String(title || '').slice(0, 200)})
                    ON CONFLICT (uid) DO UPDATE SET lane = EXCLUDED.lane, updated = now()`;
        } else return json({ error: 'bad lane' }, 400);
        return json(await state());
      }
      if (path === 'birthdays' && request.method === 'GET') return json({ birthdays: await allBirthdays() });
      if (path === 'birthdays' && request.method === 'POST') {
        const body = await request.json();
        if (body.delete) await deleteBirthday(String(body.delete));
        if (Array.isArray(body.birthdays)) await saveBirthdays(body.birthdays);
        return json({ birthdays: await allBirthdays() });
      }
      if (path === 'refresh' && request.method === 'POST') {
        await sql`DELETE FROM frame_cache WHERE key IN ('calendars', 'weather', 'photos')`;
        return json(await state());
      }
      if (path === 'debug') {
        const cal = await cacheGet('calendars');
        return json({ calendars: cal && { updated: cal.updated, errors: cal.data.errors, counts: Object.fromEntries(Object.entries(cal.data.byCal).map(([k, v]) => [k, v.length])) } });
      }
      return json({ error: 'not found' }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: err.message }, 500);
    }
  },
};
