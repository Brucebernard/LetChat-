export type FlowAiAction =
  | 'chat'
  | 'write'
  | 'translate'
  | 'summarize'
  | 'suggest_reply'
  | 'moment_caption';

export interface FlowAiContextMessage {
  sender?: string;
  text?: string;
}

export interface FlowAiRequestParams {
  accessToken?: string | null;
  action: FlowAiAction;
  prompt?: string;
  targetLanguage?: 'Twi' | 'English' | 'French';
  contextMessages?: FlowAiContextMessage[];
  history?: { role: 'user' | 'assistant'; text: string }[];
  bypassCache?: boolean;
}

export interface FlowAiResponse {
  reply: string;
  suggestions?: string[];
  usedFallback: boolean;
  needsApiKeyNotice: boolean;
  cached: boolean;
}

const AI_TIMEOUT_MS = 8000;
const AI_CACHE_TTL_MS = 10 * 60 * 1000;
const AI_CACHE_STORAGE_KEY = 'letchat_flow_ai_resp_cache_v1';

interface CachedAiEntry {
  reply: string;
  suggestions?: string[];
  usedFallback: boolean;
  needsApiKeyNotice: boolean;
  cachedAt: number;
}

const memCache = new Map<string, CachedAiEntry>();

function buildCacheKey(params: FlowAiRequestParams): string {
  const lastCtx = params.contextMessages?.slice(-3) || [];
  return JSON.stringify({
    a: params.action,
    p: (params.prompt || '').trim().toLowerCase(),
    l: params.targetLanguage || 'Twi',
    c: lastCtx.map((m) => `${m.sender || ''}:${(m.text || '').slice(0, 60)}`),
  });
}

