// Ultra-fast O(1) predictive dictionary & autocorrect for LetChat FLOW Keyboard
// Supports English, common chat contractions, Ghanaian/Twi expressions, and instant typo repair.

export const AUTOCORRECT_MAP: Record<string, string> = {
  teh: 'the',
  taht: 'that',
  wiht: 'with',
  wtih: 'with',
  adn: 'and',
  nad: 'and',
  jsut: 'just',
  jstu: 'just',
  recieve: 'receive',
  beleive: 'believe',
  freind: 'friend',
  frined: 'friend',
  tomorow: 'tomorrow',
  tommorow: 'tomorrow',
  tmrw: 'tomorrow',
  tmr: 'tomorrow',
  becuase: 'because',
  beacuse: 'because',
  bcos: 'because',
  cuz: 'because',
  seperate: 'separate',
  definately: 'definitely',
  defintely: 'definitely',
  occured: 'occurred',
  untill: 'until',
  thier: 'their',
  wierd: 'weird',
  wat: 'what',
  wht: 'what',
  waht: 'what',
  wen: 'when',
  whn: 'when',
  whr: 'where',
  whre: 'where',
  hw: 'how',
  hwo: 'how',
  pls: 'please',
  plz: 'please',
  thx: 'thanks',
  thnks: 'thanks',
  thanx: 'thanks',
  ty: 'thank you',
  msg: 'message',
  msgs: 'messages',
  pic: 'picture',
  pics: 'pictures',
  vid: 'video',
  vids: 'videos',
  bday: 'birthday',
  gud: 'good',
  gd: 'good',
  grt: 'great',
  mrng: 'morning',
  mornin: 'morning',
  evng: 'evening',
  nit: 'night',
  nite: 'night',
  tngt: 'tonight',
  tdy: 'today',
  abt: 'about',
  b4: 'before',
  btwn: 'between',
  smth: 'something',
  smone: 'someone',
  prob: 'probably',
  prolly: 'probably',
  def: 'definitely',
  srsly: 'seriously',
  rly: 'really',
  rlly: 'really',
  vry: 'very',
  mch: 'much',
  bzy: 'busy',
  sry: 'sorry',
  srry: 'sorry',
  kinda: 'kind of',
  gonna: 'going to',
  wanna: 'want to',
  lemme: 'let me',
  gimme: 'give me',
  im: "I'm",
  ive: "I've",
  ill: "I'll",
  id: "I'd",
  dont: "don't",
  doesnt: "doesn't",
  didnt: "didn't",
  cant: "can't",
  wont: "won't",
  isnt: "isn't",
  arent: "aren't",
  wasnt: "wasn't",
  werent: "weren't",
  couldnt: "couldn't",
  wouldnt: "wouldn't",
  shouldnt: "shouldn't",
  youre: "you're",
  theyre: "they're",
  thats: "that's",
  whats: "what's",
  heres: "here's",
  theres: "there's",
  hes: "he's",
  shes: "she's",
  weve: "we've",
  youve: "you've",
  theyve: "they've",
  havent: "haven't",
  hasnt: "hasn't",
  hadnt: "hadn't",
  lets: "let's",
  wheres: "where's",
  whos: "who's",
  aint: "ain't",
  yall: "y'all",
  ur: 'your',
  u: 'you',
  r: 'are',
  i: 'I',
  helko: 'hello',
  helo: 'hello',
  hlo: 'hello',
  mornng: 'morning',
  afternon: 'afternoon',
  evning: 'evening',
  beutiful: 'beautiful',
  beautifull: 'beautiful',
  awesme: 'awesome',
  amzing: 'amazing',
  amazng: 'amazing',
  hapy: 'happy',
  hapiness: 'happiness',
  congrats: 'congratulations',
  congrat: 'congratulations',
  chale: 'chale',
  charley: 'charley',
  medaase: 'medaase',
  akwaaba: 'Akwaaba',
};

