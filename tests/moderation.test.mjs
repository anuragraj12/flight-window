import assert from 'node:assert/strict';
import { maskText } from '../src/rides/moderation.js';
const m = (s) => maskText(s).text;
const ok = (s) => assert.equal(maskText(s).flagged, false, `should allow: ${s}`);
const bad = (s) => assert.equal(maskText(s).flagged, true, `should hide: ${s}`);
// everyday messages stay as they are
['Hi! I am at belt 4', 'Thanks, see you at the exit', 'Sorry, running 5 min late', 'Would love to share, thanks dear',
 'Lovely, great, happy to share', 'Which pillar?', 'I have a baby with me, is that ok?', 'Gandhi Nagar is on the way',
 'Let us execute the plan', 'Classic traffic on Hebbal flyover', 'Booking the cab now', 'My bag is the blue one',
 'The diesel cab is here'].forEach(ok);
// hidden
['what the fuck', 'F U C K'.replace(/ /g, ''), 'fuuuuck this', 'sh1t', 'you bitch', 'chutiya hai kya', 'bc late ho gaya',
 'teri maa ki', 'love you', 'you are so cute', 'hey baby', 'send pics', 'miss you already', 'I hate you', 'kiss ❤️', '😘',
 'bhenchod', 'b!tch', 'are you single?', 'चूतिया'].forEach(bad);
assert.equal(m('Hi jaan, you are so beautiful 😍'), 'Hi **, you are so ** **');
assert.equal(m('wtf is this'), '** is this');
console.log('all moderation tests passed');
