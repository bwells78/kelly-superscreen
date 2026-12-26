// Switching or unlinking the calendar or the album while a load for the old one is still running: nothing of the
// old one may be left in the database. Runs api/index.js against PGlite (Postgres, in-process) in place of Neon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

process.env.FRAME_TOKEN = 'test-key';
delete process.env.CALENDAR_URL;
delete process.env.ALBUM_URL;
const { useSql, SCHEMA } = await import('../lib/db.js');
const { linkedValue } = await import('../lib/settings.js');
const { albumKey, listKey } = await import('../lib/album.js');
const { default: api } = await import('../api/index.js');

// Neon's shape over PGlite: tagged queries that run when awaited, query(), and transaction(). PGlite is one
// connection, so everything goes through one queue and a transaction holds it until it ends.
const db = new PGlite();
let queue = Promise.resolve();
const exclusive = (fn) => { const run = queue.then(fn); queue = run.catch(() => {}); return run; };
const rows = (text, params) => db.query(text, params).then((r) => r.rows);
const tagged = (strings, values) => ({ text: strings.reduce((t, s, i) => `${t}$${i}${s}`), params: values });
function sql(strings, ...values) {
  const q = tagged(strings, values);
  return { ...q, then: (ok, fail) => exclusive(() => rows(q.text, q.params)).then(ok, fail) };
}
sql.query = (text, params = []) => exclusive(() => rows(text, params));
sql.transaction = (queries) => exclusive(async () => {
  await db.exec('BEGIN');
  try {
    const out = [];
    for (const q of queries) out.push(await rows(q.text, q.params));
    await db.exec('COMMIT');
    return out;
  } catch (err) {
    await db.exec('ROLLBACK');
    throw err;
  }
});
useSql(sql);

const call = (path, body) => api.fetch(new Request(`http://screen/api?path=${path}`, {
  method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer test-key', 'content-type': 'application/json' }, body: body && JSON.stringify(body),
})).then(async (r) => ({ status: r.status, data: await r.json() }));
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);
const cacheKeys = async () => (await sql.query('SELECT key FROM frame_cache ORDER BY key')).map((r) => r.key);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fresh(settings = {}) {
  for (const q of SCHEMA) await sql.query(q);
  for (const t of ['frame_cache', 'frame_settings', 'frame_pairing']) await sql.query(`DELETE FROM ${t}`);
  for (const [key, value] of Object.entries(settings)) await sql.query('INSERT INTO frame_settings (key, value) VALUES ($1, $2)', [key, JSON.stringify(value)]);
}
// A pairing that has been checked and is waiting for "Use this".
const checked = (code, kind, value, name) => sql.query(`INSERT INTO frame_pairing (code, kind, value, device, preview, expires, submitted)
  VALUES ($1, $2, $3, 'an iPhone', $4, now() + interval '10 minutes', now())`, [code, kind, value, JSON.stringify({ ok: true, name })]);

// Made-up links. The album is a legacy shared album, so its first step asks iCloud for its list (webstream).
const ALBUM_A = 'https://www.icloud.com/sharedalbum/#B0zFAKEALBUMAA';
const ALBUM_B = 'https://www.icloud.com/sharedalbum/#B0zFAKEALBUMBB';
const CAL_A = 'https://example.com/calendar-a.ics';
const CAL_B = 'https://example.com/calendar-b.ics';

