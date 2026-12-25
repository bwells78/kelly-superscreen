// Settings: the calendar and album links (switched by sending a link from a phone), the look, place and units,
// birthdays and countdowns, and how the screen behaves. Every change saves as it's made.
// The calendar and the album are one component (sourcePanel): what is linked, a look at what it is giving the
// screen, and Link, Unlink and Switch back. The steps for linking are in a dialog (linkSheet), opened by Link, so a
// code is only asked for (and the database only touched) when someone is actually linking something.
import { S, statusHtml, save, sheet, closeSheet, toast, setState, sun, albumStatus, retryAlbum, photoImg, fillPhotos } from '../core.js';
import { icon } from '../icons.js';
import { pairing, spaced } from '../connect.js';
import { qrSvg } from '../qr.js';
import { api, esc, wall, timeFull, timeShort, tcol, shortDate, DOW3, dowOf, evStart, ymdParts } from '../util.js';
import { zoneName, zoneOptions, QUIET_FROM, QUIET_TO, RETURN, minutes, hm as hmFor, upcomingDates, dateChange, dateValue, namePlaceholder, dateNote } from '../prefs.js';

const RELEASE = '2.0';

const hm = (t) => hmFor(t, S.state.settings.general.clock === '24');
const nPhotos = (n) => `${(+n || 0).toLocaleString('en-US')} ${+n === 1 ? 'photo' : 'photos'}`;
const MAX_DATES = 5;

// What each source is called, and how to get its link on an iPhone.
const KIND = {
  calendar: {
    title: 'Calendar', noun: 'calendar', a: 'a', icon: 'calendar', type: 'iCloud public calendar', hint: 'webcal://', use: 'Use this calendar',
    what: 'events', look: 'Coming up', none: 'Link a calendar and its events show on Home and in Calendar.',
    privacy: 'Only event titles and times are read. The link is never shown in full.',
    how: 'In the <b>Calendar</b> app, tap <b>Calendars</b>, then the <b>ⓘ</b> beside your family calendar. Turn on <b>Public Calendar</b>, tap <b>Share Link</b>, then <b>Copy</b>.',
  },
  photos: {
    title: 'Photos', noun: 'album', a: 'an', icon: 'photos', type: 'iCloud shared album', hint: 'https://www.icloud.com/sharedalbum/', use: 'Use this album',
    what: 'photos', look: 'Latest photos', none: 'Link a shared album and its photos show on Home and in Photos.',
    privacy: 'Only photos are shown, never videos. The link is never shown in full.',
    how: 'In the <b>Photos</b> app, open the shared album and tap <b>ⓘ</b>. Turn on <b>Public Website</b>, tap <b>Share Link</b>, then <b>Copy</b>.',
  },
};

let root;
// One pairing per source while its steps are on screen, with whatever was last typed or went wrong.
const pairs = {};
const fresh = () => ({ typing: false, error: '', using: false, useError: '' });
const flow = { calendar: fresh(), photos: fresh() };

// ── sources ─────────────────────────────────────────────────────────────────
// The album can also fail on this side: album/load itself couldn't be reached. The server knows nothing of that.
const offline = (kind) => kind === 'photos' && !!albumStatus().offline && !S.state.sources.photos.gen;
const troubled = (kind, src) => src.set && ((!src.loading && !src.ok) || offline(kind));

function sourceStatus(kind, src) {
  if (!src.set) return '<span class="tag">Not linked</span>';
  if (troubled(kind, src)) return `<span class="tag accent">${icon('info')}Can’t reach it</span>`;
  if (src.loading) return `<span class="tag">${icon('timer')}Loading ${KIND[kind].what}</span>`;
  return `<span class="tag ok">${icon('check')}Connected</span>`;
}

// While a link is being checked: seconds since it arrived, a bar that fills towards (never to) the end, and
// what's going on. A big shared album can keep iCloud busy for most of a minute.
const checkSecs = (p) => Math.max(0, Math.floor((Date.now() - p.since) / 1000));
const checkFill = (kind, s) => (1 - Math.exp(-s / (kind === 'photos' ? 22 : 6))) * 0.96;
function checkMsg(kind, p, s) {
  if (p.tries > 1) return 'iCloud is slow today. Asking it once more…';
  if (kind === 'calendar') return s < 8 ? 'Reading the calendar from iCloud.' : 'Still reading. Big calendars take a little longer.';
  if (s < 6) return 'Asking iCloud for the album.';
  if (s < 40) return 'Big albums take iCloud up to a minute to list. Keep this open.';
  return 'Almost there. iCloud is still listing the photos.';
}
const sentLabel = (p) => (p.device === 'this screen' ? 'Typed on this screen' : `From ${esc(p.device || 'a phone')}, ${timeFull(wall(Date.parse(p.submitted) || Date.now()))}`);

function sourceSub(kind, src) {
  const k = KIND[kind];
  if (!src.set) return src.previous?.name ? `Unlinked from ${esc(src.previous.name)}` : `Link one to show its ${k.what} here`;
  return [k.type, kind === 'photos' && src.count ? nPhotos(src.count) : '', src.masked].filter(Boolean).join(' · ');
}

