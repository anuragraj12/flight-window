// Pulls flight details out of ticket or boarding-pass TEXT (an e-ticket PDF's text layer, or text read
// from a photo/screenshot on the phone). Returns whatever it can find; every field is optional.
//   { carrier, flight, from, to, date, dep, arr, seat, pnr, firstName, legs: [{carrier, flight, from, to}] }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// Common Indian city names (and old names) → airport code, on top of the app's airport list.
const CITY_ALIASES = {
  'new delhi': 'DEL', delhi: 'DEL', bengaluru: 'BLR', bangalore: 'BLR', mumbai: 'BOM', bombay: 'BOM',
  chennai: 'MAA', madras: 'MAA', kolkata: 'CCU', calcutta: 'CCU', hyderabad: 'HYD', pune: 'PNQ',
  ahmedabad: 'AMD', kochi: 'COK', cochin: 'COK', jaipur: 'JAI', lucknow: 'LKO', 'navi mumbai': 'NMI',
  goa: 'GOI', mopa: 'GOX', dabolim: 'GOI', gorakhpur: 'GOP', varanasi: 'VNS', patna: 'PAT',
  guwahati: 'GAU', bhubaneswar: 'BBI', chandigarh: 'IXC', srinagar: 'SXR', amritsar: 'ATQ',
  indore: 'IDR', nagpur: 'NAG', coimbatore: 'CJB', thiruvananthapuram: 'TRV', trivandrum: 'TRV',
  mangaluru: 'IXE', mangalore: 'IXE', visakhapatnam: 'VTZ', vizag: 'VTZ', bhopal: 'BHO', raipur: 'RPR',
  ranchi: 'IXR', dehradun: 'DED', udaipur: 'UDR', jodhpur: 'JDH', leh: 'IXL', bagdogra: 'IXB',
  madurai: 'IXM', tiruchirappalli: 'TRZ', trichy: 'TRZ', vadodara: 'BDQ', surat: 'STV', kozhikode: 'CCJ',
  calicut: 'CCJ', kannur: 'CNN', 'port blair': 'IXZ', dubai: 'DXB', singapore: 'SIN', 'abu dhabi': 'AUH',
  doha: 'DOH', london: 'LHR', bangkok: 'BKK', kathmandu: 'KTM', colombo: 'CMB',
};

// three-letter words on tickets that happen to be airport codes somewhere
const STOP = new Set(['PNR', 'SEQ', 'ETA', 'ETD', 'STD', 'STA', 'DOB', 'ADT', 'CHD', 'INF', 'PAX', 'AND', 'THE', 'FOR', 'NEW', 'AIR', 'IST',
  'UTC', 'INR', 'USD', 'VIA', 'NON', 'YES', 'BAG', 'KGS', 'SSR', 'VEG', 'ROW', 'TKT', 'REF', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN',
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC', 'ECO', 'BUS', 'GST', 'TAX', 'FEE', 'ALL', 'ONE', 'TWO', 'CAB', 'MRS']);
const titleCase = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const NOT_NAMES = new Set(['MR', 'MRS', 'MS', 'MISS', 'MSTR', 'DR', 'ADULT', 'CHILD', 'INFANT', 'PASSENGER', 'NAME', 'ECONOMY', 'BUSINESS', 'SEAT', 'GATE', 'FLIGHT']);

export function nearestYearDate(month, day, year) {
  if (year) return new Date(year < 100 ? 2000 + year : year, month, day);
  const now = new Date();
  let best = null;
  for (const y of [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]) {
    const d = new Date(y, month, day);
    if (!best || Math.abs(d - now) < Math.abs(best - now)) best = d;
  }
  return best;
}

function findDate(T) {
  const out = [];
  const mon = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*';
  const push = (m, d, mo, y) => { if (d >= 1 && d <= 31 && mo >= 0 && mo < 12) out.push({ i: m.index, date: nearestYearDate(mo, d, y ? +y : null) }); };
  for (const m of T.matchAll(new RegExp(`\\b(\\d{1,2})\\s?[-/. ]?\\s?${mon}\\.?[-/., ]*(\\d{4}|\\d{2}(?!:|\\d))?`, 'gi'))) push(m, +m[1], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()), m[3]);
  for (const m of T.matchAll(new RegExp(`\\b${mon}\\.?\\s(\\d{1,2})(?:st|nd|rd|th)?,?\\s(\\d{4})`, 'gi'))) push(m, +m[2], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), m[3]);
  for (const m of T.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g)) push(m, +m[1], +m[2] - 1, m[3]);   // dd/mm/yyyy (India)
  // skip booking, issue and birth dates
  const good = out.filter((d) => !/(book|issu|print|generat|birth|dob|purchas|payment|transaction)[^.]{0,30}$/i.test(T.slice(Math.max(0, d.i - 40), d.i)));
  return (good[0] || null)?.date || null;
}

