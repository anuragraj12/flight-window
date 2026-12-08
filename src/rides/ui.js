// Ride share screens: ask where you're headed, show people to share a cab with, then the shared cab
// (meeting point, drop order, fare split, chat, UPI, safety). Works live (Supabase) or as a demo.
import { CITIES, searchAreas, searchOSM, coarse } from './cities.js';
import { live, demo, liveAvailable, sha256hex } from './api.js';
import { upiLink, validVPA, RULES, AGE_BANDS, demandBand, fareRange, savePct, BAND_WORD } from './match.js';
import { rainAround } from './weather.js';
import { maskText } from './moderation.js';
import { icon } from '../icons.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rupees = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// ---------- saved rides (this phone) ----------
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const rides = () => load('fw-rides', {});
const saveRide = (tripId, rec) => { const all = rides(); if (rec) all[tripId] = rec; else delete all[tripId]; localStorage.setItem('fw-rides', JSON.stringify(all)); };
const prefs = () => load('fw-ride-prefs', {});
const savePrefs = (p) => localStorage.setItem('fw-ride-prefs', JSON.stringify({ ...prefs(), ...p }));
const activeRec = (rec) => rec && Date.parse(rec.expires || 0) > Date.now();

export function flightKey(t) {
  const d = t.date ? new Date(t.date) : null;
  const day = d ? ymd(d).replace(/-/g, '') : 'nodate';
  return t.carrier && t.flight ? `${t.carrier}${t.flight}-${day}-${t.from.code}-${t.to.code}` : `${t.from.code}-${t.to.code}-${day}`;
}
export async function pnrHash(pnr, t) { return pnr ? sha256hex(`fc-ride-v1|${pnr.toUpperCase()}|${flightKey(t)}`) : null; }

// Which ride-share directions does this trip support?
export function rideOptions(t) {
  const o = [];
  if (t?.to && CITIES[t.to.code]) o.push({ dir: 'from', code: t.to.code });
  if (t?.from && CITIES[t.from.code]) o.push({ dir: 'to', code: t.from.code });
  return o;
}

export function rideChipHtml(t) {
  if (!rideOptions(t).length) return '';
  const rec = rides()[t.id];
  if (activeRec(rec)) {
    const n = rec.seen?.cands || 0;
    const label = rec.seen?.group ? 'Shared cab' : rec.seen?.inc ? 'Someone asked to share' : n ? `${n} to share a cab with` : 'Looking for a cab share';
    return `<button class="tc-btn ride-chip on" data-ride="open" data-id="${esc(t.id)}">${icon('car', 14)} ${esc(label)}</button>`;
  }
  return `<button class="tc-btn ride-chip" data-ride="open" data-id="${esc(t.id)}">${icon('car', 14)} Share a cab</button>`;
}

// ---------- overlay ----------
let R = null;   // { trip, rec, api, view, timer, after, messages, draft }
function overlay() {
  let ov = $('#ride');
  if (!ov) {
    ov = document.createElement('div'); ov.id = 'ride';
    ov.addEventListener('click', onClick);
    ov.addEventListener('input', onInput);
    ov.addEventListener('submit', (e) => { e.preventDefault(); onSubmit(e.target); });
    document.body.appendChild(ov);
  }
  return ov;
}
function show(html, keepScroll = false) {
  const ov = overlay();
  const top = keepScroll ? ov.querySelector('.ride-box')?.scrollTop || 0 : 0;
  const was = ov.classList.contains('show');
  ov.innerHTML = `<div class="ride-box ${was ? 'still' : ''}" role="dialog" aria-label="Share a cab">${html}</div>`;
  ov.classList.add('show');
  if (top) ov.querySelector('.ride-box').scrollTop = top;
}
function close() {
  stopPoll();
  $('#ride')?.classList.remove('show');
  R = null;
  hooks.onChange?.();
}
const head = (title, sub) => `<div class="rd-head"><div><h3>${esc(title)}</h3>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
  <button class="pl-close" data-ride="close" aria-label="Close">${icon('close', 18)}</button></div>`;
const demoNote = () => (R?.api.demo ? `<div class="rd-demo">${icon('eye', 15)} Demo: these co-passengers are simulated on your phone</div>` : '');
const err = (e) => `<div class="note warn">${esc(e.message || e)}</div>`;

let hooks = {};
export function initRides(h) { hooks = h; }

// Open ride share for a saved trip (or the demo trip).
export function openRide(trip, { forceDemo = false, dir } = {}) {
  const rec = rides()[trip.id];
  const api = forceDemo || trip.id === 'demo' || (rec?.demo) || !liveAvailable() ? demo : live;
  R = { trip, rec: activeRec(rec) ? rec : null, api, after: 0, messages: [] };
  if (R.rec && (api === live || R.rec.demo)) return refresh();
  setup(dir);
}

export function openRideDemo(trip) {
  const t = trip || hooks.sampleTrip?.();
  if (!t) return;
  saveRide('demo', null);
  R = { trip: { ...t, id: 'demo' }, rec: null, api: demo, after: 0, messages: [] };
  setup('from', { quick: true });
}

