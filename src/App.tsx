import React, { useEffect, useRef, useState } from 'react';
import { Bell, MessageCircle, Compass, Users, Phone, User, X } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { useTheme } from './context/ThemeContext';
import type { AppNotificationRecord } from './utils/originalSoundService';
import { useToast } from './context/ToastContext';
import { supabase } from './supabaseClient';
import LetChatLogo from './components/LetChatLogo';
import AuthScreen from './components/Auth/AuthScreen';
import AuthCallbackView from './components/Auth/AuthCallbackView';
import ChatsTab from './components/Chats/ChatsTab';
import MomentsTab from './components/Moments/MomentsTab';
import ChatroomTab from './components/Chatroom/ChatroomTab';
import GroupCallOverlay from './components/Chatroom/GroupCallOverlay';
import CallsTab from './components/Calls/CallsTab';
import ProfileTab from './components/Profile/ProfileTab';
import AdminDashboard from './components/Admin/AdminDashboard';
import VideoCallOverlay from './components/Calls/VideoCallOverlay';
import { CallRow, CallSession, ChatItem, GroupCallSession, GroupMessage, Message, MomentItem, Profile } from './types';
import { notifyBackgroundIncomingMessage, preloadMessageSounds } from './utils/messageSounds';
import { fetchRecentUserMessages, formatMessagePreview, getDmChatId } from './utils/chatMessageCodec';
import { normalizeProfileRecord, sendFriendRequest } from './utils/friendService';
import { isUserOnline } from './utils/mediaUtils';
import {
  getDisplayName,
  getUsernameHandle,
  setCachedChats,
  setCachedMoments,
  setCachedProfiles,
} from './utils/appCache';
import { fetchNewsByCategory } from './utils/momentsNewsFetcher';
import { warmupLocalSoundsLibrary } from './utils/localSoundsLibrary';
import { KeyboardProvider } from './context/KeyboardContext';
import { UserProfileProvider, useUserProfile } from './context/UserProfileContext';
import UserProfileModal from './components/Profile/UserProfileModal';

type BottomTab = 'Chats' | 'Moments' | 'Chatroom' | 'Calls' | 'Profile';

interface IncomingGroupCallState {
  session: GroupCallSession;
  callerName: string;
  memberIds: string[];
}

