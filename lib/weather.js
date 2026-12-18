import { HOME, TZ, UNITS, KID } from './config.js';

// WMO weather codes → icon name + words.
export function describe(code, isDay = 1) {
  if (code === 0) return { icon: isDay ? 'sun' : 'moon', text: 'Clear' };
  if (code <= 2) return { icon: isDay ? 'partly' : 'moon', text: 'Partly cloudy' };
  if (code === 3) return { icon: 'cloud', text: 'Overcast' };
  if (code <= 48) return { icon: 'fog', text: 'Foggy' };
  if (code <= 57) return { icon: 'rain', text: 'Drizzle' };
  if (code <= 67) return { icon: 'rain', text: 'Rain' };
  if (code <= 77) return { icon: 'snow', text: 'Snow' };
  if (code <= 82) return { icon: 'rain', text: 'Showers' };
  if (code <= 86) return { icon: 'snow', text: 'Snow showers' };
  return { icon: 'storm', text: 'Thunderstorms' };
}

const hourLabel = (iso) => {
  const h = +iso.slice(11, 13);
  return h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`;
};

// A plain-English line for the next 12 hours.
function advice(hours, now) {
  const rainy = hours.find((h) => h.pop >= 50);
  if (rainy) {
    return rainy === hours[0]
      ? 'Raining now. Boots and an umbrella.'
      : `Rain likely around ${rainy.label.replace('a', ' AM').replace('p', ' PM')}. Bring a rain jacket.`;
  }
  const maybe = hours.find((h) => h.pop >= 30);
  if (maybe) return `Chance of showers around ${maybe.label.replace('a', ' AM').replace('p', ' PM')}.`;
  const temps = hours.map((h) => (UNITS === 'celsius' ? h.t * 9 / 5 + 32 : h.t)); // thresholds below are °F
  const lo = Math.min(...temps);
  const hi = Math.max(...temps);
  if (hi >= 85) return 'Hot one. Sunscreen and water bottles.';
  if (lo <= 45) return `Chilly. Warm jacket${KID ? ` for ${KID.name}` : 's all round'}.`;
  if (hi - lo >= 15) return 'Big swing today. Layers.';
  if (now.icon === 'fog') return 'Foggy now, should burn off.';
  return 'Dry all day.';
}

export async function loadWeather() {
  const q = new URLSearchParams({
    latitude: HOME.lat, longitude: HOME.lon, timezone: TZ,
    temperature_unit: UNITS, wind_speed_unit: UNITS === 'celsius' ? 'kmh' : 'mph', forecast_days: '7',
    current: 'temperature_2m,apparent_temperature,weather_code,is_day',
    hourly: 'temperature_2m,precipitation_probability,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`weather HTTP ${res.status}`);
  const w = await res.json();
  const nowIdx = Math.max(0, w.hourly.time.findIndex((t) => t >= w.current.time.slice(0, 13)));
  const hours = w.hourly.time.slice(nowIdx, nowIdx + 12).map((t, i) => ({
    label: i === 0 ? 'Now' : hourLabel(t),
    t: Math.round(w.hourly.temperature_2m[nowIdx + i]),
    pop: w.hourly.precipitation_probability[nowIdx + i] ?? 0,
    ...describe(w.hourly.weather_code[nowIdx + i], w.hourly.is_day[nowIdx + i]),
  }));
  const now = { t: Math.round(w.current.temperature_2m), feels: Math.round(w.current.apparent_temperature), ...describe(w.current.weather_code, w.current.is_day) };
  return {
    now,
    hi: Math.round(w.daily.temperature_2m_max[0]),
    lo: Math.round(w.daily.temperature_2m_min[0]),
    sunrise: w.daily.sunrise[0], sunset: w.daily.sunset[0], sunriseNext: w.daily.sunrise[1],
    advice: advice(hours, now),
    hours: hours.slice(0, 8),
    days: w.daily.time.map((d, i) => ({
      date: d, hi: Math.round(w.daily.temperature_2m_max[i]), lo: Math.round(w.daily.temperature_2m_min[i]),
      pop: w.daily.precipitation_probability_max[i] ?? 0, ...describe(w.daily.weather_code[i]),
    })),
  };
}
