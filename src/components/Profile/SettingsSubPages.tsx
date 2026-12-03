import React, { useEffect, useState } from 'react';
import {
  Accessibility,
  AlertTriangle,
  ArrowLeft,
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Database,
  Download,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  HelpCircle,
  KeyRound,
  Laptop,
  Layers,
  ListChecks,
  Lock,
  LogOut,
  Mail,
  Megaphone,
  MessageSquare,
  Monitor,
  Moon,
  Plus,
  QrCode,
  RefreshCw,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  APP_PUBLIC_ORIGIN,
  isBlockedSyntheticEmail,
  isValidEmailAddress,
  useAuth,
} from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { copyToClipboard } from '../../utils/mediaUtils';
import {
  clearSecretVault,
  hasSecretVault,
  isValidFourDigitCode,
  saveSecretVault,
  unlockSecretVault,
  VaultCredentials,
} from '../../utils/secretVault';
import { getDisplayName, getUsernameHandle, isVerifiedAccount } from '../../utils/appCache';
import {
  AppThemeMode,
  PrivacyAudience,
  UserSettings,
} from '../../types';
import { ProfileAvatar, VerifiedNameBadge } from '../Common/VerifiedBadge';

export type SettingsSectionId =
  | 'email-verify'
  | 'vault'
  | 'subscriptions'
  | 'linked-devices'
  | 'account'
  | 'privacy'
  | 'lists'
  | 'chats'
  | 'appearance'
  | 'broadcasts'
  | 'events'
  | 'notifications'
  | 'storage'
  | 'parental'
  | 'accessibility'
  | 'language'
  | 'help'
  | 'invite'
  | 'updates'
  | 'accounts-center';

export interface SettingsSubPageMeta {
  title: string;
  subtitle: string;
}

export const SETTINGS_SECTION_META: Record<SettingsSectionId, SettingsSubPageMeta> = {
  'email-verify': {
    title: 'Verify with Email',
    subtitle: 'Use your real email to log in or recover your account',
  },
  vault: {
    title: 'Secret Credentials Vault',
    subtitle: '4-digit PIN protected storage for login username & password',
  },
  subscriptions: {
    title: 'Subscriptions',
    subtitle: 'LetChat FLOW membership, perks & creator upgrades',
  },
  'linked-devices': {
    title: 'Linked Devices',
    subtitle: 'Active sessions, desktop companions & device security',
  },
  account: {
    title: 'Account',
    subtitle: 'Email, 4-digit Secret Vault, verification & account controls',
  },
  privacy: {
    title: 'Privacy',
    subtitle: 'Last seen, profile photo, disappearing messages & app lock',
  },
  lists: {
    title: 'Lists',
    subtitle: 'Organize favorites, close friends & contact circles',
  },
  chats: {
    title: 'Chats',
    subtitle: 'Theme wallpaper, font size, media visibility & chat backup',
  },
  appearance: {
    title: 'Appearance',
    subtitle: 'Glassy Dark, Light Glassy, Dark Mode, Light Mode & System',
  },
  broadcasts: {
    title: 'Broadcasts',
    subtitle: 'Send announcements to multiple friends in one tap',
  },
  events: {
    title: 'Events',
    subtitle: 'Community hangouts, group calls & scheduled reminders',
  },
  notifications: {
    title: 'Notifications',
    subtitle: 'Messages, Chatroom alerts, ringtones, Chronicles & previews',
  },
  storage: {
    title: 'Storage and Data',
    subtitle: 'Auto-download rules, upload quality & local cache cleanup',
  },
  parental: {
    title: 'Parental Controls',
    subtitle: '18+ verification lock, content filters & DMs safety',
  },
  accessibility: {
    title: 'Accessibility',
    subtitle: 'High-contrast glass, reduced motion, captions & text scaling',
  },
  language: {
    title: 'App Language',
    subtitle: 'Preferred language for LetChat FLOW interface',
  },
  help: {
    title: 'Help and Feedback',
    subtitle: 'Community rules, privacy policy, database setup & support',
  },
  invite: {
    title: 'Invite a Friend',
    subtitle: 'Share your personal LetChat FLOW link or QR code',
  },
  updates: {
    title: 'App Updates',
    subtitle: 'LetChat FLOW release channel & automatic update checks',
  },
  'accounts-center': {
    title: 'Accounts Center',
    subtitle: 'Connected identity, verification badge & cross-app controls',
  },
};

const RESEND_COOLDOWN_SECONDS = 60;
const VAULT_MAX_ATTEMPTS = 5;
const VAULT_LOCKOUT_SECONDS = 30;

interface SettingsSubPageProps {
  section: SettingsSectionId;
  settings: UserSettings;
  syncing?: boolean;
  onUpdateSettings: (patch: Partial<Omit<UserSettings, 'user_id'>>) => Promise<void>;
  onNavigateSection: (section: SettingsSectionId) => void;
  onBack: () => void;
  onOpenFriends?: () => void;
  onOpenShareApp?: () => void;
  onOpenRules?: () => void;
  onOpenPrivacyPolicy?: () => void;
  onOpenSetupSql?: () => void;
  onOpenAdmin?: () => void;
  onDeleteAccountRequest?: () => void;
  onLogOut?: () => void;
}

function GlassToggleRow({
  label,
  description,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="w-full min-h-[54px] py-3 px-4 flex items-center justify-between gap-3 text-left hover:bg-white/[0.04] transition disabled:opacity-60"
    >
      <div className="min-w-0 pr-2">
        <p className="text-sm font-bold text-white liquid-glass-title">{label}</p>
        {description && (
          <p className="text-[11px] text-zinc-400 liquid-glass-meta leading-snug mt-0.5">
            {description}
          </p>
        )}
      </div>
      <span
        role="switch"
        aria-checked={checked}
        className={`w-12 h-7 rounded-full p-0.5 transition shrink-0 flex items-center ${
          checked
            ? 'bg-gradient-to-r from-[#34D399] to-[#059669] shadow-[0_0_12px_rgba(16,185,129,0.5)] justify-end'
            : 'bg-white/15 border border-white/15 justify-start'
        }`}
      >
        <span className="w-6 h-6 rounded-full bg-white shadow-md block" />
      </span>
    </button>
  );
}