const CORE_WORDS = (
  'I you the to and a of in is it that for on with as are was were be have has had this not but by from they we say her she or an will my one all would there their what so up out if about who get which go me when make can like time no just him know take people into year your good some could them see other than then now look only come its over think also back after use two how our work first well way even new want because any these give day most us ' +
  'hey hello hi morning afternoon evening night welcome thanks thank please sorry okay ok yes no sure fine great awesome cool nice love happy glad blessed ' +
  'how are you doing today tonight tomorrow yesterday soon later always never maybe really very much right here there where why ' +
  'am doing good well busy ready coming going waiting calling texting sending checking working resting eating sleeping watching listening ' +
  'brother sister friend friends family mom mother dad father baby bro sis boss darling babe dear honey sweetie guy guys girl boy man woman ' +
  'akwaaba maakye maaha maadwo medaase chale charley abeg yoo mepa kyɛw ɛte sɛn me ho yɛ dɔ wo yie paa nyame nhyira wo ' +
  'accra kumasi tamale takoradi tema ghana nigeria lagos abuja london paris dubai ' +
  'jollof waakye banku fufu kelewele tilapia momo cedis ' +
  'able above accept according account across act action activity actually add address admit adult affect again against age agency agent ago agree ahead air allow almost alone along already although always among amount analysis animal another answer anyone anything anywhere appear apply approach area argue arm around arrive art article artist ask assume attack attention attorney audience author authority available avoid away ' +
  'baby back bad bag ball bank bar base beat beautiful became because become bed before begin behavior behind believe benefit best better between beyond big bill billion bit black blood blue board body book born both box boy break bring brother budget build building business buy ' +
  'call camera campaign can cancer candidate capital car card care career carry case catch cause cell center central century certain certainly chair challenge chance change character charge check child choice choose church citizen city civil claim class clear clearly close coach cold collection college color come commercial common community company compare computer concern condition conference congress consider consumer contain continue control cost could country couple course court cover create crime cultural culture cup current customer cut ' +
  'dark data daughter day dead deal death debate decade decide decision deep defense degree democrat democratic describe design despite detail determine develop development die difference different difficult dinner direction director discover discuss discussion disease doctor dog door down draw dream drive drop drug during ' +
  'each early east easy eat economic economy edge education effect effort eight either election else employee end energy enjoy enough enter entire environment environmental especially establish even evening event ever every everybody everyone everything evidence exactly example executive exist expect experience expert explain eye ' +
  'face fact factor fail fall family far fast father fear federal feel feeling few field fight figure fill film final finally financial find fine finger finish fire firm first fish five floor fly focus follow food foot for force foreign forget form former forward four free friend from front full fund future ' +
  'game garden gas general generation get girl give glass go goal good government great green ground group grow growth guess gun guy ' +
  'hair half hand hang happen happy hard have he head health hear heart heat heavy help her here herself high him himself his history hit hold home hope hospital hot hotel hour house how however huge human hundred hungry hurry hurt husband ' +
  'idea identify if image imagine impact important improve in include including increase indeed indicate individual industry information inside instead institution interest interesting international interview into investment involve issue it item its itself ' +
  'job join just keep key kid kill kind king kiss kitchen knew know knowledge ' +
  'land language large last late later laugh law lawyer lay lead leader learn least leave left leg legal less let letter level lie life light like likely line link list listen little live local long look lose loss lot love low luck lucky lunch ' +
  'machine magazine main maintain major majority make man manage management manager many market marriage marry material matter may maybe me mean measure media medical meet meeting member memory mention message method middle might military million mind minute miss mission model modern moment money month more morning most mother mouth move movement movie Mr Mrs much music must my myself ' +
  'name nation national natural nature near nearly necessary need network never new news newspaper next nice night no none nor north not note nothing notice now number ' +
  'occur of off offer office officer official often oh oil ok old on once one only onto open operation opportunity option or order organization other others our out outside over own owner ' +
  'page pain painting paper parent part participant particular particularly partner party pass past patient pattern pay peace people per perform performance perhaps period person personal phone photo photos pic picture piece place plan plant play player please pm point police policy political politics poor popular population position positive possible post power practice prepare present president pressure pretty price private probably problem process produce product production professional professor program project property protect prove provide public pull purpose push put ' +
  'quality question quick quickly quite ' +
  'race radio raise range rate rather reach read ready real reality realize really reason receive recent recently recognize record red reduce reflect region relate relationship religious remain remember remove report represent republican require research resource respond response responsibility rest result return reveal rich right rise risk road rock role room rule run ' +
  'safe same save say scene school science scientist score sea season seat second section security see seek seem sell send senior sense series serious serve service set seven several sex sexual shake share she shoot short shot should shoulder show side sign significant similar simple simply since sing single sister sit site situation six size skill skin small smile so social society soldier some somebody someone something sometimes son song soon sort sound source south southern space speak special specific speech spend sport spring staff stage stand standard star start state statement station stay step still stock stop store story strategy street strong structure student study stuff style subject success successful such suddenly suffer suggest summer support suppose sure surface system ' +
  'table take talk task tax teach team technology television tell ten tend term test than thank that the their them themselves then theory there these they thing think third this those though thought thousand threat three through throughout throw thus time to today together tonight too top total touch toward town trade traditional training travel treat treatment tree trial trip trouble true truth try turn TV two type ' +
  'under understand union unit until up upon us use usually ' +
  'value various very view visit voice vote ' +
  'wait walk wall want war watch water way we weapon wear week weight well west western what whatever when where whether which while white who whole whom whose why wide wife will win wind window wish with within without woman wonder word work worker world worry would write writer wrong ' +
  'yard yeah year yes yet you young your yourself ' +
  'amazing awesome birthday blessing breakfast celebration concert editing filter followers following forward forwarded group chatroom highlights livestream meetup moments notification playlist podcast reply ringtone screenshot selfie sticker stickers status story stream streaming support trending upload uploaded verified vibe vibes voice note voicemail wallpaper weekend wonderful'
)
  .trim()
  .split(/\s+/);

