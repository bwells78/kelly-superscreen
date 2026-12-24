// Apple iCloud Shared Album → list of photos.
// Uses the album's public website feed (Photos → the shared album → People → Public Website), the same
// JSON the icloud.com album page loads. It's unofficial and could change; the last good list is kept if so.
// Image addresses from Apple expire after a while, so the list is refreshed more often than the album changes.

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const b62 = (s) => [...s].reduce((n, c) => n * 62 + BASE62.indexOf(c), 0);

// https://www.icloud.com/sharedalbum/#B0aGWZuqDGxxxxx → B0aGWZuqDGxxxxx
export function albumToken(url) {
  const s = String(url || '').trim();
  const m = s.match(/icloud\.com\/sharedalbum\/(?:[a-z-]+\/)?#([A-Za-z0-9]+)/i);
  return m ? m[1] : null;
}

function hostFor(token) {
  const n = token[0] === 'A' ? b62(token[1]) : b62(token.slice(1, 3));
  return `p${String(n).padStart(2, '0')}-sharedstreams.icloud.com`;
}

async function post(host, token, path, body, hops = 0) {
  const res = await fetch(`https://${host}/${token}/sharedstreams/${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'text/plain', Origin: 'https://www.icloud.com', 'User-Agent': 'Mozilla/5.0 superscreen/2.0' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 330 && hops < 2) {
    const j = await res.json().catch(() => ({}));
    const next = j['X-Apple-MMe-Host'] || res.headers.get('x-apple-mme-host');
    if (next) return post(next, token, path, body, hops + 1);
  }
  if (res.status === 404) throw new Error('That album isn’t shared publicly, or the link is wrong.');
  if (!res.ok) throw new Error(`iCloud answered ${res.status}.`);
  return { host, data: await res.json() };
}

// Pick the derivative closest to (but not below) a target width, else the biggest.
function pickDerivative(derivs, target) {
  const list = Object.values(derivs || {}).filter((d) => d && d.checksum && +d.width > 0).sort((a, b) => a.width - b.width);
  return list.find((d) => +d.width >= target) || list[list.length - 1];
}

export async function loadAlbum(shareUrl) {
  const token = albumToken(shareUrl);
  if (!token) throw new Error('That isn’t an iCloud shared album link.');
  const { host, data: stream } = await post(hostFor(token), token, 'webstream', { streamCtag: null });
  const items = (stream.photos || []).filter((p) => p.mediaAssetType !== 'video' && p.derivatives);

  // Ask for image addresses in batches.
  const urls = {};
  const guids = items.map((p) => p.photoGuid);
  for (let i = 0; i < guids.length; i += 25) {
    const { data } = await post(host, token, 'webasseturls', { photoGuids: guids.slice(i, i + 25) });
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

export const previewAlbum = (album) => ({
  name: album.name,
  count: album.photos.length,
  thumbs: album.photos.slice(0, 3).map((p) => p.t),
});
