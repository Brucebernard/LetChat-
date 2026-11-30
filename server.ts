import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';

const PORT = Number(process.env.PORT) || 3000;
const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL || 'https://lqgixqbciaperisapfnm.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_Ms6qDzTYBDJ7qY9C-Dc89Q_HJKsjXi7';

export type NewsCategory =
  | 'Football'
  | 'Global'
  | 'Ghana'
  | 'Entertainment'
  | 'Tech'
  | 'Politics';

interface NewsFeedSpec {
  name: string;
  url: string;
  category: NewsCategory;
}

const NEWS_RSS_FEEDS: NewsFeedSpec[] = [
  // Football
  {
    name: 'BBC Sport Football',
    url: 'https://feeds.bbci.co.uk/sport/football/rss.xml',
    category: 'Football',
  },
  {
    name: 'Sky Sports Football',
    url: 'https://www.skysports.com/rss/12040',
    category: 'Football',
  },
  {
    name: 'ESPN FC',
    url: 'https://www.espn.com/espn/rss/soccer/news',
    category: 'Football',
  },
  {
    name: 'Football Highlights',
    url: 'https://news.google.com/rss/search?q=football+scores+transfers+match+highlights&hl=en-GB&gl=GB&ceid=GB:en',
    category: 'Football',
  },
  // Global
  {
    name: 'BBC World News',
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    category: 'Global',
  },
  {
    name: 'Al Jazeera',
    url: 'https://www.aljazeera.com/xml/rss/all.xml',
    category: 'Global',
  },
  {
    name: 'Sky News World',
    url: 'https://feeds.skynews.com/feeds/rss/world.xml',
    category: 'Global',
  },
  // Ghana
  {
    name: 'Citi Newsroom',
    url: 'https://citinewsroom.com/feed/',
    category: 'Ghana',
  },
  {
    name: 'MyJoyOnline',
    url: 'https://www.myjoyonline.com/feed/',
    category: 'Ghana',
  },
  {
    name: 'Google News Ghana',
    url: 'https://news.google.com/rss?hl=en-GH&gl=GH&ceid=GH:en',
    category: 'Ghana',
  },
  // Entertainment
  {
    name: 'BBC Entertainment',
    url: 'https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml',
    category: 'Entertainment',
  },
  {
    name: 'Variety',
    url: 'https://variety.com/feed/',
    category: 'Entertainment',
  },
  {
    name: 'Billboard',
    url: 'https://www.billboard.com/feed/',
    category: 'Entertainment',
  },
  // Tech
  {
    name: 'TechCrunch',
    url: 'https://techcrunch.com/feed/',
    category: 'Tech',
  },
  {
    name: 'BBC Technology',
    url: 'https://feeds.bbci.co.uk/news/technology/rss.xml',
    category: 'Tech',
  },
  {
    name: 'The Verge',
    url: 'https://www.theverge.com/rss/index.xml',
    category: 'Tech',
  },
  // Politics
  {
    name: 'BBC Politics',
    url: 'https://feeds.bbci.co.uk/news/politics/rss.xml',
    category: 'Politics',
  },
  {
    name: 'World Politics',
    url: 'https://news.google.com/rss/search?q=world+politics+government+election&hl=en-US&gl=US&ceid=US:en',
    category: 'Politics',
  },
];

interface AggregatedNewsArticle {
  id: string;
  title: string;
  summary: string;
  sourceName: string;
  category: NewsCategory;
  imageUrl: string;
  videoUrl: string | null;
  articleUrl: string;
  publishedAt: string;
  isBreaking: boolean;
}

let cachedNewsFeed: { items: AggregatedNewsArticle[]; fetchedAt: number } | null = null;
const NEWS_CACHE_TTL_MS = 10 * 60 * 1000;

function isSafePublicHttpUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function decodeHtml(str = ''): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? m[1].trim() : '';
}

function extractAttr(block: string, tag: string, attr: string): string {
  const re = new RegExp(`<${tag}[^>]*\\b${attr}=["']([^"']+)["'][^>]*>`, 'i');
  const m = block.match(re);
  return m ? m[1].trim() : '';
}