const NEXT_WORD_MAP: Record<string, string[]> = {
  hi: ['there', 'friend', 'how'],
  hello: ['there', 'how', 'friend'],
  hey: ['there', 'chale', 'how'],
  good: ['morning', 'afternoon', 'evening'],
  morning: ['how', 'friend', 'everyone'],
  afternoon: ['how', 'friend', 'everyone'],
  evening: ['how', 'friend', 'everyone'],
  how: ['are', 'is', 'was'],
  are: ['you', 'we', 'they'],
  thank: ['you', 'God', 'so'],
  thanks: ['so', 'for', 'a'],
  you: ['are', 'doing', 'want'],
  i: ['am', 'will', 'love'],
  "i'm": ['good', 'on', 'ready'],
  am: ['good', 'fine', 'coming'],
  see: ['you', 'ya', 'later'],
  on: ['my', 'the', 'your'],
  my: ['way', 'friend', 'love'],
  let: ['me', 'us', 'know'],
  "let's": ['go', 'meet', 'talk'],
  please: ['send', 'call', 'check'],
  call: ['me', 'you', 'back'],
  send: ['me', 'the', 'it'],
  what: ['is', 'time', 'up'],
  "what's": ['up', 'good', 'new'],
  where: ['are', 'is', 'did'],
  when: ['are', 'will', 'did'],
  who: ['is', 'are', 'was'],
  why: ['are', 'did', 'not'],
  love: ['you', 'it', 'this'],
  miss: ['you', 'my', 'so'],
  me: ['too', 'know', 'ho'],
  wo: ['ho', 'te', 'pɛ'],
  ɛte: ['sɛn?', 'sɛn', 'yie'],
  mepa: ['wo', 'kyɛw'],
  happy: ['birthday', 'weekend', 'new'],
  no: ['problem', 'worries', 'way'],
  don: ['t', 'know', 'worry'],
  "don't": ['worry', 'know', 'forget'],
  can: ['you', 'we', 'I'],
  will: ['be', 'call', 'send'],
  have: ['a', 'you', 'to'],
  a: ['good', 'great', 'nice'],
  so: ['much', 'good', 'happy'],
  talk: ['to', 'soon', 'later'],
  at: ['home', 'work', 'the'],
  in: ['the', 'a', 'touch'],
  for: ['you', 'the', 'me'],
  to: ['you', 'the', 'be'],
  do: ['you', 'not', 'it'],
  did: ['you', 'it', 'not'],
  is: ['it', 'this', 'that'],
  it: ['is', 'was', 'will'],
  we: ['are', 'can', 'will'],
  they: ['are', 'will', 'have'],
  take: ['care', 'it', 'a'],
  stay: ['safe', 'blessed', 'strong'],
  god: ['bless', 'is', 'will'],
  check: ['your', 'this', 'the'],
  right: ['now', 'here', 'away'],
  just: ['checking', 'wanted', 'got'],
  not: ['sure', 'yet', 'now'],
  wait: ['for', 'a', 'here'],
  be: ['there', 'right', 'safe'],
  got: ['it', 'you', 'home'],
  get: ['back', 'home', 'it'],
  going: ['to', 'home', 'out'],
  coming: ['now', 'home', 'soon'],
  want: ['to', 'some', 'you'],
  need: ['to', 'you', 'some'],
  hope: ['you', 'everything', 'all'],
  sorry: ['for', 'about', 'I'],
  nice: ['one', 'to', 'day'],
  great: ['day', 'job', 'work'],
  this: ['morning', 'week', 'is'],
  that: ['is', 'sounds', 'was'],
};