function stepsHtml(kind) {
  const k = KIND[kind];
  const p = pairs[kind];
  const f = flow[kind];
  const src = S.state.sources[kind];
  const found = p?.status === 'found' && p.preview?.ok;
  const done = (n, label, end = '') => `<div class="step is-done"><div class="step-h"><span class="n">${icon('check')}</span><span class="w6">${label}</span>${end}</div>`;
  const sentStep = () => done(2, 'Send the link to this screen', `<span class="t1 c3">${icon(p.device === 'this screen' ? 'type' : 'phone')}${sentLabel(p)}</span>`);

  if (p?.status === 'checking') {
    const s = checkSecs(p);
    return `${done(1, 'Copy the public link on an iPhone')}</div>
      ${sentStep()}</div>
      <div class="step is-on"><div class="step-h"><span class="n">3</span><span class="w6">Check it and switch</span></div>
        <div class="step-b"><div class="well chk" role="status"><div class="chk-top"><span class="cur-i">${icon(k.icon)}</span>
            <div class="sub"><span class="t3 w6">Checking the ${k.noun}</span><span class="c2 chk-m">${checkMsg(kind, p, s)}</span></div>
            <span class="t3 w6 tn c3 chk-s">${s} s</span></div>
          <div class="chk-bar"><i style="transform:scaleX(${checkFill(kind, s).toFixed(3)})"></i></div></div>
          <div class="act"><button class="btn btn--soft" data-act="again" data-k="${kind}">Try a different link</button></div></div></div>`;
  }

  if (found) {
    const pv = p.preview;
    const list = kind === 'calendar'
      ? `<div class="found-l">${(pv.next || []).map((e) => { const w = wall(Date.parse(e.start)); return `<div><span class="c3 tn">${DOW3[dowOf(w)]} ${timeFull(w)}</span><span class="w5 ell">${esc(e.title)}</span></div>`; }).join('')}</div>`
      : '';
    const lead = kind === 'photos' && pv.thumbs?.length ? `<div class="thumbs">${pv.thumbs.map((t) => `<img src="${esc(t)}" alt="">`).join('')}</div>` : '';
    const count = kind === 'calendar' ? `${pv.count} events coming up` : nPhotos(pv.count);
    const use = f.using
      ? `<button class="btn btn--accent" disabled aria-busy="true">${icon('timer')}Switching…</button>`
      : `<button class="btn btn--accent" data-act="use" data-k="${kind}">${k.use}</button>`;
    const said = f.using ? `<p class="use-m c2">${kind === 'photos' ? `Switching to this album. Its ${nPhotos(pv.count)} load once it’s linked.` : 'Switching to this calendar. This takes a few seconds.'}</p>`
      : f.useError ? `<p class="use-m c2"><span class="err">${esc(f.useError)}</span></p>` : '';
    return `${done(1, 'Copy the public link on an iPhone')}</div>
      ${sentStep()}</div>
      <div class="step is-on"><div class="step-h"><span class="n">3</span><span class="w6">Check it and switch</span></div>
        <div class="step-b"><div class="well found"><div class="found-top">${lead}<div class="sub"><span class="w6">${esc(pv.name)}</span><span class="t1 c3">${k.type} · ${count}</span></div><span class="tag ok">${icon('check')}Link works</span></div>${list}</div>
          <div class="act">${use}<button class="btn btn--soft" data-act="again" data-k="${kind}"${f.using ? ' disabled' : ''}>Try a different link</button></div>
          ${said}
          ${src.set && src.name && !said ? `<div class="note">${icon('undo')}${esc(src.name)} stays saved for 7 days, so you can switch back.</div>` : ''}</div></div>`;
  }

  const wait = !p || p.status === 'starting' || !p.url;
  const stale = p && (p.status === 'expired' || p.status === 'offline');
  const msg = f.error ? `<span class="err">${esc(f.error)}</span> Send it again, or try another link.`
    : p?.status === 'expired' ? 'This code ran out. Tap New code for another.'
      : p?.status === 'offline' ? 'Couldn’t reach the internet. Try again in a minute.'
        : 'It opens a page with one box. Paste the link there and this screen picks it up in a few seconds.';
  const qr = wait || stale ? '<div class="qr wait"></div>' : `<div class="qr">${qrSvg(p.url)}</div>`;
  const state = stale ? '' : `<span class="t1 c3">${icon('timer')}Waiting for a phone</span>`;
  const type = f.typing
    ? `<form class="type" data-k="${kind}"><label class="field">${icon('link')}<input name="link" placeholder="${k.hint}" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url"></label><button class="btn btn--ink">Check it</button></form>`
    : `<div class="type"><div class="field" data-act="type" data-k="${kind}">${icon('link')}${k.hint}</div><button class="btn btn--soft" data-act="type" data-k="${kind}">${icon('type')}Type it here</button></div>`;
  return `<div class="step is-done"><div class="step-h"><span class="n">${icon('check')}</span><span class="w6">Copy the public link on an iPhone</span></div><div class="step-b path">${k.how}</div></div>
    <div class="step is-on"><div class="step-h"><span class="n">2</span><span class="w6">Send the link to this screen</span>${state}</div>
      <div class="step-b"><div class="send">${qr}<div class="sub"><span class="t3 w6">Point a phone camera at this code</span><span class="c2">${msg}</span>
        ${stale ? `<span class="code"><button class="btn btn--soft btn--sm" data-act="again" data-k="${kind}">${icon('refresh')}New code</button></span>` : p?.code ? `<span class="code t1 c3">The phone shows this screen’s code <b class="t2 tn">${spaced(p.code)}</b></span>` : ''}</div></div>
        <div class="or eyebrow">or</div>${type}</div></div>
    <div class="step is-todo"><div class="step-h"><span class="n">3</span><span class="w6">Check it and switch</span></div></div>`;
}