function AudienceSelector({
  label,
  value,
  onChange,
}: {
  label: string;
  value: PrivacyAudience;
  onChange: (next: PrivacyAudience) => void;
}) {
  const options: { id: PrivacyAudience; label: string }[] = [
    { id: 'everyone', label: 'Everyone' },
    { id: 'friends', label: 'Friends' },
    { id: 'nobody', label: 'Nobody' },
  ];
  return (
    <div className="p-4 space-y-2.5">
      <p className="text-sm font-bold text-white liquid-glass-title">{label}</p>
      <div className="grid grid-cols-3 gap-2">
        {options.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`min-h-[40px] rounded-xl border text-xs font-bold transition whitespace-nowrap ${
                active
                  ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 border-white/25 text-white shadow-md shadow-emerald-500/25'
                  : 'border-white/15 bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function SettingsSubPages({
  section,
  settings,
  syncing = false,
  onUpdateSettings,
  onNavigateSection,
  onBack,
  onOpenFriends,
  onOpenShareApp,
  onOpenRules,
  onOpenPrivacyPolicy,
  onOpenSetupSql,
  onOpenAdmin,
  onDeleteAccountRequest,
  onLogOut,
}: SettingsSubPageProps) {
  const {
    session,
    profile,
    changeAccountEmail,
    resendVerificationForCurrentUser,
    refreshProfile,
  } = useAuth();
  const { theme, themeMode, setThemeMode } = useTheme();
  const { showToast } = useToast();

  const userId = session?.user?.id || profile?.id || '';
  const currentEmail = session?.user?.email || profile?.email || '';
  const pendingEmailFromAuth = session?.user?.new_email || '';
  const isConfirmed = Boolean(
    session?.user?.email_confirmed_at || session?.user?.confirmed_at
  );
  const isLegacyFakeEmail = isBlockedSyntheticEmail(currentEmail);
  const displayHandle = profile ? getUsernameHandle(profile) : '';
  const isVerified = isVerifiedAccount(profile);
  const isAdmin = profile?.role === 'admin';

  // Email verification state
  const [newEmail, setNewEmail] = useState('');
  const [pendingTargetEmail, setPendingTargetEmail] = useState(pendingEmailFromAuth || '');
  const [savingEmail, setSavingEmail] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Secret 4-digit PIN vault state
  const [vaultExists, setVaultExists] = useState(() => hasSecretVault(userId));
  const [unlockedCreds, setUnlockedCreds] = useState<VaultCredentials | null>(null);
  const [activePinInMemory, setActivePinInMemory] = useState('');
  const [unlockPinInput, setUnlockPinInput] = useState('');
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultError, setVaultError] = useState('');
  const [vaultSuccess, setVaultSuccess] = useState('');
  const [confirmResetVault, setConfirmResetVault] = useState(false);
  const [createPin, setCreatePin] = useState('');
  const [confirmCreatePin, setConfirmCreatePin] = useState('');
  const [vaultUsernameInput, setVaultUsernameInput] = useState(displayHandle || '');
  const [vaultEmailInput, setVaultEmailInput] = useState(
    !isLegacyFakeEmail ? currentEmail : ''
  );
  const [vaultPasswordInput, setVaultPasswordInput] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);
  const [revealSavedPassword, setRevealSavedPassword] = useState(false);
  const [editingVaultCreds, setEditingVaultCreds] = useState(false);
  const [changingPin, setChangingPin] = useState(false);
  const [nextPinInput, setNextPinInput] = useState('');
  const [confirmNextPinInput, setConfirmNextPinInput] = useState('');

  // Dynamic creation inputs for Lists / Broadcasts / Events / Feedback / Linked Devices
  const [newListName, setNewListName] = useState('');
  const [newListDesc, setNewListDesc] = useState('');
  const [newBroadcastTitle, setNewBroadcastTitle] = useState('');
  const [newBroadcastMsg, setNewBroadcastMsg] = useState('');
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventLocation, setNewEventLocation] = useState('LetChat Chatroom');
  const [newEventDate, setNewEventDate] = useState('');
  const [feedbackText, setFeedbackText] = useState('');
  const [backingUp, setBackingUp] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  useEffect(() => {
    setVaultExists(hasSecretVault(userId));
    setVaultUsernameInput(displayHandle || '');
    setVaultEmailInput(!isLegacyFakeEmail ? currentEmail : '');
    setPendingTargetEmail(pendingEmailFromAuth || '');
    if (isLegacyFakeEmail && currentEmail.toLowerCase() === 'brucebernard635@letchat.app') {
      setNewEmail('brucebernard635@gmail.com');
    }
  }, [userId, displayHandle, currentEmail, isLegacyFakeEmail, pendingEmailFromAuth]);

  // Clear unlocked secret vault from memory when leaving vault/account sections
  useEffect(() => {
    if (section !== 'vault' && section !== 'account') {
      setUnlockedCreds(null);
      setActivePinInMemory('');
      setRevealSavedPassword(false);
      setVaultPasswordInput('');
    }
  }, [section]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => setCooldown((p) => (p > 0 ? p - 1 : 0)), 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const id = window.setInterval(() => setLockoutSeconds((p) => (p > 0 ? p - 1 : 0)), 1000);
    return () => window.clearInterval(id);
  }, [lockoutSeconds]);

  const sanitizeFourDigits = (value: string) => value.replace(/\D/g, '').slice(0, 4);

  const handleChangeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setStatusMessage('');
    const clean = newEmail.trim().toLowerCase();
    if (!isValidEmailAddress(clean)) {
      setErrorMessage('Please enter a valid email address (e.g. name@gmail.com).');
      return;
    }
    if (isBlockedSyntheticEmail(clean)) {
      setErrorMessage(
        'Please enter a real email address (Gmail, Yahoo, iCloud, etc.). Fake @letchat.app emails are not allowed.'
      );
      return;
    }
    setSavingEmail(true);
    try {
      const result = await changeAccountEmail(clean);
      if (result.migratedDirectly) {
        await refreshProfile();
        setNewEmail('');
        setPendingTargetEmail('');
        setStatusMessage(
          `Your account email is now updated and confirmed as ${result.pendingEmail}.`
        );
        showToast('Email updated and confirmed!', 'success');
      } else {
        setPendingTargetEmail(result.pendingEmail);
        setCooldown(RESEND_COOLDOWN_SECONDS);
        setNewEmail('');
        setStatusMessage(
          `Verification link sent to ${result.pendingEmail}. Open your inbox and tap Confirm.`
        );
        showToast('Verification link sent to your new email!', 'success');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to change email.');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleResendVerification = async () => {
    if (resending || cooldown > 0) return;
    setErrorMessage('');
    setStatusMessage('');
    const target = (pendingTargetEmail || pendingEmailFromAuth || currentEmail)
      .trim()
      .toLowerCase();
    if (!target || isBlockedSyntheticEmail(target)) {
      setErrorMessage('Enter a real email address first before sending a verification email.');
      return;
    }
    setResending(true);
    try {
      await resendVerificationForCurrentUser(target);
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setStatusMessage(`Verification email sent to ${target}. Check your inbox and spam folder.`);
      showToast('Verification email sent!', 'success');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to resend verification email.'
      );
    } finally {
      setResending(false);
    }
  };

  const handleSetupVault = async (e: React.FormEvent) => {
    e.preventDefault();
    setVaultError('');
    setVaultSuccess('');
    if (!isValidFourDigitCode(createPin)) {
      setVaultError('Your secret code must be exactly 4 numbers.');
      return;
    }
    if (createPin !== confirmCreatePin) {
      setVaultError('The two 4-digit codes do not match.');
      return;
    }
    if (!vaultUsernameInput.trim() && !vaultEmailInput.trim()) {
      setVaultError('Enter your username or login email to store.');
      return;
    }
    if (!vaultPasswordInput.trim()) {
      setVaultError('Enter the login password you want to lock in your Secret Vault.');
      return;
    }
    setVaultBusy(true);
    try {
      const saved = await saveSecretVault(userId, createPin, {
        username: vaultUsernameInput.trim(),
        email: vaultEmailInput.trim(),
        password: vaultPasswordInput,
      });
      setVaultExists(true);
      setUnlockedCreds(saved);
      setActivePinInMemory(createPin);
      setCreatePin('');
      setConfirmCreatePin('');
      setVaultPasswordInput('');
      setRevealSavedPassword(false);
      setVaultSuccess('Encrypted Secret Vault created and unlocked.');
      showToast('Secret Vault locked with your 4-digit code!', 'success');
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'Unable to create Secret Vault.');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleUnlockVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockoutSeconds > 0 || vaultBusy) return;
    setVaultError('');
    setVaultSuccess('');
    if (!isValidFourDigitCode(unlockPinInput)) {
      setVaultError('Enter your 4-digit numeric code.');
      return;
    }
    setVaultBusy(true);
    try {
      const creds = await unlockSecretVault(userId, unlockPinInput);
      setUnlockedCreds(creds);
      setActivePinInMemory(unlockPinInput);
      setUnlockPinInput('');
      setFailedAttempts(0);
      setVaultUsernameInput(creds.username);
      setVaultEmailInput(creds.email);
      setVaultPasswordInput(creds.password);
      setRevealSavedPassword(false);
      setVaultSuccess('Vault unlocked.');
    } catch {
      const nextFails = failedAttempts + 1;
      setFailedAttempts(nextFails);
      setUnlockPinInput('');
      if (nextFails >= VAULT_MAX_ATTEMPTS) {
        setFailedAttempts(0);
        setLockoutSeconds(VAULT_LOCKOUT_SECONDS);
        setVaultError(
          `Too many incorrect attempts. Try again in ${VAULT_LOCKOUT_SECONDS} seconds.`
        );
      } else {
        setVaultError(
          `Incorrect 4-digit code (${VAULT_MAX_ATTEMPTS - nextFails} attempts remaining).`
        );
      }
    } finally {
      setVaultBusy(false);
    }
  };

  const handleSaveEditedVaultCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    setVaultError('');
    setVaultSuccess('');
    if (!isValidFourDigitCode(activePinInMemory)) {
      setVaultError('Unlock your vault first to update saved credentials.');
      return;
    }
    if (!vaultPasswordInput.trim()) {
      setVaultError('Password cannot be empty.');
      return;
    }
    setVaultBusy(true);
    try {
      const updated = await saveSecretVault(userId, activePinInMemory, {
        username: vaultUsernameInput.trim(),
        email: vaultEmailInput.trim(),
        password: vaultPasswordInput,
      });
      setUnlockedCreds(updated);
      setEditingVaultCreds(false);
      setVaultSuccess('Saved login credentials updated and re-encrypted.');
      showToast('Secret Vault updated!', 'success');
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'Failed to update Secret Vault.');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleChangeVaultPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setVaultError('');
    setVaultSuccess('');
    if (!unlockedCreds) return;
    if (!isValidFourDigitCode(nextPinInput)) {
      setVaultError('New code must be exactly 4 numbers.');
      return;
    }
    if (nextPinInput !== confirmNextPinInput) {
      setVaultError('New 4-digit codes do not match.');
      return;
    }
    setVaultBusy(true);
    try {
      const updated = await saveSecretVault(userId, nextPinInput, {
        username: unlockedCreds.username,
        email: unlockedCreds.email,
        password: unlockedCreds.password,
      });
      setUnlockedCreds(updated);
      setActivePinInMemory(nextPinInput);
      setNextPinInput('');
      setConfirmNextPinInput('');
      setChangingPin(false);
      setVaultSuccess('4-digit code changed successfully.');
      showToast('4-digit code updated!', 'success');
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'Failed to change 4-digit code.');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleLockVaultNow = () => {
    setUnlockedCreds(null);
    setActivePinInMemory('');
    setRevealSavedPassword(false);
    setEditingVaultCreds(false);
    setChangingPin(false);
    setVaultPasswordInput('');
    setVaultSuccess('');
    setVaultError('');
  };

  const handleResetVault = () => {
    clearSecretVault(userId);
    setVaultExists(false);
    handleLockVaultNow();
    setConfirmResetVault(false);
    setVaultUsernameInput(displayHandle || '');
    setVaultEmailInput(!isLegacyFakeEmail ? currentEmail : '');
    setVaultSuccess('Vault cleared. You can set a new 4-digit code below.');
  };

  const handleCopy = async (label: string, value: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      showToast(`${label} copied!`, 'success');
    } else {
      showToast('Clipboard unavailable in this browser.', 'error');
    }
  };

  const inviteUrl = (() => {
    const url = new URL(APP_PUBLIC_ORIGIN);
    if (profile?.username) {
      url.searchParams.set('add', profile.username);
    }
    return url.toString();
  })();

  const renderEmailVerificationCard = () => (
    <div className="liquid-glass-card p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500/25 to-teal-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
            <Mail size={20} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 liquid-glass-meta">
              Recovery &amp; Login Email
            </p>
            <p className="text-sm font-extrabold text-white liquid-glass-title break-all mt-0.5">
              {currentEmail || 'No email attached'}
            </p>
          </div>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-[11px] font-extrabold shrink-0 inline-flex items-center gap-1.5 ${
            isConfirmed && !isLegacyFakeEmail
              ? 'liquid-glass-badge-green'
              : 'bg-amber-500/20 border border-amber-400/40 text-amber-300'
          }`}
        >
          {isConfirmed && !isLegacyFakeEmail ? (
            <>
              <CheckCircle2 size={12} /> Email verified
            </>
          ) : (
            <>
              <AlertTriangle size={12} /> Verify email
            </>
          )}
        </span>
      </div>

      {isLegacyFakeEmail && (
        <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-amber-200 text-xs leading-relaxed">
          Your account still uses a placeholder <strong>@letchat.app</strong> address. Update it
          to your real email below so 6-digit verification codes and recovery work properly.
        </div>
      )}

      {(pendingTargetEmail || pendingEmailFromAuth) && (
        <div className="p-3 rounded-2xl bg-emerald-500/12 border border-emerald-400/35 text-emerald-200 text-xs leading-relaxed">
          Pending verification for{' '}
          <strong className="text-white">{pendingTargetEmail || pendingEmailFromAuth}</strong>. Enter
          your 6-digit verification code sent to that inbox.
        </div>
      )}

      <form onSubmit={handleChangeEmail} className="space-y-3 pt-2 border-t border-white/10">
        <div>
          <label className="block text-xs font-bold text-zinc-300 liquid-glass-preview mb-1.5">
            Update Email Address
          </label>
          <input
            type="email"
            required
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="you@gmail.com"
            className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm liquid-glass-input outline-none focus:border-emerald-400"
          />
          <p className="text-[11px] text-zinc-400 liquid-glass-meta mt-1">
            Use a real Gmail, Yahoo, or iCloud address for 6-digit verification codes and recovery.
          </p>
        </div>

        {errorMessage && (
          <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
            {errorMessage}
          </div>
        )}
        {statusMessage && (
          <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-xs font-medium">
            {statusMessage}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="submit"
            disabled={savingEmail || !newEmail.trim()}
            className="min-h-[44px] px-4 rounded-2xl bg-gradient-to-r from-[#34D399] via-[#10B981] to-[#059669] text-white text-xs font-extrabold shadow-[0_8px_20px_-6px_rgba(16,185,129,0.5)] hover:brightness-110 disabled:opacity-50 transition"
          >
            {savingEmail ? 'Updating...' : 'Save Real Email'}
          </button>
          <button
            type="button"
            onClick={handleResendVerification}
            disabled={resending || cooldown > 0}
            className="min-h-[44px] px-4 rounded-2xl border border-emerald-400/35 bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-200 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
          >
            <RefreshCw size={14} className={resending ? 'animate-spin' : ''} />
            {resending
              ? 'Sending...'
              : cooldown > 0
                ? `Resend (${cooldown}s)`
                : 'Resend Verification'}
          </button>
        </div>
      </form>
    </div>
  );

  const renderSecretVaultCard = () => (
    <div className="liquid-glass-card p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#7C3AED]/25 to-[#00E5FF]/20 border border-[#00E5FF]/35 flex items-center justify-center text-[#00E5FF] shrink-0">
            {unlockedCreds ? <Unlock size={20} /> : <Lock size={20} />}
          </div>
          <div className="min-w-0">
            <p className="font-extrabold text-sm text-white liquid-glass-title">
              Secret Credentials Vault
            </p>
            <p className="text-[11px] text-zinc-400 liquid-glass-meta leading-snug">
              AES-GCM encrypted vault for your login username, email &amp; password, unlocked only
              with your personal 4-digit code.
            </p>
          </div>
        </div>
        {unlockedCreds && (
          <button
            type="button"
            onClick={handleLockVaultNow}
            className="px-3 min-h-[36px] rounded-xl border border-emerald-400/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-[11px] font-bold flex items-center gap-1 shrink-0 transition"
          >
            <Lock size={12} /> Lock Now
          </button>
        )}
      </div>

      {vaultError && (
        <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
          {vaultError}
        </div>
      )}
      {vaultSuccess && (
        <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-xs font-medium">
          {vaultSuccess}
        </div>
      )}

      {!vaultExists ? (
        <form onSubmit={handleSetupVault} className="space-y-3 pt-2 border-t border-white/10">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-zinc-300 liquid-glass-preview mb-1">
                Create 4-Digit Code
              </label>
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                required
                value={createPin}
                onChange={(e) => setCreatePin(sanitizeFourDigits(e.target.value))}
                placeholder="••••"
                className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-center tracking-[0.5em] text-base font-extrabold liquid-glass-input outline-none focus:border-emerald-400"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-300 liquid-glass-preview mb-1">
                Confirm 4-Digit Code
              </label>
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                required
                value={confirmCreatePin}
                onChange={(e) => setConfirmCreatePin(sanitizeFourDigits(e.target.value))}
                placeholder="••••"
                className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-center tracking-[0.5em] text-base font-extrabold liquid-glass-input outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-zinc-300 liquid-glass-preview mb-1">
                Username
              </label>
              <input
                type="text"
                value={vaultUsernameInput}
                onChange={(e) => setVaultUsernameInput(e.target.value)}
                placeholder="@brucebernard635"
                className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-xs liquid-glass-input outline-none focus:border-emerald-400"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-300 liquid-glass-preview mb-1">
                Login Email
              </label>
              <input
                type="email"
                value={vaultEmailInput}
                onChange={(e) => setVaultEmailInput(e.target.value)}
                placeholder="brucebernard635@gmail.com"
                className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-xs liquid-glass-input outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-300 liquid-glass-preview mb-1">
              Login Password
            </label>
            <div className="relative">
              <input
                type={showSetupPassword ? 'text' : 'password'}
                required
                value={vaultPasswordInput}
                onChange={(e) => setVaultPasswordInput(e.target.value)}
                placeholder="Enter password to encrypt & store"
                className="w-full pl-3.5 pr-11 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm liquid-glass-input outline-none focus:border-emerald-400"
              />
              <button
                type="button"
                onClick={() => setShowSetupPassword((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-zinc-400 hover:text-white"
                aria-label={showSetupPassword ? 'Hide password' : 'Show password'}
              >
                {showSetupPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={vaultBusy}
            className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-[#34D399] via-[#10B981] to-[#059669] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-[0_8px_20px_-6px_rgba(16,185,129,0.5)] hover:brightness-110 disabled:opacity-50 transition"
          >
            <KeyRound size={15} />
            {vaultBusy ? 'Encrypting...' : 'Create 4-Digit Code & Lock Vault'}
          </button>
        </form>
      ) : !unlockedCreds ? (
        <div className="space-y-3 pt-2 border-t border-white/10">
          <form onSubmit={handleUnlockVault} className="space-y-3">
            <label className="block text-xs font-bold text-zinc-300 liquid-glass-preview">
              Enter Your 4-Digit Secret Code
            </label>
            <div className="flex items-center gap-2.5">
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                required
                disabled={lockoutSeconds > 0}
                value={unlockPinInput}
                onChange={(e) => setUnlockPinInput(sanitizeFourDigits(e.target.value))}
                placeholder="••••"
                className="flex-1 px-4 min-h-[46px] rounded-2xl border border-emerald-400/35 bg-white/5 text-center tracking-[0.55em] text-lg font-extrabold liquid-glass-input outline-none focus:border-emerald-400 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={vaultBusy || lockoutSeconds > 0 || unlockPinInput.length !== 4}
                className="px-5 min-h-[46px] rounded-2xl bg-gradient-to-r from-[#34D399] via-[#10B981] to-[#059669] text-white text-xs font-extrabold flex items-center gap-1.5 shadow-[0_8px_20px_-6px_rgba(16,185,129,0.5)] hover:brightness-110 disabled:opacity-50 transition shrink-0"
              >
                <Unlock size={14} />
                {lockoutSeconds > 0 ? `Wait ${lockoutSeconds}s` : 'Unlock'}
              </button>
            </div>
          </form>

          {!confirmResetVault ? (
            <button
              type="button"
              onClick={() => setConfirmResetVault(true)}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 underline"
            >
              Forgot 4-digit code? Reset Secret Vault
            </button>
          ) : (
            <div className="p-3 rounded-2xl bg-red-500/12 border border-red-500/30 space-y-2.5">
              <p className="text-xs text-red-200">
                Resetting removes your encrypted vault on this device so you can create a new
                4-digit code.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleResetVault}
                  className="px-3 min-h-[38px] rounded-xl bg-red-600 text-white text-xs font-bold flex items-center gap-1"
                >
                  <Trash2 size={12} /> Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetVault(false)}
                  className="px-3 min-h-[38px] rounded-xl border border-white/15 bg-white/5 text-xs font-semibold text-zinc-200"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 pt-2 border-t border-white/10">
          <div className="space-y-2">
            <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  Saved Username
                </p>
                <p className="text-xs font-bold text-white liquid-glass-title truncate mt-0.5">
                  {unlockedCreds.username || displayHandle || '—'}
                </p>
              </div>
              {(unlockedCreds.username || displayHandle) && (
                <button
                  type="button"
                  onClick={() =>
                    handleCopy('Username', unlockedCreds.username || displayHandle)
                  }
                  className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-emerald-300 flex items-center justify-center shrink-0"
                  aria-label="Copy username"
                >
                  <Copy size={14} />
                </button>
              )}
            </div>

            <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  Saved Login Email
                </p>
                <p className="text-xs font-bold text-white liquid-glass-title break-all mt-0.5">
                  {unlockedCreds.email || (!isLegacyFakeEmail ? currentEmail : '') || '—'}
                </p>
              </div>
              {(unlockedCreds.email || (!isLegacyFakeEmail && currentEmail)) && (
                <button
                  type="button"
                  onClick={() =>
                    handleCopy('Login Email', unlockedCreds.email || currentEmail)
                  }
                  className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-emerald-300 flex items-center justify-center shrink-0"
                  aria-label="Copy login email"
                >
                  <Copy size={14} />
                </button>
              )}
            </div>

            <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  Saved Login Password
                </p>
                <p className="text-xs font-mono font-bold text-emerald-300 break-all mt-0.5">
                  {revealSavedPassword
                    ? unlockedCreds.password
                    : '•'.repeat(Math.max(8, Math.min(unlockedCreds.password.length, 14)))}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setRevealSavedPassword((v) => !v)}
                  className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 flex items-center justify-center"
                  aria-label={revealSavedPassword ? 'Hide password' : 'Reveal password'}
                >
                  {revealSavedPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy('Password', unlockedCreds.password)}
                  className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-emerald-300 flex items-center justify-center"
                  aria-label="Copy password"
                >
                  <Copy size={14} />
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingVaultCreds((v) => !v);
                setChangingPin(false);
                setVaultUsernameInput(unlockedCreds.username || displayHandle);
                setVaultEmailInput(
                  unlockedCreds.email || (!isLegacyFakeEmail ? currentEmail : '')
                );
                setVaultPasswordInput(unlockedCreds.password);
              }}
              className="px-3.5 min-h-[40px] rounded-xl border border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-bold text-white transition"
            >
              {editingVaultCreds ? 'Cancel Edit' : 'Update Saved Credentials'}
            </button>
            <button
              type="button"
              onClick={() => {
                setChangingPin((v) => !v);
                setEditingVaultCreds(false);
                setNextPinInput('');
                setConfirmNextPinInput('');
              }}
              className="px-3.5 min-h-[40px] rounded-xl border border-emerald-400/35 bg-emerald-500/12 hover:bg-emerald-500/20 text-xs font-bold text-emerald-200 transition"
            >
              {changingPin ? 'Cancel' : 'Change 4-Digit Code'}
            </button>
          </div>

          {editingVaultCreds && (
            <form
              onSubmit={handleSaveEditedVaultCreds}
              className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5"
            >
              <input
                type="text"
                value={vaultUsernameInput}
                onChange={(e) => setVaultUsernameInput(e.target.value)}
                placeholder="@username"
                className="w-full px-3 min-h-[42px] rounded-xl border border-white/15 bg-white/5 text-xs liquid-glass-input outline-none focus:border-emerald-400"
              />
              <input
                type="email"
                value={vaultEmailInput}
                onChange={(e) => setVaultEmailInput(e.target.value)}
                placeholder="you@gmail.com"
                className="w-full px-3 min-h-[42px] rounded-xl border border-white/15 bg-white/5 text-xs liquid-glass-input outline-none focus:border-emerald-400"
              />
              <input
                type="password"
                required
                value={vaultPasswordInput}
                onChange={(e) => setVaultPasswordInput(e.target.value)}
                placeholder="Saved login password"
                className="w-full px-3 min-h-[42px] rounded-xl border border-white/15 bg-white/5 text-xs liquid-glass-input outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                disabled={vaultBusy}
                className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
              >
                {vaultBusy ? 'Saving...' : 'Save Encrypted Changes'}
              </button>
            </form>
          )}

          {changingPin && (
            <form
              onSubmit={handleChangeVaultPin}
              className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5"
            >
              <p className="text-xs font-bold text-white">Set New 4-Digit Code</p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  required
                  value={nextPinInput}
                  onChange={(e) => setNextPinInput(sanitizeFourDigits(e.target.value))}
                  placeholder="New ••••"
                  className="w-full px-3 min-h-[42px] rounded-xl border border-white/15 bg-white/5 text-center tracking-[0.45em] text-sm font-extrabold liquid-glass-input outline-none focus:border-emerald-400"
                />
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  required
                  value={confirmNextPinInput}
                  onChange={(e) => setConfirmNextPinInput(sanitizeFourDigits(e.target.value))}
                  placeholder="Confirm"
                  className="w-full px-3 min-h-[42px] rounded-xl border border-white/15 bg-white/5 text-center tracking-[0.45em] text-sm font-extrabold liquid-glass-input outline-none focus:border-emerald-400"
                />
              </div>
              <button
                type="submit"
                disabled={vaultBusy}
                className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
              >
                {vaultBusy ? 'Updating...' : 'Update 4-Digit Code'}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );

  const meta = SETTINGS_SECTION_META[section];

  const renderSectionBody = () => {
    switch (section) {
      case 'email-verify':
        return (
          <div className="space-y-4">
            {renderEmailVerificationCard()}
            <div className="liquid-glass-card p-5 space-y-2">
              <div className="flex items-center gap-2 text-emerald-400">
                <ShieldCheck size={18} />
                <p className="text-sm font-bold text-white liquid-glass-title">
                  Why verify with a real email?
                </p>
              </div>
              <p className="text-xs text-zinc-300 liquid-glass-preview leading-relaxed">
                Your confirmed Gmail, Yahoo, or iCloud address unlocks instant 6-digit verification
                codes and keeps your Blue Badge, chats, Chronicles, and Secret Vault protected.
              </p>
            </div>
          </div>
        );

      case 'vault':
        return renderSecretVaultCard();

      case 'account':
        return (
          <div className="space-y-4">
            {renderEmailVerificationCard()}
            {renderSecretVaultCard()}

            <div className="liquid-glass-card p-5 space-y-3">
              <div className="flex items-center gap-2.5">
                <ShieldCheck size={18} className="text-[#1D9BF0]" />
                <h2 className="font-bold text-sm liquid-glass-title">
                  Verification Badge &amp; Role
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10">
                  <p className="text-zinc-400 liquid-glass-meta text-[11px]">Verification Badge</p>
                  <p className="font-bold text-white liquid-glass-title mt-1 flex items-center gap-1.5">
                    {isVerified ? 'Verified (Blue Check)' : 'Standard'}
                    <VerifiedNameBadge
                      isVerified={isVerified}
                      username={profile?.username}
                      size={14}
                    />
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10">
                  <p className="text-zinc-400 liquid-glass-meta text-[11px]">Account Role</p>
                  <p className="font-bold text-white liquid-glass-title mt-1 capitalize">
                    {profile?.role || 'user'}
                  </p>
                </div>
              </div>
              {isAdmin && onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-[#7C3AED]/30 to-[#00E5FF]/25 border border-[#00E5FF]/40 text-xs font-extrabold text-white flex items-center justify-center gap-2 hover:brightness-110 transition"
                >
                  <Shield size={15} className="text-[#00E5FF]" /> Grant Verification Badges in Admin
                  Dashboard
                </button>
              )}
            </div>

            {(onLogOut || onDeleteAccountRequest) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {onLogOut && (
                  <button
                    type="button"
                    onClick={onLogOut}
                    className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-white/[0.05] text-white font-bold text-sm flex items-center justify-center gap-2 hover:bg-white/[0.1] transition"
                  >
                    <LogOut size={16} /> Log Out
                  </button>
                )}
                {onDeleteAccountRequest && (
                  <button
                    type="button"
                    onClick={onDeleteAccountRequest}
                    className="w-full min-h-[46px] rounded-2xl border border-red-500/40 bg-red-500/12 text-red-300 font-bold text-sm flex items-center justify-center gap-2 hover:bg-red-500/20 transition"
                  >
                    <Trash2 size={16} /> Delete Account
                  </button>
                )}
              </div>
            )}
          </div>
        );

      case 'appearance': {
        const modes: { id: AppThemeMode; label: string; desc: string; Icon: typeof Sparkles }[] = [
          { id: 'glassy_dark', label: 'Glassy Dark', desc: 'Signature emerald & obsidian glass', Icon: Sparkles },
          { id: 'glassy_light', label: 'Light Glassy', desc: 'Translucent sky & mint frost', Icon: Sun },
          { id: 'dark', label: 'Dark Mode', desc: 'Deep charcoal AMOLED theme', Icon: Moon },
          { id: 'light', label: 'Light Mode', desc: 'Crisp high-legibility daylight', Icon: Sun },
          { id: 'system', label: 'System', desc: 'Match device display preference', Icon: Monitor },
        ];
        return (
          <div className="space-y-4">
            <div className="liquid-glass-card p-5 space-y-3">
              <p className="text-xs font-bold text-zinc-400 liquid-glass-meta">
                Choose your LetChat FLOW look. Synced to your account so it stays across logins.
              </p>
              <div className="grid grid-cols-1 gap-2.5">
                {modes.map(({ id, label, desc, Icon }) => {
                  const active = themeMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setThemeMode(id);
                        onUpdateSettings({ theme: id });
                      }}
                      className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition min-h-[60px] ${
                        active
                          ? 'bg-gradient-to-r from-emerald-500 to-emerald-700 border-white/30 text-white shadow-lg shadow-emerald-500/25'
                          : 'border-white/15 bg-white/[0.04] hover:bg-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            active
                              ? 'bg-white/20 text-white'
                              : 'bg-emerald-500/15 border border-emerald-400/25 text-emerald-300'
                          }`}
                        >
                          <Icon size={18} />
                        </div>
                        <div className="min-w-0">
                          <p className={`text-sm font-extrabold ${active ? 'text-white' : 'liquid-glass-title text-white'}`}>
                            {label}
                          </p>
                          <p className={`text-[11px] ${active ? 'text-emerald-100' : 'liquid-glass-meta text-zinc-400'}`}>
                            {desc}
                          </p>
                        </div>
                      </div>
                      {active && <CheckCircle2 size={18} className="text-white shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      }

      case 'privacy':
        return (
          <div className="space-y-4">
            <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
              <AudienceSelector
                label="Last Seen &amp; Online"
                value={settings.privacy.lastSeen}
                onChange={(lastSeen) =>
                  onUpdateSettings({ privacy: { ...settings.privacy, lastSeen } })
                }
              />
              <AudienceSelector
                label="Profile Photo Visibility"
                value={settings.privacy.profilePhoto}
                onChange={(profilePhoto) =>
                  onUpdateSettings({ privacy: { ...settings.privacy, profilePhoto } })
                }
              />
              <AudienceSelector
                label="Bio &amp; About Visibility"
                value={settings.privacy.aboutVisibility}
                onChange={(aboutVisibility) =>
                  onUpdateSettings({ privacy: { ...settings.privacy, aboutVisibility } })
                }
              />
              <GlassToggleRow
                label="Read Receipts"
                description="Show blue/emerald double checks when you read messages"
                checked={settings.privacy.readReceipts}
                onChange={(readReceipts) =>
                  onUpdateSettings({ privacy: { ...settings.privacy, readReceipts } })
                }
              />
              <GlassToggleRow
                label="Show Online Presence"
                description="Let friends see your active green status glow"
                checked={settings.privacy.onlineStatus}
                onChange={(onlineStatus) =>
                  onUpdateSettings({ privacy: { ...settings.privacy, onlineStatus } })
                }
              />
              <GlassToggleRow
                label="Lock App Behind 4-Digit Vault PIN"
                description="Require verification when accessing sensitive credentials"
                checked={settings.privacy.appLockEnabled}
                onChange={(appLockEnabled) =>
                  onUpdateSettings({ privacy: { ...settings.privacy, appLockEnabled } })
                }
              />
            </div>

            <div className="liquid-glass-card p-4 space-y-2.5">
              <p className="text-sm font-bold text-white liquid-glass-title">
                Default Disappearing Messages Timer
              </p>
              <div className="grid grid-cols-4 gap-2">
                {(['off', '24h', '7d', '90d'] as const).map((timer) => {
                  const active = settings.privacy.disappearTimer === timer;
                  return (
                    <button
                      key={timer}
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          privacy: { ...settings.privacy, disappearTimer: timer },
                        })
                      }
                      className={`min-h-[40px] rounded-xl border text-xs font-bold uppercase transition ${
                        active
                          ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 border-white/25 text-white'
                          : 'border-white/15 bg-white/[0.05] text-zinc-300'
                      }`}
                    >
                      {timer === 'off' ? 'Off' : timer}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );

      case 'notifications':
        return (
          <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
            <GlassToggleRow
              label="Direct Message Alerts"
              description="Push banners & chimes for new 1-to-1 chats"
              checked={settings.notifications.messageAlerts}
              onChange={(messageAlerts) =>
                onUpdateSettings({
                  notifications: { ...settings.notifications, messageAlerts },
                })
              }
            />
            <GlassToggleRow
              label="Chatroom &amp; Group Alerts"
              description="Notifications for public and private Chatrooms"
              checked={settings.notifications.groupAlerts}
              onChange={(groupAlerts) =>
                onUpdateSettings({
                  notifications: { ...settings.notifications, groupAlerts },
                })
              }
            />
            <GlassToggleRow
              label="Voice &amp; Video Call Ringtone"
              description="Play live ringtone on incoming HD calls"
              checked={settings.notifications.callRingtone}
              onChange={(callRingtone) =>
                onUpdateSettings({
                  notifications: { ...settings.notifications, callRingtone },
                })
              }
            />
            <GlassToggleRow
              label="Chronicles Activity"
              description="Likes, comments, and Original Sound uses on your Chronicles"
              checked={settings.notifications.chronicleAlerts}
              onChange={(chronicleAlerts) =>
                onUpdateSettings({
                  notifications: { ...settings.notifications, chronicleAlerts },
                })
              }
            />
            <GlassToggleRow
              label="In-App FLOW Sounds"
              description="Subtle tactile send/receive acoustic feedback"
              checked={settings.notifications.inAppSounds}
              onChange={(inAppSounds) =>
                onUpdateSettings({
                  notifications: { ...settings.notifications, inAppSounds },
                })
              }
            />
            <GlassToggleRow
              label="Vibrate on Alert"
              checked={settings.notifications.vibrate}
              onChange={(vibrate) =>
                onUpdateSettings({
                  notifications: { ...settings.notifications, vibrate },
                })
              }
            />
            <GlassToggleRow
              label="Show Message Previews"
              checked={settings.notifications.messagePreview}
              onChange={(messagePreview) =>
                onUpdateSettings({
                  notifications: { ...settings.notifications, messagePreview },
                })
              }
            />
            <GlassToggleRow
              label="Emoji Reaction Alerts"
              checked={settings.notifications.reactionAlerts}
              onChange={(reactionAlerts) =>
                onUpdateSettings({
                  notifications: { ...settings.notifications, reactionAlerts },
                })
              }
            />
          </div>
        );

      case 'chats':
        return (
          <div className="space-y-4">
            <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
              <GlassToggleRow
                label="Enter Key Sends Message"
                description="Send messages immediately when pressing Enter"
                checked={settings.chats_backup.enterToSend}
                onChange={(enterToSend) =>
                  onUpdateSettings({
                    chats_backup: { ...settings.chats_backup, enterToSend },
                  })
                }
              />
              <GlassToggleRow
                label="Media Visibility"
                description="Show downloaded photos and videos in your Chronicles gallery"
                checked={settings.chats_backup.mediaVisibility}
                onChange={(mediaVisibility) =>
                  onUpdateSettings({
                    chats_backup: { ...settings.chats_backup, mediaVisibility },
                  })
                }
              />
              <div className="p-4 space-y-2">
                <p className="text-sm font-bold text-white liquid-glass-title">Chat Font Size</p>
                <div className="grid grid-cols-3 gap-2">
                  {(['small', 'medium', 'large'] as const).map((sz) => {
                    const active = settings.chats_backup.fontSize === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            chats_backup: { ...settings.chats_backup, fontSize: sz },
                          })
                        }
                        className={`min-h-[40px] rounded-xl border text-xs font-bold capitalize transition ${
                          active
                            ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 border-white/25 text-white'
                            : 'border-white/15 bg-white/[0.05] text-zinc-300'
                        }`}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="p-4 space-y-2">
                <p className="text-sm font-bold text-white liquid-glass-title">Chat Glass Wallpaper</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'liquid_emerald', label: 'Liquid Emerald' },
                      { id: 'midnight_glass', label: 'Midnight Glass' },
                      { id: 'aurora_teal', label: 'Aurora Teal' },
                      { id: 'classic_dark', label: 'Classic Obsidian' },
                    ] as const
                  ).map((wp) => {
                    const active = settings.chats_backup.chatWallpaper === wp.id;
                    return (
                      <button
                        key={wp.id}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            chats_backup: { ...settings.chats_backup, chatWallpaper: wp.id },
                          })
                        }
                        className={`min-h-[42px] px-3 rounded-xl border text-xs font-bold transition ${
                          active
                            ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 border-white/25 text-white'
                            : 'border-white/15 bg-white/[0.05] text-zinc-300'
                        }`}
                      >
                        {wp.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="liquid-glass-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-extrabold text-sm text-white liquid-glass-title">
                    Supabase Cloud Chat Backup
                  </p>
                  <p className="text-[11px] text-zinc-400 liquid-glass-meta mt-0.5">
                    {settings.chats_backup.lastBackupAt
                      ? `Last backed up: ${new Date(
                          settings.chats_backup.lastBackupAt
                        ).toLocaleString()}`
                      : 'Keep your encrypted chats & settings synced'}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {(['off', 'daily', 'weekly', 'monthly'] as const).map((freq) => {
                  const active = settings.chats_backup.autoBackupFrequency === freq;
                  return (
                    <button
                      key={freq}
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          chats_backup: { ...settings.chats_backup, autoBackupFrequency: freq },
                        })
                      }
                      className={`min-h-[38px] rounded-xl border text-xs font-bold capitalize transition ${
                        active
                          ? 'bg-gradient-to-b from-emerald-500 to-emerald-700 border-white/25 text-white'
                          : 'border-white/15 bg-white/[0.05] text-zinc-300'
                      }`}
                    >
                      {freq}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={backingUp}
                onClick={async () => {
                  setBackingUp(true);
                  await onUpdateSettings({
                    chats_backup: {
                      ...settings.chats_backup,
                      lastBackupAt: new Date().toISOString(),
                    },
                  });
                  setBackingUp(false);
                  showToast('Chat preferences & backup checkpoint synced!', 'success');
                }}
                className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-[#34D399] via-[#10B981] to-[#059669] text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 disabled:opacity-60"
              >
                <Database size={15} />
                {backingUp ? 'Syncing Backup...' : 'Back Up Now'}
              </button>
            </div>
          </div>
        );

      case 'storage':
        return (
          <div className="space-y-4">
            <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
              <GlassToggleRow
                label="Auto-Download Photos on Wi-Fi"
                checked={settings.storage.autoDownloadWifi}
                onChange={(autoDownloadWifi) =>
                  onUpdateSettings({ storage: { ...settings.storage, autoDownloadWifi } })
                }
              />
              <GlassToggleRow
                label="Auto-Download on Mobile Data"
                checked={settings.storage.autoDownloadMobile}
                onChange={(autoDownloadMobile) =>
                  onUpdateSettings({ storage: { ...settings.storage, autoDownloadMobile } })
                }
              />
              <GlassToggleRow
                label="Preload Chronicles Videos"
                checked={settings.storage.autoDownloadVideos}
                onChange={(autoDownloadVideos) =>
                  onUpdateSettings({ storage: { ...settings.storage, autoDownloadVideos } })
                }
              />
              <GlassToggleRow
                label="HD Media Uploads"
                description="Send sharpest photo & Chronicles clarity"
                checked={settings.storage.highQualityUploads}
                onChange={(highQualityUploads) =>
                  onUpdateSettings({ storage: { ...settings.storage, highQualityUploads } })
                }
              />
              <GlassToggleRow
                label="Use Less Data for Voice &amp; Video Calls"
                checked={settings.storage.lowDataCalls}
                onChange={(lowDataCalls) =>
                  onUpdateSettings({ storage: { ...settings.storage, lowDataCalls } })
                }
              />
            </div>

            <div className="liquid-glass-card p-5 space-y-3">
              <div className="flex items-center gap-3">
                <HardDrive size={18} className="text-[#00E5FF]" />
                <div>
                  <p className="text-sm font-bold text-white liquid-glass-title">
                    Local Media Cache
                  </p>
                  <p className="text-[11px] text-zinc-400 liquid-glass-meta">
                    {settings.storage.cacheClearedAt
                      ? `Last cleared: ${new Date(
                          settings.storage.cacheClearedAt
                        ).toLocaleString()}`
                      : 'Clears temporary chat/Chronicles feed cache (keeps your Secret Vault & login)'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={clearingCache}
                onClick={async () => {
                  setClearingCache(true);
                  try {
                    const keys = Object.keys(localStorage).filter(
                      (k) =>
                        k.startsWith('letchat_flow_cache_v1_') &&
                        !k.includes('_profile_')
                    );
                    keys.forEach((k) => localStorage.removeItem(k));
                  } catch {
                    // ignore
                  }
                  await onUpdateSettings({
                    storage: {
                      ...settings.storage,
                      cacheClearedAt: new Date().toISOString(),
                    },
                  });
                  setClearingCache(false);
                  showToast('Temporary media cache cleared!', 'success');
                }}
                className="w-full min-h-[44px] rounded-2xl border border-[#00E5FF]/40 bg-[#00E5FF]/12 hover:bg-[#00E5FF]/20 text-[#00E5FF] text-xs font-extrabold transition"
              >
                {clearingCache ? 'Clearing...' : 'Clear Cached Data'}
              </button>
            </div>
          </div>
        );

      case 'language': {
        const languages = [
          { code: 'English', native: 'English (Global)', region: 'Default' },
          { code: 'Twi (Akan)', native: 'Twi / Asante', region: 'Ghana' },
          { code: 'French', native: 'Français', region: 'West Africa & Europe' },
          { code: 'Spanish', native: 'Español', region: 'Global' },
          { code: 'Portuguese', native: 'Português', region: 'Global' },
          { code: 'Arabic', native: 'العربية', region: 'Global' },
        ];
        return (
          <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
            {languages.map((lang) => {
              const active = settings.language === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => {
                    onUpdateSettings({ language: lang.code });
                    showToast(`App language set to ${lang.code}`, 'success');
                  }}
                  className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-white/[0.04] transition"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                        active
                          ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                          : 'bg-white/[0.06] text-zinc-300'
                      }`}
                    >
                      <Globe size={16} />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-white liquid-glass-title">
                        {lang.code}
                      </p>
                      <p className="text-[11px] text-zinc-400 liquid-glass-meta">
                        {lang.native} · {lang.region}
                      </p>
                    </div>
                  </div>
                  {active && <Check size={18} className="text-emerald-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        );
      }

      case 'accessibility':
        return (
          <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
            <GlassToggleRow
              label="High-Contrast Liquid Glass"
              description="Sharpen text borders & button contrast across glass cards"
              checked={settings.accessibility.highContrastGlass}
              onChange={(highContrastGlass) =>
                onUpdateSettings({
                  accessibility: { ...settings.accessibility, highContrastGlass },
                })
              }
            />
            <GlassToggleRow
              label="Reduce Motion &amp; Transitions"
              description="Minimize card spring animations"
              checked={settings.accessibility.reducedMotion}
              onChange={(reducedMotion) =>
                onUpdateSettings({
                  accessibility: { ...settings.accessibility, reducedMotion },
                })
              }
            />
            <GlassToggleRow
              label="Larger Interface Text"
              description="Increase legibility in chats and settings lists"
              checked={settings.accessibility.largeText}
              onChange={(largeText) =>
                onUpdateSettings({
                  accessibility: { ...settings.accessibility, largeText },
                })
              }
            />
            <GlassToggleRow
              label="Chronicles Video Captions"
              description="Display captions and lyrics when available"
              checked={settings.accessibility.captionsEnabled}
              onChange={(captionsEnabled) =>
                onUpdateSettings({
                  accessibility: { ...settings.accessibility, captionsEnabled },
                })
              }
            />
            <GlassToggleRow
              label="FLOW Smart Keyboard"
              description="Enable built-in bilingual & emoji FLOW keyboard helper"
              checked={settings.accessibility.keyboardShortcuts}
              onChange={(keyboardShortcuts) =>
                onUpdateSettings({
                  accessibility: { ...settings.accessibility, keyboardShortcuts },
                })
              }
            />
          </div>
        );

      case 'subscriptions': {
        const plans: {
          id: 'flow_free' | 'flow_plus' | 'flow_pro';
          title: string;
          badge: string;
          perks: string[];
        }[] = [
          {
            id: 'flow_free',
            title: 'LetChat FLOW Standard',
            badge: 'Free',
            perks: [
              'Unlimited encrypted DMs & Chatrooms',
              'Up to 9 photos/videos per Chronicle',
              'HD Voice & Video calls',
            ],
          },
          {
            id: 'flow_plus',
            title: 'FLOW Plus Creator',
            badge: 'Creator',
            perks: [
              '4K Chronicles media quality',
              'Custom emerald/aurora glass themes',
              'Priority link & profile discovery',
            ],
          },
          {
            id: 'flow_pro',
            title: 'FLOW Pro Studio',
            badge: 'Studio',
            perks: [
              'Unlimited Chatroom broadcasts & events',
              'Extended cloud backup retention',
              'Verification badge review priority',
            ],
          },
        ];
        return (
          <div className="space-y-3">
            {plans.map((p) => {
              const active = settings.extra.subscriptionTier === p.id;
              return (
                <div
                  key={p.id}
                  className={`liquid-glass-card p-5 space-y-3 ${
                    active ? 'liquid-glass-card-active' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Crown
                        size={18}
                        className={active ? 'text-emerald-300' : 'text-[#00E5FF]'}
                      />
                      <h3 className="font-extrabold text-sm text-white liquid-glass-title">
                        {p.title}
                      </h3>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                        active
                          ? 'liquid-glass-badge-green'
                          : 'bg-white/10 text-zinc-300'
                      }`}
                    >
                      {active ? 'Active' : p.badge}
                    </span>
                  </div>
                  <ul className="space-y-1 text-xs text-zinc-300 liquid-glass-preview">
                    {p.perks.map((perk) => (
                      <li key={perk} className="flex items-center gap-2">
                        <Check size={13} className="text-emerald-400 shrink-0" />
                        <span>{perk}</span>
                      </li>
                    ))}
                  </ul>
                  {!active && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSettings({
                          extra: { ...settings.extra, subscriptionTier: p.id },
                        });
                        showToast(`Switched preview plan to ${p.title}`, 'success');
                      }}
                      className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-[#34D399] to-[#059669] text-white text-xs font-extrabold"
                    >
                      Activate {p.badge}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        );
      }

      case 'linked-devices':
        return (
          <div className="space-y-4">
            <div className="liquid-glass-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Laptop size={18} className="text-[#00E5FF]" />
                  <div>
                    <p className="text-sm font-extrabold text-white liquid-glass-title">
                      Link a Companion Device
                    </p>
                    <p className="text-[11px] text-zinc-400 liquid-glass-meta">
                      Use LetChat FLOW on desktop or tablet
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextDevice = {
                      id: `dev_${Date.now().toString(36)}`,
                      name: `LetChat Web Companion #${settings.extra.linkedDevices.length + 1}`,
                      platform: 'Desktop Browser · Verified',
                      lastActiveAt: new Date().toISOString(),
                      isCurrent: false,
                    };
                    onUpdateSettings({
                      extra: {
                        ...settings.extra,
                        linkedDevices: [...settings.extra.linkedDevices, nextDevice],
                      },
                    });
                    showToast('Companion device session registered!', 'success');
                  }}
                  className="px-3.5 min-h-[40px] rounded-xl bg-gradient-to-r from-[#34D399] to-[#059669] text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
                >
                  <Plus size={14} /> Link Device
                </button>
              </div>
            </div>

            <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
              {settings.extra.linkedDevices.map((dev) => (
                <div
                  key={dev.id}
                  className="p-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300 shrink-0">
                      <Smartphone size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white liquid-glass-title truncate flex items-center gap-2">
                        <span>{dev.name}</span>
                        {dev.isCurrent && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300">
                            This device
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-zinc-400 liquid-glass-meta">
                        {dev.platform} · Active {new Date(dev.lastActiveAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                  {!dev.isCurrent && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSettings({
                          extra: {
                            ...settings.extra,
                            linkedDevices: settings.extra.linkedDevices.filter(
                              (d) => d.id !== dev.id
                            ),
                          },
                        });
                        showToast('Device unlinked', 'info');
                      }}
                      className="px-3 min-h-[36px] rounded-xl border border-red-400/30 bg-red-500/10 text-red-300 text-xs font-bold shrink-0"
                    >
                      Unlink
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        );

      case 'lists':
        return (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newListName.trim()) return;
                const next = {
                  id: `list_${Date.now().toString(36)}`,
                  name: newListName.trim(),
                  description: newListDesc.trim() || 'Custom LetChat contact list',
                  memberCount: 0,
                };
                onUpdateSettings({
                  extra: {
                    ...settings.extra,
                    customLists: [...settings.extra.customLists, next],
                  },
                });
                setNewListName('');
                setNewListDesc('');
                showToast(`List "${next.name}" saved!`, 'success');
              }}
              className="liquid-glass-card p-5 space-y-3"
            >
              <p className="text-sm font-extrabold text-white liquid-glass-title">
                Create a Contact List
              </p>
              <input
                type="text"
                required
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                placeholder="List name (e.g. Close Friends, Football Group)"
                className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm liquid-glass-input outline-none focus:border-emerald-400"
              />
              <input
                type="text"
                value={newListDesc}
                onChange={(e) => setNewListDesc(e.target.value)}
                placeholder="Short description (optional)"
                className="w-full px-3.5 min-h-[42px] rounded-2xl border border-white/15 bg-white/5 text-xs liquid-glass-input outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-[#34D399] to-[#059669] text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <Plus size={15} /> Create List
              </button>
            </form>

            <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
              {settings.extra.customLists.map((list) => (
                <div key={list.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#00E5FF]/15 border border-[#00E5FF]/30 flex items-center justify-center text-[#00E5FF] shrink-0">
                      <ListChecks size={16} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white liquid-glass-title truncate">
                        {list.name}
                      </p>
                      <p className="text-[11px] text-zinc-400 liquid-glass-meta truncate">
                        {list.description}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateSettings({
                        extra: {
                          ...settings.extra,
                          customLists: settings.extra.customLists.filter(
                            (l) => l.id !== list.id
                          ),
                        },
                      });
                      showToast('List removed', 'info');
                    }}
                    className="w-9 h-9 rounded-xl bg-white/[0.05] hover:bg-red-500/20 text-zinc-400 hover:text-red-300 flex items-center justify-center shrink-0"
                    aria-label={`Remove ${list.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            {onOpenFriends && (
              <button
                type="button"
                onClick={onOpenFriends}
                className="w-full min-h-[44px] rounded-2xl border border-[#00E5FF]/35 bg-[#00E5FF]/10 text-[#00E5FF] text-xs font-extrabold flex items-center justify-center gap-2"
              >
                <Users size={15} /> Open Friends &amp; Requests Directory
              </button>
            )}
          </div>
        );

      case 'broadcasts':
        return (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newBroadcastTitle.trim() || !newBroadcastMsg.trim()) return;
                const item = {
                  id: `bc_${Date.now().toString(36)}`,
                  name: newBroadcastTitle.trim(),
                  recipientsCount: 1,
                  lastMessage: newBroadcastMsg.trim(),
                  createdAt: new Date().toISOString(),
                };
                onUpdateSettings({
                  extra: {
                    ...settings.extra,
                    broadcasts: [item, ...settings.extra.broadcasts],
                  },
                });
                setNewBroadcastTitle('');
                setNewBroadcastMsg('');
                showToast('Broadcast saved to your account!', 'success');
              }}
              className="liquid-glass-card p-5 space-y-3"
            >
              <div className="flex items-center gap-2.5">
                <Megaphone size={18} className="text-emerald-400" />
                <p className="text-sm font-extrabold text-white liquid-glass-title">
                  New Broadcast Channel Note
                </p>
              </div>
              <input
                type="text"
                required
                value={newBroadcastTitle}
                onChange={(e) => setNewBroadcastTitle(e.target.value)}
                placeholder="Broadcast title (e.g. Weekend Match Meetup)"
                className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm liquid-glass-input outline-none focus:border-emerald-400"
              />
              <textarea
                rows={2}
                required
                value={newBroadcastMsg}
                onChange={(e) => setNewBroadcastMsg(e.target.value)}
                placeholder="Write announcement message..."
                className="w-full px-3.5 py-2.5 rounded-2xl border border-white/15 bg-white/5 text-sm liquid-glass-input outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-[#34D399] to-[#059669] text-white text-xs font-extrabold"
              >
                Save Broadcast
              </button>
            </form>

            <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
              {settings.extra.broadcasts.length === 0 ? (
                <p className="p-6 text-center text-xs text-zinc-400 liquid-glass-meta">
                  No saved broadcasts yet. Create one above to keep ready-to-send updates.
                </p>
              ) : (
                settings.extra.broadcasts.map((bc) => (
                  <div key={bc.id} className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white liquid-glass-title">{bc.name}</p>
                      <p className="text-xs text-zinc-300 liquid-glass-preview mt-0.5">
                        {bc.lastMessage}
                      </p>
                      <p className="text-[10px] text-zinc-400 liquid-glass-meta mt-1">
                        {new Date(bc.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          extra: {
                            ...settings.extra,
                            broadcasts: settings.extra.broadcasts.filter((x) => x.id !== bc.id),
                          },
                        })
                      }
                      className="w-9 h-9 rounded-xl bg-white/[0.05] text-zinc-400 hover:text-red-300 flex items-center justify-center shrink-0"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        );

      case 'events':
        return (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newEventTitle.trim()) return;
                const item = {
                  id: `ev_${Date.now().toString(36)}`,
                  title: newEventTitle.trim(),
                  dateIso: newEventDate || new Date(Date.now() + 86400000).toISOString().slice(0, 16),
                  location: newEventLocation.trim() || 'LetChat Chatroom',
                  reminderEnabled: true,
                };
                onUpdateSettings({
                  extra: {
                    ...settings.extra,
                    events: [item, ...settings.extra.events],
                  },
                });
                setNewEventTitle('');
                setNewEventDate('');
                showToast('Event added to your LetChat calendar!', 'success');
              }}
              className="liquid-glass-card p-5 space-y-3"
            >
              <div className="flex items-center gap-2.5">
                <Calendar size={18} className="text-[#00E5FF]" />
                <p className="text-sm font-extrabold text-white liquid-glass-title">
                  Schedule an Event
                </p>
              </div>
              <input
                type="text"
                required
                value={newEventTitle}
                onChange={(e) => setNewEventTitle(e.target.value)}
                placeholder="Event title (e.g. Live Video Hangout)"
                className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm liquid-glass-input outline-none focus:border-emerald-400"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="datetime-local"
                  value={newEventDate}
                  onChange={(e) => setNewEventDate(e.target.value)}
                  className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-xs liquid-glass-input outline-none focus:border-emerald-400"
                />
                <input
                  type="text"
                  value={newEventLocation}
                  onChange={(e) => setNewEventLocation(e.target.value)}
                  placeholder="Room or venue"
                  className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-xs liquid-glass-input outline-none focus:border-emerald-400"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-[#34D399] to-[#059669] text-white text-xs font-extrabold"
              >
                Save Event
              </button>
            </form>

            <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
              {settings.extra.events.length === 0 ? (
                <p className="p-6 text-center text-xs text-zinc-400 liquid-glass-meta">
                  No upcoming events scheduled yet.
                </p>
              ) : (
                settings.extra.events.map((ev) => (
                  <div key={ev.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white liquid-glass-title">{ev.title}</p>
                      <p className="text-[11px] text-zinc-400 liquid-glass-meta">
                        {ev.location} · {new Date(ev.dateIso).toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          extra: {
                            ...settings.extra,
                            events: settings.extra.events.filter((x) => x.id !== ev.id),
                          },
                        })
                      }
                      className="w-9 h-9 rounded-xl bg-white/[0.05] text-zinc-400 hover:text-red-300 flex items-center justify-center shrink-0"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        );

      case 'parental':
        return (
          <div className="space-y-4">
            <div className="liquid-glass-card p-5 space-y-2">
              <div className="flex items-center gap-2.5 text-emerald-400">
                <ShieldAlert size={18} />
                <p className="text-sm font-extrabold text-white liquid-glass-title">
                  18+ Adult Compliance &amp; Safety Controls
                </p>
              </div>
              <p className="text-xs text-zinc-300 liquid-glass-preview leading-relaxed">
                LetChat FLOW strictly enforces 18+ account ownership alongside optional content
                filters and unknown sender blocks.
              </p>
            </div>
            <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
              <GlassToggleRow
                label="18+ Age Verification Enforced"
                description="Locked ON in accordance with LetChat FLOW adult community policy"
                checked={settings.extra.parentalControls.age18Lock}
                disabled
                onChange={() => undefined}
              />
              <GlassToggleRow
                label="Filter Sensitive Chronicles"
                description="Hide flagged or mature Chronicles thumbnails automatically"
                checked={settings.extra.parentalControls.filterSensitiveChronicles}
                onChange={(filterSensitiveChronicles) =>
                  onUpdateSettings({
                    extra: {
                      ...settings.extra,
                      parentalControls: {
                        ...settings.extra.parentalControls,
                        filterSensitiveChronicles,
                      },
                    },
                  })
                }
              />
              <GlassToggleRow
                label="Block Messages from Non-Friends"
                description="Require an accepted friend request before receiving direct messages"
                checked={settings.extra.parentalControls.blockUnknownDms}
                onChange={(blockUnknownDms) =>
                  onUpdateSettings({
                    extra: {
                      ...settings.extra,
                      parentalControls: {
                        ...settings.extra.parentalControls,
                        blockUnknownDms,
                      },
                    },
                  })
                }
              />
            </div>
          </div>
        );

      case 'help':
        return (
          <div className="space-y-4">
            <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
              {onOpenRules && (
                <button
                  type="button"
                  onClick={onOpenRules}
                  className="w-full min-h-[56px] p-4 flex items-center justify-between hover:bg-white/[0.04] text-left transition"
                >
                  <div className="flex items-center gap-3">
                    <BookOpen size={18} className="text-emerald-400" />
                    <span className="text-sm font-bold text-white liquid-glass-title">
                      Community Rules
                    </span>
                  </div>
                  <span className="text-xs font-bold text-emerald-400">Open →</span>
                </button>
              )}
              {onOpenPrivacyPolicy && (
                <button
                  type="button"
                  onClick={onOpenPrivacyPolicy}
                  className="w-full min-h-[56px] p-4 flex items-center justify-between hover:bg-white/[0.04] text-left transition"
                >
                  <div className="flex items-center gap-3">
                    <ShieldCheck size={18} className="text-[#00E5FF]" />
                    <span className="text-sm font-bold text-white liquid-glass-title">
                      Privacy Policy &amp; 18+ Safety
                    </span>
                  </div>
                  <span className="text-xs font-bold text-[#00E5FF]">Open →</span>
                </button>
              )}
              {onOpenSetupSql && (
                <button
                  type="button"
                  onClick={onOpenSetupSql}
                  className="w-full min-h-[56px] p-4 flex items-center justify-between hover:bg-white/[0.04] text-left transition"
                >
                  <div className="flex items-center gap-3">
                    <Database size={18} className="text-[#7C3AED]" />
                    <div>
                      <p className="text-sm font-bold text-white liquid-glass-title">
                        Database Setup &amp; Chat Recovery SQL
                      </p>
                      <p className="text-[11px] text-zinc-400 liquid-glass-meta">
                        Safe migration SQL to restore @letchat.app chats &amp; Resend 6-digit template
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-emerald-400">View →</span>
                </button>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!feedbackText.trim()) return;
                setFeedbackText('');
                showToast('Feedback received — thank you for helping improve LetChat FLOW!', 'success');
              }}
              className="liquid-glass-card p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <HelpCircle size={18} className="text-emerald-400" />
                <p className="text-sm font-extrabold text-white liquid-glass-title">
                  Send Feedback to LetChat FLOW
                </p>
              </div>
              <textarea
                rows={3}
                value={feedbackText}
                onChange={(e) => setFeedbackText(e.target.value)}
                placeholder="Tell us what feature or fix you want next..."
                className="w-full px-3.5 py-2.5 rounded-2xl border border-white/15 bg-white/5 text-sm liquid-glass-input outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                disabled={!feedbackText.trim()}
                className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-[#34D399] to-[#059669] text-white text-xs font-extrabold disabled:opacity-50"
              >
                Submit Feedback
              </button>
            </form>
          </div>
        );

      case 'invite':
        return (
          <div className="liquid-glass-card p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#7C3AED]/30 to-[#00E5FF]/25 border border-[#00E5FF]/40 flex items-center justify-center text-[#00E5FF]">
                <Share2 size={20} />
              </div>
              <div>
                <p className="text-sm font-extrabold text-white liquid-glass-title">
                  Invite Friends to LetChat FLOW
                </p>
                <p className="text-[11px] text-zinc-400 liquid-glass-meta">
                  Share your personal link or QR code
                </p>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-black/35 border border-white/10 text-xs font-mono text-emerald-300 break-all">
              {inviteUrl}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyToClipboard(inviteUrl);
                  if (ok) {
                    setCopiedInvite(true);
                    showToast('Invite link copied!', 'success');
                    setTimeout(() => setCopiedInvite(false), 2000);
                  }
                }}
                className="min-h-[44px] rounded-2xl bg-gradient-to-r from-[#34D399] to-[#059669] text-white text-xs font-extrabold flex items-center justify-center gap-2"
              >
                {copiedInvite ? <Check size={15} /> : <Copy size={15} />}
                {copiedInvite ? 'Copied Link!' : 'Copy Invite Link'}
              </button>
              {onOpenShareApp && (
                <button
                  type="button"
                  onClick={onOpenShareApp}
                  className="min-h-[44px] rounded-2xl border border-[#00E5FF]/40 bg-[#00E5FF]/12 text-[#00E5FF] text-xs font-extrabold flex items-center justify-center gap-2"
                >
                  <QrCode size={15} /> Show App QR Code
                </button>
              )}
            </div>
          </div>
        );

      case 'updates':
        return (
          <div className="space-y-4">
            <div className="liquid-glass-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-300">
                    <Download size={20} />
                  </div>
                  <div>
                    <p className="text-sm font-extrabold text-white liquid-glass-title">
                      LetChat FLOW v3.2
                    </p>
                    <p className="text-[11px] text-zinc-400 liquid-glass-meta">
                      {settings.extra.lastUpdateCheckAt
                        ? `Checked: ${new Date(
                            settings.extra.lastUpdateCheckAt
                          ).toLocaleString()}`
                        : 'Liquid Glass Architecture · Up to date'}
                    </p>
                  </div>
                </div>
                <span className="liquid-glass-badge-green px-2.5 py-1 rounded-full text-[11px] font-extrabold">
                  Latest
                </span>
              </div>

              <button
                type="button"
                disabled={checkingUpdate}
                onClick={async () => {
                  setCheckingUpdate(true);
                  await onUpdateSettings({
                    extra: {
                      ...settings.extra,
                      lastUpdateCheckAt: new Date().toISOString(),
                    },
                  });
                  setCheckingUpdate(false);
                  showToast('You are on the latest LetChat FLOW release!', 'success');
                }}
                className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-[#34D399] to-[#059669] text-white text-xs font-extrabold flex items-center justify-center gap-2"
              >
                <RefreshCw size={14} className={checkingUpdate ? 'animate-spin' : ''} />
                {checkingUpdate ? 'Checking...' : 'Check for Updates'}
              </button>
            </div>

            <div className="liquid-glass-card overflow-hidden">
              <GlassToggleRow
                label="Automatic Background Checks"
                description="Automatically verify new LetChat FLOW releases on launch"
                checked={settings.extra.autoCheckUpdates}
                onChange={(autoCheckUpdates) =>
                  onUpdateSettings({
                    extra: { ...settings.extra, autoCheckUpdates },
                  })
                }
              />
            </div>
          </div>
        );

      case 'accounts-center':
        return (
          <div className="space-y-4">
            <div className="liquid-glass-card p-5 flex items-center gap-4">
              <ProfileAvatar
                profile={profile}
                sizeClass="w-16 h-16 text-xl"
                roundedClass="rounded-full"
                badgeSize={15}
                ringClass="letchat-avatar-emerald-ring"
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-extrabold text-base text-white liquid-glass-title flex items-center gap-1.5">
                  <span className="truncate">{profile ? getDisplayName(profile) : 'LetChat User'}</span>
                  <VerifiedNameBadge
                    isVerified={isVerified}
                    username={profile?.username}
                    size={16}
                  />
                </p>
                {displayHandle && (
                  <p className="text-xs liquid-glass-accent font-semibold">{displayHandle}</p>
                )}
                {!isLegacyFakeEmail && currentEmail && (
                  <p className="text-[11px] text-zinc-300 liquid-glass-preview truncate">
                    {currentEmail}
                  </p>
                )}
                {isAdmin && (
                  <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/20 border border-emerald-400/35 text-emerald-300">
                    Admin
                  </span>
                )}
              </div>
            </div>

            <div className="liquid-glass-card divide-y divide-white/10 overflow-hidden">
              <button
                type="button"
                onClick={() => onNavigateSection('email-verify')}
                className="w-full min-h-[54px] p-4 flex items-center justify-between hover:bg-white/[0.04] text-left transition"
              >
                <div className="flex items-center gap-3">
                  <Mail size={18} className="text-emerald-400" />
                  <span className="text-sm font-bold text-white liquid-glass-title">
                    Email &amp; Recovery Verification
                  </span>
                </div>
                <span className="text-xs font-bold text-emerald-400">Open →</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('vault')}
                className="w-full min-h-[54px] p-4 flex items-center justify-between hover:bg-white/[0.04] text-left transition"
              >
                <div className="flex items-center gap-3">
                  <KeyRound size={18} className="text-[#00E5FF]" />
                  <span className="text-sm font-bold text-white liquid-glass-title">
                    Secret 4-Digit Credentials Vault
                  </span>
                </div>
                <span className="text-xs font-bold text-[#00E5FF]">Open →</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('linked-devices')}
                className="w-full min-h-[54px] p-4 flex items-center justify-between hover:bg-white/[0.04] text-left transition"
              >
                <div className="flex items-center gap-3">
                  <Laptop size={18} className="text-[#7C3AED]" />
                  <span className="text-sm font-bold text-white liquid-glass-title">
                    Linked Devices ({settings.extra.linkedDevices.length})
                  </span>
                </div>
                <span className="text-xs font-bold text-emerald-400">Open →</span>
              </button>
              {isAdmin && onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="w-full min-h-[54px] p-4 flex items-center justify-between hover:bg-white/[0.04] text-left transition"
                >
                  <div className="flex items-center gap-3">
                    <UserCheck size={18} className="text-[#1D9BF0]" />
                    <span className="text-sm font-bold text-white liquid-glass-title">
                      Verification Badge Controls (Admin)
                    </span>
                  </div>
                  <span className="text-xs font-bold text-[#00E5FF]">Open →</span>
                </button>
              )}
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col text-white ${
        theme === 'light' ? 'liquid-glass-backdrop-light' : 'liquid-glass-backdrop-dark'
      }`}
    >
      <header className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3 liquid-glass-header sticky top-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="w-10 h-10 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-white transition shrink-0"
            aria-label="Back to Profile & Settings"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0">
            <h1 className="font-extrabold text-base liquid-glass-title flex items-center gap-1.5 truncate">
              <span className="truncate">{meta.title}</span>
              <VerifiedNameBadge
                isVerified={isVerified}
                username={profile?.username}
                size={15}
              />
            </h1>
            <p className="text-[11px] text-zinc-400 liquid-glass-meta truncate">{meta.subtitle}</p>
          </div>
        </div>
        {syncing && (
          <span className="text-[11px] font-bold text-emerald-300 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 shrink-0">
            Syncing...
          </span>
        )}
      </header>

      <div className="flex-1 overflow-y-auto p-4 pb-10">
        <div className="max-w-xl mx-auto">{renderSectionBody()}</div>
      </div>
    </div>
  );
}