// ---------- 1. where are you headed ----------
function setup(dir, { quick } = {}) {
  const t = R.trip, opts = rideOptions(t);
  if (!opts.length) { show(`${head('Share a cab')}<div class="note">Ride share works at ${Object.keys(CITIES).join(', ')} for now.</div>`); return; }
  const d0 = R.rec?.form || {};
  const o = opts.find((x) => x.dir === (dir || d0.direction)) || opts[0];
  const c = CITIES[o.code], P = prefs();
  const when = t.date ? new Date(t.date) : new Date();
  const soon = new Date(Date.now() + 2 * 3600e3);
  // times read from the ticket: landing time for rides from the airport, departure for rides to it
  const tTime = o.dir === 'from' ? t.arr : t.dep;
  const tEst = o.dir === 'from' && t.arrEstimated;
  const landDay = new Date(when); if (o.dir === 'from' && t.dep && t.arr && t.arr < t.dep) landDay.setDate(landDay.getDate() + 1);
  const f = {
    direction: o.dir, airport: o.code,
    area: d0.area || (o.dir === 'from' ? P.areas?.[o.code] : null) || (quick ? Object.keys(c.areas)[0] : ''),
    terminal: d0.terminal || Object.keys(c.terminals)[0],
    date: d0.date || ymd(t.date ? landDay : soon), time: d0.time || tTime || (quick ? hm(soon) : ''),
    checked_bag: d0.checked_bag ?? false, wait_min: d0.wait_min ?? 20, people: d0.people ?? 1, big_bags: d0.big_bags ?? 1,
    first_name: d0.first_name || t.firstName || P.first_name || (quick ? 'Anurag' : ''), gender: d0.gender ?? P.gender ?? '', women_only: d0.women_only ?? false,
    age_band: d0.age_band || P.age_band || (quick ? '25-34' : ''), age_near: d0.age_near ?? false,
  };
  const timeHint = d0.time ? '' : tTime ? (tEst ? 'Estimated from your departure time and flight length. Please check.' : 'From your ticket.') : '';
  if (f.area && !c.areas[f.area] && !d0.p) f.area = '';
  R.form = f; R.place = d0.p || (f.area ? c.areas[f.area] : null);
  const seg = (name, vals) => `<div class="seg small rd-seg" data-field="${name}">${vals.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(f[name]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const city = c.city;
  show(`${head(o.dir === 'from' ? `Share a cab from ${o.code}` : `Share a cab to ${o.code} airport`,
    o.dir === 'from' ? `Find people landing with you who are heading your way in ${city}` : `Find people flying out around the same time from your side of ${city}`)}
    ${demoNote()}
    ${opts.length > 1 ? `<div class="seg small rd-dir">${opts.map((x) => `<button type="button" data-ride="dir" data-d="${x.dir}" class="${x.dir === o.dir ? 'on' : ''}">${x.dir === 'from' ? `After landing · ${x.code}` : `To the airport · ${x.code}`}</button>`).join('')}</div>` : ''}
    <form class="rd-form" id="rd-form" autocomplete="off">
      <label class="rd-l">${o.dir === 'from' ? 'Where are you headed?' : 'Where are you leaving from?'}</label>
      <div class="rd-area">
        <input id="rd-q" placeholder="Area, e.g. ${esc(Object.keys(c.areas)[0])}" value="${esc(f.area)}" aria-label="Area">
        <div class="rd-dd" id="rd-dd"></div>
      </div>
      <div class="rd-hint">${icon('lock', 13)} Only the area is shared, rounded to about 1 km. Never your address.</div>
      <div class="rd-row">
        <div><label class="rd-l" for="rd-date">${o.dir === 'from' ? 'Landing date' : 'Flight date'}</label><input type="date" id="rd-date" value="${esc(f.date)}"></div>
        <div><label class="rd-l" for="rd-time">${o.dir === 'from' ? 'Lands at' : 'Departs at'}</label><input type="time" id="rd-time" value="${esc(f.time)}" required></div>
      </div>
      ${timeHint ? `<div class="rd-hint">${icon(tEst ? 'clock' : 'check', 13)} ${esc(timeHint)}</div>` : ''}
      ${Object.keys(c.terminals).length > 1 ? `<label class="rd-l">Terminal</label>${seg('terminal', Object.keys(c.terminals).map((k) => [k, k]))}` : ''}
      ${o.dir === 'from' ? `<label class="rd-l">Checked bag?</label>${seg('checked_bag', [[false, 'Cabin bag only'], [true, 'Checked bag']])}
      <label class="rd-l">How long can you wait for others?</label>${seg('wait_min', [[0, 'No wait'], [10, '10 min'], [20, '20 min'], [30, '30 min']])}` : ''}
      <div class="rd-row">
        <div><label class="rd-l">People with you</label>${seg('people', [[1, '1'], [2, '2'], [3, '3']])}</div>
        <div><label class="rd-l">Big bags</label>${seg('big_bags', [[0, '0'], [1, '1'], [2, '2'], [3, '3+']])}</div>
      </div>
      <label class="rd-l" for="rd-name">Your first name</label>
      <input id="rd-name" maxlength="24" placeholder="Shown only after you both say yes" value="${esc(f.first_name)}" required>
      <label class="rd-l">Your age</label>${seg('age_band', AGE_BANDS.map((b) => [b, b.replace('-', '–')]))}
      <div class="rd-hint">${icon('lock', 13)} Ride share is for adults (18+). Others see your age range, never your age.</div>
      <label class="rd-check"><input type="checkbox" id="rd-near" ${f.age_near ? 'checked' : ''}> Only match me with people near my age</label>
      <label class="rd-l">You are</label>${seg('gender', [['f', 'Woman'], ['m', 'Man'], ['x', 'Prefer not to say']])}
      <label class="rd-check ${f.gender === 'f' ? '' : 'off'}"><input type="checkbox" id="rd-wo" ${f.women_only ? 'checked' : ''} ${f.gender === 'f' ? '' : 'disabled'}> Only match me with women</label>
      <div id="rd-err"></div>
      <button class="btn-primary big rd-go" type="submit"><span>Find people to share with</span><small>${o.dir === 'from' ? 'People from your flight first, then flights landing within 40 min' : 'Flights leaving within 45 min of yours'}</small></button>
    </form>
    <details class="rd-how"><summary>How it works and stays safe</summary>
      <ul>
        <li>You only see people whose route really fits yours: same direction from the airport and at most about ${RULES.maxExtraMin} extra minutes for anyone.</li>
        <li>No names, no exact areas until you both say yes. Then you chat here; phone numbers stay private.</li>
        <li>One person books Uber, Ola or a taxi, and the others pay their share by UPI. Shares are in proportion to what each would pay alone, so everyone saves.</li>
        <li>Everything is deleted 24 hours after landing. You can block or report anyone.</li>
      </ul>
      ${liveAvailable() ? '<button type="button" class="link" data-ride="forget">Delete my ride-share data now</button>' : ''}
    </details>`);
  renderAreaList(f.area ? [] : searchAreas(o.code, ''));
}

function renderAreaList(list, more = true) {
  const dd = $('#rd-dd'); if (!dd) return;
  const q = $('#rd-q')?.value.trim();
  dd.innerHTML = list.map((a, i) => `<button type="button" class="rd-opt" data-ride="area" data-i="${i}">${icon('pin', 15)} <span>${esc(a.name)}${a.sub ? `<small>${esc(a.sub)}</small>` : ''}</span></button>`).join('')
    + (more && q && q.length > 2 && navigator.onLine ? `<button type="button" class="rd-opt more" data-ride="osm">${icon('search', 15)} Search more places for “${esc(q)}”</button>` : '');
  R.areaList = list;
}

function onInput(e) {
  if (e.target.id === 'rd-q' && R?.form) {
    R.form.area = ''; R.place = null;
    renderAreaList(searchAreas(R.form.airport, e.target.value));
  }
}

async function onSubmit(form) {
  if (form.id === 'rd-form') return submitSetup();
  if (form.id === 'rd-chat') {
    const inp = $('#rd-msg'); const body = inp.value.trim(); if (!body) return;
    const m = maskText(body);
    if (m.flagged && R.confirmMasked !== body) {
      R.confirmMasked = body;
      $('#rd-err').innerHTML = `<div class="rd-warnmsg"><b>${icon('lock', 15)} Keep it friendly</b>
        <p>Cab chats are only for meeting up. Rude, flirty or very personal words are hidden from everyone, so this would show as:</p>
        <q>${esc(m.text)}</q><p>Repeated warnings stop your messages in this cab.</p>
        <div class="rd-acts"><button type="button" class="btn-secondary" data-ride="msg-edit">Edit message</button><button type="button" class="btn-secondary danger" data-ride="msg-send">Send anyway</button></div></div>`;
      $('#rd-err .rd-warnmsg')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    R.confirmMasked = null;
    inp.value = '';
    try { await R.api.send(R.rec.req, body); await refresh(true); } catch (e) { $('#rd-err') && ($('#rd-err').innerHTML = err(e)); }
    return;
  }
  if (form.id === 'rd-book') {
    const total = Math.round(+$('#rd-total').value), vpa = $('#rd-vpa').value.trim();
    if (!(total >= 50 && total <= 20000)) { $('#rd-err').innerHTML = err('Enter the total fare in rupees.'); return; }
    if (!validVPA(vpa)) { $('#rd-err').innerHTML = err('That UPI ID does not look right. It looks like name@bank.'); return; }
    savePrefs({ vpa });
    try { await R.api.booked(R.rec.req, total, vpa); R.booking = false; await refresh(true); } catch (e) { $('#rd-err').innerHTML = err(e); }
  }
}

async function submitSetup() {
  const f = R.form, t = R.trip, c = CITIES[f.airport];
  f.date = $('#rd-date').value; f.time = $('#rd-time').value; f.first_name = $('#rd-name').value.trim();
  f.women_only = !!$('#rd-wo')?.checked && f.gender === 'f';
  f.age_near = !!$('#rd-near')?.checked;
  const box = $('#rd-err');
  if (!R.place) { box.innerHTML = err('Pick your area from the list.'); $('#rd-q').focus(); return; }
  if (!f.time || !f.date) { box.innerHTML = err(`Add your ${f.direction === 'from' ? 'landing' : 'departure'} time.`); return; }
  if (!f.first_name) { box.innerHTML = err('Add your first name.'); return; }
  if (maskText(f.first_name).flagged) { box.innerHTML = err('Please use your real first name.'); return; }
  if (!f.age_band) { box.innerHTML = err('Pick your age range. Ride share is for adults (18+).'); return; }
  const at = new Date(`${f.date}T${f.time}`);
  if (at < Date.now() - 6 * 3600e3) { box.innerHTML = err('That time has already passed.'); return; }
  const btn = $('.rd-go'); btn.disabled = true; btn.querySelector('span').textContent = 'Looking…';
  savePrefs({ first_name: f.first_name, gender: f.gender, age_band: f.age_band, areas: { ...(prefs().areas || {}), ...(f.direction === 'from' ? { [f.airport]: f.area } : {}) } });
  const [lon, lat] = coarse(R.place);
  const p = {
    direction: f.direction, airport: f.airport, terminal: f.terminal, flight_key: flightKey(t),
    flight_label: t.carrier && t.flight ? `${t.carrier} ${t.flight}` : `${t.from.code}-${t.to.code}`,
    at: at.toISOString(), seat: t.seat || '', checked_bag: f.direction === 'from' && f.checked_bag, wait_min: f.direction === 'from' ? f.wait_min : 20,
    area: f.area, lon, lat, people: f.people, big_bags: f.big_bags, women_only: f.women_only, gender: f.gender || null,
    first_name: f.first_name, pnr_hash: t.pnrHash || null, verified: !!t.verified,
    age_band: f.age_band, age_near: f.age_near,
  };
  try {
    const res = await R.api.create(p);
    R.prices = null;
    R.rec = { req: res.id, demo: R.api.demo, form: { ...f, p: R.place }, expires: res.expires_at || new Date(at.getTime() + 24 * 3600e3).toISOString(), seen: {} };
    saveRide(t.id, R.rec);
    if (!R.api.demo && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    hooks.onChange?.();
    await refresh();
  } catch (e) {
    console.error(e);
    btn.disabled = false; btn.querySelector('span').textContent = 'Find people to share with';
    box.innerHTML = err(e);
  }
}

// ---------- prices for the time you land ----------
const statsCache = {};
async function loadPrices() {
  const f = R.rec.form;
  const when = new Date(`${f.date}T${f.time}`);
  const c = CITIES[f.airport];
  const band = demandBand(when);
  if (!R.prices || R.prices.key !== `${f.airport}|${when.getTime()}`) R.prices = { key: `${f.airport}|${when.getTime()}`, band, stats: null, rain: false, when };
  const P = R.prices;
  if (P.loaded) return P;
  P.loaded = true;
  const statsP = (async () => {
    const hit = statsCache[f.airport];
    if (hit && Date.now() - hit.at < 6 * 3600e3) return hit.stats;
    const stats = liveAvailable() ? await live.fareStats(f.airport).catch(() => ({})) : {};
    statsCache[f.airport] = { at: Date.now(), stats };
    return stats;
  })();
  const timeout = (ms) => new Promise((r) => setTimeout(() => r(undefined), ms));
  const [stats, rain] = await Promise.all([Promise.race([statsP, timeout(2500)]), Promise.race([rainAround(c.ap, when), timeout(2500)])]);
  P.stats = stats || {}; P.rain = !!rain;
  return P;
}
const rng = (base) => { const P = R.prices || {}; const [lo, hi] = fareRange(base, P.band || 'normal', P.stats, P.rain); return lo === hi ? rupees(lo) : `${rupees(lo)}–${rupees(hi).slice(1)}`; };
const midFare = (base) => { const P = R.prices || {}; const [lo, hi] = fareRange(base, P.band || 'normal', P.stats, P.rain); return Math.round((lo + hi) / 20) * 10; };
function priceNote() {
  const P = R.prices; if (!P) return '';
  const s = P.stats?.[P.band];
  const time = R.rec.form.time;
  const parts = [s && s.n >= 5
    ? `Based on ${s.n} real fares people paid from ${R.rec.form.airport} at this time of day.`
    : `${R.rec.form.direction === 'from' ? 'Landing' : 'Leaving'} at ${time} is ${BAND_WORD[P.band]}, so this is a range. Real app prices change with demand.`];
  if (P.rain) parts.push('Rain is forecast around then, so prices may be higher than usual.');
  return `<div class="rd-price-note ${P.rain ? 'rain' : ''}">${icon(P.rain ? 'cloud' : 'clock', 14)} <span>${parts.join(' ')} The % you save stays about the same either way.</span></div>`;
}

// ---------- 2 & 3: people to share with / the shared cab ----------
async function refresh(quiet) {
  if (!R?.rec) return;
  if (!quiet && !$('#ride.show .rd-list, #ride.show .rd-group')) show(`${head('Share a cab')}${demoNote()}<div class="note">Looking for people…</div>`);
  try {
    const inbox = await R.api.inbox(R.rec.req, R.after);
    if (!R) return;
    if (inbox.ended) { saveRide(R.trip.id, null); R.rec = null; show(`${head('Share a cab')}<div class="note">This ride share has ended.</div><button class="btn-secondary" data-ride="restart">Start again</button>`); return; }
    if (inbox.messages?.length) { R.messages.push(...inbox.messages); R.after = inbox.messages[inbox.messages.length - 1].id; }
    let cands = null;
    if (!inbox.group) {
      if (R.view === 'group') { R.messages = []; R.after = 0; }
      cands = await R.api.candidates(R.rec.req);
      if (!R) return;
    }
    await loadPrices();
    if (!R) return;
    // re-draw only when something changed, so scrolling and typing aren't interrupted
    const sig = JSON.stringify([inbox.incoming, inbox.outgoing, inbox.group, cands, R.messages.length, R.prices?.rain, R.prices?.stats]);
    const same = quiet && sig === R.sig && $('#ride.show');
    R.sig = sig; R.inbox = inbox; R.cands = cands;
    if (!same) { if (inbox.group) renderGroup(inbox); else renderList(inbox, cands); }
    markSeen(inbox, R.cands);
    startPoll(inbox.group ? 3000 : 6000);
  } catch (e) {
    console.error(e);
    if (!quiet) show(`${head('Share a cab')}${err(e)}<button class="btn-secondary" data-ride="retry">Try again</button>`);
  }
}
function startPoll(ms) { stopPoll(); R.timer = setTimeout(() => { if (R && document.visibilityState === 'visible' && !R.booking && !R.reporting) refresh(true); else if (R) startPoll(ms); }, ms); }
function stopPoll() { if (R?.timer) clearTimeout(R.timer); }

function markSeen(inbox, cands) {
  if (!R?.rec) return;
  R.rec.seen = { cands: cands?.length || 0, inc: inbox.incoming?.length || 0, group: inbox.group?.id || null, n: inbox.group?.members.length || 0, msg: R.after };
  saveRide(R.trip.id, R.rec);
}

function personCard(x, mode) {
  const chips = [
    x.same_flight ? `<span class="rd-chip ok">${icon('plane', 13)} Same flight</span>` : `<span class="rd-chip">${icon('plane', 13)} ${esc(x.flight_label || 'Another flight')}</span>`,
    x.verified ? `<span class="rd-chip ok">${icon('check', 13)} Verified boarding pass</span>` : '',
    x.age_band ? `<span class="rd-chip">Age ${esc(x.age_band.replace('-', '–'))}</span>` : '',
    x.checked_bag ? '<span class="rd-chip">Checked bag</span>' : '<span class="rd-chip">Cabin bag only</span>',
    x.people > 1 ? `<span class="rd-chip">${x.people} people</span>` : '',
    x.group_size ? `<span class="rd-chip">Already ${x.group_size} in this cab</span>` : '',
    x.women_only ? '<span class="rd-chip">Women only</span>' : '',
  ].filter(Boolean).join('');
  let act;
  if (mode === 'incoming') act = `<div class="rd-acts"><button class="btn-primary" data-ride="accept" data-i="${esc(x.interest)}">Share the cab</button><button class="btn-secondary" data-ride="decline" data-i="${esc(x.interest)}">No thanks</button></div>`;
  else if (x.asked_me) act = `<div class="rd-acts"><button class="btn-primary" data-ride="accept" data-i="${esc(x.asked_me)}">They asked you · Share the cab</button></div>`;
  else if (x.asked) act = `<div class="rd-acts"><span class="rd-wait">${icon('check', 15)} Asked · waiting for them to say yes</span></div>`;
  else act = `<div class="rd-acts"><button class="btn-primary" data-ride="ask" data-r="${esc(x.req)}">Ask to share</button></div>`;
  const wait = x.wait_min >= 5 ? ` · about ${x.wait_min} min apart at the exit` : '';
  return `<div class="rd-card ${mode === 'incoming' ? 'hot' : ''}">
    <div class="rd-card-top"><span class="rd-avatar">${icon('car', 18)}</span><div><b>Heading ${esc(x.direction_word)}, ${esc(x.heading)}</b><small>${x.my_extra_min > 1 ? `+${x.my_extra_min} min for you` : 'No detour for you'}${wait}</small></div></div>
    <div class="rd-save"><b>Save ~${savePct(x.my_share, x.my_solo)}%</b><span>about ${rng(x.my_share)} instead of ${rng(x.my_solo)}</span></div>
    <div class="rd-chips">${chips}</div>
    ${act}
    <button class="rd-flag" data-ride="block" data-r="${esc(x.req)}" aria-label="Hide or report">${icon('close', 14)} Hide</button>
  </div>`;
}

function renderList(inbox, cands) {
  const f = R.rec.form, t = R.trip;
  const incomingIds = new Set(inbox.incoming.map((x) => x.req));
  const rest = cands.filter((x) => !incomingIds.has(x.req));
  const when = f.time ? `${f.direction === 'from' ? 'lands' : 'departs'} ${f.time}` : '';
  const keep = R.view === 'list' && !!$('#ride.show .rd-list');
  R.view = 'list';
  show(`${head(f.direction === 'from' ? `Share a cab from ${f.airport}` : `Share a cab to ${f.airport}`, [f.area, when, f.terminal && Object.keys(CITIES[f.airport].terminals).length > 1 ? f.terminal : ''].filter(Boolean).join(' · '))}
    ${demoNote()}
    <div class="rd-list">
      ${inbox.incoming.length ? `<h4>${icon('car', 15)} Asked to share with you</h4>${inbox.incoming.map((x) => personCard(x, 'incoming')).join('')}` : ''}
      ${rest.length || inbox.incoming.length ? priceNote() : ''}
      ${rest.length ? `<h4>People you could share with</h4>${rest.map((x) => personCard(x)).join('')}`
        : !inbox.incoming.length ? `<div class="rd-empty">${icon('car', 28)}<b>No one yet</b>
          <p>${f.direction === 'from' ? `We look at people on ${esc(t.carrier && t.flight ? `${t.carrier} ${t.flight}` : 'your flight')} and flights landing within 40 minutes.` : 'We look at flights leaving within 45 minutes of yours.'}
          ${R.api.demo ? '' : ' Keep the app open after landing: when your phone has signal again, we check and tell you.'}</p></div>` : ''}
      <div id="rd-err"></div>
      <div class="rd-foot">
        <button class="btn-secondary" data-ride="edit">${icon('pin', 15)} Change details</button>
        <button class="btn-secondary danger" data-ride="stop">Stop looking</button>
      </div>
      <div class="note tiny">Names and areas stay hidden until you both say yes.</div>
    </div>`, keep);
}

function renderGroup(inbox) {
  const g = inbox.group, me = g.members.find((m) => m.me), others = g.members.filter((m) => !m.me);
  const dir = R.rec.form.direction;
  const byId = Object.fromEntries(g.members.map((m) => [m.req, m]));
  const stops = (g.order || []).map((id) => byId[id]).filter(Boolean);
  const routeLine = dir === 'from'
    ? [`${R.rec.form.airport}`, ...stops.map((m) => `${m.area} (${m.me ? 'you' : m.first_name})`)]
    : [...stops.map((m) => `${m.area} (${m.me ? 'you' : m.first_name})`), `${R.rec.form.airport}`];
  const booker = g.booker ? byId[g.booker] : null;
  const firstStop = stops[0];
  const uber = firstStop ? `https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[latitude]=${firstStop.lat}&dropoff[longitude]=${firstStop.lon}&dropoff[nickname]=${encodeURIComponent(firstStop.area)}` : '';
  let fare;
  if (!booker) {
    fare = `<div class="rd-fare"><div><span>You save</span><b class="ok">~${savePct(me.share, me.solo_fare)}%</b></div><div><span>Your share</span><b class="acc">${rng(me.share)}</b></div><div><span>Alone</span><b>${rng(me.solo_fare)}</b></div></div>
      ${priceNote()}
      <div class="note tiny">Estimated total ${rng(g.shared_fare)}. Shares follow what each of you would pay alone, so everyone saves. Once someone books, the split uses the real fare.</div>
      ${R.booking ? bookForm() : `<div class="rd-acts">
        <button class="btn-primary" data-ride="book">${icon('check', 16)} I booked the cab</button>
        ${uber && dir === 'from' ? `<a class="btn-secondary" href="${uber}" target="_blank" rel="noopener">Open Uber</a>` : ''}
      </div>`}
      ${R.api.demo ? '<button class="link" data-ride="demo-other-booked">Demo: let the other person book</button>' : ''}`;
  } else if (booker.me) {
    fare = `<div class="rd-fare"><div><span>You booked</span><b>${rupees(g.fare_total)}</b></div><div><span>Your share</span><b class="acc">${rupees(me.share)}</b></div></div>
      <div class="rd-owed">${others.map((m) => `<div>${esc(m.first_name)} pays you <b>${rupees(m.share)}</b></div>`).join('')}</div>
      <div class="note tiny">They see a “Pay with UPI” button for your UPI ID.</div>`;
  } else {
    const link = upiLink({ vpa: g.vpa, name: booker.first_name, amount: me.share, note: `Cab share ${R.rec.form.airport}` });
    fare = `<div class="rd-fare"><div><span>${esc(booker.first_name)} booked</span><b>${rupees(g.fare_total)}</b></div><div><span>Your share</span><b class="acc">${rupees(me.share)}</b></div></div>
      <div class="rd-acts"><a class="btn-primary" href="${esc(link)}">Pay ${rupees(me.share)} with UPI</a><button class="btn-secondary" data-ride="copy" data-v="${esc(g.vpa)}">Copy UPI ID</button></div>
      <div class="note tiny">Pay after the ride. If the button doesn't open your UPI app, copy the ID: ${esc(g.vpa)}</div>`;
  }
  const msgs = R.messages.map((m) => {
    if (!m.from) return `<div class="rd-sys">${esc(m.body)}</div>`;
    const who = byId[m.from];
    return `<div class="rd-msg ${m.mine ? 'mine' : ''}">${m.mine ? '' : `<span>${esc(who?.first_name || 'Co-passenger')}</span>`}${esc(m.body)}</div>`;
  }).join('');
  const prevDraft = $('#rd-msg')?.value || '';
  const hadFocus = document.activeElement?.id === 'rd-msg';
  const keep = R.view === 'group' && !!$('#ride.show .rd-group');
  const chatAtEnd = (() => { const l = $('#rd-chat-log'); return !l || l.scrollHeight - l.scrollTop - l.clientHeight < 40; })();
  R.view = 'group';
  show(`${head('You are sharing a cab', `${g.members.length} people · ${g.total_km} km`)}
    ${demoNote()}
    <div class="rd-group">
      <div class="rd-people">${g.members.map((m) => `<div class="rd-person ${m.me ? 'me' : ''}">
        <span class="rd-avatar">${esc((m.first_name || '?')[0].toUpperCase())}</span>
        <div><b>${m.me ? 'You' : esc(m.first_name)}</b><small>${esc(m.area)}${m.age_band ? ` · ${esc(m.age_band.replace('-', '–'))}` : ''}${m.people > 1 ? ` · ${m.people} people` : ''}${m.seat_row ? ` · row ${esc(m.seat_row)}` : ''}${m.checked_bag ? ' · checked bag' : ''}</small>
        <span class="rd-badges">${m.same_flight ? `<i>${icon('plane', 12)} same flight</i>` : m.flight_label ? `<i>${esc(m.flight_label)}</i>` : ''}${m.verified ? `<i class="ok">${icon('check', 12)} verified pass</i>` : ''}</span></div>
        ${m.me ? '' : `<button class="rd-flag" data-ride="report" data-r="${esc(m.req)}" data-n="${esc(m.first_name)}" aria-label="Report or block ${esc(m.first_name)}">${icon('close', 14)}</button>`}
      </div>`).join('')}</div>
      ${R.reporting ? reportForm() : ''}
      <div class="rd-meet">${icon('pin', 18)}<div><b>${dir === 'from' ? 'Meet at' : 'Pickup order'}</b><small>${dir === 'from' ? esc(g.meet || 'Arrivals exit') + '. Agree a gate or pillar number below.' : 'Agree the pickup spots below.'}</small></div></div>
      <div class="rd-route">${routeLine.map((s, i) => `<span>${esc(s)}</span>${i < routeLine.length - 1 ? icon('right', 14) : ''}`).join('')}</div>
      ${g.big_bags > RULES.bigBagsSedan ? `<div class="note warn">${g.big_bags} big bags between you: book an SUV so everything fits.</div>` : ''}
      ${fare}
      <h4>Chat</h4>
      ${(inbox.request?.flagged || 0) >= 5 ? `<div class="note warn">Your messages in this cab are stopped because of repeated language warnings.</div>`
        : (inbox.request?.flagged || 0) >= 3 ? `<div class="note warn">${inbox.request.flagged} of your messages had words hidden. After 5, you can't send more in this cab.</div>` : ''}
      <div class="rd-chat" id="rd-chat-log">${msgs || '<div class="rd-sys">Say hi and agree where to meet.</div>'}</div>
      <form id="rd-chat" class="rd-send"><input id="rd-msg" maxlength="500" placeholder="Message" autocomplete="off"><button class="btn-primary" type="submit" aria-label="Send">${icon('right', 18)}</button></form>
      <div class="rd-quick">${(dir === 'from' ? ['At the belt, 10 min', 'Outside the exit now', 'Which pillar?', 'Booking the cab now'] : ['Leaving in 10 min', 'Ready, coming down', 'Running 5 min late']).map((q) => `<button type="button" data-ride="quick" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <div id="rd-err"></div>
      <div class="rd-foot">
        <button class="btn-secondary" data-ride="share">${icon('share', 15)} Share trip with family</button>
        ${g.members.length < 3 && g.members.reduce((s, m) => s + m.people, 0) < 4 ? `<button class="btn-secondary" data-ride="find3">${icon('search', 15)} Add one more person</button>` : ''}
        <button class="btn-secondary danger" data-ride="leave">Leave this cab</button>
      </div>
      <div class="note tiny">Safety: meet inside the airport, check the cab number before getting in, and share your trip with someone.</div>
    </div>`, keep);
  const log = $('#rd-chat-log'); if (log && chatAtEnd) log.scrollTop = log.scrollHeight;
  if (prevDraft) $('#rd-msg').value = prevDraft;
  if (hadFocus) $('#rd-msg')?.focus();
}

function bookForm() {
  return `<form id="rd-book" class="rd-bookf">
    <div class="rd-row"><div><label class="rd-l" for="rd-total">Total fare (₹)</label><input id="rd-total" type="number" inputmode="numeric" min="50" max="20000" value="${R.inbox?.group?.shared_fare ? midFare(R.inbox.group.shared_fare) : ''}"></div>
    <div><label class="rd-l" for="rd-vpa">Your UPI ID</label><input id="rd-vpa" placeholder="name@bank" value="${esc(prefs().vpa || '')}" autocapitalize="none"></div></div>
    <div class="note tiny">Enter what the app actually charged. It also helps everyone's estimates get more accurate (saved without names).</div>
    <div class="rd-acts"><button class="btn-primary" type="submit">Share the split</button><button type="button" class="btn-secondary" data-ride="book-cancel">Cancel</button></div>
    <div id="rd-err"></div></form>`;
}

function reportForm() {
  const r = R.reporting;
  return `<div class="rd-report"><b>Report or block ${esc(r.name)}</b>
    <p>Blocking leaves this cab and they won't be matched with you again.</p>
    ${['Made me uncomfortable', 'Did not show up', 'Spam or scam', 'Something else'].map((x) => `<button class="btn-secondary" data-ride="report-go" data-reason="${esc(x)}">${esc(x)}</button>`).join('')}
    <button class="btn-secondary" data-ride="report-go" data-reason="">Just block, no report</button>
    <button class="link" data-ride="report-cancel">Cancel</button></div>`;
}

// ---------- clicks ----------
async function onClick(e) {
  const ov = $('#ride');
  if (e.target === ov) return close();
  const sb = e.target.closest('.rd-seg button');
  if (sb && R?.form) {
    const field = sb.parentElement.dataset.field, v = sb.dataset.v;
    R.form[field] = v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? +v : v;
    sb.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === sb));
    if (field === 'gender') {
      const wo = $('#rd-wo'); wo.disabled = v !== 'f'; if (v !== 'f') wo.checked = false;
      wo.closest('.rd-check').classList.toggle('off', v !== 'f');
    }
    return;
  }
  const b = e.target.closest('[data-ride]'); if (!b || b.disabled) return;
  const a = b.dataset.ride;
  const errBox = () => $('#rd-err');
  try {
    if (a === 'close') close();
    else if (a === 'dir') { R.rec = null; setup(b.dataset.d); }
    else if (a === 'area') {
      const it = R.areaList[+b.dataset.i];
      R.form.area = it.name; R.place = it.p;
      $('#rd-q').value = it.name; $('#rd-dd').innerHTML = '';
    } else if (a === 'osm') {
      b.disabled = true; b.textContent = 'Searching…';
      try { renderAreaList(await searchOSM(R.form.airport, $('#rd-q').value), false); } catch (er) { errBox().innerHTML = err(er); b.disabled = false; }
    } else if (a === 'forget') {
      if (!window.confirm('Delete everything ride share has stored about you on the server?')) return;
      await live.forgetMe();
      localStorage.removeItem('fw-rides'); localStorage.removeItem('fw-ride-token');
      close();
    } else if (a === 'ask') {
      b.disabled = true; b.textContent = 'Asking…';
      const r = await R.api.ask(R.rec.req, b.dataset.r);
      if (r.group) R.messages = []; await refresh(true);
    } else if (a === 'accept' || a === 'decline') {
      b.disabled = true;
      const r = await R.api.respond(b.dataset.i, a === 'accept');
      if (r.group) { R.messages = []; R.after = 0; }
      await refresh(true);
    } else if (a === 'block') {
      if (!window.confirm('Hide this person? They will not be matched with you again.')) return;
      await R.api.block(R.rec.req, b.dataset.r); await refresh(true);
    } else if (a === 'edit') { setup(R.rec.form.direction); }
    else if (a === 'stop') {
      if (!window.confirm('Stop looking for a cab share on this flight?')) return;
      await R.api.cancel(R.rec.req); saveRide(R.trip.id, null); close();
    } else if (a === 'restart' || a === 'retry') { if (a === 'restart') setup(); else refresh(); }
    else if (a === 'book') { R.booking = true; renderGroup(R.inbox); $('#rd-total')?.focus(); }
    else if (a === 'book-cancel') { R.booking = false; renderGroup(R.inbox); }
    else if (a === 'demo-other-booked') { await demo.otherBooked(); await refresh(true); }
    else if (a === 'msg-edit') { errBox().innerHTML = ''; R.confirmMasked = null; $('#rd-msg')?.focus(); }
    else if (a === 'msg-send') { errBox().innerHTML = ''; onSubmit($('#rd-chat')); }
    else if (a === 'copy') { await navigator.clipboard?.writeText(b.dataset.v); b.textContent = 'Copied'; }
    else if (a === 'quick') { await R.api.send(R.rec.req, b.dataset.q); await refresh(true); }
    else if (a === 'report') { R.reporting = { req: b.dataset.r, name: b.dataset.n }; renderGroup(R.inbox); }
    else if (a === 'report-cancel') { R.reporting = null; renderGroup(R.inbox); }
    else if (a === 'report-go') {
      await R.api.block(R.rec.req, R.reporting.req, b.dataset.reason || null, null);
      R.reporting = null; R.messages = []; R.after = 0; await refresh(true);
    } else if (a === 'leave') {
      if (!window.confirm('Leave this cab? The others will be told, and you go back to looking.')) return;
      await R.api.leave(R.inbox.group.id); R.messages = []; R.after = 0; R.booking = false; await refresh(true);
    } else if (a === 'find3') {
      const cands = await R.api.candidates(R.rec.req);
      const box = errBox();
      box.innerHTML = cands.length ? `<div class="rd-list">${cands.map((x) => personCard(x)).join('')}</div>` : '<div class="note">No one else fits this cab right now.</div>';
    } else if (a === 'share') shareTrip();
  } catch (er) {
    console.error(er);
    const box = errBox(); if (box) box.innerHTML = err(er); else alert(er.message);
    b.disabled = false;
  }
}

