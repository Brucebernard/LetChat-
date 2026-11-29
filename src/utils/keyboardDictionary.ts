// Fast, zero-dependency predictive dictionary & autocorrect for LetChat FLOW Keyboard
// Supports English, common chat contractions, and Ghanaian/Twi expressions with O(1) bucketed prefix lookup.

export const AUTOCORRECT_MAP: Record<string, string> = {
  teh: 'the',
  taht: 'that',
  wiht: 'with',
  adn: 'and',
  jsut: 'just',
  recieve: 'receive',
  beleive: 'believe',
  freind: 'friend',
  tomorow: 'tomorrow',
  tommorow: 'tomorrow',
  becuase: 'because',
  beacuse: 'because',
  seperate: 'separate',
  definately: 'definitely',
  defintely: 'definitely',
  occured: 'occurred',
  untill: 'until',
  thier: 'their',
  wierd: 'weird',
  wat: 'what',
  wht: 'what',
  wen: 'when',
  whr: 'where',
  hw: 'how',
  pls: 'please',
  plz: 'please',
  thx: 'thanks',
  thnks: 'thanks',
  msg: 'message',
  msgs: 'messages',
  pic: 'picture',
  pics: 'pictures',
  vid: 'video',
  vids: 'videos',
  bday: 'birthday',
  gud: 'good',
  grt: 'great',
  mrng: 'morning',
  evng: 'evening',
  nit: 'night',
  nite: 'night',
  tmrw: 'tomorrow',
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
  havent: "haven't",
  hasnt: "hasn't",
  hadnt: "hadn't",
  lets: "let's",
  wheres: "where's",
  whos: "who's",
  i: 'I',
};