// Photos often come out as a header row of labels with the values on the next line:
//   FLIGHT  DATE  BOARDING  DEPARTURE  SEAT
//   6E 2134 08DEC 13:25     14:10      14A
function tableTimes(lines) {
  const timeRe = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g;
  for (let i = 0; i < lines.length - 1; i++) {
    const labels = [...lines[i].toLowerCase().matchAll(/boarding|gate closes|departure|depart|dep\b|std\b|arrival|arrive|arr\b|sta\b/g)]
      .map((m) => (/^(boarding|gate)/.test(m[0]) ? 'skip' : /^(dep|std)/.test(m[0]) ? 'dep' : 'arr'));
    if (!labels.length || /\d{1,2}[:.]\d{2}/.test(lines[i])) continue;   // a header row holds labels only
    const next = lines.slice(i + 1, i + 3).find((l) => timeRe.test(l)); timeRe.lastIndex = 0;
    if (!next) continue;
    const vals = [...next.matchAll(timeRe)].map((m) => `${m[1].padStart(2, '0')}:${m[2]}`);
    if (vals.length !== labels.length) continue;
    const out = {};
    labels.forEach((l, k) => { if (l !== 'skip' && !out[l]) out[l] = vals[k]; });
    if (out.dep || out.arr) return out;
  }
  return {};
}

function findTimes(T) {
  const times = [];
  for (const m of T.matchAll(/\b([01]?\d|2[0-3])\s?[:.h]\s?([0-5]\d)\s*(hrs|hours|am|pm|a\.m\.|p\.m\.)?(?![\d:])/gi)) {
    let h = +m[1];
    const ap = (m[3] || '').toLowerCase().replace(/\./g, '');
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    const before = T.slice(Math.max(0, m.index - 45), m.index).toLowerCase();
    const label = /(boarding|board|gate|closes|close|reporting|report|check[- ]?in|counter)\W*[a-z ]{0,12}$/.test(before) ? 'skip'
      : /(arriv|arr\b|arrives|sta\b|eta\b|lands?|landing)\W*[a-z ]{0,14}$/.test(before) ? 'arr'
      : /(depart|dep\b|departs|std\b|etd\b|takes off)\W*[a-z ]{0,14}$/.test(before) ? 'dep' : '';
    times.push({ i: m.index, t: `${String(h).padStart(2, '0')}:${m[2]}`, label });
  }
  let dep = times.find((x) => x.label === 'dep')?.t || null;
  let arr = times.find((x) => x.label === 'arr')?.t || null;
  const free = times.filter((x) => !x.label).map((x) => x.t).filter((t) => t !== dep && t !== arr);
  if (!dep && free.length) dep = free.shift();
  if (!arr && free.length) arr = free.shift();
  return { dep, arr };
}

function findName(T) {
  let m = T.match(/\b([A-Z]{2,20})\s?\/\s?([A-Z]{2,20})(?:\s?(?:MR|MRS|MS|MISS|MSTR|DR)\b)?/);
  if (m && !NOT_NAMES.has(m[2])) return titleCase(m[2].replace(/(MR|MRS|MS|MISS|MSTR|DR)$/, '') || m[2]);
  m = T.match(/\b(?:passenger|traveller|traveler|guest)(?:\s*(?:name|details|\(s\)))?\s*[:\-]?\s*(?:\d+\.?\s*)?(?:(?:mr|mrs|ms|miss|mstr|dr)\.?\s+)?([A-Za-z]{2,20})\b/i);
  if (m && !NOT_NAMES.has(m[1].toUpperCase())) return titleCase(m[1]);
  m = T.match(/\b(?:MR|MRS|MS|MISS|DR|Mr|Mrs|Ms|Miss|Dr)\.?\s+([A-Z][A-Za-z]{1,20})\b/);
  if (m && !NOT_NAMES.has(m[1].toUpperCase())) return titleCase(m[1]);
  return null;
}

function findAirports(T, airports, cityIndex) {
  const pairs = [];
  for (const m of T.matchAll(/\b([A-Z]{3})\s*(?:→|->|➔|✈|›|»|>|–|—|-|\bto\b)\s*([A-Z]{3})\b/g)) {
    if (airports.has(m[1]) && airports.has(m[2]) && m[1] !== m[2]) pairs.push({ i: m.index, from: m[1], to: m[2] });
  }
  if (pairs.length) return pairs;
  // codes in brackets, e.g. "Delhi (DEL) → Bengaluru (BLR)", are the strongest signal
  const paren = [...T.matchAll(/\(([A-Z]{3})\)/g)].map((m) => m[1]).filter((c, i, a) => airports.has(c) && a.indexOf(c) === i);
  if (paren.length >= 2) return [{ i: 0, from: paren[0], to: paren[1] }];
  const hits = [];
  for (const m of T.matchAll(/\b([A-Z]{3})\b/g)) if (airports.has(m[1]) && !STOP.has(m[1])) hits.push({ i: m.index, code: m[1] });
  const lower = T.toLowerCase();
  for (const [name, code] of cityIndex) {
    const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
    for (const m of lower.matchAll(re)) hits.push({ i: m.index, code });
  }
  hits.sort((a, b) => a.i - b.i);
  const codes = [];
  for (const h of hits) { if (!codes.includes(h.code)) codes.push(h.code); if (codes.length === 2) break; }
  return codes.length === 2 ? [{ i: 0, from: codes[0], to: codes[1] }] : [];
}