async function shareTrip() {
  const g = R.inbox.group, me = g.members.find((m) => m.me), others = g.members.filter((m) => !m.me);
  const t = R.trip;
  const text = `I'm sharing a cab ${R.rec.form.direction === 'from' ? `from ${R.rec.form.airport} airport to ${me.area}` : `from ${me.area} to ${R.rec.form.airport} airport`} with ${others.map((m) => `${m.first_name} (${m.area}${m.same_flight ? ', same flight' : ''})`).join(' and ')}. Flight ${t.carrier && t.flight ? `${t.carrier} ${t.flight}` : `${t.from.code}→${t.to.code}`}${R.rec.form.time ? `, ${R.rec.form.direction === 'from' ? 'landing' : 'departing'} ${R.rec.form.time}` : ''}. I'll message you when I'm home.`;
  try { if (navigator.share) await navigator.share({ title: 'My cab share', text }); else { await navigator.clipboard.writeText(text); alert('Copied. Paste it to your family.'); } } catch { /* cancelled */ }
}

// ---------- nudges: tell people when a match appears (after landing, when signal returns) ----------
let nudgeBusy = false;
export async function checkRideNudges() {
  if (nudgeBusy || !navigator.onLine || !liveAvailable()) return;
  nudgeBusy = true;
  try {
    const all = rides();
    for (const [tripId, rec] of Object.entries(all)) {
      if (rec.demo || !activeRec(rec)) { if (!activeRec(rec)) saveRide(tripId, null); continue; }
      if (R?.rec?.req === rec.req) continue;   // already open on screen
      const inbox = await live.inbox(rec.req, rec.seen?.msg || 0);
      if (inbox.ended) { saveRide(tripId, null); continue; }
      const cands = inbox.group ? [] : await live.candidates(rec.req);
      const s = rec.seen || {};
      let msg = null;
      if (inbox.group && (!s.group || inbox.group.members.length > (s.n || 0))) msg = ['Cab share confirmed', `${inbox.group.members.filter((m) => !m.me).map((m) => m.first_name).join(' and ')} will share your cab. Tap to chat and meet.`];
      else if (inbox.incoming.length > (s.inc || 0)) msg = ['Someone wants to share your cab', `${inbox.incoming[0].same_flight ? 'From your flight, h' : 'H'}eading ${inbox.incoming[0].direction_word}. You'd save about ${savePct(inbox.incoming[0].my_share, inbox.incoming[0].my_solo)}%.`];
      else if (cands.length > (s.cands || 0)) {
        const same = cands.filter((x) => x.same_flight).length;
        msg = [`${cands.length} ${cands.length === 1 ? 'person is' : 'people are'} heading your way`, `${same ? `${same} from your flight. ` : ''}Share a cab towards ${rec.form.area} and save about ${savePct(cands[0].my_share, cands[0].my_solo)}%.`];
      } else if (inbox.group && inbox.messages?.some((m) => !m.mine && m.from)) msg = ['New message about your cab', inbox.messages.filter((m) => !m.mine && m.from).pop().body];
      rec.seen = { cands: cands.length, inc: inbox.incoming.length, group: inbox.group?.id || null, n: inbox.group?.members.length || 0, msg: inbox.messages?.length ? inbox.messages[inbox.messages.length - 1].id : s.msg };
      saveRide(tripId, rec);
      if (msg) { banner(msg[0], msg[1], tripId); notify(msg[0], msg[1]); hooks.onChange?.(); }
    }
  } catch (e) { console.warn('ride nudge', e); }
  nudgeBusy = false;
}

