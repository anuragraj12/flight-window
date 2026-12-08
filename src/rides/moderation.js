// Cab-chat filter: words and phrases that are offensive, sexual, flirty/affectionate or heavily emotional
// are hidden as ** (the server applies exactly the same patterns, so it can't be bypassed).
// Everyday polite words stay: thanks, sorry, nice, great, happy, dear, "would love to", etc.
// Edit the lists here, then run `node supabase/seed_words.mjs` to update the database copy.

export const WORDS = {
  abuse: [
    'fuck', 'fucking', 'fucker', 'fucked', 'fuk', 'fck', 'motherfucker', 'shit', 'shitty', 'bullshit', 'bitch', 'bitches',
    'bastard', 'asshole', 'arsehole', 'dick', 'dickhead', 'cunt', 'slut', 'whore', 'pussy', 'cock', 'wanker', 'retard',
    'idiot', 'moron', 'scum', 'stfu', 'wtf', 'screw you', 'piss off', 'go to hell', 'shut up',
    'nigger', 'nigga', 'faggot', 'fag', 'chakka',
    // Hindi / Hinglish
    'chutiya', 'chutiye', 'chutia', 'chut', 'madarchod', 'maderchod', 'madarchood', 'behenchod', 'bhenchod', 'benchod', 'bhenchodd',
    'mc', 'bc', 'bsdk', 'mkc', 'bhosdi', 'bhosdike', 'bhosadike', 'bhosda', 'bhosdiwale', 'gaand', 'gandu', 'gand', 'lund', 'lauda',
    'lavda', 'lowda', 'randi', 'harami', 'haramkhor', 'haramzada', 'haramzade', 'kamina', 'kamine', 'kaminey', 'kutta', 'kutte',
    'kutti', 'kuttiya', 'saale', 'saali', 'chodu', 'jhaant', 'jhatu', 'tatte', 'teri maa ki', 'teri behen ki', 'ullu ka pattha',
    'चूतिया', 'मादरचोद', 'भेनचोद', 'बहनचोद', 'भोसड़ी', 'रंडी', 'हरामी', 'कमीना', 'गांडू', 'लौड़ा',
  ],
  sexual: [
    'sex', 'sexy', 'nude', 'nudes', 'naked', 'horny', 'boobs', 'boob', 'tits', 'porn', 'send pics', 'send pic', 'hot girl',
    'hottie', 'one night', 'hook up', 'hookup', 'make out',
  ],
  affection: [
    'i love you', 'love you', 'luv you', 'love u', 'luv u', 'ily', 'my love', 'darling', 'sweetheart', 'sweetie', 'babe',
    'hey baby', 'hi baby', 'my baby', 'baby girl', 'honey bunny', 'hey honey', 'hi honey', 'jaan', 'jaanu', 'janu', 'shona',
    'sweetu', 'cutie', 'cutiepie', 'cute', 'beautiful', 'gorgeous', 'handsome', 'kiss', 'kisses', 'kissing', 'hug', 'hugs',
    'xoxo', 'miss you', 'i miss you', 'be mine', 'marry me', 'date me', 'go out with me', 'are you single', 'u single',
    'your number', 'ur number', 'whatsapp me', 'meet me alone',
  ],
  emotional: [
    'i need you', 'i am lonely', "i'm lonely", 'so lonely', 'lonely', 'heartbroken', 'i hate you', 'hate you', 'kill you',
    'i will kill', 'die', 'you are mine',
  ],
  emoji: ['❤', '😘', '😍', '💋', '🥰', '😚', '💕', '💖', '💗', '💓', '💞', '💘', '😻', '🍆', '🍑', '🖕', '💦', '😙', '💝', '♥'],
};

const LEET = { a: '[a@4]', e: '[e3]', i: '[i1!]', o: '[o0]', s: '[s$5]', t: '[t7]', l: '[l1]' };
const escapeRe = (c) => c.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

// One pattern per term, written so it means the same in JavaScript and in Postgres regular expressions.
export function termPattern(term) {
  return [...term.toLowerCase()].map((c) => {
    if (c === ' ') return '\\s+';
    if (c === "'") return "'?";
    const cls = LEET[c] || escapeRe(c);
    return /[a-z]/.test(c) ? `${cls}+` : cls;   // letters may repeat: "fuuuck"
  }).join('');
}

export function patterns() {
  const words = [...WORDS.abuse, ...WORDS.sexual, ...WORDS.affection, ...WORDS.emotional];
  return {
    words: [...new Set(words)].sort((a, b) => b.length - a.length).map(termPattern),
    emoji: WORDS.emoji.map(escapeRe),
  };
}

let wordRe = null, emojiRe = null;
function compile() {
  if (wordRe) return;
  const p = patterns();
  wordRe = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${p.words.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  emojiRe = new RegExp(`(?:${p.emoji.join('|')})\\uFE0F?`, 'gu');
}

// → { text, flagged }
export function maskText(input) {
  compile();
  const text = String(input).replace(wordRe, '**').replace(emojiRe, '**');
  return { text, flagged: text !== String(input) };
}
