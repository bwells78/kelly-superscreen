// Google Photos shared album → list of image URLs.
// The Photos Library API can no longer read albums (March 2025), so this reads the public
// share page, the same approach as google-photos-album-image-url-fetch. It's unofficial and
// could break if Google changes the page; the last good list is kept when it does.

// photos.app.goo.gl serves browsers a JavaScript redirect page, but plain clients get a 302.
async function resolveShortLink(url) {
  if (!url.includes('photos.app.goo.gl')) return url;
  const res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'curl/8' }, signal: AbortSignal.timeout(10000) });
  const loc = res.headers.get('location');
  if (!loc) throw new Error(`album short link did not redirect (HTTP ${res.status})`);
  return loc;
}

export async function loadAlbum(shareUrl) {
  const res = await fetch(await resolveShortLink(shareUrl), {
    redirect: 'follow',
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`album HTTP ${res.status}`);
  const html = await res.text();
  // Each item is ["https://lh3…/pw/ID",width,height,…nested arrays…],takenMs,"id",tzOffsetMs,…
  const seen = new Set();
  const photos = [];
  for (const m of html.matchAll(/\["(https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_\-]+)",(\d+),(\d+),/g)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    const chunk = html.slice(m.index, m.index + 400);
    const after = chunk.match(/\],(\d{12,13}),"/);
    // Videos only ever have this short shape (…,[size]]); photos can too, so those get checked below.
    const maybeVideo = /^\["[^"]+",\d+,\d+,null,null,null,null,null,\[null,null,\d+\],\[\d+\]\]/.test(chunk);
    photos.push({ url: m[1], w: +m[2], h: +m[3], taken: after ? +after[1] : null, maybeVideo });
  }

  // A video's thumbnail has a play button baked in, so drop videos: "=dv" only serves a file for those.
  await Promise.all(photos.filter((p) => p.maybeVideo).map(async (p) => {
    try {
      const r = await fetch(`${p.url}=dv`, { headers: { Range: 'bytes=0-15' }, signal: AbortSignal.timeout(8000) });
      p.video = r.ok && (r.headers.get('content-type') || '').startsWith('video/');
    } catch { p.video = false; }
  }));
  const stills = photos.filter((p) => !p.video).map(({ maybeVideo, video, ...p }) => p);
  if (!stills.length) throw new Error('no photos found on album page');
  return stills;
}
