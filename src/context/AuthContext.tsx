import React, { createContext, useContext, useEffect, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase, verifyRequiredTables, uploadWithProgress } from '../supabaseClient';
import { Profile } from '../types';
import { compressImage } from '../utils/mediaUtils';
import { isSeedPlaceholderProfile, setCachedProfile } from '../utils/appCache';

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  needsProfileSetup: boolean;
  isPasswordRecovery: boolean;
  pendingConfirmationEmail: string | null;
  pendingVerificationFlow: 'signup' | 'login' | null;
  confirmationSentAt: number | null;
  missingTables: string[];
  checkSchema: () => Promise<string[]>;
  signUpWithEmail: (params: {
    fullName: string;
    email: string;
    password: string;
    dateOfBirth: string;
  }) => Promise<{ confirmedImmediately: boolean }>;
  signInWithEmail: (params: {
    email: string;
    password: string;
  }) => Promise<{ profile: Profile | null; needsEmailConfirmation: boolean }>;
  sendLoginVerificationCode: (email: string) => Promise<void>;
  sendMagicLink: (email: string) => Promise<void>;
  verifyEmailOtpCode: (params: {
    email: string;
    code: string;
    flow?: 'signup' | 'login';
  }) => Promise<void>;
  changeAccountEmail: (newEmail: string) => Promise<{
    migratedDirectly: boolean;
    pendingEmail: string;
  }>;
  resendVerificationForCurrentUser: (emailOverride?: string) => Promise<void>;
  resendConfirmationEmail: (
    email: string,
    flowOverride?: 'signup' | 'login'
  ) => Promise<{ alreadyConfirmed?: boolean }>;
  sendPasswordReset: (email: string) => Promise<void>;
  updateRecoveryPassword: (newPassword: string) => Promise<void>;
  completeProfileSetup: (params: {
    fullName: string;
    username: string;
    about?: string;
    avatarFile?: File | null;
  }) => Promise<Profile>;
  clearPendingConfirmation: () => void;
  setPasswordRecoveryMode: (active: boolean) => void;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  refreshProfile: () => Promise<Profile | null>;
}

const AuthContext = createContext<AuthContextValue>({} as AuthContextValue);

export const APP_PUBLIC_ORIGIN = 'https://let-chat-ten.vercel.app';
export const AUTH_CALLBACK_URL = `${APP_PUBLIC_ORIGIN}/auth/callback`;

const OWNER_VERIFIED_EMAILS = new Set([
  'brucebernard635@gmail.com',
  'brucebernard635@letchat.app',
]);

const BLOCKED_FAKE_EMAIL_DOMAINS = new Set([
  'letchat.app',
  'letchat.local',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'localhost',
]);

export function isValidEmailAddress(raw: string): boolean {
  const clean = raw.trim();
  return clean.includes('@') && clean.includes('.') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

export function isBlockedSyntheticEmail(raw: string): boolean {
  const clean = raw.trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx < 0) return false;
  const domain = clean.slice(atIdx + 1);
  return BLOCKED_FAKE_EMAIL_DOMAINS.has(domain) || domain.endsWith('.letchat.app');
}

export function isAtLeast18(dobString: string): boolean {
  const match = dobString.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return false;

  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    return false;
  }

  const now = new Date();
  let age = now.getFullYear() - year;
  const monthDiff = now.getMonth() + 1 - month;
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < day)) {
    age -= 1;
  }
  return age >= 18;
}

function isOwnerUser(user?: User | null): boolean {
  const cleanEmail = user?.email?.trim().toLowerCase() || '';
  const metaUsername =
    typeof user?.user_metadata?.username === 'string'
      ? user.user_metadata.username.trim().toLowerCase()
      : '';
  return OWNER_VERIFIED_EMAILS.has(cleanEmail) || metaUsername === 'brucebernard635';
}

function isEmailConfirmedUser(user?: User | null): boolean {
  if (!user) return false;
  return Boolean(user.email_confirmed_at || user.confirmed_at);
}

function formatRateLimitError(message: string): string {
  const match = message.match(/after\s+(\d+)\s+seconds/i);
  if (match) {
    return `Please wait ${match[1]} seconds before requesting another email.`;
  }
  if (/rate limit|too many requests|email rate limit exceeded/i.test(message)) {
    return 'Email limit reached on default Supabase mailer. Configure Resend Custom SMTP in Setup -> Resend SMTP & Email Template.';
  }
  return message;
}

