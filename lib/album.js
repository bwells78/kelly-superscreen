// The shared album's photos, kept in frame_cache a part at a time.
//
// A big album can't be loaded inside one request. iCloud takes most of a minute to list 4,000 photos and about as
// long again to hand over their image addresses, the function stops at 60 seconds, and an answer can't be bigger than
// 4.5 MB. So the work is done in steps (albumStep). Each fits in one call with room to spare, keeps what it got, and
// says whether there is more to do; the screen calls album/load until there isn't (albumPhotos in public/js/core.js).
// A step that fails is counted, and after MAX_FAILS in a row with nothing gained the album says so: Settings shows
// the reason instead of "Loading photos", and the screen tries again later by itself.
//
//   albumlist:<album>            the list of photos, without addresses (legacy albums; the link check keeps it too)
//   album:<album>                what is known: the parts in use, a refresh under way, the last error
//   albumpart:<album>:<gen>:<n>  PART photos with their addresses
//
// A refresh writes a new set of parts (a generation) beside the one in use and swaps it in when it is complete, so
// the screen never reads a half-refreshed album. The state carries only the generation's name and a count. The
// photos go to the screen in calls of their own (albumPage), a few parts each, so the state stays small and no
// answer comes near the size limit however big the album is.
//
// iCloud's image addresses stop working 20 minutes after they are asked for (measured Dec 2026; a dead one answers
// 401). A generation's addresses are therefore only its first ones: a legacy album is never loaded again just
// because they have aged. A page goes out without them once they are dead, and the screen asks for the addresses
// of the few photos it is about to show (albumUrls), which needs the album's list and one quick call to iCloud.
import { createHash } from 'node:crypto';
import { albumToken, isLegacyAlbum, relistAlbum, sameList, assetUrls, legacyPhotos, loadAlbum, LIST_AGE, URL_BATCH, MIN_BATCH } from './photos.js';

const MIN = 60000;
export const PART = 500;          // photos in one stored part
export const PAGE = 3;            // parts in one answer to the screen: about 1.5 MB with addresses, 0.2 MB without
export const URLS_MAX = 120;      // photos in one request for addresses (albumUrls)
const URLS_BATCH = 40;            // of which this many go to iCloud in one request (about 45 ms a photo), side by side
const URLS_BUDGET = 20000;
const SPARE = 2 * MIN;            // a page's addresses go out only with this much life left
// CloudKit albums have no way to ask for a few addresses, so the whole album is loaded again as they age:
export const ALBUM_AGE = 40 * MIN; // addresses that don't say when they expire are asked for again this often
const EXPIRY_MARGIN = 25 * MIN;   // ones that do, this long before (the screen asks the state every 15 minutes)
const REST = 10 * MIN;            // never refreshed more often than this, whatever the expiry says
const MAX_AGE = 12 * 60 * MIN;
const BUILD_AGE = 20 * MIN;       // a refresh left unfinished this long starts again: its first addresses are ageing
export const MAX_FAILS = 3;
// Time, from the start of the request. Listing can't be split up, so it gets nearly all of it. Addresses come a part
// at a time: a step stops starting parts at the soft limit (sooner for the first load, so the screen can show how
// far it has got) and no request to iCloud runs past the hard one, which leaves time to save.
const LIST_BUDGET = 52000;
const SOFT = 36000;
const SOFT_FIRST = 11000;
const HARD = 46000;
const PART_MS = 6000;
const LEASE = 70000;              // one loader at a time: a second screen waits instead of doing the same work

const NONE_ERR = 'No photos found in that album.';
const SLOW_ERR = 'iCloud took too long to answer.';

const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);
export const albumKey = (url) => `album:${hash(url)}`;
export const listKey = (url) => `albumlist:${hash(url)}`;
const partsKey = (url) => `albumpart:${hash(url)}:`;
export const partKey = (url, gen, n) => `${partsKey(url)}${gen}:${n}`;
// Everything kept for an album: its row, its list and its parts.
export const albumRows = (url) => ({ keys: [albumKey(url), listKey(url)], prefix: partsKey(url) });

function photosDue(meta, now, legacy) {
  const live = meta.live;
  if (!live || meta.due) return true;
  if (legacy) return false;
  const age = now - live.at;
  if (age < REST) return false;
  if (age >= MAX_AGE) return true;
  return live.expires ? live.expires - now < EXPIRY_MARGIN : age >= ALBUM_AGE;
}
const listDue = (meta, now) => !!meta.list && now - Math.max(meta.list.at || 0, meta.list.tried || 0) >= LIST_AGE;
const progress = (meta) => (meta.build ? { done: Math.min(meta.build.done * PART, meta.build.total), total: meta.build.total } : {});

