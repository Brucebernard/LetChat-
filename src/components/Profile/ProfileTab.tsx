import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Accessibility,
  AlertTriangle,
  Bell,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Compass,
  Crown,
  Database,
  Download,
  Edit3,
  Film,
  Globe,
  HardDrive,
  HelpCircle,
  KeyRound,
  Keyboard,
  Laptop,
  Layers,
  ListChecks,
  Lock,
  LogOut,
  Mail,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Monitor,
  Moon,
  QrCode,
  ScanLine,
  Search,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Users,
} from 'lucide-react';
import {
  isBlockedSyntheticEmail,
  useAuth,
} from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useFlowKeyboard } from '../../context/KeyboardContext';
import { useToast } from '../../context/ToastContext';
import { supabase, uploadWithProgress } from '../../supabaseClient';
import { compressImage } from '../../utils/mediaUtils';
import {
  getCachedMoments,
  getDisplayName,
  getUsernameHandle,
  isVerifiedAccount,
  setCachedMoments,
} from '../../utils/appCache';
import { fetchAllCommentCounts } from '../../utils/momentCommentsService';
import { hasSecretVault } from '../../utils/secretVault';
import {
  getCachedUserSettings,
  loadUserSettings,
  saveUserSettingsPatch,
} from '../../utils/userSettingsService';
import { MomentDraft, MomentItem, UserSettings } from '../../types';
import { ProfileAvatar, VerifiedNameBadge } from '../Common/VerifiedBadge';
import RulesModal from '../Modals/RulesModal';
import PrivacyPolicyModal from '../Modals/PrivacyPolicyModal';
import SetupSqlModal from '../Modals/SetupSqlModal';
import ShareAppModal from '../Modals/ShareAppModal';
import FriendsModal, { FriendsModalView } from '../Friends/FriendsModal';
import MyMomentsView, { CreateMomentModal } from '../Moments/MyMomentsView';
import SettingsSubPages, { SettingsSectionId } from './SettingsSubPages';

interface ProfileTabProps {
  onOpenAdmin: () => void;
  onOpenMoments?: () => void;
  onOpenChats?: () => void;
  onOpenChatroom?: () => void;
  onDetailViewChange?: (isDetail: boolean) => void;
}

type AccentTone = 'emerald' | 'teal' | 'purple' | 'blue';

interface SettingsRowSpec {
  id: SettingsSectionId;
  label: string;
  subtitle: string;
  Icon: React.ComponentType<{ size?: number; className?: string }>;
  tone: AccentTone;
  badgeText?: string;
}

const TONE_CLASSES: Record<AccentTone, string> = {
  emerald:
    'bg-emerald-500/18 border-emerald-400/35 text-emerald-300 shadow-[0_4px_12px_-4px_rgba(16,185,129,0.35)]',
  teal: 'bg-[#00E5FF]/15 border-[#00E5FF]/35 text-[#00E5FF] shadow-[0_4px_12px_-4px_rgba(0,229,255,0.35)]',
  purple:
    'bg-[#7C3AED]/20 border-[#7C3AED]/45 text-purple-300 shadow-[0_4px_12px_-4px_rgba(124,58,237,0.35)]',
  blue: 'bg-[#1D9BF0]/18 border-[#1D9BF0]/40 text-[#38BDF8] shadow-[0_4px_12px_-4px_rgba(29,155,240,0.35)]',
};

