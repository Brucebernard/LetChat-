import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase, verifyRequiredTables, uploadWithProgress } from '../supabaseClient';
import { Profile } from '../types';
import { compressImage } from '../utils/mediaUtils';

interface PendingSignupMeta {
  fullName: string;
  email: string;
  password: string;
  dateOfBirth: string;
}

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  needsProfileSetup: boolean;
  isPasswordRecovery: boolean;
  pendingVerificationEmail: string | null;
  otpSentAt: number | null;
  missingTables: string[];
  checkSchema: () => Promise<string[]>;
  sendSignupVerificationCode: (params: {
    fullName: string;
    email: string;
    password: string;
    dateOfBirth: string;
  }) => Promise<void>;
  signInWithEmail: (params: { email: string; password: string }) => Promise<Profile | null>;
  verifyEmailOtp: (email: string, code: string) => Promise<Profile | null>;
  resendVerificationEmail: (email: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updateRecoveryPassword: (newPassword: string) => Promise<void>;
  completeProfileSetup: (params: {
    fullName: string;
    username: string;
    about?: string;
    avatarFile?: File | null;
  }) => Promise<Profile>;
  clearPendingVerification: () => void;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  refreshProfile: () => Promise<Profile | null>;
}

const AuthContext = createContext<AuthContextValue>({} as AuthContextValue);

const OWNER_VERIFIED_EMAIL = 'brucebernard635@gmail.com';
const OTP_EXPIRY_MS = 10 * 60 * 1000;

export function isValidEmailAddress(raw: string): boolean {
  const clean = raw.trim();
  return clean.includes('@') && clean.includes('.') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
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
  return Boolean(user?.email && user.email.trim().toLowerCase() === OWNER_VERIFIED_EMAIL);
}

function formatRateLimitError(message: string): string {
  const match = message.match(/after\s+(\d+)\s+seconds/i);
  if (match) {
    return `Please wait ${match[1]} seconds before requesting another email.`;
  }
  return message;
}