// What the state says about the album, from the album's row alone (no photos are read).
export function albumInfo(meta, legacy, now = Date.now()) {
  const m = meta || {};
  const failed = !!m.error;
  return {
    name: m.name || '', gen: m.live?.gen || '', count: m.live?.count || 0,
    // When iCloud last answered about the album: its photos loaded, or its list read again.
    updated: m.live ? new Date(Math.max(m.live.at, (legacy && m.list?.at) || 0)) : null,
    ok: !!m.live && !failed, loading: !m.live && !failed, error: failed ? m.error.message : '',
    progress: !m.live && m.build ? progress(m) : null,
    due: photosDue(m, now, legacy) || (legacy && listDue(m, now)),
  };
}

// One step of loading or refreshing the album. Answers { more } when the screen should call again at once,
// { changed } when the photos in use changed, { failed, error } when it has given up for now, and { busy } when
// another call is already at work. `retry` (someone tapped Try again) forgets earlier failures.
export async function albumStep(url, store, { started = Date.now(), retry = false } = {}) {
  const key = albumKey(url);
  const meta = (await store.head(key)) || {};
  if (meta.lease > Date.now()) return { more: true, busy: true, ...progress(meta) };
  if (retry) Object.assign(meta, { fails: 0, error: null });
  const save = () => store.set(key, meta);
  meta.lease = Date.now() + LEASE;
  await save();
  let out;
  try {
    out = await (isLegacyAlbum(url) ? legacyStep(url, store, meta, save, started) : cloudKitStep(url, store, meta, save, started));
  } catch (err) {
    console.error(`album: ${err.message}`);
    meta.fails = (meta.fails || 0) + 1;
    const again = !!(err.slow || err.smaller) && meta.fails < MAX_FAILS;
    if (!again) meta.error = { message: err.slow ? SLOW_ERR : err.message, at: Date.now() };
    out = { more: again, failed: !again, error: again ? '' : meta.error.message, ...progress(meta) };
  }
  meta.lease = 0;
  await save();
  return out;
}

async function legacyStep(url, store, meta, save, started) {
  let list = await store.get(listKey(url));
  if (!list?.items?.length) {
    // Never listed: linked before lists were kept, or the link is the env var's. Nothing can load until it is.
    list = await relistAlbum(url, null, started + LIST_BUDGET);
    if (!list.items.length) throw new Error(NONE_ERR);
    await store.set(listKey(url), list);
    Object.assign(meta, { name: list.name, list: { at: list.at, tried: list.at }, fails: 0, error: null });
    return { more: true, done: 0, total: list.items.length };
  }
  if (!meta.list) meta.list = { at: list.at, tried: list.at };
  // Photos first: a list that is due for another look never holds up photos the screen is waiting for.
  if (photosDue(meta, Date.now(), true)) return build(url, store, meta, save, list, started);
  if (!listDue(meta, Date.now())) return { changed: false };

  let fresh;
  try {
    fresh = await relistAlbum(url, list, started + LIST_BUDGET);
  } catch (err) {
    // The list in use still works. iCloud is usually quick the second time it's asked, so ask once more straight
    // away; after that, leave it until the list is next due.
    console.error(`album list: ${err.message}`);
    const slow = (meta.list.slow || 0) + 1;
    meta.list = slow < 2 && err.slow ? { ...meta.list, slow } : { ...meta.list, slow: 0, tried: Date.now() };
    return slow < 2 && err.slow ? { more: true } : { changed: false };
  }
  meta.list = { at: Date.now(), tried: Date.now() };
  if (sameList(fresh, list)) return { changed: false };
  await store.set(listKey(url), fresh);
  Object.assign(meta, { name: fresh.name, due: true });
  return { more: true };
}