export default function ProfileTab({
  onOpenAdmin,
  onOpenMoments,
  onOpenChats,
  onOpenChatroom,
  onDetailViewChange,
}: ProfileTabProps) {
  const { session, profile, refreshProfile, signOut, deleteAccount } = useAuth();
  const { theme, themeMode, setThemeMode } = useTheme();
  const { openKeyboard, syncFieldText } = useFlowKeyboard();
  const { showToast } = useToast();

  const userId = session?.user?.id || profile?.id || '';

  const [fullName, setFullName] = useState(profile?.full_name || profile?.name || '');
  const [about, setAbout] = useState(profile?.about || profile?.bio || 'On LetChat FLOW');
  const [saving, setSaving] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeSubPage, setActiveSubPage] = useState<SettingsSectionId | null>(null);
  const [userSettings, setUserSettings] = useState<UserSettings>(() =>
    getCachedUserSettings(userId, themeMode)
  );
  const [settingsSyncing, setSettingsSyncing] = useState(false);
  const [settingsTableMissing, setSettingsTableMissing] = useState(false);
  const hydratedThemeUserRef = useRef<string | null>(null);

  const [showRules, setShowRules] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showSql, setShowSql] = useState(false);
  const [showShareApp, setShowShareApp] = useState(false);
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

  // Load persisted Supabase user_settings when profile loads
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    loadUserSettings(supabase, userId, themeMode).then(({ settings, tableMissing }) => {
      if (cancelled) return;
      setUserSettings(settings);
      setSettingsTableMissing(tableMissing);
      if (hydratedThemeUserRef.current !== userId && settings.theme) {
        hydratedThemeUserRef.current = userId;
        setThemeMode(settings.theme);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    const onOpenEdit = () => setEditingProfile(true);
    window.addEventListener('flow:open-edit-profile', onOpenEdit);
    return () => window.removeEventListener('flow:open-edit-profile', onOpenEdit);
  }, []);

  useEffect(() => {
    onDetailViewChange?.(
      Boolean(
        activeSubPage ||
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
    activeSubPage,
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

  const handleUpdateSettings = async (patch: Partial<Omit<UserSettings, 'user_id'>>) => {
    setSettingsSyncing(true);
    const { settings: next, savedToDb, error } = await saveUserSettingsPatch(
      supabase,
      userSettings,
      patch
    );
    setUserSettings(next);
    if (!savedToDb && error?.toLowerCase().includes('user_settings')) {
      setSettingsTableMissing(true);
    }
    setSettingsSyncing(false);
  };

  const settingsGroups: SettingsRowSpec[][] = useMemo(
    () => [
      [
        {
          id: 'subscriptions',
          label: 'Subscriptions',
          subtitle:
            userSettings.extra.subscriptionTier === 'flow_free'
              ? 'LetChat FLOW Standard'
              : userSettings.extra.subscriptionTier === 'flow_plus'
                ? 'FLOW Plus Creator'
                : 'FLOW Pro Studio',
          Icon: Crown,
          tone: 'purple',
        },
        {
          id: 'linked-devices',
          label: 'Linked devices',
          subtitle: `${userSettings.extra.linkedDevices.length} active device${
            userSettings.extra.linkedDevices.length === 1 ? '' : 's'
          }`,
          Icon: Laptop,
          tone: 'teal',
        },
      ],
      [
        {
          id: 'account',
          label: 'Account',
          subtitle: 'Email, 4-digit Secret Vault, badge & security',
          Icon: KeyRound,
          tone: 'emerald',
        },
        {
          id: 'privacy',
          label: 'Privacy',
          subtitle: 'Last seen, profile photo, disappearing chats & lock',
          Icon: Lock,
          tone: 'teal',
        },
        {
          id: 'lists',
          label: 'Lists',
          subtitle: `${userSettings.extra.customLists.length} contact lists`,
          Icon: ListChecks,
          tone: 'emerald',
        },
        {
          id: 'chats',
          label: 'Chats',
          subtitle: 'Wallpaper, font size, media & cloud backup',
          Icon: MessageSquare,
          tone: 'emerald',
        },
        {
          id: 'appearance',
          label: 'Appearance',
          subtitle: 'Glassy Dark, Light Glassy, Dark, Light & System',
          Icon: Sparkles,
          tone: 'purple',
        },
        {
          id: 'broadcasts',
          label: 'Broadcasts',
          subtitle: `${userSettings.extra.broadcasts.length} saved broadcast notes`,
          Icon: Megaphone,
          tone: 'emerald',
        },
        {
          id: 'events',
          label: 'Events',
          subtitle: `${userSettings.extra.events.length} scheduled events`,
          Icon: Calendar,
          tone: 'teal',
        },
        {
          id: 'notifications',
          label: 'Notifications',
          subtitle: 'Messages, Chatroom, ringtones & Chronicles alerts',
          Icon: Bell,
          tone: 'emerald',
        },
        {
          id: 'storage',
          label: 'Storage and data',
          subtitle: 'Auto-download, HD media & cache cleanup',
          Icon: HardDrive,
          tone: 'teal',
        },
      ],
      [
        {
          id: 'parental',
          label: 'Parental controls',
          subtitle: '18+ age lock, Chronicles filter & DM safety',
          Icon: ShieldAlert,
          tone: 'emerald',
        },
        {
          id: 'accessibility',
          label: 'Accessibility',
          subtitle: 'High-contrast glass, reduced motion & captions',
          Icon: Accessibility,
          tone: 'teal',
        },
        {
          id: 'language',
          label: 'App language',
          subtitle: userSettings.language || 'English',
          Icon: Globe,
          tone: 'purple',
        },
      ],
      [
        {
          id: 'help',
          label: 'Help and feedback',
          subtitle: 'Rules, Privacy Policy, Setup SQL & support',
          Icon: HelpCircle,
          tone: 'emerald',
        },
        {
          id: 'invite',
          label: 'Invite a friend',
          subtitle: 'Share your personal LetChat FLOW link or QR',
          Icon: Share2,
          tone: 'teal',
        },
        {
          id: 'updates',
          label: 'App updates',
          subtitle: 'LetChat FLOW v3.2 · Up to date',
          Icon: Download,
          tone: 'emerald',
        },
        {
          id: 'accounts-center',
          label: 'Accounts Center',
          subtitle: 'Identity, Blue Badge, Secret Vault & connected hubs',
          Icon: Layers,
          tone: 'blue',
        },
      ],
    ],
    [userSettings]
  );

  if (!profile) return null;

  const isAdmin = profile.role === 'admin';
  const displayName = getDisplayName(profile);
  const isAccountVerified = isVerifiedAccount(profile);
  const profileBio = (profile.about || profile.bio || profile.status_text || '').trim();
  const realEmail =
    session?.user?.email && !isBlockedSyntheticEmail(session.user.email)
      ? session.user.email
      : profile.email && !isBlockedSyntheticEmail(profile.email)
        ? profile.email
        : '';
  const isEmailVerified =
    Boolean(realEmail) &&
    Boolean(session?.user?.email_confirmed_at || session?.user?.confirmed_at);
  const vaultConfigured = hasSecretVault(userId);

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

  const cleanSearch = searchQuery.trim().toLowerCase();
  const filteredGroups = cleanSearch
    ? [
        settingsGroups
          .flat()
          .filter(
            (row) =>
              row.label.toLowerCase().includes(cleanSearch) ||
              row.subtitle.toLowerCase().includes(cleanSearch)
          ),
      ].filter((g) => g.length > 0)
    : settingsGroups;

  return (
    <div
      className={`h-full overflow-y-auto text-white ${
        theme === 'light' ? 'liquid-glass-backdrop-light' : 'liquid-glass-backdrop-dark'
      }`}
    >
      <div className="p-4 space-y-4 max-w-2xl mx-auto pb-8">
        {/* Search Settings Pill */}
        <div className="letchat-input-pill px-4 min-h-[44px] flex items-center gap-2.5">
          <Search size={16} className="text-emerald-400 shrink-0" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search LetChat settings, Vault, Privacy..."
            className="w-full bg-transparent text-sm liquid-glass-input outline-none"
          />
        </div>

        {/* Supabase User Settings Table Setup Prompt (only if user_settings table missing) */}
        {settingsTableMissing && (
          <div className="liquid-glass-card p-3.5 flex items-center justify-between gap-3 border-amber-400/40">
            <div className="flex items-center gap-2.5 min-w-0">
              <Database size={18} className="text-amber-400 shrink-0" />
              <p className="text-xs text-amber-200 leading-snug">
                Run the updated <strong>Setup SQL</strong> in Supabase to sync Settings &amp; Email
                across devices.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSql(true)}
              className="px-3 min-h-[36px] rounded-xl bg-amber-500 text-black text-xs font-extrabold shrink-0"
            >
              Setup SQL
            </button>
          </div>
        )}

        {/* LetChat Profile Card: Purple-to-Blue Gradient Avatar + Name ✓ + @handle + Bio + Admin + Buttons */}
        <form onSubmit={saveProfile} className="liquid-glass-card p-5 space-y-4">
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
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleAvatarChange}
              />
            </label>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-extrabold text-lg text-white liquid-glass-title flex items-center gap-1.5">
                  <span className="truncate">{displayName}</span>
                  <VerifiedNameBadge
                    isVerified={isAccountVerified}
                    username={profile.username}
                    size={17}
                  />
                </h2>
                {isAdmin && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-500/20 border border-emerald-400/40 text-emerald-300">
                    Admin
                  </span>
                )}
              </div>

              {getUsernameHandle(profile) && (
                <p className="text-xs liquid-glass-accent font-semibold">
                  {getUsernameHandle(profile)}
                </p>
              )}

              {realEmail && (
                <p className="text-[11px] text-zinc-300 liquid-glass-preview flex items-center gap-1.5 break-all">
                  <Mail size={11} className="text-emerald-400 shrink-0" />
                  <span>{realEmail}</span>
                </p>
              )}

              {profileBio && (
                <p className="text-xs text-zinc-300 liquid-glass-preview leading-relaxed pt-0.5">
                  {profileBio}
                </p>
              )}
            </div>
          </div>

          {/* Profile Buttons: Edit Profile (white outline), My QR (teal), Scan QR (purple gradient) */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setEditingProfile((v) => !v)}
              className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                editingProfile
                  ? 'border-white bg-white/15 text-white'
                  : 'border-white/55 bg-white/[0.04] hover:bg-white/[0.1] text-white'
              }`}
            >
              <Edit3 size={14} /> {editingProfile ? 'Close Edit' : 'Edit Profile'}
            </button>

            <button
              type="button"
              onClick={() => openFriendsModal('my-qr')}
              className="min-h-[44px] px-2.5 rounded-xl border border-[#00E5FF]/50 bg-[#00E5FF]/15 hover:bg-[#00E5FF]/25 text-[#00E5FF] text-xs font-bold flex items-center justify-center gap-1.5 transition whitespace-nowrap"
            >
              <QrCode size={15} /> My QR
            </button>

            <button
              type="button"
              onClick={() => openFriendsModal('scan')}
              className="min-h-[44px] px-2.5 rounded-xl bg-gradient-to-r from-[#7C3AED] via-[#6D28D9] to-[#4F46E5] border border-purple-400/40 text-white hover:brightness-110 text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-[#7C3AED]/30 transition whitespace-nowrap"
            >
              <ScanLine size={15} /> Scan QR
            </button>
          </div>

          {editingProfile && (
            <div className="space-y-3 text-sm pt-3 border-t border-white/10">
              <div>
                <label className="block text-xs font-bold text-zinc-400 liquid-glass-meta mb-1">
                  Full Name
                </label>
                <div className="flex items-center gap-2 px-3.5 min-h-[44px] rounded-xl border border-white/15 bg-white/[0.04] focus-within:border-[#00E5FF]">
                  <input
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      syncFieldText('profile-fullname', e.target.value);
                    }}
                    placeholder="Your name"
                    className="w-full bg-transparent liquid-glass-input outline-none text-sm"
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
                  <label className="block text-xs font-bold text-zinc-400 liquid-glass-meta">
                    Bio
                  </label>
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
                  className="w-full px-3.5 py-2.5 rounded-xl border border-white/15 bg-white/[0.04] liquid-glass-input outline-none focus:border-[#00E5FF]"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#34D399] to-[#059669] text-white font-bold text-sm flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/25 disabled:opacity-60"
              >
                <Check size={16} /> {saving ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          )}
        </form>

        {/* Verify with Email Banner — LetChat Green Gradient */}
        <button
          type="button"
          onClick={() => setActiveSubPage('email-verify')}
          className="w-full rounded-[24px] p-4 bg-gradient-to-r from-emerald-600/90 via-emerald-500/85 to-teal-600/90 border border-emerald-300/45 shadow-[0_12px_28px_-8px_rgba(16,185,129,0.45)] hover:brightness-105 text-left flex items-center justify-between gap-3 transition"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/20 border border-white/35 flex items-center justify-center text-white shrink-0">
              <Mail size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-extrabold text-sm text-white">Verify with email</p>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-black/25 border border-white/30 text-white inline-flex items-center gap-1">
                  {isEmailVerified ? (
                    <>
                      <CheckCircle2 size={11} /> Email verified
                    </>
                  ) : (
                    'Verify now'
                  )}
                </span>
              </div>
              <p className="text-[11px] text-emerald-50/95 leading-snug mt-0.5">
                Use email to log in or recover your account
              </p>
              {realEmail && (
                <p className="text-[11px] font-semibold text-white/95 truncate mt-0.5">
                  {realEmail}
                </p>
              )}
            </div>
          </div>
          <ChevronRight size={18} className="text-white/90 shrink-0" />
        </button>

        {/* Secret 4-Digit Credentials Vault Quick Access */}
        <button
          type="button"
          onClick={() => setActiveSubPage('vault')}
          className="liquid-glass-card w-full p-4 flex items-center justify-between gap-3 text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl border bg-[#7C3AED]/20 border-[#7C3AED]/45 text-[#00E5FF] flex items-center justify-center shrink-0">
              <KeyRound size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-white liquid-glass-title flex items-center gap-2">
                <span>Secret Credentials Vault</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/20 border border-emerald-400/35 text-emerald-300">
                  {vaultConfigured ? '4-Digit PIN Set' : 'Set 4-Digit PIN'}
                </span>
              </p>
              <p className="text-[11px] text-zinc-400 liquid-glass-meta truncate mt-0.5">
                Encrypted storage for your login username, email &amp; password
              </p>
            </div>
          </div>
          <ChevronRight size={18} className="text-emerald-400 shrink-0" />
        </button>

        {/* LetChat Appearance Mode Cards */}
        <div className="liquid-glass-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Sparkles size={17} className="text-emerald-400" />
              <div>
                <p className="font-bold text-sm liquid-glass-title">Appearance Mode</p>
                <p className="text-[11px] text-zinc-400 liquid-glass-meta">
                  Glassy Dark, Light Glassy, Dark Mode, Light Mode, or System
                </p>
              </div>
            </div>
            {settingsSyncing && (
              <span className="text-[10px] font-bold text-emerald-400">Syncing...</span>
            )}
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
                  onClick={() => {
                    setThemeMode(id);
                    handleUpdateSettings({ theme: id });
                  }}
                  className={`min-h-[42px] px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                    active
                      ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 border-white/30 text-white shadow-md shadow-emerald-500/30'
                      : 'border-white/15 bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1]'
                  }`}
                >
                  <Icon size={14} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Clean Grouped Settings List (18 Sections in LetChat Rounded Glass Cards) */}
        {filteredGroups.map((group, gIdx) => (
          <div
            key={`group-${gIdx}`}
            className="liquid-glass-card divide-y divide-white/10 overflow-hidden"
          >
            {group.map((row) => {
              const Icon = row.Icon;
              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => setActiveSubPage(row.id)}
                  className="w-full min-h-[58px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.04] text-left transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${TONE_CLASSES[row.tone]}`}
                    >
                      <Icon size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white liquid-glass-title truncate">
                        {row.label}
                      </p>
                      <p className="text-[11px] text-zinc-400 liquid-glass-meta truncate">
                        {row.subtitle}
                      </p>
                    </div>
                  </div>
                  <ChevronRight size={17} className="text-emerald-400/80 shrink-0" />
                </button>
              );
            })}
          </div>
        ))}

        {/* Quick LetChat Hubs: Chronicles, Friends, Admin Verification Controls */}
        <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
          <button
            type="button"
            onClick={openMyChronicles}
            className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.04] text-left transition"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${TONE_CLASSES.purple}`}>
                <Film size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white liquid-glass-title">
                  My Chronicles &amp; Drafts
                </p>
                <p className="text-[11px] text-zinc-400 liquid-glass-meta truncate">
                  Manage your posted photos, videos, pins &amp; saved drafts
                </p>
              </div>
            </div>
            <ChevronRight size={17} className="text-[#00E5FF] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => openFriendsModal('friends')}
            className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.04] text-left transition"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${TONE_CLASSES.teal}`}>
                <Users size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white liquid-glass-title">
                  Friends &amp; Requests
                </p>
                <p className="text-[11px] text-zinc-400 liquid-glass-meta truncate">
                  Manage contacts, accept requests, or search by @username
                </p>
              </div>
            </div>
            <ChevronRight size={17} className="text-[#00E5FF] shrink-0" />
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.04] text-left transition"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${TONE_CLASSES.blue}`}>
                  <Shield size={18} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#38BDF8]">
                    Admin Moderation Dashboard
                  </p>
                  <p className="text-[11px] text-zinc-400 liquid-glass-meta truncate">
                    Grant blue verification badges &amp; review reports
                  </p>
                </div>
              </div>
              <ChevronRight size={17} className="text-[#38BDF8] shrink-0" />
            </button>
          )}
        </div>

        {/* Bottom "Also from LetChat" Section */}
        <div className="liquid-glass-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold uppercase tracking-wider text-zinc-400 liquid-glass-meta">
              Also from LetChat
            </p>
            <span className="text-[10px] font-bold text-emerald-400">FLOW Suite</span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={onOpenChats}
              className="p-3 rounded-2xl border border-emerald-400/30 bg-emerald-500/12 hover:bg-emerald-500/20 flex flex-col items-center justify-center gap-1.5 min-h-[76px] transition"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#34D399] to-[#059669] flex items-center justify-center text-white shadow">
                <MessageCircle size={18} />
              </div>
              <span className="text-xs font-extrabold text-white liquid-glass-title">
                LetChat
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenMoments}
              className="p-3 rounded-2xl border border-[#00E5FF]/35 bg-[#00E5FF]/12 hover:bg-[#00E5FF]/20 flex flex-col items-center justify-center gap-1.5 min-h-[76px] transition"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#06B6D4] to-[#2563EB] flex items-center justify-center text-white shadow">
                <Compass size={18} />
              </div>
              <span className="text-xs font-extrabold text-white liquid-glass-title">
                Chronicles
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenChatroom}
              className="p-3 rounded-2xl border border-[#7C3AED]/40 bg-[#7C3AED]/15 hover:bg-[#7C3AED]/25 flex flex-col items-center justify-center gap-1.5 min-h-[76px] transition"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#7C3AED] to-[#4F46E5] flex items-center justify-center text-white shadow">
                <Users size={18} />
              </div>
              <span className="text-xs font-extrabold text-white liquid-glass-title">
                Chatroom
              </span>
            </button>
          </div>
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
      </div>

      {/* Opened Settings Sub-Page */}
      {activeSubPage && (
        <SettingsSubPages
          section={activeSubPage}
          settings={userSettings}
          syncing={settingsSyncing}
          onUpdateSettings={handleUpdateSettings}
          onNavigateSection={(sec) => setActiveSubPage(sec)}
          onBack={() => setActiveSubPage(null)}
          onOpenFriends={() => openFriendsModal('friends')}
          onOpenShareApp={() => setShowShareApp(true)}
          onOpenRules={() => setShowRules(true)}
          onOpenPrivacyPolicy={() => setShowPrivacy(true)}
          onOpenSetupSql={() => setShowSql(true)}
          onOpenAdmin={isAdmin ? onOpenAdmin : undefined}
          onDeleteAccountRequest={() => setShowDeleteConfirm(true)}
          onLogOut={signOut}
        />
      )}

      {/* Delete Account Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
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
              Your profile, messages, friends, chronicles, and call history will be permanently
              removed from LetChat FLOW.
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
  );
}