// Ordered roughly by conversational frequency so top completions appear first
const CORE_WORDS = (
  'I you he she it we they me him her us them my your his our their mine yours ' +
  'the a an and or but if because when while where what who how why which that this these those ' +
  'is am are was were be been being have has had do does did will would shall should can could may might must ' +
  'hello hi hey good morning afternoon evening night welcome akwaaba maakye maaha maadwo medaase chale charley abeg yoo ' +
  'please thank thanks sorry okay ok yes no sure fine great awesome cool nice love happy glad blessed ' +
  'how are you doing today tonight tomorrow yesterday now soon later always never maybe really very much ' +
  'about above across after again against almost alone already also although among another any anyone anything anywhere ' +
  'around away back bad be beautiful before behind believe below best better between big black blue body book both boy ' +
  'bring brother busy buy call calling came come coming company completely congratulations contact continue could ' +
  'country course crazy cry cut dad mom mother father sister friend friends family baby bro sis boss ' +
  'day days deal decide definitely dinner done down dream drink drive drop early easy eat else email end enjoy enough ' +
  'enter even ever every everybody everyone everything everywhere exactly example excited excuse expect ' +
  'face fact fail fall far fast feel feeling few fight figure fill finally find finish first five fix follow food ' +
  'forget forgive form forward four free fresh friday from front full fun funny future ' +
  'game gave get getting girl give given glad go goes going gone goodbyes gotta got great group grow guess ' +
  'guy guys hair half hand happen happened happy hard has hate have having head health hear heard heart heat heavy ' +
  'help helping here hers herself high him himself hold holiday home honest hope hopefully hospital hot hotel hour hours house ' +
  'however huge human hungry hurry hurt idea important include indeed inside instead interest internet into invite ' +
  'join joke journey joy jump just keep keeping kept key kids kill kind king kiss kitchen knew know knowing ' +
  'lady land large last late later laugh learn leave leaving left leg less let lets letter life light like likely line link list listen little live living local lock long look looking lose lost lot loud love lovely low luck lucky lunch ' +
  'made main make making man manage many market marry matter maybe meal mean meaning meanwhile meet meeting member members men mention message messages middle might mind mine minute minutes miss missing mistake mom moment moments monday money month months more morning most mostly mother move moved moving much music must myself ' +
  'name names natural near nearly necessary need needed needs neither never new news next nice night nine nobody none noon normal north not note nothing notice number ' +
  'offer office often okay old once one only open opinion order other others otherwise ought our ours ourselves out outside over own ' +
  'pack page paid pain pair paper parent parents park part party pass past pay paying peace people perfect perhaps person personal phone photo photos pic picture pictures piece place plan plans play playing please pleasure plenty plus point police poor popular possible post posted power pray prayer pretty price private probably problem problems promise protect proud prove provide public pull push put ' +
  'quality question questions quick quickly quiet quite ' +
  'rain raise ran rather reach read ready real realize really reason receive received recent recently record recorded red reduce refuse regard regular relax release remain remember remind remove reply report request require respect rest restaurant result return rich ride right ring rise road rock role room round rule rules run running ' +
  'sad safe said same saturday save saved saw say saying says school screen sea search season seat second seconds secret see seeing seem seems seen sell send sending sent serious serve service set seven several share shared she shoot shop short shot should shoulder show showed showing shown shut sick side sign simple simply since sing single sister sit sitting six size sleep slept slow small smile smoke snap so social soft some somebody someone something sometimes somewhere son song soon sorry sort sound sounds south space speak special spend spent spirit spoke sport sports spot spread spring square stand standard star start started starting state stay stayed step steps stick sticker still stock stomach stop stopped store story straight strange street strong student study stuff stupid style subject succeed success such sudden suddenly suffer suggest summer sun sunday super supply support suppose sure surprise sweet swim system ' +
  'table take taken taking talk talking tall taste tea teach team tear tell telling ten tend term test text than thank thanks that the their them themselves then there therefore these they thick thin thing things think thinking third this those though thought thousand three through throw thursday thus ticket tie tight till time times tired title today together told tomorrow tone tonight too took top topic total touch tough toward town track trade train travel treat tree trip trouble true truly trust truth try trying tuesday turn turned turning twelve twenty twice two type ' +
  'ugly uncle under understand unfortunately union unique unit united unless until unusual up upon upper upset urban urge us use used useful user using usual usually ' +
  'vacation valid value various vast vegetable very video videos view village visit voice wait waiting wake walk walking wall want wanted wants warm warn wash waste watch watching water wave way ways we weak wealth wear weather wedding wednesday week weekend weeks weigh weight welcome well went were west western wet what whatever when whenever where whereas wherever whether which while white who whoever whole whom whose why wide wife wild will willing win wind window wine wing winner winter wipe wire wise wish with within without woman women wonder wonderful won wood word words work working works world worried worry worse worst worth would write writing written wrong wrote ' +
  'yard yeah year years yellow yes yesterday yet you young your yours yourself yourselves zero ' +
  'accra kumasi tamale takoradi tema ghana nigeria lagos abuja london jollof waakye banku fufu kelewele tilapias momo cedis ' +
  'mepa kyɛw ɛte sɛn me ho yɛ dɔ wo yie paa nyame nhyira wo'
)
  .trim()
  .split(/\s+/);

const NEXT_WORD_MAP: Record<string, string[]> = {
  hi: ['there', 'friend', 'how'],
  hello: ['there', 'how', 'friend'],
  hey: ['there', 'how', 'chale'],
  good: ['morning', 'afternoon', 'evening'],
  how: ['are', 'is', 'was'],
  are: ['you', 'we', 'they'],
  thank: ['you', 'God', 'so'],
  thanks: ['so', 'for', 'a'],
  i: ["I'm", 'am', 'will'],
  "i'm": ['good', 'on', 'ready'],
  am: ['good', 'fine', 'coming'],
  see: ['you', 'ya', 'later'],
  on: ['my', 'the', 'your'],
  my: ['way', 'friend', 'love'],
  let: ['me', 'us', 'know'],
  please: ['send', 'call', 'check'],
  call: ['me', 'you', 'back'],
  send: ['me', 'the', 'it'],
  what: ['is', 'time', 'up'],
  where: ['are', 'is', 'you'],
  love: ['you', 'it', 'this'],
  me: ['too', 'ho', 'dɔ'],
  wo: ['ho', 'te', 'pɛ'],
  ɛte: ['sɛn?', 'sɛn', 'yie'],
  mepa: ['wo', 'kyɛw'],
  happy: ['birthday', 'new', 'weekend'],
};

