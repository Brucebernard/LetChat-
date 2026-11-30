import { SupabaseClient } from '@supabase/supabase-js';
import { MomentComment, Profile } from '../types';
import { getCachedProfile, setCachedProfiles } from './appCache';
import { normalizeProfileRecord } from './friendService';

type CommentsTableName = 'comments' | 'moment_comments';

let commentsTableAvailable: boolean | null = null;

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

function normalizeCommentRow(raw: Record<string, unknown>, fallbackUser?: Profile | null): MomentComment {
  const rawUser = raw.user as Record<string, unknown> | null | undefined;
  const userId = String(raw.user_id || '');
  const resolvedUser = rawUser
    ? normalizeProfileRecord(rawUser)
    : getCachedProfile(userId) || fallbackUser || undefined;
  const contentValue = String(raw.content ?? raw.text ?? '');

  return {
    id: String(raw.id || ''),
    moment_id: String(raw.moment_id || ''),
    user_id: userId,
    content: contentValue,
    text: contentValue,
    sticker_url: (raw.sticker_url as string | null) ?? null,
    voice_url: (raw.voice_url as string | null) ?? null,
    duration: typeof raw.duration === 'number' ? raw.duration : 0,
    created_at: String(raw.created_at || new Date().toISOString()),
    user: resolvedUser,
  };
}

async function hydrateMissingCommentProfiles(
  supabase: SupabaseClient,
  items: MomentComment[]
): Promise<MomentComment[]> {
  const missingIds = Array.from(
    new Set(items.filter((c) => !c.user && c.user_id).map((c) => c.user_id))
  );
  if (missingIds.length === 0) return items;

  const { data: missingUsers } = await supabase
    .from('profiles')
    .select('*')
    .in('id', missingIds);

  if (!missingUsers || missingUsers.length === 0) return items;

  const userMap = new Map<string, Profile>();
  const normalized = (missingUsers as Record<string, unknown>[]).map((u) => {
    const p = normalizeProfileRecord(u);
    userMap.set(p.id, p);
    return p;
  });
  setCachedProfiles(normalized);

  return items.map((c) => (c.user ? c : { ...c, user: userMap.get(c.user_id) }));
}

async function selectFromTable(
  supabase: SupabaseClient,
  table: CommentsTableName,
  momentId: string
): Promise<{ rows: Record<string, unknown>[] | null; error: { code?: string; message?: string } | null }> {
  const withJoin = await supabase
    .from(table)
    .select('*, user:profiles(*)')
    .eq('moment_id', momentId)
    .order('created_at', { ascending: false });

  if (!withJoin.error && withJoin.data) {
    return { rows: withJoin.data as Record<string, unknown>[], error: null };
  }

  if (isMissingTableError(withJoin.error)) {
    return { rows: null, error: withJoin.error };
  }

  // Fallback without relationship join (works if comments.user_id references auth.users instead of profiles)
  const plain = await supabase
    .from(table)
    .select('*')
    .eq('moment_id', momentId)
    .order('created_at', { ascending: false });

  return {
    rows: (plain.data as Record<string, unknown>[] | null) || null,
    error: plain.error,
  };
}

export async function fetchAllCommentCounts(
  supabase: SupabaseClient
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};

  if (commentsTableAvailable !== false) {
    const primary = await supabase.from('comments').select('moment_id');
    if (!primary.error && primary.data) {
      commentsTableAvailable = true;
      for (const row of primary.data as Array<{ moment_id: string }>) {
        if (row.moment_id) counts[row.moment_id] = (counts[row.moment_id] || 0) + 1;
      }
      return counts;
    }
    if (isMissingTableError(primary.error)) {
      commentsTableAvailable = false;
    }
  }

  const legacy = await supabase.from('moment_comments').select('moment_id');
  if (legacy.data) {
    for (const row of legacy.data as Array<{ moment_id: string }>) {
      if (row.moment_id) counts[row.moment_id] = (counts[row.moment_id] || 0) + 1;
    }
  }
  return counts;
}

export async function fetchCommentsByMoment(
  supabase: SupabaseClient,
  momentId: string
): Promise<MomentComment[]> {
  if (!momentId) return [];

  let rawRows: Record<string, unknown>[] = [];

  if (commentsTableAvailable !== false) {
    const res = await selectFromTable(supabase, 'comments', momentId);
    if (!res.error && res.rows) {
      commentsTableAvailable = true;
      rawRows = res.rows;
    } else if (isMissingTableError(res.error)) {
      commentsTableAvailable = false;
    }
  }

  if (commentsTableAvailable === false || rawRows.length === 0) {
    const legacy = await selectFromTable(supabase, 'moment_comments', momentId);
    if (legacy.rows && legacy.rows.length > 0) {
      if (commentsTableAvailable === false) {
        rawRows = legacy.rows;
      } else {
        const seenIds = new Set(rawRows.map((r) => String(r.id || '')));
        for (const r of legacy.rows) {
          const rid = String(r.id || '');
          if (!seenIds.has(rid)) rawRows.push(r);
        }
      }
    }
  }

  const normalized = rawRows.map((r) => normalizeCommentRow(r));
  return hydrateMissingCommentProfiles(supabase, normalized);
}

