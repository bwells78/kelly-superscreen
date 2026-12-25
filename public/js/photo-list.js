// The shared album's photos, kept apart from the state. The state only names the set of photos in use (a
// generation: sources.photos.gen) and how many there are; the photos themselves are fetched here, a page at a time
// (photos?gen=…), and only when that name changes. A big album is megabytes of image addresses, far too much to send
// with every state and every setting that is saved.
// Used by the screen (js/core.js) and the phone site (js/mobile/core.js); each passes its own way of calling the API.
export function photoList(call) {
  let gen = '';
  let photos = [];
  let job = null;

  async function fetchAll(want) {
    const out = [];
    for (let from = 0; from != null;) {
      const page = await call(`photos?gen=${encodeURIComponent(want)}&from=${from}`);
      // That generation was replaced while we were reading it: the next state names the new one.
      if (page.stale) return { moved: page.gen !== want };
      out.push(...page.photos);
      from = page.next;
    }
    return { list: out };
  }

  return {
    photos: () => photos,
    // Brings the list in line with what a state says is in use. Resolves to 'new' when photos were fetched, 'moved'
    // when the state is out of date (ask for it again), and '' when there was nothing to fetch or the fetch failed
    // (the next state tries again).
    sync(src) {
      const want = src?.set ? src.gen || '' : '';
      if (want === gen) return Promise.resolve('');
      if (!want) {
        // No album, or none loaded yet: the list is empty from now (the caller reads photos() after this call).
        gen = '';
        photos = [];
        job = null;
        return Promise.resolve('');
      }
      if (job?.gen === want) return job.done;
      const done = fetchAll(want).then((r) => {
        if (job?.gen !== want) return '';
        job = null;
        if (!r.list) return r.moved ? 'moved' : '';
        gen = want;
        photos = r.list;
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