// The internet, held up: iCloud's webstream and the calendar feeds wait until open() is called, so a load is
// caught half way. Everything else (the weather) isn't there.
function heldUp() {
  let open;
  const gate = new Promise((r) => { open = r; });
  const seen = [];
  const fetch = async (url, { body } = {}) => {
    const u = String(url);
    seen.push(u);
    if (u.endsWith('.ics')) {
      await gate;
      return new Response(`BEGIN:VCALENDAR\r\nX-WR-CALNAME:Test\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Lunch\r\nDTSTART:${new Date(Date.now() + 86400000).toISOString().replace(/[-:]|\.\d+/g, '')}\r\nDTEND:${new Date(Date.now() + 90000000).toISOString().replace(/[-:]|\.\d+/g, '')}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`, { status: 200 });
    }
    if (u.includes('sharedstreams')) {
      const path = u.split('/').pop();
      if (path === 'webstream') {
        await gate;
        const photos = Array.from({ length: 30 }, (_, i) => ({ photoGuid: `g${i}`, dateCreated: new Date(Date.UTC(2020, 0, 1) + i * 3600000).toISOString(),
          derivatives: { 342: { checksum: `t${i}`, width: '342', height: '256' }, 2048: { checksum: `f${i}`, width: '2048', height: '1536' } } }));
        return new Response(JSON.stringify({ streamName: 'Old album', photos }), { status: 200 });
      }
      const items = {};
      for (const g of JSON.parse(body).photoGuids) for (const c of [`t${g.slice(1)}`, `f${g.slice(1)}`]) items[c] = { url_location: 'cvws.icloud-content.com', url_path: `/${c}.jpg`, url_expiry: new Date(Date.now() + 1200000).toISOString() };
      return new Response(JSON.stringify({ items, locations: { 'cvws.icloud-content.com': { scheme: 'https', hosts: ['cvws.icloud-content.com'] } } }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };
  const waitFor = async (part) => { for (let i = 0; i < 400 && !seen.some((u) => u.includes(part)); i++) await sleep(5); assert.ok(seen.some((u) => u.includes(part)), `asked for ${part}`); };
  return { fetch, open, waitFor };
}
async function withNet(net, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = net.fetch;
  try { return await fn(); } finally { globalThis.fetch = real; }
}
const albumRows = (link) => cacheKeys().then((keys) => keys.filter((k) => k.includes(hash(link))));

test('the album unlinked while its photos are loading: nothing of it is left', async () => {
  await fresh({ photos_source: linkedValue(ALBUM_A, 'Old album', 'AAAAAA') });
  const net = heldUp();
  await withNet(net, async () => {
    const loading = call('album/load', { retry: false });
    await net.waitFor('webstream');
    assert.ok((await albumRows(ALBUM_A)).includes(albumKey(ALBUM_A)), 'the load had started writing (its lease)');
    const unlinked = await call('source/unlink', { kind: 'photos' });
    assert.equal(unlinked.status, 200);
    assert.equal(unlinked.data.sources.photos.set, false);
    net.open();
    assert.equal((await loading).status, 200);
  });
  assert.deepEqual(await albumRows(ALBUM_A), [], 'no row of the old album after its load finished');
  assert.deepEqual((await cacheKeys()).filter((k) => k.startsWith('album')), []);
});

test('the album switched while the old one is loading: only the new album is kept', async () => {
  await fresh({ photos_source: linkedValue(ALBUM_A, 'Old album', 'AAAAAA') });
  await checked('BBBBBB', 'photos', ALBUM_B, 'New album');
  // What the check of the new album kept, as pair/check does.
  await sql.query('INSERT INTO frame_cache (key, data) VALUES ($1, $2)', [listKey(ALBUM_B), JSON.stringify({ name: 'New album', host: 'p00-sharedstreams.icloud.com', at: Date.now(), items: [] })]);
  // A pairing from an earlier switch, still holding its link.
  await sql.query(`INSERT INTO frame_pairing (code, kind, value, expires, submitted) VALUES ('AAAAAA', 'photos', $1, now() - interval '1 hour', now())`, [ALBUM_A]);
  const net = heldUp();
  await withNet(net, async () => {
    const loading = call('album/load', { retry: false });
    await net.waitFor('webstream');
    const used = await call('source/use', { code: 'BBBBBB' });
    assert.equal(used.status, 200);
    assert.equal(used.data.sources.photos.code, 'BBBBBB');
    net.open();
    assert.equal((await loading).status, 200);
  });
  assert.deepEqual(await albumRows(ALBUM_A), [], 'no row of the old album after its load finished');
  assert.deepEqual(await albumRows(ALBUM_B), [listKey(ALBUM_B)], 'the new album’s list is kept');
  const links = await sql.query('SELECT code, value FROM frame_pairing ORDER BY code');
  assert.deepEqual(links, [{ code: 'AAAAAA', value: null }, { code: 'BBBBBB', value: ALBUM_B }], 'only the pairing of the link in use keeps it');
});

test('the calendar unlinked or switched while it is loading: nothing of the old one is left', async () => {
  // Unlinked: the state that started the load gets its answer, and writes nothing.
  await fresh({ calendar_source: linkedValue(CAL_A, 'Old calendar', 'AAAAAA') });
  let net = heldUp();
  await withNet(net, async () => {
    const reading = call('state');
    await net.waitFor('calendar-a');
    assert.equal((await call('source/unlink', { kind: 'calendar' })).status, 200);
    net.open();
    assert.equal((await reading).status, 200);
  });
  assert.deepEqual((await cacheKeys()).filter((k) => k.startsWith('cal:')), []);

  // Switched: the new calendar's copy (kept by its check) stays, the old one's never lands.
  await fresh({ calendar_source: linkedValue(CAL_A, 'Old calendar', 'AAAAAA') });
  await checked('BBBBBB', 'calendar', CAL_B, 'New calendar');
  await sql.query('INSERT INTO frame_cache (key, data) VALUES ($1, $2)', [`cal:${hash(CAL_B)}`, JSON.stringify({ name: 'New calendar', events: [] })]);
  net = heldUp();
  await withNet(net, async () => {
    const reading = call('state');
    await net.waitFor('calendar-a');
    const used = await call('source/use', { code: 'BBBBBB' });
    assert.equal(used.status, 200);
    assert.equal(used.data.sources.calendar.name, 'New calendar');
    net.open();
    assert.equal((await reading).status, 200);
  });
  assert.deepEqual((await cacheKeys()).filter((k) => k.startsWith('cal:')), [`cal:${hash(CAL_B)}`]);
});

test('a calendar from the env var: kept while in use, and nothing left when it is unlinked mid-load', async () => {
  process.env.CALENDAR_URL = CAL_A;
  try {
    await fresh();
    let net = heldUp();
    net.open();
    await withNet(net, async () => assert.equal((await call('state')).status, 200));
    assert.deepEqual((await cacheKeys()).filter((k) => k.startsWith('cal:')), [`cal:${hash(CAL_A)}`], 'the env var’s calendar is cached');

    await sql.query('DELETE FROM frame_cache');
    net = heldUp();
    await withNet(net, async () => {
      const reading = call('state');
      await net.waitFor('calendar-a');
      assert.equal((await call('source/unlink', { kind: 'calendar' })).data.sources.calendar.set, false);
      net.open();
      assert.equal((await reading).status, 200);
    });
    assert.deepEqual((await cacheKeys()).filter((k) => k.startsWith('cal:')), []);
  } finally {
    delete process.env.CALENDAR_URL;
  }
});

test('a load with nothing switched still keeps what it loaded', async () => {
  await fresh({ calendar_source: linkedValue(CAL_A, 'Calendar', 'AAAAAA'), photos_source: linkedValue(ALBUM_A, 'Album', 'AAAAAA') });
  const net = heldUp();
  net.open();
  await withNet(net, async () => {
    assert.equal((await call('state')).status, 200);
    assert.equal((await call('album/load', { retry: false })).status, 200);
  });
  const keys = await cacheKeys();
  assert.ok(keys.includes(`cal:${hash(CAL_A)}`), 'the calendar is cached');
  assert.ok(keys.includes(listKey(ALBUM_A)) && keys.includes(albumKey(ALBUM_A)), 'the album’s list and row are kept');
});

test('the look is saved with when it was picked: the screen’s clock, or the server’s when a page sends none', async () => {
  await fresh();
  const { saveSetting, loadSettings } = await import('../lib/settings.js');
  const picked = Date.parse('2026-12-25T03:00:00Z');
  await saveSetting('appearance', { mode: 'light', at: picked });
  assert.deepEqual((await loadSettings()).settings.appearance, { mode: 'light', at: picked });
  const before = Date.now();
  await saveSetting('appearance', { mode: 'dark' });
  const { at, mode } = (await loadSettings()).settings.appearance;
  assert.equal(mode, 'dark');
  assert.ok(at >= before && at <= Date.now(), 'stamped by the server');
  await saveSetting('appearance', { mode: 'sepia', at: 5 });
  assert.deepEqual((await loadSettings()).settings.appearance, { mode, at }, 'nothing changes for a look that doesn’t exist');
});