function normalizeProfileRow(raw: Record<string, unknown>, ownerOverride = false): Profile {
  const username = String(raw.username || '').trim();
  const handle = username ? `@${username.replace(/^@+/, '')}` : '';
  const rawName = String(raw.display_name || raw.full_name || raw.name || '').trim();
  const displayName =
    rawName && rawName.toLowerCase() !== 'user' ? rawName : handle;
  const about = String(raw.about || raw.bio || '');
  const isOwnerHandle = username.replace(/^@+/, '').toLowerCase() === 'brucebernard635';
  return {
    id: String(raw.id || ''),
    username,
    display_name: displayName,
    name: String(raw.name || '').trim() || displayName,
    full_name: String(raw.full_name || '').trim() || displayName,
    bio: String(raw.bio || about),
    about,
    date_of_birth: typeof raw.date_of_birth === 'string' ? raw.date_of_birth : null,
    avatar_url: String(raw.avatar_url || ''),
    status_text: typeof raw.status_text === 'string' ? raw.status_text : undefined,
    role: String(raw.role || 'user'),
    is_verified: ownerOverride || isOwnerHandle,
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
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [otpSentAt, setOtpSentAt] = useState<number | null>(null);
  const [missingTables, setMissingTables] = useState<string[]>([]);

  const pendingSignupMetaRef = useRef<PendingSignupMeta | null>(null);
  const otpSentAtRef = useRef<number | null>(null);
  const completingSignupRef = useRef<boolean>(false);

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
    }
  ): Promise<Profile | null> => {
    if (!user) {
      setProfile(null);
      setNeedsProfileSetup(false);
      return null;
    }

    const owner = isOwnerUser(user);

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (error) {
      if (error.code === '42P01' || error.message?.includes('does not exist')) {
        await checkSchema();
        return null;
      }
    }

    if (data) {
      const normalized = normalizeProfileRow(data as Record<string, unknown>, owner);
      if (normalized.is_banned) {
        await supabase.auth.signOut();
        setSession(null);
        setProfile(null);
        setNeedsProfileSetup(false);
        return null;
      }

      setProfile(normalized);
      setNeedsProfileSetup(isProfileIncomplete(normalized));

      const updateFields: Record<string, unknown> = { last_seen: new Date().toISOString() };
      if (owner && !Boolean((data as Record<string, unknown>).is_verified)) {
        updateFields.is_verified = true;
      }
      supabase
        .from('profiles')
        .update(updateFields)
        .eq('id', user.id)
        .then(() => {});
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

    const cleanName = metaName.trim();
    let cleanUsername = metaUsername.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24);
    if (cleanUsername.length < 3 && cleanName.length > 0 && user.email) {
      cleanUsername = await generateUniqueUsername(cleanName, user.email);
    }

    if (cleanUsername.length >= 3 && cleanName.length > 0) {
      const payload: Record<string, unknown> = {
        id: user.id,
        username: cleanUsername,
        display_name: cleanName,
        name: cleanName,
        full_name: cleanName,
        bio: preferred?.about || '',
        about: preferred?.about || '',
        date_of_birth: metaDob || '',
        avatar_url: metaAvatar || '',
        role: 'user',
        is_verified: owner,
        last_seen: new Date().toISOString(),
      };

      let { data: created, error: createErr } = await supabase
        .from('profiles')
        .upsert(payload, { onConflict: 'id' })
        .select('*')
        .single();

      if (createErr && createErr.message?.toLowerCase().includes('date_of_birth')) {
        const { date_of_birth: _ignored, ...fallbackPayload } = payload;
        const retry = await supabase
          .from('profiles')
          .upsert(fallbackPayload, { onConflict: 'id' })
          .select('*')
          .single();
        created = retry.data;
        createErr = retry.error;
      }

      if (!createErr && created) {
        const normalized = normalizeProfileRow(created as Record<string, unknown>, owner);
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
      setSession(newSession);
      if (completingSignupRef.current) {
        return;
      }
      if (newSession?.user) {
        setPendingVerificationEmail(null);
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

  useEffect(() => {
    if (!profile?.id) return;
    const touchLastSeen = () => {
      supabase
        .from('profiles')
        .update({ last_seen: new Date().toISOString() })
        .eq('id', profile.id)
        .then(() => {});
    };

    const timer = setInterval(touchLastSeen, 60_000);
    const onVisibility = () => {
      if (!document.hidden) touchLastSeen();
    };
    window.addEventListener('focus', touchLastSeen);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', touchLastSeen);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [profile?.id]);

  const sendSignupVerificationCode = async ({
    fullName,
    email,
    password,
    dateOfBirth,
  }: {
    fullName: string;
    email: string;
    password: string;
    dateOfBirth: string;
  }) => {
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName) {
      throw new Error('Full name is required.');
    }
    if (!isValidEmailAddress(cleanEmail)) {
      throw new Error('Please enter a valid email address (must contain @ and .).');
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

    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    });

    if (error) {
      throw new Error(formatRateLimitError(error.message));
    }

    const now = Date.now();
    pendingSignupMetaRef.current = {
      fullName: cleanName,
      email: cleanEmail,
      password,
      dateOfBirth,
    };
    otpSentAtRef.current = now;
    setOtpSentAt(now);
    setPendingVerificationEmail(cleanEmail);
  };

  const signInWithEmail = async ({
    email,
    password,
  }: {
    email: string;
    password: string;
  }): Promise<Profile | null> => {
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
      if (msg.includes('invalid login credentials')) {
        throw new Error('Incorrect email or password.');
      }
      if (msg.includes('email not confirmed')) {
        throw new Error('Please verify your email first before logging in.');
      }
      throw new Error(error.message);
    }

    setIsPasswordRecovery(false);
    return loadOrSyncUserProfile(data.user);
  };

  const verifyEmailOtp = async (email: string, code: string): Promise<Profile | null> => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanToken = code.replace(/\D/g, '');
    if (!cleanEmail) throw new Error('Email address is required.');
    if (cleanToken.length !== 6) {
      throw new Error('Wrong code, try again');
    }

    if (otpSentAtRef.current && Date.now() - otpSentAtRef.current > OTP_EXPIRY_MS) {
      throw new Error('Code expired, tap Resend');
    }

    completingSignupRef.current = true;
    try {
      const authResult = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanToken,
        type: 'email',
      });

      if (authResult.error || !authResult.data.user) {
        const errMsg = (authResult.error?.message || '').toLowerCase();
        const isExpiredOnly =
          (otpSentAtRef.current && Date.now() - otpSentAtRef.current > OTP_EXPIRY_MS) ||
          (errMsg.includes('expired') && !errMsg.includes('invalid'));
        throw new Error(isExpiredOnly ? 'Code expired, tap Resend' : 'Wrong code, try again');
      }

      let verifiedUser = authResult.data.user;
      const stashedMeta = pendingSignupMetaRef.current;
      let chosenUsername =
        typeof verifiedUser.user_metadata?.username === 'string'
          ? verifiedUser.user_metadata.username
          : '';

      if (stashedMeta) {
        if (!chosenUsername || chosenUsername.length < 3) {
          chosenUsername = await generateUniqueUsername(stashedMeta.fullName, cleanEmail);
        }
        const { data: updatedUserRes } = await supabase.auth.updateUser({
          password: stashedMeta.password,
          data: {
            username: chosenUsername,
            display_name: stashedMeta.fullName,
            name: stashedMeta.fullName,
            full_name: stashedMeta.fullName,
            date_of_birth: stashedMeta.dateOfBirth,
          },
        });
        if (updatedUserRes?.user) {
          verifiedUser = updatedUserRes.user;
        }
      }

      pendingSignupMetaRef.current = null;
      otpSentAtRef.current = null;
      setOtpSentAt(null);
      setPendingVerificationEmail(null);
      setSession(authResult.data.session ?? null);

      return await loadOrSyncUserProfile(verifiedUser, {
        username: chosenUsername || undefined,
        fullName: stashedMeta?.fullName,
        dateOfBirth: stashedMeta?.dateOfBirth,
      });
    } finally {
      completingSignupRef.current = false;
    }
  };

  const resendVerificationEmail = async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmailAddress(cleanEmail)) {
      throw new Error('Valid email address is required.');
    }

    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    });
    if (error) {
      throw new Error(formatRateLimitError(error.message));
    }

    const now = Date.now();
    otpSentAtRef.current = now;
    setOtpSentAt(now);
  };

  const sendPasswordReset = async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmailAddress(cleanEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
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
    const payload: Record<string, unknown> = {
      id: session.user.id,
      username: cleanUsername,
      display_name: cleanName,
      name: cleanName,
      full_name: cleanName,
      bio: about?.trim() || '',
      about: about?.trim() || '',
      avatar_url: avatarUrl,
      role: profile?.role || 'user',
      is_verified: owner || cleanUsername === 'brucebernard635',
      last_seen: new Date().toISOString(),
    };

    const { data: upserted, error } = await supabase
      .from('profiles')
      .upsert(payload, { onConflict: 'id' })
      .select('*')
      .single();

    if (error || !upserted) {
      throw new Error(error?.message || 'Could not save profile.');
    }

    const normalized = normalizeProfileRow(upserted as Record<string, unknown>, owner);
    setProfile(normalized);
    setNeedsProfileSetup(false);
    return normalized;
  };

  const clearPendingVerification = () => {
    pendingSignupMetaRef.current = null;
    otpSentAtRef.current = null;
    setOtpSentAt(null);
    setPendingVerificationEmail(null);
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    pendingSignupMetaRef.current = null;
    otpSentAtRef.current = null;
    setOtpSentAt(null);
    setSession(null);
    setProfile(null);
    setNeedsProfileSetup(false);
    setIsPasswordRecovery(false);
    setPendingVerificationEmail(null);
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

  const refreshProfile = async () => {
    if (session?.user) return loadOrSyncUserProfile(session.user);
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
        pendingVerificationEmail,
        otpSentAt,
        missingTables,
        checkSchema,
        sendSignupVerificationCode,
        signInWithEmail,
        verifyEmailOtp,
        resendVerificationEmail,
        sendPasswordReset,
        updateRecoveryPassword,
        completeProfileSetup,
        clearPendingVerification,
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
