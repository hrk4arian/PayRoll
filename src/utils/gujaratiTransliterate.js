/**
 * English (Roman) to Gujarati (\u0A80-\u0AFF) transliteration utility
 * tailored for Indian / Gujarati personal names, honorifics, and initials.
 */

const INITIAL_MAP = {
  a: 'એ',
  b: 'બી',
  c: 'સી',
  d: 'ડી',
  e: 'ઈ',
  f: 'એફ',
  g: 'જી',
  h: 'એચ',
  i: 'આઈ',
  j: 'જે',
  k: 'કે',
  l: 'એલ',
  m: 'એમ',
  n: 'એન',
  o: 'ઓ',
  p: 'પી',
  q: 'ક્યુ',
  r: 'આર',
  s: 'એસ',
  t: 'ટી',
  u: 'યુ',
  v: 'વી',
  w: 'ડબલ્યુ',
  x: 'એક્સ',
  y: 'વાય',
  z: 'ઝેડ',
};

const SUFFIX_HONORIFICS = [
  ['bhai', 'ભાઈ'],
  ['ben', 'બેન'],
  ['kumar', 'કુમાર'],
  ['kumari', 'કુમારી'],
  ['lal', 'લાલ'],
  ['chand', 'ચંદ'],
  ['chandra', 'ચંદ્ર'],
  ['das', 'દાસ'],
  ['sinh', 'સિંહ'],
  ['singh', 'સિંહ'],
  ['prasad', 'પ્રસાદ'],
  ['kant', 'કાંત'],
];

