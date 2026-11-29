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

// When user posts a Moment, call this
export async function createOriginalSound(
  supabase: SupabaseClient,
  params: {
    videoUrl: string;
    userId: string;
    username: string;
    momentId: string;
    coverUrl?: string | null;
    isMuted?: boolean;
  }
): Promise<OriginalSoundRecord | null> {
  const { videoUrl, userId, username, momentId, coverUrl, isMuted } = params;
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
  const { data: sound, error: insertError } = await supabase
    .from('original_sounds')
    .insert({
      title: `Original Sound - @${cleanUsername}`,
      creator_id: userId,
      moment_id: momentId,
      audio_url: finalAudioUrl,
      cover_url: coverUrl || null,
      use_count: 0,
    })
    .select()
    .single();

  if (insertError || !sound) return null;
  return sound as OriginalSoundRecord;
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
  limit = 40
): Promise<OriginalSoundRecord[]> {
  const { data, error } = await supabase
    .from('original_sounds')
    .select('*')
    .order('use_count', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error || !Array.isArray(data)) return [];
  return data as OriginalSoundRecord[];
}
