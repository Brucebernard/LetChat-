import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import nodemailer from 'nodemailer';

const LETCHAT_CONFIRM_EMAIL_SUBJECT = 'LetChat FLOW - Your 6-Digit Verification Code';
const LETCHAT_LOGIN_CODE_SUBJECT = 'LetChat FLOW - Your 6-Digit Sign-In Code';
const RESEND_SMTP_SETTINGS = {
  host: 'smtp.resend.com',
  port: 465,
  secure: true,
  username: 'resend',
} as const;

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildVerificationCodeEmailHtml(params: {
  code: string;
  headline?: string;
  description?: string;
}): string {
  const safeCode = escapeHtmlText(params.code);
  const safeHeadline = escapeHtmlText(
    params.headline || 'Your 6-Digit LetChat Verification Code'
  );
  const safeDesc = escapeHtmlText(
    params.description ||
      'Enter this 6-digit verification code in LetChat to verify your email and open your Chats.'
  );
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeHeadline}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#06090F;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#FFFFFF;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#06090F;padding:36px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background:linear-gradient(180deg,#121A24 0%,#0B1017 100%);background-color:#0E151D;border:1px solid rgba(16,185,129,0.38);border-radius:24px;overflow:hidden;box-shadow:0 20px 44px rgba(0,0,0,0.55);">
            <tr>
              <td style="height:3px;background:linear-gradient(90deg,#059669,#34D399,#10B981);font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td align="center" style="padding:36px 32px 18px 32px;">
                <div style="display:inline-block;padding:8px 16px;border-radius:999px;background-color:rgba(16,185,129,0.14);border:1px solid rgba(52,211,153,0.42);color:#34D399;font-size:12px;font-weight:800;letter-spacing:1.6px;text-transform:uppercase;">
                  LetChat FLOW
                </div>
                <h1 style="margin:20px 0 10px 0;font-size:24px;line-height:1.3;font-weight:800;color:#FFFFFF;letter-spacing:-0.3px;">
                  ${safeHeadline}
                </h1>
                <p style="margin:0;font-size:15px;line-height:1.6;color:#CBD5E1;">
                  ${safeDesc}
                </p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:14px 32px 26px 32px;">
                <div style="display:inline-block;padding:20px 34px;border-radius:20px;background:linear-gradient(135deg,rgba(16,185,129,0.18) 0%,rgba(5,150,105,0.28) 100%);border:2px solid rgba(52,211,153,0.6);box-shadow:0 12px 28px rgba(16,185,129,0.24);">
                  <span style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:36px;line-height:1.1;font-weight:900;letter-spacing:10px;color:#34D399;">
                    ${safeCode}
                  </span>
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 26px 32px;">
                <div style="padding:14px 16px;border-radius:14px;background-color:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09);font-size:13px;line-height:1.5;color:#94A3B8;text-align:center;">
                  Return to LetChat and enter this <strong style="color:#FFFFFF;">6-digit verification code</strong> to open your Chats.
                </div>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:16px 32px 28px 32px;border-top:1px solid rgba(255,255,255,0.08);font-size:12px;line-height:1.5;color:#64748B;">
                LetChat FLOW · 18+ Private Messaging<br />
                If you did not request this code, you can safely ignore this email.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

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

  // =====================================================================
  // Resend Custom SMTP + Supabase Auth Email Confirmation Endpoints
  // =====================================================================
  const emailConfirmCooldownMap = new Map<string, number>();
  const ipConfirmWindowMap = new Map<string, { count: number; resetAt: number }>();
  const EMAIL_CONFIRM_COOLDOWN_MS = 45_000;
  const IP_WINDOW_MS = 15 * 60 * 1000;
  const IP_MAX_EMAIL_REQS = 15;

  function checkEmailSendRateLimit(req: Request, cleanEmail: string): string | null {
    const now = Date.now();
    const lastForEmail = emailConfirmCooldownMap.get(cleanEmail) || 0;
    const waitMs = EMAIL_CONFIRM_COOLDOWN_MS - (now - lastForEmail);
    if (waitMs > 0) {
      return `Please wait ${Math.ceil(waitMs / 1000)} seconds before requesting another email.`;
    }
    const clientIp = String(
      (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
        req.socket.remoteAddress ||
        'unknown'
    );
    const ipEntry = ipConfirmWindowMap.get(clientIp);
    if (ipEntry && now < ipEntry.resetAt) {
      if (ipEntry.count >= IP_MAX_EMAIL_REQS) {
        return 'Too many confirmation email requests. Please try again in a few minutes.';
      }
      ipEntry.count += 1;
    } else {
      ipConfirmWindowMap.set(clientIp, { count: 1, resetAt: now + IP_WINDOW_MS });
    }
    return null;
  }

  const PRODUCTION_APP_ORIGIN = (
    process.env.APP_PUBLIC_URL || 'https://let-chat-ten.vercel.app'
  ).replace(/\/+$/, '');
  const DEFAULT_AUTH_CALLBACK_URL = `${PRODUCTION_APP_ORIGIN}/auth/callback`;

  function resolveSafeRedirectUrl(req: Request, rawRedirectTo?: unknown): string {
    const allowedOrigins = new Set<string>([PRODUCTION_APP_ORIGIN]);
    const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').trim();
    if (
      forwardedHost &&
      !forwardedHost.toLowerCase().includes('localhost') &&
      !forwardedHost.startsWith('127.0.0.1')
    ) {
      const proto = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : 'https';
      allowedOrigins.add(`${proto}://${forwardedHost}`);
    }

    if (typeof rawRedirectTo === 'string' && rawRedirectTo.trim()) {
      try {
        const parsed = new URL(rawRedirectTo.trim());
        if (
          (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
          allowedOrigins.has(parsed.origin)
        ) {
          return `${parsed.origin}/auth/callback`;
        }
      } catch {
        // Ignore invalid redirect URL and fall back to DEFAULT_AUTH_CALLBACK_URL
      }
    }
    return DEFAULT_AUTH_CALLBACK_URL;
  }

  const BLOCKED_SYNTHETIC_DOMAINS = new Set([
    'letchat.app',
    'letchat.local',
    'example.com',
    'example.org',
    'example.net',
    'test.com',
    'localhost',
  ]);

  function isValidServerEmail(raw: string): boolean {
    const clean = raw.trim();
    return clean.includes('@') && clean.includes('.') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
  }

  function isBlockedSyntheticServerEmail(raw: string): boolean {
    const clean = raw.trim().toLowerCase();
    const atIdx = clean.lastIndexOf('@');
    if (atIdx < 0) return false;
    const domain = clean.slice(atIdx + 1);
    return BLOCKED_SYNTHETIC_DOMAINS.has(domain) || domain.endsWith('.letchat.app');
  }

  function isAtLeast18Server(dobString: string): boolean {
    const match = dobString.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return false;
    const checkDate = new Date(Date.UTC(year, month - 1, day));
    if (
      checkDate.getUTCFullYear() !== year ||
      checkDate.getUTCMonth() !== month - 1 ||
      checkDate.getUTCDate() !== day
    ) {
      return false;
    }
    const now = new Date();
    let age = now.getFullYear() - year;
    const mDiff = now.getMonth() + 1 - month;
    if (mDiff < 0 || (mDiff === 0 && now.getDate() < day)) age -= 1;
    return age >= 18;
  }

  async function sendVerificationCodeViaResend(params: {
    to: string;
    code: string;
    subject?: string;
    headline?: string;
    description?: string;
  }): Promise<void> {
    const smtpHost = (process.env.SMTP_HOST || RESEND_SMTP_SETTINGS.host).trim();
    const smtpPort = Number(process.env.SMTP_PORT || RESEND_SMTP_SETTINGS.port) || 465;
    const smtpUser = (process.env.SMTP_USER || RESEND_SMTP_SETTINGS.username).trim();
    const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
    const smtpPass = (process.env.SMTP_PASS || resendApiKey).trim();
    const fromAddress = (
      process.env.RESEND_FROM_EMAIL || 'LetChat <onboarding@resend.dev>'
    ).trim();

    if (!smtpPass) {
      throw new Error('Resend SMTP credentials are not configured.');
    }

    const emailSubject = params.subject || LETCHAT_CONFIRM_EMAIL_SUBJECT;
    const html = buildVerificationCodeEmailHtml({
      code: params.code,
      headline: params.headline,
      description: params.description,
    });
    const text = `${emailSubject}\n\nYour 6-digit verification code for LetChat FLOW is: ${params.code}\n\nEnter this code in the LetChat app to continue straight to Chats.\n`;

    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
      });

      await transporter.sendMail({
        from: fromAddress,
        to: params.to,
        subject: emailSubject,
        html,
        text,
      });
      return;
    } catch (smtpErr) {
      if (!resendApiKey) {
        throw smtpErr;
      }
    }

    const apiRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [params.to],
        subject: emailSubject,
        html,
        text,
      }),
    });
    if (!apiRes.ok) {
      const detail = await apiRes.text().catch(() => '');
      throw new Error(`Resend delivery failed (${apiRes.status}): ${detail || 'Check Resend API key and sender domain.'}`);
    }
  }

  function extractOtpCode(payload: {
    email_otp?: string;
    properties?: { email_otp?: string };
  }): string {
    const raw = String(payload.properties?.email_otp || payload.email_otp || '').trim();
    return /^\d{6}$/.test(raw) ? raw : '';
  }

  app.get('/api/auth/smtp-status', (_req: Request, res: Response) => {
    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const smtpPass = (process.env.SMTP_PASS || process.env.RESEND_API_KEY || '').trim();
    res.json({
      customSmtpConfigured: Boolean(serviceRoleKey && smtpPass),
      smtpHost: RESEND_SMTP_SETTINGS.host,
      smtpPort: RESEND_SMTP_SETTINGS.port,
    });
  });

  app.post('/api/auth/signup-confirm', async (req: Request, res: Response) => {
    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const mailSecret = (process.env.SMTP_PASS || process.env.RESEND_API_KEY || '').trim();
    if (!serviceRoleKey || !mailSecret) {
      res.json({ handledByServer: false });
      return;
    }

    const body = (req.body || {}) as {
      fullName?: string;
      email?: string;
      password?: string;
      dateOfBirth?: string;
      username?: string;
      redirectTo?: string;
    };

    const cleanName = String(body.fullName || '').trim();
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const dateOfBirth = String(body.dateOfBirth || '').trim();
    const cleanUsername = String(body.username || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 24);

    if (!cleanName) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (!isValidServerEmail(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (isBlockedSyntheticServerEmail(cleanEmail)) {
      res.status(400).json({
        error: 'Please use a real email address (like Gmail, Yahoo, or iCloud). Fake @letchat.app emails are not allowed.',
      });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    if (!isAtLeast18Server(dateOfBirth)) {
      res.status(400).json({ error: 'You must be at least 18 years old to create a LetChat account.' });
      return;
    }

    const rateErr = checkEmailSendRateLimit(req, cleanEmail);
    if (rateErr) {
      res.status(429).json({ error: rateErr });
      return;
    }

    const safeRedirectTo = resolveSafeRedirectUrl(req, body.redirectTo);

    try {
      const linkRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
        method: 'POST',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'signup',
          email: cleanEmail,
          password,
          data: {
            username: cleanUsername || undefined,
            display_name: cleanName,
            name: cleanName,
            full_name: cleanName,
            date_of_birth: dateOfBirth,
          },
          redirect_to: safeRedirectTo,
        }),
      });

      const linkPayload = (await linkRes.json().catch(() => ({}))) as {
        msg?: string;
        message?: string;
        error?: string;
        error_description?: string;
        email_otp?: string;
        properties?: { email_otp?: string };
      };

      if (!linkRes.ok) {
        const rawErr =
          linkPayload.msg ||
          linkPayload.message ||
          linkPayload.error_description ||
          linkPayload.error ||
          'Unable to create verification code.';
        if (/already.*registered|already.*exists|email_exists/i.test(rawErr)) {
          res.status(409).json({
            error: 'An account with this email already exists. Please log in instead.',
          });
          return;
        }
        res.status(400).json({ error: rawErr });
        return;
      }

      const otpCode = extractOtpCode(linkPayload);
      if (!otpCode) {
        res.status(502).json({ error: 'Supabase did not return a 6-digit verification code.' });
        return;
      }

      await sendVerificationCodeViaResend({
        to: cleanEmail,
        code: otpCode,
        subject: LETCHAT_CONFIRM_EMAIL_SUBJECT,
        headline: 'Welcome to LetChat - Verify Your Email',
        description:
          'Enter this 6-digit verification code in LetChat to activate your account and land straight in Chats.',
      });

      emailConfirmCooldownMap.set(cleanEmail, Date.now());
      res.json({ handledByServer: true, sent: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to send verification code via Resend.',
      });
    }
  });

  app.post('/api/auth/resend-confirmation', async (req: Request, res: Response) => {
    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const mailSecret = (process.env.SMTP_PASS || process.env.RESEND_API_KEY || '').trim();
    if (!serviceRoleKey || !mailSecret) {
      res.json({ handledByServer: false });
      return;
    }

    const body = (req.body || {}) as {
      email?: string;
      redirectTo?: string;
    };
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    if (!isValidServerEmail(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const rateErr = checkEmailSendRateLimit(req, cleanEmail);
    if (rateErr) {
      res.status(429).json({ error: rateErr });
      return;
    }

    const safeRedirectTo = resolveSafeRedirectUrl(req, body.redirectTo);

    try {
      const linkRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
        method: 'POST',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'magiclink',
          email: cleanEmail,
          redirect_to: safeRedirectTo,
        }),
      });

      const linkPayload = (await linkRes.json().catch(() => ({}))) as {
        msg?: string;
        message?: string;
        error?: string;
        email_otp?: string;
        email_confirmed_at?: string | null;
        user?: { email_confirmed_at?: string | null };
        properties?: { email_otp?: string };
      };

      if (!linkRes.ok) {
        const rawErr =
          linkPayload.msg ||
          linkPayload.message ||
          linkPayload.error ||
          'Unable to generate verification code.';
        res.status(400).json({ error: rawErr });
        return;
      }

      if (linkPayload.email_confirmed_at || linkPayload.user?.email_confirmed_at) {
        res.json({ handledByServer: true, alreadyConfirmed: true, sent: false });
        return;
      }

      const otpCode = extractOtpCode(linkPayload);
      if (!otpCode) {
        res.status(502).json({ error: 'Supabase did not return a 6-digit verification code.' });
        return;
      }

      await sendVerificationCodeViaResend({
        to: cleanEmail,
        code: otpCode,
        subject: LETCHAT_CONFIRM_EMAIL_SUBJECT,
        headline: 'Your 6-Digit LetChat Verification Code',
        description:
          'Enter this 6-digit verification code in LetChat to verify your email and open your Chats.',
      });

      emailConfirmCooldownMap.set(cleanEmail, Date.now());
      res.json({ handledByServer: true, sent: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to resend verification code via Resend.',
      });
    }
  });

  const handleSendLoginCode = async (req: Request, res: Response) => {
    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const mailSecret = (process.env.SMTP_PASS || process.env.RESEND_API_KEY || '').trim();
    if (!serviceRoleKey || !mailSecret) {
      res.json({ handledByServer: false });
      return;
    }

    const body = (req.body || {}) as {
      email?: string;
      redirectTo?: string;
    };
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    if (!isValidServerEmail(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (isBlockedSyntheticServerEmail(cleanEmail)) {
      res.status(400).json({
        error: 'Verification codes require a real email address (Gmail, Yahoo, iCloud).',
      });
      return;
    }

    const rateErr = checkEmailSendRateLimit(req, cleanEmail);
    if (rateErr) {
      res.status(429).json({ error: rateErr });
      return;
    }

    const safeRedirectTo = resolveSafeRedirectUrl(req, body.redirectTo);

    try {
      const linkRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
        method: 'POST',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'magiclink',
          email: cleanEmail,
          redirect_to: safeRedirectTo,
        }),
      });

      const linkPayload = (await linkRes.json().catch(() => ({}))) as {
        msg?: string;
        message?: string;
        error?: string;
        email_otp?: string;
        properties?: { email_otp?: string };
      };

      if (!linkRes.ok) {
        const rawErr =
          linkPayload.msg ||
          linkPayload.message ||
          linkPayload.error ||
          'Unable to generate sign-in code.';
        res.status(400).json({ error: rawErr });
        return;
      }

      const otpCode = extractOtpCode(linkPayload);
      if (!otpCode) {
        res.status(502).json({ error: 'Supabase did not return a 6-digit verification code.' });
        return;
      }

      await sendVerificationCodeViaResend({
        to: cleanEmail,
        code: otpCode,
        subject: LETCHAT_LOGIN_CODE_SUBJECT,
        headline: 'Your 6-Digit Sign-In Code',
        description:
          'Enter this 6-digit verification code on the LetChat sign-in screen to open your Chats right away.',
      });

      emailConfirmCooldownMap.set(cleanEmail, Date.now());
      res.json({ handledByServer: true, sent: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to send 6-digit code via Resend.',
      });
    }
  };

  app.post('/api/auth/send-login-code', handleSendLoginCode);
  app.post('/api/auth/magic-link', handleSendLoginCode);

  app.post('/api/account/change-email', requireSupabaseUser, async (req: Request, res: Response) => {
    const authUser = res.locals.supabaseUser as { id?: string; email?: string } | undefined;
    if (!authUser?.id) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const body = (req.body || {}) as { newEmail?: string; redirectTo?: string };
    const cleanNewEmail = String(body.newEmail || '').trim().toLowerCase();
    if (!isValidServerEmail(cleanNewEmail) || isBlockedSyntheticServerEmail(cleanNewEmail)) {
      res.status(400).json({
        error: 'Please enter a valid real email address (e.g. Gmail, Yahoo, iCloud).',
      });
      return;
    }

    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!serviceRoleKey) {
      res.json({ handledByServer: false });
      return;
    }

    const rawUserId = String(authUser.id).trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawUserId)) {
      res.status(400).json({ error: 'Invalid user identifier.' });
      return;
    }

    const currentEmail = String(authUser.email || '').trim().toLowerCase();
    const safeRedirectTo = resolveSafeRedirectUrl(req, body.redirectTo);

    try {
      // If migrating off a legacy @letchat.app placeholder email, migrate directly if not taken
      if (isBlockedSyntheticServerEmail(currentEmail)) {
        const updateRes = await fetch(
          `${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(rawUserId)}`,
          {
            method: 'PUT',
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              email: cleanNewEmail,
              email_confirm: true,
              user_metadata: {
                email: cleanNewEmail,
                email_verified: true,
              },
            }),
          }
        );
        if (!updateRes.ok) {
          const errBody = (await updateRes.json().catch(() => ({}))) as {
            msg?: string;
            message?: string;
            error?: string;
          };
          res.status(400).json({
            error:
              errBody.msg ||
              errBody.message ||
              errBody.error ||
              'Unable to migrate email address.',
          });
          return;
        }

        const patchBody: Record<string, unknown> = { email: cleanNewEmail };
        if (cleanNewEmail === 'brucebernard635@gmail.com') {
          patchBody.is_verified = true;
          patchBody.role = 'admin';
        }
        const patchRes = await fetch(
          `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(rawUserId)}`,
          {
            method: 'PATCH',
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(patchBody),
          }
        ).catch(() => null);

        if (patchRes && !patchRes.ok && cleanNewEmail === 'brucebernard635@gmail.com') {
          await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(rawUserId)}`, {
            method: 'PATCH',
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ is_verified: true, role: 'admin' }),
          }).catch(() => undefined);
        }

        res.json({ handledByServer: true, migratedDirectly: true });
        return;
      }

      const mailSecret = (process.env.SMTP_PASS || process.env.RESEND_API_KEY || '').trim();
      if (!mailSecret) {
        res.json({ handledByServer: false });
        return;
      }

      const linkRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
        method: 'POST',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'email_change_new',
          email: currentEmail,
          new_email: cleanNewEmail,
          redirect_to: safeRedirectTo,
        }),
      });

      if (!linkRes.ok) {
        res.json({ handledByServer: false });
        return;
      }

      const linkPayload = (await linkRes.json().catch(() => ({}))) as {
        email_otp?: string;
        properties?: { email_otp?: string };
      };
      const otpCode = extractOtpCode(linkPayload);
      if (!otpCode) {
        res.json({ handledByServer: false });
        return;
      }

      await sendVerificationCodeViaResend({
        to: cleanNewEmail,
        code: otpCode,
        subject: 'LetChat FLOW - Confirm Your New Email Code',
        headline: 'Your 6-Digit Email Change Code',
        description: 'Enter this 6-digit verification code in LetChat to confirm your new email address.',
      });
      res.json({ handledByServer: true, migratedDirectly: false });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to update email address.',
      });
    }
  });

  app.post('/api/admin/toggle-verified', requireSupabaseUser, async (req: Request, res: Response) => {
    const authUser = res.locals.supabaseUser as { id?: string; email?: string } | undefined;
    if (!authUser?.id) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const callerBearer = req.headers.authorization?.slice(7).trim() || '';
    const authKey = serviceRoleKey || callerBearer;
    const apiKey = serviceRoleKey || SUPABASE_ANON_KEY;

    const callerId = String(authUser.id).trim();
    const callerEmail = String(authUser.email || '').trim().toLowerCase();

    // Verify caller has admin role (or is the owner account)
    let callerIsAdmin = callerEmail === 'brucebernard635@gmail.com';
    if (!callerIsAdmin) {
      const roleRes = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(callerId)}&select=role,username&limit=1`,
        {
          headers: {
            apikey: apiKey,
            Authorization: `Bearer ${authKey}`,
          },
        }
      ).catch(() => null);
      if (roleRes?.ok) {
        const rows = (await roleRes.json().catch(() => [])) as Array<{
          role?: string;
          username?: string;
        }>;
        const first = rows?.[0];
        if (first?.role === 'admin' || first?.username?.toLowerCase() === 'brucebernard635') {
          callerIsAdmin = true;
        }
      }
    }

    if (!callerIsAdmin) {
      res.status(403).json({ error: 'Admin privileges required.' });
      return;
    }

    const body = (req.body || {}) as { targetUserId?: string; isVerified?: boolean };
    const targetUserId = String(body.targetUserId || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetUserId)) {
      res.status(400).json({ error: 'Valid target user ID is required.' });
      return;
    }
    if (typeof body.isVerified !== 'boolean') {
      res.status(400).json({ error: 'isVerified boolean is required.' });
      return;
    }

    if (!serviceRoleKey) {
      res.json({ handledByServer: false });
      return;
    }

    try {
      const patchRes = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(targetUserId)}`,
        {
          method: 'PATCH',
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ is_verified: body.isVerified }),
        }
      );
      if (!patchRes.ok) {
        const detail = await patchRes.text().catch(() => '');
        res.status(400).json({ error: detail || 'Failed to update verification badge.' });
        return;
      }
      res.json({ handledByServer: true, isVerified: body.isVerified });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update verification badge.',
      });
    }
  });

  const SEED_PLACEHOLDER_NAMES = new Set(['letchat', 'letchat_seed', 'letchat_official', 'letchat_app']);

  async function linkAndRepairOwnerAccount(
    serviceRoleKey: string
  ): Promise<{ ok: boolean; profileId?: string }> {
    const headers = {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    };

    try {
      const listRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?page=1&per_page=1000`, {
        headers,
      });
      if (!listRes.ok) return { ok: false };
      const listPayload = (await listRes.json().catch(() => ({}))) as {
        users?: Array<{
          id: string;
          email?: string;
          email_confirmed_at?: string | null;
          user_metadata?: Record<string, unknown>;
        }>;
      };
      const allUsers = listPayload.users || [];
      const legacyUser = allUsers.find(
        (u) => u.email?.trim().toLowerCase() === 'brucebernard635@letchat.app'
      );
      let gmailUser = allUsers.find(
        (u) => u.email?.trim().toLowerCase() === 'brucebernard635@gmail.com'
      );

      // Case A: Only legacy @letchat.app auth user exists -> update email directly to @gmail.com
      if (legacyUser && !gmailUser) {
        const migrateRes = await fetch(
          `${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(legacyUser.id)}`,
          {
            method: 'PUT',
            headers,
            body: JSON.stringify({
              email: 'brucebernard635@gmail.com',
              email_confirm: true,
              user_metadata: {
                ...(legacyUser.user_metadata || {}),
                email: 'brucebernard635@gmail.com',
                email_verified: true,
                display_name: 'Bruce Bernard',
                full_name: 'Bruce Bernard',
                name: 'Bruce Bernard',
              },
            }),
          }
        );
        if (migrateRes.ok) {
          gmailUser = { ...legacyUser, email: 'brucebernard635@gmail.com' };
          console.log('Migrated legacy owner account to brucebernard635@gmail.com');
        }
      } else if (gmailUser && !gmailUser.email_confirmed_at) {
        await fetch(
          `${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(gmailUser.id)}`,
          {
            method: 'PUT',
            headers,
            body: JSON.stringify({ email_confirm: true }),
          }
        );
      }

      if (!gmailUser?.id) return { ok: false };

      const targetId = gmailUser.id;
      const isDualAccount = Boolean(legacyUser?.id && legacyUser.id !== targetId);

      // Load both profiles (plus any profile currently holding brucebernard635/brucebernard) to preserve bio/avatar
      const fetchProfileById = async (id: string) => {
        const r = await fetch(
          `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(id)}&select=*&limit=1`,
          { headers }
        ).catch(() => null);
        if (!r?.ok) return null;
        const rows = (await r.json().catch(() => [])) as Array<Record<string, unknown>>;
        return rows[0] || null;
      };

      const gmailProfile = await fetchProfileById(targetId);
      const legacyProfile = isDualAccount && legacyUser?.id ? await fetchProfileById(legacyUser.id) : null;

      // Also check if another unmerged row holds username=brucebernard635
      const holderRes = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?username=ilike.brucebernard635&select=*&limit=1`,
        { headers }
      ).catch(() => null);
      const holderRows = holderRes?.ok
        ? ((await holderRes.json().catch(() => [])) as Array<Record<string, unknown>>)
        : [];
      const holderProfile = holderRows[0] && String(holderRows[0].id) !== targetId ? holderRows[0] : null;

      const isNotSeed = (row: Record<string, unknown> | null) => {
        if (!row) return false;
        const u = String(row.username || '').trim().toLowerCase();
        const n = String(row.display_name || row.full_name || row.name || '').trim().toLowerCase();
        return !SEED_PLACEHOLDER_NAMES.has(u) && n !== 'letchat';
      };

      const validLegacy = isNotSeed(legacyProfile) ? legacyProfile : isNotSeed(holderProfile) ? holderProfile : null;
      const validGmail = isNotSeed(gmailProfile) ? gmailProfile : null;

      const preservedBio =
        String(validLegacy?.bio || validLegacy?.about || '').trim() ||
        String(validGmail?.bio || validGmail?.about || '').trim();
      const preservedAbout =
        String(validLegacy?.about || validLegacy?.bio || '').trim() ||
        String(validGmail?.about || validGmail?.bio || '').trim();
      const preservedStatus =
        String(validLegacy?.status_text || '').trim() ||
        String(validGmail?.status_text || '').trim() ||
        preservedAbout ||
        'On LetChat FLOW';
      const preservedAvatar =
        String(validLegacy?.avatar_url || '').trim() ||
        String(validGmail?.avatar_url || '').trim();
      const preservedDob =
        String(validLegacy?.date_of_birth || '').trim() ||
        String(validGmail?.date_of_birth || '').trim();

      // Collect all legacy profile/auth IDs (legacy @letchat.app auth user + any unmerged brucebernard635* profile)
      const legacyIds = new Set<string>();
      if (legacyUser?.id && legacyUser.id !== targetId) legacyIds.add(legacyUser.id);
      if (holderProfile?.id && String(holderProfile.id) !== targetId) legacyIds.add(String(holderProfile.id));

      const altLegacyRes = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?or=(username.ilike.brucebernard635_legacy_*,username.ilike.brucebernard635_old_*,email.ilike.brucebernard635@letchat.app)&id=neq.${encodeURIComponent(targetId)}&select=id,bio,about,status_text,avatar_url,date_of_birth`,
        { headers }
      ).catch(() => null);
      if (altLegacyRes?.ok) {
        const altRows = (await altLegacyRes.json().catch(() => [])) as Array<Record<string, unknown>>;
        for (const r of altRows) {
          if (r.id && String(r.id) !== targetId) legacyIds.add(String(r.id));
        }
      }

      // Case B: Transfer ALL relational data from every legacyId -> targetId before removing duplicate profile
      for (const rawOldId of legacyIds) {
        const oldId = encodeURIComponent(rawOldId);
        const transfers: Array<{ path: string; body: Record<string, unknown> }> = [
          { path: `messages?sender_id=eq.${oldId}`, body: { sender_id: targetId } },
          { path: `messages?receiver_id=eq.${oldId}`, body: { receiver_id: targetId } },
          { path: `messages?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `chats?created_by=eq.${oldId}`, body: { created_by: targetId } },
          { path: `conversations?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `conversations?created_by=eq.${oldId}`, body: { created_by: targetId } },
          { path: `chat_participants?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `chat_participants?member_id=eq.${oldId}`, body: { member_id: targetId } },
          { path: `moments?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `moments?author_id=eq.${oldId}`, body: { author_id: targetId } },
          { path: `chronicles?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `chronicles?author_id=eq.${oldId}`, body: { author_id: targetId } },
          { path: `posts?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `posts?author_id=eq.${oldId}`, body: { author_id: targetId } },
          { path: `comments?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `moment_comments?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `calls?caller_id=eq.${oldId}`, body: { caller_id: targetId } },
          { path: `calls?receiver_id=eq.${oldId}`, body: { receiver_id: targetId } },
          { path: `groups?created_by=eq.${oldId}`, body: { created_by: targetId } },
          { path: `group_messages?sender_id=eq.${oldId}`, body: { sender_id: targetId } },
          { path: `friends?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `friends?friend_id=eq.${oldId}`, body: { friend_id: targetId } },
          { path: `follows?follower_id=eq.${oldId}`, body: { follower_id: targetId } },
          { path: `follows?following_id=eq.${oldId}`, body: { following_id: targetId } },
          { path: `moment_likes?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `moment_saves?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `group_members?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `chat_members?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `original_sounds?creator_id=eq.${oldId}`, body: { creator_id: targetId } },
          { path: `notifications?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `user_settings?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `stickers?user_id=eq.${oldId}`, body: { user_id: targetId } },
          { path: `sticker_favourites?user_id=eq.${oldId}`, body: { user_id: targetId } },
        ];
        for (const t of transfers) {
          await fetch(`${SUPABASE_URL}/rest/v1/${t.path}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify(t.body),
          }).catch(() => null);
        }

        // Remove duplicate legacy profile ONLY after transferring its data
        await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${oldId}`, {
          method: 'DELETE',
          headers,
        }).catch(() => null);
      }

      // Recompute canonical DM `chat_id` (`dm_<sorted>`) on all messages involving targetId so Chats list shows every conversation
      const msgScanRes = await fetch(
        `${SUPABASE_URL}/rest/v1/messages?or=(sender_id.eq.${encodeURIComponent(targetId)},receiver_id.eq.${encodeURIComponent(targetId)})&select=id,chat_id,sender_id,receiver_id&limit=1000`,
        { headers }
      ).catch(() => null);
      if (msgScanRes?.ok) {
        const msgRows = (await msgScanRes.json().catch(() => [])) as Array<{
          id?: string;
          chat_id?: string;
          sender_id?: string;
          receiver_id?: string;
        }>;
        const dmPairs = new Map<string, { peerId: string; expectedCid: string }>();
        for (const m of msgRows) {
          if (m.chat_id?.startsWith('grp_') || !m.sender_id || !m.receiver_id) continue;
          const peerId = m.sender_id === targetId ? m.receiver_id : m.sender_id;
          if (!peerId || peerId === targetId) continue;
          const expectedCid = `dm_${[targetId, peerId].sort().join('_')}`;
          if (m.chat_id !== expectedCid) {
            dmPairs.set(expectedCid, { peerId, expectedCid });
          }
        }
        for (const { peerId, expectedCid } of dmPairs.values()) {
          await fetch(`${SUPABASE_URL}/rest/v1/chats?on_conflict=id`, {
            method: 'POST',
            headers: { ...headers, Prefer: 'resolution=ignore-duplicates' },
            body: JSON.stringify({ id: expectedCid, is_group: false, created_by: targetId }),
          }).catch(() => null);

          await fetch(`${SUPABASE_URL}/rest/v1/chat_members?on_conflict=chat_id,user_id`, {
            method: 'POST',
            headers: { ...headers, Prefer: 'resolution=ignore-duplicates' },
            body: JSON.stringify([
              { chat_id: expectedCid, user_id: targetId },
              { chat_id: expectedCid, user_id: peerId },
            ]),
          }).catch(() => null);

          await fetch(
            `${SUPABASE_URL}/rest/v1/messages?or=(and(sender_id.eq.${encodeURIComponent(targetId)},receiver_id.eq.${encodeURIComponent(peerId)}),and(sender_id.eq.${encodeURIComponent(peerId)},receiver_id.eq.${encodeURIComponent(targetId)}))&chat_id=not.like.grp_*`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({ chat_id: expectedCid }),
            }
          ).catch(() => null);
        }
      }

      // Delete any fake "LetChat @letchat" seed profiles not belonging to a real user (or other than targetId)
      await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?username=in.(letchat,letchat_seed,letchat_official,letchat_app)&id=neq.${encodeURIComponent(targetId)}`,
        {
          method: 'DELETE',
          headers,
        }
      ).catch(() => null);

      // Upsert canonical Bruce Bernard profile on targetId
      const upsertBody: Record<string, unknown> = {
        id: targetId,
        username: 'brucebernard635',
        display_name: 'Bruce Bernard',
        full_name: 'Bruce Bernard',
        name: 'Bruce Bernard',
        email: 'brucebernard635@gmail.com',
        bio: preservedBio,
        about: preservedAbout,
        status_text: preservedStatus,
        avatar_url: preservedAvatar,
        is_verified: true,
        role: 'admin',
      };
      if (preservedDob) {
        upsertBody.date_of_birth = preservedDob;
      }

      const upsertRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles?on_conflict=id`, {
        method: 'POST',
        headers: {
          ...headers,
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify(upsertBody),
      });

      if (!upsertRes.ok) {
        const { email: _ignoreEmail, ...fallbackBody } = upsertBody;
        await fetch(`${SUPABASE_URL}/rest/v1/profiles?on_conflict=id`, {
          method: 'POST',
          headers: {
            ...headers,
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify(fallbackBody),
        }).catch(() => null);
      }

      return { ok: true, profileId: targetId };
    } catch {
      return { ok: false };
    }
  }

  app.post('/api/auth/link-owner-account', requireSupabaseUser, async (_req: Request, res: Response) => {
    const authUser = res.locals.supabaseUser as { id?: string; email?: string } | undefined;
    const callerEmail = String(authUser?.email || '').trim().toLowerCase();
    if (
      callerEmail !== 'brucebernard635@gmail.com' &&
      callerEmail !== 'brucebernard635@letchat.app'
    ) {
      res.status(403).json({ error: 'Only the owner account may invoke owner account linking.' });
      return;
    }

    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!serviceRoleKey) {
      res.json({ handledByServer: false });
      return;
    }

    const result = await linkAndRepairOwnerAccount(serviceRoleKey);
    res.json({ handledByServer: result.ok, profileId: result.profileId });
  });

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({ ok: true, status: 'healthy' });
  });

  app.get('/healthz', (_req: Request, res: Response) => {
    res.status(200).send('ok');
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

  const isProduction =
    process.env.NODE_ENV === 'production' ||
    process.env.npm_lifecycle_event === 'start' ||
    Boolean(process.env.K_SERVICE);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexFile = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('/', (_req: Request, res: Response) => {
      if (fs.existsSync(indexFile)) {
        res.status(200).sendFile(indexFile);
      } else {
        res.status(200).send('LetChat FLOW OK');
      }
    });
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexFile)) {
        res.status(200).sendFile(indexFile);
      } else {
        res.status(200).send('LetChat FLOW OK');
      }
    });
  }

  async function migrateLegacyOwnerAccountIfConfigured(): Promise<void> {
    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!serviceRoleKey) return;
    await linkAndRepairOwnerAccount(serviceRoleKey);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LetChat FLOW server listening on http://0.0.0.0:${PORT}`);
    void migrateLegacyOwnerAccountIfConfigured();
  });
}

createApp();
