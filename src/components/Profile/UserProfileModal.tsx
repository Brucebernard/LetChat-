import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Edit3,
  Film,
  Flag,
  Heart,
  Info,
  MessageCircle,
  Music2,
  Phone,
  Pin,
  PinOff,
  Play,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ProfileUserTarget, UserProfileMode, useUserProfile } from '../../context/UserProfileContext';
import { MomentItem, Profile, ReportTarget } from '../../types';
import { loadFriendshipsAndRequests, normalizeProfileRecord } from '../../utils/friendService';
import {
  getCachedProfile,
  getDisplayName,
  getUsernameHandle,
  isVerifiedAccount,
  setCachedProfiles,
} from '../../utils/appCache';
import {
  ChatUserPrefs,
  getChatPrefs,
  toggleBlockUser,
  togglePinAccount,
} from '../../utils/chatPrefsStorage';
import { formatDuration } from '../../utils/mediaUtils';
import { ProfileAvatar, VerifiedNameBadge } from '../Common/VerifiedBadge';
import ReportModal from '../Modals/ReportModal';

interface UserProfileModalProps {
  target: ProfileUserTarget | null;
  mode?: UserProfileMode;
  onClose: () => void;
  onMessageUser: (user: Profile) => void;
  onStartCall?: (user: Profile, callType: 'voice' | 'video') => void;
  onEditOwnProfile: () => void;
}

type ProfileMediaTab = 'videos' | 'liked';