function banner(title, sub, tripId, { demoTrip } = {}) {
  let el = $('#ride-nudge');
  if (!el) { el = document.createElement('button'); el.id = 'ride-nudge'; document.body.appendChild(el); }
  el.innerHTML = `<span class="rn-ico">${icon('car', 22)}</span><span><b>${esc(title)}</b><small>${esc(sub)}</small></span>`;
  el.onclick = () => {
    el.classList.remove('show');
    if (demoTrip) openRideDemo(demoTrip);
    else { const t = hooks.tripById?.(tripId); if (t) openRide(t); }
  };
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 12000);
}

async function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) reg.showNotification(title, { body, icon: '/icons/icon-192.png', tag: 'ride-share' });
    else new Notification(title, { body, icon: '/icons/icon-192.png' });
  } catch { /* not supported */ }
}

// Demo nudge at the end of a preview flight.
export function rideTourNudge(trip) {
  if (!trip?.to || !CITIES[trip.to.code]) return;
  banner('2 people from your flight are heading your way', `Share a cab from ${trip.to.code} and split the fare. Tap to see how it works (demo).`, null,
    { demoTrip: { ...trip, carrier: trip.carrier || '6E', flight: trip.flight || '2134', seat: trip.seat || '14A', date: new Date(), id: 'demo' } });
}
