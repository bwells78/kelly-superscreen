// Weather: right now, the next 24 hours, sun and moon, conditions and the next 10 days.
import { S, statusHtml, sun } from '../core.js';
import { icon, wxIcon } from '../icons.js';
import { holidayOn } from '../holidays.js';
import { moonPhase, moonName, moonTimes } from '../astro.js';
import { esc, wall, wallMs, zonedMs, timeFull, hourLabel, minutesBetween, shortDate, dowOf, addDays, DOW, curve } from '../util.js';

const hm = (mins) => { const h = Math.floor(mins / 60), m = mins % 60; return h ? `${h} hr${m ? ` ${m} min` : ''}` : `${m} min`; };
const isoHour = (ms) => new Date(ms).toISOString().slice(0, 13);

function header() {
  const w = S.state.weather;
  const place = S.state.settings.general.place.name;
  const updated = w?.checked ? ` · Updated ${timeFull(wall(Date.parse(w.checked)))}` : '';
  return `<header class="hdr"><div class="hdr-t"><h1>Weather</h1><span class="hdr-sub">${esc(place)}${updated}</span></div>
    <div class="hdr-end"><div class="status">${statusHtml({ noWx: true })}</div></div></header>`;
}

const SUN_LABEL = 112; // the room a sunset or sunrise label takes, with the gap beside it

// Now, then one point every two hours: the first at least 75 minutes away.
function chart(w) {
  const now = wall();
  const byHour = Object.fromEntries(w.hourly.map((h) => [h.time.slice(0, 13), h]));
  const pts = [{ time: now, t: w.now.t, pop: w.hourly[0]?.pop || 0, label: 'Now' }];
  let t = wallMs(now) + 75 * 60000;
  t = Math.ceil(t / 3600000) * 3600000;
  for (let k = 0; k < 12; k++, t += 2 * 3600000) {
    const h = byHour[isoHour(t)];
    if (h) pts.push({ time: h.time, t: h.t, pop: h.pop, label: hourLabel(h.time) });
  }
  // The points share the chart's whole width, however many there are (13, unless the forecast runs out early).
  const step = (1144 - 36) / Math.max(1, pts.length - 1);
  const X = (i) => 18 + i * step;
  const temps = pts.map((p) => p.t), hi = Math.max(...temps), lo = Math.min(...temps), span = Math.max(hi - lo, 8);
  const Y = (v) => 104 + (hi - v) / span * 100;
  // Where a moment falls along the x axis, between the points either side of it.
  const at = (wt) => {
    const ms = wallMs(wt);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = wallMs(pts[i].time), b = wallMs(pts[i + 1].time);
      if (ms >= a && ms <= b) return X(i + (ms - a) / (b - a));
    }
    return ms < wallMs(pts[0].time) ? -1 : 1e9;
  };
  const P = pts.map((p, i) => [X(i), Y(p.t)]);
  const d = curve(P);
  let s = '<defs><linearGradient id="tf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent);stop-opacity:.16"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></linearGradient></defs>';
  // Nights inside the window, shaded, with sunset and sunrise marked where they fall.
  const today = now.slice(0, 10);
  const nights = [[null, sun(today).rise], [sun(today).set, sun(addDays(today, 1)).rise], [sun(addDays(today, 1)).set, sun(addDays(today, 2)).rise]];
  const x0 = X(0), x1 = X(pts.length - 1);
  // A sunset or sunrise label sits inside its night (`side` 1: to the right of x), unless that would push it off the
  // end of the chart.
  const sunLabel = (x, side, text) => {
    const to = (side > 0 ? x + SUN_LABEL <= 1144 : x - SUN_LABEL >= 0) ? side : -side;
    return `<text class="tl" x="${(x + to * 16).toFixed(1)}" y="28" style="text-anchor:${to > 0 ? 'start' : 'end'}">${text}</text>`;
  };
  for (const [from, to] of nights) {
    const a = from ? at(from) : -1, b = at(to);
    if (b < x0 || a > x1) continue;
    const l = Math.max(a, x0 - 18), r = Math.min(b, x1 + 18);
    s += `<rect class="night" x="${l.toFixed(1)}" y="0" width="${(r - l).toFixed(1)}" height="304" rx="8"/>`;
    if (a >= x0) s += sunLabel(a, 1, `Sunset ${timeFull(from).replace(/ [AP]M$/, '')}`);
    if (b <= x1) s += sunLabel(b, -1, `Sunrise ${timeFull(to).replace(/ [AP]M$/, '')}`);
  }
  s += `<path d="${d}V256H${P[0][0]}Z" fill="url(#tf)"/><path d="${d}" fill="none" style="stroke:var(--accent)" stroke-width="4" stroke-linecap="round"/>`;
  pts.forEach((p, i) => {
    const x = X(i), y = Y(p.t), h = Math.max(4, p.pop / 100 * 40);
    s += `<text class="tt" x="${x.toFixed(1)}" y="${(y - 18).toFixed(1)}">${p.t}°</text>`;
    s += i ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" style="fill:var(--paper);stroke:var(--accent)" stroke-width="3"/>`
      : `<circle cx="${x}" cy="${y.toFixed(1)}" r="8" style="fill:var(--accent);stroke:var(--paper)" stroke-width="3"/>`;
    s += `<rect x="${(x - 18).toFixed(1)}" y="${(298 - h).toFixed(1)}" width="36" height="${h.toFixed(1)}" rx="${Math.min(4, h / 2)}" style="fill:${p.pop ? 'var(--rain)' : 'var(--ink-4)'};opacity:${p.pop ? (0.35 + p.pop / 160).toFixed(3) : 0.35}"/>`;
    if (p.pop >= 30) s += `<text class="tr" x="${x.toFixed(1)}" y="${(290 - h).toFixed(1)}">${p.pop}%</text>`;
    s += `<text class="tl" x="${x.toFixed(1)}" y="330"${i ? '' : ' style="fill:var(--accent-text);font-weight:600"'}>${p.label}</text>`;
  });
  return s;
}

