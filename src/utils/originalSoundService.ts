import type { SupabaseClient } from '@supabase/supabase-js';

export interface OriginalSoundRecord {
  id: string;
  title: string;
  creator_id: string;
  moment_id: string | null;
  audio_url: string;
  cover_url: string | null;
  use_count: number;
  created_at: string;
}

export interface AppNotificationRecord {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  data?: Record<string, unknown> | null;
  is_read: boolean;
  created_at: string;
}

const SYNCED_MUSIC_BOX_KEY = 'letchat_synced_music_box_v1';
export const MUSIC_BOX_SYNCED_EVENT = 'flow:music-box-synced';

function loadLocalSyncedSounds(): OriginalSoundRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(SYNCED_MUSIC_BOX_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as OriginalSoundRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalSyncedSound(record: OriginalSoundRecord): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = loadLocalSyncedSounds();
      const filtered = existing.filter(
        (r) => r.id !== record.id && (r.moment_id ? r.moment_id !== record.moment_id : true)
      );
      localStorage.setItem(SYNCED_MUSIC_BOX_KEY, JSON.stringify([record, ...filtered].slice(0, 60)));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MUSIC_BOX_SYNCED_EVENT, { detail: record }));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function deriveFallbackAudioUrl(videoUrl: string): string {
  const trimmed = videoUrl.trim();
  if (!trimmed) return '';
  if (trimmed.includes('/upload/')) {
    return trimmed
      .replace('/upload/', '/upload/vc_auto,ac_aac/')
      .replace(/\.(mp4|mov|webm)(\?.*)?$/i, '.mp3$2');
  }
  return trimmed;
}

/**
 * Checks whether a local video File has an audio track before uploading/extracting.
 * Defaults to true when browser metadata APIs cannot reliably inspect tracks.
 */
export async function detectVideoHasAudio(file: File): Promise<boolean> {
  if (!file.type.startsWith('video/')) return false;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;
    const finish = (val: boolean) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      video.load();
      resolve(val);
    };

    const timer = setTimeout(() => finish(true), 1800);
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      const vidAny = video as unknown as {
        mozHasAudio?: boolean;
        webkitAudioDecodedByteCount?: number;
        audioTracks?: { length: number };
      };
      if (typeof vidAny.mozHasAudio === 'boolean') {
        finish(vidAny.mozHasAudio);
        return;
      }
      if (vidAny.audioTracks && typeof vidAny.audioTracks.length === 'number') {
        finish(vidAny.audioTracks.length > 0);
        return;
      }
      finish(true);
    };
    video.onerror = () => {
      clearTimeout(timer);
      finish(true);
    };
    video.src = url;
  });
}

// When user posts a Moment, call this to auto-sync the video sound into the app Music Box
export async function createOriginalSound(
  supabase: SupabaseClient,
  params: {
    videoUrl: string;
    userId: string;
    username: string;
    momentId: string;
    coverUrl?: string | null;
    isMuted?: boolean;
    customTitle?: string | null;
  }
): Promise<OriginalSoundRecord | null> {
  const { videoUrl, userId, username, momentId, coverUrl, isMuted, customTitle } = params;
  if (!videoUrl || isMuted) return null;

  let extractedAudioUrl: string | null = null;
  try {
    const { data, error } = await supabase.functions.invoke('extract-audio', {
      body: { videoUrl, momentId, isMuted: Boolean(isMuted) },
    });
    if (!error && data && typeof (data as { audioUrl?: unknown }).audioUrl === 'string') {
      extractedAudioUrl = (data as { audioUrl: string }).audioUrl;
    } else if (!error && data && (data as { audioUrl?: unknown }).audioUrl === null) {
      return null; // muted video, skip
    }
  } catch {
    // Edge Function may not be deployed yet; derive URL fallback below
  }

  const finalAudioUrl = extractedAudioUrl || deriveFallbackAudioUrl(videoUrl);
  if (!finalAudioUrl) return null;

  const cleanUsername = (username || 'creator').replace(/^@+/, '').trim() || 'creator';
  const title = (customTitle || '').trim() || `Original Sound - @${cleanUsername}`;

  // Check if DB trigger already registered this moment's original sound
  const { data: existingRow } = await supabase
    .from('original_sounds')
    .select('*')
    .eq('moment_id', momentId)
    .maybeSingle();

  if (existingRow) {
    const rec = existingRow as OriginalSoundRecord;
    saveLocalSyncedSound(rec);
    return rec;
  }

  const { data: sound, error: insertError } = await supabase
    .from('original_sounds')
    .insert({
      title,
      creator_id: userId,
      moment_id: momentId,
      audio_url: finalAudioUrl,
      cover_url: coverUrl || null,
      use_count: 0,
    })
    .select()
    .single();

  if (!insertError && sound) {
    const rec = sound as OriginalSoundRecord;
    saveLocalSyncedSound(rec);
    return rec;
  }

  // Resilient local + feed auto-sync fallback when DB table/RLS isn't provisioned yet
  const fallbackRecord: OriginalSoundRecord = {
    id: `moment_sound_${momentId}`,
    title,
    creator_id: userId,
    moment_id: momentId,
    audio_url: finalAudioUrl,
    cover_url: coverUrl || null,
    use_count: 0,
    created_at: new Date().toISOString(),
  };
  saveLocalSyncedSound(fallbackRecord);
  return fallbackRecord;
}

