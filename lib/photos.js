// Apple iCloud Shared Album → list of photos.
// Legacy shares use the sharedstreams web API; newer ones use CloudKit Web Services on
// photos.icloud.com. Both need Public Website on. Unofficial and could change; the last
// good list is kept if a fetch fails. Image URLs expire, so the list is refreshed often.

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const b62 = (s) => [...s].reduce((n, c) => n * 62 + BASE62.indexOf(c), 0);

const PUBLIC_ERR = 'That album isn’t shared publicly, or the link is wrong.';
const CK_HOST = 'https://ckdatabasews.icloud.com';
const CK_CONTAINER = 'com.apple.photos.cloud';
const CK_QUERY = 'CPLAssetAndMasterByAssetDateWithoutHiddenOrDeleted';
const CK_CLIENT_QS = 'clientBuildNumber=2646Build24&clientMasteringNumber=2646Build24';
const WEB_FILE = { 'public.jpeg': '.jpg', 'public.png': '.png', 'com.apple.quicktime-movie': '.mov', 'public.mpeg-4': '.mp4' };
const PHOTO_RES = ['JPEGThumb', 'JPEGMed', 'JPEGLarge', 'JPEGFull', 'Original'];

// CloudKit shortGUIDs in shared album links are always 25 URL-safe base64 characters.
export function isCloudKitAlbumToken(token) {
  const t = String(token || '');
  return t.length === 25 && /^[A-Za-z0-9_-]+$/.test(t);
}

// Legacy sharedstreams tokens are short (~14–16) base62 strings with no "-" or "_".
export function isLegacyAlbumToken(token) {
  const t = String(token || '');
  if (isCloudKitAlbumToken(t)) return false;
  return t.length >= 10 && t.length <= 16 && /^[A-Za-z0-9]+$/.test(t);
}

