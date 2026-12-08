import assert from 'node:assert/strict';
import { CITIES } from '../src/rides/cities.js';
import { candidates, pairOk, canJoin, routeFor, upiLink, validVPA, readyAt } from '../src/rides/match.js';
const c = CITIES.BLR, ap = c.ap, f = c.fare, A = c.areas;
const t0 = Date.parse('2026-12-08T14:00:00+05:30');
const mk = (id, area, o = {}) => ({ id, direction: 'from', airport: 'BLR', flightKey: '6E2134', time: t0, seat: '14A', checkedBag: false, waitMin: 20, p: A[area], people: 1, ...o });
const me = mk('me', 'Whitefield');
// near and same direction → match
assert.ok(pairOk(ap, me, mk('b', 'Kadugodi'), f), 'Whitefield + Kadugodi');
assert.ok(pairOk(ap, me, mk('b', 'Brookefield'), f), 'Whitefield + Brookefield');
// opposite side of the city → no match
assert.equal(pairOk(ap, me, mk('b', 'Kengeri'), f), null, 'Whitefield + Kengeri');
assert.equal(pairOk(ap, me, mk('b', 'Rajajinagar'), f), null, 'Whitefield + Rajajinagar');
// checked bag 25 min later than a cabin-only person willing to wait 10 → no
assert.equal(pairOk(ap, mk('a', 'Whitefield', { waitMin: 10 }), mk('b', 'Kadugodi', { checkedBag: true }), f), null);
assert.ok(pairOk(ap, mk('a', 'Whitefield', { waitMin: 30 }), mk('b', 'Kadugodi', { checkedBag: true }), f));
// other flight 30 min later: in window only if waits allow
assert.ok(pairOk(ap, mk('a', 'Whitefield', { waitMin: 30 }), mk('b', 'Kadugodi', { flightKey: 'AI505', time: t0 + 25 * 60000 }), f));
assert.equal(pairOk(ap, me, mk('b', 'Kadugodi', { flightKey: 'AI505', time: t0 + 60 * 60000 }), f), null);
// women-only
assert.equal(pairOk(ap, mk('a', 'Whitefield', { womenOnly: true, gender: 'f' }), mk('b', 'Kadugodi', { gender: 'm' }), f), null);
assert.ok(pairOk(ap, mk('a', 'Whitefield', { womenOnly: true, gender: 'f' }), mk('b', 'Kadugodi', { gender: 'f' }), f));
// capacity
assert.equal(pairOk(ap, mk('a', 'Whitefield', { people: 3 }), mk('b', 'Kadugodi', { people: 2 }), f), null);
// group of three
const g = [me, mk('b', 'Kadugodi')];
assert.ok(canJoin(ap, g, mk('c', 'Hoodi'), f), 'Hoodi joins');
assert.equal(canJoin(ap, g, mk('c', 'Jayanagar'), f), null);
// fare split: everyone saves, shares add up
const r = routeFor(ap, [me, mk('b', 'Kadugodi'), mk('c', 'Hoodi')], f);
const sum = r.members.reduce((s, m) => s + m.share, 0);
assert.ok(Math.abs(sum - r.sharedFare) <= 2, 'shares add up');
r.members.forEach((m) => assert.ok(m.saving > 0, `${m.id} saves`));
console.log('3-way', r.sharedFare, r.members.map((m) => [m.id, m.soloFare, m.share]));
// candidates order: same flight first
const list = candidates(ap, mk('a', 'Whitefield', { waitMin: 30 }), [mk('x', 'Brookefield', { flightKey: 'AI1', time: t0 + 10 * 60000 }), mk('y', 'Kadugodi')], f);
assert.equal(list[0].other.id, 'y');
// row → ready time
assert.equal(readyAt(mk('a', 'Whitefield', { seat: '3C' })) - t0 / 60000, 5);
// to-airport
assert.ok(pairOk(ap, mk('a', 'Whitefield', { direction: 'to' }), mk('b', 'Kadugodi', { direction: 'to', time: t0 + 30 * 60000, flightKey: 'X' }), f));
assert.ok(upiLink({ vpa: 'rahul@okicici', name: 'Rahul', amount: 512.4 }).includes('am=512'));
assert.ok(validVPA('rahul.k@okhdfcbank')); assert.ok(!validVPA('9876543210'));
// sanity: every area in every city is within 70 km of its airport
for (const [code, cc] of Object.entries(CITIES)) for (const [n, p] of Object.entries(cc.areas)) {
  const d = Math.hypot((p[0] - cc.ap[0]) * 100 * Math.cos(cc.ap[1] * Math.PI / 180), (p[1] - cc.ap[1]) * 111);
  assert.ok(d < 70, `${code} ${n} ${d}`);
}
console.log('all ride tests passed');