function extractYoutubeId(link = ''): string | null {
  const m = link.match(/(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

function isBreakingHeadline(title: string, publishedAtIso: string): boolean {
  const lower = title.toLowerCase();
  if (/\b(breaking|urgent|just in|live:|full[- ]time|ft:|official:)\b/.test(lower)) {
    return true;
  }
  const ts = Date.parse(publishedAtIso);
  if (!Number.isNaN(ts)) {
    const ageMs = Date.now() - ts;
    return ageMs >= 0 && ageMs <= 2 * 60 * 60 * 1000;
  }
  return false;
}

function classifyNewsCategory(
  title: string,
  summary: string,
  fallback: NewsCategory
): NewsCategory {
  const text = `${title} ${summary}`.toLowerCase();
  if (
    /\b(ghana|accra|kumasi|black stars|tamale|takoradi|gfa|mahama|akufo|cedi)\b/.test(text) &&
    fallback === 'Ghana'
  ) {
    return 'Ghana';
  }
  if (
    /\b(premier league|champions league|la liga|serie a|bundesliga|fifa|uefa|afcon|football|soccer|striker|goalkeeper|transfer|fc|goal|matchday|epl)\b/.test(
      text
    )
  ) {
    return 'Football';
  }
  if (/\b(ai|apple|google|microsoft|startup|software|cyber|chip|iphone|android|tech)\b/.test(text)) {
    return 'Tech';
  }
  if (/\b(election|parliament|senate|president|minister|policy|government|diplomat|summit)\b/.test(text)) {
    return 'Politics';
  }
  if (/\b(movie|film|album|music|afrobeats|grammy|concert|actor|singer|celebrity|netflix)\b/.test(text)) {
    return 'Entertainment';
  }
  return fallback;
}

function stableNewsId(prefix: string, url: string, title: string): string {
  const raw = `${prefix}:${url || title}`;
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return `${prefix}-${hash.toString(36)}`;
}

async function fetchOneNewsRss(spec: NewsFeedSpec): Promise<AggregatedNewsArticle[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    const res = await fetch(spec.url, {
      headers: { 'User-Agent': 'LetChatFlow/3.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const xml = await res.text();
    const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];

    return blocks
      .slice(0, 8)
      .map((block) => {
        const title = decodeHtml(extractTag(block, 'title'));
        const rawLink =
          extractAttr(block, 'link', 'href') || decodeHtml(extractTag(block, 'link'));
        const articleUrl = isSafePublicHttpUrl(rawLink) ? rawLink.trim() : '';
        const rawDesc =
          extractTag(block, 'content:encoded') ||
          extractTag(block, 'description') ||
          extractTag(block, 'media:description') ||
          extractTag(block, 'summary');
        const summary = decodeHtml(rawDesc).slice(0, 320);
        const rawDate =
          extractTag(block, 'pubDate') ||
          extractTag(block, 'published') ||
          extractTag(block, 'updated');
        const publishedAt =
          rawDate && !Number.isNaN(Date.parse(rawDate))
            ? new Date(rawDate).toISOString()
            : new Date().toISOString();

        const ytId = extractYoutubeId(articleUrl);
        const inlineImgMatch = rawDesc.match(/<img[^>]+src=["']([^"']+)["']/i);
        const rawThumb =
          extractAttr(block, 'media:thumbnail', 'url') ||
          extractAttr(block, 'media:content', 'url') ||
          extractAttr(block, 'enclosure', 'url') ||
          (inlineImgMatch ? inlineImgMatch[1] : '') ||
          (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : '');
        const imageUrl = isSafePublicHttpUrl(rawThumb) ? rawThumb.trim() : '';
        const sourceTag = decodeHtml(extractTag(block, 'source'));
        const sourceName = sourceTag || spec.name;
        const category = classifyNewsCategory(title, summary, spec.category);

        return {
          id: stableNewsId(spec.category.toLowerCase(), articleUrl, title),
          title,
          summary: summary === title ? '' : summary,
          sourceName,
          category,
          imageUrl,
          videoUrl: ytId ? `https://www.youtube.com/embed/${ytId}` : null,
          articleUrl,
          publishedAt,
          isBreaking: isBreakingHeadline(title, publishedAt),
        };
      })
      .filter((item) => item.title.length > 0 && item.articleUrl.length > 0);
  } catch {
    return [];
  }
}

interface GNewsRawArticle {
  title?: string;
  description?: string;
  content?: string;
  url?: string;
  image?: string;
  publishedAt?: string;
  source?: { name?: string };
}

const gnewsCache = new Map<string, { articles: GNewsRawArticle[]; fetchedAt: number }>();
let gnewsQueue: Promise<void> = Promise.resolve();
let lastGnewsReqAt = 0;

async function fetchGNewsBatch(
  endpoint: 'top-headlines' | 'search',
  queryOrCat: string,
  mappedCategory: NewsCategory
): Promise<AggregatedNewsArticle[]> {
  const apiKey = process.env.GNEWS_API_KEY?.trim();
  if (!apiKey) return [];

  const cacheKey = `${endpoint}:${queryOrCat}`;
  const cached = gnewsCache.get(cacheKey);
  let rawList: GNewsRawArticle[] = [];

  if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) {
    rawList = cached.articles;
  } else {
    try {
      rawList = await new Promise<GNewsRawArticle[]>((resolve) => {
        gnewsQueue = gnewsQueue.then(async () => {
          const waitMs = Math.max(0, 1150 - (Date.now() - lastGnewsReqAt));
          if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
          lastGnewsReqAt = Date.now();
          const url =
            endpoint === 'search'
              ? `https://gnews.io/api/v4/search?q=${encodeURIComponent(queryOrCat)}&lang=en&max=8&apikey=${encodeURIComponent(apiKey)}`
              : `https://gnews.io/api/v4/top-headlines?category=${encodeURIComponent(queryOrCat)}&lang=en&max=8&apikey=${encodeURIComponent(apiKey)}`;
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 7000);
          try {
            const upstream = await fetch(url, { signal: controller.signal });
            clearTimeout(timer);
            if (!upstream.ok) {
              resolve([]);
              return;
            }
            const json = (await upstream.json()) as { articles?: GNewsRawArticle[] };
            const list = Array.isArray(json.articles) ? json.articles : [];
            gnewsCache.set(cacheKey, { articles: list, fetchedAt: Date.now() });
            resolve(list);
          } catch {
            clearTimeout(timer);
            resolve([]);
          }
        });
      });
    } catch {
      rawList = [];
    }
  }

  return rawList
    .filter((a) => Boolean(a.title) && isSafePublicHttpUrl(a.url))
    .map((a) => {
      const title = decodeHtml(a.title || '');
      const summary = decodeHtml(a.description || a.content || '').slice(0, 320);
      const publishedAt =
        a.publishedAt && !Number.isNaN(Date.parse(a.publishedAt))
          ? a.publishedAt
          : new Date().toISOString();
      const articleUrl = String(a.url || '');
      return {
        id: stableNewsId('gn', articleUrl, title),
        title,
        summary,
        sourceName: a.source?.name || 'GNews',
        category: classifyNewsCategory(title, summary, mappedCategory),
        imageUrl: isSafePublicHttpUrl(a.image) ? String(a.image) : '',
        videoUrl: null,
        articleUrl,
        publishedAt,
        isBreaking: isBreakingHeadline(title, publishedAt),
      };
    });
}

async function fetchYouTubeFootballHighlights(): Promise<AggregatedNewsArticle[]> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) return [];
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&order=date&maxResults=6&q=${encodeURIComponent(
      'football match highlights premier league champions league goals'
    )}&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      items?: {
        id?: { videoId?: string };
        snippet?: {
          title?: string;
          description?: string;
          channelTitle?: string;
          publishedAt?: string;
          thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
        };
      }[];
    };
    return (data.items || [])
      .filter((i) => i.id?.videoId && i.snippet?.title)
      .map((i) => {
        const videoId = i.id!.videoId!;
        const sn = i.snippet!;
        const title = decodeHtml(sn.title || 'Match Highlights');
        const publishedAt =
          sn.publishedAt && !Number.isNaN(Date.parse(sn.publishedAt))
            ? sn.publishedAt
            : new Date().toISOString();
        return {
          id: `yt-fb-${videoId}`,
          title,
          summary: decodeHtml(sn.description || '').slice(0, 260),
          sourceName: sn.channelTitle || 'YouTube Sport',
          category: 'Football' as NewsCategory,
          imageUrl:
            sn.thumbnails?.high?.url ||
            sn.thumbnails?.medium?.url ||
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          videoUrl: `https://www.youtube.com/embed/${videoId}`,
          articleUrl: `https://www.youtube.com/watch?v=${videoId}`,
          publishedAt,
          isBreaking: isBreakingHeadline(title, publishedAt),
        };
      });
  } catch {
    return [];
  }
}