// A look at what the source is giving the screen, in a box 128px tall whatever it holds: the next events or the
// newest photos; how far a first load has got; what went wrong, with Try again; or what linking one would show.
const MSG = (i, title, text, end = '') => `<div class="well src-msg"><span class="cur-i">${icon(i)}</span><div class="sub"><span class="w6">${title}</span><span class="t1 c2">${text}</span></div>${end}</div>`;
const retryBtn = (kind) => `<button class="btn btn--sm" data-act="retry" data-k="${kind}">${icon('refresh')}Try again</button>`;

// The next events, a day at a time, drawn as Home's This week draws them. What fits in the look's 128px: an event
// is a 24px line, and each day after the first costs another 24px (the space and the rule between days).
const LOOK_LINES = 5;
function comingUp() {
  const now = wall();
  const timed = S.state.events.filter((e) => !e.allDay && evStart(e) > now).sort((a, b) => (evStart(a) < evStart(b) ? -1 : 1));
  const days = [];
  let room = LOOK_LINES;
  for (const e of timed) {
    const ymd = evStart(e).slice(0, 10);
    const last = days[days.length - 1];
    const cost = last && last.ymd !== ymd ? 2 : 1;
    if (cost > room) break;
    room -= cost;
    if (last && last.ymd === ymd) last.events.push(e);
    else days.push({ ymd, events: [e] });
  }
  return days;
}

// How far the album's first load has got. The count comes back with each step of album/load (every few seconds).
// Before the first one there is no count to show (the album may still have to be listed), so the bar creeps over
// its first eighth; after that it follows the photos loaded.
const LIST_PART = 0.125;
function albumLoad() {
  const { progress } = S.state.sources.photos;
  const { busy, since } = albumStatus();
  const s = busy ? Math.max(0, Math.floor((Date.now() - since) / 1000)) : 0;
  if (progress?.total) {
    const part = Math.min(1, progress.done / progress.total);
    return { fill: LIST_PART + (1 - LIST_PART) * part, title: `${progress.done.toLocaleString('en-US')} of ${nPhotos(progress.total)}`, text: busy ? 'iCloud hands them over a few hundred at a time.' : 'Paused. The screen carries on by itself in a few minutes.', end: `${Math.round(part * 100)}%`, busy };
  }
  return { fill: busy ? LIST_PART * (1 - Math.exp(-s / 15)) : 0, title: busy ? 'Asking iCloud for the photos' : 'Waiting for iCloud', text: !busy ? 'The screen asks again by itself in a few minutes.' : s < 10 ? 'The first ones arrive in a few seconds.' : 'A big album takes iCloud up to a minute to list.', end: busy ? `${s} s` : '', busy };
}
function albumLoadHtml() {
  const a = albumLoad();
  return `<div class="well chk src-load" role="status"><div class="chk-top"><span class="cur-i">${icon('photos')}</span>
      <div class="sub"><span class="w6 chk-t">${a.title}</span><span class="t1 c2 chk-m">${a.text}</span></div>
      ${a.busy ? `<span class="t3 w6 tn c3 chk-s">${a.end}</span>` : retryBtn('photos')}</div>
    <div class="chk-bar"><i style="transform:scaleX(${a.fill.toFixed(3)})"></i></div></div>`;
}

function sourceLook(kind, src) {
  const k = KIND[kind];
  if (!src.set) return MSG(k.icon, 'Nothing to show yet', k.none);
  if (troubled(kind, src)) {
    const why = offline(kind) ? 'The screen couldn’t reach its server.' : esc(src.error || (kind === 'photos' ? 'The album’s photos didn’t load.' : 'Couldn’t reach the calendar.'));
    const had = kind === 'photos' ? src.gen : src.checked;
    return MSG('info', kind === 'photos' ? 'Couldn’t load the photos' : 'Couldn’t reach the calendar', `${why} ${had ? `The ${k.what} from before stay up, and the` : 'The'} screen keeps trying by itself.`, retryBtn(kind));
  }
  if (src.loading) return kind === 'photos' ? albumLoadHtml() : MSG('timer', 'Reading the calendar from iCloud', 'Its events show here within a minute.');
  if (kind === 'calendar') {
    const rows = comingUp().map((d) => `<div class="src-day"><div class="src-day-n"><span class="t3 w6 tn">${ymdParts(d.ymd).d}</span><span class="eyebrow">${DOW3[dowOf(d.ymd)]}</span></div>
      <div>${d.events.map((e) => `<div class="src-dl"><span class="tm tn">${tcol(timeShort(evStart(e)))}</span><span>${esc(e.title)}</span></div>`).join('')}</div></div>`).join('');
    return rows ? `<a class="src-evs" data-go="calendar">${rows}</a>` : MSG('calendar', 'Nothing coming up', 'No timed events in the next two weeks.');
  }
  const hidden = new Set(S.state.flags.hidden);
  const four = S.state.photos.filter((p) => !hidden.has(p.id)).slice(0, 4);
  // Each picture gets its address when it is drawn (fillPhotos, in draw): the addresses only last 20 minutes.
  return `<a class="src-th" data-go="photos">${four.map((p) => photoImg(p, 't')).join('')}${'<span></span>'.repeat(4 - four.length)}</a>`;
}