const COMMON_WORDS = {
  shri: 'શ્રી',
  shree: 'શ્રી',
  smt: 'શ્રીમતી',
  mr: 'શ્રી',
  mrs: 'શ્રીમતી',
  ms: 'કુ.',
  bhai: 'ભાઈ',
  ben: 'બેન',
  kumar: 'કુમાર',
  // Common Gujarati first names
  kiran: 'કિરણ',
  ramesh: 'રમેશ',
  mahesh: 'મહેશ',
  suresh: 'સુરેશ',
  dinesh: 'દિનેશ',
  paresh: 'પરેશ',
  naresh: 'નરેશ',
  umesh: 'ઉમેશ',
  haresh: 'હરેશ',
  mukesh: 'મુકેશ',
  rajesh: 'રાજેશ',
  hitesh: 'હિતેશ',
  jignesh: 'જિગ્નેશ',
  kalpesh: 'કલ્પેશ',
  nilesh: 'નિલેશ',
  kamlesh: 'કમલેશ',
  rakesh: 'રાકેશ',
  alpesh: 'અલ્પેશ',
  shailesh: 'શૈલેશ',
  mitesh: 'મિતેશ',
  yogesh: 'યોગેશ',
  bhavesh: 'ભવેશ',
  harish: 'હરીશ',
  manish: 'મનીષ',
  prakash: 'પ્રકાશ',
  aakash: 'આકાશ',
  akash: 'આકાશ',
  vikas: 'વિકાસ',
  vishal: 'વિશાલ',
  hardik: 'હાર્દિક',
  pratik: 'પ્રતીક',
  kartik: 'કાર્તિક',
  mahendra: 'મહેન્દ્ર',
  narendra: 'નરેન્દ્ર',
  jitendra: 'જિતેન્દ્ર',
  rajendra: 'રાજેન્દ્ર',
  devendra: 'દેવેન્દ્ર',
  hiren: 'હિરેન',
  viren: 'વિરેન',
  chirag: 'ચિરાગ',
  chetan: 'ચેતન',
  ketan: 'કેતન',
  tushar: 'તુષાર',
  krunal: 'કૃણાલ',
  kunal: 'કુણાલ',
  mayur: 'મયૂર',
  gaurav: 'ગૌરવ',
  saurabh: 'સૌરભ',
  darshan: 'દર્શન',
  pankaj: 'પંકજ',
  vijay: 'વિજય',
  sanjay: 'સંજય',
  ajay: 'અજય',
  jay: 'જય',
  dipak: 'દીપક',
  deepak: 'દીપક',
  ashok: 'અશોક',
  kishor: 'કિશોર',
  nitin: 'નિતિન',
  jatin: 'જતિન',
  sachin: 'સચિન',
  bharat: 'ભરત',
  kanti: 'કાંતિ',
  chhagan: 'છગન',
  magan: 'મગન',
  raman: 'રમણ',
  mohan: 'મોહન',
  sohan: 'સોહન',
  gopal: 'ગોપાલ',
  krishna: 'કૃષ્ણ',
  anand: 'આનંદ',
  rahul: 'રાહુલ',
  rohit: 'રોહિત',
  mohit: 'મોહિત',
  ankit: 'અંકિત',
  sumit: 'સુમિત',
  amit: 'અમિત',
  nikhil: 'નિખિલ',
  parth: 'પાર્થ',
  yash: 'યશ',
  harsh: 'હર્ષ',
  gita: 'ગીતા',
  geeta: 'ગીતા',
  sita: 'સીતા',
  seeta: 'સીતા',
  radha: 'રાધા',
  meena: 'મીના',
  mina: 'મીના',
  seema: 'સીમા',
  sima: 'સીમા',
  rekha: 'રેખા',
  sneha: 'સ્નેહા',
  neha: 'નેહા',
  pooja: 'પૂજા',
  puja: 'પૂજા',
  priya: 'પ્રિયા',
  anjali: 'અંજલિ',
  kavita: 'કવિતા',
  komal: 'કોમલ',
  bhavna: 'ભાવના',
  nisha: 'નિશા',
  rina: 'રીના',
  hina: 'હિના',
  usha: 'ઉષા',
  asha: 'આશા',
  lata: 'લતા',
  parul: 'પારુલ',
  pinal: 'પિનલ',
  jagruti: 'જાગૃતિ',
  kajal: 'કાજલ',
  payal: 'પાયલ',
  shital: 'શીતલ',
  krupa: 'કૃપા',
  nidhi: 'નિધિ',
  riddhi: 'રિદ્ધિ',
  siddhi: 'સિદ્ધિ',
  khushi: 'ખુશી',
  // Common Gujarati surnames
  patel: 'પટેલ',
  shah: 'શાહ',
  mehta: 'મેહતા',
  desai: 'દેસાઈ',
  joshi: 'જોશી',
  pandya: 'પંડ્યા',
  trivedi: 'ત્રિવેદી',
  bhatt: 'ભટ્ટ',
  dave: 'દવે',
  raval: 'રાવલ',
  vyas: 'વ્યાસ',
  parmar: 'પરમાર',
  solanki: 'સોલંકી',
  chauhan: 'ચૌહાણ',
  jadeja: 'જાડેજા',
  rathod: 'રાઠોડ',
  makwana: 'મકવાણા',
  gohil: 'ગોહિલ',
  chudasama: 'ચુડાસમા',
  vaghela: 'વાઘેલા',
  prajapati: 'પ્રજાપતિ',
  panchal: 'પંચાલ',
  suthar: 'સુથાર',
  luhar: 'લુહાર',
  kumbhar: 'કુંભાર',
  darji: 'દરજી',
  soni: 'સોની',
  thakkar: 'ઠક્કર',
  modi: 'મોદી',
  gandhi: 'ગાંધી',
  kothari: 'કોઠારી',
  zaveri: 'ઝવેરી',
  choksi: 'ચોક્સી',
  vora: 'વોરા',
  parekh: 'પારેખ',
  doshi: 'દોશી',
  sanghvi: 'સંઘવી',
  bhatia: 'ભાટિયા',
  kapadia: 'કાપડિયા',
  mistry: 'મિસ્ત્રી',
  mistri: 'મિસ્ત્રી',
  gajjar: 'ગજ્જર',
  kansara: 'કંસારા',
  ahir: 'આહીર',
  rabari: 'રબારી',
  bharwad: 'ભરવાડ',
  koli: 'કોળી',
  jadeja: 'જાડેજા',
  chavda: 'ચાવડા',
};