function readCachedResponse(key: string): CachedAiEntry | null {
  const mem = memCache.get(key);
  if (mem && Date.now() - mem.cachedAt < AI_CACHE_TTL_MS) return mem;
  try {
    const raw = localStorage.getItem(AI_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedAiEntry>;
    const hit = map[key];
    if (hit && Date.now() - hit.cachedAt < AI_CACHE_TTL_MS) {
      memCache.set(key, hit);
      return hit;
    }
  } catch {
    // ignore storage read errors
  }
  return null;
}

function writeCachedResponse(key: string, entry: CachedAiEntry): void {
  memCache.set(key, entry);
  try {
    const raw = localStorage.getItem(AI_CACHE_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, CachedAiEntry>) : {};
    map[key] = entry;
    const keys = Object.keys(map);
    if (keys.length > 40) {
      keys
        .sort((a, b) => (map[a]?.cachedAt || 0) - (map[b]?.cachedAt || 0))
        .slice(0, keys.length - 40)
        .forEach((k) => delete map[k]);
    }
    localStorage.setItem(AI_CACHE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function extractSuggestedReplies(rawReply: string): string[] {
  const cleanedLines = rawReply
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/^["']|["']$/g, '').trim())
    .filter((line) => line.length >= 2 && line.length <= 160);
  return cleanedLines.slice(0, 3);
}

const PHRASE_BOOK: Array<{
  match: RegExp;
  twi: string;
  fr: string;
  en: string;
}> = [
  { match: /\b(hello|hi|hey|akwaaba)\b/i, twi: 'Akwaaba! Ɛte sɛn?', fr: 'Bonjour ! Comment ça va ?', en: 'Hello! How are you doing?' },
  { match: /\b(how are you|ete sen|wo ho te sen)\b/i, twi: 'Wo ho te sɛn?', fr: 'Comment allez-vous ?', en: 'How are you doing?' },
  { match: /\b(i am fine|me ho ye|im good|i'm fine|doing great)\b/i, twi: 'Me ho yɛ, medaase!', fr: 'Je vais bien, merci !', en: 'I am doing well, thank you!' },
  { match: /\b(thank you|thanks|medaase|merci)\b/i, twi: 'Medaase paa!', fr: 'Merci beaucoup !', en: 'Thank you so much!' },
  { match: /\b(good morning|maakye)\b/i, twi: 'Maakye!', fr: 'Bonjour !', en: 'Good morning!' },
  { match: /\b(good afternoon|maaha)\b/i, twi: 'Maaha!', fr: 'Bon après-midi !', en: 'Good afternoon!' },
  { match: /\b(good evening|maadwo)\b/i, twi: 'Maadwo!', fr: 'Bonsoir !', en: 'Good evening!' },
  { match: /\b(i love you|me do wo|je t'aime)\b/i, twi: 'Me dɔ wo paa ❤️', fr: "Je t'aime beaucoup ❤️", en: 'I love you so much ❤️' },
  { match: /\b(see you soon|see you later|bye)\b/i, twi: 'Yɛbɛhyia bio!', fr: 'À bientôt !', en: 'See you soon!' },
];

export function buildSmartFallbackReply(params: FlowAiRequestParams): {
  reply: string;
  suggestions?: string[];
} {
  const prompt = (params.prompt || '').trim();
  const lang = params.targetLanguage || 'Twi';
  const context = params.contextMessages || [];
  const lastMsg = context[context.length - 1]?.text || '';

  if (params.action === 'suggest_reply') {
    const lower = lastMsg.toLowerCase();
    let options: string[];
    if (/\?/.test(lastMsg) || /\b(when|where|time|ready|coming)\b/.test(lower)) {
      options = [
        "I'm ready — let's lock in the time now!",
        'On my way shortly, will keep you posted.',
        'Sounds good to me! What time works best for you?',
      ];
    } else if (/\b(thanks|thank|medaase|appreciate)\b/.test(lower)) {
      options = [
        'Anytime! Always happy to help 🙌',
        'You are most welcome!',
        'No problem at all — let me know if you need anything else.',
      ];
    } else if (/\b(hello|hi|hey|maakye|morning|good)\b/.test(lower)) {
      options = [
        'Hey! Great hearing from you — how is your day going?',
        'Akwaaba! Everything good on my end, how about you?',
        "Hello! Just checking in — what's the latest today?",
      ];
    } else {
      options = [
        'Got it! Appreciate the update 🙌',
        'Sounds like a great plan — let me know the next step!',
        'Haha love that energy 😄 Catch up shortly!',
      ];
    }
    return {
      reply: options.join('\n'),
      suggestions: options,
    };
  }

  if (params.action === 'summarize') {
    const nonEmpty = context.filter((m) => (m.text || '').trim().length > 0).slice(-6);
    if (nonEmpty.length === 0) {
      return {
        reply:
          '• Conversation started recently with no long thread yet.\n• Send a few messages or media to generate a full topic breakdown.\n• Ask @FLOW AI anytime to draft or translate replies.',
      };
    }
    const bullets = nonEmpty.slice(-3).map((m) => {
      const snippet = (m.text || '').replace(/\s+/g, ' ').slice(0, 85);
      return `• ${m.sender || 'Member'}: "${snippet}${(m.text || '').length > 85 ? '…' : ''}"`;
    });
    return { reply: bullets.join('\n') };
  }

  if (params.action === 'moment_caption') {
    const topic = prompt || 'good vibes today';
    return {
      reply: [
        `1. ${topic} — bringing pure FLOW energy ✨ #LetChatFLOW #Vibes #Accra`,
        `2. Catching moments like these with the real ones 🔥 #FLOWMoments #Lifestyle #Trending`,
        `3. Stay locked in, stay glowing 🚀 #LetChat #DailyFlow #Creators`,
      ].join('\n'),
    };
  }

  if (params.action === 'translate') {
    const source = prompt || lastMsg || 'Hello my friend, how are you?';
    for (const entry of PHRASE_BOOK) {
      if (entry.match.test(source)) {
        return {
          reply: lang === 'Twi' ? entry.twi : lang === 'French' ? entry.fr : entry.en,
        };
      }
    }
    if (lang === 'Twi') {
      return {
        reply: `Akwaaba! ("${source}") — [Offline Twi assist: add VITE_GEMINI_API_KEY in Vercel for full live sentence translation]`,
      };
    }
    if (lang === 'French') {
      return {
        reply: `Voici le message : "${source}" — [Offline FR assist: add VITE_GEMINI_API_KEY in Vercel for full translation]`,
      };
    }
    return {
      reply: `"${source}" — [Offline EN assist: add VITE_GEMINI_API_KEY in Vercel for full translation]`,
    };
  }

  if (params.action === 'write') {
    const lower = prompt.toLowerCase();
    if (/birthday|bday/.test(lower)) {
      return {
        reply: 'Happy Birthday! Wishing you overflowing joy, good health, and big wins this year 🎉🎂',
      };
    }
    if (/sorry|late|apolog/.test(lower)) {
      return {
        reply: 'So sorry for the delay — running slightly behind, heading there right now!',
      };
    }
    if (/meet|call|link/.test(lower)) {
      return {
        reply: 'Hey! Are you free for a quick catch-up call later today? Let me know what time works.',
      };
    }
    return {
      reply: prompt
        ? `Hey there! Just wanted to share a quick update about ${prompt}. Let me know what you think!`
        : 'Hey! Hope your day is going smoothly — just checking in to see how everything is going 😊',
    };
  }

  // General chat
  const lower = prompt.toLowerCase();
  if (!prompt || /^(hi|hello|hey|akwaaba|yo)\b/.test(lower)) {
    return {
      reply:
        'Akwaaba! I am @FLOW AI ⚡ Ask me to write a message, translate English ↔ Twi ↔ French, summarize a chat, or generate Moment captions.',
    };
  }
  if (/twi|translate/.test(lower)) {
    return {
      reply:
        'Quick Twi essentials: Akwaaba (Welcome), Maakye (Good morning), Wo ho te sɛn? (How are you?), Me ho yɛ (I am fine), Medaase (Thank you).',
    };
  }
  return {
    reply: `Here is a quick @FLOW AI note on "${prompt.slice(0, 70)}":\n• Keep it clear, friendly, and direct.\n• Tap Translate, Summarize, or Moment Caption above for tailored templates anytime.`,
  };
}

function buildDirectGeminiPrompt(params: FlowAiRequestParams): string {
  const prompt = (params.prompt || '').trim().slice(0, 2500);
  const lang = params.targetLanguage || 'Twi';
  const recentChat = (params.contextMessages || [])
    .slice(-14)
    .map((m) => `${m.sender || 'User'}: ${(m.text || '').slice(0, 240)}`)
    .join('\n');

  switch (params.action) {
    case 'write':
      return `Draft ONE natural, ready-to-send chat message with no quotes:\n${prompt}`;
    case 'translate':
      return `Translate cleanly and naturally into ${lang} (natural Asante Twi when Twi is chosen). Output ONLY the translation:\n${prompt || recentChat}`;
    case 'summarize':
      return `Summarize this chat in 3 crisp bullet points:\n${recentChat || prompt}`;
    case 'suggest_reply':
      return `Suggest 3 short, natural replies (one per line, no numbering) to continue this chat:\n${recentChat}\n${prompt}`;
    case 'moment_caption':
      return `Write 3 catchy Moment video captions with 3 hashtags each (one per line) for:\n${prompt || 'a cool video'}`;
    default:
      return prompt || 'Hello!';
  }
}

async function tryClientGeminiFallback(params: FlowAiRequestParams): Promise<string | null> {
  const apiKey = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim();
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: 'You are @FLOW AI inside LetChat FLOW. Be ultra-concise, warm, and fluent in English, Asante Twi, and French.',
              },
            ],
          },
          contents: [{ role: 'user', parts: [{ text: buildDirectGeminiPrompt(params) }] }],
        }),
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || '')
      .join('')
      .trim();
    return text || null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export async function requestFlowAi(params: FlowAiRequestParams): Promise<FlowAiResponse> {
  const cacheKey = buildCacheKey(params);
  if (!params.bypassCache && params.action !== 'chat') {
    const cached = readCachedResponse(cacheKey);
    if (cached) {
      return {
        reply: cached.reply,
        suggestions: cached.suggestions,
        usedFallback: cached.usedFallback,
        needsApiKeyNotice: cached.needsApiKeyNotice,
        cached: true,
      };
    }
  }

  // 1. Try server /api/ai/flow with strict 8-second timeout
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (params.accessToken) {
      headers.Authorization = `Bearer ${params.accessToken}`;
    }
    const res = await fetch('/api/ai/flow', {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        action: params.action,
        prompt: params.prompt,
        targetLanguage: params.targetLanguage,
        contextMessages: params.contextMessages,
        history: params.history,
      }),
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { reply?: string };
      const reply = (data.reply || '').trim();
      if (reply) {
        const suggestions =
          params.action === 'suggest_reply' ? extractSuggestedReplies(reply) : undefined;
        const result: CachedAiEntry = {
          reply,
          suggestions,
          usedFallback: false,
          needsApiKeyNotice: false,
          cachedAt: Date.now(),
        };
        writeCachedResponse(cacheKey, result);
        return { ...result, cached: false };
      }
    }
  } catch {
    clearTimeout(timer);
  }

  // 2. Try direct Gemini endpoint if client VITE_GEMINI_API_KEY env is configured (e.g., static Vercel deploy)
  const clientReply = await tryClientGeminiFallback(params);
  if (clientReply) {
    const suggestions =
      params.action === 'suggest_reply' ? extractSuggestedReplies(clientReply) : undefined;
    const result: CachedAiEntry = {
      reply: clientReply,
      suggestions,
      usedFallback: false,
      needsApiKeyNotice: false,
      cachedAt: Date.now(),
    };
    writeCachedResponse(cacheKey, result);
    return { ...result, cached: false };
  }

  // 3. Guaranteed smart static fallback (never hangs, never shows error dead-end)
  const fallback = buildSmartFallbackReply(params);
  const entry: CachedAiEntry = {
    reply: fallback.reply,
    suggestions: fallback.suggestions,
    usedFallback: true,
    needsApiKeyNotice: true,
    cachedAt: Date.now(),
  };
  writeCachedResponse(cacheKey, entry);
  return { ...entry, cached: false };
}
