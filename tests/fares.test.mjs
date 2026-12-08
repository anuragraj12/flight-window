import assert from 'node:assert/strict';
import { demandBand, fareRange, savePct } from '../src/rides/match.js';
assert.equal(demandBand('2026-12-08T09:30:00+05:30'), 'peak');      // Tue morning
assert.equal(demandBand('2026-12-08T14:00:00+05:30'), 'normal');
assert.equal(demandBand('2026-12-08T23:45:00+05:30'), 'night');
assert.equal(demandBand('2026-12-12T19:00:00+05:30'), 'peak');      // Sat evening
assert.equal(demandBand('2026-12-12T09:30:00+05:30'), 'normal');    // Sat morning
const [lo, hi] = fareRange(1000, 'peak'); assert.deepEqual([lo, hi], [1100, 1600]);
const [l2, h2] = fareRange(1000, 'peak', { peak: { n: 8, lo: 1.12, hi: 1.17, factor: 1.14 } }); assert.ok(l2 >= 1000 && h2 <= 1300 && h2 - l2 >= 140, [l2, h2]);
const [l3, h3] = fareRange(1000, 'normal', null, true); assert.ok(h3 > 1300 && l3 > 900);
assert.equal(savePct(546, 1027), 47);
console.log('all fare tests passed');