function sourcePanel(kind) {
  const k = KIND[kind];
  const src = S.state.sources[kind];
  const prev = src.previous?.name ? src.previous : null;
  const eyebrow = !src.set ? k.look : troubled(kind, src) ? 'What happened' : src.loading ? `Loading ${k.what}` : k.look;
  const link = src.set ? `<button class="btn" data-act="link" data-k="${kind}">Link a new ${k.noun}</button><button class="btn btn--soft" data-act="unlink" data-k="${kind}">Unlink</button>`
    : `<button class="btn btn--ink" data-act="link" data-k="${kind}">Link ${k.a} ${k.noun}</button>`;
  const back = prev ? `<button class="btn btn--soft" data-act="undo" data-k="${kind}">${icon('undo')}Switch back</button>` : '';
  const note = prev ? `${icon('undo')}<span class="ell">Switch back returns to ${esc(prev.name)}, saved until ${shortDate(wall(Date.parse(prev.until)))}.</span>` : `${icon('lock')}${k.privacy}`;
  return `<div class="panel src" id="src-${kind}"><div class="ph"><span class="h3">${k.title}</span><span class="ph-end">${sourceStatus(kind, src)}</span></div>
    <div class="well cur"><span class="cur-i">${icon(k.icon)}</span>
      <div class="sub"><span class="w6 ell">${esc(src.name || (src.set ? (kind === 'photos' ? 'Shared album' : 'Family calendar') : `No ${k.noun} linked`))}</span><span class="t1 c3 ell">${sourceSub(kind, src)}</span></div>
      ${src.set && src.checked ? `<span class="t1 c3">Checked ${timeFull(wall(Date.parse(src.checked)))}</span>` : ''}</div>
    <span class="eyebrow src-l">${eyebrow}</span>
    <div class="src-pv">${sourceLook(kind, src)}</div>
    <div class="src-act">${back}<span class="src-gap"></span>${link}</div>
    <div class="note">${note}</div></div>`;
}

function startPairing(kind) {
  pairs[kind]?.stop();
  flow[kind] = fresh();
  pairs[kind] = pairing(kind, (p) => {
    // A link that didn't work: say why and offer a fresh code straight away.
    if (p.status === 'error') { flow[kind].error = p.error || 'That link didn’t work.'; p.start(); return; }
    if (p.status === 'found' || p.status === 'checking') flow[kind].typing = false;
    if (p.status === 'checking') ticking();
    drawSteps(kind);
  });
  pairs[kind].start();
}

function stopPairing(kind) {
  pairs[kind]?.stop();
  delete pairs[kind];
}

// The steps are in the dialog, for both.
const stepsEl = (kind) => document.getElementById('sheet')?.querySelector(`#steps-${kind}`);

// Once a second while a link is being checked or the album's first load is running: only the seconds, the message
// and the bar change.
let ticker = 0;
function ticking() {
  if (ticker) return;
  ticker = setInterval(() => {
    let any = false;
    const set = (el, sel, text) => { const x = el.querySelector(sel); if (x && x.textContent !== text) x.textContent = text; };
    for (const kind of ['calendar', 'photos']) {
      const p = pairs[kind];
      const el = p?.status === 'checking' && stepsEl(kind);
      if (!el) continue;
      any = true;
      const s = checkSecs(p);
      set(el, '.chk-s', `${s} s`);
      set(el, '.chk-m', checkMsg(kind, p, s));
      const bar = el.querySelector('.chk-bar i');
      if (bar) bar.style.transform = `scaleX(${checkFill(kind, s).toFixed(3)})`;
    }
    const load = root?.querySelector('.src-load');
    if (load && albumStatus().busy) {
      any = true;
      const a = albumLoad();
      set(load, '.chk-t', a.title);
      set(load, '.chk-m', a.text);
      set(load, '.chk-s', a.end);
      load.querySelector('.chk-bar i').style.transform = `scaleX(${a.fill.toFixed(3)})`;
    }
    if (!any) { clearInterval(ticker); ticker = 0; }
  }, 1000);
}

function drawSteps(kind) {
  const el = stepsEl(kind);
  if (el) el.innerHTML = stepsHtml(kind);
  const form = el?.querySelector('form.type');
  if (!form) return;
  form.addEventListener('submit', (ev) => { ev.preventDefault(); typed(form); });
  if (document.activeElement?.tagName !== 'INPUT') form.link.focus();
}

// Linking a calendar or an album: the same three steps, in a dialog. The code is asked for when it opens and
// dropped when it closes.
function linkSheet(kind) {
  const k = KIND[kind];
  sheet(S.state.sources[kind].set ? `Link a new ${k.noun}` : `Link ${k.a} ${k.noun}`, `<div class="src-sheet" id="steps-${kind}"></div>
    <div class="note src-sheet-n">${icon('lock')}Links are kept private and are never shown in full.</div>`, {
    wide: true,
    onAct: (name, t) => act(name, t),
    onClose: () => stopPairing(kind),
  });
  startPairing(kind);
  drawSteps(kind);
}

// Both sources switch the same way. The button says it's working until the server answers, and the answer is the
// state with the new source in it, so Settings, Home and the Calendar all show the same thing. If the answer is lost,
// the screen asks for the state and looks for this pairing's code before saying it didn't work: the switch may well
// have been saved. Tapping again is safe; the same link isn't switched twice.
async function useSource(kind) {
  const p = pairs[kind];
  const f = flow[kind];
  if (!p?.code || f.using) return;
  const from = S.state.sources[kind].set ? S.state.sources[kind].name : '';
  Object.assign(f, { using: true, useError: '' });
  drawSteps(kind);
  let st = null;
  let failed = null;
  try {
    st = await api('source/use', { body: { code: p.code }, timeout: 45000 });
  } catch (err) {
    failed = err;
    try {
      const now = await api('state', { timeout: 20000 });
      if (now.sources?.[kind]?.code === p.code) st = now;
      else setState(now);
    } catch { /* still offline: say so below */ }
  }
  if (pairs[kind] !== p) return;
  f.using = false;
  if (!st) {
    if (failed?.status === 400) {
      startPairing(kind);
      flow[kind].error = 'That link has run out.';
      return drawSteps(kind);
    }
    f.useError = 'Couldn’t switch. Check the internet connection, then tap again.';
    return drawSteps(kind);
  }
  setState(st);
  const src = S.state.sources[kind];
  closeSheet();
  draw();
  const loading = src.loading ? (kind === 'photos' ? ' Its photos are loading.' : ' Its events are loading.') : '';
  toast(`Switched to ${src.name || KIND[kind].noun}.${loading}`, from && from !== src.name ? { action: 'Undo', onAction: () => undo(kind) } : {});
}

