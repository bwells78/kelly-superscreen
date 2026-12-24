// Motion on the wall screen. Everything that moves goes through play(), which hands the work to Motion
// (motion.dev). The build in /vendor is Motion's "mini" animate(): the part of the library that runs every
// animation as a native Web Animation, so the compositor carries it out and it keeps moving smoothly while the
// frame's processor is busy drawing the next view.
//
// Two rules keep it smooth on the frame (RK3326, Android WebView 106):
//   1. Only transform and opacity animate.
//   2. Only boxes that are compositor layers of their own animate: a view, a sheet, the photo viewer, or a box made
//      by overlay(). Nothing inside .body does, because .body carries the drop-shadow filter and a moving child
//      would make the frame blur the whole view again on every frame of the animation.
const lib = window.Motion;
const asked = new URLSearchParams(location.search).get('motion');
const prefers = matchMedia('(prefers-reduced-motion: reduce)');

// 'full', 'reduced' (fades only; nothing moves or scales) or 'off'. It follows the device's reduce-motion setting.
// ?motion=reduce and ?motion=off preview those; ?motion=full plays everything on a device that asks for less.
export function motionLevel() {
  if (!lib || asked === 'off') return 'off';
  if (asked === 'reduce') return 'reduced';
  return prefers.matches && asked !== 'full' ? 'reduced' : 'full';
}
const mark = () => { document.documentElement.dataset.motion = motionLevel(); };
mark();
prefers.addEventListener('change', mark);

// Cubic curves only: WebView 106 has no linear() easing, so Motion's springs can't run there.
export const EASE = {
  out: [0.22, 1, 0.36, 1], // arriving: quick off the mark, then a long soft landing
  in: [0.4, 0, 1, 1], // leaving: gathers speed and goes
  glide: [0.2, 0, 0, 1], // moving from one place on screen to another
  fade: [0.4, 0, 0.6, 1], // one thing dissolving into another
};

const live = new WeakMap(); // element → the animation play() is running on it
const unset = (el, names) => { for (const n of names) el.style.removeProperty(n); };
const lasts = (names, o) => Math.max(...names.map((n) => { const v = o[n] || o; return (v.delay || 0) + (v.duration ?? 0.3); }));

// Animates an element with Motion and always settles. Resolves true when the animation has run its course (or
// couldn't run at all), with the element back to its own styles; false when a newer play() or halt() took over.
// Times are in seconds. A single value animates from wherever the element is now, so an interrupted animation
// carries on from where it was.
export function play(el, keyframes, options = {}) {
  const before = live.get(el);
  const level = motionLevel();
  let to = keyframes;
  if (level === 'reduced') to = 'opacity' in keyframes ? { opacity: keyframes.opacity } : {};
  const names = Object.keys(to);
  if (level === 'off' || !names.length || !el.isConnected) {
    before?.halt();
    return Promise.resolve(true);
  }
  before?.handOver(names);
  let controls;
  try {
    controls = lib.animate(el, to, options);
  } catch {
    // Motion reads the element's styles to start; an element that isn't being drawn has none to read.
    before?.stop();
    unset(el, names);
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let over = false;
    const stop = () => { controls.cancel(); unset(el, names); };
    const end = (done, stopIt) => {
      if (over) return;
      over = true;
      clearTimeout(backstop);
      if (live.get(el) === entry) live.delete(el);
      if (stopIt) stop();
      resolve(done);
    };
    const entry = {
      stop,
      halt: () => end(false, true),
      // A newer play() on the same element: Motion carries the values both animate on from where they are,
      // so only the ones the new animation doesn't touch are stopped here.
      handOver(next) {
        for (const a of controls.animations || []) {
          const n = a.options?.name;
          if (n && !next.includes(n)) { a.cancel(); el.style.removeProperty(n); }
        }
        end(false, false);
      },
    };
    // A finish event that never comes (a hidden tab, an element that went away) can't leave anything waiting.
    const backstop = setTimeout(() => end(true, true), lasts(names, options) * 1000 + 400);
    controls.finished.then(() => end(true, true));
    live.set(el, entry);
  });
}

// Stops whatever play() is running on the element and puts it back to its own styles.
export function halt(el) { live.get(el)?.halt(); }
export const playing = (el) => live.has(el);

// Resolves when an image can be painted without a blank frame, or after `ms` if it's slow or broken.
export const decoded = (img, ms = 1500) => Promise.race([img.decode().catch(() => {}), new Promise((r) => { setTimeout(r, ms); })]);

// A box laid exactly over `over`, as the last child of the view it's in. Whatever animates goes in here, outside
// .body. The screen may be zoomed to fit its window, so the place is worked out as a share of the view and then put
// back into the view's own pixels, to the 64th of a pixel the browser lays out in: text in the box then falls on
// exactly the same pixels as the text underneath it.
export function overlay(view, over, cls = '') {
  const v = view.getBoundingClientRect(), r = over.getBoundingClientRect();
  const fx = document.createElement('div');
  fx.className = `fx ${cls}`.trim();
  const px = (n, of, size) => `${Math.round(n / of * size * 64) / 64}px`;
  Object.assign(fx.style, {
    left: px(r.left - v.left, v.width, view.offsetWidth),
    top: px(r.top - v.top, v.height, view.offsetHeight),
    width: px(r.width, v.width, view.offsetWidth),
    height: px(r.height, v.height, view.offsetHeight),
  });
  view.append(fx);
  return fx;
}