const CONSONANTS = [
  ['ksh', 'ક્ષ'],
  ['chh', 'છ'],
  ['shr', 'શ્ર'],
  ['tr', 'ત્ર'],
  ['gn', 'જ્ઞ'],
  ['gy', 'જ્ઞ'],
  ['kh', 'ખ'],
  ['gh', 'ઘ'],
  ['ch', 'ચ'],
  ['jh', 'ઝ'],
  ['th', 'થ'],
  ['dh', 'ધ'],
  ['ph', 'ફ'],
  ['bh', 'ભ'],
  ['sh', 'શ'],
  ['zh', 'ઝ'],
  ['k', 'ક'],
  ['q', 'ક'],
  ['g', 'ગ'],
  ['c', 'ચ'],
  ['j', 'જ'],
  ['z', 'ઝ'],
  ['t', 'ત'],
  ['d', 'દ'],
  ['n', 'ન'],
  ['p', 'પ'],
  ['f', 'ફ'],
  ['b', 'બ'],
  ['m', 'મ'],
  ['y', 'ય'],
  ['r', 'ર'],
  ['l', 'લ'],
  ['v', 'વ'],
  ['w', 'વ'],
  ['s', 'સ'],
  ['h', 'હ'],
  ['x', 'ક્ષ'],
];

const VOWELS = [
  ['aa', 'આ', 'ા'],
  ['ai', 'ઐ', 'ૈ'],
  ['au', 'ઔ', 'ૌ'],
  ['ou', 'ઔ', 'ૌ'],
  ['ee', 'ઈ', 'ી'],
  ['ii', 'ઈ', 'ી'],
  ['oo', 'ઊ', 'ૂ'],
  ['uu', 'ઊ', 'ૂ'],
  ['ri', 'ઋ', 'ૃ'],
  ['a', 'અ', ''],
  ['i', 'ઇ', 'િ'],
  ['u', 'ઉ', 'ુ'],
  ['e', 'એ', 'ે'],
  ['o', 'ઓ', 'ો'],
];

function matchFromList(str, idx, list) {
  for (const item of list) {
    const key = item[0];
    if (str.startsWith(key, idx)) {
      return item;
    }
  }
  return null;
}

function phoneticWordToGujarati(rawWord) {
  const s = rawWord.toLowerCase();
  if (!s) return '';

  let out = '';
  let i = 0;

  while (i < s.length) {
    const cMatch = matchFromList(s, i, CONSONANTS);
    if (cMatch) {
      const [cKey, cGuj] = cMatch;
      const nextIdx = i + cKey.length;

      // Handle nasal 'n'/'m' before another consonant -> anusvara 'ં' (if preceded by a syllable)
      if ((cKey === 'n' || cKey === 'm') && i > 0) {
        const afterNasal = matchFromList(s, nextIdx, CONSONANTS);
        if (afterNasal && afterNasal[0] !== 'y' && afterNasal[0] !== 'r' && afterNasal[0] !== 'l' && afterNasal[0] !== 'v' && afterNasal[0] !== 'h') {
          out += 'ં';
          i = nextIdx;
          continue;
        }
      }

      out += cGuj;
      i = nextIdx;

      const vMatch = matchFromList(s, i, VOWELS);
      if (vMatch) {
        const [vKey, , matra] = vMatch;
        out += matra;
        i += vKey.length;
      } else if (i < s.length) {
        const nextC = matchFromList(s, i, CONSONANTS);
        if (nextC) {
          // Only add halant if the consonant isn't a nasal about to become anusvara
          const isNasalAnusvara =
            (nextC[0] === 'n' || nextC[0] === 'm') &&
            i + nextC[0].length < s.length &&
            matchFromList(s, i + nextC[0].length, CONSONANTS);
          if (!isNasalAnusvara) {
            out += '્';
          }
        }
      }
      continue;
    }

    const vMatch = matchFromList(s, i, VOWELS);
    if (vMatch) {
      const [vKey, indep] = vMatch;
      out += indep;
      i += vKey.length;
      continue;
    }

    out += s[i];
    i += 1;
  }

  return out;
}

function transliterateWord(word, nextChar) {
  if (!word) return '';
  const lower = word.toLowerCase();

  // Single-letter initial (e.g. "D." or "K" followed by ".")
  if (lower.length === 1 && INITIAL_MAP[lower] && nextChar === '.') {
    return INITIAL_MAP[lower];
  }

  if (COMMON_WORDS[lower]) {
    return COMMON_WORDS[lower];
  }

  // Compound Gujarati names ending with common honorifics (e.g. "rameshbhai", "gitaben")
  for (const [suffix, gujSuffix] of SUFFIX_HONORIFICS) {
    if (lower.length > suffix.length + 1 && lower.endsWith(suffix)) {
      const prefix = lower.slice(0, -suffix.length);
      const gujPrefix = COMMON_WORDS[prefix] || phoneticWordToGujarati(prefix);
      return `${gujPrefix}${gujSuffix}`;
    }
  }

  return phoneticWordToGujarati(lower);
}