// Unlink: the same for both. The screen stops using the link (even one set up in Vercel), and keeps it for
// 7 days so it can be switched back.
function unlinkSheet(kind) {
  const k = KIND[kind];
  const src = S.state.sources[kind];
  const name = src.name || (kind === 'photos' ? 'the shared album' : 'the calendar');
  const html = (busy, err = '') => `<p class="t2 c2">The screen stops showing ${kind === 'photos' ? 'photos from' : 'events from'} <b>${esc(name)}</b>. You can switch back to it for 7 days.</p>
    ${err ? `<p class="sheet-err">${esc(err)}</p>` : ''}
    <div class="sheet-act"><button class="btn btn--soft" data-sheet="keep"${busy ? ' disabled' : ''}>Keep it</button>
      <button class="btn btn--ink" data-sheet="unlink"${busy ? ' disabled aria-busy="true"' : ''}>${busy ? `${icon('timer')}Unlinking…` : `Unlink ${k.noun}`}</button></div>`;
  let busy = false;
  const box = sheet(`Unlink this ${k.noun}?`, `<div id="unlink-b">${html(false)}</div>`, {
    onAct: async (name) => {
      if (busy) return;
      if (name === 'keep') return closeSheet();
      if (name !== 'unlink') return;
      busy = true;
      const el = box.querySelector('#unlink-b');
      el.innerHTML = html(true);
      try {
        setState(await api('source/unlink', { body: { kind }, timeout: 30000 }));
      } catch {
        busy = false;
        el.innerHTML = html(false, 'Couldn’t unlink it. Check the internet connection, then try again.');
        return;
      }
      closeSheet();
      draw();
      toast(`Unlinked ${src.name || k.noun}`, S.state.sources[kind].previous ? { action: 'Undo', onAction: () => undo(kind) } : {});
    },
  });
}

async function undo(kind) {
  try {
    setState(await api('source/undo', { body: { kind } }));
    toast(`Switched back to ${S.state.sources[kind].name}`);
  } catch {
    toast('Couldn’t switch back. Try again.');
  }
}

// Try again, on a source that couldn't be reached. The album has a loader of its own; the calendar is read again
// with the state.
let retrying = false;
async function retry(kind) {
  if (kind === 'photos') return retryAlbum();
  if (retrying) return;
  retrying = true;
  try {
    setState(await api('state', { timeout: 30000 }));
    if (!S.state.sources.calendar.ok && !S.state.sources.calendar.loading) toast('Still can’t reach the calendar.');
  } catch {
    toast('Couldn’t reach the server. Try again in a minute.');
  }
  retrying = false;
}

async function typed(form) {
  const kind = form.dataset.k;
  const value = form.link.value.trim();
  if (!value) return;
  flow[kind].error = '';
  form.querySelector('button').disabled = true;
  try {
    await pairs[kind].typed(value);
  } catch {
    flow[kind].error = 'Couldn’t check that link. Try again in a minute.';
    drawSteps(kind);
  }
}

// ── appearance and general ─────────────────────────────────────────────────
function lookPanel() {
  const a = S.state.settings.appearance;
  const note = a.mode === 'auto' ? `Auto switches to dark at sunset, ${timeFull(sun().set)} today.`
    : a.mode === 'light' ? 'Light all day. Quiet hours still switch to dark.' : 'Dark all day.';
  const modes = [['light', 'sun', 'Light'], ['auto', 'mode', 'Auto'], ['dark', 'moon', 'Dark']];
  return `<div class="panel look"><div class="ph"><span class="h3">Appearance</span></div>
    <div class="seg seg--fill">${modes.map(([v, i, l]) => `<button${a.mode === v ? ' class="on"' : ''} data-act="mode" data-v="${v}">${icon(i)}${l}</button>`).join('')}</div>
    <div class="note">${note}</div></div>`;
}

const seg = (key, field, opts) => `<div class="seg">${opts.map(([v, l]) => `<button${S.state.settings[key][field] === v ? ' class="on"' : ''} data-act="set" data-key="${key}" data-f="${field}" data-v="${v}">${l}</button>`).join('')}</div>`;
const chev = (act, label, value) => `<a class="row" data-act="${act}"><span class="w5">${label}</span><span class="end">${value}${icon('cr')}</span></a>`;

