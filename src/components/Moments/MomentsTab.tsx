import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Plus,
  UserPlus,
  Check,
  Music2,
  Disc3,
  Pause,
  Play,
  Film,
  Send,
  X,
  Copy,
  Users,
  UserCheck,
  Flag,
  Trash2,
  Sticker,
  Keyboard,
  Pin,
  PinOff,
  Download,
  ArrowLeft,
  Newspaper,
  Search,
  User,
  Ban,
  ShieldCheck,
  Image as ImageIcon,
  Video,
  ChevronLeft,
  ChevronRight,
  Compass,
} from 'lucide-react';
import { supabase, uploadWithProgress } from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFlowKeyboard } from '../../context/KeyboardContext';
import { useUserProfile } from '../../context/UserProfileContext';
import { useViewportVideoFeed } from '../../hooks/useViewportVideoFeed';
import { loadFriendshipsAndRequests, normalizeProfileRecord } from '../../utils/friendService';
import { copyToClipboard, fastSaveMedia, formatDuration } from '../../utils/mediaUtils';
import {
  extractChronicleImages,
  getCachedMoments,
  getCachedProfile,
  getDisplayName,
  getUsernameHandle,
  setCachedMoments,
  setCachedProfiles,
} from '../../utils/appCache';
import { ProfileAvatar, VerifiedNameBadge } from '../Common/VerifiedBadge';
import { WeChatHoldToRecordButton, VoiceNotePlayer } from '../Voice/WeChatVoiceBar';
import { getDmChatId, insertCompatibleMessage } from '../../utils/chatMessageCodec';
import { getChatPrefs, toggleBlockUser, togglePinAccount } from '../../utils/chatPrefsStorage';
import StickerPicker from '../Stickers/StickerPicker';
import ReportModal from '../Modals/ReportModal';
import PrivacyPolicyModal from '../Modals/PrivacyPolicyModal';
import SearchMomentsView from './SearchMomentsView';
import NewsMomentsView from './NewsMomentsView';
import MyMomentsView, { CreateMomentModal } from './MyMomentsView';
import type { MusicTrack } from './MusicPickerSheet';
import { parseAudioTrimBounds, stopTrack } from '../../lib/audiusPlayer';
import {
  createMomentReply,
  deleteMomentReply,
  fetchAllCommentCounts,
  fetchCommentsByMoment,
} from '../../utils/momentCommentsService';
import {
  deriveFallbackAudioUrl,
  OriginalSoundRecord,
} from '../../utils/originalSoundService';
import {
  GroupItem,
  MomentComment,
  MomentDraft,
  MomentItem,
  Profile,
  ReportTarget,
} from '../../types';

type ChroniclesSubTab = 'forYou' | 'search' | 'news';

interface MomentsTabProps {
  onBack?: () => void;
  onDetailViewChange?: (isDetail: boolean) => void;
}

interface HeartBurst {
  id: number;
  x: number;
  y: number;
}

interface LightboxState {
  images: string[];
  index: number;
  caption?: string;
  creatorHandle?: string;
}

const TEST_VIDEO_URL_PATTERN =
  /(commondatastorage\.googleapis\.com|w3schools\.com\/html\/mov_bbb|mixkit\.co\/|BigBuckBunny|ForBigger|elephantsdream|sample-videos|test-videos|samplelib\.com)/i;
const TEST_CAPTION_PATTERN = /^(test\s*video|sample\s*video|demo\s*video|test\s*moment)$/i;
const LEGACY_TEST_CUTOFF_ISO = '2026-12-01T10:35:00.000Z';
const PURGE_FLAG_KEY = 'letchat_chronicles_purged_tests_v1';

function isLegacyOrTestVideoRow(m: MomentItem): boolean {
  const vid = (m.video_url || '').trim();
  if (!vid) return false;
  if (TEST_VIDEO_URL_PATTERN.test(vid)) return true;
  const text = (m.caption || m.text || '').trim();
  if (text && TEST_CAPTION_PATTERN.test(text)) return true;
  if (m.created_at) {
    const t = new Date(m.created_at).getTime();
    const cutoff = new Date(LEGACY_TEST_CUTOFF_ISO).getTime();
    if (!Number.isNaN(t) && t < cutoff) return true;
  }
  return false;
}

function formatCompactCount(num = 0): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

