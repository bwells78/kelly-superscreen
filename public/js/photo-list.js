// The shared album's photos, kept apart from the state. The state only names the set of photos in use (a
// generation: sources.photos.gen) and how many there are; the photos themselves are fetched here, a page at a time
// (photos?gen=…), and only when that name changes. A big album is megabytes of image addresses, far too much to send
// with every state and every setting that is saved.
//
// A photo's image addresses are kept apart from the photo, in the address book below, because they don't last:
// iCloud's stop working 20 minutes after the server asked for them (a dead one answers 401, and the picture is
// blank). So a photo in the list has no address of its own. Whatever draws one asks the book: src() gives an
// address that still works, or nothing; need() asks the server (photos/urls) for the ones that are missing, a batch
// at a time; img() and fill() do both for pictures in a page, as each comes into view. An address that fails
// anyway is dropped and asked for once more.
// Used by the screen (js/core.js) and the phone site (js/mobile/core.js); each passes its own way of calling the API.
const MIN = 60000;
const SAFE = 45000;          // an address with less than this left is as good as dead: the picture still has to load
const UNKNOWN_TTL = 15 * MIN; // how long an address is trusted when the server couldn't say
const AGAIN = 30000;         // a photo the server gave no address for isn't asked for again within this
const CHUNK = 100;           // photos in one photos/urls call (the server takes 120)
const attr = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function photoList(call) {
  let gen = '';
  let photos = [];
  let job = null;

  // ── the address book ──────────────────────────────────────────────────────
  const book = new Map();   // photo id → { t, u, until }: its thumbnail and full-size addresses, and when they die
  const asked = new Map();  // photo id → when the server was last asked for it
  const flying = new Map(); // photo id → the call that is fetching it

  const alive = (id, ahead = 0) => { const a = book.get(id); return !!a && a.until - Date.now() > SAFE + ahead; };
  const src = (id, size = 't') => (alive(id) ? book.get(id)[size] || book.get(id).u || '' : '');
  const keep = (id, a, until) => { if (a?.u) book.set(id, { t: a.t || a.u, u: a.u, until }); };

  async function ask(ids) {
    try {
      const r = await call('photos/urls', { body: { ids } });
      const until = Date.now() + (r.ttl > 0 ? r.ttl : UNKNOWN_TTL);
      for (const [id, a] of Object.entries(r.urls || {})) keep(id, a, until);
      return ids.some((id) => r.urls?.[id]);
    } catch {
      return false;
    } finally {
      for (const id of ids) flying.delete(id);
      for (const [id, a] of book) if (a.until < Date.now()) book.delete(id);
    }
  }

  // Makes sure these photos have addresses that will still work `ahead` milliseconds from now, asking the server
  // for the ones that don't. Resolves to whether any new address came.
  async function need(ids, { ahead = 0 } = {}) {
    const now = Date.now();
    const waits = new Set();
    const todo = [];
    for (const id of new Set(ids)) {
      if (!id || alive(id, ahead)) continue;
      if (flying.has(id)) waits.add(flying.get(id));
      else if (now - (asked.get(id) || 0) >= AGAIN) todo.push(id);
    }
    for (let i = 0; i < todo.length; i += CHUNK) {
      const part = todo.slice(i, i + CHUNK);
      const done = ask(part);
      for (const id of part) { asked.set(id, now); flying.set(id, done); }
      waits.add(done);
    }
    return (await Promise.all(waits)).some(Boolean);
  }

  // An address that didn't work (the picture failed to load): it is forgotten, and may be asked for again at once.
  function drop(id) {
    book.delete(id);
    asked.delete(id);
  }

  // ── pictures in a page ────────────────────────────────────────────────────
  // img() writes a picture with its address if one is in hand, and without one if not; fill() then watches the
  // ones without, and as each comes into view asks for its address and puts it in. A box marked data-more="80" has
  // the addresses of the next 80 pictures after the ones in view asked for in the same call, so scrolling on
  // through a long grid finds them ready; they are topped up once fewer than half of them are left.
  const img = (p, size = 't', attrs = '') => {
    const a = src(p.id, size);
    return `<img${attrs ? ` ${attrs}` : ''} data-pid="${attr(p.id)}" data-size="${size}"${a ? ` src="${attr(a)}"` : ''} alt="">`;
  };
  const put = (el) => {
    if (el.getAttribute('src')) return true;
    const a = el.isConnected ? src(el.dataset.pid, el.dataset.size) : '';
    if (a) el.src = a;
    return !!a;
  };
  let eye = null;
  let timer = 0;
  const waiting = new Set();

  function watch() {
    if (eye) return eye;
    eye = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        eye.unobserve(e.target);
        put(e.target);
        waiting.add(e.target);
        if (!timer) timer = setTimeout(flush, 60);
      }
    });
    // A picture whose address stopped working while it was on its way: once more, with a new address.
    document.addEventListener('error', (ev) => {
      const el = ev.target;
      if (el?.tagName !== 'IMG' || !el.dataset.pid || !el.getAttribute('src')) return;
      drop(el.dataset.pid);
      el.removeAttribute('src');
      if (el.dataset.again) return;
      el.dataset.again = '1';
      eye.observe(el);
    }, true);
    return eye;
  }

  // The pictures after the last of `seen` in its data-more box that have no address: all of them if one in view is
  // waiting for its own (the call is being made anyway), else only once more than half are without.
  function further(seen, asking) {
    const ids = [];
    const mine = new Set(seen);
    for (const box of new Set(seen.map((el) => el.closest('[data-more]')).filter(Boolean))) {
      const more = Number(box.dataset.more) || 0;
      const all = [...box.querySelectorAll('img[data-pid]')];
      let last = -1;
      all.forEach((el, i) => { if (mine.has(el)) last = i; });
      const bare = all.slice(last + 1, last + 1 + more).filter((el) => !alive(el.dataset.pid)).map((el) => el.dataset.pid);
      if (asking || bare.length > more / 2) ids.push(...bare);
    }
    return ids;
  }

  async function flush() {
    timer = 0;
    const seen = [...waiting].filter((el) => el.isConnected);
    waiting.clear();
    const els = seen.filter((el) => !el.getAttribute('src'));
    const ids = [...els.map((el) => el.dataset.pid), ...further(seen, els.length > 0)];
    if (!ids.length) return;
    await need(ids);
    const left = els.filter((el) => !put(el) && el.isConnected && !el.dataset.tried);
    // The server or iCloud didn't answer: one more try, half a minute on, for the ones still on the page.
    for (const el of left) el.dataset.tried = '1';
    if (left.length) setTimeout(() => { for (const el of left) if (el.isConnected) eye.observe(el); }, AGAIN + 1000);
  }

  function fill(root) {
    if (!root) return;
    const o = watch();
    // In a data-more box every picture is watched, so the ones further on are topped up as it scrolls.
    for (const el of root.querySelectorAll('img[data-pid]')) if (!el.getAttribute('src') || el.closest('[data-more]')) o.observe(el);
  }

  // ── the list ──────────────────────────────────────────────────────────────
  async function fetchAll(want) {
    const out = [];
    const first = [];
    for (let from = 0; from != null;) {
      const page = await call(`photos?gen=${encodeURIComponent(want)}&from=${from}`);
      // That generation was replaced while we were reading it: the next state names the new one.
      if (page.stale) return { moved: page.gen !== want };
      // A newly loaded album's photos come with their first addresses, and how long those have left.
      const until = page.ttl > 0 ? Date.now() + page.ttl : 0;
      for (const { t, u, ...p } of page.photos) {
        out.push(p);
        if (until && u) first.push([p.id, { t, u }, until]);
      }
      from = page.next;
    }
    return { list: out, first };
  }

  return {
    photos: () => photos,
    src,
    need,
    drop,
    img,
    fill,
    // Brings the list in line with what a state says is in use. Resolves to 'new' when photos were fetched, 'moved'
    // when the state is out of date (ask for it again), and '' when there was nothing to fetch or the fetch failed
    // (the next state tries again).
    sync(state) {
      const want = state?.set ? state.gen || '' : '';
      if (want === gen) return Promise.resolve('');
      if (!want) {
        // No album, or none loaded yet: the list is empty from now (the caller reads photos() after this call).
        gen = '';
        photos = [];
        job = null;
        book.clear();
        return Promise.resolve('');
      }
      if (job?.gen === want) return job.done;
      const done = fetchAll(want).then((r) => {
        if (job?.gen !== want) return '';
        job = null;
        if (!r.list) return r.moved ? 'moved' : '';
        gen = want;
        photos = r.list;
        for (const [id, a, until] of r.first) if (!(book.get(id)?.until > until)) keep(id, a, until);
        return 'new';
      }, () => {
        if (job?.gen === want) job = null;
        return '';
      });
      job = { gen: want, done };
      return done;
    },
  };
}
