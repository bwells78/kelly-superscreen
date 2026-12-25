// Which photo Home shows, and when it changes. "Show on Home" in the viewer keeps a photo up for the rest of the day.
import { S, photoSrc, needPhotos, afterState } from './core.js';
import { todayYmd } from './util.js';

export function framePhotos() {
  const hidden = new Set(S.state.flags.hidden);
  return S.state.photos.filter((p) => !hidden.has(p.id));
}

// A shuffle that stays the same all day, so a reload doesn't jump around.
function seeded(list, seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rand = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

let order = [], orderKey = '', pos = 0, shownAt = 0;
let held = false; // the next photo's turn has come, but there is no address to load it from yet

function build() {
  const { order: how, favMore } = S.state.settings.slideshow;
  const photos = framePhotos();
  const key = `${todayYmd()}|${how}|${favMore}|${photos.length}|${S.state.flags.fav.length}`;
  if (key === orderKey) return;
  orderKey = key;
  if (how === 'newest') order = photos;
  else {
    const fav = new Set(S.state.flags.fav);
    order = seeded(favMore ? [...photos, ...photos.filter((p) => fav.has(p.id))] : photos, todayYmd());
  }
  pos = Math.min(pos, Math.max(0, order.length - 1));
}

export function pinned() {
  try {
    const p = JSON.parse(localStorage.getItem('home-photo') || 'null');
    if (p && p.day === todayYmd()) return framePhotos().find((x) => x.id === p.id) || null;
  } catch {}
  return null;
}
export function pin(id) {
  try { localStorage.setItem('home-photo', JSON.stringify({ id, day: todayYmd() })); } catch {}
}

// The photo for Home now; moves on when the interval has passed, if the next photo can be loaded. A photo's image
// address lasts 20 minutes (see photo-list.js), and the next ones are asked for when a state arrives (keepHomePhotos):
// every 15 minutes by day, so the rotation never waits, and hourly in quiet hours, when Home holds the photo it has
// once the addresses have run out rather than moving on to one it could only show as a blank.
export function homePhoto() {
  const p = pinned();
  if (p) return p;
  build();
  if (!order.length) return null;
  const every = S.state.settings.slideshow.interval * 1000;
  held = false;
  if (shownAt && Date.now() - shownAt >= every) {
    const next = (pos + 1) % order.length;
    if (photoSrc(order[next].id, 'u')) { pos = next; shownAt = Date.now(); }
    else held = true;
  }
  if (!shownAt) shownAt = Date.now();
  return order[pos];
}
// While the next photo is held up, Home looks again every 20 seconds (it only looks: nothing is asked for).
export const photoHeld = () => held;
export const nextSwitchIn = () => (held ? 20000 : Math.max(1000, S.state.settings.slideshow.interval * 1000 - (Date.now() - shownAt)));

// The photos Home is about to show: the one it's on, the two before (for the back arrow) and as many after as it
// gets through in the 17 minutes until the next state has come and brought the addresses after those.
const LASTING = 17 * 60000;
export function upcoming() {
  const p = pinned();
  build();
  const ids = p ? [p.id] : [];
  const n = order.length;
  const ahead = Math.min(n, Math.ceil(LASTING / (S.state.settings.slideshow.interval * 1000)) + 2);
  for (let i = -Math.min(2, n); i < ahead; i++) ids.push(order[(pos + i + n) % n].id);
  return [...new Set(ids)];
}
// Asks for the addresses of those that haven't one lasting that long. This runs when a state has arrived. `now` is
// for a photo that is wanted at once (Home has none, or someone tapped): only the ones with no address are asked for.
export function keepHomePhotos({ now = false } = {}) {
  if (!S.state?.photos.length) return Promise.resolve(false);
  return needPhotos(upcoming(), { ahead: now ? 0 : LASTING });
}
afterState(() => { keepHomePhotos(); });

// Home's arrows: one photo on (1) or back (-1) in the rotation, by hand. The wait for the next change starts again.
// A photo kept on Home for the day is let go, and the rotation carries on from where that photo sits in it.
export const canStep = () => framePhotos().length > 1;
export function stepPhoto(by) {
  const kept = pinned();
  if (kept) pin(null);
  build();
  const n = order.length;
  if (n < 2) return;
  if (kept) pos = Math.max(0, order.findIndex((p) => p.id === kept.id));
  // A favourite can be in the rotation twice, and twice in a row: a step always lands on a different photo.
  const was = kept ? kept.id : order[pos].id;
  for (let tries = n; tries > 0; tries--) {
    pos = (pos + by + n) % n;
    if (order[pos].id !== was) break;
  }
  shownAt = Date.now();
}