// Asks for the image addresses of as many parts as fit in this call, and keeps each part as it arrives.
async function build(url, store, meta, save, list, started) {
  let b = meta.build;
  if (!b || b.listAt !== list.at || Date.now() - b.started > BUILD_AGE) {
    const total = list.items.length;
    b = { gen: Date.now().toString(36), listAt: list.at, total, parts: Math.ceil(total / PART), done: 0, count: 0, expires: null, size: b?.size || meta.size || URL_BATCH, started: Date.now() };
  }
  Object.assign(meta, { build: b, name: list.name });
  const token = albumToken(url);
  const soft = started + (meta.live ? SOFT : SOFT_FIRST);
  for (let first = true; b.done < b.parts && (first || Date.now() + PART_MS < soft); first = false) {
    const items = list.items.slice(b.done * PART, (b.done + 1) * PART);
    let urls;
    try {
      urls = await assetUrls(list.host, token, items.map((p) => p.g), { deadline: started + HARD, size: b.size });
    } catch (err) {
      // Too slow, or refused: ask for fewer photos in each request from now on.
      if ((err.slow || err.status) && b.size > MIN_BATCH) { b.size = Math.max(MIN_BATCH, Math.floor(b.size / 2)); err.smaller = true; }
      throw err;
    }
    const { photos, expires } = legacyPhotos(items, urls);
    await store.set(partKey(url, b.gen, b.done), { photos });
    b.done++;
    b.count += photos.length;
    if (expires && (!b.expires || expires < b.expires)) b.expires = expires;
    Object.assign(meta, { fails: 0, error: null });
    await save();
  }
  if (b.done < b.parts) return { more: true, ...progress(meta) };
  if (!b.count) {
    meta.build = null;
    throw new Error(NONE_ERR);
  }
  return swap(url, store, meta, save, { gen: b.gen, count: b.count, parts: b.parts, expires: b.expires }, b.size);
}

// CloudKit albums come in one go (lib/photos.js pages through them inside the time it's given).
async function cloudKitStep(url, store, meta, save, started) {
  if (!photosDue(meta, Date.now(), false)) return { changed: false };
  const album = await loadAlbum(url, { deadline: started + SOFT });
  const gen = Date.now().toString(36);
  const parts = Math.ceil(album.photos.length / PART);
  for (let n = 0; n < parts; n++) await store.set(partKey(url, gen, n), { photos: album.photos.slice(n * PART, (n + 1) * PART) });
  meta.name = album.name;
  return swap(url, store, meta, save, { gen, count: album.photos.length, parts, expires: album.expires || null });
}

// The new parts become the ones in use, then the old ones go.
async function swap(url, store, meta, save, live, size) {
  Object.assign(meta, { live: { ...live, at: Date.now() }, build: null, due: false, fails: 0, error: null, ...(size ? { size } : {}) });
  await save();
  await store.drop(partsKey(url), `${partsKey(url)}${live.gen}:`);
  return { changed: true, count: live.count };
}

// Some of the photos in use, for the screen: PAGE parts from part `from`. `stale` means that generation has been
// replaced (the screen asks the state which one is in use now). The photos carry their image addresses (t, u) only
// while those still work, with `ttl`, how many milliseconds they have left; after that the screen asks albumUrls.
export async function albumPage(url, store, gen, from = 0) {
  const live = ((await store.head(albumKey(url))) || {}).live;
  if (!live || live.gen !== gen) return { stale: true, gen: live?.gen || '' };
  const first = Math.max(0, Math.floor(+from) || 0);
  const keys = [];
  for (let n = first; n < Math.min(live.parts, first + PAGE); n++) keys.push(partKey(url, gen, n));
  const rows = await store.many(keys);
  if (rows.length < keys.length) return { stale: true, gen: live.gen };
  const at = (k) => keys.indexOf(k);
  const photos = rows.sort((a, b) => at(a.key) - at(b.key)).flatMap((r) => r.data.photos);
  const next = first + PAGE < live.parts ? first + PAGE : null;
  const ttl = (live.expires || live.at + ALBUM_AGE) - Date.now();
  if (ttl > SPARE) return { gen, photos, next, ttl };
  return { gen, photos: photos.map(({ t, u, ...p }) => p), next };
}

// Image addresses for a few of the album's photos, asked of iCloud now: { urls: { id: { t, u } }, ttl }, where ttl
// is how many milliseconds they will work for. Photos that aren't in the album's list are left out, and so is
// everything when the album has no list to look them up in (a CloudKit album: its addresses come with its photos).
export async function albumUrls(url, store, ids, { deadline = Date.now() + URLS_BUDGET } = {}) {
  const want = [...new Set((Array.isArray(ids) ? ids : []).map(String))].slice(0, URLS_MAX);
  if (!want.length || !isLegacyAlbum(url)) return { urls: {}, ttl: 0 };
  const list = await store.items(listKey(url), want);
  if (!list?.items?.length) return { urls: {}, ttl: 0 };
  const found = await assetUrls(list.host, albumToken(url), list.items.map((p) => p.g), { deadline, size: URLS_BATCH });
  const { photos, expires } = legacyPhotos(list.items, found);
  return { urls: Object.fromEntries(photos.map((p) => [p.id, { t: p.t, u: p.u }])), ttl: expires ? expires - Date.now() : 0 };
}

// Loads the album's photos again at the next step, keeping the ones in use until the new ones are complete.
export async function albumRefresh(url, store) {
  const meta = await store.head(albumKey(url));
  if (meta) await store.set(albumKey(url), { ...meta, due: true });
}
