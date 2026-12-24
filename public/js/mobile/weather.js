// Weather on the phone: now, the next day hour by hour, the days ahead, and the details.
import { M, register, top } from './core.js';
import { icon, wxIcon } from '../icons.js';
import { esc, dowOf, hourLabel, timeFull, shortDate, DOW } from '../util.js';

function hours(w) {
  return `<section class="panel m-hours-p"><div class="ph ph--list"><span class="h3">Next 24 hours</span></div>
    <div class="m-hours">${w.hourly.slice(0, 24).map((h, i) => `<div class="m-hour"><span class="t1 c3">${i === 0 ? 'Now' : hourLabel(h.time)}</span>${wxIcon(h.icon)}<span class="w6 tn">${h.t}°</span><span class="t1 cr tn">${h.pop >= 10 ? `${h.pop}%` : '&nbsp;'}</span></div>`).join('')}</div></section>`;
}

function days(w) {
  const lo = Math.min(...w.days.map((d) => d.lo)), hi = Math.max(...w.days.map((d) => d.hi));
  const span = Math.max(1, hi - lo);
  return `<section class="panel"><div class="ph ph--list"><span class="h3">${w.days.length} days</span></div>
    ${w.days.map((d, i) => `<div class="m-wd"><span class="sub"><span class="w6 ell">${i === 0 ? 'Today' : DOW[dowOf(d.date)]}</span><span class="t1 c3 ell">${esc(d.label && d.label !== DOW[dowOf(d.date)] ? d.label : shortDate(d.date))}</span></span>
      ${wxIcon(d.icon)}<span class="t1 cr tn m-wd-pop">${d.pop >= 10 ? `${d.pop}%` : ''}</span>
      <span class="c3 tn m-wd-t">${d.lo}°</span><span class="m-bar"><i style="left:${((d.lo - lo) / span * 100).toFixed(1)}%;right:${((hi - d.hi) / span * 100).toFixed(1)}%"></i></span><span class="w6 tn m-wd-t">${d.hi}°</span></div>`).join('')}</section>`;
}

function details(w) {
  const stat = (ic, label, value, sub = '') => `<div class="m-stat">${icon(ic)}<span class="t1 c3">${label}</span><span class="w6 tn">${value}</span>${sub ? `<span class="t1 c3">${sub}</span>` : ''}</div>`;
  return `<section class="panel m-stats">
    ${stat('sunrise', 'Sunrise', timeFull(w.sunrise))}${stat('sunset', 'Sunset', timeFull(w.sunset))}
    ${w.wind ? stat('wind', 'Wind', `${w.wind.speed} ${esc(w.wind.unit)}`, `${esc(w.wind.from)}${w.wind.gust ? `, gusts ${w.wind.gust}` : ''}`) : ''}
    ${w.humidity == null ? '' : stat('drop', 'Humidity', `${w.humidity}%`, w.dew == null ? '' : `Dew point ${w.dew}°`)}
    ${w.uv == null ? '' : stat('uv', 'UV index', w.uv)}
    ${w.rain ? stat('umbrella', 'Rain today', `${w.rain.total} ${esc(w.rain.unit)}`) : ''}</section>`;
}

register('weather', {
  html() {
    const w = M.state.weather;
    const place = esc(M.state.settings.general.place.name);
    if (!w) return `${top('Weather', place)}<section class="panel"><p class="c3">The forecast isn’t available right now.</p></section>`;
    return `${top('Weather', place)}
      <section class="panel m-wx">${wxIcon(w.now.icon)}<span class="m-wx-t tn">${w.now.t}°</span>
        <span class="sub"><span class="t3 w6">${esc(w.now.text)}</span><span class="c2 tn">Feels ${w.now.feels}°</span><span class="c2 tn">H ${w.hi}° · L ${w.lo}°</span></span>
        ${w.tip || w.advice ? `<p class="m-wx-tip c2">${esc(w.tip || w.advice)}</p>` : ''}</section>
      ${hours(w)}${days(w)}${details(w)}`;
  },
});