function nowPanel(w) {
  const tipIcon = /rain|shower|drizzle|storm/i.test(w.tip) ? 'umbrella' : /snow/i.test(w.tip) ? 'snow' : 'thermo';
  return `<div class="panel now"><div class="ph"><span class="h3">Right now</span></div>
    <div class="now-top">${wxIcon(w.now.icon)}<span class="now-t cap tn">${w.now.t}°</span>
      <span class="lock"><span class="cap t5 w6">${esc(w.now.text)}</span><span class="cap t3 c2 tn">Feels like ${w.now.feels}° · High ${w.hi}° · Low ${w.lo}°</span></span>
      <div class="now-tip">${icon(tipIcon)}<p>${esc(w.tip).replace(/ (AM|PM)/g, '&nbsp;$1')}</p></div></div>
    <span class="eyebrow chart-h">Next 24 hours</span><svg class="chart" viewBox="0 0 1144 336">${chart(w)}</svg></div>`;
}

function sunPanel() {
  const now = wall();
  const s = sun();
  const len = minutesBetween(s.rise, s.set);
  const done = minutesBetween(s.rise, now);
  const day = done >= 0 && done < len;
  const f = Math.min(1, Math.max(0, done / len));
  const px = 236 - 234 * Math.cos(Math.PI * f), py = 140 - 116 * Math.sin(Math.PI * f);
  const arcDone = day ? `<path d="M2 140A234 116 0 0 1 ${px.toFixed(1)} ${py.toFixed(1)}" style="stroke:var(--accent)" stroke-width="4" stroke-linecap="round"/>` : '';
  const dot = day ? `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="24" style="fill:var(--accent-soft)"/><circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="12" style="fill:var(--accent);stroke:var(--paper)" stroke-width="3"/>` : '';
  const nextRise = done < 0 ? s.rise : sun(addDays(now.slice(0, 10), 1)).rise;
  const big = day ? hm(len - done) : hm(minutesBetween(now, nextRise));
  const small = day ? 'of daylight left' : 'until sunrise';

  // The moon tonight: its phase late this evening, and when it rises today.
  const { lat, lon } = S.state.settings.general.place;
  const evening = zonedMs(`${now.slice(0, 10)}T21:00`);
  const { phase } = moonPhase(evening);
  const name = moonName(phase);
  const mt = moonTimes(zonedMs(`${now.slice(0, 10)}T00:00`), lat, lon);
  const moonLine = name === 'Full moon' ? 'Full moon tonight' : name === 'New moon' ? 'New moon tonight' : name;
  const moonWhen = mt.rise ? `Rises ${timeFull(wall(mt.rise))}` : mt.set ? `Sets ${timeFull(wall(mt.set))}` : '';
  return `<div class="panel sun"><div class="ph"><span class="h3">Sun and moon</span></div>
    <div class="arc"><svg viewBox="0 0 472 148" fill="none"><path d="M0 140H472" style="stroke:var(--line)" stroke-width="2"/>
      <path d="M2 140A234 116 0 0 1 470 140" style="stroke:var(--ink-4)" stroke-width="3" stroke-dasharray="2 9" stroke-linecap="round"/>${arcDone}${dot}</svg>
      <div class="arc-x"><span class="t4 w6 tn">${big}</span><span class="t1 c3">${small}</span></div></div>
    <div class="sun-ends"><div><span class="eyebrow">Sunrise</span><span class="t3 w6 tn">${timeFull(s.rise)}</span></div><div><span class="eyebrow">Sunset</span><span class="t3 w6 tn">${timeFull(s.set)}</span></div></div>
    <div class="moon">${icon('moon')}<span class="w5">${moonLine}</span><span class="c3 tn">${moonWhen}</span></div></div>`;
}