function normalizeProfileRow(raw: Record<string, unknown>, ownerOverride = false): Profile {
  const username = String(raw.username || '').trim();
  const handle = username ? `@${username.replace(/^@+/, '')}` : '';
  const rawName = String(raw.display_name || raw.full_name || raw.name || '').trim();
  const displayName = rawName && rawName.toLowerCase() !== 'user' ? rawName : handle;
  const about = String(raw.about || raw.bio || '');
  const isOwnerHandle = username.replace(/^@+/, '').toLowerCase() === 'brucebernard635';
  const isOwner = ownerOverride || isOwnerHandle;
  return {
    id: String(raw.id || ''),
    username,
    display_name: displayName,
    name: String(raw.name || '').trim() || displayName,
    full_name: String(raw.full_name || '').trim() || displayName,
    email: typeof raw.email === 'string' ? raw.email : undefined,
    bio: String(raw.bio || about),
    about,
    date_of_birth: typeof raw.date_of_birth === 'string' ? raw.date_of_birth : null,
    avatar_url: String(raw.avatar_url || ''),
    status_text: typeof raw.status_text === 'string' ? raw.status_text : undefined,
    role: isOwner ? 'admin' : String(raw.role || 'user'),
    is_verified: Boolean(raw.is_verified) || isOwner,
    is_banned: Boolean(raw.is_banned),
    is_muted: Boolean(raw.is_muted),
    last_seen: typeof raw.last_seen === 'string' ? raw.last_seen : undefined,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : undefined,
  };
}

function isProfileIncomplete(prof: Profile | null): boolean {
  if (!prof) return true;
  const hasUsername = Boolean(
    prof.username && prof.username.trim().length >= 3 && !prof.username.startsWith('temp_')
  );
  const hasName = Boolean((prof.display_name || prof.full_name || prof.name || '').trim());
  return !hasUsername || !hasName;
}