interface DictEntry {
  word: string;
  lower: string;
  baseScore: number;
}

const DEFAULT_START_SUGGESTIONS: DictionarySuggestion[] = [
  { word: 'Hey' },
  { word: 'Hello' },
  { word: 'Good' },
];
const DEFAULT_NEXT_SUGGESTIONS: DictionarySuggestion[] = [
  { word: 'the' },
  { word: 'and' },
  { word: 'you' },
];

const prefix1Map = new Map<string, DictEntry[]>();
const prefix2Map = new Map<string, DictEntry[]>();
const fuzzyByLenAndFirst = new Map<string, DictEntry[]>();
const seenCore = new Set<string>();

// Build pre-lowercased, pre-sorted O(1) prefix buckets once at module load
CORE_WORDS.forEach((rawWord, idx) => {
  const word = rawWord.trim();
  if (!word) return;
  const lower = word.toLowerCase();
  if (seenCore.has(lower)) return;
  seenCore.add(lower);

  const entry: DictEntry = {
    word,
    lower,
    baseScore: Math.max(10, 5000 - idx),
  };

  const p1 = lower[0];
  let b1 = prefix1Map.get(p1);
  if (!b1) {
    b1 = [];
    prefix1Map.set(p1, b1);
  }
  b1.push(entry);

  if (lower.length >= 2) {
    const p2 = lower.slice(0, 2);
    let b2 = prefix2Map.get(p2);
    if (!b2) {
      b2 = [];
      prefix2Map.set(p2, b2);
    }
    b2.push(entry);
  }

  if (lower.length >= 3 && idx < 900) {
    const fKey = `${lower.length}:${p1}`;
    let fb = fuzzyByLenAndFirst.get(fKey);
    if (!fb) {
      fb = [];
      fuzzyByLenAndFirst.set(fKey, fb);
    }
    fb.push(entry);
  }
});

// Bounded O(1) lookup cache (instant microsecond hits during typing)
const MAX_CACHE_ENTRIES = 600;
const suggestionCache = new Map<string, DictionarySuggestion[]>();

export function learnDictionaryWord(_word: string): void {
  // Intentionally no-op: no persistent keystroke/word history tracking on device
}

export function learnWordsFromMessage(_text: string): void {
  // Intentionally no-op: no persistent keystroke/word history tracking on device
}

function isEditDistanceOne(a: string, b: string): boolean {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1 || a === b) return false;

  if (la === lb) {
    let diff = 0;
    let firstDiff = -1;
    let secondDiff = -1;
    for (let i = 0; i < la; i++) {
      if (a[i] !== b[i]) {
        diff++;
        if (diff === 1) firstDiff = i;
        else if (diff === 2) secondDiff = i;
        else return false;
      }
    }
    if (diff === 1) return true;
    return (
      diff === 2 &&
      secondDiff === firstDiff + 1 &&
      a[firstDiff] === b[secondDiff] &&
      a[secondDiff] === b[firstDiff]
    );
  }

  const shorter = la < lb ? a : b;
  const longer = la < lb ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i++;
      j++;
    } else if (!skipped) {
      skipped = true;
      j++;
    } else {
      return false;
    }
  }
  return true;
}

export interface DictionarySuggestion {
  word: string;
  isCorrection?: boolean;
}

export interface DictionaryResult {
  currentWord: string;
  wordStartIndex: number;
  suggestions: DictionarySuggestion[];
}