export default function UserProfileModal({
  target,
  mode = 'details',
  onClose,
  onMessageUser,
  onStartCall,
  onEditOwnProfile,
}: UserProfileModalProps) {
  const { profile: myProfile } = useAuth();
  const { showToast } = useToast();
  const { openUserProfile } = useUserProfile();

  const [resolvedProfile, setResolvedProfile] = useState<Profile | null>(() => {
    if (!target) return null;
    const cached = getCachedProfile(target.id);
    if (cached) return cached;
    return normalizeProfileRecord(target as unknown as Record<string, unknown>);
  });

  const [activeTab, setActiveTab] = useState<ProfileMediaTab>('videos');
  const [postedMoments, setPostedMoments] = useState<MomentItem[]>([]);
  const [likedMoments, setLikedMoments] = useState<MomentItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [followingCount, setFollowingCount] = useState(0);
  const [followersCount, setFollowersCount] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  const [selectedMoment, setSelectedMoment] = useState<MomentItem | null>(null);
  const [myLikedIds, setMyLikedIds] = useState<Set<string>>(new Set());
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [prefs, setPrefs] = useState<ChatUserPrefs>(() => getChatPrefs(myProfile?.id));

  const [followListType, setFollowListType] = useState<'following' | 'followers' | null>(null);
  const [followListUsers, setFollowListUsers] = useState<Profile[]>([]);
  const [followListLoading, setFollowListLoading] = useState(false);
  const [myFollowingIds, setMyFollowingIds] = useState<Set<string>>(new Set());
  const [listFollowBusyId, setListFollowBusyId] = useState<string | null>(null);

  const targetId = target?.id || '';
  const isOwnProfile = Boolean(myProfile?.id && targetId === myProfile.id);

  useEffect(() => {
    setPrefs(getChatPrefs(myProfile?.id));
    const onChanged = () => setPrefs(getChatPrefs(myProfile?.id));
    window.addEventListener('flow:chat-prefs-changed', onChanged);
    return () => window.removeEventListener('flow:chat-prefs-changed', onChanged);
  }, [myProfile?.id]);

  const loadUserProfileData = useCallback(async () => {
    if (!targetId) return;
    setLoading(true);
    try {
      const profilePromise = supabase
        .from('profiles')
        .select('*')
        .eq('id', targetId)
        .maybeSingle();

      if (mode === 'details') {
        const { data: freshRow } = await profilePromise;
        if (freshRow) {
          const fresh = normalizeProfileRecord(freshRow as Record<string, unknown>);
          setResolvedProfile(fresh);
          setCachedProfiles([fresh]);
        } else if (target) {
          setResolvedProfile(normalizeProfileRecord(target as unknown as Record<string, unknown>));
        }
        return;
      }

      const [
        profileRes,
        postedRes,
        likesByTargetRes,
        followersRes,
        followingRes,
        myFollowCheckRes,
        friendRes,
        myLikesRes,
      ] = await Promise.all([
        profilePromise,
        supabase
          .from('moments')
          .select('*, author:profiles(*)')
          .eq('user_id', targetId)
          .order('created_at', { ascending: false }),
        supabase
          .from('moment_likes')
          .select('moment_id, created_at')
          .eq('user_id', targetId)
          .order('created_at', { ascending: false })
          .limit(60),
        supabase
          .from('follows')
          .select('follower_id', { count: 'exact' })
          .eq('following_id', targetId),
        supabase
          .from('follows')
          .select('following_id', { count: 'exact' })
          .eq('follower_id', targetId),
        myProfile?.id && targetId !== myProfile.id
          ? supabase
              .from('follows')
              .select('follower_id')
              .eq('follower_id', myProfile.id)
              .eq('following_id', targetId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        myProfile?.id && targetId !== myProfile.id
          ? loadFriendshipsAndRequests(supabase, myProfile.id)
          : Promise.resolve(null),
        myProfile?.id
          ? supabase.from('moment_likes').select('moment_id').eq('user_id', myProfile.id)
          : Promise.resolve({ data: null }),
      ]);

      let freshUserProfile: Profile | null = null;
      if (profileRes.data) {
        freshUserProfile = normalizeProfileRecord(profileRes.data as Record<string, unknown>);
        setResolvedProfile(freshUserProfile);
        setCachedProfiles([freshUserProfile]);
      } else if (target) {
        freshUserProfile = normalizeProfileRecord(target as unknown as Record<string, unknown>);
        setResolvedProfile(freshUserProfile);
      }

      const isFriend = Boolean(friendRes?.acceptedIds?.has(targetId));

      let postedRaw = (postedRes.data || []) as unknown as Array<
        MomentItem & { author?: Record<string, unknown> | null }
      >;
      if (postedRes.error) {
        const fallbackPosted = await supabase
          .from('moments')
          .select('*')
          .eq('user_id', targetId)
          .order('created_at', { ascending: false });
        postedRaw = (fallbackPosted.data || []) as unknown as Array<
          MomentItem & { author?: Record<string, unknown> | null }
        >;
      }

      const filteredPosts = postedRaw
        .filter((m) => {
          if (isOwnProfile) return true;
          const vis = m.visibility || 'everyone';
          if (vis === 'only_me') return false;
          if (vis === 'friends') return isFriend;
          return true;
        })
        .map((m) => ({
          ...m,
          author: m.author
            ? normalizeProfileRecord(m.author)
            : freshUserProfile || getCachedProfile(m.user_id) || undefined,
        }));

      if (filteredPosts.length > 0) {
        const postedIds = filteredPosts.map((m) => m.id);
        const { data: postLikeRows } = await supabase
          .from('moment_likes')
          .select('moment_id')
          .in('moment_id', postedIds);
        if (postLikeRows && postLikeRows.length > 0) {
          const likeCountsById: Record<string, number> = {};
          for (const lr of postLikeRows as Array<{ moment_id: string }>) {
            likeCountsById[lr.moment_id] = (likeCountsById[lr.moment_id] || 0) + 1;
          }
          for (const m of filteredPosts) {
            m.likes_count = Math.max(m.likes_count || 0, likeCountsById[m.id] || 0);
          }
        }
      }
      setPostedMoments(filteredPosts);

      if (likesByTargetRes.data && likesByTargetRes.data.length > 0) {
        const orderedIds = (likesByTargetRes.data as Array<{ moment_id: string }>).map(
          (r) => r.moment_id
        );
        let likedRes = await supabase
          .from('moments')
          .select('*, author:profiles(*)')
          .in('id', orderedIds);

        if (likedRes.error) {
          likedRes = await supabase
            .from('moments')
            .select('*')
            .in('id', orderedIds);
        }

        if (likedRes.data) {
          const likedRaw = likedRes.data as unknown as Array<
            MomentItem & { author?: Record<string, unknown> | null }
          >;
          const missingLikedAuthors = new Set<string>();
          const rowMap = new Map<string, MomentItem>();
          for (const raw of likedRaw) {
            const vis = raw.visibility || 'everyone';
            if (raw.user_id !== myProfile?.id) {
              if (vis === 'only_me') continue;
              if (vis === 'friends' && !isFriend && raw.user_id !== targetId) continue;
            }
            const author = raw.author
              ? normalizeProfileRecord(raw.author)
              : getCachedProfile(raw.user_id) || undefined;
            if (!author && raw.user_id) {
              missingLikedAuthors.add(raw.user_id);
            }
            rowMap.set(raw.id, { ...raw, author });
          }

          if (missingLikedAuthors.size > 0) {
            const { data: missingAuthorProfs } = await supabase
              .from('profiles')
              .select('*')
              .in('id', Array.from(missingLikedAuthors));
            if (missingAuthorProfs) {
              const profMap = new Map<string, Profile>();
              const normList = (missingAuthorProfs as Record<string, unknown>[]).map((p) => {
                const np = normalizeProfileRecord(p);
                profMap.set(np.id, np);
                return np;
              });
              setCachedProfiles(normList);
              for (const item of rowMap.values()) {
                if (!item.author && profMap.has(item.user_id)) {
                  item.author = profMap.get(item.user_id);
                }
              }
            }
          }

          const orderedMoments = orderedIds
            .map((id) => rowMap.get(id))
            .filter((m): m is MomentItem => Boolean(m));
          setLikedMoments(orderedMoments);
        } else {
          setLikedMoments([]);
        }
      } else {
        setLikedMoments([]);
      }

      setFollowersCount(
        typeof followersRes.count === 'number'
          ? followersRes.count
          : (followersRes.data || []).length
      );
      setFollowingCount(
        typeof followingRes.count === 'number'
          ? followingRes.count
          : (followingRes.data || []).length
      );
      setIsFollowing(Boolean(myFollowCheckRes.data));

      if (myLikesRes.data) {
        setMyLikedIds(
          new Set((myLikesRes.data as Array<{ moment_id: string }>).map((r) => r.moment_id))
        );
      }
    } finally {
      setLoading(false);
    }
  }, [targetId, mode, myProfile?.id, isOwnProfile, target]);

  useEffect(() => {
    if (!targetId) return;
    setActiveTab('videos');
    setSelectedMoment(null);
    setReportTarget(null);
    setFollowListType(null);
    const cached = getCachedProfile(targetId);
    if (cached) {
      setResolvedProfile(cached);
    } else if (target) {
      setResolvedProfile(normalizeProfileRecord(target as unknown as Record<string, unknown>));
    }
    loadUserProfileData();
  }, [targetId, target, loadUserProfileData]);

  // Realtime sync in Moments profile mode
  useEffect(() => {
    if (!targetId || mode !== 'moments') return;
    const channel = supabase
      .channel(`user-profile-live-${targetId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'moments', filter: `user_id=eq.${targetId}` },
        () => {
          loadUserProfileData();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'follows' },
        () => {
          loadUserProfileData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [targetId, mode, loadUserProfileData]);

  const totalLikes = useMemo(
    () => postedMoments.reduce((sum, m) => sum + Math.max(0, m.likes_count || 0), 0),
    [postedMoments]
  );

  if (!target || !resolvedProfile) return null;

  const displayName = getDisplayName(resolvedProfile);
  const handle = getUsernameHandle(resolvedProfile);
  const isVerified = isVerifiedAccount(resolvedProfile);
  const aboutText = (
    resolvedProfile.about ||
    resolvedProfile.bio ||
    resolvedProfile.status_text ||
    'On LetChat FLOW'
  ).trim();
  const bioText = (resolvedProfile.bio || '').trim();
  const phoneText = (resolvedProfile.phone || '').trim();
  const isBlocked = prefs.blockedUserIds.includes(targetId);
  const isPinnedAccount = prefs.pinnedAccountIds.includes(targetId);
  const shownList = activeTab === 'videos' ? postedMoments : likedMoments;

  const handleToggleFollow = async () => {
    if (!myProfile?.id || isOwnProfile || followBusy) return;
    const nextFollowing = !isFollowing;
    setFollowBusy(true);

    setIsFollowing(nextFollowing);
    setFollowersCount((c) => Math.max(0, c + (nextFollowing ? 1 : -1)));

    try {
      if (nextFollowing) {
        const { error } = await supabase
          .from('follows')
          .upsert(
            { follower_id: myProfile.id, following_id: targetId },
            { onConflict: 'follower_id,following_id' }
          );
        if (error) throw error;
        showToast(`Following ${displayName || handle}`, 'success');
      } else {
        const { error } = await supabase
          .from('follows')
          .delete()
          .eq('follower_id', myProfile.id)
          .eq('following_id', targetId);
        if (error) throw error;
        showToast(`Unfollowed ${displayName || handle}`, 'info');
      }

      window.dispatchEvent(
        new CustomEvent('flow:follow-changed', {
          detail: { targetId, isFollowing: nextFollowing },
        })
      );
    } catch {
      setIsFollowing(!nextFollowing);
      setFollowersCount((c) => Math.max(0, c + (nextFollowing ? -1 : 1)));
      showToast('Could not update follow status', 'error');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleToggleBlock = () => {
    if (!myProfile?.id || isOwnProfile) return;
    const { prefs: nextPrefs, blocked } = toggleBlockUser(myProfile.id, targetId);
    setPrefs(nextPrefs);
    showToast(
      blocked ? `${displayName || handle} blocked` : `${displayName || handle} unblocked`,
      blocked ? 'info' : 'success'
    );
  };

  const handleTogglePinAccount = () => {
    if (!myProfile?.id || isOwnProfile) return;
    const { prefs: nextPrefs, pinned } = togglePinAccount(myProfile.id, targetId);
    setPrefs(nextPrefs);
    showToast(
      pinned ? `Pinned ${displayName || handle} to top` : `Unpinned ${displayName || handle}`,
      'info'
    );
  };

  const handleTriggerCall = (callType: 'voice' | 'video') => {
    if (isBlocked) {
      showToast('Unblock this contact first to place a call', 'error');
      return;
    }
    if (!onStartCall) return;
    onClose();
    onStartCall(resolvedProfile, callType);
  };

  const handleOpenReport = () => {
    setReportTarget({
      contentType: 'profile',
      contentId: targetId,
      reportedUserId: targetId,
      contentText: `${displayName} (${handle})`,
    });
  };

  const handleToggleMomentLike = async (moment: MomentItem) => {
    if (!myProfile?.id) return;
    const currentlyLiked = myLikedIds.has(moment.id);
    const nextLiked = !currentlyLiked;
    const nextCount = Math.max(0, (moment.likes_count || 0) + (nextLiked ? 1 : -1));

    setMyLikedIds((prev) => {
      const n = new Set(prev);
      if (nextLiked) n.add(moment.id);
      else n.delete(moment.id);
      return n;
    });
    setPostedMoments((prev) =>
      prev.map((m) => (m.id === moment.id ? { ...m, likes_count: nextCount } : m))
    );
    setLikedMoments((prev) =>
      prev.map((m) => (m.id === moment.id ? { ...m, likes_count: nextCount } : m))
    );
    setSelectedMoment((prev) =>
      prev && prev.id === moment.id ? { ...prev, likes_count: nextCount } : prev
    );

    if (nextLiked) {
      await supabase
        .from('moment_likes')
        .upsert({ moment_id: moment.id, user_id: myProfile.id }, { onConflict: 'moment_id,user_id' });
    } else {
      await supabase
        .from('moment_likes')
        .delete()
        .eq('moment_id', moment.id)
        .eq('user_id', myProfile.id);
    }
    await supabase.from('moments').update({ likes_count: nextCount }).eq('id', moment.id);
  };

  const openFollowList = async (type: 'following' | 'followers') => {
    if (!targetId) return;
    setFollowListType(type);
    setFollowListUsers([]);
    setFollowListLoading(true);
    try {
      const [rowsRes, myFollowsRes] = await Promise.all([
        type === 'followers'
          ? supabase.from('follows').select('follower_id').eq('following_id', targetId)
          : supabase.from('follows').select('following_id').eq('follower_id', targetId),
        myProfile?.id
          ? supabase.from('follows').select('following_id').eq('follower_id', myProfile.id)
          : Promise.resolve({ data: null }),
      ]);

      if (myFollowsRes.data) {
        setMyFollowingIds(
          new Set(
            (myFollowsRes.data as Array<{ following_id: string }>).map((r) => r.following_id)
          )
        );
      }

      const ids = Array.from(
        new Set(
          ((rowsRes.data || []) as Array<{ follower_id?: string; following_id?: string }>)
            .map((r) => (type === 'followers' ? r.follower_id : r.following_id))
            .filter((id): id is string => Boolean(id))
        )
      );

      if (ids.length === 0) {
        setFollowListUsers([]);
        return;
      }

      const { data: profRows } = await supabase.from('profiles').select('*').in('id', ids);
      const normalized = ((profRows || []) as Record<string, unknown>[]).map(normalizeProfileRecord);
      setCachedProfiles(normalized);
      setFollowListUsers(normalized);
    } catch {
      showToast('Could not load list', 'error');
    } finally {
      setFollowListLoading(false);
    }
  };

  const handleToggleFollowInList = async (person: Profile) => {
    if (!myProfile?.id || person.id === myProfile.id || listFollowBusyId) return;
    const currentlyFollowing = myFollowingIds.has(person.id);
    const nextFollowing = !currentlyFollowing;
    setListFollowBusyId(person.id);

    setMyFollowingIds((prev) => {
      const next = new Set(prev);
      if (nextFollowing) next.add(person.id);
      else next.delete(person.id);
      return next;
    });

    if (person.id === targetId) {
      setIsFollowing(nextFollowing);
      setFollowersCount((c) => Math.max(0, c + (nextFollowing ? 1 : -1)));
    } else if (isOwnProfile && followListType === 'following') {
      setFollowingCount((c) => Math.max(0, c + (nextFollowing ? 1 : -1)));
    }

    try {
      if (nextFollowing) {
        const { error } = await supabase
          .from('follows')
          .upsert(
            { follower_id: myProfile.id, following_id: person.id },
            { onConflict: 'follower_id,following_id' }
          );
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('follows')
          .delete()
          .eq('follower_id', myProfile.id)
          .eq('following_id', person.id);
        if (error) throw error;
      }

      window.dispatchEvent(
        new CustomEvent('flow:follow-changed', {
          detail: { targetId: person.id, isFollowing: nextFollowing },
        })
      );
    } catch {
      setMyFollowingIds((prev) => {
        const next = new Set(prev);
        if (currentlyFollowing) next.add(person.id);
        else next.delete(person.id);
        return next;
      });
      showToast('Could not update follow status', 'error');
    } finally {
      setListFollowBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[65] bg-[#0A0A0A] text-white flex flex-col overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 px-3 border-b border-white/10 bg-[#0A0A0A]/95 backdrop-blur-xl flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/10 flex items-center justify-center text-white shrink-0"
          aria-label="Back"
        >
          <ArrowLeft size={18} />
        </button>

        <div className="flex items-center justify-center gap-1 min-w-0 flex-1">
          <span className="font-extrabold text-sm truncate">
            {mode === 'details' ? 'Contact Info' : displayName || handle}
          </span>
          {mode === 'moments' && (
            <VerifiedNameBadge
              isVerified={isVerified}
              username={resolvedProfile.username}
              size={15}
            />
          )}
        </div>

        {!isOwnProfile ? (
          <button
            type="button"
            onClick={handleTogglePinAccount}
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition ${
              isPinnedAccount
                ? 'bg-[#7C3AED]/25 border-[#00E5FF]/50 text-[#00E5FF]'
                : 'bg-white/[0.06] border-white/10 text-zinc-300 hover:text-white'
            }`}
            title={isPinnedAccount ? 'Unpin account' : 'Pin account to top'}
            aria-label={isPinnedAccount ? 'Unpin account' : 'Pin account to top'}
          >
            {isPinnedAccount ? <PinOff size={16} /> : <Pin size={16} />}
          </button>
        ) : (
          <div className="w-9 shrink-0" />
        )}
      </header>

      {/* Scrollable Profile Body */}
      <div className="flex-1 overflow-y-auto">
        {mode === 'details' ? (
          /* WHATSAPP-STYLE PROFILE DETAILS PAGE */
          <div className="max-w-md mx-auto px-4 pt-7 pb-12 space-y-5">
            {/* Big Photo + Name + @username + Verified Check */}
            <div className="flex flex-col items-center text-center space-y-3">
              <ProfileAvatar
                profile={resolvedProfile}
                fallbackName={displayName}
                sizeClass="w-28 h-28 text-4xl"
                roundedClass="rounded-full"
                badgeSize={22}
                ringClass="ring-2 ring-[#7C3AED] shadow-2xl shadow-[#7C3AED]/30"
              />

              <div className="space-y-1 max-w-full px-2">
                <h1 className="text-xl font-extrabold flex items-center justify-center gap-1.5">
                  <span className="truncate">{displayName}</span>
                  <VerifiedNameBadge
                    isVerified={isVerified}
                    username={resolvedProfile.username}
                    size={18}
                  />
                </h1>
                {handle && (
                  <p className="text-sm font-semibold text-[#00E5FF]">{handle}</p>
                )}
                <p className="text-[11px] font-semibold text-zinc-400">On LetChat FLOW</p>
              </div>
            </div>

            {/* Primary Actions: Message | Call | Video Call */}
            {isOwnProfile ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditOwnProfile();
                }}
                className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-[#7C3AED]/25"
              >
                <Edit3 size={16} />
                Edit Profile
              </button>
            ) : (
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onMessageUser(resolvedProfile);
                  }}
                  className="min-h-[64px] rounded-2xl border border-[#7C3AED]/40 bg-[#7C3AED]/15 hover:bg-[#7C3AED]/25 text-white flex flex-col items-center justify-center gap-1.5 transition"
                >
                  <MessageCircle size={20} className="text-[#00E5FF]" />
                  <span className="text-xs font-bold">Message</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleTriggerCall('voice')}
                  className="min-h-[64px] rounded-2xl border border-white/10 bg-[#12121A] hover:bg-white/[0.08] text-white flex flex-col items-center justify-center gap-1.5 transition"
                >
                  <Phone size={20} className="text-[#00E5FF]" />
                  <span className="text-xs font-bold">Call</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleTriggerCall('video')}
                  className="min-h-[64px] rounded-2xl border border-[#00E5FF]/35 bg-[#00E5FF]/12 hover:bg-[#00E5FF]/20 text-white flex flex-col items-center justify-center gap-1.5 transition"
                >
                  <Video size={20} className="text-[#00E5FF]" />
                  <span className="text-xs font-bold">Video Call</span>
                </button>
              </div>
            )}

            {/* Info Card: About, Bio, Phone, Status */}
            <div className="rounded-3xl border border-white/10 bg-[#12121A] divide-y divide-white/10 overflow-hidden">
              <div className="p-4 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Info size={12} className="text-[#00E5FF]" /> About
                </p>
                <p className="text-sm text-white leading-relaxed">{aboutText}</p>
              </div>

              {bioText && bioText !== aboutText && (
                <div className="p-4 space-y-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    Bio
                  </p>
                  <p className="text-sm text-zinc-200 leading-relaxed">{bioText}</p>
                </div>
              )}

              <div className="p-4 flex items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <Phone size={12} className="text-[#7C3AED]" /> Phone
                  </p>
                  <p className="text-sm font-semibold text-white truncate">
                    {phoneText || 'Not shared'}
                  </p>
                </div>
                {handle && (
                  <span className="text-xs font-semibold text-[#00E5FF] shrink-0">{handle}</span>
                )}
              </div>

              <div className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-zinc-300">
                  <ShieldCheck size={15} className="text-[#00E5FF] shrink-0" />
                  <span>On LetChat FLOW</span>
                </div>
                <span className="text-[11px] font-bold text-emerald-400">Encrypted</span>
              </div>
            </div>

            {/* Pin Account + Block + Report */}
            {!isOwnProfile && (
              <div className="rounded-3xl border border-white/10 bg-[#12121A] divide-y divide-white/10 overflow-hidden">
                <button
                  type="button"
                  onClick={handleTogglePinAccount}
                  className="w-full px-4 min-h-[50px] flex items-center justify-between text-left hover:bg-white/[0.04] transition"
                >
                  <span className="flex items-center gap-3 text-sm font-bold text-white">
                    {isPinnedAccount ? (
                      <PinOff size={17} className="text-[#00E5FF]" />
                    ) : (
                      <Pin size={17} className="text-[#00E5FF]" />
                    )}
                    <span>{isPinnedAccount ? 'Unpin Account' : 'Pin Account to Top'}</span>
                  </span>
                  {isPinnedAccount && (
                    <span className="text-[11px] font-bold text-[#00E5FF]">Pinned</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleToggleBlock}
                  className="w-full px-4 min-h-[50px] flex items-center justify-between text-left hover:bg-red-500/10 transition"
                >
                  <span className="flex items-center gap-3 text-sm font-bold text-red-400">
                    <Ban size={17} />
                    <span>
                      {isBlocked
                        ? `Unblock ${displayName || handle}`
                        : `Block ${displayName || handle}`}
                    </span>
                  </span>
                  {isBlocked && (
                    <span className="text-[11px] font-bold text-red-300">Blocked</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleOpenReport}
                  className="w-full px-4 min-h-[50px] flex items-center gap-3 text-left text-sm font-bold text-amber-400 hover:bg-amber-500/10 transition"
                >
                  <Flag size={17} />
                  <span>Report {displayName || handle}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          /* TIKTOK CREATOR PROFILE (Used from Moments / Search / Comments) */
          <>
            <div className="px-4 pt-6 pb-4 flex flex-col items-center text-center space-y-3 max-w-xl mx-auto">
              <ProfileAvatar
                profile={resolvedProfile}
                fallbackName={displayName}
                sizeClass="w-24 h-24 text-2xl"
                roundedClass="rounded-full"
                badgeSize={18}
                ringClass="ring-2 ring-[#7C3AED] shadow-xl shadow-[#7C3AED]/25"
              />

              <div className="space-y-0.5 max-w-full px-2">
                <h1 className="text-lg font-extrabold flex items-center justify-center gap-1.5">
                  <span className="truncate">{displayName}</span>
                  <VerifiedNameBadge
                    isVerified={isVerified}
                    username={resolvedProfile.username}
                    size={16}
                  />
                </h1>
                {handle && <p className="text-xs font-semibold text-[#00E5FF]">{handle}</p>}
                {aboutText && (
                  <p className="text-xs text-zinc-300 pt-1 max-w-sm mx-auto leading-relaxed">
                    {aboutText}
                  </p>
                )}
                {phoneText && (
                  <p className="text-[11px] text-zinc-400 pt-0.5 flex items-center justify-center gap-1">
                    <Phone size={11} className="text-[#00E5FF]" /> {phoneText}
                  </p>
                )}
              </div>

              {/* Stats Row: Following (clickable) | Followers (clickable) | Total Likes */}
              <div className="grid grid-cols-3 w-full max-w-xs pt-1 pb-1">
                <button
                  type="button"
                  onClick={() => openFollowList('following')}
                  className="flex flex-col items-center py-1 rounded-xl hover:bg-white/[0.06] active:scale-95 transition"
                >
                  <span className="text-base font-extrabold tabular-nums">{followingCount}</span>
                  <span className="text-[11px] text-zinc-400 font-medium">Following</span>
                </button>
                <button
                  type="button"
                  onClick={() => openFollowList('followers')}
                  className="flex flex-col items-center py-1 border-x border-white/10 hover:bg-white/[0.06] active:scale-95 transition"
                >
                  <span className="text-base font-extrabold tabular-nums">{followersCount}</span>
                  <span className="text-[11px] text-zinc-400 font-medium">Followers</span>
                </button>
                <div className="flex flex-col items-center py-1">
                  <span className="text-base font-extrabold tabular-nums">{totalLikes}</span>
                  <span className="text-[11px] text-zinc-400 font-medium">Likes</span>
                </div>
              </div>

              {/* Action Buttons */}
              {isOwnProfile ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditOwnProfile();
                  }}
                  className="w-full max-w-xs min-h-[42px] rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/10 text-white text-xs font-extrabold flex items-center justify-center gap-2 transition"
                >
                  <Edit3 size={15} />
                  Edit Profile
                </button>
              ) : (
                <div className="w-full max-w-xs space-y-2">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleToggleFollow}
                      disabled={followBusy}
                      className={`min-h-[42px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition disabled:opacity-60 ${
                        isFollowing
                          ? 'border border-white/15 bg-white/[0.07] hover:bg-white/12 text-white'
                          : 'bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white shadow-lg shadow-[#7C3AED]/25'
                      }`}
                    >
                      {isFollowing ? <UserCheck size={15} /> : <UserPlus size={15} />}
                      <span>{isFollowing ? 'Following' : 'Follow'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onMessageUser(resolvedProfile);
                      }}
                      className="min-h-[42px] rounded-xl border border-[#00E5FF]/40 bg-[#00E5FF]/12 hover:bg-[#00E5FF]/20 text-[#00E5FF] text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
                    >
                      <MessageCircle size={15} />
                      <span>Message</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTriggerCall('voice')}
                      className="min-h-[36px] rounded-xl bg-white/[0.05] hover:bg-white/10 border border-white/10 text-[11px] font-bold flex items-center justify-center gap-1"
                    >
                      <Phone size={12} className="text-[#00E5FF]" /> Call
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTriggerCall('video')}
                      className="min-h-[36px] rounded-xl bg-white/[0.05] hover:bg-white/10 border border-white/10 text-[11px] font-bold flex items-center justify-center gap-1"
                    >
                      <Video size={12} className="text-[#00E5FF]" /> Video
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleBlock}
                      className={`min-h-[36px] rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 ${
                        isBlocked
                          ? 'bg-red-500/20 border-red-500/40 text-red-300'
                          : 'bg-white/[0.05] border-white/10 text-zinc-300 hover:text-red-300'
                      }`}
                    >
                      <Ban size={12} /> {isBlocked ? 'Unblock' : 'Block'}
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenReport}
                      className="min-h-[36px] rounded-xl bg-white/[0.05] hover:bg-amber-500/15 border border-white/10 text-[11px] font-bold text-amber-300 flex items-center justify-center gap-1"
                    >
                      <Flag size={12} /> Report
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Tabs: Videos | Liked */}
            <div className="sticky top-0 z-10 bg-[#0A0A0A]/95 backdrop-blur-xl border-y border-white/10 grid grid-cols-2 max-w-xl mx-auto">
              <button
                type="button"
                onClick={() => setActiveTab('videos')}
                className={`py-3 text-xs font-extrabold flex items-center justify-center gap-1.5 relative transition ${
                  activeTab === 'videos' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Film size={15} className={activeTab === 'videos' ? 'text-[#00E5FF]' : ''} />
                <span>Videos ({postedMoments.length})</span>
                {activeTab === 'videos' && (
                  <span className="absolute bottom-0 inset-x-8 h-0.5 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#00E5FF]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('liked')}
                className={`py-3 text-xs font-extrabold flex items-center justify-center gap-1.5 relative transition ${
                  activeTab === 'liked' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Heart size={15} className={activeTab === 'liked' ? 'text-pink-500' : ''} />
                <span>Liked ({likedMoments.length})</span>
                {activeTab === 'liked' && (
                  <span className="absolute bottom-0 inset-x-8 h-0.5 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#00E5FF]" />
                )}
              </button>
            </div>

            {/* Grid Body */}
            <div className="max-w-xl mx-auto p-2 pb-10">
              {loading ? (
                <div className="grid grid-cols-3 gap-1">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div
                      key={n}
                      className="aspect-[9/14] rounded-lg bg-white/[0.05] animate-pulse"
                    />
                  ))}
                </div>
              ) : shownList.length === 0 ? (
                <div className="py-14 text-center space-y-2">
                  {activeTab === 'videos' ? (
                    <Film size={28} className="mx-auto text-zinc-600" />
                  ) : (
                    <Heart size={28} className="mx-auto text-zinc-600" />
                  )}
                  <p className="text-sm font-bold text-zinc-300">
                    {activeTab === 'videos' ? 'No Moments posted yet' : 'No liked Moments yet'}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {activeTab === 'videos'
                      ? 'Posts shared to Moments appear right here.'
                      : 'Videos liked on Moments show up here.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1">
                  {shownList.map((m) => {
                    const isVideo = Boolean(m.video_url);
                    const mediaUrl = m.video_url || m.media_url || m.image_url;
                    const thumbUrl = m.thumbnail_url || m.image_url;

                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMoment(m)}
                        className="relative aspect-[9/14] rounded-lg overflow-hidden bg-[#12121A] border border-white/10 text-left group"
                      >
                        {isVideo && mediaUrl ? (
                          <>
                            {thumbUrl && (
                              <img
                                src={thumbUrl}
                                alt={m.caption || 'Video'}
                                className="absolute inset-0 w-full h-full object-cover"
                              />
                            )}
                            <video
                              src={
                                mediaUrl.startsWith('http') && !mediaUrl.includes('#')
                                  ? `${mediaUrl}#t=0.05`
                                  : mediaUrl
                              }
                              poster={thumbUrl || undefined}
                              muted
                              playsInline
                              preload="metadata"
                              className="relative z-[1] w-full h-full object-cover"
                            />
                          </>
                        ) : mediaUrl ? (
                          <img
                            src={mediaUrl}
                            alt={m.caption || 'Moment'}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full p-2 flex items-center justify-center bg-gradient-to-br from-[#7C3AED]/35 to-[#00E5FF]/20 text-[11px] font-semibold text-center leading-snug">
                            <span className="line-clamp-4">{m.caption || m.text}</span>
                          </div>
                        )}

                        <div className="absolute inset-0 z-[2] bg-gradient-to-t from-black/75 via-transparent to-black/20" />

                        {isVideo && (
                          <span className="absolute top-1.5 right-1.5 z-[3] px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-bold flex items-center gap-0.5">
                            <Play size={8} fill="currentColor" />
                            {(m.duration || 0) > 0 ? formatDuration(m.duration) : ''}
                          </span>
                        )}

                        <div className="absolute bottom-1.5 left-1.5 right-1.5 z-[3] flex items-center justify-between text-[10px] font-bold text-white">
                          <span className="flex items-center gap-0.5 tabular-nums">
                            <Heart size={10} /> {m.likes_count || 0}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Inline Fullscreen Moment Player */}
      {selectedMoment && (
        <div
          className="fixed inset-0 z-[75] bg-black flex flex-col"
          onClick={() => setSelectedMoment(null)}
        >
          <div className="absolute top-3 right-3 z-20">
            <button
              type="button"
              onClick={() => setSelectedMoment(null)}
              className="w-10 h-10 rounded-full bg-black/60 backdrop-blur-md border border-white/15 flex items-center justify-center text-white"
              aria-label="Close video"
            >
              <X size={18} />
            </button>
          </div>

          <div
            className="flex-1 relative flex items-center justify-center overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {selectedMoment.video_url ? (
              <video
                src={selectedMoment.video_url}
                poster={selectedMoment.thumbnail_url || selectedMoment.image_url || undefined}
                controls
                autoPlay
                playsInline
                loop
                className="w-full h-full object-contain bg-black"
              />
            ) : selectedMoment.media_url || selectedMoment.image_url ? (
              <img
                src={selectedMoment.media_url || selectedMoment.image_url || undefined}
                alt={selectedMoment.caption || 'Moment'}
                className="w-full h-full object-contain bg-black"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#7C3AED]/45 via-[#0A0A0A] to-[#00E5FF]/30 flex items-center justify-center p-8 text-center">
                <p className="text-xl font-extrabold">{selectedMoment.caption || selectedMoment.text}</p>
              </div>
            )}

            <div className="absolute bottom-4 left-4 right-4 z-10 pointer-events-none flex items-end justify-between gap-3">
              <div className="bg-black/60 backdrop-blur-md rounded-2xl p-3 border border-white/10 max-w-md pointer-events-auto space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    const creator = selectedMoment.author || { id: selectedMoment.user_id };
                    setSelectedMoment(null);
                    if (creator.id !== targetId) {
                      openUserProfile(creator, 'moments');
                    }
                  }}
                  className="flex items-center gap-1.5 text-left hover:opacity-85"
                >
                  <span className="font-extrabold text-xs text-white">
                    {getDisplayName(selectedMoment.author || resolvedProfile)}
                  </span>
                  <VerifiedNameBadge
                    username={(selectedMoment.author || resolvedProfile).username}
                    size={13}
                  />
                  {getUsernameHandle(selectedMoment.author || resolvedProfile) && (
                    <span className="text-[11px] text-[#00E5FF] font-semibold">
                      {getUsernameHandle(selectedMoment.author || resolvedProfile)}
                    </span>
                  )}
                </button>
                {(selectedMoment.caption || selectedMoment.text) && (
                  <p className="text-xs text-zinc-100 line-clamp-3">
                    {selectedMoment.caption || selectedMoment.text}
                  </p>
                )}
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-300">
                  <Music2 size={11} className="text-[#00E5FF]" />
                  <span>{selectedMoment.music_name || 'Original Sound'}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleToggleMomentLike(selectedMoment)}
                className="pointer-events-auto flex flex-col items-center gap-1 px-3 py-2 rounded-2xl bg-black/60 backdrop-blur-md border border-white/15"
              >
                <Heart
                  size={20}
                  className={
                    myLikedIds.has(selectedMoment.id) ? 'text-pink-500 fill-pink-500' : 'text-white'
                  }
                />
                <span className="text-[11px] font-bold">{selectedMoment.likes_count || 0}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Following / Followers List Modal */}
      {followListType && (
        <div
          className="fixed inset-0 z-[72] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setFollowListType(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[78vh] rounded-t-3xl sm:rounded-3xl bg-[#12121A] border border-white/10 flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users size={16} className="text-[#00E5FF]" />
                <h3 className="font-extrabold text-sm text-white">
                  {followListType === 'followers'
                    ? `Followers (${followersCount})`
                    : `Following (${followingCount})`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setFollowListType(null)}
                className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-zinc-300"
                aria-label="Close list"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {followListLoading ? (
                <div className="space-y-2 py-2">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-14 rounded-2xl bg-white/[0.05] animate-pulse" />
                  ))}
                </div>
              ) : followListUsers.length === 0 ? (
                <div className="py-12 text-center space-y-1.5">
                  <Users size={26} className="mx-auto text-zinc-600" />
                  <p className="text-xs font-bold text-zinc-300">
                    {followListType === 'followers'
                      ? 'No followers yet'
                      : 'Not following anyone yet'}
                  </p>
                </div>
              ) : (
                followListUsers.map((person) => {
                  const pName = getDisplayName(person);
                  const pHandle = getUsernameHandle(person);
                  const isMe = person.id === myProfile?.id;
                  const iFollow = myFollowingIds.has(person.id);
                  return (
                    <div
                      key={person.id}
                      className="p-2.5 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center gap-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setFollowListType(null);
                          openUserProfile(person, 'moments');
                        }}
                        className="flex items-center gap-2.5 flex-1 min-w-0 text-left hover:opacity-90"
                      >
                        <ProfileAvatar
                          profile={person}
                          fallbackName={pName}
                          sizeClass="w-10 h-10 text-xs"
                          roundedClass="rounded-full"
                          badgeSize={13}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-extrabold text-white truncate flex items-center gap-1">
                            <span className="truncate">{pName}</span>
                            <VerifiedNameBadge
                              isVerified={person.is_verified}
                              username={person.username}
                              size={12}
                            />
                          </p>
                          {pHandle && (
                            <p className="text-[11px] text-[#00E5FF] font-semibold truncate">
                              {pHandle}
                            </p>
                          )}
                        </div>
                      </button>

                      {!isMe && (
                        <button
                          type="button"
                          disabled={listFollowBusyId === person.id}
                          onClick={() => handleToggleFollowInList(person)}
                          className={`px-3 min-h-[32px] rounded-xl text-[11px] font-bold shrink-0 transition ${
                            iFollow
                              ? 'bg-white/10 border border-white/15 text-zinc-200'
                              : 'bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white'
                          }`}
                        >
                          {iFollow ? 'Following' : 'Follow'}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />
    </div>
  );
}
