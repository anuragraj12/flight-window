// Ride share matching rules. The same rules run in the database (supabase/migrations) for real
// matches; this copy powers the demo, the fare split and the tests.

export const RULES = {
  maxBearingDiff: 35,     // degrees: both places must lie in about the same direction from the airport
  roadFactor: 1.3,        // road km ≈ straight km × 1.3
  speedKmh: 25,           // city speed for detour minutes
  maxExtraMin: 18,        // extra minutes for whoever is dropped later
  maxExtraShare: 0.25,    // …or at most 25% longer than riding alone, whichever allows more (floor 3 km)
  minExtraKm: 3,
  arrivalWindowMin: 40,   // other flights landing within ±40 min (same flight is always in)
  departWindowMin: 45,    // rides to the airport: flights leaving within ±45 min
  maxPeople: 4,           // a sedan
  maxParties: 3,
  bigBagsSedan: 3,
};

const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
export function km([lon1, lat1], [lon2, lat2]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
export function bearing([lon1, lat1], [lon2, lat2]) {
  const y = Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2));
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
export const roadKm = (a, b) => km(a, b) * RULES.roadFactor;
export const minutes = (k) => (k / RULES.speedKmh) * 60;

export function fare(f, k) { return Math.round(f.base + f.km * k + f.fee); }

// Every drop order from the airport for a set of stops (≤3), shortest first.
// along[i] = road km from the airport to stop i on the shared route.
export function routes(ap, stops) {
  const idx = stops.map((_, i) => i);
  const perms = idx.length <= 1 ? [idx] : permute(idx);
  return perms.map((order) => {
    let at = ap, total = 0; const along = [];
    for (const i of order) { total += roadKm(at, stops[i]); along[i] = total; at = stops[i]; }
    return { order, total, along };
  }).sort((a, b) => a.total - b.total);
}
function permute(a) {
  if (a.length <= 1) return [a];
  return a.flatMap((x, i) => permute([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));
}

// When is this person ready to leave the airport (minutes since epoch)?
export function readyAt(r) {
  if (r.direction === 'to') return r.time / 60000;
  const row = parseInt(r.seat, 10);
  const deplane = !row ? 10 : row <= 10 ? 5 : row <= 20 ? 10 : 15;
  return r.time / 60000 + deplane + (r.checkedBag ? 25 : 0);
}

// r: { id, direction:'from'|'to', airport, flightKey, time (ms: landing or departure), seat, checkedBag,
//      waitMin, p:[lon,lat], people, bigBags, womenOnly, gender }
export function timingOk(a, b) {
  if (a.direction !== b.direction || a.airport !== b.airport) return false;
  if (a.direction === 'to') return Math.abs(a.time - b.time) / 60000 <= RULES.departWindowMin;
  const same = a.flightKey && a.flightKey === b.flightKey;
  if (!same && Math.abs(a.time - b.time) / 60000 > RULES.arrivalWindowMin) return false;
  const ra = readyAt(a), rb = readyAt(b);
  const first = ra <= rb ? a : b;          // the one ready first waits for the other
  return Math.abs(ra - rb) <= (first.waitMin ?? 20);
}

export const AGE_BANDS = ['18-24', '25-34', '35-44', '45-59', '60+'];
export function ageOk(a, b) {
  if (!a.ageNear && !b.ageNear) return true;
  const i = AGE_BANDS.indexOf(a.ageBand), j = AGE_BANDS.indexOf(b.ageBand);
  return i >= 0 && j >= 0 && Math.abs(i - j) <= 1;
}

export function peopleOk(a, b) {
  if (a.womenOnly && b.gender !== 'f') return false;
  if (b.womenOnly && a.gender !== 'f') return false;
  if (!ageOk(a, b)) return false;
  return (a.people || 1) + (b.people || 1) <= RULES.maxPeople;
}

// Route test for a group of requests: the shortest drop order in which nobody's detour is too long.
// Returns null if there is none.
export function routeFor(ap, group, f) {
  const solo = group.map((r) => roadKm(ap, r.p));
  const route = routes(ap, group.map((r) => r.p)).find((rt) => group.every((_, i) => {
    const extra = Math.max(0, rt.along[i] - solo[i]);
    return extra <= Math.max(RULES.minExtraKm, RULES.maxExtraShare * solo[i]) || minutes(extra) <= RULES.maxExtraMin;
  }));
  if (!route) return null;
  const out = group.map((r, i) => {
    const extra = Math.max(0, route.along[i] - solo[i]);
    return { id: r.id, solo: solo[i], extra, extraMin: minutes(extra), soloFare: fare(f, solo[i]) };
  });
  const sharedFare = fare(f, route.total);
  const soloSum = out.reduce((s, o) => s + o.soloFare, 0);
  for (const o of out) {
    o.share = Math.round((sharedFare * o.soloFare) / soloSum);   // pay in proportion to your solo fare
    o.saving = o.soloFare - o.share;
  }
  return { order: route.order.map((i) => group[i].id), totalKm: route.total, sharedFare, members: out };
}

export function directionOk(ap, a, b) {
  const da = km(ap, a.p), db = km(ap, b.p);
  if (da < 4 || db < 4) return true;
  return angDiff(bearing(ap, a.p), bearing(ap, b.p)) <= RULES.maxBearingDiff;
}

export function pairOk(ap, a, b, f) {
  if (a.id === b.id || !timingOk(a, b) || !peopleOk(a, b) || !directionOk(ap, a, b)) return null;
  return routeFor(ap, [a, b], f);
}

// Candidates for `me` among `others`, best saving first.
export function candidates(ap, me, others, f) {
  const out = [];
  for (const o of others) {
    const r = pairOk(ap, me, o, f);
    if (!r) continue;
    const mine = r.members.find((m) => m.id === me.id);
    const theirs = r.members.find((m) => m.id === o.id);
    out.push({
      other: o, sameFlight: !!me.flightKey && me.flightKey === o.flightKey,
      apartKm: km(me.p, o.p), myExtraMin: mine.extraMin, theirExtraMin: theirs.extraMin,
      myShare: mine.share, mySolo: mine.soloFare, saving: mine.saving, waitMin: Math.round(Math.abs(readyAt(me) - readyAt(o))),
    });
  }
  return out.sort((x, y) => (y.sameFlight - x.sameFlight) || (y.saving - x.saving));
}

// Can `r` join an existing group?
export function canJoin(ap, group, r, f) {
  if (group.length >= RULES.maxParties) return null;
  if (group.reduce((s, g) => s + (g.people || 1), 0) + (r.people || 1) > RULES.maxPeople) return null;
  for (const g of group) if (!timingOk(g, r) || !peopleOk(g, r) || !directionOk(ap, g, r)) return null;
  return routeFor(ap, [...group, r], f);
}

export const needsSUV = (group) => group.reduce((s, g) => s + (g.bigBags || 0), 0) > RULES.bigBagsSedan;

export function upiLink({ vpa, name, amount, note }) {
  const q = new URLSearchParams({ pa: vpa, pn: name || 'Co-passenger', am: String(Math.round(amount)), cu: 'INR', tn: note || 'Cab share' });
  return `upi://pay?${q.toString()}`;
}

export const validVPA = (v) => /^[a-z0-9._-]{2,64}@[a-z][a-z0-9.-]{1,64}$/i.test(String(v || '').trim());