/**
 * Transliterates an English name string into Gujarati script while preserving
 * spaces, initials, and punctuation.
 */
export function transliterateToGujarati(input) {
  if (!input || typeof input !== 'string') return '';

  // Split into alphabetic word tokens and non-alphabetic separators
  const tokens = input.match(/[A-Za-z]+|[^A-Za-z]+/g);
  if (!tokens) return '';

  return tokens
    .map((tok, idx) => {
      if (!/^[A-Za-z]+$/.test(tok)) {
        return tok;
      }
      const nextToken = tokens[idx + 1] || '';
      const nextChar = nextToken[0] || '';
      return transliterateWord(tok, nextChar);
    })
    .join('');
}

const GUJ_ASPIRATE_MERGE = {
  '\u0A95': '\u0A96', // ક + h -> ખ
  '\u0A97': '\u0A98', // ગ + h -> ઘ
  '\u0A9A': '\u0A9B', // ચ + h -> છ
  '\u0A9C': '\u0A9D', // જ + h -> ઝ
  '\u0AA4': '\u0AA5', // ત + h -> થ
  '\u0AA6': '\u0AA7', // દ + h -> ધ
  '\u0AAA': '\u0AAB', // પ + h -> ફ
  '\u0AAC': '\u0AAD', // બ + h -> ભ
  '\u0AB8': '\u0AB6', // સ + h -> શ
  '\u0A9F': '\u0AA0', // ટ + h -> ઠ
  '\u0AA1': '\u0AA2', // ડ + h -> ઢ
};

const INLINE_MATRA_MAP = {
  a: '',
  A: '\u0ABE', // ા
  i: '\u0ABF', // િ
  I: '\u0AC0', // ી
  u: '\u0AC1', // ુ
  U: '\u0AC2', // ૂ
  e: '\u0AC7', // ે
  E: '\u0AC8', // ૈ
  o: '\u0ACB', // ો
  O: '\u0ACC', // ૌ
};

function isGujaratiConsonant(ch) {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return code >= 0x0a95 && code <= 0x0ab9;
}

function convertSegmentInline(segment) {
  if (!segment || !/[A-Za-z]/.test(segment)) return segment;

  let out = '';
  let i = 0;
  while (i < segment.length) {
    const ch = segment[i];
    if (!/[A-Za-z]/.test(ch)) {
      out += ch;
      i += 1;
      continue;
    }

    // Check if preceded by a bare Gujarati consonant and user typed 'h' (aspirate) or vowel matra
    const prev = out.slice(-1);
    if (isGujaratiConsonant(prev)) {
      if ((ch === 'h' || ch === 'H') && GUJ_ASPIRATE_MERGE[prev]) {
        out = out.slice(0, -1) + GUJ_ASPIRATE_MERGE[prev];
        i += 1;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(INLINE_MATRA_MAP, ch)) {
        out += INLINE_MATRA_MAP[ch];
        i += 1;
        continue;
      }
    }

    // Collect contiguous ASCII letters and transliterate
    let end = i;
    while (end < segment.length && /[A-Za-z]/.test(segment[end])) {
      end += 1;
    }
    const word = segment.slice(i, end);
    const nextChar = segment[end] || '';
    out += transliterateWord(word, nextChar);
    i = end;
  }

  return out;
}

/**
 * Converts any English/Roman characters inside an active Gujarati text input
 * into Gujarati script while preserving existing Gujarati Unicode (\u0A80-\u0AFF),
 * spaces, punctuation, and the user's cursor position.
 */
export function transliterateInlineGujarati(value, cursorPos = value.length) {
  if (!value || typeof value !== 'string') {
    return { text: '', cursor: 0 };
  }
  const safeCursor = Math.max(0, Math.min(cursorPos ?? value.length, value.length));
  const leftConverted = convertSegmentInline(value.slice(0, safeCursor));
  const rightConverted = convertSegmentInline(value.slice(safeCursor));
  return {
    text: leftConverted + rightConverted,
    cursor: leftConverted.length,
  };
}
