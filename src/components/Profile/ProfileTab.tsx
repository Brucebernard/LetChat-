import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Shield,
  BookOpen,
  LogOut,
  Check,
  Database,
  QrCode,
  ScanLine,
  Users,
  Share2,
  Copy,
  Keyboard,
  Trash2,
  AlertTriangle,
  Edit3,
  Film,
  Monitor,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useFlowKeyboard } from '../../context/KeyboardContext';
import { useToast } from '../../context/ToastContext';
import { supabase, uploadWithProgress } from '../../supabaseClient';
import { compressImage, copyToClipboard } from '../../utils/mediaUtils';
import { getCachedMoments, getDisplayName, getUsernameHandle, isVerifiedAccount, setCachedMoments } from '../../utils/appCache';
import { fetchAllCommentCounts } from '../../utils/momentCommentsService';
import { MomentDraft, MomentItem } from '../../types';
import { ProfileAvatar, VerifiedNameBadge } from '../Common/VerifiedBadge';
import RulesModal from '../Modals/RulesModal';
import PrivacyPolicyModal from '../Modals/PrivacyPolicyModal';
import SetupSqlModal from '../Modals/SetupSqlModal';
import ShareAppModal from '../Modals/ShareAppModal';
import FriendsModal, { FriendsModalView } from '../Friends/FriendsModal';
import MyMomentsView, { CreateMomentModal } from '../Moments/MyMomentsView';

interface ProfileTabProps {
  onOpenAdmin: () => void;
  onOpenMoments?: () => void;
  onDetailViewChange?: (isDetail: boolean) => void;
}