export default function App() {
  const { session, profile, loading, needsProfileSetup, isPasswordRecovery } = useAuth();
  const { theme } = useTheme();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<BottomTab>('Chats');
  const [showBottomTabs, setShowBottomTabs] = useState<boolean>(true);
  const [isDetailOpen, setIsDetailOpen] = useState<boolean>(false);
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(
    () => window.location.pathname === '/admin'
  );
  const [isAuthCallbackRoute, setIsAuthCallbackRoute] = useState<boolean>(
    () => window.location.pathname.replace(/\/+$/, '') === '/auth/callback'
  );
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [incomingGroupCall, setIncomingGroupCall] = useState<IncomingGroupCallState | null>(null);
  const [pendingChatPeer, setPendingChatPeer] = useState<Profile | null>(null);
  const [notifications, setNotifications] = useState<AppNotificationRecord[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);

  const groupIdsRef = useRef<Set<string>>(new Set());
  const senderNameCacheRef = useRef<Record<string, string>>({});
  const previousTabRef = useRef<BottomTab>('Chats');
  const prevAuthenticatedProfileIdRef = useRef<string | null>(null);

  useEffect(() => {
    preloadMessageSounds();
  }, []);

  useEffect(() => {
    const currentId = profile?.id || null;
    if (currentId && prevAuthenticatedProfileIdRef.current !== currentId) {
      previousTabRef.current = 'Chats';
      setActiveTab('Chats');
      setIsDetailOpen(false);
      setShowBottomTabs(true);
      setIsAdminRoute(false);
      setIsAuthCallbackRoute(false);
    }
    prevAuthenticatedProfileIdRef.current = currentId;
  }, [profile?.id]);

  // Preload Chats, Moments, and News in the background so tab switches render instantaneously
  useEffect(() => {
    if (!profile?.id) return;
    let cancelled = false;

    const preloadAppData = async () => {
      try {
        await Promise.allSettled([
          (async () => {
            const msgs = await fetchRecentUserMessages(supabase, profile.id, []);
            if (cancelled || msgs.length === 0) return;
            const lastMap: Record<string, Message> = {};
            const unreadMap: Record<string, number> = {};
            const peerIds = new Set<string>();
            for (const m of msgs) {
              if (m.chat_id?.startsWith('grp_')) continue;
              const pid = m.sender_id === profile.id ? m.receiver_id : m.sender_id;
              const canonicalCid =
                pid && pid !== profile.id ? getDmChatId(profile.id, pid) : m.chat_id || '';
              if (!canonicalCid) continue;

              const prev = lastMap[canonicalCid];
              if (!prev || new Date(m.created_at).getTime() >= new Date(prev.created_at).getTime()) {
                lastMap[canonicalCid] = m;
              }
              if (pid && pid !== profile.id) peerIds.add(pid);
              const read = Boolean(m.is_read) || Boolean(m.read_at) || (m.read_by || []).includes(profile.id);
              if (m.sender_id !== profile.id && !read) {
                unreadMap[canonicalCid] = (unreadMap[canonicalCid] || 0) + 1;
              }
            }
            if (peerIds.size === 0) return;
            const { data: peerRows } = await supabase
              .from('profiles')
              .select('*')
              .in('id', Array.from(peerIds));
            if (cancelled || !peerRows) return;
            const normalizedPeers = (peerRows as Record<string, unknown>[]).map(normalizeProfileRecord);
            setCachedProfiles(normalizedPeers);
            const items: ChatItem[] = normalizedPeers
              .filter((p) => Boolean(lastMap[getDmChatId(profile.id, p.id)]))
              .map((p) => {
                const cid = getDmChatId(profile.id, p.id);
                return {
                  id: cid,
                  title: getDisplayName(p),
                  subtitle: getUsernameHandle(p),
                  isGroup: false,
                  receiverId: p.id,
                  peer: p,
                  avatar: p.avatar_url,
                  isOnline: isUserOnline(p.last_seen),
                  lastMsg: lastMap[cid],
                  unread: unreadMap[cid] || 0,
                };
              })
              .sort((a, b) => {
                const aT = a.lastMsg?.created_at ? new Date(a.lastMsg.created_at).getTime() : 0;
                const bT = b.lastMsg?.created_at ? new Date(b.lastMsg.created_at).getTime() : 0;
                return bT - aT;
              });
            setCachedChats(profile.id, items);
          })(),
          (async () => {
            let { data: momentsRows, error: mErr } = await supabase
              .from('moments')
              .select('*, author:profiles(*)')
              .order('created_at', { ascending: false })
              .limit(20);
            if (mErr) {
              const fb = await supabase
                .from('moments')
                .select('*')
                .order('created_at', { ascending: false })
                .limit(20);
              momentsRows = fb.data;
            }
            if (cancelled || !momentsRows) return;
            const missingIds = new Set<string>();
            const normalized = (
              momentsRows as Array<MomentItem & { author?: Record<string, unknown> | null }>
            ).map((row) => {
              const author =
                row.user_id === profile.id
                  ? row.author
                    ? { ...normalizeProfileRecord(row.author), ...profile }
                    : profile
                  : row.author
                    ? normalizeProfileRecord(row.author)
                    : undefined;
              if (
                (!author || !(author.display_name || author.full_name || author.name || author.username)) &&
                row.user_id
              ) {
                missingIds.add(row.user_id);
              }
              return {
                ...row,
                author,
              };
            });
            if (missingIds.size > 0) {
              const { data: profRows } = await supabase
                .from('profiles')
                .select('*')
                .in('id', Array.from(missingIds));
              if (!cancelled && profRows) {
                const profMap = new Map<string, Profile>();
                for (const rawP of profRows as Record<string, unknown>[]) {
                  const np = normalizeProfileRecord(rawP);
                  profMap.set(np.id, np);
                }
                for (const m of normalized) {
                  if (profMap.has(m.user_id)) m.author = profMap.get(m.user_id);
                }
              }
            }
            setCachedProfiles(normalized.map((m) => m.author).filter((a): a is Profile => Boolean(a)));
            setCachedMoments(normalized);
          })(),
        ]);
      } catch {
        // Silent background warmup
      }
    };

    preloadAppData();
    const idleTimer = setTimeout(() => {
      if (cancelled) return;
      warmupLocalSoundsLibrary(4);
      fetchNewsByCategory('All', session?.access_token).catch(() => {});
      fetchNewsByCategory('Football', session?.access_token).catch(() => {});
    }, 2000);

    return () => {
      cancelled = true;
      clearTimeout(idleTimer);
    };
  }, [profile?.id, session?.access_token]);

  useEffect(() => {
    const onPop = () => setIsAdminRoute(window.location.pathname === '/admin');
    const onLandOnChats = () => {
      previousTabRef.current = 'Chats';
      setActiveTab('Chats');
      setIsDetailOpen(false);
      setShowBottomTabs(true);
      setIsAdminRoute(false);
      setIsAuthCallbackRoute(false);
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('flow:land-on-chats', onLandOnChats);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('flow:land-on-chats', onLandOnChats);
    };
  }, []);

  // Listen globally for incoming 1-to-1 and Chatroom group messages
  useEffect(() => {
    if (!profile?.id) return;

    const loadGroupMembership = async () => {
      const { data } = await supabase
        .from('group_members')
        .select('group_id')
        .eq('user_id', profile.id);
      if (data) {
        groupIdsRef.current = new Set(
          data
            .map((r) => (r as { group_id?: string }).group_id)
            .filter((id): id is string => Boolean(id))
        );
      }
    };

    loadGroupMembership();

    const msgSub = supabase
      .channel(`global-incoming-messages-${profile.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        async ({ new: rawRow }) => {
          const row = rawRow as Partial<Message> & {
            id?: string;
            sender_id?: string;
            receiver_id?: string | null;
            chat_id?: string | null;
          };
          if (!row || !row.sender_id || row.sender_id === profile.id) return;

          const chatId = typeof row.chat_id === 'string' ? row.chat_id : '';
          const isForMe =
            row.receiver_id === profile.id ||
            (chatId.startsWith('dm_') && chatId.includes(profile.id));

          if (!isForMe) return;

          let senderName = senderNameCacheRef.current[row.sender_id];
          if (!senderName && typeof document !== 'undefined' && document.hidden) {
            const { data: senderProf } = await supabase
              .from('profiles')
              .select('full_name, name, username')
              .eq('id', row.sender_id)
              .maybeSingle();
            if (senderProf) {
              const rec = senderProf as { full_name?: string; name?: string; username?: string };
              senderName = rec.full_name || rec.name || rec.username || 'New message';
              senderNameCacheRef.current[row.sender_id] = senderName;
            }
          }

          notifyBackgroundIncomingMessage({
            messageId: row.id,
            senderName: senderName || 'New message',
            preview: formatMessagePreview(row as Message),
            chatId: chatId || undefined,
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'group_messages' },
        async ({ new: rawRow }) => {
          const row = rawRow as Partial<GroupMessage>;
          if (!row || !row.sender_id || row.sender_id === profile.id || !row.group_id) return;
          if (!groupIdsRef.current.has(row.group_id)) return;

          let senderName = senderNameCacheRef.current[row.sender_id];
          if (!senderName && typeof document !== 'undefined' && document.hidden) {
            const { data: senderProf } = await supabase
              .from('profiles')
              .select('full_name, name, username')
              .eq('id', row.sender_id)
              .maybeSingle();
            if (senderProf) {
              const rec = senderProf as { full_name?: string; name?: string; username?: string };
              senderName = rec.full_name || rec.name || rec.username || 'Group message';
              senderNameCacheRef.current[row.sender_id] = senderName;
            }
          }

          notifyBackgroundIncomingMessage({
            messageId: row.id,
            senderName: senderName || 'Chatroom message',
            preview: row.content || (row.type ? `[${row.type}]` : 'New group message'),
            chatId: row.group_id,
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'group_members', filter: `user_id=eq.${profile.id}` },
        loadGroupMembership
      )
      .subscribe();

    return () => {
      supabase.removeChannel(msgSub);
    };
  }, [profile?.id]);

  // Listen for real-time notifications (e.g. when someone uses your Original Sound)
  useEffect(() => {
    if (!profile?.id) return;
    let cancelled = false;

    supabase
      .from('notifications')
      .select('*')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(20)
      .then(({ data }) => {
        if (!cancelled && Array.isArray(data)) {
          setNotifications(data as AppNotificationRecord[]);
        }
      });

    const notifSub = supabase
      .channel(`user-notifications-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${profile.id}`,
        },
        ({ new: rawRow }) => {
          const item = rawRow as AppNotificationRecord;
          if (!item?.id) return;
          setNotifications((prev) => [item, ...prev.filter((n) => n.id !== item.id)].slice(0, 30));
          showToast(item.message || item.title || 'New notification', 'info');
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(notifSub);
    };
  }, [profile?.id, showToast]);

  // Listen for incoming 1-to-1 WebRTC calls via Supabase Realtime `calls` table
  useEffect(() => {
    if (!profile?.id) return;
    const sub = supabase
      .channel(`incoming-calls-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'calls',
          filter: `receiver_id=eq.${profile.id}`,
        },
        ({ new: row }) => {
          const callRow = row as CallRow;
          if (callRow.status === 'ringing') {
            setActiveCall((prev) =>
              prev
                ? prev
                : {
                    id: callRow.id,
                    callerId: callRow.caller_id,
                    receiverId: callRow.receiver_id,
                    status: 'ringing',
                    callType: callRow.type === 'voice' ? 'voice' : 'video',
                    offer: callRow.offer || null,
                  }
            );
          }
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(sub);
    };
  }, [profile?.id]);

  // Listen for incoming Group Voice / Video calls via Realtime broadcast
  useEffect(() => {
    if (!profile?.id) return;
    const ringChannel = supabase.channel(`group-ring-${profile.id}`);
    ringChannel
      .on('broadcast', { event: 'incoming_group_call' }, ({ payload }) => {
        const p = payload as {
          groupId?: string;
          groupName?: string;
          groupPhoto?: string;
          callType?: 'voice' | 'video';
          callerId?: string;
          callerName?: string;
          memberIds?: string[];
        };
        if (!p?.groupId || !p?.callerId || p.callerId === profile.id) return;

        setIncomingGroupCall((prev) => {
          if (prev) return prev;
          return {
            callerName: p.callerName || 'Group Member',
            memberIds: Array.isArray(p.memberIds) ? p.memberIds : [],
            session: {
              group: {
                id: p.groupId!,
                name: p.groupName || 'Chatroom Call',
                description: '',
                photo_url: p.groupPhoto || '',
                is_public: false,
                created_by: p.callerId || null,
                created_at: new Date().toISOString(),
              },
              callType: p.callType === 'voice' ? 'voice' : 'video',
              initiatorId: p.callerId!,
            },
          };
        });
      })
      .subscribe();

    return () => {
      supabase.removeChannel(ringChannel);
    };
  }, [profile?.id]);

  // Handle shared friend invite links /?add=username
  useEffect(() => {
    if (!profile) return;
    const params = new URLSearchParams(window.location.search);
    const addUsername = params.get('add')?.trim().toLowerCase();
    if (!addUsername || addUsername === profile.username?.toLowerCase()) return;

    (async () => {
      const { data: target } = await supabase
        .from('profiles')
        .select('*')
        .ilike('username', addUsername)
        .maybeSingle();
      if (target) {
        const normalizedTarget = normalizeProfileRecord(target as Record<string, unknown>);
        const res = await sendFriendRequest(supabase, profile, normalizedTarget);
        if (res.ok) {
          showToast(
            res.status === 'accepted'
              ? `You and @${normalizedTarget.username} are now friends!`
              : `Friend request sent to @${normalizedTarget.username}`,
            'success'
          );
        }
      }
      window.history.replaceState({}, '', window.location.pathname);
    })();
  }, [profile, showToast]);

  if (isAuthCallbackRoute) {
    return (
      <AuthCallbackView
        onComplete={() => {
          setIsAuthCallbackRoute(false);
        }}
      />
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#0A0A0A] text-white gap-4 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, rgba(124, 58, 237, 0.25), transparent 55%), radial-gradient(circle at 50% 60%, rgba(0, 229, 255, 0.14), transparent 60%)',
          }}
        />
        <div className="relative animate-pulse">
          <LetChatLogo size={72} />
        </div>
        <div className="relative text-center space-y-1">
          <div className="flex items-center justify-center gap-2">
            <span className="font-extrabold text-2xl tracking-tight">LetChat</span>
            <span className="text-[11px] font-extrabold uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white">
              FLOW
            </span>
          </div>
          <p className="text-xs text-zinc-400">Encrypted Messaging · Chronicles · Chatrooms · HD Calls</p>
        </div>
      </div>
    );
  }

  if (!session || !profile || needsProfileSetup || isPasswordRecovery) {
    return <AuthScreen />;
  }

  if (isAdminRoute) {
    return (
      <AdminDashboard
        onBack={() => {
          window.history.pushState({}, '', '/');
          setIsAdminRoute(false);
        }}
      />
    );
  }

  const startCall = (peer: Profile, callType: 'video' | 'voice' = 'video') => {
    setActiveCall({
      callerId: profile.id,
      receiverId: peer.id,
      peer,
      status: 'ringing',
      callType,
    });
  };

  const openAdmin = () => {
    window.history.pushState({}, '', '/admin');
    setIsAdminRoute(true);
  };

  const navItems: { id: BottomTab; label: string; icon: typeof MessageCircle }[] = [
    { id: 'Chats', label: 'Chats', icon: MessageCircle },
    { id: 'Moments', label: 'Chronicles', icon: Compass },
    { id: 'Chatroom', label: 'Chatroom', icon: Users },
    { id: 'Calls', label: 'Calls', icon: Phone },
    { id: 'Profile', label: 'Profile', icon: User },
  ];

  const hideTopHeader = isDetailOpen || activeTab === 'Moments';

  return (
    <KeyboardProvider>
      <UserProfileProvider>
        <div
          className={`flow-theme-shell h-[100dvh] w-full flex flex-col text-white overflow-hidden ${
            theme === 'light'
              ? 'liquid-glass-backdrop-light'
              : 'liquid-glass-backdrop-dark'
          }`}
        >
          {/* Top Bar — Floating Glass Capsule, hidden inside open chats/groups and full-bleed Chronicles */}
          {!hideTopHeader && (
            <header className="letchat-glass-capsule mx-3 mt-2 mb-1 h-12 px-4 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="rounded-full p-[1.5px] letchat-avatar-emerald-ring">
                  <LetChatLogo size={28} />
                </div>
                <span className="font-extrabold text-[17px] tracking-tight text-white whitespace-nowrap">
                  LetChat
                </span>
                <span className="text-[10px] font-extrabold uppercase tracking-widest px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300">
                  FLOW
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !showNotifications;
                  setShowNotifications(nextOpen);
                  if (nextOpen && profile?.id) {
                    const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id);
                    if (unreadIds.length > 0) {
                      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
                      supabase
                        .from('notifications')
                        .update({ is_read: true })
                        .in('id', unreadIds)
                        .then(() => {});
                    }
                  }
                }}
                className="relative w-8 h-8 rounded-full flex items-center justify-center transition liquid-glass-control text-white hover:brightness-110"
                aria-label="Notifications"
                title="Notifications"
              >
                <Bell size={17} />
                {notifications.some((n) => !n.is_read) && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FE2C55] text-[10px] font-extrabold text-white flex items-center justify-center">
                    {notifications.filter((n) => !n.is_read).length}
                  </span>
                )}
              </button>
            </header>
          )}

          {showNotifications && (
            <div
              className="fixed inset-0 z-[65] bg-black/60 backdrop-blur-sm flex items-start justify-end p-3 pt-16"
              onClick={() => setShowNotifications(false)}
            >
              <div
                className="w-full max-w-sm max-h-[70vh] rounded-3xl bg-[#12121A] border border-white/15 shadow-2xl overflow-hidden flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                  <span className="font-extrabold text-sm">Notifications</span>
                  <button
                    type="button"
                    onClick={() => setShowNotifications(false)}
                    className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center"
                    aria-label="Close notifications"
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                  {notifications.length === 0 ? (
                    <p className="text-xs text-zinc-400 text-center py-8">
                      No notifications yet.
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 space-y-0.5"
                      >
                        <p className="text-xs font-bold text-white">{n.message || n.title}</p>
                        <p className="text-[10px] text-zinc-400">
                          {new Date(n.created_at).toLocaleString()}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Main Content */}
          <main className="flex-1 min-h-0 overflow-hidden">
            {activeTab === 'Chats' && (
              <ChatsTab
                onStartCall={startCall}
                pendingPeer={pendingChatPeer}
                onPendingPeerHandled={() => setPendingChatPeer(null)}
                onChatDetailChange={(isOpen) => {
                  setIsDetailOpen(isOpen);
                  setShowBottomTabs(!isOpen);
                }}
              />
            )}
            {activeTab === 'Moments' && (
              <MomentsTab
                onBack={() => {
                  setActiveTab(previousTabRef.current || 'Chats');
                  setIsDetailOpen(false);
                  setShowBottomTabs(true);
                }}
                onOpenProfile={() => {
                  setActiveTab('Profile');
                  setIsDetailOpen(false);
                  setShowBottomTabs(true);
                }}
                onDetailViewChange={(isDetail) => setShowBottomTabs(!isDetail)}
              />
            )}
            {activeTab === 'Chatroom' && (
              <ChatroomTab
                onDetailViewChange={(isDetail) => {
                  setIsDetailOpen(isDetail);
                  setShowBottomTabs(!isDetail);
                }}
              />
            )}
            {activeTab === 'Calls' && <CallsTab onStartCall={startCall} />}
            {activeTab === 'Profile' && (
              <ProfileTab
                onOpenAdmin={openAdmin}
                onOpenChats={() => {
                  previousTabRef.current = 'Chats';
                  setActiveTab('Chats');
                  setIsDetailOpen(false);
                  setShowBottomTabs(true);
                }}
                onOpenChatroom={() => {
                  previousTabRef.current = 'Chatroom';
                  setActiveTab('Chatroom');
                  setIsDetailOpen(false);
                  setShowBottomTabs(true);
                }}
                onOpenMoments={() => {
                  previousTabRef.current = 'Profile';
                  setActiveTab('Moments');
                  setIsDetailOpen(false);
                  setShowBottomTabs(true);
                }}
                onDetailViewChange={(isDetail) => {
                  setIsDetailOpen(isDetail);
                  setShowBottomTabs(!isDetail);
                }}
              />
            )}
          </main>

          {/* Bottom Navigation — Hidden when Moments is open full-screen */}
          {showBottomTabs && activeTab !== 'Moments' && !activeCall && !incomingGroupCall && (
            <nav className="h-16 border-t grid grid-cols-5 shrink-0 liquid-glass-bar border-white/15">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id !== 'Moments') {
                        previousTabRef.current = item.id;
                      } else {
                        previousTabRef.current = activeTab;
                      }
                      setActiveTab(item.id);
                      setIsDetailOpen(false);
                      setShowBottomTabs(true);
                    }}
                    className={`flex flex-col items-center justify-center gap-1 text-[10px] sm:text-[11px] font-bold transition relative ${
                      active ? 'text-emerald-400' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {active && (
                      <span className="absolute top-0 w-7 h-0.5 rounded-full bg-gradient-to-r from-emerald-400 to-teal-300 shadow-[0_0_8px_rgba(16,185,129,0.75)]" />
                    )}
                    <Icon size={19} strokeWidth={active ? 2.4 : 1.8} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          )}

          {activeCall && (
            <VideoCallOverlay callSession={activeCall} onEnd={() => setActiveCall(null)} />
          )}

          {!activeCall && incomingGroupCall && (
            <GroupCallOverlay
              callSession={incomingGroupCall.session}
              incomingFromName={incomingGroupCall.callerName}
              isIncoming
              memberIds={incomingGroupCall.memberIds}
              onEnd={() => setIncomingGroupCall(null)}
            />
          )}

          <GlobalUserProfileHost
            onMessageUser={(targetUser) => {
              setPendingChatPeer(targetUser);
              setActiveTab('Chats');
              setIsDetailOpen(true);
              setShowBottomTabs(false);
            }}
            onStartCall={startCall}
            onEditOwnProfile={() => {
              setActiveTab('Profile');
              setIsDetailOpen(false);
              setShowBottomTabs(true);
              setTimeout(() => {
                window.dispatchEvent(new CustomEvent('flow:open-edit-profile'));
              }, 40);
            }}
          />
        </div>
      </UserProfileProvider>
    </KeyboardProvider>
  );
}

function GlobalUserProfileHost({
  onMessageUser,
  onStartCall,
  onEditOwnProfile,
}: {
  onMessageUser: (user: Profile) => void;
  onStartCall: (user: Profile, callType: 'voice' | 'video') => void;
  onEditOwnProfile: () => void;
}) {
  const { viewedUser, viewedMode, closeUserProfile } = useUserProfile();
  return (
    <UserProfileModal
      target={viewedUser}
      mode={viewedMode}
      onClose={closeUserProfile}
      onMessageUser={onMessageUser}
      onStartCall={onStartCall}
      onEditOwnProfile={onEditOwnProfile}
    />
  );
}