function generalPanel() {
  const g = S.state.settings.general;
  const tr = (S.state.translations || []).find((t) => t.id === g.translation);
  return `<div class="panel list grow"><div class="ph ph--list"><span class="h3">General</span></div>
    ${chev('name', 'Name on Home', esc(g.name))}
    ${chev('place', 'Location', esc(g.place.name))}
    ${chev('zone', 'Time zone', esc(zoneName(g.place.tz)))}
    <div class="row"><span class="w5">Temperature</span>${seg('general', 'units', [['fahrenheit', '°F'], ['celsius', '°C']])}</div>
    <div class="row"><span class="w5">Clock</span>${seg('general', 'clock', [['12', '12-hour'], ['24', '24-hour']])}</div>
    <div class="row"><span class="w5">Week starts on</span>${seg('general', 'weekStart', [[0, 'Sunday'], [1, 'Monday']])}</div>
    ${chev('translation', 'Bible translation', tr?.abbr || g.translation.toUpperCase())}</div>`;
}

// ── birthdays and countdowns ───────────────────────────────────────────────
const dates = () => upcomingDates(S.state.birthdays, S.state.settings.countdowns, S.state.today);

const dateRow = (d) => `<a class="row" data-act="date" data-kind="${d.kind}" data-key="${esc(d.key)}"><span class="w5 ell">${esc(d.label)}</span><span class="end tn">${shortDate(d.date)}${icon('cr')}</span></a>`;

function datesPanel() {
  const all = dates();
  const rows = all.length > MAX_DATES ? [...all.slice(0, MAX_DATES - 1).map(dateRow), `<a class="row" data-act="all-dates"><span class="w5">${all.length - MAX_DATES + 1} more</span><span class="end">${icon('cr')}</span></a>`] : all.map(dateRow);
  return `<div class="panel list dates"><div class="ph ph--list"><span class="h3">Birthdays and countdowns</span><span class="ph-end ph-c"><button class="btn btn--soft btn--xs" data-act="add-date">${icon('plus')}Add</button></span></div>
    ${rows.join('') || '<div class="row c3">Add birthdays and big days to count down to on Home.</div>'}
    <div class="note">These count down on Home. Holidays are added for you.</div></div>`;
}

// ── screen ──────────────────────────────────────────────────────────────────
function screenPanel() {
  const s = S.state.settings.screen;
  return `<div class="panel list grow"><div class="ph ph--list"><span class="h3">Screen</span></div>
    ${chev('quiet', 'Quiet hours', `<span class="tn">${hm(s.quietFrom)} to ${hm(s.quietTo)}</span>`)}
    ${chev('return', 'Go back to Home after', minutes(s.returnHome))}
    <div class="row" data-act="dim"><span class="w5">Dim photos at night</span><span class="tog${s.dimPhotos ? ' on' : ''}" role="switch" aria-checked="${s.dimPhotos}"></span></div></div>`;
}

function thisScreen() {
  return `<div class="panel self"><div class="ph"><span class="h3">This screen</span></div>
    <a class="well cur" data-act="phone"><span class="cur-i">${icon('qr')}</span>
      <div class="sub"><span class="w6">Change settings from a phone</span><span class="t1 c3 ell">Scan a code to open this page there</span></div>${icon('cr')}</a>
    <div class="self-act"><span class="note">Superscreen ${RELEASE} · Up to date</span><button class="btn btn--sm" data-act="reload">${icon('refresh')}Reload</button></div></div>`;
}

// ── sheets ──────────────────────────────────────────────────────────────────
const optRow = (v, label, on, end = '') => `<button class="row opt" data-sheet="pick" data-v="${esc(v)}"><span class="w5">${label}</span><span class="end">${end}${on ? icon('check', 'ok') : ''}</span></button>`;

function pickSheet(title, opts, cur, onPick, note = '') {
  sheet(title, `${opts.map(([v, l, end]) => optRow(v, l, String(v) === String(cur), end)).join('')}${note ? `<p class="sheet-note c3">${note}</p>` : ''}`, {
    onAct: (name, t) => { if (name === 'pick') { closeSheet(); onPick(t.dataset.v); } },
  });
}

function nameSheet() {
  const box = sheet('Name on Home', `<form class="field" id="name-f">${icon('pencil')}<input id="name-in" maxlength="40" value="${esc(S.state.settings.general.name)}" autocomplete="off"></form>
    <p class="sheet-note c3">Shown large at the top of Home.</p><div class="sheet-act"><button class="btn btn--ink" data-sheet="save">Save</button></div>`, {
    onAct: (name) => { if (name === 'save') submit(); },
  });
  const input = box.querySelector('#name-in');
  const submit = () => { const v = input.value.trim(); if (v) { closeSheet(); save('general', { name: v }); } };
  box.querySelector('#name-f').onsubmit = (ev) => { ev.preventDefault(); submit(); };
  input.focus();
}

function placeSheet() {
  let places = [];
  let timer = 0;
  const list = () => places.map((p, i) => `<button class="row opt" data-sheet="pick" data-i="${i}"><span class="w5">${esc(p.name)}</span><span class="end">${esc(zoneName(p.tz || ''))}</span></button>`).join('');
  const box = sheet('Location', `<form class="field" id="place-f">${icon('search')}<input id="place-in" maxlength="80" placeholder="Town or city" autocomplete="off"></form>
    <div class="place-list" id="place-l"></div><p class="sheet-note c3">Used for the weather, sunrise and sunset.</p>`, {
    onAct: (name, t) => {
      if (name !== 'pick') return;
      const p = places[+t.dataset.i];
      closeSheet();
      save('general', { place: { name: p.name, lat: p.lat, lon: p.lon, tz: p.tz || S.state.settings.general.place.tz } });
    },
  });
  const input = box.querySelector('#place-in');
  const search = async () => {
    const q = input.value.trim();
    if (q.length < 2) { places = []; box.querySelector('#place-l').innerHTML = ''; return; }
    try { places = (await api(`geocode?q=${encodeURIComponent(q)}`)).places; } catch { places = []; }
    if (input.value.trim() === q) box.querySelector('#place-l').innerHTML = list() || '<p class="c3">No places found.</p>';
  };
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(search, 350); };
  box.querySelector('#place-f').onsubmit = (ev) => { ev.preventDefault(); search(); };
  input.focus();
}

