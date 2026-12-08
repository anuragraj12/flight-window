import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTicketText, estimateMinutes, addMinutes, minutesBetween } from '../src/ticketText.js';
const airports = JSON.parse(readFileSync(new URL('../public/data/airports.json', import.meta.url)));
const airlines = JSON.parse(readFileSync(new URL('../public/data/airlines.json', import.meta.url)));
const P = (t) => parseTicketText(t, airports, airlines);
const ymd = (d) => d && `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

// IndiGo-style e-ticket text
let r = P(`IndiGo  Booking Date: 21 Nov 2026  PNR: K7XQ2M
Passenger Name  Mr Anurag Raj  Adult
Flight 6E 2134   Delhi (DEL) T1 → Bengaluru (BLR) T1
Tue, 08 Dec 2026  Departure 14:10  Arrival 16:55  Seat 14A`);
assert.equal(r.from, 'DEL'); assert.equal(r.to, 'BLR'); assert.equal(r.carrier, '6E'); assert.equal(r.flight, '2134');
assert.equal(ymd(r.date), '2026-12-8', 'skips booking date'); assert.equal(r.dep, '14:10'); assert.equal(r.arr, '16:55');
assert.equal(r.seat, '14A'); assert.equal(r.pnr, 'K7XQ2M'); assert.equal(r.firstName, 'Anurag');

// Boarding pass photo text (labels and values on separate lines, as text from a photo comes out)
r = P(`BOARDING PASS
RAJ/ANURAG MR
FROM            TO
DEL             BLR
NEW DELHI       BENGALURU
FLIGHT   DATE    BOARDING   DEPARTURE   SEAT
6E 2134  08DEC   13:25      14:10       14A
GATE 42  ZONE 2  SEQ 087  PNR K7XQ2M`);
assert.equal(r.from, 'DEL'); assert.equal(r.to, 'BLR'); assert.equal(r.firstName, 'Anurag');
assert.equal(r.dep, '14:10', 'boarding time is skipped'); assert.equal(r.seat, '14A'); assert.equal(r.pnr, 'K7XQ2M');
assert.equal(r.date.getDate(), 8); assert.equal(r.date.getMonth(), 11);

// Air India style with city names only and 12-hour times
r = P(`Air India  Booking Reference: ZQ4RTA
Mumbai to Chennai   AI 571   Dec 9, 2026
Departs 6:45 PM   Arrives 8:40 PM   Ms. Priya Sharma`);
assert.equal(r.from, 'BOM'); assert.equal(r.to, 'MAA'); assert.equal(r.carrier, 'AI'); assert.equal(r.flight, '571');
assert.equal(r.dep, '18:45'); assert.equal(r.arr, '20:40'); assert.equal(r.firstName, 'Priya'); assert.equal(r.pnr, 'ZQ4RTA');

// Connecting itinerary → two legs
r = P(`Itinerary  GOP → DEL  6E 6172  09:05  11:00   DEL → BLR  6E 2134  14:10  16:55  Date 12/12/2026`);
assert.equal(r.legs.length, 2); assert.deepEqual(r.legs[1], { carrier: '6E', flight: '2134', from: 'DEL', to: 'BLR' });
assert.equal(ymd(r.date), '2026-12-12');

// real text read from a dark-mode screenshot
r = P('Air India\n\nBooking Reference: ZQ4RTA\n\nMs. Priya Sharma\n\nMumbai (BOM) — Chennai (MAA)\nAl 571 - Wed, 09 Dec 2026\n\nDeparts 18:45\n\nArrives 20:40\n\nSeat 21C\n');
assert.equal(r.carrier, 'AI'); assert.equal(r.flight, '571'); assert.equal(r.dep, '18:45'); assert.equal(r.arr, '20:40');
assert.equal(r.from, 'BOM'); assert.equal(r.to, 'MAA'); assert.equal(r.seat, '21C'); assert.equal(r.firstName, 'Priya');

// estimates
assert.equal(estimateMinutes(1700), 155);
assert.equal(addMinutes('22:50', 155), '01:25');
assert.equal(minutesBetween('22:50', '01:25'), 155);
console.log('all ticket text tests passed');