export default function ProfileTab({
  onOpenAdmin,
  onOpenMoments,
  onDetailViewChange,
}: ProfileTabProps) {
  const { profile, refreshProfile, signOut, deleteAccount } = useAuth();
  const { theme, themeMode, setThemeMode } = useTheme();
  const { openKeyboard, syncFieldText } = useFlowKeyboard();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState(profile?.full_name || profile?.name || '');
  const [about, setAbout] = useState(profile?.about || profile?.bio || 'On LetChat FLOW');
  const [saving, setSaving] = useState(false);

  const [showRules, setShowRules] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showSql, setShowSql] = useState(false);
  const [showShareApp, setShowShareApp] = useState(false);
  const [copiedAppLink, setCopiedAppLink] = useState(false);
  const inviteInputRef = useRef<HTMLInputElement | null>(null);
  const [showFriendsModal, setShowFriendsModal] = useState(false);
  const [friendsModalMode, setFriendsModalMode] = useState<FriendsModalView>('my-qr');

  const [showMyMoments, setShowMyMoments] = useState(false);
  const [myMoments, setMyMoments] = useState<MomentItem[]>([]);
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingDraft, setEditingDraft] = useState<MomentDraft | null>(null);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);

  useEffect(() => {
    setFullName(profile?.full_name || profile?.name || '');
    setAbout(profile?.about || profile?.bio || 'On LetChat FLOW');
  }, [profile]);

  useEffect(() => {
    const onOpenEdit = () => setEditingProfile(true);
    window.addEventListener('flow:open-edit-profile', onOpenEdit);
    return () => window.removeEventListener('flow:open-edit-profile', onOpenEdit);
  }, []);

  useEffect(() => {
    onDetailViewChange?.(
      Boolean(
        showRules ||
          showPrivacy ||
          showSql ||
          showShareApp ||
          showFriendsModal ||
          showDeleteConfirm ||
          showMyMoments ||
          showCreateModal
      )
    );
  }, [
    showRules,
    showPrivacy,
    showSql,
    showShareApp,
    showFriendsModal,
    showDeleteConfirm,
    showMyMoments,
    showCreateModal,
    onDetailViewChange,
  ]);

  const openFriendsModal = (mode: FriendsModalView) => {
    setFriendsModalMode(mode);
    setShowFriendsModal(true);
  };

  if (!profile) return null;

  const isAdmin = profile.role === 'admin';
  const displayName = getDisplayName(profile);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImage(file, true);
      const url = await uploadWithProgress(
        'letchat-media',
        `avatars/${profile.id}_${Date.now()}.jpg`,
        compressed
      );
      const { error } = await supabase
        .from('profiles')
        .update({ avatar_url: url })
        .eq('id', profile.id);
      if (error) throw new Error(error.message);
      await refreshProfile();
      showToast('Profile photo updated', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to upload photo', 'error');
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = fullName.trim() || displayName;
    const cleanAbout = about.trim();
    setSaving(true);
    try {
      const basePayload = {
        full_name: cleanName,
        name: cleanName,
        about: cleanAbout,
        bio: cleanAbout,
        status_text: cleanAbout,
      };
      let { error } = await supabase
        .from('profiles')
        .update({
          ...basePayload,
          display_name: cleanName,
        })
        .eq('id', profile.id);
      if (error && error.message?.toLowerCase().includes('display_name')) {
        const retry = await supabase
          .from('profiles')
          .update(basePayload)
          .eq('id', profile.id);
        error = retry.error;
      }
      if (error) throw new Error(error.message);
      await refreshProfile();
      setEditingProfile(false);
      showToast('Profile saved', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save profile', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteAccount();
      showToast('Account deleted', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete account', 'error');
      setDeleting(false);
    }
  };

  const openMyChronicles = async () => {
    setShowMyMoments(true);
    try {
      const [{ data }, counts] = await Promise.all([
        supabase
          .from('moments')
          .select('*')
          .eq('user_id', profile.id)
          .order('created_at', { ascending: false }),
        fetchAllCommentCounts(supabase),
      ]);
      if (data) {
        setMyMoments(data as MomentItem[]);
      }
      setCommentCounts(counts);
    } catch {
      // ignore load failure
    }
  };

  const inviteUrl = (() => {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    if (profile.username) {
      url.searchParams.set('add', profile.username);
    }
    return url.toString();
  })();

  const handleCopyAppLink = async () => {
    const ok = await copyToClipboard(inviteUrl);
    if (ok) {
      setCopiedAppLink(true);
      showToast('App invite link copied!', 'success');
      setTimeout(() => setCopiedAppLink(false), 2000);
    } else {
      inviteInputRef.current?.focus();
      inviteInputRef.current?.select();
      showToast('Link selected — press Ctrl+C to copy.', 'info');
    }
  };

  const isAccountVerified = isVerifiedAccount(profile);
  const profileBio = (profile.about || profile.bio || profile.status_text || '').trim();

  return (
    <div
      className={`h-full overflow-y-auto text-white ${
        theme === 'light' ? 'liquid-glass-backdrop-light' : 'liquid-glass-backdrop-dark'
      }`}
    >
      <div className="p-4 space-y-5 max-w-2xl mx-auto pb-8">
      {/* Simple My Profile Card: Photo + Name ✓ + @username + Bio */}
      <form
        onSubmit={saveProfile}
        className="liquid-glass-card p-5 space-y-4"
      >
        <div className="flex items-start gap-4">
          <label className="relative cursor-pointer shrink-0">
            <ProfileAvatar
              profile={profile}
              sizeClass="w-20 h-20 text-2xl"
              roundedClass="rounded-full"
              badgeSize={17}
              ringClass="letchat-avatar-emerald-ring"
            />
            <div className="absolute -bottom-0.5 -left-0.5 w-7 h-7 rounded-full bg-emerald-600 border-2 border-[#0A1118] flex items-center justify-center text-white shadow">
              <Camera size={13} />
            </div>
            <input type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />
          </label>
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="font-extrabold text-lg text-white liquid-glass-title flex items-center gap-1.5">
              <span className="truncate">{displayName}</span>
              <VerifiedNameBadge
                isVerified={isAccountVerified}
                username={profile.username}
                size={17}
              />
            </h2>
            {getUsernameHandle(profile) && (
              <p className="text-xs liquid-glass-accent font-semibold">
                {getUsernameHandle(profile)}
              </p>
            )}
            {profileBio && (
              <p className="text-xs text-zinc-300 leading-relaxed pt-0.5">{profileBio}</p>
            )}
            {isAdmin && (
              <p className="text-[11px] text-zinc-400">Admin</p>
            )}
          </div>
        </div>

        {/* Actions: Edit Profile + QR Code + Scan Friend QR */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setEditingProfile((v) => !v)}
            className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              editingProfile
                ? 'bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] border-transparent text-white'
                : 'border-white/15 bg-white/[0.06] hover:bg-white/[0.1] text-white'
            }`}
          >
            <Edit3 size={14} /> {editingProfile ? 'Close Edit' : 'Edit Profile'}
          </button>
          <button
            type="button"
            onClick={() => openFriendsModal('my-qr')}
            className="min-h-[40px] px-2.5 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-bold flex items-center justify-center gap-1.5 transition"
          >
            <QrCode size={15} className="text-[#00E5FF]" /> My QR
          </button>
          <button
            type="button"
            onClick={() => openFriendsModal('scan')}
            className="min-h-[40px] px-2.5 rounded-xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 text-[#00E5FF] hover:bg-[#7C3AED]/30 text-xs font-bold flex items-center justify-center gap-1.5 transition"
          >
            <ScanLine size={15} /> Scan QR
          </button>
        </div>

        {editingProfile && (
          <div className="space-y-3 text-sm pt-2 border-t border-white/10">
            <div>
              <label className="block text-xs font-bold text-zinc-400 mb-1">Full Name</label>
              <div className="flex items-center gap-2 px-3.5 min-h-[42px] rounded-xl border border-white/10 bg-white/[0.04] focus-within:border-[#00E5FF]">
                <input
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    syncFieldText('profile-fullname', e.target.value);
                  }}
                  placeholder="Your name"
                  className="w-full bg-transparent text-white outline-none text-sm"
                />
                <button
                  type="button"
                  onClick={() =>
                    openKeyboard({
                      id: 'profile-fullname',
                      label: 'Full Name',
                      placeholder: 'Your name',
                      text: fullName,
                      onChange: setFullName,
                    })
                  }
                  className="text-zinc-400 hover:text-[#00E5FF] shrink-0"
                  aria-label="Open FLOW Keyboard for Full Name"
                >
                  <Keyboard size={15} />
                </button>
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-zinc-400">Bio</label>
                <button
                  type="button"
                  onClick={() =>
                    openKeyboard({
                      id: 'profile-about',
                      label: 'Bio',
                      placeholder: 'Tell friends about yourself...',
                      text: about,
                      onChange: setAbout,
                    })
                  }
                  className="text-[11px] font-semibold text-[#00E5FF] flex items-center gap-1"
                >
                  <Keyboard size={13} /> FLOW Keyboard
                </button>
              </div>
              <textarea
                rows={2}
                value={about}
                onChange={(e) => {
                  setAbout(e.target.value);
                  syncFieldText('profile-about', e.target.value);
                }}
                placeholder="Tell friends about yourself..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-white/10 bg-white/[0.04] text-white outline-none focus:border-[#00E5FF]"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-bold text-sm flex items-center justify-center gap-1.5 shadow-lg shadow-[#7C3AED]/25 disabled:opacity-60"
            >
              <Check size={16} /> {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        )}
      </form>

      {/* Settings List */}
      <div className="liquid-glass-card divide-y divide-white/10 text-sm overflow-hidden">
        {/* Appearance Mode Switcher */}
        <div className="p-4 space-y-2.5">
          <div className="flex items-center gap-3">
            <Sparkles size={18} className="text-emerald-400" />
            <div>
              <p className="font-bold liquid-glass-title">Appearance Mode</p>
              <p className="text-[11px] text-zinc-400 liquid-glass-meta">
                Choose Glassy Dark, Light Glassy, Dark, Light, or System
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {(
              [
                { id: 'glassy_dark', label: 'Glassy Dark', Icon: Sparkles },
                { id: 'glassy_light', label: 'Light Glassy', Icon: Sun },
                { id: 'dark', label: 'Dark Mode', Icon: Moon },
                { id: 'light', label: 'Light Mode', Icon: Sun },
                { id: 'system', label: 'System', Icon: Monitor },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = themeMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setThemeMode(id)}
                  className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                    active
                      ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 border-white/25 text-white shadow-md shadow-emerald-500/25'
                      : 'border-white/15 bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1]'
                  }`}
                >
                  <Icon size={13} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={openMyChronicles}
          className="w-full p-4 min-h-[56px] flex items-center justify-between hover:bg-white/[0.04] text-left transition"
        >
          <div className="flex items-center gap-3">
            <Film size={18} className="text-[#7C3AED]" />
            <div>
              <p className="font-bold">My Chronicles &amp; Drafts</p>
              <p className="text-[11px] text-zinc-400">
                Manage your posted photos, videos, pins &amp; saved drafts
              </p>
            </div>
          </div>
          <span className="text-xs font-bold text-[#00E5FF] shrink-0">Open →</span>
        </button>

        {onOpenMoments && (
          <button
            type="button"
            onClick={onOpenMoments}
            className="w-full p-4 min-h-[56px] flex items-center justify-between hover:bg-white/[0.04] text-left transition"
          >
            <div className="flex items-center gap-3">
              <Film size={18} className="text-[#00E5FF]" />
              <div>
                <p className="font-bold">Chronicles &amp; Media</p>
                <p className="text-[11px] text-zinc-400">
                  Share photos, videos &amp; updates in Chronicles
                </p>
              </div>
            </div>
            <span className="text-xs font-bold text-[#00E5FF] shrink-0">Open Chronicles →</span>
          </button>
        )}
        {/* Friends Directory */}
        <button
          type="button"
          onClick={() => openFriendsModal('friends')}
          className="w-full p-4 flex items-center justify-between hover:bg-white/[0.04] text-left transition"
        >
          <div className="flex items-center gap-3">
            <Users size={18} className="text-[#00E5FF]" />
            <div>
              <p className="font-bold">Friends & Requests</p>
              <p className="text-[11px] text-zinc-400">
                Manage contacts, accept requests, or search by @username
              </p>
            </div>
          </div>
          <span className="text-xs font-bold text-[#00E5FF] shrink-0">Open →</span>
        </button>

        {/* Share App Invite Link */}
        <div className="p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <Share2 size={18} className="text-[#00E5FF] shrink-0" />
              <div className="min-w-0">
                <p className="font-bold">Share LetChat FLOW Invite</p>
                <p className="text-[11px] text-zinc-400">
                  Invite friends with your personal link or QR
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyAppLink}
                className="px-3 min-h-[38px] rounded-xl bg-[#7C3AED] text-white text-xs font-bold flex items-center gap-1.5 hover:opacity-90 whitespace-nowrap"
              >
                {copiedAppLink ? <Check size={14} /> : <Copy size={14} />}
                {copiedAppLink ? 'Copied!' : 'Copy Link'}
              </button>
              <button
                type="button"
                onClick={() => setShowShareApp(true)}
                className="px-3 min-h-[38px] rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-bold text-[#00E5FF] whitespace-nowrap"
              >
                QR / Share
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/40 border border-white/10">
            <input
              ref={inviteInputRef}
              type="text"
              readOnly
              value={inviteUrl}
              onClick={(e) => e.currentTarget.select()}
              aria-label="Friend invite link"
              className="text-[11px] font-mono bg-transparent flex-1 min-w-0 outline-none select-all text-zinc-300"
            />
          </div>
        </div>

        {/* Community Rules, Privacy Policy & Setup SQL */}
        <button
          type="button"
          onClick={() => setShowRules(true)}
          className="w-full p-4 min-h-[52px] flex items-center justify-between hover:bg-white/[0.04] text-left transition"
        >
          <div className="flex items-center gap-3">
            <BookOpen size={18} className="text-zinc-300" />
            <p className="font-bold">Community Rules</p>
          </div>
          <span className="text-xs text-zinc-400">View →</span>
        </button>

        <button
          type="button"
          onClick={() => setShowPrivacy(true)}
          className="w-full p-4 min-h-[52px] flex items-center justify-between hover:bg-white/[0.04] text-left transition"
        >
          <div className="flex items-center gap-3">
            <ShieldCheck size={18} className="text-[#00E5FF]" />
            <div>
              <p className="font-bold">Privacy Policy &amp; 18+ Safety</p>
              <p className="text-[11px] text-zinc-400">
                Data protection, content provenance &amp; adult safety standards
              </p>
            </div>
          </div>
          <span className="text-xs font-bold text-[#00E5FF] shrink-0">Read →</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSql(true)}
          className="w-full p-4 flex items-center justify-between hover:bg-white/[0.04] text-left transition"
        >
          <div className="flex items-center gap-3">
            <Database size={18} className="text-zinc-300" />
            <p className="font-bold">Database Setup SQL</p>
          </div>
          <span className="text-xs text-zinc-400">View →</span>
        </button>

        {isAdmin && (
          <button
            type="button"
            onClick={onOpenAdmin}
            className="w-full p-4 flex items-center justify-between hover:bg-white/[0.04] text-left text-[#00E5FF] transition"
          >
            <div className="flex items-center gap-3">
              <Shield size={18} />
              <p className="font-bold">Admin Moderation Dashboard</p>
            </div>
            <span className="text-xs font-bold">Open →</span>
          </button>
        )}
      </div>

      {/* Account Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={signOut}
          className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-white/[0.04] text-white font-bold text-sm flex items-center justify-center gap-2 hover:bg-white/[0.08] transition"
        >
          <LogOut size={16} /> Log Out
        </button>
        <button
          type="button"
          onClick={() => setShowDeleteConfirm(true)}
          className="w-full min-h-[46px] rounded-2xl border border-red-500/40 bg-red-500/10 text-red-400 font-bold text-sm flex items-center justify-center gap-2 hover:bg-red-500/20 transition"
        >
          <Trash2 size={16} /> Delete Account
        </button>
      </div>

      {/* Delete Account Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#12121A] border border-red-500/30 p-5 space-y-4 shadow-2xl text-white">
            <div className="flex items-center gap-3 text-red-400">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 flex items-center justify-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-extrabold text-base text-white">Delete Account?</h3>
                <p className="text-xs text-zinc-400">This action cannot be undone.</p>
              </div>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Your profile, messages, friends, chronicles, and call history will be permanently removed from LetChat FLOW.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                disabled={deleting}
                className="min-h-[42px] rounded-xl border border-white/15 bg-white/[0.04] text-xs font-bold hover:bg-white/[0.08]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteAccount}
                disabled={deleting}
                className="min-h-[42px] rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-60"
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      <RulesModal open={showRules} onClose={() => setShowRules(false)} />
      <PrivacyPolicyModal open={showPrivacy} onClose={() => setShowPrivacy(false)} />
      <SetupSqlModal open={showSql} onClose={() => setShowSql(false)} />
      <ShareAppModal open={showShareApp} onClose={() => setShowShareApp(false)} />
      <FriendsModal
        open={showFriendsModal}
        initialMode={friendsModalMode}
        onClose={() => setShowFriendsModal(false)}
        onAdded={() => showToast('Friend request updated!', 'success')}
      />
      {showMyMoments && (
        <MyMomentsView
          myMoments={myMoments}
          commentCounts={commentCounts}
          onBack={() => setShowMyMoments(false)}
          onOpenCreate={(draft) => {
            setEditingDraft(draft || null);
            setShowCreateModal(true);
          }}
          onDeleted={(id) => {
            setMyMoments((prev) => prev.filter((m) => m.id !== id));
            const cached = getCachedMoments();
            if (cached) {
              setCachedMoments(cached.filter((m) => m.id !== id));
            }
          }}
          onPinnedToggled={(id, nextPinned) => {
            setMyMoments((prev) =>
              prev.map((m) => (m.id === id ? { ...m, is_pinned: nextPinned } : m))
            );
            const cached = getCachedMoments();
            if (cached) {
              setCachedMoments(
                cached.map((m) => (m.id === id ? { ...m, is_pinned: nextPinned } : m))
              );
            }
          }}
        />
      )}
      {showCreateModal && (
        <CreateMomentModal
          initialDraft={editingDraft}
          onClose={() => {
            setShowCreateModal(false);
            setEditingDraft(null);
          }}
          onPublished={(newMoment) => {
            const hydrated: MomentItem = { ...newMoment, author: profile };
            setMyMoments((prev) => [hydrated, ...prev.filter((m) => m.id !== hydrated.id)]);
            const cached = getCachedMoments() || [];
            setCachedMoments([hydrated, ...cached.filter((m) => m.id !== hydrated.id)]);
          }}
          onDraftSaved={() => {
            openMyChronicles();
          }}
        />
      )}
      </div>
    </div>
  );
}