// When someone uses your sound
export async function useOriginalSound(
  supabase: SupabaseClient,
  soundId: string,
  newMomentId: string,
  usingUser: { id: string; username: string }
): Promise<void> {
  if (!soundId || !usingUser?.id) return;

  // 1. Increase count via RPC (with safe fallback update)
  const { error: rpcErr } = await supabase.rpc('increment_sound_use', { sound_id: soundId });
  if (rpcErr) {
    const { data: cur } = await supabase
      .from('original_sounds')
      .select('use_count')
      .eq('id', soundId)
      .maybeSingle();
    if (cur) {
      const nextCount = Number((cur as { use_count?: number }).use_count || 0) + 1;
      await supabase.from('original_sounds').update({ use_count: nextCount }).eq('id', soundId);
    }
  }

  // 2. Get owner
  const { data: sound } = await supabase
    .from('original_sounds')
    .select('creator_id, title')
    .eq('id', soundId)
    .maybeSingle();

  const soundRow = sound as { creator_id?: string; title?: string } | null;
  const cleanUsingUsername = (usingUser.username || 'someone').replace(/^@+/, '').trim() || 'someone';

  // 3. Send notification to owner
  if (soundRow?.creator_id && soundRow.creator_id !== usingUser.id) {
    await supabase.from('notifications').insert({
      user_id: soundRow.creator_id,
      type: 'sound_used',
      title: `@${cleanUsingUsername} used your sound`,
      message: `🔔 @${cleanUsingUsername} used your sound`,
      data: {
        sound_id: soundId,
        moment_id: newMomentId,
        by_user: usingUser.id,
        sound_title: soundRow.title || 'Original Sound',
      },
      is_read: false,
    });
  }
}

export async function fetchOriginalSounds(
  supabase: SupabaseClient,
  limit = 50
): Promise<OriginalSoundRecord[]> {
  const [soundsRes, momentsRes] = await Promise.all([
    supabase
      .from('original_sounds')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit),
    supabase
      .from('moments')
      .select('id, user_id, video_url, audio_url, sound_id, music_name, created_at, author:profiles(username, avatar_url)')
      .not('video_url', 'is', null)
      .order('created_at', { ascending: false })
      .limit(limit),
  ]);

  const byMomentOrUrl = new Map<string, OriginalSoundRecord>();

  if (!soundsRes.error && Array.isArray(soundsRes.data)) {
    for (const row of soundsRes.data as OriginalSoundRecord[]) {
      if (!row.audio_url) continue;
      const key = row.moment_id || row.audio_url;
      byMomentOrUrl.set(key, row);
    }
  }

  // Auto-sync any video Moments whose sounds aren't yet in original_sounds
  if (!momentsRes.error && Array.isArray(momentsRes.data)) {
    for (const m of momentsRes.data as Array<{
      id: string;
      user_id: string;
      video_url?: string | null;
      audio_url?: string | null;
      sound_id?: string | null;
      music_name?: string | null;
      created_at?: string;
      author?: { username?: string; avatar_url?: string } | null;
    }>) {
      if (!m.video_url) continue;
      const audioUrl = m.audio_url || deriveFallbackAudioUrl(m.video_url);
      if (!audioUrl) continue;
      const key = m.id;
      if (byMomentOrUrl.has(key) || byMomentOrUrl.has(audioUrl)) continue;
      const handle = (m.author?.username || 'creator').replace(/^@+/, '');
      byMomentOrUrl.set(key, {
        id: m.sound_id || `moment_sound_${m.id}`,
        title: m.music_name || `Original Sound - @${handle}`,
        creator_id: m.user_id,
        moment_id: m.id,
        audio_url: audioUrl,
        cover_url: m.author?.avatar_url || null,
        use_count: 0,
        created_at: m.created_at || new Date().toISOString(),
      });
    }
  }

  // Merge recently synced local sounds so the poster sees their newly synced sound immediately
  for (const localRec of loadLocalSyncedSounds()) {
    const key = localRec.moment_id || localRec.audio_url;
    if (!byMomentOrUrl.has(key) && !byMomentOrUrl.has(localRec.audio_url)) {
      byMomentOrUrl.set(key, localRec);
    }
  }

  return Array.from(byMomentOrUrl.values())
    .sort((a, b) => {
      const tA = new Date(a.created_at || 0).getTime();
      const tB = new Date(b.created_at || 0).getTime();
      return tB - tA;
    })
    .slice(0, limit);
}
