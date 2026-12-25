// The phone side of "send it from a phone". The code in the link is the only key: it lasts 10 minutes and works once.
const $ = (id) => document.getElementById(id);
const COPY = {
  calendar: {
    title: 'Send your calendar link',
    help: 'In the <b>Calendar</b> app, tap <b>Calendars</b>, then the <b>ⓘ</b> beside your family calendar. Turn on <b>Public Calendar</b>, tap <b>Share Link</b>, then <b>Copy</b>. Paste it here.',
    placeholder: 'webcal://p…-caldav.icloud.com/published/2/…',
    done: 'Look at the screen. It shows the calendar it found, and nothing changes until someone taps Use this calendar.',
  },
  photos: {
    title: 'Send your shared album link',
    help: 'In the <b>Photos</b> app, open the shared album, tap the <b>people</b> button, turn on <b>Public Website</b>, then tap <b>Share Link</b> and <b>Copy</b>. Paste it here.',
    placeholder: 'https://www.icloud.com/sharedalbum/#…',
    done: 'Look at the screen. It checks the album (a big one can take about a minute), then shows what it found. Nothing changes until someone taps Use this album.',
  },
  verse: {
    title: 'Send a verse',
    help: 'Type a book, chapter and verse, like <b>Psalm 46:10</b> or <b>John 3:16–17</b>.',
    placeholder: 'Psalm 46:10',
    done: 'Look at the screen. The verse shows up in Add a verse, ready to add.',
  },
};

const clean = (c) => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6);
let code = clean(new URLSearchParams(location.search).get('c'));

function say(text, bad = true) {
  $('msg').hidden = !text;
  $('msg').textContent = text;
  $('msg').classList.toggle('bad', bad);
}

async function call(path, body) {
  const res = await fetch(`/api/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

function setKind(kind) {
  const c = COPY[kind] || COPY.calendar;
  $('title').textContent = c.title;
  $('help').innerHTML = c.help;
  $('value').placeholder = c.placeholder;
  $('value').rows = kind === 'verse' ? 1 : 3;
  $('value').style.minHeight = kind === 'verse' ? '56px' : '';
  $('done-t').textContent = c.done;
}

async function check() {
  if (!code) {
    $('code').hidden = false;
    $('help').textContent = 'Type the code shown on the screen, then paste what you want to send.';
    return;
  }
  $('shows').hidden = false;
  $('shows').innerHTML = `This screen’s code <b class="t2 tn">${code.slice(0, 4)} ${code.slice(4)}</b>`;
  try {
    const info = await call(`pair/info?c=${code}`);
    if (info.kind === 'settings') return location.replace(`/phone?c=${code}`);
    if (!info.ok) {
      setKind(info.kind);
      say(info.reason === 'used' ? 'This code was already used. Ask the screen for a new one.' : 'This code has run out. Ask the screen for a new one.');
      $('send').hidden = true;
      return;
    }
    setKind(info.kind);
  } catch {
    say('Couldn’t reach the screen. Check your connection and try again.');
  }
}

$('code').addEventListener('input', () => { code = clean($('code').value); });
$('send').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const value = $('value').value.trim();
  if (!code) return say('Type the code shown on the screen.');
  if (!value) return say('Paste the link first.');
  $('go').disabled = true;
  say('');
  try {
    await call('pair/submit', { code, value });
    $('form').hidden = true;
    $('done').hidden = false;
  } catch (err) {
    say(err.message);
  } finally {
    $('go').disabled = false;
  }
});

setKind('calendar');
check();