function quietSheet() {
  let { quietFrom, quietTo } = S.state.settings.screen;
  const chips = (list, cur, f) => `<div class="sheet-chips">${list.map((t) => `<button class="chip tn${t === cur ? ' on' : ''}" data-sheet="${f}" data-v="${t}">${hm(t)}</button>`).join('')}</div>`;
  const html = () => `<p class="c2">The screen turns dark and dims until someone touches it.</p>
    <span class="eyebrow" style="margin-top:var(--sp-6)">Starts at</span>${chips(QUIET_FROM, quietFrom, 'from')}
    <span class="eyebrow" style="margin-top:var(--sp-6)">Ends at</span>${chips(QUIET_TO, quietTo, 'to')}
    <div class="sheet-act"><button class="btn btn--ink" data-sheet="ok">${hm(quietFrom)} to ${hm(quietTo)}</button></div>`;
  const box = sheet('Quiet hours', `<div id="quiet-b">${html()}</div>`, {
    wide: true,
    onAct: (name, t) => {
      if (name === 'from') quietFrom = t.dataset.v;
      if (name === 'to') quietTo = t.dataset.v;
      if (name === 'ok') { closeSheet(); return save('screen', { quietFrom, quietTo }); }
      box.querySelector('#quiet-b').innerHTML = html();
    },
  });
}

// Add or change a birthday or countdown.
function dateSheet(item) {
  const today = S.state.today;
  const b = item?.kind === 'birthday' ? S.state.birthdays.find((x) => x.name === item.key) : null;
  const c = item?.kind === 'countdown' ? S.state.settings.countdowns.find((x) => x.label === item.key) : null;
  let kind = item?.kind || 'birthday';
  const value = dateValue(b, c, today);
  const box = sheet(item ? item.label : 'Add a date', `<form id="date-f">
      ${item ? '' : `<div class="seg seg--fill" style="margin-top:0">${[['birthday', 'Birthday'], ['countdown', 'Countdown']].map(([v, l]) => `<button type="button"${kind === v ? ' class="on"' : ''} data-sheet="kind" data-v="${v}">${l}</button>`).join('')}</div>`}
      <label class="field" style="margin-top:var(--sp-4)">${icon('pencil')}<input id="d-name" maxlength="40" value="${esc(b?.name || c?.label || '')}" placeholder="${namePlaceholder(kind)}" autocomplete="off"></label>
      <label class="field date-in">${icon('calendar')}<input id="d-date" type="date" value="${value}"></label>
      <p class="sheet-note c3" id="d-note">${dateNote(kind)}</p>
      <p class="sheet-err" id="d-err" hidden></p></form>
    <div class="sheet-act">${item ? `<button class="btn btn--soft" data-sheet="remove">${icon('trash')}Remove</button>` : ''}<button class="btn btn--ink" data-sheet="save">${item ? 'Save' : 'Add'}</button></div>`, {
    onAct: async (name, t) => {
      if (name === 'kind') {
        kind = t.dataset.v;
        for (const x of box.querySelectorAll('[data-sheet="kind"]')) x.classList.toggle('on', x === t);
        box.querySelector('#d-name').placeholder = namePlaceholder(kind);
        box.querySelector('#d-note').textContent = dateNote(kind);
      }
      if (name === 'save') submit();
      if (name === 'remove') {
        closeSheet();
        if (b) setState(await api('birthdays', { body: { delete: b.name } }).catch(() => (toast('Couldn’t remove that. Try again.'), S.state)));
        if (c) save('countdowns', S.state.settings.countdowns.filter((x) => x !== c));
      }
    },
  });
  const err = (text) => { const e = box.querySelector('#d-err'); e.textContent = text; e.hidden = false; };
  const submit = async () => {
    const change = dateChange({ kind, label: box.querySelector('#d-name').value.trim(), date: box.querySelector('#d-date').value, today, birthday: b, countdown: c, countdowns: S.state.settings.countdowns });
    if (change.error) return err(change.error);
    closeSheet();
    if (change.countdowns) return save('countdowns', change.countdowns);
    try { setState(await api('birthdays', { body: change.birthdays })); } catch { toast('Couldn’t save that. Try again.'); }
  };
  box.querySelector('#date-f').onsubmit = (ev) => { ev.preventDefault(); submit(); };
}

function allDatesSheet() {
  sheet('Birthdays and countdowns', `<div class="sheet-scroll">${dates().map((d) => `<button class="row opt" data-sheet="open" data-kind="${d.kind}" data-key="${esc(d.key)}"><span class="w5">${esc(d.label)}</span><span class="end tn">${shortDate(d.date)}${icon('cr')}</span></button>`).join('')}</div>`, {
    onAct: (name, t) => { if (name === 'open') dateSheet(dates().find((d) => d.kind === t.dataset.kind && d.key === t.dataset.key)); },
  });
}