// Public www.icloud.com/sharedalbum/#… pages load sharedstreams webstream (even for long hash tokens).
// photos.icloud.com/shared/album/{25-char} uses CloudKit instead.
export function usesLegacySharedStreams(shareUrl, token) {
  const s = String(shareUrl || '');
  if (/icloud\.com\/sharedalbum\//i.test(s) && s.includes('#')) return true;
  if (isLegacyAlbumToken(token)) return true;
  if (isCloudKitAlbumToken(token) && /\/shared\/album\//i.test(s)) return false;
  if (!isCloudKitAlbumToken(token) && token.length > 16) return true;
  return false;
}

// Extract the album token from either link form (or return null).
export function albumToken(url) {
  const s = String(url || '').trim();
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (/photos\.icloud\.com/i.test(u.host)) {
      const m = u.pathname.match(/\/shared\/album\/([^/]+)/i);
      if (m) return m[1];
    }
    if (/share\.icloud\.com/i.test(u.host)) {
      const m = u.pathname.match(/\/photos\/([^/]+)/i);
      if (m) return m[1];
    }
    if (/sharedalbum/i.test(u.pathname) && u.hash) {
      const tok = u.hash.slice(1).split(/[;?#]/)[0];
      if (tok) return tok;
    }
    if (/icloudlinks/i.test(u.hash || u.pathname)) {
      const m = (u.hash || u.pathname).match(/icloudlinks\/([^/?#]+)/i);
      if (m) return m[1];
    }
  } catch { /* fall through */ }
  const m = s.match(/icloud\.com\/sharedalbum\/(?:[a-z-]+\/)?#([A-Za-z0-9_-]+)/i)
    || s.match(/share\.icloud\.com\/photos\/([A-Za-z0-9_-]+)/i)
    || s.match(/icloudlinks\/([A-Za-z0-9_-]+)/i);
  return m ? m[1] : null;
}

function hostFor(token) {
  const n = token[0] === 'A' ? b62(token[1]) : b62(token.slice(1, 3));
  return `p${String(n).padStart(2, '0')}-sharedstreams.icloud.com`;
}

const icloudHeaders = { 'Content-Type': 'text/plain', Origin: 'https://www.icloud.com', 'User-Agent': 'Mozilla/5.0 superscreen/2.0' };

// The API function stops at 60 seconds (vercel.json), and it still has to write to the database after
// iCloud answers. Every iCloud call gets the time left before this deadline, never more.
export const ICLOUD_BUDGET = 46000;
const SLOW_ERR = 'iCloud is slow to answer right now.';
const LOADING_ERR = 'The album’s photos are still loading.';
const LIST_FRESH = 10 * 60000; // a check reuses a list this new (asking again, or the same album sent twice)
// Image addresses are asked for a few photos at a time. iCloud takes about 16 ms for each photo in a request
// (measured: 100 in 2 s, 500 in 8 s, 2,000 in more than 30 s) and doesn't slow down when several requests run
// side by side, so many small requests at once are both quicker and further from any timeout than a few big ones.
export const URL_BATCH = 100;
export const MIN_BATCH = 25;
const URL_PARALLEL = 6;

// An error worth trying again in a minute: iCloud was slow, or a big album is still loading.
export function slowError(message = SLOW_ERR) {
  const err = new Error(message);
  err.slow = true;
  return err;
}

const timeLeft = (deadline) => (deadline ? deadline - Date.now() : Infinity);

async function postLegacy(host, token, path, body, { hops = 0, timeoutMs = 20000, deadline } = {}) {
  const ms = Math.min(timeoutMs, timeLeft(deadline));
  if (ms < 1000) throw slowError();
  try {
    const res = await fetch(`https://${host}/${token}/sharedstreams/${path}`, {
      method: 'POST',
      redirect: 'manual',
      headers: icloudHeaders,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    });
    if (res.status === 330 && hops < 2) {
      const j = await res.json().catch(() => ({}));
      const next = j['X-Apple-MMe-Host'] || res.headers.get('x-apple-mme-host');
      if (next) return postLegacy(next, token, path, body, { hops: hops + 1, timeoutMs, deadline });
    }
    if (res.status === 404) throw new Error(PUBLIC_ERR);
    if (!res.ok) throw Object.assign(new Error(`iCloud answered ${res.status}.`), { status: res.status });
    return { host, data: await res.json() };
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') throw slowError();
    // The connection itself failed (fetch says only "fetch failed"): worth trying again, like a slow answer.
    if (err instanceof TypeError && /fetch/i.test(err.message)) throw slowError('Couldn’t reach iCloud.');
    throw err;
  }
}

// Pick the derivative closest to (but not below) a target width, else the biggest.
function pickDerivative(derivs, target) {
  const list = Object.values(derivs || {}).filter((d) => d && d.checksum && +d.width > 0).sort((a, b) => a.width - b.width);
  return list.find((d) => +d.width >= target) || list[list.length - 1];
}

function pickSized(list, target) {
  const sorted = list.filter((d) => d.width > 0).sort((a, b) => a.width - b.width);
  return sorted.find((d) => d.width >= target) || sorted[sorted.length - 1];
}

// A thumbnail is cropped to fill a box no bigger than Settings' album tiles (152×128), so it's the smallest picture
// whose shorter side is THUMB_SIDE, else the biggest. Chosen by width, a portrait photo's thumbnail (257×342) was
// too narrow and its full-size picture (1-2 MB) was used.
export const THUMB_SIDE = 128;
export function pickThumb(derivs) {
  const list = derivs.filter((d) => +d.width > 0).sort((a, b) => a.width * (a.height || a.width) - b.width * (b.height || b.width));
  return list.find((d) => Math.min(+d.width, +d.height || +d.width) >= THUMB_SIDE) || list[list.length - 1];
}

// Bumped when legacyList picks differently, so a saved list counts as changed and the album is rebuilt once.
export const LIST_FORMAT = 2;

// Legacy albums load in two parts. The list of photos (one "webstream" call) can take iCloud most of a minute
// for a big album the first time it's asked, so it is kept (see onList). The image addresses expire, so they're
// asked for again each refresh, URL_BATCH photos a call (see lib/album.js, which keeps them a part at a time).
export function legacyList(stream, host) {
  const items = [];
  for (const p of stream.photos || []) {
    if (p.mediaAssetType === 'video' || !p.derivatives) continue;
    const full = pickDerivative(p.derivatives, 1600);
    if (!full) continue;
    const thumb = pickThumb(Object.values(p.derivatives).filter((d) => d && d.checksum));
    items.push({
      g: p.photoGuid, t: thumb.checksum, f: full.checksum, w: +full.width, h: +full.height,
      d: Date.parse(p.dateCreated || p.batchDateCreated) || null,
      by: p.contributorFirstName || (p.contributorFullName || '').split(' ')[0] || '',
    });
  }
  items.sort((a, b) => (b.d || 0) - (a.d || 0));
  return { v: LIST_FORMAT, name: stream.streamName || 'Shared album', host, at: Date.now(), items };
}

// The list is only ever asked for whole (streamCtag null). Sending the last streamCtag gets an empty answer when
// nothing changed, but after that iCloud answers this server's whole-list requests with no photos too, so it's
// never sent. An empty answer never replaces photos already known.
async function currentList(token, saved, deadline, maxAge) {
  if (saved?.items?.length && Date.now() - saved.at < maxAge) return saved;
  const { host, data } = await postLegacy(hostFor(token), token, 'webstream', { streamCtag: null }, { timeoutMs: 60000, deadline });
  const list = legacyList(data, host);
  return !list.items.length && saved?.items?.length ? saved : list;
}

// Lists a legacy album again (the screen asks for this in the background every LIST_AGE).
export const LIST_AGE = 45 * 60000;
export function isLegacyAlbum(shareUrl) {
  const token = albumToken(shareUrl);
  return !!token && usesLegacySharedStreams(shareUrl, token);
}
export const relistAlbum = (shareUrl, saved, deadline = Date.now() + ICLOUD_BUDGET) => currentList(albumToken(shareUrl), saved, deadline, 0);

export const sameList = (a, b) => !!a && !!b && a.v === b.v && a.items.length === b.items.length
  && a.items.every((p, i) => p.g === b.items[i].g && p.f === b.items[i].f && p.t === b.items[i].t);

// The image addresses for these photos, by checksum. `size` is how many photos to ask for in one request.
export async function assetUrls(host, token, guids, { deadline, size = URL_BATCH, timeoutMs = 20000 } = {}) {
  const urls = {};
  const batches = [];
  for (let i = 0; i < guids.length; i += size) batches.push(guids.slice(i, i + size));
  for (let i = 0; i < batches.length; i += URL_PARALLEL) {
    await Promise.all(batches.slice(i, i + URL_PARALLEL).map(async (photoGuids) => {
      const { data } = await postLegacy(host, token, 'webasseturls', { photoGuids }, { deadline, timeoutMs });
      for (const [checksum, it] of Object.entries(data.items || {})) {
        const loc = data.locations?.[it.url_location];
        const origin = loc ? `${loc.scheme || 'https'}://${loc.hosts[0]}` : `https://${it.url_location}`;
        urls[checksum] = { url: origin + it.url_path, expiry: it.url_expiry ? Date.parse(it.url_expiry) : null };
      }
    }));
  }
  return urls;
}

export function legacyPhotos(items, urls) {
  let expires = null;
  const photos = [];
  for (const p of items) {
    const full = urls[p.f];
    if (!full) continue;
    if (full.expiry && (!expires || full.expiry < expires)) expires = full.expiry;
    photos.push({ id: p.g, t: urls[p.t]?.url || full.url, u: full.url, w: p.w, h: p.h, d: p.d, by: p.by });
  }
  return { photos, expires };
}

// A check (preview) lists the album, unless it was listed a few minutes ago, and asks for three image addresses.
// Without preview this loads a whole album from its kept list in one go, which only a small album has time for:
// the screen's photos are loaded a part at a time instead (albumStep in lib/album.js).
async function loadLegacyAlbum(token, { preview = false, list: saved = null, onList, deadline = Date.now() + ICLOUD_BUDGET } = {}) {
  let list = saved?.items?.length ? saved : null;
  if (preview) {
    list = await currentList(token, saved, deadline, LIST_FRESH);
    if (list !== saved) await onList?.(list);
  }
  if (!list) throw slowError(LOADING_ERR);
  if (!list.items.length) throw new Error('No photos found in that album.');
  const items = preview ? list.items.slice(0, 3) : list.items;
  const { photos, expires } = legacyPhotos(items, await assetUrls(list.host, token, items.map((p) => p.g), { deadline }));
  if (!photos.length) throw new Error('No photos found in that album.');
  if (preview) return { name: list.name, photos, count: list.items.length, expires };
  return { name: list.name, photos, expires };
}

function ckVal(fields, name) {
  const f = fields?.[name];
  return f?.value;
}

function ckStr(fields, name) {
  const v = ckVal(fields, name);
  return typeof v === 'string' ? v : '';
}

function ckNum(fields, name) {
  const v = ckVal(fields, name);
  return v == null ? 0 : +v || 0;
}

function ckDecoded(fields, name) {
  const s = ckStr(fields, name);
  if (!s) return '';
  try { return Buffer.from(s, 'base64').toString('utf8'); } catch { return ''; }
}

function ckHasResources(fields) {
  return fields && Object.keys(fields).some((k) => k.startsWith('res') && k.endsWith('Res'));
}

function ckAsset(fields, resName) {
  const v = ckVal(fields, `res${resName}Res`);
  if (!v || typeof v !== 'object' || !v.downloadURL) return null;
  return {
    checksum: v.fileChecksum || resName,
    url: v.downloadURL,
    width: ckNum(fields, `res${resName}Width`),
    height: ckNum(fields, `res${resName}Height`),
    fileType: ckStr(fields, `res${resName}FileType`),
  };
}

function ckDerivatives(asset, master) {
  if (ckNum(asset, 'duration') > 0) return null;
  const resources = ckHasResources(asset) ? asset : master;
  const stem = (() => {
    const raw = ckDecoded(master, 'filenameEnc');
    const i = raw.lastIndexOf('.');
    return i > 0 ? raw.slice(0, i) : (raw || 'photo');
  })();
  const out = [];
  for (const name of PHOTO_RES) {
    const a = ckAsset(resources, name);
    if (!a) continue;
    const ext = WEB_FILE[a.fileType];
    if (!ext) continue;
    out.push({
      checksum: a.checksum,
      width: a.width,
      height: a.height,
      url: a.url.replace(/\$\{f\}/g, encodeURIComponent(`${stem}${ext}`)),
    });
  }
  return out.length ? out : null;
}

async function postCloudKit(url, body, timeoutMs = 20000, deadline) {
  const ms = Math.min(timeoutMs, timeLeft(deadline));
  if (ms < 1000) throw slowError();
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: icloudHeaders,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    });
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') throw slowError();
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 404 || data.serverErrorCode === 'NOT_FOUND') throw new Error(PUBLIC_ERR);
    throw new Error(`iCloud answered ${res.status}.`);
  }
  return data;
}

function ckResolveUrl(sharingKey) {
  const qs = new URLSearchParams({
    remapEnums: 'true',
    getCurrentSyncToken: 'true',
    clientBuildNumber: '2646Build24',
    clientMasteringNumber: '2646Build24',
  });
  // Long icloudlinks keys (sharedalbum/#…, share.icloud.com/photos/…) need sharing_url_key, like photos.icloud.com.
  if (!isCloudKitAlbumToken(sharingKey)) qs.set('sharing_url_key', sharingKey);
  return `${CK_HOST}/database/1/${CK_CONTAINER}/production/public/records/resolve?${qs}`;
}

async function resolveCloudKitShare(sharingKey, { fetchRoot = false, deadline } = {}) {
  const body = {
    shortGUIDs: [{ value: sharingKey, ...(fetchRoot ? { shouldFetchRootRecord: true } : {}) }],
  };
  const resolved = await postCloudKit(ckResolveUrl(sharingKey), body, 15000, deadline);
  const row = resolved.results?.[0];
  if (!row) throw new Error(PUBLIC_ERR);
  if (row.serverErrorCode) {
    if (row.serverErrorCode === 'NOT_FOUND') throw new Error(PUBLIC_ERR);
    throw new Error(`iCloud answered ${row.serverErrorCode}.`);
  }
  const access = row.anonymousPublicAccess;
  const zone = row.zoneID;
  if (!access?.token || !zone?.zoneName) throw new Error(PUBLIC_ERR);
  return { row, access, zone };
}

function photosFromCkRecords(records) {
  const masters = new Map();
  for (const rec of records) {
    if (rec.recordType === 'CPLMaster') masters.set(rec.recordName, rec.fields);
  }

  const photos = [];
  for (const rec of records) {
    if (rec.recordType !== 'CPLAsset') continue;
    const ref = ckVal(rec.fields, 'masterRef');
    const masterName = ref && typeof ref === 'object' ? ref.recordName : '';
    const master = masters.get(masterName);
    if (!master) continue;
    const derivs = ckDerivatives(rec.fields, master);
    if (!derivs) continue;
    const thumb = pickThumb(derivs);
    const full = pickSized(derivs, 1600);
    if (!full) continue;
    let w = full.width; let h = full.height;
    for (const d of derivs) {
      if (d.width > w || (d.width === w && d.height > h)) { w = d.width; h = d.height; }
    }
    photos.push({
      id: rec.recordName,
      t: thumb?.url || full.url,
      u: full.url,
      w, h,
      d: ckNum(rec.fields, 'assetDate') || ckNum(rec.fields, 'addedDate') || null,
      by: '',
    });
  }
  photos.sort((a, b) => (b.d || 0) - (a.d || 0));
  return photos;
}

async function queryCloudKitPage(partition, accessToken, zone, resultsLimit = 200, deadline) {
  let part = (partition || CK_HOST).replace(/:443$/, '');
  if (!/^https?:\/\//i.test(part)) part = `https://${part}`;
  const zoneID = { zoneName: zone.zoneName, ownerRecordName: zone.ownerRecordName || '', zoneType: zone.zoneType || 'REGULAR_CUSTOM_ZONE' };
  const queryBase = `${part}/database/1/${CK_CONTAINER}/production/shared/records/query?remapEnums=true&getCurrentSyncToken=true&${CK_CLIENT_QS}&publicAccessAuthToken=${encodeURIComponent(accessToken)}`;
  const chunk = await postCloudKit(queryBase, {
    query: {
      recordType: CK_QUERY,
      filterBy: [{ fieldName: 'direction', comparator: 'EQUALS', fieldValue: { value: 'ASCENDING', type: 'STRING' } }],
    },
    zoneID,
    resultsLimit,
  }, 15000, deadline);
  return chunk.records || [];
}

async function loadCloudKitAlbum(sharingKey, { preview = false, deadline = Date.now() + ICLOUD_BUDGET } = {}) {
  const { row, access, zone } = await resolveCloudKitShare(sharingKey, { fetchRoot: preview, deadline });
  const title = ckStr(row.share?.fields, 'cloudkit.title')
    || ckStr(row.rootRecord?.fields, 'streamName')
    || 'Shared album';

  if (preview) {
    const root = row.rootRecord?.fields;
    const listed = await queryCloudKitPage(access.databasePartition, access.token, zone, 200, deadline);
    const photos = photosFromCkRecords(listed);
    const metaCount = ckNum(root, 'photosCount') || ckNum(root, 'assetCount');
    const count = metaCount || photos.length;
    if (!count && !photos.length) throw new Error('No photos found in that album.');
    return { name: title, photos, count, expires: null };
  }

  let partition = (access.databasePartition || CK_HOST).replace(/:443$/, '');
  if (!/^https?:\/\//i.test(partition)) partition = `https://${partition}`;
  const zoneID = { zoneName: zone.zoneName, ownerRecordName: zone.ownerRecordName || '', zoneType: zone.zoneType || 'REGULAR_CUSTOM_ZONE' };
  const queryBase = `${partition}/database/1/${CK_CONTAINER}/production/shared/records/query?remapEnums=true&getCurrentSyncToken=true&${CK_CLIENT_QS}&publicAccessAuthToken=${encodeURIComponent(access.token)}`;

  const records = [];
  let marker = '';
  for (let page = 0; page < 100; page++) {
    // Out of time: show the photos found so far; the next refresh starts again.
    if (records.length && timeLeft(deadline) < 5000) break;
    const body = {
      query: {
        recordType: CK_QUERY,
        filterBy: [{ fieldName: 'direction', comparator: 'EQUALS', fieldValue: { value: 'ASCENDING', type: 'STRING' } }],
      },
      zoneID,
      resultsLimit: 200,
    };
    if (marker) body.continuationMarker = marker;
    const chunk = await postCloudKit(queryBase, body, 20000, deadline);
    records.push(...(chunk.records || []));
    if (!chunk.continuationMarker || !chunk.records?.length) break;
    marker = chunk.continuationMarker;
  }

  const photos = photosFromCkRecords(records);
  if (!photos.length) throw new Error('No photos found in that album.');
  return { name: title, photos, expires: null };
}

export async function loadAlbum(shareUrl, options = {}) {
  const token = albumToken(shareUrl);
  if (!token) throw new Error('That isn’t an iCloud shared album link.');
  if (usesLegacySharedStreams(shareUrl, token)) return loadLegacyAlbum(token, options);
  return loadCloudKitAlbum(token, options);
}

export const previewAlbum = (album) => ({
  name: album.name,
  count: album.count ?? album.photos.length,
  thumbs: album.photos.slice(0, 3).map((p) => p.t),
});