// Ride share backends with one interface:
//  * live: Supabase Postgres functions (supabase/migrations), called over plain fetch
//  * demo: simulated co-passengers on this phone, using the same matching rules
import { RIDE_API_URL, RIDE_API_KEY } from './config.js';
import { CITIES } from './cities.js';
import { maskText } from './moderation.js';
import { candidates as matchCandidates, canJoin, routeFor, km, bearing, readyAt } from './match.js';

export const liveAvailable = () => !!(RIDE_API_URL && RIDE_API_KEY);

function token() {
  let t = localStorage.getItem('fw-ride-token');
  if (!t) {
    const b = crypto.getRandomValues(new Uint8Array(32));
    t = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('fw-ride-token', t);
  }
  return t;
}

export async function sha256hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function rpc(fn, args, { withToken = true } = {}) {
  if (!navigator.onLine) throw new Error('You are offline. Ride share needs internet.');
  const headers = { apikey: RIDE_API_KEY, 'Content-Type': 'application/json' };
  if (!RIDE_API_KEY.startsWith('sb_')) headers.Authorization = `Bearer ${RIDE_API_KEY}`;
  const res = await fetch(`${RIDE_API_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(withToken ? { p_token: token(), ...args } : args) });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(body?.message || `Ride share server error (${res.status})`);
  return body;
}

export const live = {
  demo: false,
  create: (p) => rpc('ride_create', { p }),
  cancel: (req) => rpc('ride_cancel', { p_req: req }),
  candidates: (req) => rpc('ride_candidates', { p_req: req }),
  ask: (req, target) => rpc('ride_ask', { p_req: req, p_target: target }),
  respond: (interest, accept) => rpc('ride_respond', { p_interest: interest, p_accept: accept }),
  inbox: (req, after = 0) => rpc('ride_inbox', { p_req: req, p_after: after }),
  send: (req, body) => rpc('ride_send', { p_req: req, p_body: body }),
  booked: (req, total, vpa) => rpc('ride_booked', { p_req: req, p_total: total, p_vpa: vpa }),
  leave: (group) => rpc('ride_leave', { p_group: group }),
  block: (req, target, reason, details) => rpc('ride_block', { p_req: req, p_target: target, p_reason: reason || null, p_details: details || null }),
  forgetMe: () => rpc('ride_forget_me', {}),
  fareStats: (airport) => rpc('ride_fare_stats', { p_airport: airport }, { withToken: false }),
};

// ---------------- demo ----------------
const NAMES = { f: ['Priya', 'Ananya', 'Meera', 'Sneha', 'Kavya'], m: ['Rahul', 'Karthik', 'Arjun', 'Vikram', 'Rohan'] };
const LINES = {
  hello: ['Hi! Nice, same flight 🙂', 'Hey, happy to share. I have one backpack only.', 'Hello! Works for me.'],
  reply: ['Sounds good 👍', 'Okay, see you there', 'Sure. I am wearing a blue jacket.', 'Just got my bag, coming out now', 'Perfect, thanks!'],
};
const pick = (a, i) => a[i % a.length];
let D = null;          // demo state
let nextMsg = 1;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function toRide(r) {   // demo request → match.js shape
  return { id: r.id, direction: r.direction, airport: r.airport, flightKey: r.flight_key, time: Date.parse(r.at), seat: r.seat,
    checkedBag: r.checked_bag, waitMin: r.wait_min, p: [r.lon, r.lat], people: r.people, bigBags: r.big_bags, womenOnly: r.women_only, gender: r.gender,
    ageBand: r.age_band, ageNear: r.age_near };
}

function makeFakes(me) {
  const c = CITIES[me.airport];
  const meR = toRide(me);
  const pool = Object.entries(c.areas).filter(([n]) => n !== me.area).map(([area, p], i) => {
    const gender = me.women_only ? 'f' : i % 2 ? 'f' : 'm';
    const same = i % 3 !== 2;
    return {
      id: `demo-${i}`, direction: me.direction, airport: me.airport, area, lon: p[0], lat: p[1],
      flight_key: same ? me.flight_key : 'AI505', flight_label: same ? me.flight_label : 'AI 505',
      at: new Date(Date.parse(me.at) + (same ? 0 : 15 * 60000)).toISOString(), seat: `${8 + (i * 7) % 24}C`,
      checked_bag: i % 2 === 0, wait_min: 20, people: 1, big_bags: 1, women_only: false, gender,
      first_name: pick(NAMES[gender], i), verified: i % 4 !== 3,
      age_band: ['25-34', '18-24', '25-34', '35-44', '25-34'][i % 5], age_near: false,
    };
  });
  // keep the ones that really match (best first), at most 3
  const fit = matchCandidates(c.ap, meR, pool.map(toRide), c.fare).slice(0, 3).map((x) => pool.find((p) => p.id === x.other.id));
  return fit;
}

function summary(me, o) {
  const c = CITIES[me.airport];
  const groupIds = D.group ? D.group.filter((id) => id !== me.id) : [];
  const members = [me, ...groupIds.map((id) => D.people[id]), o].map(toRide);
  const rt = routeFor(c.ap, members, c.fare);
  if (!rt) return null;
  const m = rt.members.find((x) => x.id === me.id), t = rt.members.find((x) => x.id === o.id);
  const apart = km([me.lon, me.lat], [o.lon, o.lat]);
  const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return {
    req: o.id, same_flight: o.flight_key === me.flight_key, flight_label: o.flight_key === me.flight_key ? null : o.flight_label,
    heading: apart < 2.5 ? 'near you' : `about ${Math.round(apart * 2) / 2} km from you`,
    direction_word: dirs[Math.round(bearing(c.ap, [o.lon, o.lat]) / 45) % 8],
    my_extra_min: Math.round(m.extraMin), their_extra_min: Math.round(t.extraMin), my_share: m.share, my_solo: m.soloFare,
    wait_min: Math.round(Math.abs(readyAt(toRide(me)) - readyAt(toRide(o)))), verified: o.verified, checked_bag: o.checked_bag, people: o.people, big_bags: o.big_bags,
    women_only: me.women_only, age_band: o.age_band, group_size: 0,
  };
}

function demoMsg(from, body) { D.messages.push({ id: nextMsg++, from, mine: from === D.me.id, body, at: new Date().toISOString() }); }

async function formGroup(withId) {
  if (!D.group) D.group = [D.me.id];
  if (D.group.length >= 3) throw new Error('That cab is already full.');
  const c = CITIES[D.me.airport];
  if (D.group.length > 1 && !canJoin(c.ap, D.group.map((id) => toRide(id === D.me.id ? D.me : D.people[id])), toRide(D.people[withId]), c.fare)) throw new Error('This ride no longer fits, sorry.');
  D.group.push(withId);
  D.incoming = D.incoming.filter((i) => i.from !== withId);
  D.fare = null;
  const o = D.people[withId];
  if (D.group.length > 2) demoMsg(null, `${o.first_name} joined the cab.`);
  setTimeout(() => D && D.group?.includes(withId) && demoMsg(withId, pick(LINES.hello, D.messages.length)), 2500);
}

export const demo = {
  demo: true,
  async create(p) {
    await wait(500);
    if (!p.age_band) throw new Error('Pick your age range. Ride share is for adults (18+).');
    if (maskText(p.first_name).flagged) throw new Error('Please use your real first name.');
    const me = { ...p, id: 'demo-me', lon: Math.round(p.lon * 100) / 100, lat: Math.round(p.lat * 100) / 100 };
    D = { me, people: {}, asked: new Set(), declined: new Set(), incoming: [], group: null, messages: [], fare: null, t0: Date.now() };
    makeFakes(me).forEach((f) => { D.people[f.id] = f; });
    // the second-best match asks you a few seconds later, like a real co-passenger would
    const ids = Object.keys(D.people);
    if (ids[1]) setTimeout(() => { if (D && !D.group?.includes(ids[1]) && !D.declined.has(ids[1])) D.incoming.push({ id: `int-${ids[1]}`, from: ids[1] }); }, 7000);
    return { id: me.id };
  },
  async cancel() { D = null; },
  async candidates() {
    await wait(350);
    if (!D) return [];
    if (D.group && D.group.length >= 3) return [];
    return Object.values(D.people).filter((o) => !D.group?.includes(o.id) && !D.declined.has(o.id))
      .map((o) => { const s = summary(D.me, o); return s && { ...s, asked: D.asked.has(o.id), asked_me: D.incoming.find((i) => i.from === o.id)?.id || null }; })
      .filter(Boolean);
  },
  async ask(_req, target) {
    D.asked.add(target);
    const inc = D.incoming.find((i) => i.from === target);
    if (inc) { await formGroup(target); return { group: 'demo-group' }; }
    setTimeout(() => { if (D && D.asked.has(target) && !D.group?.includes(target)) formGroup(target).catch(() => {}); }, 3000);
    return { asked: true };
  },
  async respond(interest, accept) {
    const inc = D.incoming.find((i) => i.id === interest);
    if (!inc) throw new Error('This request has ended.');
    if (!accept) { D.declined.add(inc.from); D.incoming = D.incoming.filter((i) => i !== inc); return { declined: true }; }
    await formGroup(inc.from);
    return { group: 'demo-group' };
  },
  async inbox(_req, after = 0) {
    if (!D) return { ended: true };
    const c = CITIES[D.me.airport];
    const incoming = D.incoming.map((i) => { const s = summary(D.me, D.people[i.from]); return s && { ...s, interest: i.id, group_size: 0 }; }).filter(Boolean);
    let group = null;
    if (D.group && D.group.length > 1) {
      const rs = D.group.map((id) => (id === D.me.id ? D.me : D.people[id]));
      const rt = routeFor(c.ap, rs.map(toRide), c.fare) || routeFor(c.ap, rs.slice(0, 2).map(toRide), c.fare);
      const sum = rt.members.reduce((s, m) => s + m.soloFare, 0);
      group = {
        id: 'demo-group', terminal: D.me.terminal, meet: c.terminals[D.me.terminal] || Object.values(c.terminals)[0],
        members: rs.map((r) => { const m = rt.members.find((x) => x.id === r.id); return {
          req: r.id, me: r.id === D.me.id, first_name: r.first_name, area: r.area, lon: r.lon, lat: r.lat, verified: r.verified,
          people: r.people, big_bags: r.big_bags, checked_bag: r.checked_bag, age_band: r.age_band, seat_row: String(parseInt(r.seat, 10) || ''),
          same_flight: r.flight_key === D.me.flight_key, flight_label: r.flight_label, solo_fare: m.soloFare, extra_min: Math.round(m.extraMin),
          share: D.fare ? Math.round((D.fare.total * m.soloFare) / sum) : m.share }; }),
        order: rt.order, shared_fare: rt.sharedFare, total_km: Math.round(rt.totalKm * 10) / 10,
        booker: D.fare?.booker || null, fare_total: D.fare?.total || null, vpa: D.fare?.vpa || null,
        big_bags: rs.reduce((s, r) => s + r.big_bags, 0),
      };
    }
    return {
      request: { id: D.me.id, status: group ? 'grouped' : 'open', area: D.me.area, airport: D.me.airport, flagged: D.flagged || 0 },
      incoming, outgoing: [...D.asked].map((id) => ({ req: id, status: D.group?.includes(id) ? 'accepted' : 'pending' })),
      group, messages: group ? D.messages.filter((m) => m.id > after) : [],
    };
  },
  async send(_req, body) {
    if ((D.flagged || 0) >= 5) throw new Error('Your messages in this cab are stopped because of repeated language warnings.');
    const m = maskText(body);
    if (m.flagged) D.flagged = (D.flagged || 0) + 1;
    body = m.text;
    demoMsg(D.me.id, body);
    const others = (D.group || []).filter((id) => id !== D.me.id);
    if (others.length) setTimeout(() => D && demoMsg(others[D.messages.length % others.length], pick(LINES.reply, D.messages.length)), 2200);
  },
  async booked(_req, total, vpa) {
    D.fare = { total, vpa, booker: D.me.id };
    demoMsg(null, `${D.me.first_name} booked the cab: ₹${total} in total.`);
  },
  async leave() { D.group = null; D.fare = null; D.messages = []; },
  async block(_req, target) { D.declined.add(target); if (D.group?.includes(target)) { D.group = D.group.filter((x) => x !== target); if (D.group.length < 2) D.group = null; } },
  async forgetMe() { D = null; },
  async fareStats() { return {}; },
  // lets the demo pretend the other person booked, so the "Pay with UPI" step can be seen
  async otherBooked() {
    if (!D?.group) return;
    const other = D.group.find((id) => id !== D.me.id);
    const total = (await this.inbox()).group.shared_fare;
    D.fare = { total, vpa: `${D.people[other].first_name.toLowerCase()}@okaxis`, booker: other };
    demoMsg(null, `${D.people[other].first_name} booked the cab: ₹${total} in total.`);
  },
};
