import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Search,
  UserPlus,
  Users,
  X,
  MessageSquare,
  QrCode,
  Keyboard,
  Pin,
  PinOff,
  VolumeX,
  Volume2,
  Archive,
  ArchiveRestore,
  Trash2,
  Ban,
  ChevronDown,
  ChevronUp,
  User,
  MoreVertical,
} from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { useFlowKeyboard } from '../../context/KeyboardContext';
import { useUserProfile } from '../../context/UserProfileContext';
import ChatRoom from './ChatRoom';
import FriendsModal, { FriendsModalView } from '../Friends/FriendsModal';
import ChatSettingsModal from '../Modals/ChatSettingsModal';
import { ProfileAvatar, VerifiedNameBadge } from '../Common/VerifiedBadge';
import {
  fetchRecentUserMessages,
  formatMessagePreview,
  getDmChatId,
} from '../../utils/chatMessageCodec';
import {
  ChatUserPrefs,
  getChatPrefs,
  markChatCleared,
  toggleArchiveChat,
  toggleBlockUser,
  toggleMuteChat,
  togglePinChat,
} from '../../utils/chatPrefsStorage';
import { formatLastSeenShort, isUserOnline } from '../../utils/mediaUtils';
import { loadMessageDraft } from '../../utils/draftStorage';
import { loadFriendshipsAndRequests, normalizeProfileRecord } from '../../utils/friendService';
import {
  getCachedChats,
  getDisplayName,
  getUsernameHandle,
  setCachedChats,
  setCachedProfiles,
} from '../../utils/appCache';
import { ChatItem, Message, Profile } from '../../types';

interface ChatsTabProps {
  onStartCall: (peer: Profile, callType: 'video' | 'voice') => void;
  onChatDetailChange?: (isOpen: boolean) => void;
  pendingPeer?: Profile | null;
  onPendingPeerHandled?: () => void;
}

