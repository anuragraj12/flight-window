// Is rain expected around the landing (or departure) time? Rain is the biggest cause of cab surges in
// Indian cities. Uses Open-Meteo (free, no key); quietly gives up when offline or out of forecast range.
const cache = new Map();

export async function rainAround([lon, lat], when) {
  const t = new Date(when);
  const hours = (t - Date.now()) / 3600e3;
  if (hours < -2 || hours > 70 || !navigator.onLine) return false;
  const key = `${lon.toFixed(2)},${lat.toFixed(2)}`;
  let data = cache.get(key);
  if (!data || Date.now() - data.at > 30 * 60e3) {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=precipitation,weather_code&timezone=UTC&forecast_days=3`;
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 3000);
      const res = await fetch(url, { signal: ctl.signal }); clearTimeout(timer);
      if (!res.ok) return false;
      data = { at: Date.now(), json: await res.json() };
      cache.set(key, data);
    } catch { return false; }
  }
  const h = data.json.hourly; if (!h?.time) return false;
  const iso = t.toISOString().slice(0, 13);
  const i = h.time.findIndex((x) => x.startsWith(iso));
  if (i < 0) return false;
  // the landing hour and the hour after
  return [i, i + 1].some((k) => (h.precipitation[k] ?? 0) >= 0.5 || [61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(h.weather_code[k]));
}
