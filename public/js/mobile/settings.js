// Settings on the phone: the same household settings as the /phone page (js/phone-settings.js draws them), plus the
// screen's look, what it is connected to, and this phone.
import { M, register, top, call, draw, setState, forget, toast } from './core.js';
import { icon } from '../icons.js';
import { esc, plural } from '../util.js';
import { settingsUi } from '../phone-settings.js';

const MODES = [['light', 'Light'], ['auto', 'Auto'], ['dark', 'Dark']];

// Changes show straight away and are put back if the save fails. Every save returns the household's data afresh.
async function save(key, value) {
  const s = M.state.settings;
  const before = s[key];
  s[key] = Array.isArray(value) ? value : { ...before, ...value };
  draw();
  try {
    setState(await call('settings', { body: { key, value } }));
  } catch {
    if (M.stopped) return;
    M.state.settings[key] = before;
    toast('Couldn’t save that. Try again.');
    draw();
  }
}
async function saveBirthdays(body) {
  try {
    setState(await call('birthdays', { body }));
  } catch {
    if (!M.stopped) toast('Couldn’t save that. Try again.');
  }
}

const ui = settingsUi({
  data: () => M.state,
  save,
  saveBirthdays,
  geocode: async (q) => (await call(`geocode?q=${encodeURIComponent(q)}`)).places,
});

function lookPanel() {
  const a = M.state.settings.appearance;
  return `<section class="panel list"><div class="ph ph--list"><span class="h3">Look</span></div>
    <div class="row"><span class="w5">Screen</span><div class="seg">${MODES.map(([id, label]) => `<button${a.mode === id ? ' class="on"' : ''} data-act="mode" data-v="${id}">${label}</button>`).join('')}</div></div>
    <div class="note">This is for the screen. Light and dark on this site follow your phone.</div></section>`;
}

function sourcesPanel() {
  const { calendar: c, photos: p } = M.state.sources;
  const tag = (x) => (!x.set ? '<span class="tag">Not connected</span>' : x.ok ? `<span class="tag ok">${icon('check')}Connected</span>`
    : x.loading ? `<span class="tag">Loading ${x === p ? 'photos' : 'events'}</span>` : '<span class="tag accent">Can’t reach it</span>');
  return `<section class="panel list"><div class="ph ph--list"><span class="h3">Connected</span></div>
    <div class="row"><span class="sub"><span class="w5 ell">Calendar</span><span class="t1 c3 ell">${esc(c.name || (c.set ? c.masked : 'No calendar yet'))}</span></span><span class="end">${tag(c)}</span></div>
    <div class="row"><span class="sub"><span class="w5 ell">Photo album</span><span class="t1 c3 ell">${esc(p.name || (p.set ? p.masked : 'No album yet'))}${p.set && p.count ? ` · ${plural(p.count, 'photo')}` : ''}</span></span><span class="end">${tag(p)}</span></div>
    <div class="note">To change or unlink either, open Settings on the screen.</div></section>`;
}

const thisPhone = () => `<section class="panel list"><div class="ph ph--list"><span class="h3">This phone</span></div>
  <a class="row" href="/lists"><span class="w5">Shopping and to-do lists</span><span class="end">${icon('cr')}</span></a>
  <a class="row" data-act="forget"><span class="w5">Disconnect this phone</span><span class="end">${icon('cr')}</span></a>
  <div class="note">Disconnecting forgets the household’s key on this phone only.</div></section>`;

register('settings', {
  html: () => `${top('Settings', 'Changes show on the screen within 15 minutes.')}${lookPanel()}${ui.html()}${sourcesPanel()}${thisPhone()}`,
  act(name, t) {
    if (ui.act(name, t)) return;
    if (name === 'mode') save('appearance', { mode: t.dataset.v });
    if (name === 'forget' && confirm('Disconnect this phone? You’ll need the household’s link to connect it again.')) forget();
  },
  change: (set, v) => ui.change(set, v),
});