const UV = [[2, 'Low', 'No sunscreen needed', 'var(--ok)'], [5, 'Moderate', 'Sunscreen if you’re out a while', 'var(--sunny)'], [7, 'High', 'Sunscreen and a hat', 'var(--accent)'],
  [10, 'Very high', 'Shade around midday', 'var(--accent)'], [99, 'Extreme', 'Stay out of the midday sun', 'var(--accent)']];

function conditions(w) {
  const uv = UV.find((u) => w.uv <= u[0]);
  const end = wall(Date.now() + 24 * 3600000);
  const h = +end.slice(11, 13);
  const by = `By tomorrow ${h < 12 ? 'morning' : h < 15 ? 'afternoon' : 'evening'}`;
  const ring = (frac, color) => `<svg class="ring" viewBox="0 0 56 56" fill="none"><circle cx="28" cy="28" r="25" style="stroke:${color}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${Math.round(Math.min(1, frac) * 157)} 157"/></svg>`;
  return `<div class="panel cond"><div class="ph"><span class="h3">Conditions</span></div><div class="stats">
    <div class="stat"><span class="eyebrow">Wind</span><span class="badge"><svg class="i" style="transform:rotate(${(w.wind.dir + 135) % 360}deg)"><use href="#i-nav"/></svg></span>
      <span class="stat-v"><span class="t5 w6 tn">${w.wind.speed}</span><span class="t2 c3">${esc(w.wind.unit)}</span></span><span class="t1 c3">${esc(w.wind.from)}${w.wind.gust > w.wind.speed ? ` · gusts to ${w.wind.gust}` : ''}</span></div>
    <div class="stat"><span class="eyebrow">Humidity</span><span class="badge">${ring(w.humidity / 100, 'var(--rain)')}${icon('drop')}</span>
      <span class="stat-v"><span class="t5 w6 tn">${w.humidity}%</span></span><span class="t1 c3">Dew point ${w.dew}°</span></div>
    <div class="stat"><span class="eyebrow">UV index</span><span class="badge">${ring(w.uv / 11, uv[3])}${icon('sun')}</span>
      <span class="stat-v"><span class="t5 w6 tn">${w.uv}</span><span class="t2 c3">${uv[1]}</span></span><span class="t1 c3">${uv[2]}</span></div>
    <div class="stat"><span class="eyebrow">Rain</span><span class="badge">${icon('umbrella')}</span>
      <span class="stat-v"><span class="t5 w6 tn">${w.rain.total}</span><span class="t2 c3">${esc(w.rain.unit)}</span></span><span class="t1 c3">${w.rain.total ? by : 'None expected by tomorrow'}</span></div>
  </div></div>`;
}

function tenDays(w) {
  const today = S.state.today;
  const lo = Math.min(...w.days.map((d) => d.lo)), hi = Math.max(...w.days.map((d) => d.hi));
  const pc = (t) => ((t - lo) / Math.max(1, hi - lo)) * 100;
  const rows = w.days.map((d, i) => {
    const hol = holidayOn(d.date);
    const name = d.date === today ? 'Today' : DOW[dowOf(d.date)];
    return `<div class="d"><div class="d-n"><span class="t2 w6">${name}</span><span class="t1 ${hol ? 'w6 ca' : 'c3'}">${esc(hol || shortDate(d.date))}</span></div>${wxIcon(d.icon)}
      <span class="t1 w6 cr tn">${d.pop >= 30 ? `${d.pop}%` : ''}</span><span class="t2 tn lo">${d.lo}°</span>
      <div class="rng"><i style="clip-path:inset(0 ${(100 - pc(d.hi)).toFixed(1)}% 0 ${pc(d.lo).toFixed(1)}% round 4px)"></i>${i === 0 && d.date === today ? `<b style="left:${pc(Math.min(Math.max(w.now.t, lo), hi)).toFixed(1)}%"></b>` : ''}</div>
      <span class="t2 tn hi">${d.hi}°</span></div>`;
  });
  return `<section class="panel ten"><div class="ph ph--list"><span class="h3">Next 10 days</span><span class="ph-end"><span class="t1 c3">Low · High</span></span></div>${rows.join('')}</section>`;
}

export default {
  render(el) {
    const w = S.state.weather;
    if (!w) {
      el.innerHTML = `${header()}<main class="body"><section class="panel empty" style="grid-column:1 / -1">The forecast isn’t available right now. It’ll try again in a few minutes.</section></main>`;
      return;
    }
    el.innerHTML = `${header()}<main class="body"><section class="stack">${nowPanel(w)}<div class="lower">${sunPanel()}${conditions(w)}</div></section>${tenDays(w)}</main>`;
  },
};