async function requireSupabaseUser(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Invalid authorization token.' });
    return;
  }
  try {
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!userRes.ok) {
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }
    const user = (await userRes.json()) as {
      id?: string;
      email?: string;
      user_metadata?: { name?: string };
    };
    if (!user?.id) {
      res.status(401).json({ error: 'Invalid user session.' });
      return;
    }
    res.locals.supabaseUser = {
      id: user.id,
      email: user.email || '',
      name: typeof user.user_metadata?.name === 'string' ? user.user_metadata.name : '',
    };
    next();
  } catch {
    res.status(502).json({ error: 'Unable to verify authentication session.' });
  }
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/gif-asset/:id.svg', (req: Request, res: Response) => {
    const id = String(req.params.id || '').toLowerCase();
    const specs: Record<
      string,
      { bg1: string; bg2: string; emoji: string; label: string; motion: 'bounce' | 'pulse' | 'spin' | 'wiggle' }
    > = {
      aurora_vibe: { bg1: '#2A0845', bg2: '#6441A5', emoji: '✨', label: 'Aurora Vibe', motion: 'pulse' },
      laugh_rofl: { bg1: '#FF8008', bg2: '#FFC837', emoji: '🤣', label: 'ROFL', motion: 'wiggle' },
      heart_love: { bg1: '#DD2476', bg2: '#FF512F', emoji: '❤️', label: 'Big Love', motion: 'pulse' },
      fire_hype: { bg1: '#F12711', bg2: '#F5AF19', emoji: '🔥', label: 'On Fire', motion: 'bounce' },
      ghana_goal: { bg1: '#CE1126', bg2: '#006B3F', emoji: '🇬🇭', label: 'Ghana Goal!', motion: 'bounce' },
      party_boom: { bg1: '#4776E6', bg2: '#8E54E9', emoji: '🎉', label: 'Celebrate!', motion: 'spin' },
      thumbs_ok: { bg1: '#11998E', bg2: '#38EF7D', emoji: '👍', label: 'Sorted!', motion: 'bounce' },
      mind_blown: { bg1: '#3A1C71', bg2: '#D76D77', emoji: '🤯', label: 'No Way!', motion: 'wiggle' },
      cry_tears: { bg1: '#2193B0', bg2: '#6DD5ED', emoji: '😭', label: 'Too Funny', motion: 'wiggle' },
      crown_king: { bg1: '#B79891', bg2: '#94716B', emoji: '👑', label: 'Legend', motion: 'pulse' },
      football_win: { bg1: '#134E5E', bg2: '#71B280', emoji: '⚽', label: 'GOOOAL!', motion: 'spin' },
      medaase_hi: { bg1: '#0F2027', bg2: '#2C5364', emoji: '🙏', label: 'Medaase!', motion: 'pulse' },
    };
    const item = specs[id] || specs.aurora_vibe;
    const animTag =
      item.motion === 'bounce'
        ? `<animateTransform attributeName="transform" type="translate" values="0 4; 0 -10; 0 4" dur="0.9s" repeatCount="indefinite" />`
        : item.motion === 'wiggle'
          ? `<animateTransform attributeName="transform" type="rotate" values="-10 110 75; 10 110 75; -10 110 75" dur="0.7s" repeatCount="indefinite" />`
          : item.motion === 'spin'
            ? `<animateTransform attributeName="transform" type="scale" values="1;1.18;1" dur="0.9s" additive="sum" repeatCount="indefinite" />`
            : `<animateTransform attributeName="transform" type="scale" values="0.95;1.16;0.95" dur="1.1s" repeatCount="indefinite" />`;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="160" viewBox="0 0 220 160">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${item.bg1}" />
      <stop offset="100%" stop-color="${item.bg2}" />
    </linearGradient>
  </defs>
  <rect width="220" height="160" rx="18" fill="url(#g)" />
  <circle cx="38" cy="30" r="18" fill="rgba(255,255,255,0.12)">
    <animate attributeName="r" values="14;22;14" dur="2.2s" repeatCount="indefinite" />
  </circle>
  <circle cx="185" cy="128" r="24" fill="rgba(255,255,255,0.1)">
    <animate attributeName="r" values="18;28;18" dur="2.6s" repeatCount="indefinite" />
  </circle>
  <g transform="translate(110 74)">
    <g>
      ${item.motion === 'wiggle' ? `<animateTransform attributeName="transform" type="rotate" values="-12;12;-12" dur="0.65s" repeatCount="indefinite" />` : animTag}
      <text x="0" y="14" text-anchor="middle" font-size="56">${item.emoji}</text>
    </g>
  </g>
  <rect x="28" y="118" width="164" height="28" rx="14" fill="rgba(0,0,0,0.35)" />
  <text x="110" y="137" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="700" font-size="14" fill="#FFFFFF">${item.label}</text>