// "Change settings from a phone": the code opens General, Screen and Birthdays on the phone, nothing else.
let phone = null;
function phoneSheet() {
  let seen = '';
  let device = '';
  const refresh = async () => { try { setState(await api('state')); } catch { /* the usual refresh catches up */ } };
  const body = (x) => {
    if (x.status === 'claimed') {
      return `<div class="send"><div class="qr done">${icon('circlecheck')}</div><div class="sub"><span class="t3 w6">Open on ${esc(x.device || 'a phone')}</span>
        <span class="c2">Changes made there show up here as they’re saved. The page on the phone works for 30 minutes.</span></div></div>
        <div class="sheet-act"><button class="btn btn--ink" data-sheet="close">Done</button></div>`;
    }
    const stale = x.status === 'expired' || x.status === 'offline';
    const qr = stale || x.status === 'starting' || !x.url ? '<div class="qr wait"></div>' : `<div class="qr">${qrSvg(x.url)}</div>`;
    const msg = x.status === 'expired' ? 'This code ran out. Tap New code for another.'
      : x.status === 'offline' ? 'Couldn’t reach the internet. Try again in a minute.'
        : 'It opens General, Screen, and Birthdays and countdowns on the phone. Nothing else can be changed from there.';
    return `<div class="send">${qr}<div class="sub"><span class="t3 w6">Point a phone camera at this code</span><span class="c2">${msg}</span>
      ${x.code && x.status === 'waiting' ? `<span class="code t1 c3">The phone shows this screen’s code <b class="t2 tn">${spaced(x.code)}</b></span>` : ''}</div></div>
      ${stale ? '<div class="sheet-act"><button class="btn btn--ink" data-sheet="again">New code</button></div>' : ''}`;
  };
  const box = sheet('Change settings from a phone', '<div id="phone-b"></div>', {
    wide: true,
    onAct: (name) => { if (name === 'again') phone.start(); },
    onClose: () => {
      phone?.stop();
      phone = null;
      if (seen) refresh();
    },
  });
  phone = pairing('settings', (x) => {
    if (x.device) device = x.device;
    if (x.changed && x.changed !== seen) { seen = x.changed; refresh(); }
    if (x.status === 'ended') {
      closeSheet();
      if (seen) toast(`Settings changed from ${device || 'a phone'}`);
      return;
    }
    const el = box.querySelector('#phone-b');
    if (el) el.innerHTML = body(x);
  });
  phone.start();
}

// ── view ────────────────────────────────────────────────────────────────────
function draw() {
  if (!root) return;
  root.innerHTML = `<header class="hdr"><div class="hdr-t"><h1>Settings</h1><span class="hdr-sub">Changes are saved as you make them</span></div>
    <div class="hdr-end"><div class="status">${statusHtml()}</div></div></header>
    <main class="body"><section class="stack">${sourcePanel('calendar')}${sourcePanel('photos')}</section>
      <section class="stack">${lookPanel()}${generalPanel()}</section>
      <section class="stack">${datesPanel()}${screenPanel()}${thisScreen()}</section></main>`;
  if (root.querySelector('.src-load')) ticking();
  fillPhotos(root);
}

async function act(name, t) {
  const kind = t.dataset.k;
  if (name === 'type') { flow[kind].typing = true; return drawSteps(kind); }
  if (name === 'again') { startPairing(kind); return drawSteps(kind); }
  if (name === 'use') return useSource(kind);
  if (name === 'undo') return undo(kind);
  if (name === 'unlink') return unlinkSheet(kind);
  if (name === 'link') return linkSheet(kind);
  if (name === 'retry') return retry(kind);
  if (name === 'mode') return save('appearance', { mode: t.dataset.v });
  if (name === 'set') {
    const v = t.dataset.f === 'weekStart' ? +t.dataset.v : t.dataset.v;
    return save(t.dataset.key, { [t.dataset.f]: v });
  }
  if (name === 'name') return nameSheet();
  if (name === 'place') return placeSheet();
  if (name === 'zone') {
    const g = S.state.settings.general;
    return pickSheet('Time zone', zoneOptions(g.place.tz), g.place.tz, (tz) => save('general', { place: { ...g.place, tz } }));
  }
  if (name === 'translation') {
    const opts = (S.state.translations || []).map((x) => [x.id, x.name, x.abbr]);
    return pickSheet('Bible translation', opts, S.state.settings.general.translation, (v) => save('general', { translation: v }), 'Used for the verse every day. Verses the family added keep their own wording.');
  }
  if (name === 'quiet') return quietSheet();
  if (name === 'return') return pickSheet('Go back to Home after', RETURN.map((n) => [n, minutes(n)]), S.state.settings.screen.returnHome, (v) => save('screen', { returnHome: +v }), 'How long the screen waits after the last touch.');
  if (name === 'dim') return save('screen', { dimPhotos: !S.state.settings.screen.dimPhotos });
  if (name === 'add-date') return dateSheet(null);
  if (name === 'all-dates') return allDatesSheet();
  if (name === 'date') return dateSheet(dates().find((d) => d.kind === t.dataset.kind && d.key === t.dataset.key));
  if (name === 'reload') return location.reload();
  if (name === 'phone') return phoneSheet();
}

export default {
  render(el) {
    root = el;
    draw();
  },
  tick(el) {
    const s = el.querySelector('.hdr .status');
    if (s) s.innerHTML = statusHtml();
  },
  leave() {
    stopPairing('calendar');
    stopPairing('photos');
    root = null;
  },
  // Someone typing a link, or changing settings on a phone, shouldn't be sent back to Home halfway through.
  // Nor while a link is being checked or switched to: going Home would close the steps and lose the answer.
  keepAwake: () => ['calendar', 'photos'].some((k) => flow[k].typing || flow[k].using || pairs[k]?.status === 'checking') || phone?.status === 'claimed',
  act,
};