function findFlights(T, airlines) {
  const seen = new Set(), out = [];
  for (const m of T.matchAll(/\b([A-Z0-9][A-Z0-9l]|[A-Z0-9l][A-Z0-9])\s?-?\s?(\d{2,4})\b/g)) {
    const code = m[1].replace(/l/g, 'I');   // text read from photos often has "Al" for "AI"
    if (!/[A-Z]/.test(code) || !airlines[code]) continue;
    const key = `${code}${+m[2]}`;
    if (seen.has(key)) continue;
    seen.add(key); out.push({ i: m.index, carrier: code, flight: String(+m[2]) });
  }
  return out;
}

function findSeat(T) {
  let m = T.match(/\bSeat(?:\s*(?:No\.?|Number|#))?\s*[:\-]?\s*(\d{1,2})\s?([A-K])\b(?!\s?-?\s?\d{2,4})/i);
  if (m) return `${+m[1]}${m[2].toUpperCase()}`;
  const at = T.search(/\bseat\b/i);   // label and value on different lines (common in photos)
  if (at >= 0) {
    // skip airline codes like "6E 2134" and gate numbers
    for (const x of T.slice(at, at + 90).matchAll(/\b(\d{1,2})([A-K])\b(?!\s?-?\s?\d{2,4})/g)) {
      if (/gate\s*$/i.test(T.slice(at, at + x.index))) continue;
      return `${+x[1]}${x[2]}`;
    }
  }
  return null;
}

function findPNR(T) {
  const m = T.match(/\b(?:PNR|Booking\s*(?:Ref(?:erence)?|code)|Confirmation(?:\s*(?:No|Number|code))?)\.?\s*(?:No\.?)?\s*[:#\-]?\s*([A-Z0-9]{6})\b/i);
  return m && /[A-Z]/i.test(m[1]) ? m[1].toUpperCase() : null;
}

export function parseTicketText(text, airportsList, airlines) {
  const airports = new Set(airportsList.map((a) => a[0]));
  const cityIndex = new Map(Object.entries(CITY_ALIASES).filter(([, c]) => airports.has(c)));
  for (const a of airportsList) if (a[6] && a[3] === 'IN' && a[2] && !cityIndex.has(a[2].toLowerCase())) cityIndex.set(a[2].toLowerCase(), a[0]);
  const T = text.replace(/[ \t]+/g, ' ').replace(/\r/g, '');
  const flat = T.replace(/\s+/g, ' ');
  const out = {};
  const routes = findAirports(flat, airports, [...cityIndex].sort((a, b) => b[0].length - a[0].length));
  const flights = findFlights(flat, airlines);
  if (routes[0]) { out.from = routes[0].from; out.to = routes[0].to; }
  if (flights[0]) { out.carrier = flights[0].carrier; out.flight = flights[0].flight; }
  if (routes.length > 1 || flights.length > 1) {
    const n = Math.max(routes.length, flights.length);
    out.legs = Array.from({ length: n }, (_, i) => ({ ...(flights[i] || {}), ...(routes[i] ? { from: routes[i].from, to: routes[i].to } : {}) }))
      .filter((l) => l.from && l.to).map(({ i, ...l }) => l);
    if (out.legs.length < 2) delete out.legs;
  }
  out.date = findDate(flat);
  const table = tableTimes(T.split('\n'));
  const inline = findTimes(flat);
  out.dep = table.dep || inline.dep || null;
  out.arr = table.arr || (table.dep ? null : inline.arr) || null;
  out.seat = findSeat(flat);
  out.pnr = findPNR(T.replace(/\n/g, ' '));
  out.firstName = findName(flat);
  for (const k of Object.keys(out)) if (out[k] == null) delete out[k];
  return out;
}

// Rough gate-to-gate flight time from distance: cruise ~780 km/h + 25 min for taxi, climb and descent.
export function estimateMinutes(km) { return Math.round((km / 780 * 60 + 25) / 5) * 5; }
export function addMinutes(hhmm, mins) {
  const [h, m] = hhmm.split(':').map(Number);
  const t = (h * 60 + m + mins + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
export function minutesBetween(a, b) {
  const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number);
  return ((h2 * 60 + m2) - (h1 * 60 + m1) + 1440) % 1440;
}
