import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Video,
  Phone,
  MoreHorizontal,
  Plus,
  Smile,
  Sticker,
  Image as ImageIcon,
  Film,
  Camera,
  FileText,
  X,
  Download,
  Reply,
  Forward,
  Trash2,
  Flag,
  Music,
  Check,
  CheckCheck,
  Palette,
  Search,
  UserCheck,
  Pencil,
  Copy,
  Ban,
  Send,
} from 'lucide-react';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, uploadWithProgress } from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import { useFlowKeyboard } from '../../context/KeyboardContext';
import { useUserProfile } from '../../context/UserProfileContext';
import {
  compressImage,
  compressVideoForNetwork,
  copyToClipboard,
  detectFlaggedContent,
  fastSaveMedia,
  formatBytes,
  formatDuration,
  formatLastSeen,
  getVideoMetadata,
  isUserOnline,
} from '../../utils/mediaUtils';
import {
  canEditMessageWithinWindow,
  deleteCompatibleMessage,
  editCompatibleMessage,
  fetchConversationMessages,
  getDmChatId,
  insertCompatibleMessage,
  markMessagesAsReadCompatible,
  normalizeMediaKind,
  normalizeReactionsMap,
  toggleMessageReactionCompatible,
} from '../../utils/chatMessageCodec';
import {
  acceptFriendRequest,
  getRelationshipStatus,
  RelationshipStatus,
  sendFriendRequest,
} from '../../utils/friendService';
import {
  getAvatarInitial,
  getCachedMessages,
  getDisplayName,
  setCachedMessages,
} from '../../utils/appCache';
import { ProfileAvatar, VerifiedNameBadge } from '../Common/VerifiedBadge';
import { WeChatHoldToRecordButton, VoiceNotePlayer } from '../Voice/WeChatVoiceBar';
import StickerPicker from '../Stickers/StickerPicker';
import ReportModal from '../Modals/ReportModal';
import SetupSqlModal from '../Modals/SetupSqlModal';
import ChatAppearanceModal from '../Modals/ChatAppearanceModal';
import TonePickerModal from '../Modals/TonePickerModal';
import LetChatKeyboard, { applyAutoCorrectAtCursor } from './LetChatKeyboard';
import { ChatItem, Message, Profile, ReportTarget } from '../../types';
import {
  getChatAppearanceOverride,
  getChatSurfaceStyle,
  getChatThemeById,
} from '../../utils/chatThemes';
import {
  playReceiveSound,
  playRecordStartBeep,
  playSendSound,
} from '../../utils/messageSounds';
import {
  clearMessageDraft,
  loadMessageDraft,
  saveMessageDraft,
} from '../../utils/draftStorage';
import {
  ChatUserPrefs,
  getChatPrefs,
  markDeletedForMe,
  toggleBlockUser,
} from '../../utils/chatPrefsStorage';

const QUICK_EMOJIS = ['😀', '😂', '❤️', '🔥', '👍', '🙌', '🇬🇭', '⚽', '🎉', '🙏', '😍', '💯'];
const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍', '🔥'];

function formatChatTimeSeparator(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfMsgDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfMsgDay) / 86_400_000);
  const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (dayDiff === 0) return `Today ${timeStr}`;
  if (dayDiff === 1) return `Yesterday ${timeStr}`;
  const dateStr = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${dateStr} ${timeStr}`;
}

interface ChatRoomProps {
  chat: ChatItem;
  receiverId?: string | null;
  onBack: () => void;
  onStartCall: (peer: Profile, callType: 'video' | 'voice') => void;
  friendsList: Profile[];
}

export default function ChatRoom({
  chat,
  receiverId: propReceiverId,
  onBack,
  onStartCall,
  friendsList,
}: ChatRoomProps) {
  const { profile, refreshProfile } = useAuth();
  const {
    lowDataMode,
    isSlowNetwork,
    keyboardTheme,
    keyboardSoundEnabled,
    keyboardVibrateEnabled,
    chatTheme: globalChatTheme,
    chatWallpaper: globalChatWallpaper,
    customWallpaperUrl: globalCustomWallpaperUrl,
  } = useSettings();
  const { showToast } = useToast();
  const { closeKeyboard } = useFlowKeyboard();
  const { openUserProfile } = useUserProfile();

  const initialReceiverId = !chat.isGroup
    ? propReceiverId || chat.receiverId || chat.peer?.id || null
    : null;
  const [receiverId, setReceiverId] = useState<string | null>(initialReceiverId);
  const receiverIdRef = useRef<string | null>(initialReceiverId);

  const getActiveReceiverId = (): string | null => {
    if (chat.isGroup) return null;
    return (
      receiverIdRef.current ||
      propReceiverId ||
      chat.receiverId ||
      chat.peer?.id ||
      receiverId ||
      null
    );
  };

  useEffect(() => {
    const nextReceiverId = !chat.isGroup
      ? propReceiverId || chat.receiverId || chat.peer?.id || null
      : null;
    receiverIdRef.current = nextReceiverId;
    setReceiverId(nextReceiverId);
  }, [chat.id, chat.isGroup, chat.peer?.id, chat.receiverId, propReceiverId]);

  const [messages, setMessages] = useState<Message[]>([]);
  const [peerProfile, setPeerProfile] = useState<Profile | undefined>(chat.peer);
  const [, setPresenceTick] = useState(0);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [text, setText] = useState<string>(() => loadMessageDraft(profile?.id, chat.id));
  const [cursorPos, setCursorPos] = useState<number>(() =>
    loadMessageDraft(profile?.id, chat.id).length
  );
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [showAttach, setShowAttach] = useState(false);

  const textRef = useRef(text);
  const cursorPosRef = useRef(cursorPos);
  textRef.current = text;
  cursorPosRef.current = cursorPos;
  const draftSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const draft = loadMessageDraft(profile?.id, chat.id);
    setText(draft);
    setCursorPos(draft.length);
  }, [chat.id, profile?.id]);

  useEffect(() => {
    if (showKeyboard) {
      const t = setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return () => clearTimeout(t);
    }
  }, [showKeyboard]);

  useEffect(() => {
    return () => {
      if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
    };
  }, []);

  const updateDraftText = useCallback(
    (nextValOrFn: string | ((prev: string) => string), explicitCursor?: number) => {
      setText((prev) => {
        const nextVal = typeof nextValOrFn === 'function' ? nextValOrFn(prev) : nextValOrFn;
        textRef.current = nextVal;
        if (typeof explicitCursor === 'number') {
          const clamped = Math.max(0, Math.min(explicitCursor, nextVal.length));
          cursorPosRef.current = clamped;
          setCursorPos(clamped);
        } else {
          setCursorPos((cur) => {
            const clamped = Math.max(0, Math.min(cur, nextVal.length));
            cursorPosRef.current = clamped;
            return clamped;
          });
        }
        if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
        const uid = profile?.id;
        const cid = chat.id;
        draftSaveTimerRef.current = setTimeout(() => {
          saveMessageDraft(uid, cid, nextVal);
        }, 350);
        return nextVal;
      });
    },
    [profile?.id, chat.id]
  );

  const clearDraftImmediate = useCallback(() => {
    if (draftSaveTimerRef.current) {
      clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    textRef.current = '';
    cursorPosRef.current = 0;
    setText('');
    setCursorPos(0);
    clearMessageDraft(profile?.id, chat.id);
  }, [profile?.id, chat.id]);
  const [showStickers, setShowStickers] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showMenu, setShowMenu] = useState(false);

  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null);
  const [activeMsgMenu, setActiveMsgMenu] = useState<Message | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [needsSchemaSql, setNeedsSchemaSql] = useState(false);
  const [showSqlModal, setShowSqlModal] = useState(false);
  const [showAppearanceModal, setShowAppearanceModal] = useState(false);
  const [showToneModal, setShowToneModal] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(60);
  const [chatPrefs, setChatPrefs] = useState<ChatUserPrefs>(() => getChatPrefs(profile?.id));
  const [appearanceRev, setAppearanceRev] = useState(0);
  const [showMsgSearch, setShowMsgSearch] = useState(false);
  const [msgSearchQuery, setMsgSearchQuery] = useState('');
  const [relationshipStatus, setRelationshipStatus] = useState<RelationshipStatus>('accepted');

  useEffect(() => {
    setVisibleLimit(60);
  }, [chat.id]);

  useEffect(() => {
    setChatPrefs(getChatPrefs(profile?.id));
    const onPrefsChanged = () => setChatPrefs(getChatPrefs(profile?.id));
    window.addEventListener('flow:chat-prefs-changed', onPrefsChanged);
    return () => window.removeEventListener('flow:chat-prefs-changed', onPrefsChanged);
  }, [profile?.id]);

  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);

  const [recordingVoice, setRecordingVoice] = useState(false);
  const [recordingVideo, setRecordingVideo] = useState(false);
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);
  const [recSeconds, setRecSeconds] = useState(0);
  const [playedAudioIds, setPlayedAudioIds] = useState<Record<string, true>>(() => {
    try {
      const saved = localStorage.getItem('letchat_played_audio_ids');
      return saved ? (JSON.parse(saved) as Record<string, true>) : {};
    } catch {
      return {};
    }
  });

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const voiceCancelledRef = useRef(false);
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recStartTimeRef = useRef<number>(0);
  const audioStartingRef = useRef<boolean>(false);
  const stopRequestedBeforeReadyRef = useRef<boolean>(false);
  const camPreviewRef = useRef<HTMLVideoElement | null>(null);
  const longPressTriggeredRef = useRef(false);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const channelSubscribedRef = useRef(false);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingTrackedRef = useRef(false);
  const lastTypingTrackAtRef = useRef(0);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const knownMessageIdsRef = useRef<Set<string>>(new Set());
  const initialMessagesLoadedRef = useRef(false);
  const loadingInFlightRef = useRef(false);
  const pendingReadBroadcastRef = useRef<{ messageIds: string[]; readAt: string } | null>(null);
  const localReadOverlayRef = useRef<Record<string, { read_at: string; readerId: string }>>({});

  const uploadToFastBucket = async (
    folder: 'audio' | 'video' | 'chat',
    file: File,
    onProgress?: (pct: number) => void
  ): Promise<string> => {
    const safeName = (file.name || 'media').replace(/[^a-zA-Z0-9._-]/g, '_');
    const primaryPath = `chat/${chat.id}/${folder}/${Date.now()}_${safeName}`;
    try {
      // Primary provisioned bucket ('letchat-media') avoids failed 404 roundtrips
      return await uploadWithProgress('letchat-media', primaryPath, file, onProgress);
    } catch (primaryErr) {
      try {
        return await uploadWithProgress('chat-media', `${folder}/${Date.now()}_${safeName}`, file, onProgress);
      } catch {
        try {
          return await uploadWithProgress('letchat-media', `moments/${profile?.id || 'shared'}/${Date.now()}_${safeName}`, file, onProgress);
        } catch {
          if (file.type.startsWith('audio/') || file.type.startsWith('image/')) {
            return await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') resolve(reader.result);
                else reject(primaryErr);
              };
              reader.onerror = () => reject(primaryErr);
              reader.readAsDataURL(file);
            });
          }
          throw primaryErr;
        }
      }
    }
  };

  const uploadChatMedia = async (file: File, onProgress?: (pct: number) => void): Promise<string> => {
    const folder = file.type.startsWith('audio/')
      ? 'audio'
      : file.type.startsWith('video/')
        ? 'video'
        : 'chat';
    return uploadToFastBucket(folder, file, onProgress);
  };

  const broadcastReadReceipt = (messageIds: string[], readAt: string) => {
    if (!profile?.id || messageIds.length === 0) return;
    if (channelRef.current && channelSubscribedRef.current) {
      channelRef.current
        .send({
          type: 'broadcast',
          event: 'read_receipt',
          payload: {
            readerId: profile.id,
            chatId: chat.id,
            messageIds,
            readAt,
          },
        })
        .catch(() => {});
      pendingReadBroadcastRef.current = null;
    } else {
      const prevIds = pendingReadBroadcastRef.current?.messageIds || [];
      pendingReadBroadcastRef.current = {
        messageIds: Array.from(new Set([...prevIds, ...messageIds])),
        readAt,
      };
    }
  };

  const applyReadReceiptsToState = (messageIds: string[], readerId: string, readAt: string) => {
    if (messageIds.length === 0) return;
    const idSet = new Set(messageIds);
    for (const mid of messageIds) {
      localReadOverlayRef.current[mid] = { read_at: readAt, readerId };
    }
    setMessages((prev) =>
      prev.map((m) =>
        idSet.has(m.id)
          ? {
              ...m,
              read_at: m.read_at || readAt,
              read_by: Array.from(new Set([...(m.read_by || []), readerId])),
            }
          : m
      )
    );
  };

  const loadMessages = async () => {
    if (!profile || loadingInFlightRef.current) return;
    loadingInFlightRef.current = true;
    try {
      const senderLookup = (senderId: string) =>
        senderId === profile.id
          ? profile
          : !chat.isGroup && chat.peer?.id === senderId
            ? chat.peer
            : friendsList.find((f) => f.id === senderId);

      const targetReceiverId = getActiveReceiverId();
      const { messages: rows, error } = await fetchConversationMessages(supabase, {
        chatId: chat.id,
        isGroup: chat.isGroup,
        myId: profile.id,
        peerId: targetReceiverId || undefined,
        senderLookup,
      });

      if (!error) {
        if (!initialMessagesLoadedRef.current) {
          rows.forEach((r) => knownMessageIdsRef.current.add(r.id));
          initialMessagesLoadedRef.current = true;
        } else {
          for (const r of rows) {
            if (!knownMessageIdsRef.current.has(r.id)) {
              knownMessageIdsRef.current.add(r.id);
              if (
                r.sender_id !== profile.id &&
                !getChatPrefs(profile.id).mutedChatIds.includes(chat.id)
              ) {
                playReceiveSound({ messageId: r.id, vibrate: true });
              }
            }
          }
        }

        const mergedRows = rows.map((r) => {
          const overlay = localReadOverlayRef.current[r.id];
          if (!overlay) return r;
          return {
            ...r,
            read_at: r.read_at || overlay.read_at,
            read_by: Array.from(new Set([...(r.read_by || []), overlay.readerId])),
          };
        });

        setMessages((prev) => {
          const pendingLocal = prev.filter(
            (m) => m.isSending && !mergedRows.some((r) => r.id === m.id)
          );
          return [...mergedRows, ...pendingLocal];
        });
        setCachedMessages(chat.id, mergedRows);

        const { updatedIds, readAt } = await markMessagesAsReadCompatible(supabase, {
          messages: mergedRows,
          readerId: profile.id,
        });
        if (updatedIds.length > 0) {
          applyReadReceiptsToState(updatedIds, profile.id, readAt);
          broadcastReadReceipt(updatedIds, readAt);
        }
      }
    } finally {
      loadingInFlightRef.current = false;
      setLoadingMessages(false);
    }
  };

  useEffect(() => {
    const peerId = getActiveReceiverId();
    if (chat.isGroup || !profile?.id || !peerId) {
      setRelationshipStatus('accepted');
      return;
    }
    let mounted = true;
    getRelationshipStatus(supabase, profile.id, peerId).then((st) => {
      if (mounted) setRelationshipStatus(st);
    });
    return () => {
      mounted = false;
    };
  }, [chat.id, chat.isGroup, profile?.id, receiverId]);

  useEffect(() => {
    setPeerProfile(chat.peer);
  }, [chat.peer]);

  useEffect(() => {
    const peerId = getActiveReceiverId();
    if (chat.isGroup || !peerId) return;

    const refreshPeerProfile = async () => {
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', peerId)
        .maybeSingle();
      if (data) {
        setPeerProfile(data as Profile);
      }
    };

    refreshPeerProfile();
    const profileChannel = supabase
      .channel(`peer-status-${peerId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${peerId}` },
        (payload) => {
          if (payload.new) {
            setPeerProfile(payload.new as Profile);
          }
        }
      )
      .subscribe();

    const statusTimer = setInterval(() => {
      refreshPeerProfile();
      setPresenceTick((t) => t + 1);
    }, 30_000);

    return () => {
      clearInterval(statusTimer);
      supabase.removeChannel(profileChannel);
    };
  }, [chat.id, chat.isGroup, receiverId]);

  useEffect(() => {
    knownMessageIdsRef.current = new Set();
    initialMessagesLoadedRef.current = false;
    const cached = getCachedMessages(chat.id);
    if (cached && cached.length > 0) {
      cached.forEach((m) => knownMessageIdsRef.current.add(m.id));
      setMessages(cached);
      setLoadingMessages(false);
    } else {
      setMessages([]);
      setLoadingMessages(true);
    }
    setTypingUsers([]);
    loadMessages();

    channelSubscribedRef.current = false;
    isTypingTrackedRef.current = false;
    lastTypingTrackAtRef.current = 0;

    type TypingPresenceEntry = {
      userId?: string;
      name?: string;
      isTyping?: boolean;
      typingAt?: number;
    };

    const ch = supabase.channel(`room-${chat.id}`, {
      config: {
        presence: {
          key: profile?.id || `anon_${Math.random().toString(36).slice(2, 8)}`,
        },
      },
    });

    const syncPresenceTyping = () => {
      const state = ch.presenceState<TypingPresenceEntry>();
      const now = Date.now();
      const activeNames: string[] = [];
      const seenIds = new Set<string>();

      for (const [key, presences] of Object.entries(state)) {
        for (const entry of presences) {
          const uid = entry.userId || key;
          if (!uid || uid === profile?.id) continue;
          const isRecent = !entry.typingAt || now - entry.typingAt < 10_000;
          if (entry.isTyping && isRecent && !seenIds.has(uid)) {
            seenIds.add(uid);
            const fallbackName =
              (!chat.isGroup && chat.peer?.id === uid ? chat.peer.name : undefined) ||
              friendsList.find((f) => f.id === uid)?.name ||
              'Someone';
            activeNames.push(entry.name || fallbackName);
          }
        }
      }
      setTypingUsers(activeNames);
    };

    ch.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'messages' },
      (payload) => {
        const row = (payload.new || payload.old || {}) as Record<string, unknown>;
        const peerIdForRealtime = getActiveReceiverId();
        const matchesChat =
          row.chat_id === chat.id ||
          (!chat.isGroup &&
            peerIdForRealtime &&
            ((row.sender_id === profile?.id && row.receiver_id === peerIdForRealtime) ||
              (row.sender_id === peerIdForRealtime && row.receiver_id === profile?.id))) ||
          payload.eventType === 'DELETE';
        if (matchesChat) {
          if (
            payload.eventType === 'INSERT' &&
            row.sender_id &&
            row.sender_id !== profile?.id &&
            !getChatPrefs(profile?.id).mutedChatIds.includes(chat.id)
          ) {
            playReceiveSound({
              messageId: typeof row.id === 'string' ? row.id : undefined,
              vibrate: true,
            });
          }
          loadMessages();
        }
      }
    )
      .on('broadcast', { event: 'read_receipt' }, ({ payload }) => {
        const p = payload as {
          readerId?: string;
          messageIds?: string[];
          readAt?: string;
        } | null;
        if (!p || !p.readerId || p.readerId === profile?.id) return;
        const ids = Array.isArray(p.messageIds) ? p.messageIds : [];
        const at = typeof p.readAt === 'string' && p.readAt ? p.readAt : new Date().toISOString();
        applyReadReceiptsToState(ids, p.readerId, at);
      })
      .on('broadcast', { event: 'message_reaction' }, ({ payload }) => {
        const p = payload as {
          messageId?: string;
          reactions?: Record<string, string[]>;
        } | null;
        if (!p?.messageId) return;
        const nextMap = normalizeReactionsMap(p.reactions);
        setMessages((prev) =>
          prev.map((m) => (m.id === p.messageId ? { ...m, reactions: nextMap } : m))
        );
      })
      .on('broadcast', { event: 'message_edited' }, ({ payload }) => {
        const p = payload as {
          messageId?: string;
          text?: string;
          editedAt?: string;
        } | null;
        if (!p?.messageId || typeof p.text !== 'string') return;
        const messageId = p.messageId;
        const nextText = p.text;
        const nextEditedAt = p.editedAt || new Date().toISOString();
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  text: nextText,
                  content: nextText,
                  is_edited: true,
                  edited_at: nextEditedAt,
                }
              : m
          )
        );
      })
      .on('broadcast', { event: 'message_deleted' }, ({ payload }) => {
        const p = payload as { messageId?: string } | null;
        if (!p?.messageId) return;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === p.messageId
              ? {
                  ...m,
                  deleted_for_everyone: true,
                  text: 'This message was deleted',
                  image_url: null,
                  video_url: null,
                  sticker_url: null,
                  voice_url: null,
                  file_url: null,
                  media_url: null,
                }
              : m
          )
        );
      })
      .on('presence', { event: 'sync' }, syncPresenceTyping)
      .on('presence', { event: 'join' }, syncPresenceTyping)
      .on('presence', { event: 'leave' }, syncPresenceTyping)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          channelSubscribedRef.current = true;
          if (profile?.id) {
            await ch.track({
              userId: profile.id,
              name: getDisplayName(profile) || profile.username || 'Account',
              isTyping: false,
              typingAt: 0,
            });
            if (pendingReadBroadcastRef.current) {
              const pending = pendingReadBroadcastRef.current;
              pendingReadBroadcastRef.current = null;
              broadcastReadReceipt(pending.messageIds, pending.readAt);
            }
          }
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
          channelSubscribedRef.current = false;
        }
      });

    channelRef.current = ch;
    const pollTimer = setInterval(() => {
      loadMessages();
    }, 4000);

    return () => {
      clearInterval(pollTimer);
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      channelSubscribedRef.current = false;
      isTypingTrackedRef.current = false;
      ch.untrack().catch(() => {});
      supabase.removeChannel(ch);
    };
  }, [chat.id, chat.peer?.id, profile?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: messages.length > 40 ? 'auto' : 'smooth' });
  }, [messages.length, typingUsers.length, showKeyboard]);

  // Allow hardware keyboard typing on desktop when LetChatKeyboard is open (bound once, zero per-keystroke re-registration)
  useEffect(() => {
    if (!showKeyboard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const curText = textRef.current;
      const curPos = cursorPosRef.current;

      if (e.key === 'Escape') {
        setShowKeyboard(false);
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCursorPos((c) => Math.max(0, c - 1));
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCursorPos((c) => Math.min(curText.length, c + 1));
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        if (curPos > 0) {
          const chars = Array.from(curText.slice(0, curPos));
          chars.pop();
          const nextPrefix = chars.join('');
          const nextText = `${nextPrefix}${curText.slice(curPos)}`;
          updateDraftText(nextText, nextPrefix.length);
          setTypingPresenceRef.current(nextText.trim().length > 0);
        }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const corrected = applyAutoCorrectAtCursor(curText, curPos);
        sendPlainTextRef.current(corrected.nextValue);
        return;
      }
      if (e.key.length === 1) {
        e.preventDefault();
        const nextText = `${curText.slice(0, curPos)}${e.key}${curText.slice(curPos)}`;
        updateDraftText(nextText, curPos + 1);
        setTypingPresenceRef.current(nextText.trim().length > 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showKeyboard, updateDraftText]);

  const setTypingPresence = (isTyping: boolean) => {
    if (!profile?.id || !channelRef.current || !channelSubscribedRef.current) return;

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }

    const now = Date.now();
    if (isTyping) {
      if (!isTypingTrackedRef.current || now - lastTypingTrackAtRef.current > 1200) {
        isTypingTrackedRef.current = true;
        lastTypingTrackAtRef.current = now;
        channelRef.current
          .track({
            userId: profile.id,
            name: getDisplayName(profile) || profile.username || 'Account',
            isTyping: true,
            typingAt: now,
          })
          .catch(() => {});
      }
      typingTimeoutRef.current = setTimeout(() => {
        setTypingPresence(false);
      }, 2500);
    } else if (isTypingTrackedRef.current) {
      isTypingTrackedRef.current = false;
      lastTypingTrackAtRef.current = 0;
      channelRef.current
        .track({
          userId: profile.id,
          name: getDisplayName(profile) || profile.username || 'Account',
          isTyping: false,
          typingAt: 0,
        })
        .catch(() => {});
    }
  };

  const sendMessage = async (payload: Partial<Message>) => {
    const targetReceiverId = getActiveReceiverId();
    if (!chat.isGroup && !targetReceiverId) {
      showToast('Select a chat first', 'error');
      return;
    }

    const activeProfile = profile || (await refreshProfile());
    if (!activeProfile) {
      showToast('Creating your profile failed. Please sign in again.', 'error');
      return;
    }
    if (chat.isGroup && activeProfile.is_muted) {
      showToast('Your account is currently muted by an administrator.', 'error');
      return;
    }
    const contentText = payload.text || '';
    const isFlagged = chat.isGroup ? detectFlaggedContent(contentText) : false;

    const { message: inserted, error } = await insertCompatibleMessage(supabase, {
      chatId: chat.id,
      senderId: activeProfile.id,
      receiverId: targetReceiverId,
      payload: {
        ...payload,
        text: contentText,
        reply_to_id: replyTo?.id || null,
        is_flagged: isFlagged,
        read_by: [activeProfile.id],
      },
      senderProfile: activeProfile,
    });

    if (error) {
      if (error.includes('messages_sender_id_fkey') || error.includes('Setup SQL')) {
        setNeedsSchemaSql(true);
      }
      showToast(error || 'Failed to send message', 'error');
      return;
    }

    setNeedsSchemaSql(false);
    if (inserted) {
      setMessages((prev) =>
        prev.some((m) => m.id === inserted.id) ? prev : [...prev, inserted]
      );
    }
    setReplyTo(null);
  };

  const saveEditedMessage = async (msg: Message, rawNewText: string) => {
    const trimmed = rawNewText.trim();
    if (!trimmed) {
      showToast('Message cannot be empty', 'error');
      return;
    }
    if (!canEditMessageWithinWindow(msg.created_at)) {
      showToast('Messages can only be edited within 15 minutes of sending.', 'error');
      setEditingMsg(null);
      return;
    }

    const { editedAt, error } = await editCompatibleMessage(supabase, msg, trimmed);
    if (error) {
      showToast(error, 'error');
      return;
    }

    const finalEditedAt = editedAt || new Date().toISOString();
    setMessages((prev) => {
      const next = prev.map((m) =>
        m.id === msg.id
          ? {
              ...m,
              text: trimmed,
              content: trimmed,
              is_edited: true,
              edited_at: finalEditedAt,
            }
          : m
      );
      setCachedMessages(chat.id, next);
      return next;
    });

    if (channelRef.current && channelSubscribedRef.current) {
      channelRef.current
        .send({
          type: 'broadcast',
          event: 'message_edited',
          payload: {
            messageId: msg.id,
            text: trimmed,
            editedAt: finalEditedAt,
          },
        })
        .catch(() => {});
    }

    setEditingMsg(null);
    clearDraftImmediate();
    setTypingPresence(false);
    showToast('Message edited', 'success');
  };

  const sendPlainText = async (rawTextToSend: string) => {
    const trimmed = rawTextToSend.trim();
    if (!trimmed) return;

    if (editingMsg) {
      await saveEditedMessage(editingMsg, trimmed);
      return;
    }

    const targetReceiverId = getActiveReceiverId();
    if (!chat.isGroup && !targetReceiverId) {
      showToast('Select a chat first', 'error');
      return;
    }
    if (!chat.isGroup && targetReceiverId && chatPrefs.blockedUserIds.includes(targetReceiverId)) {
      showToast('Unblock this contact first to send messages.', 'error');
      return;
    }

    playSendSound();
    clearDraftImmediate();
    setTypingPresence(false);
    await sendMessage({ type: 'text', text: trimmed });
  };

  const sendPlainTextRef = useRef(sendPlainText);
  sendPlainTextRef.current = sendPlainText;
  const setTypingPresenceRef = useRef(setTypingPresence);
  setTypingPresenceRef.current = setTypingPresence;
  const sendMessageRef = useRef(sendMessage);
  sendMessageRef.current = sendMessage;
  const toggleVoiceRef = useRef<() => void>(() => {});
  toggleVoiceRef.current = () => {
    if (recordingVoice) {
      stopAudio(false);
    } else {
      startAudio();
    }
  };
  const cameraRef = useRef<() => void>(() => {});
  const shareLocationRef = useRef<() => void>(() => {});

  const handleKeyboardChangeText = useCallback(
    (nextText: string, nextCursor: number) => {
      updateDraftText(nextText, nextCursor);
      setTypingPresenceRef.current(nextText.trim().length > 0);
    },
    [updateDraftText]
  );

  const handleKeyboardMoveCursor = useCallback((delta: number) => {
    setCursorPos((cur) => {
      const next = Math.max(0, Math.min(textRef.current.length, cur + delta));
      cursorPosRef.current = next;
      return next;
    });
  }, []);

  const handleKeyboardSend = useCallback((finalText: string) => {
    sendPlainTextRef.current(finalText);
  }, []);

  const handleKeyboardSelectGif = useCallback((url: string) => {
    playSendSound();
    sendMessageRef.current({
      type: 'image',
      media_type: 'image',
      media_url: url,
      image_url: url,
    });
  }, []);

  const handleKeyboardOpenStickers = useCallback(() => {
    setShowKeyboard(false);
    setShowAttach(false);
    setShowEmoji(false);
    setShowStickers(true);
  }, []);

  const handleKeyboardToggleVoiceRecord = useCallback(() => {
    toggleVoiceRef.current();
  }, []);

  const handleKeyboardOpenVoiceFile = useCallback(() => {
    audioInputRef.current?.click();
  }, []);

  const handleKeyboardCamera = useCallback(() => {
    cameraRef.current();
  }, []);

  const handleKeyboardShareLocation = useCallback(() => {
    shareLocationRef.current();
  }, []);

  const handleKeyboardDismiss = useCallback(() => {
    setShowKeyboard(false);
    setTypingPresenceRef.current(false);
  }, []);

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const corrected = applyAutoCorrectAtCursor(text, cursorPos);
    await sendPlainText(corrected.nextValue);
  };

  const handleToggleReaction = async (msg: Message, emoji: string) => {
    if (!profile) return;
    const prevReactions = normalizeReactionsMap(msg.reactions);
    const { reactions: nextReactions, error } = await toggleMessageReactionCompatible(supabase, {
      message: msg,
      emoji,
      userId: profile.id,
    });

    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, reactions: nextReactions } : m))
    );
    setActiveMsgMenu(null);

    if (error) {
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, reactions: prevReactions } : m))
      );
      showToast(error, 'error');
      return;
    }

    if (channelRef.current && channelSubscribedRef.current) {
      channelRef.current
        .send({
          type: 'broadcast',
          event: 'message_reaction',
          payload: { messageId: msg.id, reactions: nextReactions },
        })
        .catch(() => {});
    }
  };

  const handleShareLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      showToast('Location is not available on this device.', 'error');
      return;
    }
    showToast('Getting your location...', 'info');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude.toFixed(5);
        const lng = pos.coords.longitude.toFixed(5);
        playSendSound();
        await sendMessage({
          type: 'text',
          text: `📍 Current Location (${lat}, ${lng})\nhttps://maps.google.com/?q=${lat},${lng}`,
        });
      },
      () => {
        showToast('Location permission denied.', 'error');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };
  shareLocationRef.current = handleShareLocation;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setShowAttach(false);
    setUploadPct(10);
    try {
      const processed = await compressImage(file, { lowDataMode, isSlowNetwork });
      const url = await uploadChatMedia(processed, setUploadPct);
      playSendSound();
      await sendMessage({ type: 'image', image_url: url, file_size: processed.size });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Photo upload failed', 'error');
    } finally {
      setUploadPct(null);
    }
  };

  const sendMessageLocal = (params: {
    type: 'audio' | 'video';
    blob: Blob;
    duration?: number;
    fileName?: string;
  }) => {
    if (!profile) return null;
    const localUrl = URL.createObjectURL(params.blob);
    const tempId = `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const optimistic: Message = {
      id: tempId,
      chat_id: chat.id,
      sender_id: profile.id,
      receiver_id: !chat.isGroup ? chat.peer?.id || null : null,
      text: '',
      type: params.type,
      media_type: params.type,
      media_url: localUrl,
      voice_url: params.type === 'audio' ? localUrl : null,
      video_url: params.type === 'video' ? localUrl : null,
      file_name: params.fileName || null,
      file_size: params.blob.size,
      duration: params.duration || 0,
      created_at: new Date().toISOString(),
      sender: profile,
      isSending: true,
    };
    setMessages((prev) => [...prev, optimistic]);
    return { tempId, localUrl };
  };

  const replaceOptimisticMessage = (
    tempId: string,
    localUrl: string,
    saved: Message | null
  ) => {
    setMessages((prev) => {
      if (!saved) {
        return prev.map((m) => (m.id === tempId ? { ...m, isSending: false } : m));
      }
      const withoutDup = prev.filter((m) => m.id !== saved.id);
      const replaced = withoutDup.map((m) => (m.id === tempId ? saved : m));
      return replaced.some((m) => m.id === saved.id) ? replaced : [...replaced, saved];
    });
    if (saved) {
      setTimeout(() => URL.revokeObjectURL(localUrl), 1500);
    }
  };

  const sendVideo = async (file?: File) => {
    if (!file) return;
    const targetReceiverId = getActiveReceiverId();
    if (!chat.isGroup && !targetReceiverId) {
      showToast('Select a chat first', 'error');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      showToast('Video too big, max 50MB', 'error');
      return;
    }
    const activeProfile = profile || (await refreshProfile());
    if (!activeProfile) {
      showToast('Creating your profile failed. Please sign in again.', 'error');
      return;
    }
    setShowAttach(false);

    // Show instantly - optimistic UI
    playSendSound();
    const local = sendMessageLocal({
      type: 'video',
      blob: file,
      fileName: file.name,
    });

    try {
      const meta = await getVideoMetadata(file);
      let finalFile = file;
      const slowThreshold = lowDataMode || isSlowNetwork ? 1.8 * 1024 * 1024 : 5 * 1024 * 1024;
      const shouldCompress = lowDataMode || isSlowNetwork || file.size > slowThreshold;
      if (shouldCompress) {
        finalFile = await compressVideoForNetwork(
          file,
          { lowDataMode, isSlowNetwork },
          (p) => setUploadPct(Math.round(p * 0.4))
        );
      }
      const url = await uploadToFastBucket('video', finalFile, (p) =>
        setUploadPct(shouldCompress ? 40 + Math.round(p * 0.6) : p)
      );
      const { message: inserted, error } = await insertCompatibleMessage(supabase, {
        chatId: chat.id,
        senderId: activeProfile.id,
        receiverId: targetReceiverId,
        payload: {
          type: 'video',
          media_type: 'video',
          media_url: url,
          video_url: url,
          file_size: finalFile.size,
          duration: meta.duration,
          read_by: [activeProfile.id],
        },
        senderProfile: activeProfile,
      });
      if (error) {
        if (error.includes('messages_sender_id_fkey') || error.includes('Setup SQL')) {
          setNeedsSchemaSql(true);
        }
        showToast(error, 'error');
      }
      if (local) replaceOptimisticMessage(local.tempId, local.localUrl, inserted);
    } catch (err) {
      if (local) {
        setMessages((prev) => prev.filter((m) => m.id !== local.tempId));
        URL.revokeObjectURL(local.localUrl);
      }
      showToast(err instanceof Error ? err.message : 'Video upload failed', 'error');
    } finally {
      setUploadPct(null);
    }
  };

  const handleDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (chat.isGroup && file.size > 50 * 1024 * 1024) {
      showToast('Document exceeds 50MB limit.', 'error');
      return;
    }
    setShowAttach(false);
    setUploadPct(5);
    try {
      const url = await uploadChatMedia(file, setUploadPct);
      playSendSound();
      await sendMessage({
        type: 'document',
        file_url: url,
        file_name: file.name,
        file_size: file.size,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Document upload failed', 'error');
    } finally {
      setUploadPct(null);
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const targetReceiverId = getActiveReceiverId();
    if (!chat.isGroup && !targetReceiverId) {
      showToast('Select a chat first', 'error');
      return;
    }
    if (chat.isGroup && file.size > 30 * 1024 * 1024) {
      showToast('Audio file exceeds 30MB limit.', 'error');
      return;
    }
    setShowAttach(false);
    playSendSound();
    const local = sendMessageLocal({
      type: 'audio',
      blob: file,
      fileName: file.name,
    });
    try {
      const duration = await new Promise<number>((resolve) => {
        const audioEl = document.createElement('audio');
        audioEl.preload = 'metadata';
        const objectUrl = URL.createObjectURL(file);
        audioEl.src = objectUrl;
        audioEl.onloadedmetadata = () => {
          const secs = Number.isFinite(audioEl.duration) ? Math.round(audioEl.duration) : 0;
          URL.revokeObjectURL(objectUrl);
          resolve(secs);
        };
        audioEl.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          resolve(0);
        };
      });

      const url = await uploadToFastBucket('audio', file, setUploadPct);
      const activeProfile = profile || (await refreshProfile());
      if (activeProfile) {
        const { message: inserted, error } = await insertCompatibleMessage(supabase, {
          chatId: chat.id,
          senderId: activeProfile.id,
          receiverId: targetReceiverId,
          payload: {
            type: 'audio',
            media_type: 'audio',
            media_url: url,
            voice_url: url,
            file_name: file.name,
            file_size: file.size,
            duration,
            read_by: [activeProfile.id],
          },
          senderProfile: activeProfile,
        });
        if (error) showToast(error, 'error');
        if (local) replaceOptimisticMessage(local.tempId, local.localUrl, inserted);
      }
    } catch (err) {
      if (local) {
        setMessages((prev) => prev.filter((m) => m.id !== local.tempId));
        URL.revokeObjectURL(local.localUrl);
      }
      showToast(err instanceof Error ? err.message : 'Audio upload failed', 'error');
    } finally {
      setUploadPct(null);
    }
  };

  // WeChat-style Hold-to-Record Voice Note Upload Handler (<0.2s optimistic dispatch)
  const handleWeChatVoiceSend = async (file: File, dur: number) => {
    const targetReceiverId = getActiveReceiverId();
    if (!chat.isGroup && !targetReceiverId) {
      showToast('Select a chat first', 'error');
      return;
    }
    playSendSound();
    const local = sendMessageLocal({
      type: 'audio',
      blob: file,
      duration: dur,
      fileName: file.name,
    });
    const replyParentId = replyTo?.id || null;
    if (replyTo) setReplyTo(null);

    try {
      const activeProfile = profile || (await refreshProfile());
      if (!activeProfile) {
        showToast('Creating your profile failed. Please sign in again.', 'error');
        return;
      }
      const url = await uploadToFastBucket('audio', file);
      const { message: inserted, error } = await insertCompatibleMessage(supabase, {
        chatId: chat.id,
        senderId: activeProfile.id,
        receiverId: targetReceiverId,
        payload: {
          type: 'audio',
          media_type: 'audio',
          media_url: url,
          voice_url: url,
          duration: dur,
          file_size: file.size,
          reply_to_id: replyParentId,
          read_by: [activeProfile.id],
        },
        senderProfile: activeProfile,
      });
      if (error) {
        if (error.includes('messages_sender_id_fkey') || error.includes('Setup SQL')) {
          setNeedsSchemaSql(true);
        }
        showToast(error, 'error');
      }
      if (local) replaceOptimisticMessage(local.tempId, local.localUrl, inserted);
    } catch (err) {
      if (local) {
        setMessages((prev) => prev.filter((m) => m.id !== local.tempId));
        URL.revokeObjectURL(local.localUrl);
      }
      showToast(err instanceof Error ? err.message : 'Audio upload failed', 'error');
    }
  };

  // 1. FAST AUDIO RECORDER (under 0.2s optimistic send, 24kbps mono < 100KB/10s)
  const startAudio = async () => {
    const initialTargetReceiverId = getActiveReceiverId();
    if (!chat.isGroup && !initialTargetReceiverId) {
      showToast('Select a chat first', 'error');
      return;
    }
    if (audioStartingRef.current || recordingVoice) return;
    audioStartingRef.current = true;
    stopRequestedBeforeReadyRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (stopRequestedBeforeReadyRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        audioStartingRef.current = false;
        stopRequestedBeforeReadyRef.current = false;
        return;
      }

      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(
        (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)
      );
      let rec: MediaRecorder;
      try {
        rec = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 24_000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 24_000 });
      } catch {
        rec = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      }

      const chunks: Blob[] = [];
      voiceCancelledRef.current = false;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recStartTimeRef.current = Date.now();

      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recTimerRef.current) clearInterval(recTimerRef.current);
        if (voiceCancelledRef.current || chunks.length === 0) {
          voiceCancelledRef.current = false;
          return;
        }
        const targetReceiverId = getActiveReceiverId();
        if (!chat.isGroup && !targetReceiverId) {
          showToast('Select a chat first', 'error');
          return;
        }
        const dur = Math.max(1, Math.round((Date.now() - recStartTimeRef.current) / 1000));
        const mimeType = rec.mimeType || preferredMime || 'audio/webm';
        const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunks, { type: mimeType });
        const file = new File([blob], `audio_${Date.now()}.${ext}`, { type: mimeType });

        // Show instantly - optimistic UI
        playSendSound();
        const local = sendMessageLocal({
          type: 'audio',
          blob,
          duration: dur,
        });

        // Upload + insert in background
        try {
          const url = await uploadToFastBucket('audio', file);
          const activeProfile = profile || (await refreshProfile());
          if (!activeProfile) {
            showToast('Creating your profile failed. Please sign in again.', 'error');
            return;
          }
          const { message: inserted, error } = await insertCompatibleMessage(supabase, {
            chatId: chat.id,
            senderId: activeProfile.id,
            receiverId: targetReceiverId,
            payload: {
              type: 'audio',
              media_type: 'audio',
              media_url: url,
              voice_url: url,
              duration: dur,
              file_size: blob.size,
              read_by: [activeProfile.id],
            },
            senderProfile: activeProfile,
          });
          if (error) {
            if (error.includes('messages_sender_id_fkey') || error.includes('Setup SQL')) {
              setNeedsSchemaSql(true);
            }
            showToast(error, 'error');
          }
          if (local) replaceOptimisticMessage(local.tempId, local.localUrl, inserted);
        } catch (err) {
          if (local) {
            setMessages((prev) => prev.filter((m) => m.id !== local.tempId));
            URL.revokeObjectURL(local.localUrl);
          }
          showToast(err instanceof Error ? err.message : 'Audio upload failed', 'error');
        }
      };

      rec.start(100); // 100ms chunks = fast
      playRecordStartBeep();
      mediaRecRef.current = rec;
      audioStartingRef.current = false;
      setRecordingVoice(true);
      setRecSeconds(0);
      recTimerRef.current = setInterval(() => {
        setRecSeconds((s) => s + 1);
      }, 1000);
    } catch {
      audioStartingRef.current = false;
      showToast('Microphone permission denied.', 'error');
    }
  };

  useEffect(() => {
    if (recordingVoice && recSeconds >= 60) {
      stopAudio(false);
    }
  }, [recordingVoice, recSeconds]);

  useEffect(() => {
    return () => {
      if (recTimerRef.current) {
        clearInterval(recTimerRef.current);
        recTimerRef.current = null;
      }
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        voiceCancelledRef.current = true;
        try {
          mediaRecRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [chat.id]);

  const markAudioAsPlayed = (msgId: string) => {
    setPlayedAudioIds((prev) => {
      if (prev[msgId]) return prev;
      const next: Record<string, true> = { ...prev, [msgId]: true };
      try {
        localStorage.setItem('letchat_played_audio_ids', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const stopAudio = (cancel = false) => {
    voiceCancelledRef.current = cancel;
    if (audioStartingRef.current) {
      stopRequestedBeforeReadyRef.current = true;
    }
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      mediaRecRef.current.stop();
    }
    setRecordingVoice(false);
  };

  const startCameraVideo = async () => {
    const initialTargetReceiverId = getActiveReceiverId();
    if (!chat.isGroup && !initialTargetReceiverId) {
      showToast('Select a chat first', 'error');
      return;
    }
    setShowAttach(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: {
          width: { ideal: lowDataMode ? 640 : 1280 },
          height: { ideal: lowDataMode ? 480 : 720 },
        },
      });
      setRecordingVideo(true);
      setRecSeconds(0);

      setTimeout(() => {
        if (camPreviewRef.current) camPreviewRef.current.srcObject = stream;
      }, 100);

      const rec = new MediaRecorder(stream, {
        videoBitsPerSecond: lowDataMode ? 450_000 : 1_200_000,
      });
      const chunks: Blob[] = [];
      const startTime = Date.now();
      rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recTimerRef.current) clearInterval(recTimerRef.current);
        setRecordingVideo(false);
        const targetReceiverId = getActiveReceiverId();
        if (!chat.isGroup && !targetReceiverId) {
          showToast('Select a chat first', 'error');
          return;
        }
        const dur = Math.max(1, Math.round((Date.now() - startTime) / 1000));
        const blob = new Blob(chunks, { type: 'video/webm' });
        const file = new File([blob], `cam_${Date.now()}.webm`, { type: 'video/webm' });
        const local = sendMessageLocal({ type: 'video', blob, duration: dur });
        try {
          const url = await uploadToFastBucket('video', file, setUploadPct);
          const activeProfile = profile || (await refreshProfile());
          if (activeProfile) {
            const { message: inserted, error } = await insertCompatibleMessage(supabase, {
              chatId: chat.id,
              senderId: activeProfile.id,
              receiverId: targetReceiverId,
              payload: {
                type: 'video',
                media_type: 'video',
                media_url: url,
                video_url: url,
                duration: dur,
                file_size: file.size,
                read_by: [activeProfile.id],
              },
              senderProfile: activeProfile,
            });
            if (error) showToast(error, 'error');
            if (local) replaceOptimisticMessage(local.tempId, local.localUrl, inserted);
          }
        } catch (err) {
          if (local) {
            setMessages((prev) => prev.filter((m) => m.id !== local.tempId));
            URL.revokeObjectURL(local.localUrl);
          }
          showToast(err instanceof Error ? err.message : 'Camera video upload failed', 'error');
        } finally {
          setUploadPct(null);
        }
      };
      rec.start(100);
      mediaRecRef.current = rec;
      recTimerRef.current = setInterval(() => {
        setRecSeconds((s) => {
          if (chat.isGroup && s >= 119) {
            mediaRecRef.current?.stop();
            return 120;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      showToast('Camera/Microphone access denied.', 'error');
    }
  };
  cameraRef.current = startCameraVideo;

  const deleteForEveryone = async (msg: Message) => {
    const { error } = await deleteCompatibleMessage(supabase, msg.id);
    if (error) {
      showToast(error, 'error');
    } else {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                deleted_for_everyone: true,
                text: 'This message was deleted',
                image_url: null,
                video_url: null,
                sticker_url: null,
                voice_url: null,
                file_url: null,
                media_url: null,
              }
            : m
        )
      );
      if (channelRef.current && channelSubscribedRef.current) {
        channelRef.current
          .send({
            type: 'broadcast',
            event: 'message_deleted',
            payload: { messageId: msg.id },
          })
          .catch(() => {});
      }
    }
    setActiveMsgMenu(null);
  };

  const saveMediaFile = async (url: string, filename = 'letchat_media') => {
    setActiveMsgMenu(null);
    showToast('Saving...', 'info');
    try {
      await fastSaveMedia(url, filename);
      showToast('Saved media file', 'success');
    } catch {
      showToast('Download started', 'info');
    }
  };

  const handleMarkAudioPlayed = useCallback((msgId: string) => {
    markAudioAsPlayed(msgId);
  }, []);

  const handleOpenUserProfile = useCallback(
    (p: Profile) => {
      openUserProfile(p, 'details');
    },
    [openUserProfile]
  );

  const handleSwipeReply = useCallback((msg: Message) => {
    setEditingMsg(null);
    setReplyTo(msg);
  }, []);

  const handleToggleReactionStableRef = useRef(handleToggleReaction);
  handleToggleReactionStableRef.current = handleToggleReaction;
  const handleToggleReactionStable = useCallback((msg: Message, emoji: string) => {
    handleToggleReactionStableRef.current(msg, emoji);
  }, []);

  const clearedAtIso = chatPrefs.clearedChatAt[chat.id];
  const visibleMessages = useMemo(() => {
    const clearedAtMs = clearedAtIso ? new Date(clearedAtIso).getTime() : 0;
    const q = msgSearchQuery.trim().toLowerCase();
    return messages
      .filter((m) => !chatPrefs.deletedForMeIds[m.id])
      .filter((m) => !clearedAtMs || new Date(m.created_at).getTime() > clearedAtMs)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
      .filter((m) => {
        if (!q) return true;
        return (
          (m.text || m.content || '').toLowerCase().includes(q) ||
          (m.file_name || '').toLowerCase().includes(q)
        );
      });
  }, [messages, chatPrefs.deletedForMeIds, clearedAtIso, msgSearchQuery]);

  const messageById = useMemo(() => {
    const map = new Map<string, Message>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  const windowedMessages = useMemo(() => {
    if (visibleMessages.length <= visibleLimit) return visibleMessages;
    return visibleMessages.slice(-visibleLimit);
  }, [visibleMessages, visibleLimit]);

  const appearanceOverride = React.useMemo(
    () => getChatAppearanceOverride(chat.id),
    [chat.id, appearanceRev]
  );
  const activeTheme = getChatThemeById(appearanceOverride?.themeId || globalChatTheme);
  const activeWallpaperId = appearanceOverride?.wallpaperId || globalChatWallpaper;
  const activeCustomUrl =
    appearanceOverride?.customWallpaperUrl || globalCustomWallpaperUrl;
  const { style: surfaceStyle, isDarkBackdrop } = getChatSurfaceStyle({
    theme: activeTheme,
    wallpaperId: activeWallpaperId,
    customWallpaperUrl: activeCustomUrl,
  });

  const renderedMessageRows = useMemo(
    () =>
      windowedMessages.map((msg, idx) => (
        <ChatMessageRow
          key={msg.id}
          msg={msg}
          parentMsg={msg.reply_to_id ? messageById.get(msg.reply_to_id) || null : null}
          prevCreatedAt={idx > 0 ? windowedMessages[idx - 1].created_at : null}
          myId={profile?.id}
          myProfile={profile}
          peerProfile={peerProfile || chat.peer}
          chatTitle={chat.title}
          isGroup={chat.isGroup}
          lowDataMode={lowDataMode}
          isAudioPlayed={Boolean(playedAudioIds[msg.id])}
          activeTheme={activeTheme}
          isDarkBackdrop={isDarkBackdrop}
          onOpenUserProfile={handleOpenUserProfile}
          onOpenMenu={setActiveMsgMenu}
          onSwipeReply={handleSwipeReply}
          onOpenVideo={setActiveVideoUrl}
          onMarkAudioPlayed={handleMarkAudioPlayed}
          onToggleReaction={handleToggleReactionStable}
        />
      )),
    [
      windowedMessages,
      messageById,
      profile,
      peerProfile,
      chat.peer,
      chat.title,
      chat.isGroup,
      lowDataMode,
      playedAudioIds,
      activeTheme,
      isDarkBackdrop,
      handleOpenUserProfile,
      handleSwipeReply,
      handleMarkAudioPlayed,
      handleToggleReactionStable,
    ]
  );

  return (
    <div
      className="w-full max-w-full flex flex-col h-full min-h-0 overflow-hidden"
      style={{ backgroundColor: activeTheme.surfaceBg, color: activeTheme.topBarText }}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between px-2 py-1.5 min-h-[52px] border-b shrink-0 w-full gap-1"
        style={{
          backgroundColor: activeTheme.topBarBg,
          borderColor: activeTheme.topBarBorder,
          color: activeTheme.topBarText,
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[36px] min-w-[32px] flex items-center justify-center rounded-lg hover:opacity-75 shrink-0"
            style={{ color: activeTheme.topBarText }}
            aria-label="Back"
          >
            <ArrowLeft size={19} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            disabled={chat.isGroup || !(peerProfile?.id || chat.peer?.id)}
            onClick={() => {
              const target = peerProfile || chat.peer;
              if (!chat.isGroup && target?.id) openUserProfile(target, 'details');
            }}
            className="flex items-center gap-1.5 min-w-0 flex-1 text-left disabled:cursor-default"
          >
            <ProfileAvatar
              profile={
                chat.isGroup
                  ? { name: chat.title, avatar_url: chat.avatar || undefined }
                  : peerProfile || chat.peer
              }
              fallbackName={chat.title}
              sizeClass="w-8 h-8 text-xs"
              roundedClass="rounded-xl"
              badgeSize={11}
            />
            <div className="min-w-0 flex-1">
              <p
                className="font-bold text-[15px] leading-tight truncate flex items-center gap-1"
                style={{ color: activeTheme.topBarText }}
              >
                <span className="truncate">{chat.title}</span>
                {!chat.isGroup && (
                  <VerifiedNameBadge
                    isVerified={(peerProfile || chat.peer)?.is_verified}
                    username={(peerProfile || chat.peer)?.username}
                    size={13}
                  />
                )}
              </p>
              {(() => {
                const peerOnline = !chat.isGroup && isUserOnline(peerProfile?.last_seen);
                const isSomeoneTyping = typingUsers.length > 0;
                const typingLabel =
                  typingUsers.length === 1
                    ? `${typingUsers[0]} is typing...`
                    : typingUsers.length > 1
                      ? `${typingUsers[0]} and ${typingUsers.length - 1} more are typing...`
                      : '';
                const statusText = isSomeoneTyping
                  ? typingLabel
                  : chat.isGroup
                    ? 'Group Chat'
                    : formatLastSeen(peerProfile?.last_seen, peerProfile?.created_at);
                return (
                  <p
                    className={`text-[11px] leading-tight truncate mt-0.5 ${
                      isSomeoneTyping ? 'font-semibold' : peerOnline ? 'font-medium' : ''
                    }`}
                    style={{
                      color:
                        isSomeoneTyping || peerOnline
                          ? activeTheme.accentColor
                          : activeTheme.topBarSubtext,
                    }}
                  >
                    {statusText}
                  </p>
                );
              })()}
            </div>
          </button>
        </div>

        <div className="flex items-center gap-0.5 relative shrink-0">
          {!chat.isGroup && peerProfile && (
            <>
              <button
                type="button"
                onClick={() => onStartCall(peerProfile, 'voice')}
                className="w-8 h-8 flex items-center justify-center rounded-xl hover:bg-white/10 shrink-0"
                style={{ color: activeTheme.topBarText }}
                aria-label="Voice Call"
                title="Voice Call"
              >
                <Phone size={16} />
              </button>
              <button
                type="button"
                onClick={() => onStartCall(peerProfile, 'video')}
                className="w-8 h-8 flex items-center justify-center rounded-xl hover:bg-white/10 shrink-0"
                style={{ color: '#00E5FF' }}
                aria-label="Video Call"
                title="Video Call"
              >
                <Video size={17} />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setShowMsgSearch((s) => {
                const next = !s;
                if (next) setShowKeyboard(false);
                return next;
              });
              setMsgSearchQuery('');
            }}
            className="w-8 h-8 flex items-center justify-center rounded-xl hover:bg-white/10 shrink-0"
            style={{ color: showMsgSearch ? '#00E5FF' : activeTheme.topBarText }}
            aria-label="Search messages"
            title="Search messages"
          >
            <Search size={16} />
          </button>
          <button
            type="button"
            onClick={() => setShowMenu(!showMenu)}
            className="w-8 h-8 flex items-center justify-center rounded-xl hover:bg-white/10 shrink-0"
            style={{ color: activeTheme.topBarText }}
            aria-label="Chat options"
          >
            <MoreHorizontal size={18} />
          </button>

          {showMenu && (
            <div className="absolute right-0 top-11 z-40 w-48 rounded-2xl border border-white/10 bg-[#12121A] text-white shadow-2xl py-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setShowMenu(false);
                  setShowAppearanceModal(true);
                }}
                className="w-full flex items-center gap-2 text-left px-3.5 py-2.5 hover:bg-white/10 font-semibold"
              >
                <Palette size={14} className="text-[#00E5FF]" /> Wallpaper &amp; Theme
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMenu(false);
                  setShowToneModal(true);
                }}
                className="w-full flex items-center gap-2 text-left px-3.5 py-2.5 hover:bg-white/10 font-semibold"
              >
                <Music size={14} className="text-[#7C3AED]" /> Chat &amp; Call Tones
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMenu(false);
                  loadMessages();
                }}
                className="w-full text-left px-3.5 py-2.5 hover:bg-white/10"
              >
                Refresh Messages
              </button>
              {!chat.isGroup && (peerProfile || chat.peer) && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      onStartCall((peerProfile || chat.peer)!, 'voice');
                    }}
                    className="w-full flex items-center gap-2 text-left px-3.5 py-2.5 hover:bg-white/10"
                  >
                    <Phone size={14} className="text-[#00E5FF]" /> Voice Call
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      onStartCall((peerProfile || chat.peer)!, 'video');
                    }}
                    className="w-full flex items-center gap-2 text-left px-3.5 py-2.5 hover:bg-white/10"
                  >
                    <Video size={14} className="text-[#7C3AED]" /> Video Call
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* In-Chat Search Bar */}
      {showMsgSearch && (
        <div className="px-3 py-2 border-b border-white/10 bg-[#12121A] flex items-center gap-2">
          <Search size={14} className="text-[#00E5FF] shrink-0" />
          <input
            value={msgSearchQuery}
            onChange={(e) => setMsgSearchQuery(e.target.value)}
            placeholder="Search messages in this chat..."
            autoFocus
            className="flex-1 bg-transparent text-xs text-white placeholder:text-zinc-500 outline-none"
          />
          {msgSearchQuery && (
            <button
              type="button"
              onClick={() => setMsgSearchQuery('')}
              className="text-zinc-400 hover:text-white"
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}

      {/* Messages Feed — windowed + memoized rows for zero-lag scrolling & typing */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3" style={surfaceStyle}>
        {loadingMessages ? (
          <div
            className={`h-full flex items-center justify-center text-center text-xs ${
              isDarkBackdrop ? 'text-white/75' : 'text-zinc-400'
            }`}
          >
            Loading conversation...
          </div>
        ) : visibleMessages.length === 0 ? (
          <div
            className={`h-full flex items-center justify-center text-center text-xs ${
              isDarkBackdrop ? 'text-white/75' : 'text-zinc-400'
            }`}
          >
            No messages yet. Say hello!
          </div>
        ) : (
          <>
            {visibleMessages.length > windowedMessages.length && (
              <div className="flex justify-center py-1">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((l) => l + 60)}
                  className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold border border-white/15"
                >
                  Load earlier messages ({visibleMessages.length - windowedMessages.length})
                </button>
              </div>
            )}
            {renderedMessageRows}
          </>
        )}

        {typingUsers.length > 0 && (
          <div className="flex items-start gap-2.5">
            <div
              className="w-10 h-10 rounded-[6px] text-white flex items-center justify-center font-bold text-sm shrink-0 overflow-hidden"
              style={{ backgroundColor: activeTheme.accentColor }}
            >
              {peerProfile?.avatar_url || chat.avatar ? (
                <img
                  src={(peerProfile?.avatar_url || chat.avatar) || ''}
                  alt={chat.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                getAvatarInitial(peerProfile || chat.peer, typingUsers[0])
              )}
            </div>
            <div
              className="relative inline-flex items-center gap-2 rounded-[6px] px-3 py-2 text-xs"
              style={{
                backgroundColor: activeTheme.peerBubbleBg,
                color: activeTheme.peerBubbleText,
              }}
            >
              <span
                aria-hidden="true"
                className="absolute top-3 -left-[6px] w-0 h-0 border-y-[6px] border-y-transparent border-r-[7px]"
                style={{ borderRightColor: activeTheme.peerBubbleBg }}
              />
              <span className="flex items-center gap-1" aria-hidden="true">
                <span
                  className="w-1.5 h-1.5 rounded-full animate-bounce [animation-delay:0ms]"
                  style={{ backgroundColor: activeTheme.accentColor }}
                />
                <span
                  className="w-1.5 h-1.5 rounded-full animate-bounce [animation-delay:150ms]"
                  style={{ backgroundColor: activeTheme.accentColor }}
                />
                <span
                  className="w-1.5 h-1.5 rounded-full animate-bounce [animation-delay:300ms]"
                  style={{ backgroundColor: activeTheme.accentColor }}
                />
              </span>
              <span className="font-medium">
                {typingUsers.length === 1
                  ? `${typingUsers[0]} is typing...`
                  : `${typingUsers.join(', ')} are typing...`}
              </span>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Schema Migration Notice if Supabase still enforces legacy messages_sender_id_fkey */}
      {needsSchemaSql && (
        <div className="px-3 py-2 bg-amber-500/15 border-t border-amber-500/30 text-amber-200 flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold">
            Run the updated Setup SQL in Supabase SQL Editor to sync chat columns.
          </span>
          <button
            type="button"
            onClick={() => setShowSqlModal(true)}
            className="px-3 py-1 rounded-lg bg-[#7C3AED] text-white font-bold shrink-0"
          >
            Setup SQL
          </button>
        </div>
      )}

      {/* Upload % Progress */}
      {uploadPct !== null && (
        <div className="px-4 py-1.5 bg-[#12121A] border-t border-white/10">
          <div className="flex justify-between text-xs font-medium text-zinc-300 mb-1 tabular-nums">
            <span>Uploading media...</span>
            <span>{uploadPct}%</span>
          </div>
          <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] transition-all"
              style={{ width: `${uploadPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Friendship Verification Banner when DM user is not yet accepted & no history */}
      {!chat.isGroup && relationshipStatus !== 'accepted' && messages.length === 0 && peerProfile && profile && (
        <div className="px-4 py-3 bg-[#12121A] border-t border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-white flex items-center gap-1.5">
              <UserCheck size={14} className="text-[#00E5FF]" />
              {relationshipStatus === 'pending_incoming'
                ? `${getDisplayName(peerProfile)} sent you a friend request`
                : relationshipStatus === 'pending_outgoing'
                  ? `Waiting for @${peerProfile.username} to accept`
                  : `Add @${peerProfile.username} as a friend to chat`}
            </p>
          </div>
          {relationshipStatus === 'pending_incoming' ? (
            <button
              type="button"
              onClick={async () => {
                const res = await acceptFriendRequest(supabase, profile.id, peerProfile.id);
                if (res.ok) {
                  setRelationshipStatus('accepted');
                  showToast('Friend request accepted!', 'success');
                }
              }}
              className="px-3.5 min-h-[34px] rounded-xl bg-[#00E5FF] text-[#0A0A0A] text-xs font-extrabold shrink-0"
            >
              Accept
            </button>
          ) : relationshipStatus === 'none' ? (
            <button
              type="button"
              onClick={async () => {
                const res = await sendFriendRequest(supabase, profile, peerProfile);
                if (res.ok) {
                  setRelationshipStatus(res.status === 'accepted' ? 'accepted' : 'pending_outgoing');
                  showToast('Friend request sent!', 'success');
                }
              }}
              className="px-3.5 min-h-[34px] rounded-xl bg-[#7C3AED] text-white text-xs font-bold shrink-0"
            >
              Add Friend
            </button>
          ) : null}
        </div>
      )}

      {/* Reply Banner */}
      {replyTo && (
        <div
          className="px-3 py-1.5 border-t flex items-center justify-between text-xs"
          style={{
            backgroundColor: activeTheme.sheetBg,
            borderColor: activeTheme.sheetBorder,
            color: activeTheme.sheetText,
          }}
        >
          <div className="truncate">
            <span className="font-semibold" style={{ color: activeTheme.accentColor }}>
              Replying to:{' '}
            </span>
            <span>{replyTo.text || replyTo.media_type || replyTo.type}</span>
          </div>
          <button
            type="button"
            onClick={() => setReplyTo(null)}
            className="p-1 opacity-70 hover:opacity-100"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Attachment Sheet (+) */}
      {showAttach && (
        <div
          className="grid grid-cols-6 gap-1.5 p-3 border-t text-[11px] font-medium"
          style={{
            backgroundColor: activeTheme.sheetBg,
            borderColor: activeTheme.sheetBorder,
            color: activeTheme.sheetText,
          }}
        >
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            className="flex flex-col items-center gap-1 p-1.5 rounded-xl hover:bg-black/5"
          >
            <div
              className="p-2.5 rounded-xl border"
              style={{
                backgroundColor: activeTheme.inputBoxBg,
                borderColor: activeTheme.inputBoxBorder,
                color: activeTheme.inputBoxText,
              }}
            >
              <ImageIcon size={18} />
            </div>
            Photo
          </button>
          <button
            type="button"
            onClick={() => videoInputRef.current?.click()}
            className="flex flex-col items-center gap-1 p-1.5 rounded-xl hover:bg-black/5"
          >
            <div
              className="p-2.5 rounded-xl border"
              style={{
                backgroundColor: activeTheme.inputBoxBg,
                borderColor: activeTheme.inputBoxBorder,
                color: activeTheme.inputBoxText,
              }}
            >
              <Film size={18} />
            </div>
            Video
          </button>
          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            className="flex flex-col items-center gap-1 p-1.5 rounded-xl hover:bg-black/5"
          >
            <div
              className="p-2.5 rounded-xl border"
              style={{
                backgroundColor: activeTheme.inputBoxBg,
                borderColor: activeTheme.inputBoxBorder,
                color: activeTheme.inputBoxText,
              }}
            >
              <Music size={18} />
            </div>
            Audio
          </button>
          <button
            type="button"
            onClick={startCameraVideo}
            className="flex flex-col items-center gap-1 p-1.5 rounded-xl hover:bg-black/5"
          >
            <div
              className="p-2.5 rounded-xl border"
              style={{
                backgroundColor: activeTheme.inputBoxBg,
                borderColor: activeTheme.inputBoxBorder,
                color: activeTheme.inputBoxText,
              }}
            >
              <Camera size={18} />
            </div>
            Camera
          </button>
          <button
            type="button"
            onClick={() => docInputRef.current?.click()}
            className="flex flex-col items-center gap-1 p-1.5 rounded-xl hover:bg-black/5"
          >
            <div
              className="p-2.5 rounded-xl border"
              style={{
                backgroundColor: activeTheme.inputBoxBg,
                borderColor: activeTheme.inputBoxBorder,
                color: activeTheme.inputBoxText,
              }}
            >
              <FileText size={18} />
            </div>
            File
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAttach(false);
              setShowEmoji(false);
              setShowStickers(true);
            }}
            className="flex flex-col items-center gap-1 p-1.5 rounded-xl hover:bg-black/5"
          >
            <div
              className="p-2.5 rounded-xl border"
              style={{
                backgroundColor: activeTheme.inputBoxBg,
                borderColor: activeTheme.inputBoxBorder,
                color: activeTheme.inputBoxText,
              }}
            >
              <Sticker size={18} />
            </div>
            Stickers
          </button>
        </div>
      )}

      {/* Quick Emoji Row */}
      {showEmoji && (
        <div
          className="flex items-center gap-2 px-3 py-2 border-t overflow-x-auto no-scrollbar"
          style={{
            backgroundColor: activeTheme.inputBarBg,
            borderColor: activeTheme.inputBarBorder,
          }}
        >
          {QUICK_EMOJIS.map((em) => (
            <button
              type="button"
              key={em}
              onClick={() => updateDraftText((t) => t + em)}
              className="text-xl min-w-[36px] min-h-[36px] hover:scale-125 transition"
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {/* Sticker Picker */}
      {showStickers && (
        <StickerPicker
          onClose={() => setShowStickers(false)}
          onSelectSticker={(url) => {
            setShowStickers(false);
            playSendSound();
            sendMessage({ type: 'sticker', sticker_url: url });
          }}
        />
      )}

      {/* Hidden File Inputs */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handlePhotoUpload}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          sendVideo(f);
        }}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={handleAudioUpload}
      />
      <input ref={docInputRef} type="file" className="hidden" onChange={handleDocUpload} />

      {/* Blocked Contact Notice */}
      {!chat.isGroup && receiverId && profile?.id && chatPrefs.blockedUserIds.includes(receiverId) && (
        <div className="px-3 py-2 border-t border-red-500/30 bg-red-500/10 flex items-center justify-between gap-2 text-xs">
          <span className="text-red-300 font-semibold flex items-center gap-1.5 truncate">
            <Ban size={14} className="shrink-0" />
            You blocked this contact.
          </span>
          <button
            type="button"
            onClick={() => {
              toggleBlockUser(profile.id, receiverId);
              showToast('Contact unblocked', 'success');
            }}
            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold shrink-0"
          >
            Unblock
          </button>
        </div>
      )}

      {/* Editing Message Banner */}
      {editingMsg && (
        <div
          className="px-3 py-1.5 border-t flex items-center justify-between text-xs"
          style={{
            backgroundColor: activeTheme.sheetBg,
            borderColor: activeTheme.sheetBorder,
            color: activeTheme.sheetText,
          }}
        >
          <div className="truncate flex items-center gap-1.5">
            <Pencil size={13} className="text-[#00E5FF] shrink-0" />
            <span className="font-semibold text-[#00E5FF] shrink-0">Editing:</span>
            <span className="truncate opacity-80">{editingMsg.text || editingMsg.content}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingMsg(null);
              clearDraftImmediate();
            }}
            className="p-1 opacity-70 hover:opacity-100 shrink-0"
            aria-label="Cancel edit"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Bottom Input Bar — Compact max 48px, always-visible Send arrow above keyboard */}
      <form
        onSubmit={handleSendText}
        className="px-2 py-1 max-h-[48px] min-h-[44px] border-t flex items-center gap-1.5 shrink-0 w-full"
        style={{
          backgroundColor: activeTheme.inputBarBg,
          borderColor: activeTheme.inputBarBorder,
        }}
      >
        <WeChatHoldToRecordButton
          compact
          activeBg={activeTheme.myBubbleBg}
          activeText={activeTheme.myBubbleText}
          iconColor={activeTheme.inputIconColor}
          onRecordingChange={setRecordingVoice}
          onSendVoice={handleWeChatVoiceSend}
        />

        {recordingVoice ? (
          <div className="flex-1 flex items-center justify-between gap-2 px-3 min-h-[34px] rounded-xl text-xs font-semibold select-none border bg-[#7C3AED]/20 border-[#00E5FF]/50 text-white">
            <span className="flex items-center gap-1.5 truncate">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
              <span className="truncate">Recording...</span>
            </span>
            <span className="text-[10px] text-[#00E5FF] shrink-0">Release to send</span>
          </div>
        ) : (
          <div
            role="textbox"
            tabIndex={0}
            aria-label="Type message..."
            onClick={() => {
              closeKeyboard();
              setShowAttach(false);
              setShowEmoji(false);
              setShowStickers(false);
              setShowKeyboard(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !showKeyboard) {
                closeKeyboard();
                setShowKeyboard(true);
              }
            }}
            style={{
              backgroundColor: activeTheme.inputBoxBg,
              borderColor: showKeyboard ? activeTheme.accentColor : activeTheme.inputBoxBorder,
              color: activeTheme.inputBoxText,
            }}
            className="flex-1 min-w-0 px-2.5 py-1 min-h-[34px] max-h-[38px] overflow-y-auto rounded-lg border text-[14px] leading-tight cursor-text select-none flex items-center"
          >
            {text.length === 0 ? (
              <span className="flex items-center truncate" style={{ color: activeTheme.inputPlaceholder }}>
                {showKeyboard && (
                  <span
                    aria-hidden="true"
                    className="inline-block w-[2px] h-[16px] mr-0.5 shrink-0"
                    style={{ backgroundColor: activeTheme.accentColor }}
                  />
                )}
                <span className="truncate">Message...</span>
              </span>
            ) : (
              <span
                className="whitespace-pre-wrap break-words w-full"
                style={{ color: activeTheme.inputBoxText }}
              >
                <span>{text.slice(0, cursorPos)}</span>
                {showKeyboard && (
                  <span
                    aria-hidden="true"
                    className="inline-block w-[2px] h-[16px] align-text-bottom mx-[0.5px]"
                    style={{ backgroundColor: activeTheme.accentColor }}
                  />
                )}
                <span>{text.slice(cursorPos)}</span>
              </span>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            if (showKeyboard) {
              setShowKeyboard(false);
              setShowEmoji(true);
            } else {
              setShowEmoji(!showEmoji);
            }
            setShowStickers(false);
            setShowAttach(false);
          }}
          className="h-8 w-8 flex items-center justify-center rounded-full hover:opacity-75 shrink-0"
          style={{ color: activeTheme.inputIconColor }}
          title="Emoji"
          aria-label="Emoji"
        >
          <Smile size={19} />
        </button>

        <button
          type="button"
          onClick={() => {
            setShowKeyboard(false);
            setShowAttach(!showAttach);
            setShowStickers(false);
            setShowEmoji(false);
          }}
          className="h-8 w-8 flex items-center justify-center rounded-full hover:opacity-75 shrink-0"
          style={{ color: activeTheme.inputIconColor }}
          title="More"
          aria-label="Attachments"
        >
          <Plus size={19} />
        </button>

        <button
          type="submit"
          disabled={!text.trim()}
          className="h-8 w-8 flex items-center justify-center rounded-lg text-white shrink-0 transition active:scale-95 disabled:opacity-40"
          style={{
            backgroundColor: text.trim() ? activeTheme.accentColor : 'rgba(124,58,237,0.45)',
          }}
          aria-label={editingMsg ? 'Save edited message' : 'Send message'}
          title={editingMsg ? 'Save edit' : 'Send'}
        >
          {editingMsg ? <Check size={16} /> : <Send size={15} />}
        </button>
      </form>

      {/* Personalized Custom In-App LetChat Keyboard (No system phone keyboard) */}
      <LetChatKeyboard
        visible={showKeyboard && !showStickers && !showAttach}
        text={text}
        cursorPos={cursorPos}
        theme={keyboardTheme}
        soundEnabled={keyboardSoundEnabled}
        vibrateEnabled={keyboardVibrateEnabled}
        recordingVoice={recordingVoice}
        onChangeText={handleKeyboardChangeText}
        onMoveCursor={handleKeyboardMoveCursor}
        onSend={handleKeyboardSend}
        onSelectGif={handleKeyboardSelectGif}
        onOpenStickers={handleKeyboardOpenStickers}
        onToggleVoiceRecord={handleKeyboardToggleVoiceRecord}
        onOpenVoiceFile={handleKeyboardOpenVoiceFile}
        onCamera={handleKeyboardCamera}
        onShareLocation={handleKeyboardShareLocation}
        onDismiss={handleKeyboardDismiss}
      />

      {/* Video Lightbox Player Modal */}
      {activeVideoUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/95 flex flex-col items-center justify-center p-4"
          onClick={() => setActiveVideoUrl(null)}
        >
          <button
            type="button"
            onClick={() => setActiveVideoUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25"
            aria-label="Close video"
          >
            <X size={20} />
          </button>
          <video
            controls
            autoPlay
            playsInline
            src={activeVideoUrl}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[82vh] rounded-2xl bg-black"
          />
        </div>
      )}

      {/* Camera Video Recorder Modal */}
      {recordingVideo && (
        <div className="fixed inset-0 z-50 bg-black flex flex-col justify-between">
          <video ref={camPreviewRef} autoPlay muted playsInline className="w-full flex-1 object-cover" />
          <div className="p-6 flex items-center justify-between bg-black/80 text-white">
            <span className="font-mono font-bold text-red-500 tabular-nums">
              REC {formatDuration(recSeconds)}
              {chat.isGroup ? ' / 2:00' : ''}
            </span>
            <button
              type="button"
              onClick={() => mediaRecRef.current?.stop()}
              className="px-6 min-h-[44px] rounded-full bg-red-600 font-bold text-sm"
            >
              Stop &amp; Send
            </button>
          </div>
        </div>
      )}

      {/* Message Long-Press / Options Action Sheet + Emoji Reactions */}
      {activeMsgMenu && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end justify-center p-4"
          onClick={() => setActiveMsgMenu(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-[#12121A] text-white border border-white/10 overflow-hidden text-sm shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Quick Reaction Emojis */}
            {!activeMsgMenu.deleted_for_everyone && (
              <div className="flex items-center justify-between px-3 py-2.5 bg-white/5 border-b border-white/10">
                {REACTION_EMOJIS.map((emoji) => {
                  const userIds = normalizeReactionsMap(activeMsgMenu.reactions)[emoji] || [];
                  const active = Boolean(profile?.id && userIds.includes(profile.id));
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => handleToggleReaction(activeMsgMenu, emoji)}
                      className={`w-10 h-10 rounded-full text-xl flex items-center justify-center transition active:scale-125 ${
                        active
                          ? 'bg-[#7C3AED]/30 ring-2 ring-[#00E5FF]'
                          : 'hover:bg-white/10'
                      }`}
                      aria-label={`React with ${emoji}`}
                    >
                      {emoji}
                    </button>
                  );
                })}
              </div>
            )}
            {activeMsgMenu.sender_id === profile?.id &&
              !activeMsgMenu.deleted_for_everyone &&
              Boolean((activeMsgMenu.text || activeMsgMenu.content || '').trim()) &&
              (normalizeMediaKind(activeMsgMenu.media_type) || normalizeMediaKind(activeMsgMenu.type) || activeMsgMenu.type) === 'text' &&
              canEditMessageWithinWindow(activeMsgMenu.created_at) && (
                <button
                  type="button"
                  onClick={() => {
                    const msgText = activeMsgMenu.text || activeMsgMenu.content || '';
                    setReplyTo(null);
                    setEditingMsg(activeMsgMenu);
                    setText(msgText);
                    setCursorPos(msgText.length);
                    setShowKeyboard(true);
                    setActiveMsgMenu(null);
                  }}
                  className="w-full flex items-center gap-3 px-4 min-h-[48px] hover:bg-white/10"
                >
                  <Pencil size={16} className="text-[#00E5FF]" /> Edit
                </button>
              )}
            <button
              type="button"
              onClick={() => {
                setEditingMsg(null);
                setReplyTo(activeMsgMenu);
                setActiveMsgMenu(null);
              }}
              className="w-full flex items-center gap-3 px-4 min-h-[48px] hover:bg-white/10"
            >
              <Reply size={16} className="text-[#00E5FF]" /> Reply
            </button>
            {Boolean((activeMsgMenu.text || activeMsgMenu.content || '').trim()) &&
              !activeMsgMenu.deleted_for_everyone && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboard(activeMsgMenu.text || activeMsgMenu.content || '');
                    showToast(ok ? 'Copied to clipboard' : 'Copy failed', ok ? 'success' : 'error');
                    setActiveMsgMenu(null);
                  }}
                  className="w-full flex items-center gap-3 px-4 min-h-[48px] hover:bg-white/10"
                >
                  <Copy size={16} className="text-zinc-300" /> Copy
                </button>
              )}
            <button
              type="button"
              onClick={() => {
                setForwardMsg(activeMsgMenu);
                setActiveMsgMenu(null);
              }}
              className="w-full flex items-center gap-3 px-4 min-h-[48px] hover:bg-white/10"
            >
              <Forward size={16} className="text-[#7C3AED]" /> Forward
            </button>
            {(activeMsgMenu.media_url ||
              activeMsgMenu.image_url ||
              activeMsgMenu.video_url ||
              activeMsgMenu.voice_url ||
              activeMsgMenu.file_url) && (
              <button
                type="button"
                onClick={() =>
                  saveMediaFile(
                    activeMsgMenu.media_url ||
                      activeMsgMenu.video_url ||
                      activeMsgMenu.image_url ||
                      activeMsgMenu.voice_url ||
                      activeMsgMenu.file_url ||
                      '',
                    activeMsgMenu.file_name || 'letchat_media'
                  )
                }
                className="w-full flex items-center gap-3 px-4 min-h-[48px] hover:bg-white/10"
              >
                <Download size={16} /> Save
              </button>
            )}
            {activeMsgMenu.sender_id === profile?.id && !activeMsgMenu.deleted_for_everyone && (
              <button
                type="button"
                onClick={() => deleteForEveryone(activeMsgMenu)}
                className="w-full flex items-center gap-3 px-4 min-h-[48px] text-red-400 hover:bg-white/10"
              >
                <Trash2 size={16} /> Delete for Everyone
              </button>
            )}
            {profile?.id && (
              <button
                type="button"
                onClick={() => {
                  markDeletedForMe(profile.id, activeMsgMenu.id);
                  setActiveMsgMenu(null);
                  showToast('Deleted for you', 'info');
                }}
                className="w-full flex items-center gap-3 px-4 min-h-[48px] text-zinc-300 hover:bg-white/10"
              >
                <Trash2 size={16} /> Delete for Me
              </button>
            )}
            {chat.isGroup && (
              <button
                type="button"
                onClick={() => {
                  setReportTarget({
                    contentType: 'message',
                    contentId: activeMsgMenu.id,
                    reportedUserId: activeMsgMenu.sender_id,
                    contentText: activeMsgMenu.text || activeMsgMenu.type,
                  });
                  setActiveMsgMenu(null);
                }}
                className="w-full flex items-center gap-3 px-4 min-h-[48px] text-red-400 hover:bg-white/10"
              >
                <Flag size={16} /> Report Message
              </button>
            )}
          </div>
        </div>
      )}

      {/* Forward Picker Modal */}
      {forwardMsg && profile && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setForwardMsg(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-[#12121A] text-white border border-white/10 p-4 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center">
              <h3 className="font-bold">Forward Message</h3>
              <button
                type="button"
                onClick={() => setForwardMsg(null)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10"
              >
                <X size={18} />
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {friendsList.length === 0 ? (
                <p className="text-xs text-zinc-400 text-center py-4">No friends available.</p>
              ) : (
                friendsList.map((f) => (
                  <button
                    type="button"
                    key={f.id}
                    onClick={async () => {
                      const targetChatId = getDmChatId(profile.id, f.id);
                      const { error } = await insertCompatibleMessage(supabase, {
                        chatId: targetChatId,
                        senderId: profile.id,
                        receiverId: f.id,
                        payload: {
                          type: forwardMsg.type,
                          media_type: forwardMsg.media_type,
                          media_url: forwardMsg.media_url,
                          text: forwardMsg.text,
                          image_url: forwardMsg.image_url,
                          video_url: forwardMsg.video_url,
                          sticker_url: forwardMsg.sticker_url,
                          voice_url: forwardMsg.voice_url,
                          file_url: forwardMsg.file_url,
                          file_name: forwardMsg.file_name,
                          file_size: forwardMsg.file_size,
                          duration: forwardMsg.duration,
                          forwarded: true,
                        },
                        senderProfile: profile,
                      });
                      if (error) {
                        showToast(error, 'error');
                      } else {
                        showToast(`Forwarded to ${getDisplayName(f)}`, 'success');
                      }
                      setForwardMsg(null);
                    }}
                    className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/10 text-left text-sm"
                  >
                    <ProfileAvatar
                      profile={f}
                      sizeClass="w-8 h-8 text-xs"
                      roundedClass="rounded-xl"
                      badgeSize={11}
                    />
                    <span className="flex items-center gap-1 min-w-0">
                      <span className="truncate">{getDisplayName(f)}</span>
                      <VerifiedNameBadge
                        isVerified={f.is_verified}
                        username={f.username}
                        size={12}
                      />
                      <span className="text-zinc-400 text-xs">(@{f.username})</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />
      <SetupSqlModal open={showSqlModal} onClose={() => setShowSqlModal(false)} />
      <ChatAppearanceModal
        open={showAppearanceModal}
        onClose={() => setShowAppearanceModal(false)}
        chatId={chat.id}
        chatTitle={chat.title}
        onChanged={() => setAppearanceRev((r) => r + 1)}
      />
      <TonePickerModal
        open={showToneModal}
        initialTab="chat"
        onClose={() => setShowToneModal(false)}
      />
    </div>
  );
}

interface ChatMessageRowProps {
  msg: Message;
  parentMsg: Message | null;
  prevCreatedAt: string | null;
  myId?: string;
  myProfile?: Profile | null;
  peerProfile?: Profile;
  chatTitle: string;
  isGroup: boolean;
  lowDataMode: boolean;
  isAudioPlayed: boolean;
  activeTheme: ReturnType<typeof getChatThemeById>;
  isDarkBackdrop: boolean;
  onOpenUserProfile: (p: Profile) => void;
  onOpenMenu: (m: Message) => void;
  onSwipeReply: (m: Message) => void;
  onOpenVideo: (url: string) => void;
  onMarkAudioPlayed: (msgId: string) => void;
  onToggleReaction: (msg: Message, emoji: string) => void;
}

const ChatMessageRow = React.memo(function ChatMessageRow({
  msg,
  parentMsg,
  prevCreatedAt,
  myId,
  myProfile,
  peerProfile,
  chatTitle,
  isGroup,
  lowDataMode,
  isAudioPlayed,
  activeTheme,
  isDarkBackdrop,
  onOpenUserProfile,
  onOpenMenu,
  onSwipeReply,
  onOpenVideo,
  onMarkAudioPlayed,
  onToggleReaction,
}: ChatMessageRowProps) {
  const [swipeX, setSwipeX] = useState(0);
  const swipeStateRef = useRef<{
    startX: number;
    startY: number;
    tracking: boolean;
    horizontalLocked: boolean;
    triggered: boolean;
  } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => () => clearLongPress(), []);

  const showTimePill =
    !prevCreatedAt ||
    new Date(msg.created_at).getTime() - new Date(prevCreatedAt).getTime() >= 5 * 60 * 1000;

  const isMine = msg.sender_id === myId;
  const hiddenByReports = isGroup && (msg.report_count || 0) >= 3;
  const detectedMediaType =
    normalizeMediaKind(msg.media_type) || normalizeMediaKind(msg.type) || msg.type;
  const isAudioDoc =
    detectedMediaType === 'document' &&
    Boolean(msg.file_name && /\.(mp3|wav|m4a|ogg|aac|webm|flac|opus)$/i.test(msg.file_name));

  const mediaSrc =
    msg.media_url || msg.voice_url || msg.video_url || msg.image_url || msg.file_url || '';
  const audioSrc = msg.media_url || msg.voice_url || msg.file_url || '';
  const videoSrc = msg.media_url || msg.video_url || msg.file_url || '';
  const imageSrc = msg.media_url || msg.image_url || '';
  const captionText =
    msg.text &&
    msg.text.trim() &&
    msg.text.trim() !== mediaSrc.trim() &&
    !['[Voice message]', '[Video]', '[Photo]', '[Audio]'].includes(msg.text.trim())
      ? msg.text
      : '';

  const isAudioMsg =
    (detectedMediaType === 'audio' || detectedMediaType === 'voice' || isAudioDoc) &&
    Boolean(audioSrc);
  const isVideoMsg = detectedMediaType === 'video' && Boolean(videoSrc);
  const isImageMsg = detectedMediaType === 'image' && Boolean(imageSrc);
  const isStickerMsg =
    detectedMediaType === 'sticker' && Boolean(msg.sticker_url || msg.media_url);
  const voiceDuration = Math.max(0, Math.round(msg.duration || 0));
  const hasUnreadDot = !isMine && isAudioMsg && !msg.deleted_for_everyone && !isAudioPlayed;

  const senderProfile = isMine ? myProfile : msg.sender || (!isGroup ? peerProfile : undefined);
  const senderName = isMine
    ? 'Me'
    : senderProfile
      ? getDisplayName(senderProfile)
      : chatTitle || 'Member';

  const isMediaOnlyBubble =
    !hiddenByReports &&
    !msg.deleted_for_everyone &&
    ((isImageMsg && !captionText) || (isVideoMsg && !captionText) || isStickerMsg);

  const reactionMap = normalizeReactionsMap(msg.reactions);
  const reactionEntries = Object.entries(reactionMap);

  const startGesture = (clientX: number, clientY: number) => {
    longPressedRef.current = false;
    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      longPressedRef.current = true;
      onOpenMenu(msg);
    }, 500);

    if (msg.deleted_for_everyone) return;
    swipeStateRef.current = {
      startX: clientX,
      startY: clientY,
      tracking: true,
      horizontalLocked: false,
      triggered: false,
    };
  };

  const moveGesture = (clientX: number, clientY: number) => {
    const st = swipeStateRef.current;
    if (!st || !st.tracking) return;
    const dx = clientX - st.startX;
    const dy = clientY - st.startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      clearLongPress();
    }
    if (!st.horizontalLocked) {
      if (Math.abs(dy) > 14 && Math.abs(dy) >= Math.abs(dx)) {
        st.tracking = false;
        setSwipeX(0);
        return;
      }
      if (dx > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        st.horizontalLocked = true;
      } else {
        return;
      }
    }
    const clamped = Math.max(0, Math.min(72, dx));
    setSwipeX(clamped);
    if (clamped >= 44 && !st.triggered) {
      st.triggered = true;
      try {
        navigator.vibrate?.(10);
      } catch {
        // ignore
      }
    }
  };

  const endGesture = () => {
    clearLongPress();
    const st = swipeStateRef.current;
    swipeStateRef.current = null;
    if (st?.horizontalLocked && (swipeX >= 44 || st.triggered)) {
      onSwipeReply(msg);
    }
    setSwipeX(0);
  };

  const avatarEl = (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (senderProfile?.id) onOpenUserProfile(senderProfile);
      }}
      className="shrink-0"
      aria-label={`View ${senderName} profile`}
    >
      <ProfileAvatar
        profile={senderProfile}
        fallbackName={senderName}
        sizeClass="w-10 h-10 text-sm"
        roundedClass="rounded-xl"
        badgeSize={13}
      />
    </button>
  );

  return (
    <div style={{ contentVisibility: 'auto', containIntrinsicSize: '72px' }}>
      {showTimePill && (
        <div className="flex justify-center py-1 mb-1.5">
          <span
            className={`px-2.5 py-0.5 rounded-full text-white text-[11px] font-medium tabular-nums ${
              isDarkBackdrop ? 'bg-white/15 backdrop-blur-xs' : 'bg-black/25'
            }`}
          >
            {formatChatTimeSeparator(msg.created_at)}
          </span>
        </div>
      )}

      <div className="relative overflow-hidden">
        {swipeX > 6 && (
          <div
            className="absolute left-1 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center bg-[#7C3AED]/85 text-white shadow-md pointer-events-none"
            style={{
              opacity: Math.min(1, swipeX / 42),
              transform: `translateY(-50%) scale(${swipeX >= 44 ? 1.1 : 0.85})`,
            }}
          >
            <Reply size={14} />
          </div>
        )}

        <div
          style={{
            transform: swipeX > 0 ? `translate3d(${swipeX}px, 0, 0)` : undefined,
            transition: swipeX === 0 ? 'transform 160ms ease-out' : 'none',
          }}
          className={`flex items-start gap-2.5 ${isMine ? 'justify-end' : 'justify-start'}`}
          onTouchStart={(e) => {
            const t = e.touches[0];
            if (t) startGesture(t.clientX, t.clientY);
          }}
          onTouchMove={(e) => {
            const t = e.touches[0];
            if (t) moveGesture(t.clientX, t.clientY);
          }}
          onTouchEnd={endGesture}
          onTouchCancel={endGesture}
          onMouseDown={(e) => startGesture(e.clientX, e.clientY)}
          onMouseMove={(e) => {
            if (swipeStateRef.current?.tracking) moveGesture(e.clientX, e.clientY);
          }}
          onMouseUp={endGesture}
          onMouseLeave={() => {
            if (swipeStateRef.current) endGesture();
            else clearLongPress();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            onOpenMenu(msg);
          }}
        >
          {!isMine && avatarEl}

          <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} max-w-[74%]`}>
            {!isMine && isGroup && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (msg.sender?.id) onOpenUserProfile(msg.sender);
                }}
                className="text-[11px] font-medium mb-1 px-0.5 text-white/80 flex items-center gap-1 hover:underline"
              >
                <span>{getDisplayName(msg.sender)}</span>
                <VerifiedNameBadge
                  isVerified={msg.sender?.is_verified}
                  username={msg.sender?.username}
                  size={11}
                />
              </button>
            )}

            {isAudioMsg && !hiddenByReports && !msg.deleted_for_everyone ? (
              <>
                {msg.forwarded && (
                  <p className="text-[10px] italic mb-0.5 px-0.5 text-white/70">Forwarded</p>
                )}
                {parentMsg && (
                  <div className="text-[11px] rounded-xl bg-white/10 text-zinc-200 px-2.5 py-1 mb-1 truncate max-w-[220px]">
                    Replying to: {parentMsg.text || parentMsg.media_type || parentMsg.type}
                  </div>
                )}
                <div
                  className="relative inline-block"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMarkAudioPlayed(msg.id);
                  }}
                >
                  {hasUnreadDot && (
                    <span
                      className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#00E5FF] ring-2 ring-[#0A0A0A] z-10"
                      aria-label="Unplayed voice message"
                    />
                  )}
                  <VoiceNotePlayer url={audioSrc} duration={voiceDuration} isMine={isMine} />
                </div>
              </>
            ) : (
              <div
                className={`relative text-[15px] leading-snug ${
                  isMediaOnlyBubble
                    ? 'bg-transparent p-0'
                    : 'rounded-2xl px-3.5 py-2 border border-white/10 shadow-sm'
                }`}
                style={
                  isMediaOnlyBubble
                    ? undefined
                    : {
                        backgroundColor: isMine
                          ? activeTheme.myBubbleBg
                          : activeTheme.peerBubbleBg,
                        color: isMine ? activeTheme.myBubbleText : activeTheme.peerBubbleText,
                      }
                }
              >
                {msg.forwarded && !msg.deleted_for_everyone && (
                  <p className="text-[11px] italic opacity-75 mb-1">Forwarded</p>
                )}

                {parentMsg && !msg.deleted_for_everyone && (
                  <div className="text-[12px] rounded-lg bg-black/25 px-2.5 py-1 mb-1.5 truncate max-w-[220px] opacity-90">
                    Replying to: {parentMsg.text || parentMsg.media_type || parentMsg.type}
                  </div>
                )}

                {hiddenByReports ? (
                  <p className="text-xs italic opacity-75">
                    Hidden due to multiple reports (pending admin review)
                  </p>
                ) : msg.deleted_for_everyone ? (
                  <p className="text-xs italic opacity-75">This message was deleted</p>
                ) : isStickerMsg ? (
                  <img
                    src={msg.sticker_url || msg.media_url || ''}
                    alt="Sticker"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    style={{ width: 140, height: 140 }}
                    className="object-contain select-none"
                  />
                ) : isVideoMsg ? (
                  <div className="space-y-1.5">
                    <FlowVideoBubble
                      url={videoSrc}
                      duration={msg.duration}
                      onOpen={() => {
                        if (longPressedRef.current) {
                          longPressedRef.current = false;
                          return;
                        }
                        onOpenVideo(videoSrc);
                      }}
                    />
                    {captionText && (
                      <p className="whitespace-pre-wrap break-words text-[15px]">{captionText}</p>
                    )}
                  </div>
                ) : isImageMsg ? (
                  <div className="space-y-1.5">
                    <ChatImageBubble url={imageSrc} size={msg.file_size} lowDataMode={lowDataMode} />
                    {captionText && (
                      <p className="whitespace-pre-wrap break-words text-[15px]">{captionText}</p>
                    )}
                  </div>
                ) : detectedMediaType === 'document' && (msg.file_url || msg.media_url) ? (
                  <a
                    href={msg.file_url || msg.media_url || ''}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 underline text-[14px]"
                  >
                    <FileText size={16} />
                    <span>{msg.file_name || 'Document'}</span>
                    <span className="opacity-70 text-xs tabular-nums">
                      ({formatBytes(msg.file_size)})
                    </span>
                  </a>
                ) : (
                  <p className="whitespace-pre-wrap break-words text-[15px]">{msg.text}</p>
                )}
              </div>
            )}

            {/* Message Reaction Pills Below Bubble */}
            {reactionEntries.length > 0 && !msg.deleted_for_everyone && (
              <div
                className={`flex flex-wrap gap-1 mt-1 ${
                  isMine ? 'justify-end' : 'justify-start'
                }`}
              >
                {reactionEntries.map(([emoji, userIds]) => {
                  const iReacted = Boolean(myId && userIds.includes(myId));
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleReaction(msg, emoji);
                      }}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] font-semibold transition active:scale-95 ${
                        iReacted
                          ? 'bg-[#7C3AED]/30 border border-[#00E5FF] text-white'
                          : 'bg-white/10 border border-white/15 text-zinc-200'
                      }`}
                    >
                      <span>{emoji}</span>
                      <span className="tabular-nums">{userIds.length}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* External 11px Time + Read Receipt Check Under Bubble */}
            <div
              className={`flex items-center gap-1 mt-1 px-0.5 text-[11px] text-white/75 ${
                isMine ? 'justify-end' : 'justify-start'
              }`}
            >
              {msg.isSending && <span className="italic">Sending...</span>}
              {msg.is_edited && !msg.deleted_for_everyone && (
                <span className="italic opacity-80">Edited ·</span>
              )}
              <span className="tabular-nums">
                {new Date(msg.created_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
              {isMine && !msg.deleted_for_everyone && (() => {
                if (msg.isSending) {
                  return (
                    <span className="inline-flex items-center" title="Sending">
                      <Check size={13} strokeWidth={2.4} className="text-zinc-400" />
                    </span>
                  );
                }
                const isRead =
                  Boolean(msg.is_read) ||
                  Boolean(msg.read_at) ||
                  (msg.read_by || []).some((uid) => uid !== myId);
                const statusTitle =
                  isRead && msg.read_at
                    ? `Seen ${new Date(msg.read_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : isRead
                      ? 'Seen'
                      : 'Delivered';
                return (
                  <span className="inline-flex items-center" title={statusTitle}>
                    <CheckCheck
                      size={14}
                      strokeWidth={2.4}
                      className={isRead ? 'text-[#00E5FF]' : 'text-zinc-400'}
                      aria-label={isRead ? 'Seen' : 'Delivered'}
                    />
                  </span>
                );
              })()}
            </div>
          </div>

          {isMine && avatarEl}
        </div>
      </div>
    </div>
  );
});

function FlowVideoBubble({
  url,
  duration,
  onOpen,
}: {
  url: string;
  duration?: number | null;
  onOpen: () => void;
}) {
  const [detectedDur, setDetectedDur] = useState<number>(duration || 0);
  const [inView, setInView] = useState(false);
  const boxRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (duration && duration > 0) setDetectedDur(duration);
  }, [duration]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        setInView(entries.some((e) => e.isIntersecting));
      },
      { rootMargin: '250px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const previewSrc =
    url && !url.startsWith('data:') && !url.startsWith('blob:') ? `${url}#t=0.1` : url;

  return (
    <button
      ref={boxRef}
      type="button"
      onClick={onOpen}
      className="relative block overflow-hidden rounded-2xl bg-[#111118] border border-white/10 group focus:outline-none w-52 min-h-[116px]"
      aria-label="Play video"
    >
      {inView ? (
        <video
          src={previewSrc}
          preload="metadata"
          muted
          playsInline
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if ((!duration || duration <= 0) && Number.isFinite(d) && d > 0) {
              setDetectedDur(Math.round(d));
            }
          }}
          className="w-52 max-h-64 object-cover block pointer-events-none"
        />
      ) : (
        <div className="w-52 h-36 bg-[#111118]" />
      )}
      <span className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/35 transition">
        <span className="w-11 h-11 rounded-full bg-gradient-to-br from-[#7C3AED]/90 to-[#00E5FF]/90 flex items-center justify-center shadow-lg">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="white" aria-hidden="true">
            <polygon points="8,5 19,12 8,19" />
          </svg>
        </span>
      </span>
      <span className="absolute bottom-1.5 right-2 px-1.5 py-0.5 rounded bg-black/70 text-white text-[11px] font-medium tabular-nums">
        {formatDuration(detectedDur)}
      </span>
    </button>
  );
}

function ChatImageBubble({
  url,
  size,
  lowDataMode,
}: {
  url: string;
  size?: number;
  lowDataMode: boolean;
}) {
  const [loaded, setLoaded] = useState(!lowDataMode);
  if (!loaded) {
    return (
      <button
        type="button"
        onClick={() => setLoaded(true)}
        className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-[#12121A] border border-white/15 text-xs font-semibold text-white"
      >
        <Download size={14} className="text-[#00E5FF]" /> Tap to Download Photo ({formatBytes(size)})
      </button>
    );
  }
  return (
    <img
      src={url}
      alt="Attachment"
      loading="lazy"
      decoding="async"
      className="rounded-2xl max-w-[220px] max-h-64 object-cover block border border-white/10"
    />
  );
}