export function getDictionarySuggestions(
  text: string,
  cursorPos: number,
  limit = 3
): DictionaryResult {
  const safeCursor = Math.max(0, Math.min(cursorPos, text.length));
  if (safeCursor === 0) {
    return {
      currentWord: '',
      wordStartIndex: 0,
      suggestions: DEFAULT_START_SUGGESTIONS.slice(0, limit),
    };
  }

  // Only inspect the trailing 64 chars before cursor (O(1) regardless of message length)
  const sliceStart = Math.max(0, safeCursor - 64);
  const before = text.slice(sliceStart, safeCursor);

  if (!before.trim()) {
    return {
      currentWord: '',
      wordStartIndex: safeCursor,
      suggestions: DEFAULT_START_SUGGESTIONS.slice(0, limit),
    };
  }

  if (/\s$/.test(before)) {
    const prevMatch = before.trimEnd().match(/([A-Za-zÀ-ÿ'ɛɔƐƆ]+)[?.!,:;]*$/);
    const prevWord = prevMatch ? prevMatch[1].toLowerCase() : '';
    const mapped = prevWord ? NEXT_WORD_MAP[prevWord] : undefined;
    return {
      currentWord: '',
      wordStartIndex: safeCursor,
      suggestions: mapped
        ? mapped.slice(0, limit).map((word) => ({ word }))
        : DEFAULT_NEXT_SUGGESTIONS.slice(0, limit),
    };
  }

  const wordMatch = before.match(/([A-Za-zÀ-ÿ'ɛɔƐƆ]+)$/);
  if (!wordMatch) {
    return {
      currentWord: '',
      wordStartIndex: safeCursor,
      suggestions: DEFAULT_START_SUGGESTIONS.slice(0, limit),
    };
  }

  const currentWord = wordMatch[1];
  const wordStartIndex = safeCursor - currentWord.length;
  const lower = currentWord.toLowerCase();
  const startsUpper =
    currentWord[0] === currentWord[0].toUpperCase() &&
    currentWord[0] !== currentWord[0].toLowerCase();

  const cacheKey = `${startsUpper ? '1' : '0'}:${limit}:${lower}`;
  const cached = suggestionCache.get(cacheKey);
  if (cached) {
    return {
      currentWord,
      wordStartIndex,
      suggestions: cached,
    };
  }

  const out: DictionarySuggestion[] = [];
  const added = new Set<string>();

  const pushUnique = (candidate: string, isCorrection = false) => {
    const formatted =
      startsUpper && candidate !== 'I' && !candidate.startsWith("I'")
        ? candidate[0].toUpperCase() + candidate.slice(1)
        : candidate;
    const key = formatted.toLowerCase();
    if (!added.has(key)) {
      added.add(key);
      out.push({ word: formatted, isCorrection });
    }
  };

  // 1. Direct autocorrect shorthand/typo
  const correction = AUTOCORRECT_MAP[lower];
  if (correction && correction.toLowerCase() !== lower) {
    pushUnique(correction, true);
  }

  // 2. O(1) pre-lowercased prefix lookup (already ordered by descending conversational frequency)
  const bucket =
    lower.length >= 2 ? prefix2Map.get(lower.slice(0, 2)) : prefix1Map.get(lower[0]);

  if (bucket) {
    let exactMatch: string | null = null;
    const prefixHits: string[] = [];
    for (let i = 0; i < bucket.length; i++) {
      const entry = bucket[i];
      if (entry.lower === lower) {
        exactMatch = entry.word;
      } else if (entry.lower.startsWith(lower)) {
        prefixHits.push(entry.word);
        if (prefixHits.length >= limit + 1 && exactMatch) break;
      }
    }
    if (exactMatch && out.length < limit) {
      pushUnique(exactMatch, false);
    }
    for (let i = 0; i < prefixHits.length && out.length < limit; i++) {
      pushUnique(prefixHits[i], false);
    }
  }

  // 3. Fast length-bucketed edit-distance-1 typo repair (max ~40 checks)
  if (lower.length >= 3 && out.length < limit) {
    const len = lower.length;
    const first = lower[0];
    const second = lower[1];
    const candidateBuckets = [
      fuzzyByLenAndFirst.get(`${len}:${first}`),
      fuzzyByLenAndFirst.get(`${len - 1}:${first}`),
      fuzzyByLenAndFirst.get(`${len + 1}:${first}`),
      fuzzyByLenAndFirst.get(`${len}:${second}`),
    ];

    let checks = 0;
    for (let bIdx = 0; bIdx < candidateBuckets.length && out.length < limit; bIdx++) {
      const list = candidateBuckets[bIdx];
      if (!list) continue;
      for (let i = 0; i < list.length && out.length < limit && checks < 45; i++) {
        checks++;
        if (isEditDistanceOne(lower, list[i].lower)) {
          pushUnique(list[i].word, true);
        }
      }
    }
  }

  if (out.length === 0 || (out.length < limit && !added.has(lower))) {
    out.push({ word: currentWord, isCorrection: false });
  }

  const finalSuggestions = out.slice(0, limit);
  if (suggestionCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = suggestionCache.keys().next().value;
    if (firstKey) suggestionCache.delete(firstKey);
  }
  suggestionCache.set(cacheKey, finalSuggestions);

  return {
    currentWord,
    wordStartIndex,
    suggestions: finalSuggestions,
  };
}