const DEFAULT_START_SUGGESTIONS = ['Hey', 'Hello', 'Good'];

const prefix1Map = new Map<string, string[]>();
const prefix2Map = new Map<string, string[]>();
const seenWords = new Set<string>();

for (const rawWord of CORE_WORDS) {
  const w = rawWord.trim();
  if (!w) continue;
  const lower = w.toLowerCase();
  if (seenWords.has(lower)) continue;
  seenWords.add(lower);

  const p1 = lower[0];
  let b1 = prefix1Map.get(p1);
  if (!b1) {
    b1 = [];
    prefix1Map.set(p1, b1);
  }
  if (b1.length < 40) b1.push(w);

  if (lower.length >= 2) {
    const p2 = lower.slice(0, 2);
    let b2 = prefix2Map.get(p2);
    if (!b2) {
      b2 = [];
      prefix2Map.set(p2, b2);
    }
    if (b2.length < 25) b2.push(w);
  }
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
  const before = text.slice(0, safeCursor);

  if (!before.trim()) {
    return {
      currentWord: '',
      wordStartIndex: safeCursor,
      suggestions: DEFAULT_START_SUGGESTIONS.slice(0, limit).map((word) => ({ word })),
    };
  }

  // If cursor is right after whitespace, suggest next word based on previous word
  if (/\s$/.test(before)) {
    const prevMatch = before.trimEnd().match(/([A-Za-zÀ-ÿ'ɛɔƐƆ]+)$/);
    const prevWord = prevMatch ? prevMatch[1].toLowerCase() : '';
    const nextWords = NEXT_WORD_MAP[prevWord] || ['the', 'and', 'you'];
    return {
      currentWord: '',
      wordStartIndex: safeCursor,
      suggestions: nextWords.slice(0, limit).map((word) => ({ word })),
    };
  }

  const wordMatch = before.match(/([A-Za-zÀ-ÿ'ɛɔƐƆ]+)$/);
  if (!wordMatch) {
    return {
      currentWord: '',
      wordStartIndex: safeCursor,
      suggestions: DEFAULT_START_SUGGESTIONS.slice(0, limit).map((word) => ({ word })),
    };
  }

  const currentWord = wordMatch[1];
  const wordStartIndex = safeCursor - currentWord.length;
  const lower = currentWord.toLowerCase();
  const startsUpper =
    currentWord[0] === currentWord[0].toUpperCase() &&
    currentWord[0] !== currentWord[0].toLowerCase();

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

  // 1. Direct autocorrect match
  const correction = AUTOCORRECT_MAP[lower];
  if (correction && correction.toLowerCase() !== lower) {
    pushUnique(correction, true);
  }

  // 2. Prefix lookup from O(1) buckets
  const bucket =
    lower.length >= 2 ? prefix2Map.get(lower.slice(0, 2)) || [] : prefix1Map.get(lower[0]) || [];
  for (let i = 0; i < bucket.length && out.length < limit; i++) {
    const cand = bucket[i];
    if (cand.toLowerCase().startsWith(lower)) {
      pushUnique(cand, false);
    }
  }

  // 3. Always include user's typed word if room remains & nothing exact matched
  if (out.length === 0 || (out.length < limit && !added.has(lower))) {
    out.push({ word: currentWord, isCorrection: false });
  }

  return {
    currentWord,
    wordStartIndex,
    suggestions: out.slice(0, limit),
  };
}
