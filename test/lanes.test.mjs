// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { laneEvents } from '../lib/calendar.js';
import { PEOPLE, FAMILY, KID, isKidEvent } from '../lib/config.js';

const [a, b] = PEOPLE.filter((p) => !p.kid && p.id !== FAMILY).map((p) => p.id);
const ev = (person, title, kind = 'personal', start = '2027-01-05T17:00:00.000Z') =>
  ({ id: `${person}:${title}`, uid: `${person}-${title}`, title, loc: '', notes: '', person, kind, allDay: false, start, end: start });

test('config has people, a family lane and colours', () => {
  assert.ok(PEOPLE.some((p) => p.id === FAMILY), 'PEOPLE needs an entry whose id matches FAMILY');
  for (const p of PEOPLE) assert.match(p.color, /^#[0-9a-f]{6}$/i, `${p.name} needs a hex colour`);
});

test('an event on two calendars goes to Family, once', () => {
  const out = laneEvents({ x: [ev(a, 'Dinner out')], y: [ev(b, 'Dinner out')] });
  assert.equal(out.length, 1);
  assert.equal(out[0].lane, FAMILY);
});

test('kid events go to the kid; work events never do', { skip: !KID }, () => {
  assert.ok(isKidEvent('Swim lesson'));
  const out = laneEvents({ x: [ev(a, 'Preschool pick-up'), ev(a, `Talk about ${KID.name} with boss`, 'work')] });
  assert.equal(out.find((e) => e.title === 'Preschool pick-up').lane, KID.id);
  assert.equal(out.find((e) => e.kind === 'work').lane, a);
});

test('a tapped override wins', () => {
  const e = ev(a, 'Haircut');
  assert.equal(laneEvents({ x: [e] }, { [e.uid]: b })[0].lane, b);
});

test('event notes never reach the screen', () => {
  assert.equal('notes' in laneEvents({ x: [ev(a, 'Haircut')] })[0], false);
});