</svg>`;
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(svg);
  });

  app.get('/api/gifs/search', (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const catalog = [
      { id: 'aurora_vibe', title: 'Aurora Vibe', tags: 'aurora glow magic sparkle hello hi', url: '/api/gif-asset/aurora_vibe.svg' },
      { id: 'laugh_rofl', title: 'ROFL Laughing', tags: 'funny laugh lol haha rofl happy', url: '/api/gif-asset/laugh_rofl.svg' },
      { id: 'heart_love', title: 'Big Love', tags: 'love heart kiss romantic cute', url: '/api/gif-asset/heart_love.svg' },
      { id: 'fire_hype', title: 'On Fire', tags: 'fire lit hype cool awesome', url: '/api/gif-asset/fire_hype.svg' },
      { id: 'ghana_goal', title: 'Ghana Vibes', tags: 'ghana accra black stars kumasi win', url: '/api/gif-asset/ghana_goal.svg' },
      { id: 'party_boom', title: 'Party Celebrate', tags: 'party celebrate congrats birthday win', url: '/api/gif-asset/party_boom.svg' },
      { id: 'thumbs_ok', title: 'All Good', tags: 'ok yes thumbs up cool sorted', url: '/api/gif-asset/thumbs_ok.svg' },
      { id: 'mind_blown', title: 'Mind Blown', tags: 'wow omg shocked crazy', url: '/api/gif-asset/mind_blown.svg' },
      { id: 'cry_tears', title: 'Tears of Joy', tags: 'cry funny sad lol', url: '/api/gif-asset/cry_tears.svg' },
      { id: 'crown_king', title: 'Royal Legend', tags: 'king queen crown boss respect', url: '/api/gif-asset/crown_king.svg' },
      { id: 'football_win', title: 'Goal Celebration', tags: 'football soccer goal score match', url: '/api/gif-asset/football_win.svg' },
      { id: 'medaase_hi', title: 'Medaase Thanks', tags: 'thanks medaase bless please ghana', url: '/api/gif-asset/medaase_hi.svg' },
    ];
    const items = q
      ? catalog.filter((c) => c.title.toLowerCase().includes(q) || c.tags.includes(q))
      : catalog;
    res.json({ items });
  });

  function getAudiusAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'LetChatFlow/3.0',
    };
    const apiKey = process.env.AUDIUS_API_KEY?.trim();
    const bearer = process.env.AUDIUS_BEARER_TOKEN?.trim();
    if (apiKey) headers['x-api-key'] = apiKey;
    if (bearer) headers['Authorization'] = `Bearer ${bearer}`;
    return headers;
  }

  interface AudiusRawTrack {
    id?: string;
    title?: string;
    genre?: string;
    duration?: number;
    is_streamable?: boolean;
    artwork?: {
      '480x480'?: string;
      '150x150'?: string;
      '1000x1000'?: string;
    } | null;
    user?: { name?: string } | null;
  }

  app.get('/api/music/tracks', async (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    const category = String(req.query.category || 'Trending').trim().slice(0, 40);

    let upstreamUrl =
      'https://api.audius.co/v1/tracks/trending?limit=20&app_name=LetChatFLOW';
    if (q) {
      upstreamUrl = `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(q)}&limit=20&app_name=LetChatFLOW`;
    } else if (category && category !== 'All' && category !== 'Trending') {
      const genreMap: Record<string, string> = {
        'Hip Hop': 'Hip-Hop/Rap',
        Pop: 'Pop',
        Electronic: 'Electronic',
      };
      if (genreMap[category]) {
        upstreamUrl = `https://api.audius.co/v1/tracks/trending?genre=${encodeURIComponent(genreMap[category])}&limit=20&app_name=LetChatFLOW`;
      } else {
        upstreamUrl = `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(category)}&limit=20&app_name=LetChatFLOW`;
      }
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const upstream = await fetch(upstreamUrl, {
        headers: getAudiusAuthHeaders(),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!upstream.ok) {
        res.status(502).json({ tracks: [] });
        return;
      }
      const json = (await upstream.json()) as { data?: AudiusRawTrack[] };
      const rows = Array.isArray(json.data) ? json.data : [];
      const tracks = rows
        .filter((t) => {
          if (!t.id || !/^[a-zA-Z0-9_-]{2,40}$/.test(t.id)) return false;
          if (!t.title || !t.user?.name) return false;
          if (t.is_streamable === false) return false;
          const cover =
            t.artwork?.['480x480'] || t.artwork?.['150x150'] || t.artwork?.['1000x1000'] || '';
          return isSafePublicHttpUrl(cover);
        })
        .slice(0, 20)
        .map((t) => {
          const cover =
            t.artwork?.['480x480'] || t.artwork?.['150x150'] || t.artwork?.['1000x1000'] || '';
          const trackId = String(t.id);
          return {
            id: `audius_${trackId}`,
            audiusId: trackId,
            artist: String(t.user?.name || 'Artist'),
            title: String(t.title || 'Untitled'),
            category: q ? category || 'Search' : category || t.genre || 'Trending',
            cover,
            previewUrl: `/api/music/stream/${encodeURIComponent(trackId)}`,
            duration: Math.min(Number(t.duration) || 30, 30),
            source: 'Audius API',
            license: 'Audius Licensed Stream',
          };
        });
      res.json({ tracks });
    } catch {
      res.status(502).json({ tracks: [] });
    }
  });

  app.get('/api/music/stream/:trackId', async (req: Request, res: Response) => {
    const trackId = String(req.params.trackId || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,40}$/.test(trackId)) {
      res.status(400).json({ error: 'Invalid track ID.' });
      return;
    }

    const streamUrl = `https://api.audius.co/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=LetChatFLOW`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const upstream = await fetch(streamUrl, {
        headers: getAudiusAuthHeaders(),
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timer);

      const location = upstream.headers.get('location');
      if (location && isSafePublicHttpUrl(location)) {
        res.redirect(302, location);
        return;
      }

      if (upstream.ok) {
        const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
        res.setHeader('Content-Type', contentType);
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.send(buf);
        return;
      }
    } catch {
      // Fall through to discovery provider redirect
    }

    res.redirect(
      302,
      `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=LetChatFLOW`
    );
  });

  function isAllowedAudioStreamUrl(rawUrl: string, allowCdnStorageRedirect = false): boolean {
    if (!isSafePublicHttpUrl(rawUrl)) return false;
    try {
      const parsed = new URL(rawUrl.trim());
      const host = parsed.hostname.toLowerCase();
      if (
        host === 'audius.co' ||
        host.endsWith('.audius.co') ||
        host === 'archive.org' ||
        host.endsWith('.archive.org') ||
        host.endsWith('.supabase.co') ||
        host === 'res.cloudinary.com' ||
        host.endsWith('.audiusindex.org') ||
        host.endsWith('.staked.cloud') ||
        host.endsWith('.figment.io') ||
        host.endsWith('.monophonic.digital') ||
        host.endsWith('.open-audio-validator.com') ||
        host.endsWith('.theblueprint.xyz')
      ) {
        return true;
      }
      if (
        allowCdnStorageRedirect &&
        parsed.protocol === 'https:' &&
        (host.endsWith('.r2.cloudflarestorage.com') ||
          host.endsWith('.cloudflarestorage.com') ||
          host.endsWith('.amazonaws.com'))
      ) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  app.get('/api/stream', async (req: Request, res: Response) => {
    const rawParam = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawParam) {
      res.status(400).json({ error: 'No url' });
      return;
    }

    let currentUrl = rawParam;
    if (!isAllowedAudioStreamUrl(currentUrl, false)) {
      res.status(403).json({ error: 'Blocked host' });
      return;
    }

    try {
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);

      let upstream: globalThis.Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const parsedHost = new URL(currentUrl).hostname.toLowerCase();
        const isAudius = parsedHost === 'audius.co' || parsedHost.endsWith('.audius.co');
        const reqHeaders: Record<string, string> = {
          ...(isAudius ? getAudiusAuthHeaders() : {}),
          'User-Agent': 'LetChat/1.0',
          Accept: 'audio/*,*/*',
        };
        if (rangeHeader) {
          reqHeaders.Range = rangeHeader;
        }

        const resp = await fetch(currentUrl, {
          headers: reqHeaders,
          redirect: 'manual',
          signal: controller.signal,
        });

        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location) break;
          const resolvedNext = new URL(location, currentUrl).toString();
          if (!isAllowedAudioStreamUrl(resolvedNext, true)) {
            clearTimeout(timer);
            res.status(403).json({ error: 'Blocked redirect host' });
            return;
          }
          currentUrl = resolvedNext;
          continue;
        }

        upstream = resp;
        break;
      }

      clearTimeout(timer);

      if (!upstream || (!upstream.ok && upstream.status !== 206)) {
        res.status(upstream?.status || 502).json({ error: 'Upstream failed' });
        return;
      }

      const contentLength = Number(upstream.headers.get('content-length') || 0);
      if (contentLength > 25 * 1024 * 1024) {
        res.status(413).json({ error: 'Audio stream exceeds size limit' });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
      const contentRange = upstream.headers.get('content-range');
      const acceptRanges = upstream.headers.get('accept-ranges');

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Access-Control-Allow-Origin', '*');

      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).json({ error: 'Proxy failed' });
    }
  });

