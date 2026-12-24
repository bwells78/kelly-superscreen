// The household settings a phone can change: General, Birthdays and countdowns, and Screen. Two pages show them:
// /phone (opened from a code on the screen, for 30 minutes) and the phone site's Settings (opened with the
// household's key). Each gives this its own way to read and save, and draws html() inside its own page.
//
//   data()              → { settings, translations, today, birthdays }
//   save(key, value)    saves part of one settings group (or the whole countdowns list)
//   saveBirthdays(body) { birthdays: [...] } or { delete: name }
//   geocode(query)      → [{ name, lat, lon, tz }]
import { icon } from './icons.js';
import { esc, shortDate } from './util.js';
import { sheet, closeSheet } from './phone-ui.js';
import { zoneName, zoneOptions, QUIET_FROM, QUIET_TO, RETURN, minutes, hm, upcomingDates, dateChange, dateValue, namePlaceholder, dateNote } from './prefs.js';

export const chev = (act, label, value) => `<a class="row" data-act="${act}"><span class="w5">${label}</span><span class="end"><span>${value}</span>${icon('cr')}</span></a>`;
export const select = (set, label, value, opts, cur) => `<label class="row"><span class="w5">${label}</span><span class="end"><span>${esc(value)}</span>${icon('cr')}</span>
  <select data-set="${set}" aria-label="${label}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;

export function settingsUi({ data, save, saveBirthdays, geocode }) {
  const seg = (label, key, field, opts) => `<div class="row"><span class="w5">${label}</span><div class="seg">${opts.map(([v, l]) => `<button${data().settings[key][field] === v ? ' class="on"' : ''} data-act="seg" data-key="${key}" data-f="${field}" data-v="${v}">${l}</button>`).join('')}</div></div>`;

  function html() {
    const { settings: s, translations, today, birthdays } = data();
    const g = s.general;
    const sc = s.screen;
    const h24 = g.clock === '24';
    const tr = translations.find((t) => t.id === g.translation);
    const dates = upcomingDates(birthdays, s.countdowns, today);
    return `<section class="panel list"><div class="ph ph--list"><span class="h3">General</span></div>
      ${chev('name', 'Name on Home', esc(g.name))}
      ${chev('place', 'Location', esc(g.place.name))}
      ${select('zone', 'Time zone', zoneName(g.place.tz), zoneOptions(g.place.tz), g.place.tz)}
      ${seg('Temperature', 'general', 'units', [['fahrenheit', '°F'], ['celsius', '°C']])}
      ${seg('Clock', 'general', 'clock', [['12', '12-hour'], ['24', '24-hour']])}
      ${seg('Week starts on', 'general', 'weekStart', [[0, 'Sunday'], [1, 'Monday']])}
      ${select('translation', 'Bible translation', tr?.abbr || g.translation.toUpperCase(), translations.map((t) => [t.id, `${t.name} (${t.abbr})`]), g.translation)}
    </section>
    <section class="panel list"><div class="ph ph--list"><span class="h3">Birthdays and countdowns</span><span class="ph-end ph-c"><button class="btn btn--soft btn--xs" data-act="add-date">${icon('plus')}Add</button></span></div>
      ${dates.map((d) => `<a class="row" data-act="date" data-kind="${d.kind}" data-key="${esc(d.key)}"><span class="w5 ell">${esc(d.label)}</span><span class="end tn">${shortDate(d.date)}${icon('cr')}</span></a>`).join('') || '<div class="row empty">Nothing yet. Tap Add for a birthday or a big day.</div>'}
      <div class="note">These count down on Home. Holidays are added for you.</div>
    </section>
    <section class="panel list"><div class="ph ph--list"><span class="h3">Screen</span></div>
      ${chev('quiet', 'Quiet hours', `<span class="tn">${hm(sc.quietFrom, h24)} to ${hm(sc.quietTo, h24)}</span>`)}
      ${select('return', 'Go back to Home after', minutes(sc.returnHome), RETURN.map((n) => [n, minutes(n)]), sc.returnHome)}
      <div class="row" data-act="dim"><span class="w5">Dim photos at night</span><span class="tog${sc.dimPhotos ? ' on' : ''}" role="switch" aria-checked="${sc.dimPhotos}"></span></div>
    </section>`;
  }

  function nameSheet() {
    const box = sheet('Name on Home', `<form class="field" id="f">${icon('pencil')}<input id="in" maxlength="40" value="${esc(data().settings.general.name)}" autocomplete="off" enterkeyhint="done"></form>
      <p class="s-note">Shown large at the top of Home.</p><div class="s-act"><button class="btn btn--ink" data-sheet="save">Save</button></div>`, (name) => { if (name === 'save') submit(); });
    const input = box.querySelector('#in');
    const submit = () => { const v = input.value.trim(); if (v) { closeSheet(); save('general', { name: v }); } };
    box.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); submit(); };
    input.focus();
  }

  function placeSheet() {
    let places = [];
    let timer = 0;
    const box = sheet('Location', `<form class="field" id="f">${icon('search')}<input id="in" maxlength="80" placeholder="Town or city" autocomplete="off" enterkeyhint="search"></form>
      <div id="l"></div><p class="s-note">Used for the weather, sunrise and sunset.</p>`, (name, t) => {
      if (name !== 'pick') return;
      const p = places[+t.dataset.i];
      closeSheet();
      save('general', { place: { name: p.name, lat: p.lat, lon: p.lon, tz: p.tz || data().settings.general.place.tz } });
    });
    const input = box.querySelector('#in');
    const search = async () => {
      const q = input.value.trim();
      if (q.length < 2) { places = []; box.querySelector('#l').innerHTML = ''; return; }
      try { places = await geocode(q); } catch { places = []; }
      if (input.value.trim() !== q || !box.isConnected) return;
      box.querySelector('#l').innerHTML = places.map((p, i) => `<button class="row opt" data-sheet="pick" data-i="${i}"><span class="w5 ell">${esc(p.name)}</span><span class="end">${esc(zoneName(p.tz || ''))}</span></button>`).join('')
        || '<p class="s-note">No places found.</p>';
    };
    input.oninput = () => { clearTimeout(timer); timer = setTimeout(search, 350); };
    box.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); clearTimeout(timer); input.blur(); search(); };
    input.focus();
  }

  function quietSheet() {
    let { quietFrom, quietTo } = data().settings.screen;
    const h24 = data().settings.general.clock === '24';
    const chips = (list, cur, f) => `<div class="chips">${list.map((t) => `<button class="chip tn${t === cur ? ' on' : ''}" data-sheet="${f}" data-v="${t}">${hm(t, h24)}</button>`).join('')}</div>`;
    const body = () => `<p class="c2">The screen turns dark and dims until someone touches it.</p>
      <span class="eyebrow" style="display:block;margin-top:var(--sp-6)">Starts at</span>${chips(QUIET_FROM, quietFrom, 'from')}
      <span class="eyebrow">Ends at</span>${chips(QUIET_TO, quietTo, 'to')}
      <div class="s-act"><button class="btn btn--ink" data-sheet="ok">${hm(quietFrom, h24)} to ${hm(quietTo, h24)}</button></div>`;
    const box = sheet('Quiet hours', `<div id="b">${body()}</div>`, (name, t) => {
      if (name === 'from') quietFrom = t.dataset.v;
      if (name === 'to') quietTo = t.dataset.v;
      if (name === 'ok') { closeSheet(); return save('screen', { quietFrom, quietTo }); }
      box.querySelector('#b').innerHTML = body();
    });
  }

  function dateSheet(item) {
    const { today, birthdays, settings } = data();
    const b = item?.kind === 'birthday' ? birthdays.find((x) => x.name === item.key) : null;
    const c = item?.kind === 'countdown' ? settings.countdowns.find((x) => x.label === item.key) : null;
    let kind = item?.kind || 'birthday';
    const box = sheet(item ? item.label : 'Add a date', `<form id="f">
        ${item ? '' : `<div class="seg seg--fill">${[['birthday', 'Birthday'], ['countdown', 'Countdown']].map(([v, l]) => `<button type="button"${kind === v ? ' class="on"' : ''} data-sheet="kind" data-v="${v}">${l}</button>`).join('')}</div>`}
        <label class="field">${icon('pencil')}<input id="d-name" maxlength="40" value="${esc(b?.name || c?.label || '')}" placeholder="${namePlaceholder(kind)}" autocomplete="off"></label>
        <label class="field date-in">${icon('calendar')}<input id="d-date" type="date" value="${dateValue(b, c, today)}"></label>
        <p class="s-note" id="d-note">${dateNote(kind)}</p><p class="s-err" id="d-err" hidden></p></form>
      <div class="s-act">${item ? `<button class="btn btn--soft" data-sheet="remove">${icon('trash')}Remove</button>` : ''}<button class="btn btn--ink" data-sheet="save">${item ? 'Save' : 'Add'}</button></div>`, (name, t) => {
      if (name === 'kind') {
        kind = t.dataset.v;
        for (const x of box.querySelectorAll('[data-sheet="kind"]')) x.classList.toggle('on', x === t);
        box.querySelector('#d-name').placeholder = namePlaceholder(kind);
        box.querySelector('#d-note').textContent = dateNote(kind);
      }
      if (name === 'save') submit();
      if (name === 'remove') {
        closeSheet();
        if (b) saveBirthdays({ delete: b.name });
        if (c) save('countdowns', settings.countdowns.filter((x) => x !== c));
      }
    });
    const submit = () => {
      const change = dateChange({ kind, label: box.querySelector('#d-name').value.trim(), date: box.querySelector('#d-date').value, today, birthday: b, countdown: c, countdowns: settings.countdowns });
      if (change.error) { const e = box.querySelector('#d-err'); e.textContent = change.error; e.hidden = false; return; }
      closeSheet();
      if (change.countdowns) save('countdowns', change.countdowns);
      else saveBirthdays(change.birthdays);
    };
    box.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); submit(); };
  }

  // A tap on something marked data-act. True when it was one of these settings.
  function act(name, t) {
    const d = data();
    if (name === 'seg') save(t.dataset.key, { [t.dataset.f]: t.dataset.f === 'weekStart' ? +t.dataset.v : t.dataset.v });
    else if (name === 'name') nameSheet();
    else if (name === 'place') placeSheet();
    else if (name === 'quiet') quietSheet();
    else if (name === 'dim') save('screen', { dimPhotos: !d.settings.screen.dimPhotos });
    else if (name === 'add-date') dateSheet(null);
    else if (name === 'date') {
      const item = upcomingDates(d.birthdays, d.settings.countdowns, d.today).find((x) => x.kind === t.dataset.kind && x.key === t.dataset.key);
      if (item) dateSheet(item);
    } else return false;
    return true;
  }

  // A <select data-set> changed. True when it was one of these settings.
  function change(set, v) {
    if (set === 'zone') save('general', { place: { ...data().settings.general.place, tz: v } });
    else if (set === 'translation') save('general', { translation: v });
    else if (set === 'return') save('screen', { returnHome: +v });
    else return false;
    return true;
  }

  return { html, act, change };
}
