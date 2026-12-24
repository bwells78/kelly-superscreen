// Verses on the phone: today's verse, then the last month, the favourites, and the family's own.
// The list is fetched when the view is opened, and again only if it is 5 minutes old or more.
import { M, register, top, call, draw, toast } from './core.js';
import { icon } from '../icons.js';
import { esc, dowShortDate } from '../util.js';

const V = { data: null, at: 0, tab: 'recent', asking: false };
const TABS = [['recent', 'Recent'], ['fav', 'Favourites'], ['ours', 'Ours']];

async function fetchList() {
  if (V.asking || (V.data && Date.now() - V.at < 5 * 60000)) return;
  V.asking = true;
  try {
    V.data = await call('verses');
    V.at = Date.now();
    if (M.view === 'verses') draw();
  } catch { /* today's verse still shows */ }
  V.asking = false;
}

const heart = (v, kind) => `<button class="m-heart${v.fav ? ' on' : ''}" data-act="fav" data-ref="${esc(v.ref)}" data-kind="${kind}" aria-label="Favourite" aria-pressed="${!!v.fav}">${icon('heart', v.fav ? 'fill' : '')}</button>`;

function list() {
  if (!V.data) return '<p class="c3 m-v-none">Loading…</p>';
  const d = V.data;
  const row = (v, sub, kind) => `<div class="m-v" data-act="more"><div class="m-v-h"><span class="sub"><span class="w6">${esc(v.ref)}</span><span class="t1 c3">${sub}</span></span>${kind ? heart(v, kind) : ''}</div><p class="verse">“${esc(v.text)}”</p></div>`;
  if (V.tab === 'recent') return d.days.slice(1).map((v) => row(v, dowShortDate(v.date), 'day')).join('') || '<p class="c3 m-v-none">Earlier verses show here.</p>';
  if (V.tab === 'fav') return d.favorites.map((v) => row(v, v.date ? dowShortDate(v.date) : 'Favourite', 'fav')).join('') || '<p class="c3 m-v-none">No favourites yet. Tap the heart on a verse to keep it here.</p>';
  return d.ours.map((v) => row(v, [v.who ? `From ${esc(v.who)}` : '', esc(v.label || ''), esc(v.translation || '')].filter(Boolean).join(' · '), '')).join('')
    || '<p class="c3 m-v-none">Verses the family adds on the screen show here.</p>';
}

// The verse a heart belongs to, wherever it is listed.
function find(ref, kind) {
  if (kind === 'today') return M.state.verse;
  return (kind === 'fav' ? V.data?.favorites : V.data?.days)?.find((v) => v.ref === ref);
}

async function favourite(ref, kind) {
  const v = find(ref, kind);
  if (!v) return;
  const on = !v.fav;
  v.fav = on;
  if (M.state.verse.ref === ref) M.state.verse.fav = on;
  draw();
  try {
    V.data = await call('verses/fav', { body: { ref, on, text: v.text, date: v.date || M.state.today, kind: v.kind || 'daily' } });
    V.at = Date.now();
  } catch {
    v.fav = !on;
    if (M.state.verse.ref === ref) M.state.verse.fav = !on;
    toast('Couldn’t save that. Try again.');
  }
  if (M.view === 'verses') draw();
}

register('verses', {
  html() {
    const v = M.state.verse;
    const by = [v.who ? `From ${esc(v.who)}` : '', esc(v.translation || '')].filter(Boolean).join(' · ');
    return `${top('Verses')}
      <section class="panel m-hero"><div class="ph ph--list"><span class="eyebrow">Verse of the day</span><span class="ph-end ph-c">${heart(v, 'today')}</span></div>
        <p class="verse">“${esc(v.text)}”</p><div class="m-hero-ref"><span class="w6">${esc(v.ref)}</span><span class="t1 c3">${by}</span></div></section>
      <div class="seg seg--fill m-seg">${TABS.map(([id, l]) => `<button${V.tab === id ? ' class="on"' : ''} data-act="tab" data-v="${id}">${l}</button>`).join('')}</div>
      <section class="panel m-vlist">${list()}</section>`;
  },
  mounted() { fetchList(); },
  // New data can bring a new day's verse; the list is asked for again the next time it is 5 minutes old.
  act(name, t) {
    if (name === 'tab') { V.tab = t.dataset.v; draw(); }
    if (name === 'fav') favourite(t.dataset.ref, t.dataset.kind);
    if (name === 'more') t.classList.toggle('open');
  },
});
