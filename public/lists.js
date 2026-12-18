import { api, token, esc } from './shared.js';

const $ = (s) => document.querySelector(s);
let list = 'shopping';
let items = [];

function render() {
  const mine = items.filter((i) => i.list === list);
  $('#items').innerHTML = mine.map((i) => `<li class="${i.done ? 'done' : ''}" data-id="${i.id}">
    <button class="check" data-toggle aria-label="Check">${i.done ? '✓' : ''}</button>
    <span class="t">${esc(i.text)}</span><button class="del" data-del aria-label="Delete">×</button></li>`).join('')
    || `<li class="empty">${list === 'shopping' ? 'Nothing to buy.' : 'All done.'}</li>`;
  $('#text').placeholder = list === 'shopping' ? 'Add to shopping' : 'Add a to-do';
}

async function load() {
  try { ({ items } = await api('items')); render(); $('#msg').textContent = ''; }
  catch (err) { $('#msg').textContent = err.status === 401 ? 'Open this page with its ?k= link once to connect it.' : 'Offline. Retrying…'; }
}

document.querySelectorAll('nav button').forEach((b) => {
  b.onclick = () => { list = b.dataset.list; document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('on', x === b)); render(); };
});

$('#add').onsubmit = async (ev) => {
  ev.preventDefault();
  const text = $('#text').value.trim();
  if (!text) return;
  $('#text').value = '';
  ({ items } = await api('items', { method: 'POST', body: { list, text } }));
  render();
};

$('#items').onclick = async (ev) => {
  const li = ev.target.closest('li[data-id]');
  if (!li) return;
  const id = li.dataset.id;
  if (ev.target.closest('[data-del]')) ({ items } = await api('items/delete', { method: 'POST', body: { id } }));
  else ({ items } = await api('items/toggle', { method: 'POST', body: { id } }));
  render();
};

token();
load();
setInterval(load, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