export default function ChatsTab({
  onStartCall,
  onChatDetailChange,
  pendingPeer,
  onPendingPeerHandled,
}: ChatsTabProps) {
  const { profile } = useAuth();
  const { theme } = useTheme();
  const { showToast } = useToast();
  const { openKeyboard, syncFieldText } = useFlowKeyboard();
  const { openUserProfile } = useUserProfile();

  const [friends, setFriends] = useState<Profile[]>([]);
  const [incomingReqCount, setIncomingReqCount] = useState(0);
  const [chatPeers, setChatPeers] = useState<Profile[]>([]);
  const [lastMsgs, setLastMsgs] = useState<Record<string, Message>>({});
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [cachedChats, setCachedChatsState] = useState<ChatItem[]>(() =>
    profile?.id ? getCachedChats(profile.id) || [] : []
  );
  const [hasLoadedLive, setHasLoadedLive] = useState(false);
  const [search, setSearch] = useState('');
  const [activeChat, setActiveChat] = useState<ChatItem | null>(null);
  const [selectedReceiverId, setSelectedReceiverId] = useState<string | null>(null);
  const [showChatSettings, setShowChatSettings] = useState(false);

  const [friendsModalOpen, setFriendsModalOpen] = useState(false);
  const [friendsModalView, setFriendsModalView] = useState<FriendsModalView>('friends');

  // WhatsApp-style Pin / Mute / Archive / Delete / Block preferences + context menu
  const [chatPrefs, setChatPrefs] = useState<ChatUserPrefs>(() => getChatPrefs(profile?.id));
  const [showArchived, setShowArchived] = useState(false);
  const [menuChat, setMenuChat] = useState<ChatItem | null>(null);
  const [confirmDeleteChat, setConfirmDeleteChat] = useState(false);
  const [deletingChat, setDeletingChat] = useState(false);

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);

  useEffect(() => {
    setChatPrefs(getChatPrefs(profile?.id));
    const onPrefsChanged = () => {
      setChatPrefs(getChatPrefs(profile?.id));
    };
    window.addEventListener('flow:chat-prefs-changed', onPrefsChanged);
    return () => window.removeEventListener('flow:chat-prefs-changed', onPrefsChanged);
  }, [profile?.id]);

  useEffect(() => {
    if (profile?.id) {
      const cached = getCachedChats(profile.id);
      if (cached && cached.length > 0) {
        setCachedChatsState(cached);
      }
    }
  }, [profile?.id]);

  useEffect(() => {
    onChatDetailChange?.(Boolean(activeChat));
  }, [activeChat, onChatDetailChange]);

  const loadChats = useCallback(async () => {
    if (!profile?.id) return;

    const friendData = await loadFriendshipsAndRequests(supabase, profile.id);
    setFriends(friendData.acceptedFriends);
    setIncomingReqCount(friendData.incomingRequests.length);
    setCachedProfiles(friendData.acceptedFriends);

    const msgs = await fetchRecentUserMessages(supabase, profile.id, []);

    const lastMap: Record<string, Message> = {};
    const unreadMap: Record<string, number> = {};
    const messagePeerIds = new Set<string>();

    for (const m of msgs) {
      if (m.chat_id?.startsWith('grp_')) continue;
      const peerId = m.sender_id === profile.id ? m.receiver_id : m.sender_id;
      const canonicalChatId =
        peerId && peerId !== profile.id ? getDmChatId(profile.id, peerId) : m.chat_id || '';
      if (!canonicalChatId) continue;

      const existing = lastMap[canonicalChatId];
      if (
        !existing ||
        new Date(m.created_at).getTime() >= new Date(existing.created_at).getTime()
      ) {
        lastMap[canonicalChatId] = m;
      }

      if (peerId && peerId !== profile.id) {
        messagePeerIds.add(peerId);
      }
      const alreadyRead =
        Boolean(m.is_read) || Boolean(m.read_at) || (m.read_by || []).includes(profile.id);
      if (m.sender_id !== profile.id && !alreadyRead) {
        unreadMap[canonicalChatId] = (unreadMap[canonicalChatId] || 0) + 1;
      }
    }

    setLastMsgs(lastMap);
    setUnreadCounts(unreadMap);

    if (messagePeerIds.size === 0) {
      setChatPeers([]);
      setCachedChats(profile.id, []);
      setCachedChatsState([]);
      setHasLoadedLive(true);
      return;
    }

    const peerIdArray = Array.from(messagePeerIds);
    const { data: peerRows } = await supabase
      .from('profiles')
      .select('*')
      .in('id', peerIdArray);

    const normalizedPeers = ((peerRows || []) as Record<string, unknown>[]).map(
      normalizeProfileRecord
    );
    setCachedProfiles(normalizedPeers);
    setChatPeers(normalizedPeers);

    const freshItems: ChatItem[] = normalizedPeers
      .filter((peer) => {
        const cid = getDmChatId(profile.id, peer.id);
        return Boolean(lastMap[cid]);
      })
      .map((peer) => {
        const cid = getDmChatId(profile.id, peer.id);
        return {
          id: cid,
          title: getDisplayName(peer),
          subtitle: getUsernameHandle(peer),
          isGroup: false,
          receiverId: peer.id,
          peer,
          avatar: peer.avatar_url,
          isOnline: isUserOnline(peer.last_seen),
          lastMsg: lastMap[cid],
          unread: unreadMap[cid] || 0,
        };
      })
      .sort((a, b) => {
        const aTime = a.lastMsg?.created_at ? new Date(a.lastMsg.created_at).getTime() : 0;
        const bTime = b.lastMsg?.created_at ? new Date(b.lastMsg.created_at).getTime() : 0;
        return bTime - aTime;
      });

    setCachedChats(profile.id, freshItems);
    setCachedChatsState(freshItems);
    setHasLoadedLive(true);
  }, [profile?.id]);

  useEffect(() => {
    loadChats();
    let reloadTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleReload = () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        loadChats();
      }, 350);
    };

    const ch = supabase
      .channel(`chats-list-sync-${profile?.id || 'anon'}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, scheduleReload)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friends' }, scheduleReload)
      .subscribe();
    return () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      supabase.removeChannel(ch);
    };
  }, [loadChats, profile?.id]);

  const openDirectChat = (targetUser: Profile) => {
    if (!profile) return;
    if (!targetUser?.id) {
      showToast('Select a chat first', 'error');
      return;
    }
    const cid = getDmChatId(profile.id, targetUser.id);
    const online = isUserOnline(targetUser.last_seen);
    setSelectedReceiverId(targetUser.id);
    onChatDetailChange?.(true);
    setActiveChat({
      id: cid,
      title: getDisplayName(targetUser),
      subtitle: getUsernameHandle(targetUser),
      isGroup: false,
      receiverId: targetUser.id,
      peer: targetUser,
      avatar: targetUser.avatar_url,
      isOnline: online,
      lastMsg: lastMsgs[cid],
      unread: unreadCounts[cid] || 0,
    });
  };

  useEffect(() => {
    if (pendingPeer && profile) {
      openDirectChat(pendingPeer);
      onPendingPeerHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPeer?.id, profile?.id]);

  const handleSelectChat = (item: ChatItem) => {
    const chatUserId = item.peer?.id || item.receiverId || null;
    if (!chatUserId) {
      showToast('Select a chat first', 'error');
      return;
    }
    setSelectedReceiverId(chatUserId);
    onChatDetailChange?.(true);
    setActiveChat({ ...item, receiverId: chatUserId });
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const startLongPress = (item: ChatItem) => {
    clearLongPress();
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      setConfirmDeleteChat(false);
      setMenuChat(item);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(25);
        } catch {
          // ignore
        }
      }
    }, 480);
  };

  const handleTogglePin = (item: ChatItem) => {
    if (!profile?.id) return;
    const { prefs, pinned } = togglePinChat(profile.id, item.id);
    setChatPrefs(prefs);
    setMenuChat(null);
    showToast(pinned ? `Pinned ${item.title} to top` : `Unpinned ${item.title}`, 'info');
  };

  const handleToggleMute = (item: ChatItem) => {
    if (!profile?.id) return;
    const { prefs, muted } = toggleMuteChat(profile.id, item.id);
    setChatPrefs(prefs);
    setMenuChat(null);
    showToast(muted ? `Muted ${item.title}` : `Unmuted ${item.title}`, 'info');
  };

  const handleToggleArchive = (item: ChatItem) => {
    if (!profile?.id) return;
    const { prefs, archived } = toggleArchiveChat(profile.id, item.id);
    setChatPrefs(prefs);
    setMenuChat(null);
    showToast(archived ? `Archived ${item.title}` : `Unarchived ${item.title}`, 'info');
  };

  const handleToggleBlock = (item: ChatItem) => {
    const peerId = item.peer?.id || item.receiverId;
    if (!profile?.id || !peerId) return;
    const { prefs, blocked } = toggleBlockUser(profile.id, peerId);
    setChatPrefs(prefs);
    setMenuChat(null);
    showToast(
      blocked ? `Blocked ${item.title}` : `Unblocked ${item.title}`,
      blocked ? 'info' : 'success'
    );
  };

  const handleDeleteChat = async (item: ChatItem) => {
    if (!profile?.id || deletingChat) return;
    setDeletingChat(true);
    try {
      const nextPrefs = markChatCleared(profile.id, item.id);
      setChatPrefs(nextPrefs);
      // Best-effort clear own sent messages in this chat room
      await supabase
        .from('messages')
        .delete()
        .eq('chat_id', item.id)
        .eq('sender_id', profile.id);
      if (activeChat?.id === item.id) {
        setActiveChat(null);
        setSelectedReceiverId(null);
        onChatDetailChange?.(false);
      }
      setMenuChat(null);
      setConfirmDeleteChat(false);
      showToast(`Deleted chat with ${item.title}`, 'info');
      await loadChats();
    } finally {
      setDeletingChat(false);
    }
  };

  const trimmedSearch = search.trim().toLowerCase();

  const liveItems: ChatItem[] = chatPeers
    .filter((peer) => {
      const cid = getDmChatId(profile?.id || '', peer.id);
      return Boolean(lastMsgs[cid]);
    })
    .map((peer) => {
      const cid = getDmChatId(profile?.id || '', peer.id);
      const online = isUserOnline(peer.last_seen);
      return {
        id: cid,
        title: getDisplayName(peer),
        subtitle: getUsernameHandle(peer),
        isGroup: false,
        receiverId: peer.id,
        peer,
        avatar: peer.avatar_url,
        isOnline: online,
        lastMsg: lastMsgs[cid],
        unread: unreadCounts[cid] || 0,
        isMuted: chatPrefs.mutedChatIds.includes(cid),
      };
    });

  const sourceItems = hasLoadedLive ? liveItems : cachedChats;

  const visibleItems: ChatItem[] = sourceItems
    .filter((item) => {
      const clearedAt = chatPrefs.clearedChatAt[item.id];
      if (clearedAt && item.lastMsg?.created_at) {
        if (new Date(item.lastMsg.created_at).getTime() <= new Date(clearedAt).getTime()) {
          return false;
        }
      }
      if (!trimmedSearch) return true;
      const msgText = (item.lastMsg?.text || item.lastMsg?.content || '').toLowerCase();
      return (
        item.title.toLowerCase().includes(trimmedSearch) ||
        (item.subtitle || '').toLowerCase().includes(trimmedSearch) ||
        msgText.includes(trimmedSearch)
      );
    })
    .sort((a, b) => {
      const aTime = a.lastMsg?.created_at ? new Date(a.lastMsg.created_at).getTime() : 0;
      const bTime = b.lastMsg?.created_at ? new Date(b.lastMsg.created_at).getTime() : 0;
      return bTime - aTime;
    });

  const archivedItems = visibleItems.filter((item) => chatPrefs.archivedChatIds.includes(item.id));
  const nonArchivedItems = visibleItems.filter(
    (item) => !chatPrefs.archivedChatIds.includes(item.id)
  );
  const pinnedItems = nonArchivedItems
    .filter((item) => chatPrefs.pinnedChatIds.includes(item.id))
    .sort(
      (a, b) =>
        chatPrefs.pinnedChatIds.indexOf(a.id) - chatPrefs.pinnedChatIds.indexOf(b.id)
    );
  const regularItems = nonArchivedItems.filter(
    (item) => !chatPrefs.pinnedChatIds.includes(item.id)
  );

  const renderChatRow = (item: ChatItem, isPinnedRow: boolean) => {
    const draft = loadMessageDraft(profile?.id, item.id);
    const active = activeChat?.id === item.id;
    const isMuted = chatPrefs.mutedChatIds.includes(item.id);
    const peerId = item.peer?.id || item.receiverId || '';
    const isBlocked = Boolean(peerId && chatPrefs.blockedUserIds.includes(peerId));

    return (
      <div
        key={item.id}
        role="button"
        tabIndex={0}
        onClick={() => {
          if (longPressTriggeredRef.current) {
            longPressTriggeredRef.current = false;
            return;
          }
          handleSelectChat(item);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleSelectChat(item);
          }
        }}
        onMouseDown={() => startLongPress(item)}
        onMouseUp={clearLongPress}
        onMouseLeave={clearLongPress}
        onTouchStart={() => startLongPress(item)}
        onTouchEnd={clearLongPress}
        onTouchMove={clearLongPress}
        onContextMenu={(e) => {
          e.preventDefault();
          clearLongPress();
          setConfirmDeleteChat(false);
          setMenuChat(item);
        }}
        className={`liquid-glass-card w-full flex items-center gap-3.5 p-3.5 text-left cursor-pointer select-none ${
          active ? 'liquid-glass-card-active' : ''
        }`}
      >
        {/* Tap Photo -> Open Profile Details */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (item.peer?.id) {
              openUserProfile(item.peer, 'details');
            }
          }}
          className="relative shrink-0 cursor-pointer rounded-[18px]"
          aria-label={`View ${item.title} profile`}
        >
          <ProfileAvatar
            profile={item.peer}
            fallbackName={item.title}
            sizeClass="w-12 h-12 text-sm"
            roundedClass="rounded-[18px]"
            ringClass="letchat-avatar-emerald-ring"
            badgeSize={14}
          />
          {item.isOnline && !isBlocked && (
            <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#0A1118] shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
          )}
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-[15px] text-white liquid-glass-title truncate tracking-[0.01em]">
                {item.title}
              </span>
              <VerifiedNameBadge
                isVerified={item.peer?.is_verified}
                username={item.peer?.username}
                size={14}
              />
              {isPinnedRow && (
                <span className="text-[11px] shrink-0" title="Pinned chat" aria-label="Pinned">
                  📌
                </span>
              )}
              {isMuted && (
                <VolumeX size={12} className="text-white/60 liquid-glass-meta shrink-0" aria-label="Muted" />
              )}
              {isBlocked && (
                <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 text-[9px] font-bold shrink-0">
                  Blocked
                </span>
              )}
              {!isBlocked &&
                (item.isOnline ? (
                  <span className="text-[10px] font-semibold liquid-glass-accent shrink-0">Online</span>
                ) : item.peer?.last_seen || item.peer?.created_at ? (
                  <span className="text-[10px] text-white/65 liquid-glass-meta shrink-0 truncate max-w-[90px]">
                    {formatLastSeenShort(item.peer?.last_seen || item.peer?.created_at)}
                  </span>
                ) : null)}
            </div>
            {item.lastMsg && (
              <span className="text-[11px] text-white/70 liquid-glass-meta tabular-nums shrink-0 font-medium">
                {new Date(item.lastMsg.created_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 mt-0.5">
            {draft ? (
              <p className="text-[13px] text-white/85 liquid-glass-preview truncate">
                <span className="text-rose-400 font-semibold">[Draft] </span>
                {draft}
              </p>
            ) : (
              <p className="text-[13px] text-white/80 liquid-glass-preview truncate">
                {formatMessagePreview(item.lastMsg)}
              </p>
            )}
            {item.unread > 0 && !isMuted && (
              <span className="ml-2 min-w-[22px] h-[22px] px-2 rounded-full liquid-glass-badge-green text-white text-[11px] font-extrabold tabular-nums inline-flex items-center justify-center shrink-0">
                {item.unread}
              </span>
            )}
            {item.unread > 0 && isMuted && (
              <span className="ml-2 min-w-[22px] h-[22px] px-2 rounded-full bg-white/15 border border-white/20 backdrop-blur-md text-white/85 liquid-glass-meta text-[11px] font-bold tabular-nums inline-flex items-center justify-center shrink-0">
                {item.unread}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  const listPane = (
    <div
      className={`h-full overflow-y-auto px-3.5 py-3 space-y-3.5 text-white ${
        theme === 'light' ? 'liquid-glass-backdrop-light' : 'liquid-glass-backdrop-dark'
      }`}
    >
      {/* Search + QR + Friends + Settings Toolbar */}
      <div className="flex items-center gap-2">
        <div className="flex-1 flex items-center gap-2 liquid-glass-control rounded-[20px] px-3.5 min-h-[44px] focus-within:border-[#00E5FF]/70 transition">
          <Search size={16} className="text-white/70 liquid-glass-meta shrink-0" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              syncFieldText('chats-search', e.target.value);
            }}
            placeholder="Search chats or messages..."
            className="liquid-glass-input bg-transparent text-sm outline-none w-full"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="text-zinc-400 hover:text-white p-0.5"
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              openKeyboard({
                id: 'chats-search',
                label: 'Search Chats',
                placeholder: 'Search chats or messages...',
                text: search,
                sendLabel: 'Search',
                onChange: setSearch,
                onSubmit: setSearch,
              })
            }
            className="text-white/70 hover:text-[#00E5FF] p-0.5 shrink-0"
            title="Open FLOW Keyboard"
            aria-label="Open FLOW Keyboard"
          >
            <Keyboard size={15} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setFriendsModalView('scan');
            setFriendsModalOpen(true);
          }}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[18px] liquid-glass-control hover:brightness-110 liquid-glass-accent transition"
          title="Scan QR Code"
        >
          <QrCode size={18} />
        </button>

        <button
          type="button"
          onClick={() => {
            setFriendsModalView(incomingReqCount > 0 ? 'requests' : 'friends');
            setFriendsModalOpen(true);
          }}
          className="relative min-h-[44px] px-3.5 flex items-center justify-center gap-1.5 rounded-[18px] bg-gradient-to-b from-emerald-500/85 to-emerald-700/90 border border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.42),0_8px_20px_-6px_rgba(16,185,129,0.48)] backdrop-blur-[10px] text-white text-xs font-bold hover:brightness-110 transition"
          title="Friends & Requests"
        >
          <UserPlus size={16} />
          <span className="hidden sm:inline">Friends</span>
          {incomingReqCount > 0 && (
            <span className="absolute -top-1.5 -right-1 min-w-[18px] h-[18px] px-1 rounded-full liquid-glass-badge-green text-[10px] font-extrabold flex items-center justify-center">
              {incomingReqCount}
            </span>
          )}
        </button>

        {/* Three-dot Chat & App Settings Button */}
        <button
          type="button"
          onClick={() => setShowChatSettings(true)}
          className="min-h-[44px] min-w-[40px] flex items-center justify-center rounded-[18px] liquid-glass-control hover:brightness-110 text-white shrink-0 transition"
          title="Chat & App Settings"
          aria-label="Chat Settings"
        >
          <MoreVertical size={18} />
        </button>
      </div>

      {!hasLoadedLive && visibleItems.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((n) => (
            <div
              key={n}
              className="liquid-glass-card flex items-center gap-3.5 p-3.5 animate-pulse"
            >
              <div className="w-12 h-12 rounded-[18px] bg-white/15 shrink-0" />
              <div className="flex-1 space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-4">
                  <div className="h-3.5 w-32 rounded bg-white/15" />
                  <div className="h-2.5 w-10 rounded bg-white/15" />
                </div>
                <div className="h-3 w-48 max-w-full rounded bg-white/10" />
              </div>
            </div>
          ))}
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="py-14 px-4 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-br from-[#7C3AED]/20 to-[#00E5FF]/20 border border-white/10 flex items-center justify-center text-[#00E5FF]">
            <MessageSquare size={28} />
          </div>
          <div className="space-y-1">
            <p className="text-base font-bold text-white">
              {trimmedSearch ? 'No matching chats' : 'No chats yet - Scan QR to add friend'}
            </p>
            <p className="text-xs text-zinc-400 max-w-xs mx-auto">
              {trimmedSearch
                ? 'Try another name, @username, or message keyword.'
                : 'Add friends by username, phone number, or QR code, then start a real conversation.'}
            </p>
          </div>
          {!trimmedSearch && (
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setFriendsModalView('scan');
                  setFriendsModalOpen(true);
                }}
                className="px-4 min-h-[42px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white text-xs font-extrabold flex items-center gap-1.5"
              >
                <QrCode size={15} /> Scan QR
              </button>
              <button
                type="button"
                onClick={() => {
                  setFriendsModalView('friends');
                  setFriendsModalOpen(true);
                }}
                className="px-4 min-h-[42px] rounded-2xl border border-white/15 bg-white/5 hover:bg-white/10 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Users size={15} /> Friends ({friends.length})
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3.5 pb-4">
          {/* Pinned Section */}
          {pinnedItems.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5 px-1">
                <span className="text-xs">📌</span>
                <h2 className="text-[11px] font-extrabold uppercase tracking-wider liquid-glass-accent">
                  Pinned ({pinnedItems.length})
                </h2>
              </div>
              <div className="space-y-3">
                {pinnedItems.map((item) => renderChatRow(item, true))}
              </div>
            </section>
          )}

          {/* Regular Chats Section */}
          {regularItems.length > 0 && (
            <section className="space-y-2.5">
              {pinnedItems.length > 0 && (
                <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-white/70 liquid-glass-meta px-1">
                  All Chats
                </h2>
              )}
              <div className="space-y-3">
                {regularItems.map((item) => renderChatRow(item, false))}
              </div>
            </section>
          )}

          {/* Archived Section */}
          {archivedItems.length > 0 && (
            <section className="pt-1 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="liquid-glass-card w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-white/90 liquid-glass-title"
              >
                <span className="flex items-center gap-2">
                  <Archive size={14} className="text-[#00E5FF]" />
                  Archived ({archivedItems.length})
                </span>
                {showArchived ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
              {showArchived && (
                <div className="space-y-3">
                  {archivedItems.map((item) => renderChatRow(item, false))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      className={`h-full flex ${
        theme === 'light' ? 'liquid-glass-backdrop-light' : 'liquid-glass-backdrop-dark'
      }`}
    >
      <div
        className={`w-full lg:w-96 lg:border-r lg:border-white/15 ${
          activeChat ? 'hidden lg:block' : 'block'
        }`}
      >
        {listPane}
      </div>

      <div
        className={`flex-1 min-w-0 min-h-0 h-full ${
          activeChat ? 'block' : 'hidden lg:flex lg:items-center lg:justify-center'
        }`}
      >
        {activeChat ? (
          <ChatRoom
            chat={activeChat}
            receiverId={activeChat.receiverId || activeChat.peer?.id || selectedReceiverId || null}
            friendsList={friends}
            onBack={() => {
              setActiveChat(null);
              setSelectedReceiverId(null);
              onChatDetailChange?.(false);
              loadChats();
            }}
            onStartCall={onStartCall}
          />
        ) : (
          <div className="text-center space-y-2 p-8 text-zinc-500">
            <MessageSquare size={36} className="mx-auto text-[#7C3AED]/60" />
            <p className="text-sm font-semibold text-zinc-400">
              Select a conversation or open Friends to start messaging
            </p>
          </div>
        )}
      </div>

      {/* Long-Press Chat Action Menu (Pin, Mute, Archive, Delete, Block) */}
      {menuChat && (
        <div
          className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setMenuChat(null);
            setConfirmDeleteChat(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#12121A] border border-white/15 p-4 space-y-2 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <ProfileAvatar
                  profile={menuChat.peer}
                  fallbackName={menuChat.title}
                  sizeClass="w-10 h-10 text-xs"
                  roundedClass="rounded-xl"
                  badgeSize={12}
                />
                <div className="min-w-0">
                  <p className="font-extrabold text-sm text-white truncate flex items-center gap-1">
                    <span className="truncate">{menuChat.title}</span>
                    <VerifiedNameBadge
                      isVerified={menuChat.peer?.is_verified}
                      username={menuChat.peer?.username}
                      size={13}
                    />
                  </p>
                  {menuChat.subtitle && (
                    <p className="text-[11px] text-[#00E5FF] truncate">{menuChat.subtitle}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMenuChat(null);
                  setConfirmDeleteChat(false);
                }}
                className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-zinc-300"
              >
                <X size={16} />
              </button>
            </div>

            {confirmDeleteChat ? (
              <div className="p-3 rounded-2xl bg-red-500/15 border border-red-500/35 space-y-3">
                <p className="text-xs font-bold text-red-200">
                  Delete chat with {menuChat.title}?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={deletingChat}
                    onClick={() => setConfirmDeleteChat(false)}
                    className="min-h-[38px] rounded-xl bg-white/10 text-xs font-bold text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingChat}
                    onClick={() => handleDeleteChat(menuChat)}
                    className="min-h-[38px] rounded-xl bg-red-600 text-white text-xs font-bold"
                  >
                    {deletingChat ? 'Deleting...' : 'Delete'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                {menuChat.peer?.id && (
                  <button
                    type="button"
                    onClick={() => {
                      const peer = menuChat.peer!;
                      setMenuChat(null);
                      openUserProfile(peer, 'details');
                    }}
                    className="w-full px-3.5 min-h-[44px] rounded-2xl hover:bg-white/[0.06] flex items-center gap-3 text-sm font-bold text-white"
                  >
                    <User size={16} className="text-[#00E5FF]" />
                    <span>View Profile Details</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleTogglePin(menuChat)}
                  className="w-full px-3.5 min-h-[44px] rounded-2xl hover:bg-white/[0.06] flex items-center gap-3 text-sm font-bold text-white"
                >
                  {chatPrefs.pinnedChatIds.includes(menuChat.id) ? (
                    <>
                      <PinOff size={16} className="text-[#00E5FF]" />
                      <span>Unpin Chat</span>
                    </>
                  ) : (
                    <>
                      <Pin size={16} className="text-[#00E5FF]" />
                      <span>Pin Chat</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleMute(menuChat)}
                  className="w-full px-3.5 min-h-[44px] rounded-2xl hover:bg-white/[0.06] flex items-center gap-3 text-sm font-bold text-white"
                >
                  {chatPrefs.mutedChatIds.includes(menuChat.id) ? (
                    <>
                      <Volume2 size={16} className="text-[#00E5FF]" />
                      <span>Unmute</span>
                    </>
                  ) : (
                    <>
                      <VolumeX size={16} className="text-zinc-300" />
                      <span>Mute</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleArchive(menuChat)}
                  className="w-full px-3.5 min-h-[44px] rounded-2xl hover:bg-white/[0.06] flex items-center gap-3 text-sm font-bold text-white"
                >
                  {chatPrefs.archivedChatIds.includes(menuChat.id) ? (
                    <>
                      <ArchiveRestore size={16} className="text-[#00E5FF]" />
                      <span>Unarchive</span>
                    </>
                  ) : (
                    <>
                      <Archive size={16} className="text-zinc-300" />
                      <span>Archive</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmDeleteChat(true)}
                  className="w-full px-3.5 min-h-[44px] rounded-2xl hover:bg-red-500/10 flex items-center gap-3 text-sm font-bold text-red-400"
                >
                  <Trash2 size={16} />
                  <span>Delete</span>
                </button>

                {(menuChat.peer?.id || menuChat.receiverId) && (
                  <button
                    type="button"
                    onClick={() => handleToggleBlock(menuChat)}
                    className="w-full px-3.5 min-h-[44px] rounded-2xl hover:bg-red-500/10 flex items-center gap-3 text-sm font-bold text-red-400"
                  >
                    <Ban size={16} />
                    <span>
                      {chatPrefs.blockedUserIds.includes(
                        (menuChat.peer?.id || menuChat.receiverId)!
                      )
                        ? 'Unblock'
                        : 'Block'}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Friends & Requests & Search & QR Modal */}
      <FriendsModal
        open={friendsModalOpen}
        initialMode={friendsModalView}
        onClose={() => setFriendsModalOpen(false)}
        onAdded={loadChats}
        onOpenChat={(peer) => openDirectChat(peer)}
        onStartCall={onStartCall}
      />

      {/* Three-Dot Chat & App Settings Modal */}
      <ChatSettingsModal
        open={showChatSettings}
        onClose={() => setShowChatSettings(false)}
      />
    </div>
  );
}
