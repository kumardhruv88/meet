/**
 * Per-room profanity filter (docs/09 §3): masks rather than blocks. Words are
 * matched whole after normalizing case, leetspeak and stretched letters
 * ("fuuuck", "sh1t", "b!tch"), so innocent words that merely contain a bad
 * one ("class", "assess", "Scunthorpe") are left alone.
 */

const ENGLISH = [
  'fuck',
  'fucker',
  'motherfucker',
  'shit',
  'bullshit',
  'bitch',
  'bastard',
  'asshole',
  'dick',
  'cunt',
  'whore',
  'slut',
  'pussy',
  'cock',
  'wanker',
  'twat',
  'retard',
  'faggot',
  'fag',
  'nigger',
  'nigga',
];

/** Romanized Hindi (Hinglish), with the spellings people actually use. */
const HINGLISH = [
  'chutiya',
  'chutiye',
  'chutia',
  'madarchod',
  'maderchod',
  'behenchod',
  'bhenchod',
  'behanchod',
  'bhosdike',
  'bhosdi',
  'bhosda',
  'gaandu',
  'gandu',
  'lund',
  'lauda',
  'loda',
  'randi',
  'harami',
  'haramkhor',
  'kamina',
  'kamine',
  'chod',
];

const DEVANAGARI = [
  'चूतिया',
  'चुतिया',
  'मादरचोद',
  'बहनचोद',
  'भेनचोद',
  'भोसड़ी',
  'भोसडीके',
  'भोसड़ीके',
  'गांडू',
  'गाँडू',
  'रंडी',
  'हरामी',
  'हरामखोर',
  'लौड़ा',
  'कमीना',
];

const LEET: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
  '|': 'i',
};

/** Each Latin letter may repeat ("fuuuck"); common endings are allowed. */
const stretch = (word: string) =>
  Array.from(word)
    .map((c) => `${c}+`)
    .join('');
const MATCH = new RegExp(
  `^(?:(?:${[...ENGLISH, ...HINGLISH].map(stretch).join('|')})(?:s|es|ed|er|ers|ing|in|y)?|${DEVANAGARI.join('|')})$`,
  'u',
);

/** Leading and trailing punctuation around a word stays as it is. */
const TOKEN = /^([^\p{L}\p{M}\p{N}@$]*)(.*?)([^\p{L}\p{M}\p{N}]*)$/su;

function normalize(core: string): string {
  return Array.from(core.toLowerCase())
    .map((c) => LEET[c] ?? c)
    .filter((c) => /[\p{L}\p{M}]/u.test(c))
    .join('');
}

/** True when the word (with any punctuation around it) is on the list. */
export function isProfane(word: string): boolean {
  const core = TOKEN.exec(word)?.[2] ?? word;
  const normalized = normalize(core);
  return normalized.length > 1 && MATCH.test(normalized);
}

/** Replaces each listed word with its first letter and asterisks. */
export function maskProfanity(text: string): string {
  return text.replace(/\S+/g, (token) => {
    const [, lead = '', core = '', trail = ''] = TOKEN.exec(token) ?? [];
    if (core === '' || !isProfane(core)) return token;
    const chars = Array.from(core);
    return `${lead}${chars[0] ?? ''}${'*'.repeat(chars.length - 1)}${trail}`;
  });
}