async function fetchTmdbEntertainmentNews(): Promise<AggregatedNewsArticle[]> {
  const apiKey = process.env.TMDB_API_KEY?.trim();
  const token = process.env.TMDB_ACCESS_TOKEN?.trim();
  if (!apiKey && !token) return [];
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const url = token
      ? 'https://api.themoviedb.org/3/trending/movie/week?language=en-US'
      : `https://api.themoviedb.org/3/trending/movie/week?api_key=${encodeURIComponent(apiKey!)}&language=en-US`;
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: {
        id?: number;
        title?: string;
        overview?: string;
        backdrop_path?: string | null;
        poster_path?: string | null;
        release_date?: string;
        vote_average?: number;
      }[];
    };
    return (json.results || []).slice(0, 6).map((m) => {
      const title = `Trending Movie: ${decodeHtml(m.title || 'New Release')}`;
      const imgPath = m.backdrop_path || m.poster_path;
      const publishedAt =
        m.release_date && !Number.isNaN(Date.parse(m.release_date))
          ? new Date(m.release_date).toISOString()
          : new Date().toISOString();
      return {
        id: `tmdb-${m.id || stableNewsId('tmdb', title, title)}`,
        title,
        summary: decodeHtml(m.overview || '').slice(0, 260),
        sourceName: m.vote_average ? `TMDB · ★ ${m.vote_average.toFixed(1)}` : 'TMDB Trending',
        category: 'Entertainment' as NewsCategory,
        imageUrl: imgPath ? `https://image.tmdb.org/t/p/w780${imgPath}` : '',
        videoUrl: null,
        articleUrl: `https://www.themoviedb.org/movie/${m.id || ''}`,
        publishedAt,
        isBreaking: false,
      };
    });
  } catch {
    return [];
  }
}

  // Real Aggregated News Feed for Moments > News tab (10-min cache + category filter)
  app.get('/api/news/feed', async (req: Request, res: Response) => {
    const forceRefresh = req.query.refresh === '1';
    const requestedCategory = String(req.query.category || 'All').trim();
    const filterItems = (list: AggregatedNewsArticle[]) =>
      !requestedCategory || requestedCategory === 'All'
        ? list
        : list.filter((it) => it.category.toLowerCase() === requestedCategory.toLowerCase());

    if (!forceRefresh && cachedNewsFeed && Date.now() - cachedNewsFeed.fetchedAt < NEWS_CACHE_TTL_MS) {
      const filtered = filterItems(cachedNewsFeed.items);
      res.json({
        items: filtered,
        articles: filtered,
        fetchedAt: new Date(cachedNewsFeed.fetchedAt).toISOString(),
      });
      return;
    }

    const [rssResults, gWorld, gSports, gTech, gEnt, gGhana, ytFootball, tmdbEnt] = await Promise.all([
      Promise.all(NEWS_RSS_FEEDS.map(fetchOneNewsRss)),
      fetchGNewsBatch('top-headlines', 'world', 'Global'),
      fetchGNewsBatch('search', 'football premier league champions league', 'Football'),
      fetchGNewsBatch('top-headlines', 'technology', 'Tech'),
      fetchGNewsBatch('top-headlines', 'entertainment', 'Entertainment'),
      fetchGNewsBatch('search', 'Ghana news', 'Ghana'),
      fetchYouTubeFootballHighlights(),
      fetchTmdbEntertainmentNews(),
    ]);

    const seenTitles = new Set<string>();
    const items = [
      ...ytFootball,
      ...tmdbEnt,
      ...gGhana,
      ...gSports,
      ...gWorld,
      ...gTech,
      ...gEnt,
      ...rssResults.flat(),
    ]
      .filter((item) => {
        const key = item.title.toLowerCase().slice(0, 64);
        if (seenTitles.has(key)) return false;
        seenTitles.add(key);
        return true;
      })
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
      .slice(0, 90);

    cachedNewsFeed = { items, fetchedAt: Date.now() };
    const filtered = filterItems(items);
    res.json({
      items: filtered,
      articles: filtered,
      fetchedAt: new Date(cachedNewsFeed.fetchedAt).toISOString(),
    });
  });

  // Safe In-App Full Article Reader Proxy (validates public URL & blocks private IPs)
  app.get('/api/news/article', async (req: Request, res: Response) => {
    const targetUrl = String(req.query.url || '').trim();
    if (!isSafePublicHttpUrl(targetUrl)) {
      res.status(400).json({ error: 'Invalid article URL.' });
      return;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const upstream = await fetch(targetUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; LetChatFlowReader/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!upstream.ok) {
        res.status(502).json({ error: 'Unable to load full article.' });
        return;
      }

      const html = (await upstream.text()).slice(0, 500_000);
      const cleanedHtml = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');

      const paragraphs = Array.from(cleanedHtml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi))
        .map((m) => decodeHtml(m[1]))
        .filter((p) => p.length >= 45 && !/^(cookie|subscribe|sign up|advertisement)/i.test(p))
        .slice(0, 22);

      const ogImgMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
      const leadImage =
        ogImgMatch && isSafePublicHttpUrl(ogImgMatch[1]) ? ogImgMatch[1] : '';

      res.json({
        paragraphs,
        leadImage,
        imageUrl: leadImage,
      });
    } catch {
      res.status(502).json({ error: 'Article reader timed out.' });
    }
  });

  // Dynamic Metered TURN/STUN ICE servers (supports MTN / Telecel Ghana mobile data)
  let cachedIce: { iceServers: RTCIceServer[]; fetchedAt: number; cacheKey: string } | null = null;
  app.get('/api/metered/ice', requireSupabaseUser, async (_req: Request, res: Response) => {
    const baseStun: RTCIceServer[] = [
      { urls: 'stun:stun.metered.ca:80' },
      { urls: 'stun:stun.l.google.com:19302' },
    ];

    const domain = (
      process.env.METERED_DOMAIN ||
      process.env.VITE_METERED_DOMAIN ||
      'letchat_ghana-123.metered.live'
    ).trim();
    const apiKey = (
      process.env.METERED_API_KEY ||
      process.env.VITE_METERED_API_KEY ||
      ''
    ).trim();
    const turnUser = (process.env.METERED_TURN_USERNAME || '').trim();
    const turnCred = (process.env.METERED_TURN_CREDENTIAL || '').trim();
    const cacheKey = `${domain}:${apiKey.slice(0, 8)}`;

    if (cachedIce && cachedIce.cacheKey === cacheKey && Date.now() - cachedIce.fetchedAt < 5 * 60 * 1000) {
      res.json({ iceServers: cachedIce.iceServers });
      return;
    }

    let collected: RTCIceServer[] = [...baseStun];

    if (domain && apiKey) {
      try {
        const cleanDomain = domain.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const iceRes = await fetch(
          `https://${cleanDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`,
          { signal: controller.signal }
        );
        clearTimeout(timer);
        if (iceRes.ok) {
          const parsed = (await iceRes.json()) as unknown;
          if (Array.isArray(parsed) && parsed.length > 0) {
            const validServers = parsed.filter(
              (entry): entry is RTCIceServer =>
                Boolean(entry) && typeof (entry as { urls?: unknown }).urls !== 'undefined'
            );
            if (validServers.length > 0) {
              collected = [...baseStun, ...validServers];
            }
          }
        }
      } catch {
        // Fall through to configured TURN env credentials if API call fails
      }
    }

    if (turnUser && turnCred) {
      const hasTurn80 = collected.some(
        (s) =>
          (typeof s.urls === 'string' && s.urls.includes('global.turn.metered.ca:80')) ||
          (Array.isArray(s.urls) && s.urls.some((u) => u.includes('global.turn.metered.ca:80')))
      );
      if (!hasTurn80) {
        collected.push(
          {
            urls: 'turn:global.turn.metered.ca:80',
            username: turnUser,
            credential: turnCred,
          },
          {
            urls: 'turn:global.turn.metered.ca:80?transport=tcp',
            username: turnUser,
            credential: turnCred,
          },
          {
            urls: 'turns:global.turn.metered.ca:443?transport=tcp',
            username: turnUser,
            credential: turnCred,
          }
        );
      }
    }

    if (collected.length > baseStun.length) {
      cachedIce = { iceServers: collected, fetchedAt: Date.now(), cacheKey };
    }
    res.json({ iceServers: collected });
  });

  app.post('/api/account/delete', requireSupabaseUser, async (req: Request, res: Response) => {
    const authUser = res.locals.supabaseUser as { id: string } | undefined;
    if (!authUser?.id) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const callerBearer = req.headers.authorization?.slice(7).trim() || '';
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    const authHeaderKey = serviceRoleKey || callerBearer;
    const apiKey = serviceRoleKey || SUPABASE_ANON_KEY;

    const restHeaders = {
      apikey: apiKey,
      Authorization: `Bearer ${authHeaderKey}`,
      'Content-Type': 'application/json',
    };

    const rawUserId = String(authUser.id || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawUserId)) {
      res.status(400).json({ error: 'Invalid user identifier.' });
      return;
    }
    const userId = encodeURIComponent(rawUserId);
    const deletions = [
      `calls?or=(caller_id.eq.${userId},receiver_id.eq.${userId})`,
      `messages?or=(sender_id.eq.${userId},receiver_id.eq.${userId})`,
      `friends?or=(user_id.eq.${userId},friend_id.eq.${userId})`,
      `follows?or=(follower_id.eq.${userId},following_id.eq.${userId})`,
      `moment_saves?user_id=eq.${userId}`,
      `moment_likes?user_id=eq.${userId}`,
      `moment_comments?user_id=eq.${userId}`,
      `moments?user_id=eq.${userId}`,
      `news_likes?user_id=eq.${userId}`,
      `news_comments?user_id=eq.${userId}`,
      `group_messages?sender_id=eq.${userId}`,
      `group_members?user_id=eq.${userId}`,
      `chat_members?user_id=eq.${userId}`,
      `profiles?id=eq.${userId}`,
    ];

    try {
      await Promise.all(
        deletions.map((queryPath) =>
          fetch(`${SUPABASE_URL}/rest/v1/${queryPath}`, {
            method: 'DELETE',
            headers: restHeaders,
          }).catch(() => null)
        )
      );

      if (serviceRoleKey) {
        await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
          method: 'DELETE',
          headers: restHeaders,
        }).catch(() => null);
      }

      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete user data completely.' });
    }
  });

  app.get('/pwabuilder-sw.js', (_req: Request, res: Response) => {
    const publicSw = path.resolve(process.cwd(), 'public', 'pwabuilder-sw.js');
    const distSw = path.resolve(process.cwd(), 'dist', 'pwabuilder-sw.js');
    const swPath = fs.existsSync(publicSw) ? publicSw : distSw;
    if (!fs.existsSync(swPath)) {
      res.status(404).type('application/javascript').send('// Service worker not found');
      return;
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Service-Worker-Allowed', '/');
    res.sendFile(swPath);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LetChat FLOW server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp();
