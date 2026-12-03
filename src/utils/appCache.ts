import { ChatItem, GroupItem, GroupMessage, Message, MomentItem, Profile } from '../types';

const CACHE_PREFIX = 'letchat_flow_cache_v1_';
const MAX_CACHED_MESSAGES = 80;

const memProfiles = new Map<string, Profile>();
let memMoments: MomentItem[] | null = null;
const preloadedImageUrls = new Set<string>();

export const OWNER_VERIFIED_USERNAME = 'brucebernard635';

const SEED_PLACEHOLDER_USERNAMES = new Set([
  'letchat',
  'letchat_seed',
  'letchat_official',
  'letchat_app',
]);

export function isSeedPlaceholderProfile(profile?: Partial<Profile> | null): boolean {
  if (!profile) return false;
  const cleanUser = String(profile.username || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  const cleanName = String(profile.display_name || profile.full_name || profile.name || '')
    .trim()
    .toLowerCase();
  if (SEED_PLACEHOLDER_USERNAMES.has(cleanUser)) return true;
  if (cleanName === 'letchat' && (!cleanUser || cleanUser.startsWith('letchat'))) return true;
  return false;
}

export function isVerifiedHandle(username?: string | null): boolean {
  if (!username) return false;
  const cleanUser = username.trim().replace(/^@+/, '').toLowerCase();
  return cleanUser === OWNER_VERIFIED_USERNAME;
}

export function isVerifiedAccount(profile?: Partial<Profile> | null): boolean {
  if (!profile) return false;
  return Boolean(profile.is_verified) || isVerifiedHandle(profile.username);
}

export function preloadImages(urls: Array<string | null | undefined>): void {
  if (typeof Image === 'undefined') return;
  for (const raw of urls) {
    const url = raw?.trim();
    if (!url || !/^https?:\/\//i.test(url) || preloadedImageUrls.has(url)) continue;
    if (preloadedImageUrls.size > 120) break;
    preloadedImageUrls.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }
}

function safeReadJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function getDisplayName(profile?: Partial<Profile> | null): string {
  if (!profile) return '';
  const raw =
    profile.display_name?.trim() ||
    profile.full_name?.trim() ||
    profile.name?.trim();
  if (raw && raw.length > 0 && raw.toLowerCase() !== 'user') {
    return raw;
  }
  const handle = getUsernameHandle(profile);
  return handle || '';
}

export function getUsernameHandle(profile?: Partial<Profile> | null): string {
  const clean = profile?.username?.trim().replace(/^@+/, '');
  return clean && clean.length > 0 && clean.toLowerCase() !== 'user' ? `@${clean}` : '';
}

export function getAvatarInitial(profile?: Partial<Profile> | null, fallbackName?: string): string {
  const safeFallback =
    fallbackName && fallbackName.trim().toLowerCase() !== 'user' ? fallbackName.trim() : '';
  const candidate =
    profile?.display_name?.trim() ||
    profile?.full_name?.trim() ||
    profile?.name?.trim() ||
    profile?.username?.trim() ||
    safeFallback ||
    'L';
  const match = candidate.match(/[A-Za-z0-9]/);
  return (match ? match[0] : candidate[0] || 'L').toUpperCase();
}

export function isProfileComplete(profile?: Partial<Profile> | null): boolean {
  if (!profile) return false;
  const hasUsername = Boolean(
    profile.username &&
      profile.username.trim().length >= 3 &&
      !profile.username.startsWith('temp_')
  );
  const hasName = Boolean(
    (profile.display_name || profile.full_name || profile.name || '').trim().length > 0
  );
  return hasUsername && hasName;
}

export function getCachedProfile(userId?: string | null): Profile | null {
  if (!userId) return null;
  const mem = memProfiles.get(userId);
  if (mem) return mem;
  const disk = safeReadJson<Profile>(`profile_${userId}`);
  if (disk) memProfiles.set(userId, disk);
  return disk;
}

export function setCachedProfile(profile?: Profile | null): void {
  if (!profile?.id) return;
  memProfiles.set(profile.id, profile);
  safeWriteJson(`profile_${profile.id}`, profile);
}

export function setCachedProfiles(profiles: Profile[]): void {
  const avatarUrls: string[] = [];
  for (const p of profiles) {
    if (p?.id) {
      memProfiles.set(p.id, p);
      safeWriteJson(`profile_${p.id}`, p);
      if (p.avatar_url) avatarUrls.push(p.avatar_url);
    }
  }
  preloadImages(avatarUrls);
}

export function getCachedChats(userId: string): ChatItem[] | null {
  return safeReadJson<ChatItem[]>(`chats_${userId}`);
}

export function setCachedChats(userId: string, items: ChatItem[]): void {
  safeWriteJson(`chats_${userId}`, items.slice(0, 60));
}

export function getCachedMessages(chatId: string): Message[] | null {
  return safeReadJson<Message[]>(`msgs_${chatId}`);
}

export function setCachedMessages(chatId: string, messages: Message[]): void {
  const clean = messages.filter((m) => !m.isSending).slice(-MAX_CACHED_MESSAGES);
  safeWriteJson(`msgs_${chatId}`, clean);
}

export function extractChronicleImages(m: Partial<MomentItem> | null | undefined): string[] {
  if (!m || m.video_url) return [];
  const rawMedia = (m.media_url || '').trim();
  if (rawMedia.startsWith('[')) {
    try {
      const parsed = JSON.parse(rawMedia);
      if (Array.isArray(parsed)) {
        const clean = parsed.filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
        if (clean.length > 0) return clean;
      }
    } catch {
      // fall through to single image
    }
  }
  const single = (m.image_url || rawMedia || '').trim();
  return single ? [single] : [];
}

export function getCachedMoments(): MomentItem[] | null {
  try {
    localStorage.removeItem(`${CACHE_PREFIX}moments_feed_v1`);
  } catch {
    // ignore storage access errors
  }
  if (memMoments && memMoments.length > 0) return memMoments;
  const disk = safeReadJson<MomentItem[]>('chronicles_feed_v2');
  if (disk && disk.length > 0) {
    memMoments = disk;
  }
  return disk;
}

export function setCachedMoments(moments: MomentItem[]): void {
  const clean = moments.slice(0, 40);
  memMoments = clean;
  safeWriteJson('chronicles_feed_v2', clean);
  preloadImages(
    clean.flatMap((m) => [
      ...extractChronicleImages(m),
      m.thumbnail_url,
      m.author?.avatar_url,
    ])
  );
}

export function getCachedGroups(userId: string): {
  myGroups: GroupItem[];
  discoverGroups: GroupItem[];
} | null {
  return safeReadJson<{ myGroups: GroupItem[]; discoverGroups: GroupItem[] }>(`groups_${userId}`);
}

export function setCachedGroups(
  userId: string,
  payload: { myGroups: GroupItem[]; discoverGroups: GroupItem[] }
): void {
  safeWriteJson(`groups_${userId}`, payload);
}

export function getCachedGroupMessages(groupId: string): GroupMessage[] | null {
  return safeReadJson<GroupMessage[]>(`gmsgs_${groupId}`);
}

export function setCachedGroupMessages(groupId: string, messages: GroupMessage[]): void {
  const clean = messages.filter((m) => !m.isSending).slice(-MAX_CACHED_MESSAGES);
  safeWriteJson(`gmsgs_${groupId}`, clean);
}
