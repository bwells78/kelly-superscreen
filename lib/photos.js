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
const WEB_FILE = { 'public.jpeg': '.jpg', 'public.png': '.png', 'com.apple.quicktime-movie': '.mov', 'public.mpeg-4': '.mp4' };
const PHOTO_RES = ['JPEGThumb', 'JPEGMed', 'JPEGLarge', 'JPEGFull', 'Original'];

// CloudKit shortGUIDs in shared album links are always 25 URL-safe base64 characters.
export function isCloudKitAlbumToken(token) {
  const t = String(token || '');
  return t.length === 25 && /^[A-Za-z0-9_-]+$/.test(t);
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
    if (/sharedalbum/i.test(u.pathname) && u.hash) {
      const tok = u.hash.slice(1).split(/[;?#]/)[0];
      if (tok) return tok;
    }
  } catch { /* fall through */ }
  const m = s.match(/icloud\.com\/sharedalbum\/(?:[a-z-]+\/)?#([A-Za-z0-9_-]+)/i);
  return m ? m[1] : null;
}

function hostFor(token) {
  const n = token[0] === 'A' ? b62(token[1]) : b62(token.slice(1, 3));
  return `p${String(n).padStart(2, '0')}-sharedstreams.icloud.com`;
}

const icloudHeaders = { 'Content-Type': 'text/plain', Origin: 'https://www.icloud.com', 'User-Agent': 'Mozilla/5.0 superscreen/2.0' };

async function postLegacy(host, token, path, body, hops = 0) {
  const res = await fetch(`https://${host}/${token}/sharedstreams/${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: icloudHeaders,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 330 && hops < 2) {
    const j = await res.json().catch(() => ({}));
    const next = j['X-Apple-MMe-Host'] || res.headers.get('x-apple-mme-host');
    if (next) return postLegacy(next, token, path, body, hops + 1);
  }
  if (res.status === 404) throw new Error(PUBLIC_ERR);
  if (!res.ok) throw new Error(`iCloud answered ${res.status}.`);
  return { host, data: await res.json() };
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

async function loadLegacyAlbum(token) {
  const { host, data: stream } = await postLegacy(hostFor(token), token, 'webstream', { streamCtag: null });
  const items = (stream.photos || []).filter((p) => p.mediaAssetType !== 'video' && p.derivatives);

  const urls = {};
  const guids = items.map((p) => p.photoGuid);
  for (let i = 0; i < guids.length; i += 25) {
    const { data } = await postLegacy(host, token, 'webasseturls', { photoGuids: guids.slice(i, i + 25) });
    for (const [checksum, it] of Object.entries(data.items || {})) {
      const loc = data.locations?.[it.url_location];
      const origin = loc ? `${loc.scheme || 'https'}://${loc.hosts[0]}` : `https://${it.url_location}`;
      urls[checksum] = { url: origin + it.url_path, expiry: it.url_expiry ? Date.parse(it.url_expiry) : null };
    }
  }

  let expires = null;
  const photos = [];
  for (const p of items) {
    const thumb = pickDerivative(p.derivatives, 300);
    const full = pickDerivative(p.derivatives, 1600);
    if (!full || !urls[full.checksum]) continue;
    const exp = urls[full.checksum].expiry;
    if (exp && (!expires || exp < expires)) expires = exp;
    photos.push({
      id: p.photoGuid,
      t: urls[thumb.checksum]?.url || urls[full.checksum].url,
      u: urls[full.checksum].url,
      w: +full.width, h: +full.height,
      d: Date.parse(p.dateCreated || p.batchDateCreated) || null,
      by: p.contributorFirstName || (p.contributorFullName || '').split(' ')[0] || '',
    });
  }
  if (!photos.length) throw new Error('No photos found in that album.');
  photos.sort((a, b) => (b.d || 0) - (a.d || 0));
  return { name: stream.streamName || 'Shared album', photos, expires };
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

async function postCloudKit(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: icloudHeaders,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 404 || data.serverErrorCode === 'NOT_FOUND') throw new Error(PUBLIC_ERR);
    throw new Error(`iCloud answered ${res.status}.`);
  }
  return data;
}

async function loadCloudKitAlbum(shortGUID) {
  const resolveUrl = `${CK_HOST}/database/1/${CK_CONTAINER}/production/public/records/resolve?remapEnums=true`;
  const resolved = await postCloudKit(resolveUrl, { shortGUIDs: [{ value: shortGUID }] });
  const row = resolved.results?.[0];
  if (!row) throw new Error(PUBLIC_ERR);
  if (row.serverErrorCode) {
    if (row.serverErrorCode === 'NOT_FOUND') throw new Error(PUBLIC_ERR);
    throw new Error(`iCloud answered ${row.serverErrorCode}.`);
  }
  const access = row.anonymousPublicAccess;
  const zone = row.zoneID;
  if (!access?.token || !zone?.zoneName) throw new Error(PUBLIC_ERR);

  let partition = (access.databasePartition || CK_HOST).replace(/:443$/, '');
  if (!/^https?:\/\//i.test(partition)) partition = `https://${partition}`;
  const title = ckStr(row.share?.fields, 'cloudkit.title') || 'Shared album';

  const zoneID = { zoneName: zone.zoneName, ownerRecordName: zone.ownerRecordName || '', zoneType: zone.zoneType || 'REGULAR_CUSTOM_ZONE' };
  const queryBase = `${partition}/database/1/${CK_CONTAINER}/production/shared/records/query?remapEnums=true&publicAccessAuthToken=${encodeURIComponent(access.token)}`;

  const records = [];
  let marker = '';
  for (let page = 0; page < 100; page++) {
    const body = {
      query: {
        recordType: CK_QUERY,
        filterBy: [{ fieldName: 'direction', comparator: 'EQUALS', fieldValue: { value: 'ASCENDING', type: 'STRING' } }],
      },
      zoneID,
      resultsLimit: 200,
    };
    if (marker) body.continuationMarker = marker;
    const chunk = await postCloudKit(queryBase, body);
    records.push(...(chunk.records || []));
    if (!chunk.continuationMarker || !chunk.records?.length) break;
    marker = chunk.continuationMarker;
  }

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
    const thumb = pickSized(derivs, 300);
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
  if (!photos.length) throw new Error('No photos found in that album.');
  photos.sort((a, b) => (b.d || 0) - (a.d || 0));
  return { name: title, photos, expires: null };
}

export async function loadAlbum(shareUrl) {
  const token = albumToken(shareUrl);
  if (!token) throw new Error('That isn’t an iCloud shared album link.');
  if (isCloudKitAlbumToken(token)) return loadCloudKitAlbum(token);
  return loadLegacyAlbum(token);
}

export const previewAlbum = (album) => ({
  name: album.name,
  count: album.photos.length,
  thumbs: album.photos.slice(0, 3).map((p) => p.t),
});