export async function createMomentReply(
  supabase: SupabaseClient,
  params: {
    momentId: string;
    userId: string;
    content: string;
    stickerUrl?: string;
    voiceUrl?: string;
    duration?: number;
    authorProfile?: Profile | null;
  }
): Promise<{ comment?: MomentComment; error?: string }> {
  const cleanContent = params.content.trim();
  if (!cleanContent && !params.stickerUrl && !params.voiceUrl) {
    return { error: 'Please write a comment' };
  }

  const resolvedText =
    cleanContent || (params.voiceUrl ? '[Voice comment]' : '[Sticker]');

  if (commentsTableAvailable !== false) {
    const richPayload: Record<string, unknown> = {
      moment_id: params.momentId,
      user_id: params.userId,
      content: resolvedText,
    };
    if (params.stickerUrl) richPayload.sticker_url = params.stickerUrl;
    if (params.voiceUrl) {
      richPayload.voice_url = params.voiceUrl;
      richPayload.duration = params.duration || 0;
    }

    let insertRes = await supabase
      .from('comments')
      .insert(richPayload)
      .select('*')
      .single();

    // Retry with minimal columns (moment_id, user_id, content) if optional columns do not exist
    if (insertRes.error && (insertRes.error.code === '42703' || insertRes.error.code === 'PGRST204')) {
      const minimalText = params.voiceUrl
        ? `${cleanContent ? `${cleanContent} ` : ''}🎙️ Voice Note: ${params.voiceUrl}`
        : resolvedText;
      insertRes = await supabase
        .from('comments')
        .insert({
          moment_id: params.momentId,
          user_id: params.userId,
          content: minimalText,
        })
        .select('*')
        .single();
    }

    if (!insertRes.error && insertRes.data) {
      commentsTableAvailable = true;
      return {
        comment: normalizeCommentRow(
          insertRes.data as Record<string, unknown>,
          params.authorProfile
        ),
      };
    }

    if (isMissingTableError(insertRes.error)) {
      commentsTableAvailable = false;
    } else if (insertRes.error) {
      return { error: insertRes.error.message || 'Could not post comment' };
    }
  }

  // Fallback to legacy moment_comments table if comments table has not been created yet
  const legacyPayload: Record<string, unknown> = {
    moment_id: params.momentId,
    user_id: params.userId,
    text: cleanContent || (params.voiceUrl ? '[Voice comment]' : ''),
    sticker_url: params.stickerUrl || null,
  };
  if (params.voiceUrl) {
    legacyPayload.voice_url = params.voiceUrl;
    legacyPayload.duration = params.duration || 0;
  }

  let legacyRes = await supabase
    .from('moment_comments')
    .insert(legacyPayload)
    .select('*')
    .single();

  if (
    legacyRes.error &&
    params.voiceUrl &&
    (legacyRes.error.code === '42703' || legacyRes.error.code === 'PGRST204')
  ) {
    legacyRes = await supabase
      .from('moment_comments')
      .insert({
        moment_id: params.momentId,
        user_id: params.userId,
        text: `${cleanContent ? `${cleanContent} ` : ''}🎙️ Voice Note: ${params.voiceUrl}`,
      })
      .select('*')
      .single();
  }

  if (legacyRes.error || !legacyRes.data) {
    return { error: legacyRes.error?.message || 'Could not post comment' };
  }

  return {
    comment: normalizeCommentRow(
      legacyRes.data as Record<string, unknown>,
      params.authorProfile
    ),
  };
}

export async function deleteMomentReply(
  supabase: SupabaseClient,
  commentId: string,
  userId?: string
): Promise<{ error?: string }> {
  if (!commentId) return {};

  if (commentsTableAvailable !== false) {
    let q = supabase.from('comments').delete().eq('id', commentId);
    if (userId) q = q.eq('user_id', userId);
    const res = await q;
    if (!res.error) {
      commentsTableAvailable = true;
    } else if (isMissingTableError(res.error)) {
      commentsTableAvailable = false;
    }
  }

  let legacyQ = supabase.from('moment_comments').delete().eq('id', commentId);
  if (userId) legacyQ = legacyQ.eq('user_id', userId);
  await legacyQ;

  return {};
}
