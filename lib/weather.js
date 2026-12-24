// Open-Meteo forecast (free, no key): now, the next 26 hours, 10 days, and a plain-English heads-up.

// WMO weather codes → icon name + words.
export function describe(code, isDay = 1) {
  if (code === 0) return { icon: isDay ? 'sun' : 'moon', text: 'Clear' };
  if (code <= 2) return { icon: isDay ? 'partly' : 'nightcloud', text: code === 1 ? 'Mostly clear' : 'Partly cloudy' };
  if (code === 3) return { icon: 'cloud', text: 'Cloudy' };
  if (code <= 48) return { icon: 'fog', text: 'Foggy' };
  if (code <= 57) return { icon: 'drizzle', text: 'Drizzle' };
  if (code <= 67) return { icon: 'rain', text: 'Rain' };
  if (code <= 77) return { icon: 'snow', text: 'Snow' };
  if (code <= 82) return { icon: 'rain', text: 'Showers' };
  if (code <= 86) return { icon: 'snow', text: 'Snow showers' };
  return { icon: 'storm', text: 'Thunderstorms' };
}

const COMPASS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
export const compass = (deg) => COMPASS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];

const hourWords = (iso) => {
  const h = +iso.slice(11, 13);
  return h === 0 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h} AM` : `${h - 12} PM`;
};
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// One or two short sentences about the next 12 hours, plus a longer version for the Weather view.
export function headsUp({ hourly, sunset, days, units }) {
  const F = (t) => (units === 'celsius' ? t * 9 / 5 + 32 : t); // thresholds below are °F
  const next12 = hourly.slice(0, 13);
  const parts = [];
  const temps = next12.map((h) => F(h.t));
  const drop = temps[0] - Math.min(...temps.slice(0, 7));
  const afterSunset = sunset && next12.some((h) => h.time > sunset && h.time.slice(0, 10) === sunset.slice(0, 10));
  if (drop >= 8) parts.push(afterSunset ? 'Cooling fast after sunset.' : 'Cooling off quickly.');
  else if (Math.max(...temps) >= 88) parts.push('Hot one. Water bottles and sunscreen.');
  else if (Math.min(...temps) <= 35) parts.push('Near freezing. Warm coats.');
  else if (Math.max(...temps) - Math.min(...temps) >= 15) parts.push('Big swing today. Layers.');

  const wet = (h) => h.pop >= 50;
  const startIdx = next12.findIndex(wet);
  let rain = '';
  let until = '';
  if (startIdx === 0) rain = 'Raining now.';
  else if (startIdx > 0) rain = `Rain from ${hourWords(next12[startIdx].time)}.`;
  else {
    const maybe = next12.find((h) => h.pop >= 30);
    if (maybe) rain = `A chance of showers around ${hourWords(maybe.time)}.`;
  }
  if (startIdx >= 0) {
    const endIdx = hourly.findIndex((h, i) => i > startIdx && h.pop < 30);
    if (endIdx < 0) {
      const lastDay = hourly[hourly.length - 1].time.slice(0, 10);
      const day = days.find((d) => d.date === lastDay);
      until = day ? ` through ${day.label}` : '';
    } else if (endIdx - startIdx >= 2) until = ` until ${hourWords(hourly[endIdx].time)}`;
  }
  if (rain) parts.push(rain);
  if (!parts.length) parts.push(next12.some((h) => h.pop >= 20) ? 'Mostly dry. A stray shower is possible.' : 'Dry for the next 12 hours.');
  const advice = parts.slice(0, 2).join(' ');
  const tip = rain && until ? advice.replace(rain, `${rain.slice(0, -1)}${until}.`) : advice;
  return { advice, tip: sentence(tip) };
}

export async function loadWeather({ lat, lon, tz, units = 'fahrenheit', dayLabel = (d) => d }) {
  const metric = units === 'celsius';
  const q = new URLSearchParams({
    latitude: lat, longitude: lon, timezone: tz,
    temperature_unit: units, wind_speed_unit: metric ? 'kmh' : 'mph', precipitation_unit: metric ? 'mm' : 'inch',
    forecast_days: '11',
    current: 'temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m,dew_point_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index',
    hourly: 'temperature_2m,precipitation_probability,precipitation,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`weather HTTP ${res.status}`);
  const w = await res.json();
  const c = w.current;
  const nowIdx = Math.max(0, w.hourly.time.findIndex((t) => t >= c.time.slice(0, 13)));
  const hourly = w.hourly.time.slice(nowIdx, nowIdx + 27).map((time, i) => ({
    time,
    t: Math.round(w.hourly.temperature_2m[nowIdx + i]),
    pop: w.hourly.precipitation_probability[nowIdx + i] ?? 0,
    p: w.hourly.precipitation[nowIdx + i] ?? 0,
    ...describe(w.hourly.weather_code[nowIdx + i], w.hourly.is_day[nowIdx + i]),
  }));
  hourly[0] = { ...hourly[0], time: c.time, t: Math.round(c.temperature_2m), ...describe(c.weather_code, c.is_day) };
  const days = w.daily.time.slice(0, 10).map((date, i) => ({
    date, label: dayLabel(date),
    hi: Math.round(w.daily.temperature_2m_max[i]), lo: Math.round(w.daily.temperature_2m_min[i]),
    pop: w.daily.precipitation_probability_max[i] ?? 0,
    sunrise: w.daily.sunrise[i], sunset: w.daily.sunset[i],
    ...describe(w.daily.weather_code[i]),
  }));
  const rainTotal = hourly.slice(0, 24).reduce((s, h) => s + h.p, 0);
  return {
    units: metric ? 'C' : 'F',
    updated: new Date().toISOString(),
    now: { t: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature), ...describe(c.weather_code, c.is_day) },
    hi: days[0].hi, lo: days[0].lo,
    sunrise: days[0].sunrise, sunset: days[0].sunset, sunriseNext: days[1]?.sunrise,
    ...headsUp({ hourly, sunset: days[0].sunset, days, units }),
    hourly: hourly.map(({ p, text, ...h }) => h),
    days,
    wind: { speed: Math.round(c.wind_speed_10m), gust: Math.round(c.wind_gusts_10m), dir: Math.round(c.wind_direction_10m), from: compass(c.wind_direction_10m), unit: metric ? 'km/h' : 'mph' },
    humidity: Math.round(c.relative_humidity_2m), dew: Math.round(c.dew_point_2m),
    uv: Math.round(c.uv_index ?? 0),
    rain: { total: metric ? Math.round(rainTotal) : Math.round(rainTotal * 10) / 10, unit: metric ? 'mm' : 'in' },
  };
}