async function generateUniqueUsername(fullName: string, email: string): Promise<string> {
  const nameSlug = fullName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const emailSlug = email
    .split('@')[0]
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  let base = (nameSlug || emailSlug || 'letchat_user').slice(0, 18);
  if (base.length < 3) base = `${base}_user`.slice(0, 18);

  const candidates = [
    base,
    `${base.slice(0, 19)}_${Math.floor(100 + Math.random() * 900)}`,
    `${base.slice(0, 18)}_${Math.floor(1000 + Math.random() * 9000)}`,
  ];

  for (const candidate of candidates) {
    const { data } = await supabase
      .from('profiles')
      .select('id')
      .ilike('username', candidate)
      .maybeSingle();
    if (!data) return candidate;
  }

  return `user_${Date.now().toString(36).slice(-8)}`;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [needsProfileSetup, setNeedsProfileSetup] = useState<boolean>(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(false);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);
  const [pendingVerificationFlow, setPendingVerificationFlow] = useState<'signup' | 'login' | null>(
    null
  );
  const [confirmationSentAt, setConfirmationSentAt] = useState<number | null>(null);
  const [missingTables, setMissingTables] = useState<string[]>([]);

  const checkSchema = async () => {
    const missing = await verifyRequiredTables();
    setMissingTables(missing);
    return missing;
  };

  const loadOrSyncUserProfile = async (
    user: User | null,
    preferred?: {
      username?: string;
      fullName?: string;
      dateOfBirth?: string;
      about?: string;
      avatar_url?: string;
    },
    accessTokenOverride?: string
  ): Promise<Profile | null> => {
    if (!user) {
      setProfile(null);
      setNeedsProfileSetup(false);
      return null;
    }

    if (!isEmailConfirmedUser(user)) {
      if (user.email) {
        setPendingConfirmationEmail(user.email.toLowerCase());
        setPendingVerificationFlow((prev) => prev || 'signup');
      }
      setProfile(null);
      setNeedsProfileSetup(false);
      return null;
    }

    const owner = isOwnerUser(user);

    const fetchMyProfileRow = async () =>
      supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();

    let { data, error } = await fetchMyProfileRow();

    if (error) {
      if (error.code === '42P01' || error.message?.includes('does not exist')) {
        await checkSchema();
        return null;
      }
    }

    // Best-effort cleanup of any stale localStorage seed profile for this user
    if (data && isSeedPlaceholderProfile(data as Record<string, unknown>)) {
      try {
        localStorage.removeItem(`letchat_flow_cache_v1_profile_${user.id}`);
      } catch {
        // ignore storage errors cleanly
      }
    }

    if (owner) {
      const currentRaw = (data as Record<string, unknown> | null) || null;
      const currentUsername = String(currentRaw?.username || '').trim().toLowerCase();
      const currentDisplay = String(
        currentRaw?.display_name || currentRaw?.full_name || currentRaw?.name || ''
      ).trim();
      const currentBio = String(currentRaw?.bio || currentRaw?.about || '').trim();
      const currentIsSeed = Boolean(currentRaw && isSeedPlaceholderProfile(currentRaw));
      const needsOwnerRepair =
        !currentRaw ||
        currentIsSeed ||
        currentUsername === 'letchat' ||
        currentDisplay !== 'Bruce Bernard' ||
        !Boolean(currentRaw.is_verified) ||
        String(currentRaw.role || '') !== 'admin' ||
        !currentBio;

      if (needsOwnerRepair) {
        // 1. Try server-side full link (merges auth users + transfers all tables when service role key is present)
        const token =
          accessTokenOverride ||
          (await supabase.auth.getSession().then((r) => r.data.session?.access_token)) ||
          '';
        if (token) {
          try {
            const linkRes = await fetch('/api/auth/link-owner-account', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
            });
            if (linkRes.ok) {
              const linkBody = (await linkRes.json().catch(() => ({}))) as {
                handledByServer?: boolean;
              };
              if (linkBody.handledByServer) {
                const reloaded = await fetchMyProfileRow();
                if (!reloaded.error && reloaded.data) {
                  data = reloaded.data;
                }
              }
            }
          } catch {
            // Fall through to direct Supabase repair
          }
        }

        // 2. Client-side link & profile repair (preserves bio/avatar from old brucebernard635 row & deletes seed profile)
        const refreshedRaw = (data as Record<string, unknown> | null) || null;
        const stillNeedsRepair =
          !refreshedRaw ||
          isSeedPlaceholderProfile(refreshedRaw) ||
          String(refreshedRaw.display_name || '').trim() !== 'Bruce Bernard' ||
          !Boolean(refreshedRaw.is_verified) ||
          String(refreshedRaw.role || '') !== 'admin' ||
          !['brucebernard635', 'brucebernard'].includes(
            String(refreshedRaw.username || '').trim().toLowerCase()
          );

        if (stillNeedsRepair) {
          const { data: legacyCandidates } = await supabase
            .from('profiles')
            .select('*')
            .neq('id', user.id)
            .or('username.ilike.brucebernard635,username.ilike.brucebernard,display_name.ilike.Bruce Bernard')
            .limit(5);

          const legacyRow = ((legacyCandidates || []) as Record<string, unknown>[]).find(
            (r) => !isSeedPlaceholderProfile(r)
          );

          const existingValidRaw =
            refreshedRaw && !isSeedPlaceholderProfile(refreshedRaw) ? refreshedRaw : null;

          const preservedBio =
            String(existingValidRaw?.bio || existingValidRaw?.about || '').trim() ||
            String(legacyRow?.bio || legacyRow?.about || '').trim() ||
            preferred?.about ||
            '';
          const preservedAbout =
            String(existingValidRaw?.about || existingValidRaw?.bio || '').trim() ||
            String(legacyRow?.about || legacyRow?.bio || '').trim() ||
            preservedBio;
          const preservedStatus =
            String(existingValidRaw?.status_text || '').trim() ||
            String(legacyRow?.status_text || '').trim() ||
            preservedAbout;
          const preservedAvatar =
            String(existingValidRaw?.avatar_url || '').trim() ||
            String(legacyRow?.avatar_url || '').trim() ||
            preferred?.avatar_url ||
            '';
          const preservedDob =
            String(existingValidRaw?.date_of_birth || '').trim() ||
            String(legacyRow?.date_of_birth || '').trim() ||
            '';

          // Pick target username: prefer 'brucebernard635', release from legacy row if possible, else 'brucebernard'
          let targetUsername = 'brucebernard635';
          const { data: holder635 } = await supabase
            .from('profiles')
            .select('id, username')
            .ilike('username', 'brucebernard635')
            .neq('id', user.id)
            .maybeSingle();

          if (holder635?.id) {
            // Try freeing brucebernard635 from the legacy duplicate row so the gmail account owns it cleanly
            const { error: releaseErr } = await supabase
              .from('profiles')
              .update({
                username: `brucebernard635_legacy_${String(holder635.id).slice(0, 4)}`,
                is_verified: false,
              })
              .eq('id', holder635.id);
            if (releaseErr) {
              const { data: holderPlain } = await supabase
                .from('profiles')
                .select('id')
                .ilike('username', 'brucebernard')
                .neq('id', user.id)
                .maybeSingle();
              targetUsername = holderPlain?.id ? `brucebernard_${user.id.slice(0, 4)}` : 'brucebernard';
            }
          }

          const ownerEmail =
            user.email && !isBlockedSyntheticEmail(user.email)
              ? user.email.trim().toLowerCase()
              : 'brucebernard635@gmail.com';

          const ownerPayload: Record<string, unknown> = {
            id: user.id,
            username: targetUsername,
            display_name: 'Bruce Bernard',
            full_name: 'Bruce Bernard',
            name: 'Bruce Bernard',
            email: ownerEmail,
            bio: preservedBio,
            about: preservedAbout,
            status_text: preservedStatus || preservedBio || 'On LetChat FLOW',
            avatar_url: preservedAvatar,
            date_of_birth: preservedDob,
            is_verified: true,
            role: 'admin',
          };

          let { data: repaired, error: repairErr } = await supabase
            .from('profiles')
            .upsert(ownerPayload, { onConflict: 'id' })
            .select('*')
            .single();

          if (repairErr) {
            const msg = (repairErr.message || '').toLowerCase();
            if (msg.includes('date_of_birth') || msg.includes('email')) {
              const fallbackPayload = { ...ownerPayload };
              if (msg.includes('date_of_birth')) delete fallbackPayload.date_of_birth;
              if (msg.includes('email')) delete fallbackPayload.email;
              const retry = await supabase
                .from('profiles')
                .upsert(fallbackPayload, { onConflict: 'id' })
                .select('*')
                .single();
              repaired = retry.data;
              repairErr = retry.error;
              if (repairErr && repairErr.message?.toLowerCase().includes('email')) {
                delete fallbackPayload.email;
                const retry2 = await supabase
                  .from('profiles')
                  .upsert(fallbackPayload, { onConflict: 'id' })
                  .select('*')
                  .single();
                repaired = retry2.data;
                repairErr = retry2.error;
              }
            }
          }

          if (!repairErr && repaired) {
            data = repaired;
          }
        }

        // Remove any lingering fake seed profile ("LetChat @letchat")
        await supabase
          .from('profiles')
          .delete()
          .neq('id', user.id)
          .or('username.ilike.letchat,username.ilike.letchat_seed,username.ilike.letchat_official')
          .then(() => undefined, () => undefined);
      }
    }

    if (data) {
      if (isSeedPlaceholderProfile(data as Record<string, unknown>)) {
        // Never display the fake seed "LetChat @letchat" profile as a real logged-in user
        setProfile(null);
        setNeedsProfileSetup(true);
        return null;
      }

      const normalized = normalizeProfileRow(data as Record<string, unknown>, owner);
      const authRealEmail =
        user.email && !isBlockedSyntheticEmail(user.email)
          ? user.email.trim().toLowerCase()
          : '';
      if (authRealEmail && normalized.email !== authRealEmail) {
        normalized.email = authRealEmail;
        supabase
          .from('profiles')
          .update({ email: authRealEmail })
          .eq('id', user.id)
          .then(() => undefined, () => undefined);
      }
      if (normalized.is_banned) {
        await supabase.auth.signOut();
        setSession(null);
        setProfile(null);
        setNeedsProfileSetup(false);
        return null;
      }

      setCachedProfile(normalized);
      setProfile(normalized);
      setNeedsProfileSetup(isProfileIncomplete(normalized));
      return normalized;
    }

    const metaUsername =
      preferred?.username ||
      (typeof user.user_metadata?.username === 'string' ? user.user_metadata.username : '');
    const metaName =
      preferred?.fullName ||
      (typeof user.user_metadata?.display_name === 'string'
        ? user.user_metadata.display_name
        : typeof user.user_metadata?.full_name === 'string'
          ? user.user_metadata.full_name
          : typeof user.user_metadata?.name === 'string'
            ? user.user_metadata.name
            : '');
    const metaDob =
      preferred?.dateOfBirth ||
      (typeof user.user_metadata?.date_of_birth === 'string'
        ? user.user_metadata.date_of_birth
        : '');
    const metaAvatar =
      preferred?.avatar_url ||
      (typeof user.user_metadata?.avatar_url === 'string' ? user.user_metadata.avatar_url : '');

    const cleanName = owner ? 'Bruce Bernard' : metaName.trim();
    let cleanUsername = metaUsername.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24);
    if (cleanUsername === 'letchat' || cleanUsername === 'letchat_seed') {
      cleanUsername = '';
    }
    if (owner && cleanUsername.length < 3) {
      cleanUsername = 'brucebernard635';
    }
    if (cleanUsername.length < 3 && cleanName.length > 0 && user.email) {
      cleanUsername = await generateUniqueUsername(cleanName, user.email);
    }

    if (cleanUsername.length >= 3 && cleanName.length > 0) {
      const authRealEmail =
        user.email && !isBlockedSyntheticEmail(user.email)
          ? user.email.trim().toLowerCase()
          : '';
      const payload: Record<string, unknown> = {
        id: user.id,
        username: cleanUsername,
        display_name: cleanName,
        name: cleanName,
        full_name: cleanName,
        email: authRealEmail,
        bio: preferred?.about || '',
        about: preferred?.about || '',
        date_of_birth: metaDob || '',
        avatar_url: metaAvatar || '',
        role: owner ? 'admin' : 'user',
        is_verified: owner,
      };

      let { data: created, error: createErr } = await supabase
        .from('profiles')
        .upsert(payload, { onConflict: 'id' })
        .select('*')
        .single();

      if (createErr) {
        const msg = (createErr.message || '').toLowerCase();
        if (msg.includes('date_of_birth') || msg.includes('email')) {
          const fallbackPayload = { ...payload };
          if (msg.includes('date_of_birth')) delete fallbackPayload.date_of_birth;
          if (msg.includes('email')) delete fallbackPayload.email;
          const retry = await supabase
            .from('profiles')
            .upsert(fallbackPayload, { onConflict: 'id' })
            .select('*')
            .single();
          created = retry.data;
          createErr = retry.error;
        }
      }

      if (!createErr && created) {
        const normalized = normalizeProfileRow(created as Record<string, unknown>, owner);
        setCachedProfile(normalized);
        setProfile(normalized);
        setNeedsProfileSetup(false);
        return normalized;
      }
    }

    setProfile(null);
    setNeedsProfileSetup(true);
    return null;
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      checkSchema().catch(() => []);
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      if (data.session?.user && !isEmailConfirmedUser(data.session.user)) {
        setPendingConfirmationEmail(data.session.user.email?.toLowerCase() || null);
        setPendingVerificationFlow('signup');
        await supabase.auth.signOut();
        if (mounted) {
          setSession(null);
          setLoading(false);
        }
        return;
      }
      setSession(data.session);
      if (data.session?.user) {
        await loadOrSyncUserProfile(data.session.user);
      }
      if (mounted) setLoading(false);
    })();

    const { data: listener } = supabase.auth.onAuthStateChange(async (event, newSession) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      if (newSession?.user && !isEmailConfirmedUser(newSession.user)) {
        setPendingConfirmationEmail(newSession.user.email?.toLowerCase() || null);
        setPendingVerificationFlow((prev) => prev || 'signup');
        setSession(null);
        setProfile(null);
        setNeedsProfileSetup(false);
        return;
      }
      setSession(newSession);
      if (newSession?.user) {
        setPendingConfirmationEmail(null);
        setPendingVerificationFlow(null);
        setConfirmationSentAt(null);
        await loadOrSyncUserProfile(newSession.user);
      } else {
        setProfile(null);
        setNeedsProfileSetup(false);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const signUpWithEmail = async ({
    fullName,
    email,
    password,
    dateOfBirth,
  }: {
    fullName: string;
    email: string;
    password: string;
    dateOfBirth: string;
  }): Promise<{ confirmedImmediately: boolean }> => {
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName) {
      throw new Error('Full name is required.');
    }
    if (!isValidEmailAddress(cleanEmail)) {
      throw new Error('Please enter a valid real email address (e.g. Gmail, Yahoo, iCloud).');
    }
    if (isBlockedSyntheticEmail(cleanEmail)) {
      throw new Error(
        'Please use a real email address (like Gmail, Yahoo, or iCloud). Fake @letchat.app emails are not allowed.'
      );
    }
    if (password.length < 8) {
      throw new Error('Password must be at least 8 characters.');
    }
    if (!isAtLeast18(dateOfBirth)) {
      throw new Error('You must be at least 18 years old to create a LetChat account.');
    }

    const missing = await checkSchema();
    if (missing.length > 0) {
      throw new Error(
        `Missing database tables: ${missing.join(', ')}. Open Setup SQL and run it in Supabase first.`
      );
    }

    const chosenUsername = await generateUniqueUsername(cleanName, cleanEmail);
    const redirectUrl = AUTH_CALLBACK_URL;

    // 1. Prefer server-side Resend Custom SMTP confirmation route when configured
    try {
      const serverRes = await fetch('/api/auth/signup-confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: cleanName,
          email: cleanEmail,
          password,
          dateOfBirth,
          username: chosenUsername,
          redirectTo: redirectUrl,
        }),
      });
      const serverBody = (await serverRes.json().catch(() => ({}))) as {
        handledByServer?: boolean;
        error?: string;
      };
      if (serverRes.ok && serverBody.handledByServer) {
        setPendingConfirmationEmail(cleanEmail);
        setPendingVerificationFlow('signup');
        setConfirmationSentAt(Date.now());
        return { confirmedImmediately: false };
      }
      if (!serverRes.ok) {
        throw new Error(serverBody.error || 'Unable to create account.');
      }
    } catch (err) {
      // Only fall back to direct Supabase client signUp if the server returned handledByServer=false or network error
      if (
        err instanceof Error &&
        !err.message.includes('Failed to fetch') &&
        !err.message.includes('NetworkError')
      ) {
        throw err;
      }
    }

    // 2. Standard Supabase Auth Sign Up (sends 6-digit OTP when Confirm signup template uses {{ .Token }})
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          username: chosenUsername,
          display_name: cleanName,
          name: cleanName,
          full_name: cleanName,
          date_of_birth: dateOfBirth,
        },
      },
    });

    if (error) {
      throw new Error(formatRateLimitError(error.message));
    }

    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('An account with this email already exists. Please log in instead.');
    }

    if (!data.session || !isEmailConfirmedUser(data.user)) {
      if (data.session) {
        await supabase.auth.signOut();
      }
      setPendingConfirmationEmail(cleanEmail);
      setPendingVerificationFlow('signup');
      setConfirmationSentAt(Date.now());
      return { confirmedImmediately: false };
    }

    setSession(data.session);
    await loadOrSyncUserProfile(data.user, {
      username: chosenUsername,
      fullName: cleanName,
      dateOfBirth,
    });
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/');
      window.dispatchEvent(new CustomEvent('flow:land-on-chats'));
    }
    return { confirmedImmediately: true };
  };

  const signInWithEmail = async ({
    email,
    password,
  }: {
    email: string;
    password: string;
  }): Promise<{ profile: Profile | null; needsEmailConfirmation: boolean }> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmailAddress(cleanEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (!password) {
      throw new Error('Enter your password.');
    }

    const missing = await checkSchema();
    if (missing.length > 0) {
      throw new Error(
        `Missing database tables: ${missing.join(', ')}. Open Setup SQL and run it in Supabase first.`
      );
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error) {
      const msg = error.message.toLowerCase();
      if (msg.includes('email not confirmed') || error.code === 'email_not_confirmed') {
        setPendingConfirmationEmail(cleanEmail);
        setPendingVerificationFlow('signup');
        setConfirmationSentAt(null);
        await resendConfirmationEmail(cleanEmail, 'signup').catch(() => undefined);
        return { profile: null, needsEmailConfirmation: true };
      }
      if (msg.includes('invalid login credentials')) {
        throw new Error('Incorrect email or password.');
      }
      throw new Error(error.message);
    }

    if (!isEmailConfirmedUser(data.user)) {
      await supabase.auth.signOut();
      setPendingConfirmationEmail(cleanEmail);
      setPendingVerificationFlow('signup');
      setConfirmationSentAt(null);
      await resendConfirmationEmail(cleanEmail, 'signup').catch(() => undefined);
      return { profile: null, needsEmailConfirmation: true };
    }

    setIsPasswordRecovery(false);
    setPendingConfirmationEmail(null);
    setPendingVerificationFlow(null);
    setConfirmationSentAt(null);
    const prof = await loadOrSyncUserProfile(data.user);
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/');
      window.dispatchEvent(new CustomEvent('flow:land-on-chats'));
    }
    return { profile: prof, needsEmailConfirmation: false };
  };

  const sendLoginVerificationCode = async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmailAddress(cleanEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (isBlockedSyntheticEmail(cleanEmail)) {
      throw new Error(
        cleanEmail === 'brucebernard635@letchat.app'
          ? 'Your account migrated to brucebernard635@gmail.com. Enter brucebernard635@gmail.com to get your 6-digit verification code.'
          : 'Verification codes cannot be sent to @letchat.app addresses. Please enter your real email (e.g. Gmail, Yahoo, iCloud).'
      );
    }

    try {
      const serverRes = await fetch('/api/auth/send-login-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          redirectTo: AUTH_CALLBACK_URL,
        }),
      });
      const serverBody = (await serverRes.json().catch(() => ({}))) as {
        handledByServer?: boolean;
        error?: string;
      };
      if (serverRes.ok && serverBody.handledByServer) {
        setPendingConfirmationEmail(cleanEmail);
        setPendingVerificationFlow('login');
        setConfirmationSentAt(Date.now());
        return;
      }
      if (!serverRes.ok) {
        throw new Error(serverBody.error || 'Unable to send 6-digit verification code.');
      }
    } catch (err) {
      if (
        err instanceof Error &&
        !err.message.includes('Failed to fetch') &&
        !err.message.includes('NetworkError')
      ) {
        throw err;
      }
    }

    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: false,
      },
    });
    if (error) {
      if (/signups not allowed for otp/i.test(error.message)) {
        throw new Error(
          'No confirmed LetChat account found for this email yet. Check the email or sign up first.'
        );
      }
      throw new Error(formatRateLimitError(error.message));
    }

    setPendingConfirmationEmail(cleanEmail);
    setPendingVerificationFlow('login');
    setConfirmationSentAt(Date.now());
  };

  const resendConfirmationEmail = async (
    email: string,
    flowOverride?: 'signup' | 'login'
  ): Promise<{ alreadyConfirmed?: boolean }> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmailAddress(cleanEmail)) {
      throw new Error('Valid email address is required.');
    }

    const activeFlow = flowOverride || pendingVerificationFlow || 'signup';
    if (activeFlow === 'login') {
      await sendLoginVerificationCode(cleanEmail);
      return {};
    }

    const redirectUrl = AUTH_CALLBACK_URL;

    try {
      const serverRes = await fetch('/api/auth/resend-confirmation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          redirectTo: redirectUrl,
        }),
      });
      const serverBody = (await serverRes.json().catch(() => ({}))) as {
        handledByServer?: boolean;
        alreadyConfirmed?: boolean;
        error?: string;
      };
      if (serverRes.ok && serverBody.handledByServer) {
        if (serverBody.alreadyConfirmed) {
          return { alreadyConfirmed: true };
        }
        setConfirmationSentAt(Date.now());
        return {};
      }
      if (!serverRes.ok) {
        throw new Error(serverBody.error || 'Failed to resend 6-digit verification code.');
      }
    } catch (err) {
      if (
        err instanceof Error &&
        !err.message.includes('Failed to fetch') &&
        !err.message.includes('NetworkError')
      ) {
        throw err;
      }
    }

    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: cleanEmail,
      options: {
        emailRedirectTo: redirectUrl,
      },
    });
    if (error) {
      throw new Error(formatRateLimitError(error.message));
    }

    setConfirmationSentAt(Date.now());
    return {};
  };

  const sendMagicLink = async (email: string) => {
    await sendLoginVerificationCode(email);
  };

  const verifyEmailOtpCode = async ({
    email,
    code,
    flow,
  }: {
    email: string;
    code: string;
    flow?: 'signup' | 'login';
  }): Promise<void> => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.replace(/\D/g, '');
    if (!isValidEmailAddress(cleanEmail)) {
      throw new Error('Valid email address is required.');
    }
    if (!/^\d{6}$/.test(cleanCode)) {
      throw new Error('Enter the 6-digit verification code sent to your email.');
    }

    const activeFlow = flow || pendingVerificationFlow || 'signup';
    const candidateTypes: Array<'signup' | 'email' | 'magiclink'> =
      activeFlow === 'login' ? ['email', 'magiclink'] : ['signup', 'email', 'magiclink'];

    let verifiedSession: Session | null = null;
    let verifiedUser: User | null = null;
    let lastErrorMessage = '';

    for (const otpType of candidateTypes) {
      const { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanCode,
        type: otpType,
      });
      if (!error && data?.user) {
        verifiedUser = data.user;
        verifiedSession = data.session || (await supabase.auth.getSession()).data.session;
        break;
      }
      if (error?.message) {
        lastErrorMessage = error.message;
      }
    }

    if (!verifiedUser || !verifiedSession) {
      throw new Error(
        lastErrorMessage ||
          'Invalid or expired 6-digit verification code. Tap Resend Code and try the newest code.'
      );
    }

    setIsPasswordRecovery(false);
    setPendingConfirmationEmail(null);
    setPendingVerificationFlow(null);
    setConfirmationSentAt(null);
    setSession(verifiedSession);
    await loadOrSyncUserProfile(verifiedUser);

    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/');
      window.dispatchEvent(new CustomEvent('flow:land-on-chats'));
    }
  };

  const changeAccountEmail = async (
    newEmail: string
  ): Promise<{ migratedDirectly: boolean; pendingEmail: string }> => {
    const cleanEmail = newEmail.trim().toLowerCase();
    if (!isValidEmailAddress(cleanEmail)) {
      throw new Error('Please enter a valid real email address.');
    }
    if (isBlockedSyntheticEmail(cleanEmail)) {
      throw new Error(
        'Please enter a real email address (Gmail, Yahoo, iCloud, etc.). Fake @letchat.app addresses are not allowed.'
      );
    }
    const { data: sessionData } = await supabase.auth.getSession();
    const activeSession = sessionData.session || session;
    if (!activeSession?.access_token || !activeSession.user) {
      throw new Error('You must be signed in to change your email.');
    }
    if (activeSession.user.email?.toLowerCase() === cleanEmail) {
      throw new Error('That is already your current email address.');
    }

    try {
      const res = await fetch('/api/account/change-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeSession.access_token}`,
        },
        body: JSON.stringify({
          newEmail: cleanEmail,
          redirectTo: AUTH_CALLBACK_URL,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        handledByServer?: boolean;
        migratedDirectly?: boolean;
        error?: string;
      };
      if (res.ok && body.handledByServer) {
        if (body.migratedDirectly) {
          await supabase.auth.refreshSession().catch(() => undefined);
          const refreshed = await supabase.auth.getSession();
          if (refreshed.data.session?.user) {
            setSession(refreshed.data.session);
            await loadOrSyncUserProfile(refreshed.data.session.user);
          }
          return { migratedDirectly: true, pendingEmail: cleanEmail };
        }
        return { migratedDirectly: false, pendingEmail: cleanEmail };
      }
      if (!res.ok) {
        throw new Error(body.error || 'Unable to update email address.');
      }
    } catch (err) {
      if (
        err instanceof Error &&
        !err.message.includes('Failed to fetch') &&
        !err.message.includes('NetworkError')
      ) {
        throw err;
      }
    }

    const { error } = await supabase.auth.updateUser(
      { email: cleanEmail },
      { emailRedirectTo: AUTH_CALLBACK_URL }
    );
    if (error) {
      throw new Error(formatRateLimitError(error.message));
    }
    return { migratedDirectly: false, pendingEmail: cleanEmail };
  };

  const resendVerificationForCurrentUser = async (emailOverride?: string) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const activeSession = sessionData.session || session;
    const targetEmail = (
      emailOverride ||
      activeSession?.user?.new_email ||
      activeSession?.user?.email ||
      ''
    )
      .trim()
      .toLowerCase();

    if (!isValidEmailAddress(targetEmail) || isBlockedSyntheticEmail(targetEmail)) {
      throw new Error('Enter a real email address first before sending a verification link.');
    }

    const res = await resendConfirmationEmail(targetEmail);
    if (res.alreadyConfirmed) {
      await sendMagicLink(targetEmail);
    }
  };

  const sendPasswordReset = async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmailAddress(cleanEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: AUTH_CALLBACK_URL,
    });
    if (error) {
      throw new Error(formatRateLimitError(error.message));
    }
  };

  const updateRecoveryPassword = async (newPassword: string) => {
    if (newPassword.length < 8) {
      throw new Error('Password must be at least 8 characters.');
    }
    const { data, error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(error.message);
    }
    setIsPasswordRecovery(false);
    if (data.user) {
      await loadOrSyncUserProfile(data.user);
    }
  };

  const completeProfileSetup = async ({
    fullName,
    username,
    about,
    avatarFile,
  }: {
    fullName: string;
    username: string;
    about?: string;
    avatarFile?: File | null;
  }): Promise<Profile> => {
    if (!session?.user) {
      throw new Error('You must be signed in first.');
    }
    const cleanUsername = username.trim().toLowerCase();
    const cleanName = fullName.trim();

    if (!cleanName) throw new Error('Full name is required.');
    if (!/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
      throw new Error('Username must be 3-24 characters (letters, numbers, underscore only).');
    }
    if (cleanUsername === 'letchat' || cleanUsername === 'letchat_seed' || cleanUsername === 'letchat_official') {
      throw new Error('That username is reserved. Please choose your own @username.');
    }

    const { data: existingUsername } = await supabase
      .from('profiles')
      .select('id')
      .ilike('username', cleanUsername)
      .neq('id', session.user.id)
      .maybeSingle();
    if (existingUsername) {
      throw new Error('Username is already taken.');
    }

    let avatarUrl = profile?.avatar_url || '';
    if (avatarFile) {
      const compressed = await compressImage(avatarFile, true);
      avatarUrl = await uploadWithProgress(
        'letchat-media',
        `avatars/${session.user.id}_${Date.now()}.jpg`,
        compressed
      );
    }

    const owner = isOwnerUser(session.user);
    const authRealEmail =
      session.user.email && !isBlockedSyntheticEmail(session.user.email)
        ? session.user.email.trim().toLowerCase()
        : '';
    const payload: Record<string, unknown> = {
      id: session.user.id,
      username: cleanUsername,
      display_name: cleanName,
      name: cleanName,
      full_name: cleanName,
      email: authRealEmail,
      bio: about?.trim() || '',
      about: about?.trim() || '',
      avatar_url: avatarUrl,
      role: owner ? 'admin' : profile?.role || 'user',
      is_verified: owner || cleanUsername === 'brucebernard635' || Boolean(profile?.is_verified),
    };

    let { data: upserted, error } = await supabase
      .from('profiles')
      .upsert(payload, { onConflict: 'id' })
      .select('*')
      .single();

    if (error && error.message?.toLowerCase().includes('email')) {
      const { email: _ignoredEmail, ...withoutEmail } = payload;
      const retry = await supabase
        .from('profiles')
        .upsert(withoutEmail, { onConflict: 'id' })
        .select('*')
        .single();
      upserted = retry.data;
      error = retry.error;
    }

    if (error || !upserted) {
      throw new Error(error?.message || 'Could not save profile.');
    }

    const normalized = normalizeProfileRow(upserted as Record<string, unknown>, owner);
    setCachedProfile(normalized);
    setProfile(normalized);
    setNeedsProfileSetup(false);
    return normalized;
  };

  const clearPendingConfirmation = () => {
    setConfirmationSentAt(null);
    setPendingConfirmationEmail(null);
    setPendingVerificationFlow(null);
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setConfirmationSentAt(null);
    setSession(null);
    setProfile(null);
    setNeedsProfileSetup(false);
    setIsPasswordRecovery(false);
    setPendingConfirmationEmail(null);
    setPendingVerificationFlow(null);
  };

  const deleteAccount = async () => {
    if (!session?.access_token) {
      await signOut();
      return;
    }
    const res = await fetch('/api/account/delete', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error((body as { error?: string }).error || 'Failed to delete account');
    }
    await signOut();
  };

  const setPasswordRecoveryMode = (active: boolean) => {
    setIsPasswordRecovery(active);
  };

  const refreshProfile = async () => {
    if (session?.user) return loadOrSyncUserProfile(session.user);
    const { data } = await supabase.auth.getSession();
    if (data.session?.user) {
      setSession(data.session);
      setPendingConfirmationEmail(null);
      setPendingVerificationFlow(null);
      setConfirmationSentAt(null);
      return loadOrSyncUserProfile(data.session.user);
    }
    return null;
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        loading,
        needsProfileSetup,
        isPasswordRecovery,
        pendingConfirmationEmail,
        pendingVerificationFlow,
        confirmationSentAt,
        missingTables,
        checkSchema,
        signUpWithEmail,
        signInWithEmail,
        sendLoginVerificationCode,
        sendMagicLink,
        verifyEmailOtpCode,
        changeAccountEmail,
        resendVerificationForCurrentUser,
        resendConfirmationEmail,
        sendPasswordReset,
        updateRecoveryPassword,
        completeProfileSetup,
        clearPendingConfirmation,
        setPasswordRecoveryMode,
        signOut,
        deleteAccount,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