function formatChronicleTime(iso?: string): string {
  if (!iso) return 'Just now';
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatVisibilityLabel(vis?: string): string {
  if (vis === 'friends') return 'Friends';
  if (vis === 'only_me') return 'Only me';
  return 'Everyone';
}

export default function MomentsTab({ onBack, onDetailViewChange }: MomentsTabProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const { openKeyboard } = useFlowKeyboard();
  const { openUserProfile } = useUserProfile();

  const [subTab, setSubTab] = useState<ChroniclesSubTab>('forYou');
  const [searchSeed, setSearchSeed] = useState('');
  const [moments, setMoments] = useState<MomentItem[]>(() =>
    (getCachedMoments() || []).filter((m) => !isLegacyOrTestVideoRow(m))
  );
  const [loading, setLoading] = useState(
    () => !(getCachedMoments() || []).some((m) => !isLegacyOrTestVideoRow(m))
  );

  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [acceptedFriendIds, setAcceptedFriendIds] = useState<Set<string>>(new Set());
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [pinnedAccountIds, setPinnedAccountIds] = useState<string[]>(() =>
    getChatPrefs(profile?.id).pinnedAccountIds
  );
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>(() =>
    getChatPrefs(profile?.id).blockedUserIds
  );

  // Modals / subviews
  const [showMyMoments, setShowMyMoments] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createInitialMode, setCreateInitialMode] = useState<'camera' | 'upload'>('upload');
  const [editingDraft, setEditingDraft] = useState<MomentDraft | null>(null);
  const [createInitialSound, setCreateInitialSound] = useState<MusicTrack | null>(null);
  const [soundSheetMoment, setSoundSheetMoment] = useState<MomentItem | null>(null);
  const [soundSheetRecord, setSoundSheetRecord] = useState<OriginalSoundRecord | null>(null);
  const [soundSheetPlaying, setSoundSheetPlaying] = useState(false);
  const soundSheetAudioRef = useRef<HTMLAudioElement | null>(null);
  const feedAudioRef = useRef<HTMLAudioElement | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);

  // Inline Dedicated Post Comments inside each Chronicle card
  const [commentsByMomentId, setCommentsByMomentId] = useState<Record<string, MomentComment[]>>({});
  const [commentsLoadingIds, setCommentsLoadingIds] = useState<Record<string, boolean>>({});
  const [expandedCommentMomentId, setExpandedCommentMomentId] = useState<string | null>(null);
  const [inlineCommentInputs, setInlineCommentInputs] = useState<Record<string, string>>({});
  const [inlineStickerMomentId, setInlineStickerMomentId] = useState<string | null>(null);
  const commentsFetchedRef = useRef<Set<string>>(new Set());

  // Share Sheet
  const [shareMoment, setShareMoment] = useState<MomentItem | null>(null);
  const [shareFriends, setShareFriends] = useState<Profile[]>([]);
  const [shareGroups, setShareGroups] = useState<GroupItem[]>([]);
  const [sendingShareTo, setSendingShareTo] = useState<string | null>(null);

  // Playback state: unmuted by default, zero mute UI overlays; silent internal gesture unlock if browser policy requires
  const [feedContainerEl, setFeedContainerEl] = useState<HTMLDivElement | null>(null);
  const [autoplayMuted, setAutoplayMuted] = useState<boolean>(false);
  const [failedAudioIds, setFailedAudioIds] = useState<Record<string, boolean>>({});
  const [heartBursts, setHeartBursts] = useState<Record<string, HeartBurst[]>>({});

  const tapTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastTapTimeRef = useRef<Record<string, number>>({});
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const viewedIdsRef = useRef<Set<string>>(new Set());
  const momentsRef = useRef<MomentItem[]>(moments);
  momentsRef.current = moments;

  const purgeLegacyTestVideos = useCallback(async () => {
    if (!profile?.id) return;
    try {
      if (localStorage.getItem(PURGE_FLAG_KEY) === 'done') return;
    } catch {
      // continue if localStorage unavailable
    }

    try {
      const { data: videoRows } = await supabase
        .from('moments')
        .select('id, video_url, caption, text, created_at')
        .not('video_url', 'is', null)
        .limit(250);

      const toDelete = ((videoRows || []) as MomentItem[]).filter((r) =>
        isLegacyOrTestVideoRow(r)
      );

      if (toDelete.length > 0) {
        const ids = toDelete.map((r) => r.id);
        await supabase.from('original_sounds').delete().in('moment_id', ids);
        await supabase.from('moments').delete().in('id', ids);
        try {
          localStorage.removeItem('letchat_flow_cache_v1_chronicles_feed_v2');
          localStorage.removeItem('letchat_flow_cache_v1_moments_feed_v1');
        } catch {
          // ignore cache remove failure
        }
      }

      try {
        localStorage.setItem(PURGE_FLAG_KEY, 'done');
      } catch {
        // ignore storage write failure
      }
    } catch {
      // Non-fatal: client-side filter below still hides any legacy/test video rows
    }
  }, [profile?.id]);

  const loadAllMomentsData = useCallback(async () => {
    if (!profile?.id) return;
    try {
      await purgeLegacyTestVideos();

      const [momentsRes, likesRes, savesRes, followsRes, countsMap, friendRes] =
        await Promise.all([
          supabase
            .from('moments')
            .select('*, author:profiles(*)')
            .order('created_at', { ascending: false })
            .limit(80),
          supabase.from('moment_likes').select('moment_id').eq('user_id', profile.id),
          supabase.from('moment_saves').select('moment_id').eq('user_id', profile.id),
          supabase.from('follows').select('following_id').eq('follower_id', profile.id),
          fetchAllCommentCounts(supabase),
          loadFriendshipsAndRequests(supabase, profile.id),
        ]);

      let resolvedMomentsRows = momentsRes.data as
        | Array<MomentItem & { author?: Record<string, unknown> | null }>
        | null;

      if (momentsRes.error) {
        const fallbackRes = await supabase
          .from('moments')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(80);
        resolvedMomentsRows = (fallbackRes.data || []) as unknown as Array<
          MomentItem & { author?: Record<string, unknown> | null }
        >;
      }

      if (resolvedMomentsRows) {
        const rawList = resolvedMomentsRows.filter((row) => !isLegacyOrTestVideoRow(row));
        const missingIds = new Set<string>();
        const preNormalized = rawList.map((row) => {
          let author: Profile | undefined;
          if (row.user_id === profile.id) {
            author = row.author
              ? { ...normalizeProfileRecord(row.author), ...profile }
              : profile;
          } else if (row.author) {
            author = normalizeProfileRecord(row.author);
          } else {
            author = getCachedProfile(row.user_id) || undefined;
          }
          const hasAuthorIdentity = Boolean(
            author &&
              (author.display_name || author.full_name || author.name || author.username)
          );
          if ((!author || !hasAuthorIdentity) && row.user_id && row.user_id !== profile.id) {
            missingIds.add(row.user_id);
          }
          return {
            ...row,
            author,
          };
        });

        if (missingIds.size > 0) {
          const { data: missingProfiles } = await supabase
            .from('profiles')
            .select('*')
            .in('id', Array.from(missingIds));
          if (missingProfiles && missingProfiles.length > 0) {
            const profMap = new Map<string, Profile>();
            const normalizedMissing = (missingProfiles as Record<string, unknown>[]).map((p) => {
              const np = normalizeProfileRecord(p);
              profMap.set(np.id, np);
              return np;
            });
            setCachedProfiles(normalizedMissing);
            for (const m of preNormalized) {
              if (profMap.has(m.user_id)) {
                m.author = profMap.get(m.user_id);
              }
            }
          }
        }

        setCachedProfiles(
          preNormalized.map((m) => m.author).filter((a): a is Profile => Boolean(a))
        );

        setMoments(preNormalized);
        setCachedMoments(preNormalized);
      }
      if (likesRes.data) {
        setLikedIds(
          new Set(
            (likesRes.data as Array<{ moment_id: string }>).map((r) => r.moment_id)
          )
        );
      }
      if (savesRes.data) {
        setSavedIds(
          new Set(
            (savesRes.data as Array<{ moment_id: string }>).map((r) => r.moment_id)
          )
        );
      }
      if (followsRes.data) {
        setFollowingIds(
          new Set(
            (followsRes.data as Array<{ following_id: string }>).map((r) => r.following_id)
          )
        );
      }
      setCommentCounts(countsMap);
      setAcceptedFriendIds(friendRes.acceptedIds);
      setShareFriends(friendRes.acceptedFriends);
    } finally {
      setLoading(false);
    }
  }, [profile, purgeLegacyTestVideos]);

  useEffect(() => {
    loadAllMomentsData();
  }, [loadAllMomentsData]);

  useEffect(() => {
    onDetailViewChange?.(
      showMyMoments || showCreateModal || Boolean(reportTarget) || showPrivacy || Boolean(lightbox)
    );
  }, [showMyMoments, showCreateModal, reportTarget, showPrivacy, lightbox, onDetailViewChange]);

  useEffect(() => {
    const onFollowChanged = (evt: Event) => {
      const detail = (evt as CustomEvent<{ targetId?: string; isFollowing?: boolean }>).detail;
      if (!detail?.targetId) return;
      setFollowingIds((prev) => {
        const next = new Set(prev);
        if (detail.isFollowing) next.add(detail.targetId!);
        else next.delete(detail.targetId!);
        return next;
      });
    };
    window.addEventListener('flow:follow-changed', onFollowChanged);
    return () => window.removeEventListener('flow:follow-changed', onFollowChanged);
  }, []);

  useEffect(() => {
    const syncPrefs = () => {
      const prefs = getChatPrefs(profile?.id);
      setPinnedAccountIds(prefs.pinnedAccountIds);
      setBlockedUserIds(prefs.blockedUserIds);
    };
    syncPrefs();
    window.addEventListener('flow:chat-prefs-changed', syncPrefs);
    return () => window.removeEventListener('flow:chat-prefs-changed', syncPrefs);
  }, [profile?.id]);

  // Realtime updates for Chronicles & Comments
  useEffect(() => {
    if (!profile?.id) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleReload = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        loadAllMomentsData();
      }, 400);
    };
    const handleCommentRealtime = (payload: {
      new?: { moment_id?: string } | null;
      old?: { moment_id?: string } | null;
    }) => {
      scheduleReload();
      const targetMomentId = payload.new?.moment_id || payload.old?.moment_id;
      if (targetMomentId && commentsFetchedRef.current.has(targetMomentId)) {
        commentsFetchedRef.current.delete(targetMomentId);
        window.dispatchEvent(
          new CustomEvent('flow:refresh-moment-comments', { detail: { momentId: targetMomentId } })
        );
      }
    };
    const sub = supabase
      .channel(`chronicles-realtime-${profile.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'moments' }, scheduleReload)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'moments' }, scheduleReload)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'comments' },
        handleCommentRealtime
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'comments' },
        handleCommentRealtime
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'moment_comments' },
        handleCommentRealtime
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'moment_comments' },
        handleCommentRealtime
      )
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(sub);
    };
  }, [profile?.id, loadAllMomentsData]);

  // WeChat-style Chronicles Timeline: newest-first (with pinned creators prioritized), excluding blocked users & test clips
  const visibleMoments = useMemo(() => {
    if (!profile?.id) return [];
    const blockedSet = new Set(blockedUserIds);
    const filtered = moments.filter((m) => {
      if (isLegacyOrTestVideoRow(m)) return false;
      if (m.user_id !== profile.id && blockedSet.has(m.user_id)) return false;
      const vis = m.visibility || 'everyone';
      if (m.user_id === profile.id) return true;
      if (vis === 'only_me') return false;
      if (vis === 'friends') return acceptedFriendIds.has(m.user_id);
      return true;
    });
    return [...filtered].sort((a, b) => {
      const aPin = pinnedAccountIds.indexOf(a.user_id);
      const bPin = pinnedAccountIds.indexOf(b.user_id);
      if (aPin !== -1 && bPin !== -1 && aPin !== bPin) return aPin - bPin;
      if (aPin !== -1 && bPin === -1) return -1;
      if (bPin !== -1 && aPin === -1) return 1;
      const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
      const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
      return bTime - aTime;
    });
  }, [moments, profile?.id, acceptedFriendIds, pinnedAccountIds, blockedUserIds]);

  const myMoments = useMemo(() => {
    if (!profile?.id) return [];
    return moments.filter((m) => m.user_id === profile.id && !isLegacyOrTestVideoRow(m));
  }, [moments, profile?.id]);

  const videoMomentIds = useMemo(
    () => visibleMoments.filter((m) => Boolean(m.video_url)).map((m) => m.id),
    [visibleMoments]
  );

  const feedDisabled =
    subTab !== 'forYou' ||
    showMyMoments ||
    showCreateModal ||
    Boolean(soundSheetMoment) ||
    Boolean(shareMoment) ||
    Boolean(reportTarget) ||
    showPrivacy ||
    Boolean(lightbox);

  useEffect(() => {
    return () => {
      stopTrack();
      if (soundSheetAudioRef.current) {
        soundSheetAudioRef.current.pause();
      }
      if (feedAudioRef.current) {
        feedAudioRef.current.pause();
      }
    };
  }, []);

  const {
    activeId: activeVideoId,
    pausedMap,
    registerItemRef,
    registerVideoRef,
    toggleManualPause,
    setManualPlay,
  } = useViewportVideoFeed({
    videoIds: videoMomentIds,
    root: feedContainerEl,
    minRatio: 0.55,
    disabled: feedDisabled,
    muted: autoplayMuted,
    onFallbackMute: () => {
      setAutoplayMuted(true);
    },
    feedKey: 'chronicles-feed',
  });

  // Unlock browser audio gesture requirement seamlessly on first tap anywhere in Chronicles
  const unlockAudioIfNeeded = useCallback(() => {
    if (!autoplayMuted) return;
    setAutoplayMuted(false);
  }, [autoplayMuted]);

  const activeVideoMoment = useMemo(
    () => (activeVideoId ? visibleMoments.find((m) => m.id === activeVideoId) || null : null),
    [activeVideoId, visibleMoments]
  );

  const hasSeparateAudioUrl = useCallback(
    (m: MomentItem | null | undefined) => {
      if (!m?.audio_url || failedAudioIds[m.id]) return false;
      if (m.audio_url.includes('vc_auto,ac_aac')) return false;
      const audioBase = parseAudioTrimBounds(m.audio_url).baseUrl;
      const videoBase = m.video_url ? parseAudioTrimBounds(m.video_url).baseUrl : '';
      if (!audioBase) return false;
      if (videoBase && audioBase === videoBase) return false;
      return true;
    },
    [failedAudioIds]
  );

  const activeAddedAudio = useMemo(() => {
    if (!hasSeparateAudioUrl(activeVideoMoment) || !activeVideoMoment?.audio_url) return null;
    const parsed = parseAudioTrimBounds(activeVideoMoment.audio_url);
    return parsed.baseUrl ? { momentId: activeVideoMoment.id, ...parsed } : null;
  }, [activeVideoMoment, hasSeparateAudioUrl]);

  useEffect(() => {
    const audio = feedAudioRef.current;
    if (!audio) return;
    const isSlidePaused = activeAddedAudio ? Boolean(pausedMap[activeAddedAudio.momentId]) : true;
    const shouldPlay = Boolean(activeAddedAudio && !feedDisabled && !autoplayMuted && !isSlidePaused);
    if (!shouldPlay || !activeAddedAudio) {
      if (!audio.paused) audio.pause();
      return;
    }
    if (audio.getAttribute('data-track-src') !== activeAddedAudio.baseUrl) {
      audio.setAttribute('data-track-src', activeAddedAudio.baseUrl);
      audio.src = activeAddedAudio.baseUrl;
      audio.currentTime = activeAddedAudio.startSec;
    } else if (audio.paused && activeAddedAudio.startSec > 0 && audio.currentTime < activeAddedAudio.startSec) {
      try {
        audio.currentTime = activeAddedAudio.startSec;
      } catch {
        // ignore seek before metadata
      }
    }
    audio.muted = false;
    audio.play().catch((err: unknown) => {
      const errName = (err as { name?: string } | null)?.name || '';
      if (errName === 'NotAllowedError') {
        setAutoplayMuted(true);
      } else {
        setFailedAudioIds((prev) => ({ ...prev, [activeAddedAudio.momentId]: true }));
      }
    });
  }, [activeAddedAudio, feedDisabled, autoplayMuted, pausedMap]);

  const handleOpenCreateModal = (
    draft?: MomentDraft | null,
    initialSound?: MusicTrack | null,
    mode: 'camera' | 'upload' = 'upload'
  ) => {
    setEditingDraft(draft || null);
    setCreateInitialSound(initialSound || null);
    setCreateInitialMode(draft?.mediaDataUrl ? 'upload' : mode);
    setShowCreateModal(true);
  };

  const soundSheetSrc = useMemo(() => {
    if (!soundSheetMoment) return '';
    return (
      soundSheetRecord?.audio_url ||
      soundSheetMoment.audio_url ||
      (soundSheetMoment.video_url ? deriveFallbackAudioUrl(soundSheetMoment.video_url) : '')
    );
  }, [soundSheetMoment, soundSheetRecord]);

  const soundSheetParsed = useMemo(
    () => (soundSheetSrc ? parseAudioTrimBounds(soundSheetSrc) : { baseUrl: '', startSec: 0, endSec: null }),
    [soundSheetSrc]
  );

  const closeSoundSheet = () => {
    stopTrack();
    if (soundSheetAudioRef.current) {
      soundSheetAudioRef.current.pause();
    }
    setSoundSheetPlaying(false);
    setSoundSheetMoment(null);
    setSoundSheetRecord(null);
  };

  const openSoundSheet = async (momentItem: MomentItem) => {
    closeSoundSheet();
    setSoundSheetMoment(momentItem);
    try {
      let query = supabase.from('original_sounds').select('*');
      if (momentItem.sound_id) {
        query = query.eq('id', momentItem.sound_id);
      } else {
        query = query.eq('moment_id', momentItem.id);
      }
      const { data } = await query.maybeSingle();
      if (data) {
        setSoundSheetRecord(data as OriginalSoundRecord);
      }
    } catch {
      // ignore if original_sounds table unavailable
    }
  };

  // Track views_count when a video becomes active
  useEffect(() => {
    if (!activeVideoId || viewedIdsRef.current.has(activeVideoId)) return;
    viewedIdsRef.current.add(activeVideoId);
    const current = momentsRef.current.find((m) => m.id === activeVideoId);
    if (!current) return;
    const nextViews = (current.views_count || 0) + 1;
    setMoments((prev) =>
      prev.map((m) => (m.id === activeVideoId ? { ...m, views_count: nextViews } : m))
    );
    supabase
      .from('moments')
      .update({ views_count: nextViews })
      .eq('id', activeVideoId)
      .then(() => {});
  }, [activeVideoId]);

  const toggleLike = async (momentId: string, forceLikeOnly = false) => {
    if (!profile?.id) return;
    const alreadyLiked = likedIds.has(momentId);
    if (forceLikeOnly && alreadyLiked) return;

    const target = moments.find((m) => m.id === momentId);
    const nextLiked = forceLikeOnly ? true : !alreadyLiked;
    const delta = nextLiked ? 1 : -1;
    const nextCount = Math.max(0, (target?.likes_count || 0) + delta);

    setLikedIds((prev) => {
      const next = new Set(prev);
      if (nextLiked) next.add(momentId);
      else next.delete(momentId);
      return next;
    });
    setMoments((prev) =>
      prev.map((m) => (m.id === momentId ? { ...m, likes_count: nextCount } : m))
    );

    if (nextLiked) {
      await supabase
        .from('moment_likes')
        .upsert({ moment_id: momentId, user_id: profile.id }, { onConflict: 'moment_id,user_id' });
    } else {
      await supabase
        .from('moment_likes')
        .delete()
        .eq('moment_id', momentId)
        .eq('user_id', profile.id);
    }

    await supabase.from('moments').update({ likes_count: nextCount }).eq('id', momentId);
  };

  const toggleSave = async (momentId: string) => {
    if (!profile?.id) return;
    const isSaved = savedIds.has(momentId);
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (isSaved) next.delete(momentId);
      else next.add(momentId);
      return next;
    });

    if (isSaved) {
      const { error } = await supabase
        .from('moment_saves')
        .delete()
        .eq('moment_id', momentId)
        .eq('user_id', profile.id);
      if (!error) showToast('Removed from saved', 'info');
    } else {
      const { error } = await supabase
        .from('moment_saves')
        .upsert({ moment_id: momentId, user_id: profile.id }, { onConflict: 'moment_id,user_id' });
      if (!error) showToast('Saved Chronicle', 'success');
    }
  };

  const toggleFollow = async (creatorId: string) => {
    if (!profile?.id || creatorId === profile.id) return;
    const isFollowing = followingIds.has(creatorId);

    setFollowingIds((prev) => {
      const next = new Set(prev);
      if (isFollowing) next.delete(creatorId);
      else next.add(creatorId);
      return next;
    });

    if (isFollowing) {
      await supabase
        .from('follows')
        .delete()
        .eq('follower_id', profile.id)
        .eq('following_id', creatorId);
    } else {
      const { error } = await supabase
        .from('follows')
        .upsert(
          { follower_id: profile.id, following_id: creatorId },
          { onConflict: 'follower_id,following_id' }
        );
      if (!error) showToast('Following creator', 'success');
    }
  };

  const handleTogglePinCreator = (creatorId: string, creatorLabel: string) => {
    if (!profile?.id || creatorId === profile.id) return;
    const { prefs, pinned } = togglePinAccount(profile.id, creatorId);
    setPinnedAccountIds(prefs.pinnedAccountIds);
    showToast(
      pinned ? `Pinned ${creatorLabel} to top` : `Unpinned ${creatorLabel}`,
      'info'
    );
  };

  const handleBlockCreator = (creatorId: string, creatorLabel: string) => {
    if (!profile?.id || creatorId === profile.id) return;
    const { prefs, blocked } = toggleBlockUser(profile.id, creatorId);
    setBlockedUserIds(prefs.blockedUserIds);
    showToast(
      blocked
        ? `Blocked ${creatorLabel || 'user'}. Their posts are now hidden.`
        : `Unblocked ${creatorLabel || 'user'}.`,
      blocked ? 'info' : 'success'
    );
  };

  const handleDeleteOwnPost = async (postId: string) => {
    if (!profile?.id || deletingPostId) return;
    setDeletingPostId(postId);
    try {
      await supabase.from('original_sounds').delete().eq('moment_id', postId);
      const { error } = await supabase
        .from('moments')
        .delete()
        .eq('id', postId)
        .eq('user_id', profile.id);
      if (error) {
        showToast(error.message || 'Could not delete Chronicle', 'error');
        return;
      }
      setMoments((prev) => {
        const next = prev.filter((item) => item.id !== postId);
        setCachedMoments(next);
        return next;
      });
      setConfirmDeleteId(null);
      showToast('Chronicle deleted', 'info');
    } finally {
      setDeletingPostId(null);
    }
  };

  const triggerHeartBurst = (momentId: string, clientX: number, clientY: number, rect: DOMRect) => {
    const burst: HeartBurst = {
      id: Date.now() + Math.random(),
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
    setHeartBursts((prev) => ({
      ...prev,
      [momentId]: [...(prev[momentId] || []), burst],
    }));
    setTimeout(() => {
      setHeartBursts((prev) => ({
        ...prev,
        [momentId]: (prev[momentId] || []).filter((b) => b.id !== burst.id),
      }));
    }, 750);
  };

  const handleVideoTap = (moment: MomentItem, e: React.MouseEvent<HTMLElement>) => {
    const now = Date.now();
    const lastTap = lastTapTimeRef.current[moment.id] || 0;
    const rect = e.currentTarget.getBoundingClientRect();

    // Unlock audio smoothly if browser paused audio prior to interaction
    if (autoplayMuted && (moment.video_url || hasSeparateAudioUrl(moment))) {
      setAutoplayMuted(false);
      const stageVid = e.currentTarget.querySelector('video');
      if (stageVid) {
        const forceVidMute = stageVid.dataset.muteVideo === '1';
        stageVid.muted = forceVidMute;
        if (!forceVidMute) {
          stageVid.play().catch(() => {});
        }
      }
      const feedAudio = feedAudioRef.current;
      if (feedAudio && hasSeparateAudioUrl(moment)) {
        feedAudio.muted = false;
        feedAudio.play().catch(() => {});
      }
    }

    if (now - lastTap < 270) {
      if (tapTimersRef.current[moment.id]) {
        clearTimeout(tapTimersRef.current[moment.id]);
        delete tapTimersRef.current[moment.id];
      }
      lastTapTimeRef.current[moment.id] = 0;
      triggerHeartBurst(moment.id, e.clientX, e.clientY, rect);
      toggleLike(moment.id, true);
      return;
    }

    lastTapTimeRef.current[moment.id] = now;
    if (moment.video_url) {
      tapTimersRef.current[moment.id] = setTimeout(() => {
        toggleManualPause(moment.id);
        delete tapTimersRef.current[moment.id];
      }, 220);
    }
  };

  const handleDownloadMoment = async (target: MomentItem, specificImageUrl?: string) => {
    const images = extractChronicleImages(target);
    const media = specificImageUrl || target.video_url || images[0] || target.media_url || target.image_url;
    if (!media) return;
    const isVid = !specificImageUrl && Boolean(target.video_url || /\.(mp4|mov|webm|m4v)(\?|$)/i.test(media));
    const ext = isVid ? 'mp4' : 'jpg';
    showToast(isVid ? 'Attaching LetChat FLOW logo & saving...' : 'Saving...', 'info');
    const authorProfile =
      target.author ||
      (target.user_id === profile?.id && profile ? profile : getCachedProfile(target.user_id) || undefined);
    const creatorHandle = getUsernameHandle(authorProfile) || getDisplayName(authorProfile);
    await fastSaveMedia(media, `letchat-chronicle-${target.id.slice(0, 8)}.${ext}`, {
      brandVideo: isVid,
      brandImage: !isVid,
      creatorHandle,
      externalAudioUrl: isVid && hasSeparateAudioUrl(target) ? target.audio_url : null,
    });
    showToast(isVid ? 'Video saved with LetChat FLOW logo!' : 'Saved to device!', 'success');
  };

  const fetchCommentsForMoment = useCallback(async (momentId: string, force = false) => {
    if (!momentId) return;
    if (!force && commentsFetchedRef.current.has(momentId)) return;
    commentsFetchedRef.current.add(momentId);
    setCommentsLoadingIds((prev) => ({ ...prev, [momentId]: true }));
    try {
      const mapped = await fetchCommentsByMoment(supabase, momentId);
      setCommentsByMomentId((prev) => ({ ...prev, [momentId]: mapped }));
      setCommentCounts((prev) => ({ ...prev, [momentId]: mapped.length }));
    } catch {
      commentsFetchedRef.current.delete(momentId);
    } finally {
      setCommentsLoadingIds((prev) => ({ ...prev, [momentId]: false }));
    }
  }, []);

  // Preload initial comments for visible top posts so WeChat-style comment preview strips populate smoothly
  useEffect(() => {
    if (subTab !== 'forYou' || visibleMoments.length === 0) return;
    const topIds = visibleMoments.slice(0, 6).map((m) => m.id);
    for (const id of topIds) {
      if ((commentCounts[id] || 0) > 0) {
        fetchCommentsForMoment(id);
      }
    }
  }, [subTab, visibleMoments, commentCounts, fetchCommentsForMoment]);

  useEffect(() => {
    const onRefreshComments = (ev: Event) => {
      const detail = (ev as CustomEvent<{ momentId?: string }>).detail;
      if (detail?.momentId) {
        fetchCommentsForMoment(detail.momentId, true);
      }
    };
    window.addEventListener('flow:refresh-moment-comments', onRefreshComments);
    return () => window.removeEventListener('flow:refresh-moment-comments', onRefreshComments);
  }, [fetchCommentsForMoment]);

  const submitMomentComment = async (
    textVal: string,
    stickerUrl?: string,
    voiceData?: { url: string; duration: number },
    targetMoment?: MomentItem | null
  ) => {
    if (!profile?.id || !targetMoment) return;
    const clean = textVal.trim();
    if (!clean && !stickerUrl && !voiceData) return;

    const { comment, error } = await createMomentReply(supabase, {
      momentId: targetMoment.id,
      userId: profile.id,
      content: clean,
      stickerUrl,
      voiceUrl: voiceData?.url,
      duration: voiceData?.duration,
      authorProfile: profile,
    });

    if (error || !comment) {
      showToast(error || 'Could not post comment', 'error');
      return;
    }

    setCommentsByMomentId((prev) => ({
      ...prev,
      [targetMoment.id]: [comment, ...(prev[targetMoment.id] || [])],
    }));
    setCommentCounts((prev) => ({
      ...prev,
      [targetMoment.id]: (prev[targetMoment.id] || 0) + 1,
    }));
    setInlineCommentInputs((prev) => ({ ...prev, [targetMoment.id]: '' }));
    setInlineStickerMomentId((prev) => (prev === targetMoment.id ? null : prev));
  };

  const handleVoiceCommentSend = async (
    file: File,
    durSec: number,
    targetMoment?: MomentItem | null
  ) => {
    if (!profile?.id || !targetMoment) return;
    try {
      const path = `voice-comments/${profile.id}/${Date.now()}.webm`;
      const url = await uploadWithProgress('letchat-media', path, file);
      await submitMomentComment('', undefined, { url, duration: durSec }, targetMoment);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Voice comment upload failed', 'error');
    }
  };

  const deleteOwnComment = async (
    commentId: string,
    targetMoment?: MomentItem | null
  ) => {
    if (!targetMoment) return;
    await deleteMomentReply(supabase, commentId, profile?.id);
    setCommentsByMomentId((prev) => ({
      ...prev,
      [targetMoment.id]: (prev[targetMoment.id] || []).filter((c) => c.id !== commentId),
    }));
    setCommentCounts((prev) => ({
      ...prev,
      [targetMoment.id]: Math.max(0, (prev[targetMoment.id] || 1) - 1),
    }));
  };

  const openShareDrawer = async (m: MomentItem) => {
    setShareMoment(m);
    if (!profile?.id) return;
    const { data } = await supabase
      .from('group_members')
      .select('groups(*)')
      .eq('user_id', profile.id);
    const groups = ((data || []) as unknown as Array<{ groups: GroupItem | null }>)
      .map((r) => r.groups)
      .filter((g): g is GroupItem => Boolean(g));
    setShareGroups(groups);
  };

  const shareMomentToFriend = async (friend: Profile) => {
    if (!profile?.id || !shareMoment) return;
    setSendingShareTo(`dm_${friend.id}`);
    try {
      const images = extractChronicleImages(shareMoment);
      const mediaUrl = shareMoment.video_url || images[0] || shareMoment.media_url || shareMoment.image_url;
      const authorTag = getUsernameHandle(shareMoment.author) || getDisplayName(shareMoment.author);
      const shareText = `✨ Chronicle by ${authorTag}: ${
        shareMoment.caption || shareMoment.text || 'View on LetChat FLOW'
      }`;
      const { error } = await insertCompatibleMessage(supabase, {
        chatId: getDmChatId(profile.id, friend.id),
        senderId: profile.id,
        receiverId: friend.id,
        payload: shareMoment.video_url
          ? {
              type: 'video',
              text: shareText,
              video_url: shareMoment.video_url,
              media_url: shareMoment.video_url,
              forwarded: true,
            }
          : mediaUrl
            ? {
                type: 'image',
                text: shareText,
                image_url: mediaUrl,
                media_url: mediaUrl,
                forwarded: true,
              }
            : { type: 'text', text: shareText, forwarded: true },
        senderProfile: profile,
      });
      if (error) showToast(error, 'error');
      else {
        showToast(`Sent to ${getDisplayName(friend)}`, 'success');
        setShareMoment(null);
      }
    } finally {
      setSendingShareTo(null);
    }
  };

  const shareMomentToGroup = async (group: GroupItem) => {
    if (!profile?.id || !shareMoment) return;
    setSendingShareTo(`grp_${group.id}`);
    try {
      const images = extractChronicleImages(shareMoment);
      const mediaUrl = shareMoment.video_url || images[0] || shareMoment.media_url || shareMoment.image_url;
      const authorTag = getUsernameHandle(shareMoment.author) || getDisplayName(shareMoment.author);
      const shareText = `✨ Chronicle by ${authorTag}: ${
        shareMoment.caption || shareMoment.text || ''
      }`;
      const msgType = shareMoment.video_url ? 'video' : mediaUrl ? 'image' : 'text';
      const { error } = await supabase.from('group_messages').insert({
        group_id: group.id,
        sender_id: profile.id,
        content: shareText.trim() || 'Shared a Chronicle',
        type: msgType,
        media_url: mediaUrl || null,
      });
      if (error) showToast(error.message || 'Could not share to group', 'error');
      else {
        showToast(`Shared to ${group.name}`, 'success');
        setShareMoment(null);
      }
    } finally {
      setSendingShareTo(null);
    }
  };

  const jumpToMomentInFeed = (momentId: string) => {
    setSubTab('forYou');
    setTimeout(() => {
      const el = cardRefs.current[momentId];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setManualPlay(momentId);
    }, 60);
  };

  const blockedSet = useMemo(() => new Set(blockedUserIds), [blockedUserIds]);
  const myDisplayName = getDisplayName(profile) || 'Creator';
  const myHandle = getUsernameHandle(profile);

  return (
    <div
      className="relative h-full w-full flex flex-col bg-[#09090D] text-white overflow-hidden"
      onPointerDown={unlockAudioIfNeeded}
    >
      <audio
        ref={feedAudioRef}
        preload="auto"
        loop
        onError={() => {
          if (activeAddedAudio?.momentId) {
            setFailedAudioIds((prev) => ({ ...prev, [activeAddedAudio.momentId]: true }));
          }
        }}
        onTimeUpdate={(e) => {
          if (!activeAddedAudio || activeAddedAudio.endSec === null) return;
          if (e.currentTarget.currentTime >= activeAddedAudio.endSec) {
            e.currentTarget.currentTime = activeAddedAudio.startSec;
          }
        }}
      />

      {/* Sticky Chronicles Top Bar */}
      <header className="min-h-[56px] px-3 sm:px-4 border-b border-white/10 bg-[#0D0D14]/95 backdrop-blur-xl flex items-center justify-between gap-2 shrink-0 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onBack?.()}
            className="w-11 h-11 rounded-2xl bg-white/[0.06] border border-white/10 flex items-center justify-center text-white hover:bg-white/10 active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] shrink-0"
            aria-label="Back to main app"
            title="Back"
          >
            <ArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-base font-extrabold tracking-tight text-white truncate">
                {subTab === 'news'
                  ? 'News'
                  : subTab === 'search'
                    ? 'Search Chronicles'
                    : 'Chronicles'}
              </h1>
              <span className="text-[11px] font-bold text-zinc-400">· 18+</span>
            </div>
            <p className="text-[11px] text-zinc-400 truncate hidden sm:block">
              Photos, original videos &amp; conversations with your circle
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPrivacy(true)}
            className="min-h-[44px] px-3 rounded-2xl bg-white/[0.05] hover:bg-white/10 border border-white/10 text-xs font-bold text-zinc-200 flex items-center gap-1.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
            aria-label="Privacy Policy and 18+ Safety"
            title="Privacy Policy & 18+ Safety"
          >
            <ShieldCheck size={16} className="text-[#00E5FF]" />
            <span className="hidden xs:inline">Privacy</span>
          </button>
          <button
            type="button"
            onClick={() => handleOpenCreateModal(null, null, 'upload')}
            className="min-h-[44px] px-3.5 rounded-2xl bg-gradient-to-r from-[#FEF08A] via-[#F59E0B] to-[#D97706] text-[#1C1003] font-extrabold text-xs flex items-center gap-1.5 shadow-lg shadow-amber-500/20 hover:brightness-105 active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FDE047]"
          >
            <Plus size={16} strokeWidth={2.75} />
            <span>Post</span>
          </button>
        </div>
      </header>

      {/* Main Subview Content */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        {subTab === 'forYou' && (
          <div
            ref={setFeedContainerEl}
            className="h-full w-full overflow-y-auto overscroll-y-contain bg-[#09090D]"
          >
            <div className="max-w-2xl mx-auto px-3 sm:px-4 py-4 space-y-5 pb-10">
              {/* WeChat-Inspired Chronicles Cover & Quick Composer Header */}
              <section
                aria-label="Chronicles header"
                className="rounded-3xl border border-white/10 bg-gradient-to-br from-[#161326] via-[#101018] to-[#0B1720] overflow-hidden shadow-xl"
              >
                <div className="px-4 py-4 sm:px-5 sm:py-5 flex items-center justify-between gap-3 border-b border-white/[0.08]">
                  <div className="flex items-center gap-3 min-w-0">
                    <ProfileAvatar
                      profile={profile}
                      fallbackName={myDisplayName}
                      sizeClass="w-14 h-14 text-lg"
                      roundedClass="rounded-2xl"
                      ringClass="ring-2 ring-[#00E5FF]/50"
                      badgeSize={15}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-extrabold text-base text-white truncate">
                          {myDisplayName}
                        </span>
                        <VerifiedNameBadge
                          isVerified={profile?.is_verified}
                          username={profile?.username}
                          size={14}
                        />
                      </div>
                      <p className="text-xs text-zinc-400 truncate">
                        {myHandle ? `${myHandle} · ` : ''}
                        {visibleMoments.length} {visibleMoments.length === 1 ? 'Chronicle' : 'Chronicles'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowMyMoments(true)}
                    className="min-h-[44px] px-3.5 rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 text-xs font-bold text-zinc-100 shrink-0 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                  >
                    My Space
                  </button>
                </div>

                {/* Quick Share Bar: Photos (up to 9) or Video / Camera */}
                <div className="p-3 sm:p-4 bg-[#0D0D14]/70 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleOpenCreateModal(null, null, 'upload')}
                    className="flex-1 min-w-[140px] min-h-[44px] px-3.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-left text-xs font-semibold text-zinc-300 flex items-center gap-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                  >
                    <ImageIcon size={17} className="text-[#00E5FF] shrink-0" />
                    <span>Share Photos (up to 9)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenCreateModal(null, null, 'camera')}
                    className="flex-1 min-w-[140px] min-h-[44px] px-3.5 rounded-2xl bg-gradient-to-r from-[#7C3AED]/25 to-[#00E5FF]/20 hover:from-[#7C3AED]/35 hover:to-[#00E5FF]/30 border border-[#00E5FF]/30 text-xs font-bold text-white flex items-center justify-center gap-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                  >
                    <Video size={17} className="text-[#00E5FF] shrink-0" />
                    <span>Record / Upload Video</span>
                  </button>
                </div>
              </section>

              {/* Feed States */}
              {loading ? (
                <div className="space-y-4">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="rounded-3xl bg-[#12121A] border border-white/10 p-4 space-y-3 animate-pulse"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-white/10" />
                        <div className="space-y-1.5 flex-1">
                          <div className="h-3.5 w-32 rounded bg-white/10" />
                          <div className="h-2.5 w-24 rounded bg-white/5" />
                        </div>
                      </div>
                      <div className="h-48 rounded-2xl bg-white/5" />
                    </div>
                  ))}
                </div>
              ) : visibleMoments.length === 0 ? (
                <div className="rounded-3xl border border-white/10 bg-[#12121A] p-8 text-center space-y-4">
                  <div className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-br from-[#7C3AED]/25 to-[#00E5FF]/20 border border-white/10 flex items-center justify-center text-[#00E5FF]">
                    <Compass size={28} />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="font-extrabold text-lg text-white">
                      No Chronicles yet — share your first update
                    </h2>
                    <p className="text-xs text-zinc-400 max-w-sm mx-auto leading-relaxed">
                      Post up to 9 photos or an original video clip. External reposts with third-party app watermarks are automatically blocked to keep Chronicles authentic.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleOpenCreateModal(null, null, 'upload')}
                      className="px-5 min-h-[44px] rounded-2xl bg-gradient-to-br from-[#FEF08A] via-[#F59E0B] to-[#B45309] text-[#1C1003] font-extrabold text-sm inline-flex items-center gap-2 shadow-lg hover:brightness-105 transition"
                    >
                      <Plus size={18} strokeWidth={2.75} />
                      Post Chronicle
                    </button>
                  </div>
                </div>
              ) : (
                visibleMoments.map((m, idx) => {
                  const isVideo = Boolean(m.video_url);
                  const photoUrls = !isVideo ? extractChronicleImages(m) : [];
                  const hasAddedAudio = hasSeparateAudioUrl(m);
                  const isNearViewport = Math.abs(idx) <= 8;
                  const isLiked = likedIds.has(m.id);
                  const isSaved = savedIds.has(m.id);
                  const isOwn = m.user_id === profile?.id;
                  const isFollowing = followingIds.has(m.user_id);
                  const isPinned = pinnedAccountIds.includes(m.user_id);
                  const isPaused = Boolean(pausedMap[m.id]);
                  const cCount = commentCounts[m.id] || 0;
                  const bursts = heartBursts[m.id] || [];
                  const authorProfile =
                    m.author || (isOwn && profile ? profile : getCachedProfile(m.user_id) || undefined);
                  const creatorName = getDisplayName(authorProfile) || 'Member';
                  const creatorHandle = getUsernameHandle(authorProfile);
                  const parsedTags =
                    Array.isArray(m.hashtags) && m.hashtags.length > 0
                      ? m.hashtags
                      : (`${m.caption || ''} ${m.text || ''}`.match(/#([a-zA-Z0-9_]+)/g) || []).map(
                          (t) => t.slice(1)
                        );

                  const rawComments = commentsByMomentId[m.id] || [];
                  const postComments = rawComments.filter(
                    (c) => c.user_id === profile?.id || !blockedSet.has(c.user_id)
                  );
                  const isCommentsLoading = Boolean(commentsLoadingIds[m.id]);
                  const isCommentsExpanded = expandedCommentMomentId === m.id;
                  const inlineInputVal = inlineCommentInputs[m.id] || '';
                  const isInlineStickerOpen = inlineStickerMomentId === m.id;
                  const bodyText = (m.caption || m.text || '').trim();
                  const metaLine = [
                    formatChronicleTime(m.created_at),
                    m.category && m.category !== 'All' ? m.category : null,
                    formatVisibilityLabel(m.visibility),
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <article
                      key={m.id}
                      data-vp-video-id={isVideo ? m.id : undefined}
                      ref={(el) => {
                        cardRefs.current[m.id] = el;
                        if (isVideo) registerItemRef(m.id)(el);
                      }}
                      className="rounded-3xl border border-white/10 bg-[#12121A] p-4 sm:p-5 space-y-3.5 shadow-lg"
                    >
                      {/* Card Header: Avatar + Name + Unboxed Metadata + Safety/Follow Actions */}
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => openUserProfile(authorProfile || { id: m.user_id }, 'moments')}
                            className="shrink-0 rounded-2xl min-w-[44px] min-h-[44px] flex items-center justify-center hover:opacity-90 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                            aria-label={`View ${creatorName} profile`}
                          >
                            <ProfileAvatar
                              profile={authorProfile}
                              fallbackName={creatorName}
                              sizeClass="w-11 h-11 text-sm"
                              roundedClass="rounded-2xl"
                              ringClass="ring-1 ring-white/15"
                              badgeSize={13}
                            />
                          </button>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => openUserProfile(authorProfile || { id: m.user_id }, 'moments')}
                                className="font-extrabold text-sm text-white hover:text-[#00E5FF] transition truncate text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] rounded"
                              >
                                {creatorName}
                              </button>
                              <VerifiedNameBadge
                                isVerified={authorProfile?.is_verified}
                                username={authorProfile?.username}
                                size={13}
                              />
                              {creatorHandle && (
                                <span className="text-xs text-zinc-400 truncate">
                                  {creatorHandle}
                                </span>
                              )}
                            </div>
                            {/* Plain unboxed metadata separated by middle dots */}
                            <p className="text-xs text-zinc-400 mt-0.5 truncate">
                              {metaLine}
                              {isPinned ? ' · Pinned' : ''}
                            </p>
                          </div>
                        </div>

                        {/* Creator Follow / Pin / Block / Report / Own Delete Actions */}
                        <div className="flex items-center gap-1 shrink-0">
                          {!isOwn ? (
                            <>
                              <button
                                type="button"
                                onClick={() => toggleFollow(m.user_id)}
                                className={`min-h-[44px] px-3 rounded-xl text-xs font-bold flex items-center gap-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] ${
                                  isFollowing
                                    ? 'bg-white/[0.06] text-zinc-200 border border-white/10 hover:bg-white/10'
                                    : 'bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white'
                                }`}
                              >
                                {isFollowing ? <Check size={13} /> : <UserPlus size={13} />}
                                <span className="hidden sm:inline">
                                  {isFollowing ? 'Following' : 'Follow'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTogglePinCreator(m.user_id, creatorName)}
                                className={`w-11 h-11 rounded-xl border flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] ${
                                  isPinned
                                    ? 'bg-[#7C3AED]/25 border-[#00E5FF]/50 text-[#00E5FF]'
                                    : 'bg-white/[0.04] border-white/10 text-zinc-400 hover:text-white'
                                }`}
                                aria-label={isPinned ? `Unpin ${creatorName}` : `Pin ${creatorName}`}
                                title={isPinned ? 'Unpin creator' : 'Pin creator to top'}
                              >
                                {isPinned ? <PinOff size={15} /> : <Pin size={15} />}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleBlockCreator(m.user_id, creatorName)}
                                className="w-11 h-11 rounded-xl bg-white/[0.04] hover:bg-red-500/15 border border-white/10 text-zinc-400 hover:text-red-300 flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                                aria-label={`Block ${creatorName}`}
                                title={`Block ${creatorName}`}
                              >
                                <Ban size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setReportTarget({
                                    contentType: 'moment',
                                    contentId: m.id,
                                    reportedUserId: m.user_id,
                                    contentText: m.caption || m.text,
                                  })
                                }
                                className="w-11 h-11 rounded-xl bg-white/[0.04] hover:bg-amber-500/15 border border-white/10 text-zinc-400 hover:text-amber-300 flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                                aria-label={`Report Chronicle by ${creatorName}`}
                                title="Report Chronicle"
                              >
                                <Flag size={15} />
                              </button>
                            </>
                          ) : confirmDeleteId === m.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingPostId === m.id}
                                onClick={() => handleDeleteOwnPost(m.id)}
                                className="min-h-[44px] px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-60"
                              >
                                {deletingPostId === m.id ? 'Deleting...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[44px] px-2.5 rounded-xl bg-white/10 text-xs font-semibold text-zinc-200"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(m.id)}
                              className="w-11 h-11 rounded-xl bg-white/[0.04] hover:bg-red-500/15 border border-white/10 text-zinc-400 hover:text-red-300 flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                              aria-label="Delete your Chronicle"
                              title="Delete Chronicle"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Post Caption & Hashtags */}
                      {bodyText && (
                        <p className="text-sm text-zinc-100 leading-relaxed whitespace-pre-wrap break-words">
                          {bodyText}
                        </p>
                      )}

                      {parsedTags.length > 0 && (
                        <div className="flex flex-wrap gap-x-2.5 gap-y-1">
                          {parsedTags.slice(0, 8).map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => {
                                setSearchSeed(`#${tag}`);
                                setSubTab('search');
                              }}
                              className="text-xs font-bold text-[#00E5FF] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] rounded"
                            >
                              #{tag.replace(/^#/, '')}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Video Stage — Natural Aspect Ratio (object-contain, never zoomed, zero mute speaker overlay) */}
                      {isVideo && m.video_url && (
                        <div
                          onClick={(e) => handleVideoTap(m, e)}
                          className="relative rounded-2xl overflow-hidden bg-black border border-white/10 cursor-pointer select-none flex items-center justify-center"
                        >
                          <video
                            ref={registerVideoRef(m.id)}
                            data-mute-video={hasAddedAudio ? '1' : '0'}
                            src={
                              m.video_url.startsWith('http') && !m.video_url.includes('#')
                                ? `${m.video_url}#t=0.05`
                                : m.video_url
                            }
                            poster={m.thumbnail_url || m.image_url || undefined}
                            loop
                            playsInline
                            preload={isNearViewport ? 'auto' : 'metadata'}
                            className="w-full max-h-[460px] object-contain bg-black"
                          />

                          {/* Double-tap heart burst animations */}
                          {bursts.map((b) => (
                            <div
                              key={b.id}
                              style={{ left: b.x - 36, top: b.y - 36 }}
                              className="absolute z-20 pointer-events-none animate-ping"
                            >
                              <Heart
                                size={72}
                                className="text-pink-500 fill-pink-500 drop-shadow-[0_0_20px_rgba(236,72,153,0.9)]"
                              />
                            </div>
                          ))}

                          {/* Play icon only when manually paused */}
                          {isPaused && (
                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-black/25">
                              <div className="w-14 h-14 rounded-full bg-black/70 border border-white/20 flex items-center justify-center text-white">
                                <Play size={26} fill="white" />
                              </div>
                            </div>
                          )}

                          {(m.duration || 0) > 0 && (
                            <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-lg bg-black/75 text-[11px] font-bold text-white tabular-nums pointer-events-none">
                              {formatDuration(m.duration)}
                            </span>
                          )}
                        </div>
                      )}

                      {/* WeChat 1–9 Multi-Photo Grid */}
                      {!isVideo && photoUrls.length > 0 && (
                        photoUrls.length === 1 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLightbox({
                                images: photoUrls,
                                index: 0,
                                caption: bodyText,
                                creatorHandle: creatorHandle || creatorName,
                              })
                            }
                            className="block w-full rounded-2xl overflow-hidden bg-black border border-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                          >
                            <img
                              src={photoUrls[0]}
                              alt={bodyText || `Photo by ${creatorName}`}
                              loading={isNearViewport ? 'eager' : 'lazy'}
                              decoding="async"
                              className="w-full max-h-[460px] object-contain bg-black mx-auto"
                            />
                          </button>
                        ) : (
                          <div
                            className={`grid gap-1.5 ${
                              photoUrls.length === 2 || photoUrls.length === 4
                                ? 'grid-cols-2 max-w-md'
                                : 'grid-cols-3'
                            }`}
                          >
                            {photoUrls.slice(0, 9).map((imgUrl, photoIdx) => (
                              <button
                                key={`${m.id}-photo-${photoIdx}`}
                                type="button"
                                onClick={() =>
                                  setLightbox({
                                    images: photoUrls,
                                    index: photoIdx,
                                    caption: bodyText,
                                    creatorHandle: creatorHandle || creatorName,
                                  })
                                }
                                className="relative aspect-square rounded-xl overflow-hidden bg-black border border-white/10 hover:brightness-105 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                              >
                                <img
                                  src={imgUrl}
                                  alt={`Photo ${photoIdx + 1} by ${creatorName}`}
                                  loading={isNearViewport ? 'eager' : 'lazy'}
                                  decoding="async"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        )
                      )}

                      {/* Audio / Original Sound Attribution */}
                      {(m.music_name || hasAddedAudio) && (
                        <button
                          type="button"
                          onClick={() => openSoundSheet(m)}
                          className="w-full px-3 min-h-[44px] rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 flex items-center justify-between gap-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-[#7C3AED] to-[#00E5FF] flex items-center justify-center shrink-0">
                              <Music2 size={13} className="text-white" />
                            </div>
                            <span className="text-xs font-semibold text-zinc-200 truncate">
                              {m.music_name || 'Original Sound'}
                            </span>
                          </div>
                          <span className="text-[11px] font-bold text-[#00E5FF] shrink-0">
                            Use sound
                          </span>
                        </button>
                      )}

                      {/* Card Interaction Footer (44px+ accessible touch targets) */}
                      <div className="pt-1 border-t border-white/[0.08] flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => toggleLike(m.id)}
                            className={`min-h-[44px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] ${
                              isLiked
                                ? 'text-pink-400 bg-pink-500/10'
                                : 'text-zinc-300 hover:bg-white/[0.06]'
                            }`}
                            aria-label={isLiked ? 'Unlike Chronicle' : 'Like Chronicle'}
                          >
                            <Heart size={18} className={isLiked ? 'fill-pink-500 text-pink-500' : ''} />
                            <span className="tabular-nums">{formatCompactCount(m.likes_count || 0)}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              fetchCommentsForMoment(m.id, true);
                              setExpandedCommentMomentId((prev) => (prev === m.id ? null : m.id));
                            }}
                            className={`min-h-[44px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] ${
                              isCommentsExpanded
                                ? 'text-[#00E5FF] bg-[#00E5FF]/10'
                                : 'text-zinc-300 hover:bg-white/[0.06]'
                            }`}
                            aria-label="Toggle comments"
                          >
                            <MessageCircle size={18} />
                            <span className="tabular-nums">{formatCompactCount(cCount)}</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => toggleSave(m.id)}
                            className={`min-h-[44px] px-2.5 rounded-xl flex items-center gap-1 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] ${
                              isSaved
                                ? 'text-[#00E5FF] bg-[#00E5FF]/10'
                                : 'text-zinc-300 hover:bg-white/[0.06]'
                            }`}
                            aria-label={isSaved ? 'Remove from saved' : 'Save Chronicle'}
                          >
                            <Bookmark size={17} className={isSaved ? 'fill-[#00E5FF]' : ''} />
                          </button>

                          {(isVideo || photoUrls.length > 0) && (
                            <button
                              type="button"
                              onClick={() => handleDownloadMoment(m)}
                              className="min-h-[44px] px-2.5 rounded-xl text-zinc-300 hover:text-[#00E5FF] hover:bg-white/[0.06] flex items-center gap-1 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                              aria-label={isVideo ? 'Save video with LetChat FLOW watermark' : 'Save media'}
                              title={isVideo ? 'Save video with LetChat FLOW logo' : 'Save photo'}
                            >
                              <Download size={17} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openShareDrawer(m)}
                            className="min-h-[44px] px-3 rounded-xl text-zinc-300 hover:text-white hover:bg-white/[0.06] flex items-center gap-1.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                            aria-label="Share Chronicle"
                          >
                            <Share2 size={17} />
                            <span className="hidden sm:inline">Share</span>
                          </button>
                        </div>
                      </div>

                      {/* WeChat-Style Likes & Inline Comments Box directly inside the Chronicle Card */}
                      {(isCommentsExpanded || postComments.length > 0 || (m.likes_count || 0) > 0) && (
                        <div className="rounded-2xl bg-[#0B0B11] border border-white/[0.08] p-3 space-y-2.5">
                          {(m.likes_count || 0) > 0 && (
                            <div className="flex items-center gap-2 text-xs text-zinc-300 pb-2 border-b border-white/[0.06]">
                              <Heart size={13} className="text-pink-400 fill-pink-500 shrink-0" />
                              <span className="font-semibold">
                                {m.likes_count}{' '}
                                {m.likes_count === 1 ? 'person liked this' : 'people liked this'}
                                {isLiked ? ' (including you)' : ''}
                              </span>
                            </div>
                          )}

                          {isCommentsExpanded && (
                            <>
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  submitMomentComment(inlineInputVal, undefined, undefined, m);
                                }}
                                className="flex items-center gap-1.5"
                              >
                                <WeChatHoldToRecordButton
                                  compact
                                  iconColor="#00E5FF"
                                  onSendVoice={(file, durSec) =>
                                    handleVoiceCommentSend(file, durSec, m)
                                  }
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInlineStickerMomentId((prev) => (prev === m.id ? null : m.id))
                                  }
                                  className="w-10 h-10 rounded-xl bg-white/[0.06] hover:bg-white/10 flex items-center justify-center text-[#00E5FF] shrink-0"
                                  aria-label="Sticker"
                                >
                                  <Sticker size={16} />
                                </button>
                                <input
                                  type="text"
                                  value={inlineInputVal}
                                  onChange={(e) =>
                                    setInlineCommentInputs((prev) => ({
                                      ...prev,
                                      [m.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Write a comment..."
                                  className="flex-1 min-w-0 px-3 min-h-[42px] rounded-xl bg-white/[0.06] border border-white/10 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-[#00E5FF]"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    openKeyboard({
                                      id: `chronicle-comment-${m.id}`,
                                      label: 'Comment on Chronicle',
                                      placeholder: 'Write a comment...',
                                      text: inlineInputVal,
                                      sendLabel: 'Post',
                                      allowEmptySubmit: false,
                                      onChange: (nextVal) =>
                                        setInlineCommentInputs((prev) => ({
                                          ...prev,
                                          [m.id]: nextVal,
                                        })),
                                      onSubmit: (finalText) =>
                                        submitMomentComment(finalText, undefined, undefined, m),
                                    })
                                  }
                                  className="w-10 h-10 rounded-xl bg-white/[0.06] hover:bg-white/10 flex items-center justify-center text-zinc-300 shrink-0"
                                  title="FLOW Keyboard"
                                  aria-label="FLOW Keyboard"
                                >
                                  <Keyboard size={16} />
                                </button>
                                <button
                                  type="submit"
                                  disabled={!inlineInputVal.trim()}
                                  className="w-10 h-10 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white flex items-center justify-center disabled:opacity-45 shrink-0"
                                  aria-label="Post comment"
                                >
                                  <Send size={15} />
                                </button>
                              </form>

                              {isInlineStickerOpen && (
                                <div className="border border-white/10 rounded-xl max-h-44 overflow-y-auto overscroll-contain">
                                  <StickerPicker
                                    onClose={() => setInlineStickerMomentId(null)}
                                    onSelectSticker={(url) =>
                                      submitMomentComment('', url, undefined, m)
                                    }
                                  />
                                </div>
                              )}
                            </>
                          )}

                          {isCommentsLoading && postComments.length === 0 ? (
                            <p className="text-xs text-zinc-400 py-1">Loading comments...</p>
                          ) : postComments.length === 0 && isCommentsExpanded ? (
                            <p className="text-xs text-zinc-400 py-1">
                              No comments yet. Start the conversation!
                            </p>
                          ) : (
                            <div className="space-y-2">
                              {(isCommentsExpanded ? postComments : postComments.slice(0, 3)).map((c) => {
                                const commentUserName =
                                  getDisplayName(c.user) ||
                                  (c.user_id === profile?.id
                                    ? getDisplayName(profile) || 'You'
                                    : 'Member');
                                const replyBody = c.content || c.text;
                                return (
                                  <div key={c.id} className="flex items-start gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openUserProfile(c.user || { id: c.user_id }, 'moments')
                                      }
                                      className="shrink-0 rounded-full hover:opacity-90 mt-0.5"
                                      aria-label={`View ${commentUserName} profile`}
                                    >
                                      <ProfileAvatar
                                        profile={c.user}
                                        fallbackName={commentUserName}
                                        sizeClass="w-7 h-7 text-[10px]"
                                        roundedClass="rounded-full"
                                        badgeSize={9}
                                      />
                                    </button>
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center justify-between gap-2">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            openUserProfile(c.user || { id: c.user_id }, 'moments')
                                          }
                                          className="inline-flex items-center gap-1 text-xs font-bold text-[#00E5FF] hover:underline truncate"
                                        >
                                          <span>{commentUserName}</span>
                                          <VerifiedNameBadge
                                            isVerified={c.user?.is_verified}
                                            username={c.user?.username}
                                            size={11}
                                          />
                                        </button>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          <span className="text-[11px] text-zinc-500">
                                            {formatChronicleTime(c.created_at)}
                                          </span>
                                          {c.user_id === profile?.id ? (
                                            <button
                                              type="button"
                                              onClick={() => deleteOwnComment(c.id, m)}
                                              className="p-1.5 text-zinc-500 hover:text-red-400"
                                              aria-label="Delete comment"
                                            >
                                              <Trash2 size={13} />
                                            </button>
                                          ) : (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setReportTarget({
                                                  contentType: 'comment',
                                                  contentId: c.id,
                                                  reportedUserId: c.user_id,
                                                  contentText: replyBody,
                                                })
                                              }
                                              className="p-1.5 text-zinc-500 hover:text-amber-300"
                                              aria-label="Report comment"
                                              title="Report comment"
                                            >
                                              <Flag size={12} />
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                      {c.sticker_url && (
                                        <img
                                          src={c.sticker_url}
                                          alt="Sticker"
                                          className="w-16 h-16 object-contain mt-1 rounded-xl"
                                        />
                                      )}
                                      {c.voice_url ? (
                                        <div className="mt-1.5">
                                          <VoiceNotePlayer
                                            url={c.voice_url}
                                            duration={c.duration}
                                            isMine={c.user_id === profile?.id}
                                            compact
                                          />
                                        </div>
                                      ) : (
                                        replyBody && (
                                          <p className="text-xs text-zinc-200 mt-0.5 break-words leading-relaxed">
                                            {replyBody}
                                          </p>
                                        )
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                              {!isCommentsExpanded && postComments.length > 3 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    fetchCommentsForMoment(m.id, true);
                                    setExpandedCommentMomentId(m.id);
                                  }}
                                  className="text-xs font-bold text-[#00E5FF] hover:underline pt-1"
                                >
                                  View all {postComments.length} comments
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        )}

        {subTab === 'search' && (
          <SearchMomentsView
            moments={visibleMoments}
            initialQuery={searchSeed}
            followingIds={followingIds}
            onToggleFollow={toggleFollow}
            onSelectMoment={jumpToMomentInFeed}
          />
        )}

        {subTab === 'news' && <NewsMomentsView />}
      </div>

      {/* Chronicles Bottom Navigation Bar: Chronicles | Search | Gold + | News | My Posts */}
      <nav className="h-16 shrink-0 border-t border-white/10 bg-[#0A0A0A]/95 grid grid-cols-5 items-center px-1 z-30">
        <button
          type="button"
          onClick={() => setSubTab('forYou')}
          className={`flex flex-col items-center justify-center gap-1 min-h-[44px] text-[10px] sm:text-[11px] font-bold whitespace-nowrap transition relative ${
            subTab === 'forYou' ? 'text-[#00E5FF]' : 'text-zinc-400 hover:text-white'
          }`}
        >
          {subTab === 'forYou' && (
            <span className="absolute top-0 w-7 h-0.5 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#00E5FF]" />
          )}
          <Compass size={19} strokeWidth={subTab === 'forYou' ? 2.4 : 1.8} />
          <span>Chronicles</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('search')}
          className={`flex flex-col items-center justify-center gap-1 min-h-[44px] text-[10px] sm:text-[11px] font-bold whitespace-nowrap transition relative ${
            subTab === 'search' ? 'text-[#00E5FF]' : 'text-zinc-400 hover:text-white'
          }`}
        >
          {subTab === 'search' && (
            <span className="absolute top-0 w-7 h-0.5 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#00E5FF]" />
          )}
          <Search size={19} strokeWidth={subTab === 'search' ? 2.4 : 1.8} />
          <span>Search</span>
        </button>

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={() => handleOpenCreateModal(null, null, 'camera')}
            className="w-12 h-11 rounded-2xl bg-gradient-to-br from-[#FEF08A] via-[#F59E0B] to-[#B45309] text-[#1C1003] flex items-center justify-center ring-2 ring-[#FDE047]/65 shadow-[0_0_18px_rgba(245,158,11,0.5)] hover:brightness-105 active:scale-95 transition"
            aria-label="Create Chronicle"
            title="Create Chronicle (Photos & Video)"
          >
            <Plus size={22} strokeWidth={2.75} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setSubTab('news')}
          className={`flex flex-col items-center justify-center gap-1 min-h-[44px] text-[10px] sm:text-[11px] font-bold whitespace-nowrap transition relative ${
            subTab === 'news' ? 'text-[#00E5FF]' : 'text-zinc-400 hover:text-white'
          }`}
        >
          {subTab === 'news' && (
            <span className="absolute top-0 w-7 h-0.5 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#00E5FF]" />
          )}
          <Newspaper size={19} strokeWidth={subTab === 'news' ? 2.4 : 1.8} />
          <span>News</span>
        </button>

        <button
          type="button"
          onClick={() => setShowMyMoments(true)}
          className={`flex flex-col items-center justify-center gap-1 min-h-[44px] text-[10px] sm:text-[11px] font-bold whitespace-nowrap transition ${
            showMyMoments ? 'text-[#00E5FF]' : 'text-zinc-400 hover:text-white'
          }`}
        >
          <User size={19} strokeWidth={showMyMoments ? 2.4 : 1.8} />
          <span>My Posts</span>
        </button>
      </nav>

      {/* Photo Gallery Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-[70] bg-black/95 flex flex-col"
          onClick={() => setLightbox(null)}
        >
          <div
            className="px-4 py-3 flex items-center justify-between gap-3 border-b border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-xs font-bold text-zinc-200 tabular-nums">
              {lightbox.index + 1} / {lightbox.images.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const targetUrl = lightbox.images[lightbox.index];
                  showToast('Saving photo with LetChat FLOW watermark...', 'info');
                  await fastSaveMedia(targetUrl, `letchat-chronicle-photo-${lightbox.index + 1}.jpg`, {
                    brandImage: true,
                    creatorHandle: lightbox.creatorHandle,
                  });
                  showToast('Photo saved!', 'success');
                }}
                className="min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-[#00E5FF] flex items-center gap-1.5"
              >
                <Download size={15} />
                <span>Save</span>
              </button>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="w-11 h-11 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
                aria-label="Close photo viewer"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div
            className="flex-1 min-h-0 relative flex items-center justify-center p-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightbox.images[lightbox.index]}
              alt={lightbox.caption || `Photo ${lightbox.index + 1}`}
              className="max-w-full max-h-full object-contain rounded-xl"
            />
            {lightbox.images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setLightbox((prev) =>
                      prev
                        ? {
                            ...prev,
                            index: (prev.index - 1 + prev.images.length) % prev.images.length,
                          }
                        : null
                    )
                  }
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/70 border border-white/20 flex items-center justify-center text-white hover:bg-black"
                  aria-label="Previous photo"
                >
                  <ChevronLeft size={22} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLightbox((prev) =>
                      prev
                        ? {
                            ...prev,
                            index: (prev.index + 1) % prev.images.length,
                          }
                        : null
                    )
                  }
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/70 border border-white/20 flex items-center justify-center text-white hover:bg-black"
                  aria-label="Next photo"
                >
                  <ChevronRight size={22} />
                </button>
              </>
            )}
          </div>

          {lightbox.caption && (
            <div
              className="px-4 py-3 border-t border-white/10 text-xs text-zinc-200 max-h-24 overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {lightbox.caption}
            </div>
          )}
        </div>
      )}

      {/* My Chronicles Space */}
      {showMyMoments && (
        <MyMomentsView
          myMoments={myMoments}
          commentCounts={commentCounts}
          onBack={() => setShowMyMoments(false)}
          onOpenCreate={(draft) => handleOpenCreateModal(draft)}
          onDeleted={(id) => setMoments((prev) => prev.filter((m) => m.id !== id))}
          onPinnedToggled={(id, nextPinned) =>
            setMoments((prev) =>
              prev.map((m) => (m.id === id ? { ...m, is_pinned: nextPinned } : m))
            )
          }
        />
      )}

      {/* Create / Record Chronicle Modal */}
      {showCreateModal && (
        <CreateMomentModal
          initialDraft={editingDraft}
          initialSound={createInitialSound}
          initialMode={createInitialMode}
          onClose={() => {
            setShowCreateModal(false);
            setEditingDraft(null);
            setCreateInitialSound(null);
          }}
          onPublished={(newMoment) => {
            const hydrated: MomentItem = {
              ...newMoment,
              author: newMoment.author
                ? normalizeProfileRecord(newMoment.author as unknown as Record<string, unknown>)
                : profile || undefined,
            };
            setMoments((prev) => {
              const next = [hydrated, ...prev.filter((m) => m.id !== hydrated.id)];
              setCachedMoments(next);
              return next;
            });
            setSubTab('forYou');
            setTimeout(() => {
              if (feedContainerEl) {
                feedContainerEl.scrollTo({ top: 0, behavior: 'smooth' });
              }
              if (hydrated.video_url) {
                setManualPlay(hydrated.id);
              }
            }, 90);
          }}
          onDraftSaved={() => {
            loadAllMomentsData();
          }}
        />
      )}

      {/* Sound Detail / Use This Sound Sheet */}
      {soundSheetMoment && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={closeSoundSheet}
        >
          <audio
            ref={soundSheetAudioRef}
            src={soundSheetParsed.baseUrl || undefined}
            preload="auto"
            onLoadedMetadata={(e) => {
              if (soundSheetParsed.startSec > 0) {
                try {
                  e.currentTarget.currentTime = soundSheetParsed.startSec;
                } catch {
                  // ignore seek error
                }
              }
            }}
            onTimeUpdate={(e) => {
              if (
                soundSheetParsed.endSec !== null &&
                e.currentTarget.currentTime >= soundSheetParsed.endSec
              ) {
                e.currentTarget.pause();
                e.currentTarget.currentTime = soundSheetParsed.startSec;
                setSoundSheetPlaying(false);
              }
            }}
            onEnded={() => setSoundSheetPlaying(false)}
          />
          <div
            className="w-full sm:max-w-md bg-[#12121A] border border-white/15 rounded-t-3xl sm:rounded-3xl p-4 space-y-4 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-14 h-14 rounded-2xl overflow-hidden bg-gradient-to-br from-[#7C3AED] to-[#00E5FF] flex items-center justify-center shrink-0">
                  {soundSheetRecord?.cover_url || soundSheetMoment.author?.avatar_url ? (
                    <img
                      src={soundSheetRecord?.cover_url || soundSheetMoment.author?.avatar_url || ''}
                      alt={soundSheetMoment.music_name || 'Original Sound'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Disc3 size={24} className={soundSheetPlaying ? 'animate-spin text-white' : 'text-white'} />
                  )}
                </div>
                <div className="min-w-0">
                  <h4 className="font-extrabold text-sm truncate">
                    {soundSheetRecord?.title || soundSheetMoment.music_name || 'Original Sound'}
                  </h4>
                  <p className="text-xs text-zinc-400 truncate">
                    {soundSheetMoment.author
                      ? getUsernameHandle(soundSheetMoment.author) || getDisplayName(soundSheetMoment.author)
                      : 'Creator Sound'}
                    {soundSheetRecord ? ` · ${soundSheetRecord.use_count || 0} uses` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeSoundSheet}
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
                aria-label="Close sound sheet"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const audio = soundSheetAudioRef.current;
                  if (!soundSheetParsed.baseUrl || !audio) {
                    showToast('No audio preview available for this post.', 'info');
                    return;
                  }
                  if (soundSheetPlaying) {
                    audio.pause();
                    setSoundSheetPlaying(false);
                    return;
                  }
                  stopTrack();
                  if (feedAudioRef.current && !feedAudioRef.current.paused) {
                    feedAudioRef.current.pause();
                  }
                  if (soundSheetParsed.startSec > 0 && audio.currentTime < soundSheetParsed.startSec) {
                    try {
                      audio.currentTime = soundSheetParsed.startSec;
                    } catch {
                      // ignore seek error before metadata
                    }
                  }
                  setSoundSheetPlaying(true);
                  audio.play().catch(() => setSoundSheetPlaying(false));
                }}
                className="flex-1 min-h-[44px] rounded-2xl bg-white/[0.08] hover:bg-white/15 border border-white/10 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                {soundSheetPlaying ? (
                  <>
                    <Pause size={15} /> Pause
                  </>
                ) : (
                  <>
                    <Play size={15} /> Play Sound
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  const targetMoment = soundSheetMoment;
                  const targetRec = soundSheetRecord;
                  const soundUrl =
                    targetRec?.audio_url ||
                    targetMoment.audio_url ||
                    (targetMoment.video_url
                      ? deriveFallbackAudioUrl(targetMoment.video_url)
                      : '');
                  const trackToUse: MusicTrack = {
                    id: targetRec ? `orig_${targetRec.id}` : `moment_sound_${targetMoment.id}`,
                    soundId: targetRec?.id || targetMoment.sound_id || undefined,
                    creatorId: targetRec?.creator_id || targetMoment.user_id,
                    useCount: targetRec?.use_count || 0,
                    isOriginalSound: true,
                    artist: targetMoment.author
                      ? getUsernameHandle(targetMoment.author) || getDisplayName(targetMoment.author)
                      : 'Creator',
                    title:
                      targetRec?.title ||
                      targetMoment.music_name ||
                      'Original Sound',
                    category: 'Original Sounds',
                    cover: targetRec?.cover_url || targetMoment.author?.avatar_url || '',
                    previewUrl: soundUrl,
                    duration: targetMoment.duration || 30,
                  };
                  closeSoundSheet();
                  handleOpenCreateModal(null, trackToUse);
                }}
                className="flex-1 min-h-[44px] rounded-2xl bg-gradient-to-r from-[#FE2C55] to-[#7C3AED] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-lg"
              >
                <Music2 size={15} /> Use this sound
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Share Chronicle Sheet */}
      {shareMoment && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setShareMoment(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[75vh] bg-[#12121A] border border-white/10 rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <p className="font-bold text-sm">Share Chronicle</p>
              <button
                type="button"
                onClick={() => setShareMoment(null)}
                className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const images = extractChronicleImages(shareMoment);
                    const link =
                      shareMoment.video_url ||
                      images[0] ||
                      shareMoment.media_url ||
                      shareMoment.image_url ||
                      window.location.href;
                    const ok = await copyToClipboard(link);
                    if (ok) showToast('Chronicle link copied!', 'success');
                    setShareMoment(null);
                  }}
                  className="p-3 min-h-[44px] rounded-2xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/10 flex items-center justify-center gap-2 text-xs font-bold"
                >
                  <Copy size={15} className="text-[#00E5FF]" />
                  <span>Copy Link</span>
                </button>
                {(shareMoment.video_url ||
                  extractChronicleImages(shareMoment).length > 0 ||
                  shareMoment.media_url ||
                  shareMoment.image_url) && (
                  <button
                    type="button"
                    onClick={async () => {
                      const target = shareMoment;
                      setShareMoment(null);
                      await handleDownloadMoment(target);
                    }}
                    className="p-3 min-h-[44px] rounded-2xl bg-[#00E5FF]/15 hover:bg-[#00E5FF]/25 border border-[#00E5FF]/30 flex items-center justify-center gap-2 text-xs font-bold text-[#00E5FF]"
                  >
                    <Download size={15} />
                    <span>
                      {shareMoment.video_url ? 'Save Video (LetChat Logo)' : 'Save Media'}
                    </span>
                  </button>
                )}
              </div>

              {shareGroups.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <Users size={12} /> Send to Chatroom
                  </p>
                  <div className="space-y-1.5">
                    {shareGroups.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        disabled={sendingShareTo === `grp_${g.id}`}
                        onClick={() => shareMomentToGroup(g)}
                        className="w-full p-2.5 min-h-[44px] rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/10 flex items-center justify-between text-xs font-semibold"
                      >
                        <span className="truncate">{g.name}</span>
                        <span className="text-[#00E5FF]">Send</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {shareFriends.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <UserCheck size={12} /> Send to Friend
                  </p>
                  <div className="space-y-1.5">
                    {shareFriends.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        disabled={sendingShareTo === `dm_${f.id}`}
                        onClick={() => shareMomentToFriend(f)}
                        className="w-full p-2.5 min-h-[44px] rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/10 flex items-center justify-between text-xs font-semibold"
                      >
                        <span className="truncate">
                          {f.full_name || f.name} (@{f.username})
                        </span>
                        <span className="text-[#00E5FF]">Send</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <PrivacyPolicyModal open={showPrivacy} onClose={() => setShowPrivacy(false)} />
      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />
    </div>
  );
}
