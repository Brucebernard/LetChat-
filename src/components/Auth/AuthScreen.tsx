import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Wifi,
  WifiOff,
  RefreshCw,
  Database,
  AlertTriangle,
  Mail,
  Camera,
  CheckCircle2,
  ArrowLeft,
  Eye,
  EyeOff,
  LogOut,
  Lock,
} from 'lucide-react';
import LetChatLogo from '../LetChatLogo';
import { SUPABASE_URL, pingSupabase } from '../../supabaseClient';
import {
  isAtLeast18,
  isBlockedSyntheticEmail,
  isValidEmailAddress,
  useAuth,
} from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import SetupSqlModal from '../Modals/SetupSqlModal';
import RulesModal from '../Modals/RulesModal';
import PrivacyPolicyModal from '../Modals/PrivacyPolicyModal';

type AuthScreenMode = 'login' | 'signup' | 'forgot';

const RESEND_COOLDOWN_SECONDS = 60;

export default function AuthScreen() {
  const {
    session,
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
    verifyEmailOtpCode,
    resendConfirmationEmail,
    sendPasswordReset,
    updateRecoveryPassword,
    completeProfileSetup,
    clearPendingConfirmation,
    signOut,
  } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<AuthScreenMode>('login');

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [emailCodeMode, setEmailCodeMode] = useState(false);
  const [emailCodeSending, setEmailCodeSending] = useState(false);

  // Sign Up state
  const [fullName, setFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [dateOfBirth, setDateOfBirth] = useState('');

  // 6-digit verification code & cooldown state
  const [otpCode, setOtpCode] = useState('');
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [resendSeconds, setResendSeconds] = useState<number>(0);
  const [resendStatusMsg, setResendStatusMsg] = useState('');

  // Forgot Password & Recovery state
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');

  // Onboarding Profile Setup fallback (for confirmed accounts missing a profile row)
  const [setupName, setSetupName] = useState('');
  const [setupUsername, setSetupUsername] = useState('');
  const [setupAbout, setSetupAbout] = useState('');
  const [setupAvatar, setSetupAvatar] = useState<File | null>(null);
  const [setupAvatarPreview, setSetupAvatarPreview] = useState<string>('');
  const setupAvatarInputRef = useRef<HTMLInputElement | null>(null);

  const [connStatus, setConnStatus] = useState<{
    checking: boolean;
    ok: boolean;
    error: string | null;
    latency: number | null;
  }>({ checking: true, ok: false, error: null, latency: null });
  const [showSql, setShowSql] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const max18Dob = useMemo(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 18);
    return d.toISOString().slice(0, 10);
  }, []);

  const verifyConnection = async () => {
    setConnStatus((s) => ({ ...s, checking: true }));
    const res = await pingSupabase();
    setConnStatus({ checking: false, ok: res.ok, error: res.error, latency: res.latency });
    if (res.ok) await checkSchema();
  };

  useEffect(() => {
    verifyConnection();
  }, []);

  useEffect(() => {
    return () => {
      if (setupAvatarPreview) URL.revokeObjectURL(setupAvatarPreview);
    };
  }, [setupAvatarPreview]);

  // Sync cooldown whenever confirmationSentAt updates (0s if user reached screen from unconfirmed login)
  useEffect(() => {
    if (!pendingConfirmationEmail) {
      setResendSeconds(0);
      setResendStatusMsg('');
      setOtpCode('');
      return;
    }
    if (!confirmationSentAt) {
      setResendSeconds(0);
      return;
    }
    const elapsed = Math.floor((Date.now() - confirmationSentAt) / 1000);
    setResendSeconds(Math.max(0, RESEND_COOLDOWN_SECONDS - elapsed));
  }, [pendingConfirmationEmail, confirmationSentAt]);

  useEffect(() => {
    if (!pendingConfirmationEmail || resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pendingConfirmationEmail, resendSeconds]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setResendStatusMsg('');
    if (!isValidEmailAddress(loginEmail)) {
      setErrorMsg('Please enter a valid email address (must contain @ and .).');
      return;
    }

    if (emailCodeMode) {
      setEmailCodeSending(true);
      try {
        await sendLoginVerificationCode(loginEmail);
        setOtpCode('');
        showToast('6-digit verification code sent! Check your email.', 'success');
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to send 6-digit verification code.'
        );
      } finally {
        setEmailCodeSending(false);
      }
      return;
    }

    if (!loginPassword) {
      setErrorMsg('Please enter your password.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await signInWithEmail({ email: loginEmail, password: loginPassword });
      if (result.needsEmailConfirmation) {
        setErrorMsg('');
        setOtpCode('');
        showToast('Enter the 6-digit verification code sent to your email.', 'info');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setResendStatusMsg('');

    if (!fullName.trim()) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!isValidEmailAddress(signupEmail)) {
      setErrorMsg('Please enter a valid real email address (e.g. Gmail, Yahoo, iCloud).');
      return;
    }
    if (isBlockedSyntheticEmail(signupEmail)) {
      setErrorMsg(
        'Please use a real email address (like Gmail, Yahoo, or iCloud). Fake @letchat.app emails are not allowed.'
      );
      return;
    }
    if (signupPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters.');
      return;
    }
    if (!dateOfBirth) {
      setErrorMsg('Please enter your date of birth.');
      return;
    }
    if (!isAtLeast18(dateOfBirth)) {
      setErrorMsg('You must be at least 18 years old to join LetChat.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await signUpWithEmail({
        fullName,
        email: signupEmail,
        password: signupPassword,
        dateOfBirth,
      });
      if (res.confirmedImmediately) {
        showToast('Welcome to LetChat!', 'success');
      } else {
        setOtpCode('');
        showToast('6-digit verification code sent! Check your inbox.', 'success');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingConfirmationEmail || verifyingCode) return;
    setErrorMsg('');
    setResendStatusMsg('');
    const digits = otpCode.replace(/\D/g, '');
    if (digits.length !== 6) {
      setErrorMsg('Please enter all 6 digits of your verification code.');
      return;
    }
    setVerifyingCode(true);
    try {
      await verifyEmailOtpCode({
        email: pendingConfirmationEmail,
        code: digits,
        flow: pendingVerificationFlow || undefined,
      });
      showToast('Verified! Opening Chats...', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid or expired 6-digit code.');
    } finally {
      setVerifyingCode(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!pendingConfirmationEmail || resendSeconds > 0 || resending) return;
    setErrorMsg('');
    setResendStatusMsg('');
    setResending(true);
    try {
      const result = await resendConfirmationEmail(
        pendingConfirmationEmail,
        pendingVerificationFlow || undefined
      );
      if (result.alreadyConfirmed) {
        setResendStatusMsg('Your email is already verified! Sending a 6-digit sign-in code instead...');
        await sendLoginVerificationCode(pendingConfirmationEmail);
        setResendSeconds(RESEND_COOLDOWN_SECONDS);
        setResendStatusMsg(`New 6-digit sign-in code sent to ${pendingConfirmationEmail}.`);
        showToast('6-digit sign-in code sent!', 'success');
        return;
      }
      setResendSeconds(RESEND_COOLDOWN_SECONDS);
      setResendStatusMsg(`6-digit verification code resent to ${pendingConfirmationEmail}.`);
      showToast('6-digit verification code resent!', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to resend verification code.');
    } finally {
      setResending(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!isValidEmailAddress(forgotEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    setSubmitting(true);
    try {
      await sendPasswordReset(forgotEmail);
      setResetSent(true);
      showToast('Password reset link sent to your email.', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send reset link.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (recoveryPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters.');
      return;
    }
    if (recoveryPassword !== recoveryConfirm) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await updateRecoveryPassword(recoveryPassword);
      showToast('Password updated! Signed in to LetChat.', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      await completeProfileSetup({
        fullName: setupName,
        username: setupUsername,
        about: setupAbout,
        avatarFile: setupAvatar,
      });
      showToast('Welcome to LetChat!', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save profile.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 liquid-glass-backdrop-dark text-white relative overflow-hidden">
      <div className="relative z-10 w-full max-w-[400px] space-y-5">
        {/* Clean Minimal Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-block rounded-full p-[2px] letchat-avatar-emerald-ring">
            <LetChatLogo size={56} className="rounded-full" />
          </div>
          <div className="flex items-center justify-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-white">LetChat</h1>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[10px] font-extrabold tracking-widest">
              FLOW
            </span>
          </div>
          <p className="text-xs text-zinc-400">Private Messaging · Chronicles · 18+</p>
        </div>

        {/* Connectivity warning only when needed */}
        {(!connStatus.ok || missingTables.length > 0) && (
          <div className="liquid-glass-card p-3.5 text-xs space-y-2">
            <div className="flex items-start gap-2">
              {connStatus.ok ? (
                <Wifi size={15} className="text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <WifiOff size={15} className="text-red-400 shrink-0 mt-0.5" />
              )}
              <span className="text-zinc-300 break-words">
                {connStatus.checking
                  ? 'Connecting...'
                  : connStatus.ok
                    ? 'Connected'
                    : `Connection issue (${SUPABASE_URL}): ${connStatus.error}`}
              </span>
            </div>

            {missingTables.length > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-semibold">
                    Missing database tables: {missingTables.join(', ')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowSql(true)}
                    className="underline font-bold text-emerald-400 mt-1"
                  >
                    Open Setup SQL
                  </button>
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={verifyConnection}
                className="flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold"
              >
                <RefreshCw size={13} className={connStatus.checking ? 'animate-spin' : ''} />
                Retry
              </button>
              <button
                type="button"
                onClick={() => setShowSql(true)}
                className="flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl border border-white/15 hover:bg-white/10 text-xs font-semibold"
              >
                <Database size={13} className="text-emerald-400" />
                Setup &amp; SMTP
              </button>
            </div>
          </div>
        )}

        {/* PASSWORD RECOVERY VIEW */}
        {isPasswordRecovery ? (
          <form onSubmit={handleRecoverySubmit} className="liquid-glass-card p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-lg font-extrabold text-white">Set New Password</h2>
              <p className="text-xs text-zinc-400">
                Choose a new password with at least 8 characters.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                New Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={recoveryPassword}
                onChange={(e) => setRecoveryPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Confirm Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={recoveryConfirm}
                onChange={(e) => setRecoveryConfirm(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400"
              />
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-bold text-sm hover:brightness-110 disabled:opacity-50"
            >
              {submitting ? 'Updating...' : 'Save New Password'}
            </button>
          </form>
        ) : pendingConfirmationEmail ? (
          /* 6-DIGIT EMAIL VERIFICATION CODE SCREEN (Sign Up & Sign In) */
          <form
            onSubmit={handleVerifyCodeSubmit}
            className="liquid-glass-card p-6 space-y-5 text-center"
          >
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-400 shadow-[0_0_24px_rgba(16,185,129,0.28)]">
              <Mail size={26} />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xl font-extrabold text-white tracking-tight">
                {pendingVerificationFlow === 'login'
                  ? 'Enter 6-Digit Sign-In Code'
                  : 'Enter 6-Digit Verification Code'}
              </h2>
              <p className="text-xs text-zinc-300 leading-relaxed">
                We sent a <strong className="text-white">6-digit code</strong> to{' '}
                <span className="font-bold text-emerald-400 break-all">
                  {pendingConfirmationEmail}
                </span>
                . Enter it below to go straight to Chats.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-[11px] font-bold uppercase tracking-widest text-zinc-400">
                6-Digit Verification Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                autoFocus
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full px-4 min-h-[56px] rounded-2xl border border-emerald-400/45 bg-white/[0.06] text-center font-mono text-2xl font-black tracking-[0.45em] text-emerald-300 placeholder:text-zinc-600 outline-none focus:border-emerald-400"
              />
              <p className="text-[11px] text-zinc-400">
                Check your inbox and spam folder for your 6-digit code (no link required).
              </p>
            </div>

            {resendStatusMsg && (
              <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-xs font-medium">
                {resendStatusMsg}
              </div>
            )}

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
                {errorMsg}
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="submit"
                disabled={verifyingCode || otpCode.length !== 6}
                className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-[#34D399] via-[#10B981] to-[#059669] border border-white/30 text-white font-extrabold text-sm shadow-[0_8px_22px_-4px_rgba(16,185,129,0.55)] hover:brightness-110 disabled:opacity-55 transition"
              >
                {verifyingCode ? 'Verifying Code...' : 'Verify & Open Chats'}
              </button>

              <button
                type="button"
                onClick={handleResendConfirmation}
                disabled={resending || resendSeconds > 0}
                className="w-full min-h-[44px] rounded-2xl border border-emerald-400/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-bold text-emerald-300 disabled:opacity-55 transition"
              >
                {resending
                  ? 'Sending 6-Digit Code...'
                  : resendSeconds > 0
                    ? `Resend 6-Digit Code (${resendSeconds}s)`
                    : 'Resend 6-Digit Code'}
              </button>

              <button
                type="button"
                onClick={() => {
                  const remembered = pendingConfirmationEmail;
                  clearPendingConfirmation();
                  setOtpCode('');
                  setErrorMsg('');
                  setResendStatusMsg('');
                  if (remembered) setLoginEmail(remembered);
                  setMode('login');
                }}
                className="w-full min-h-[42px] rounded-2xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-semibold text-zinc-200 flex items-center justify-center gap-1.5 transition"
              >
                <ArrowLeft size={14} /> Back to Log In
              </button>
            </div>
          </form>
        ) : session && needsProfileSetup ? (
          /* PROFILE SETUP FALLBACK (for confirmed accounts missing a profile row) */
          <div className="liquid-glass-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-white">Finish Your Profile</h2>
                <p className="text-xs text-zinc-400">Add your display name and @username</p>
              </div>
              <button
                type="button"
                onClick={() => signOut()}
                className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10"
                title="Sign out"
              >
                <LogOut size={16} />
              </button>
            </div>

            <form onSubmit={handleCompleteProfile} className="space-y-3.5">
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setupAvatarInputRef.current?.click()}
                  className="relative w-18 h-18 rounded-3xl bg-white/5 border border-white/15 flex items-center justify-center overflow-hidden hover:border-emerald-400/60 transition"
                >
                  {setupAvatarPreview ? (
                    <img
                      src={setupAvatarPreview}
                      alt="Avatar preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Camera size={22} className="text-emerald-400" />
                  )}
                </button>
                <input
                  ref={setupAvatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setSetupAvatar(f);
                      setSetupAvatarPreview(URL.createObjectURL(f));
                    }
                  }}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Username</label>
                <input
                  type="text"
                  required
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                  placeholder="e.g. kofi_flow"
                  className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Bio</label>
                <input
                  type="text"
                  value={setupAbout}
                  onChange={(e) => setSetupAbout(e.target.value)}
                  placeholder="Hey there, I'm on LetChat FLOW"
                  className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400"
                />
              </div>

              {errorMsg && (
                <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#34D399] via-[#10B981] to-[#059669] text-white font-bold text-sm flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-50"
              >
                <CheckCircle2 size={16} />
                {submitting ? 'Saving...' : 'Enter LetChat'}
              </button>
            </form>
          </div>
        ) : (
          /* MAIN AUTH CARD: LOGIN / SIGN UP / FORGOT PASSWORD */
          <div className="liquid-glass-card p-6 space-y-5">
            {mode !== 'forgot' ? (
              <div className="grid grid-cols-2 p-1 rounded-2xl bg-white/[0.04] border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg('');
                  }}
                  className={`min-h-[40px] rounded-xl text-xs font-bold transition ${
                    mode === 'login'
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Log In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setErrorMsg('');
                  }}
                  className={`min-h-[40px] rounded-xl text-xs font-bold transition ${
                    mode === 'signup'
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Sign Up
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setResetSent(false);
                    setErrorMsg('');
                  }}
                  className="p-2 -ml-1 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10"
                  aria-label="Back to Log In"
                >
                  <ArrowLeft size={18} />
                </button>
                <div>
                  <h2 className="text-base font-extrabold text-white">Reset Password</h2>
                  <p className="text-[11px] text-zinc-400">
                    Enter your confirmed email to get a reset link
                  </p>
                </div>
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                    Real Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400"
                  />
                </div>

                {!emailCodeMode && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold text-zinc-300">Password</label>
                      <button
                        type="button"
                        onClick={() => {
                          setForgotEmail(loginEmail);
                          setResetSent(false);
                          setErrorMsg('');
                          setMode('forgot');
                        }}
                        className="text-xs font-semibold text-emerald-400 hover:underline"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showLoginPassword ? 'text' : 'password'}
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full pl-3.5 pr-11 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-zinc-400 hover:text-white"
                        aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                      >
                        {showLoginPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                )}

                {errorMsg && (
                  <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || emailCodeSending}
                  className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#34D399] via-[#10B981] to-[#059669] text-white font-bold text-sm shadow-[0_8px_20px_-6px_rgba(16,185,129,0.5)] hover:brightness-110 disabled:opacity-50 transition"
                >
                  {emailCodeMode
                    ? emailCodeSending
                      ? 'Sending 6-Digit Code...'
                      : 'Send 6-Digit Sign-In Code'
                    : submitting
                      ? 'Signing in...'
                      : 'Log In'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEmailCodeMode((v) => !v);
                    setErrorMsg('');
                  }}
                  className="w-full min-h-[40px] rounded-2xl border border-emerald-400/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5 transition"
                >
                  <Mail size={14} />
                  {emailCodeMode ? 'Use Password Instead' : 'Sign in with 6-Digit Email Code'}
                </button>
              </form>
            )}

            {mode === 'signup' && (
              <form onSubmit={handleSignupSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                    Real Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400"
                  />
                  <p className="text-[11px] text-zinc-400 mt-1">
                    Use a real inbox (Gmail, Yahoo, iCloud, etc.). Fake @letchat.app emails are disabled.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showSignupPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="w-full pl-3.5 pr-11 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSignupPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-zinc-400 hover:text-white"
                      aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                    >
                      {showSignupPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                    Date of Birth <span className="text-zinc-500 font-normal">(18+ only)</span>
                  </label>
                  <input
                    type="date"
                    required
                    max={max18Dob}
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400 [color-scheme:dark]"
                  />
                </div>

                {errorMsg && (
                  <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#34D399] via-[#10B981] to-[#059669] text-white font-bold text-sm shadow-[0_8px_20px_-6px_rgba(16,185,129,0.5)] hover:brightness-110 disabled:opacity-50 transition"
                >
                  {submitting ? 'Creating Account...' : 'Create Account'}
                </button>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgotSubmit} className="space-y-3.5">
                {resetSent ? (
                  <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-400/30 text-center space-y-2">
                    <Lock size={20} className="mx-auto text-emerald-400" />
                    <p className="text-xs text-zinc-200 leading-relaxed">
                      We sent a password reset link to{' '}
                      <span className="font-semibold text-emerald-400">{forgotEmail}</span>. Check
                      your inbox and spam folder.
                    </p>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                )}

                {errorMsg && (
                  <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
                    {errorMsg}
                  </div>
                )}

                {!resetSent && (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#34D399] via-[#10B981] to-[#059669] text-white font-bold text-sm hover:brightness-110 disabled:opacity-50 transition"
                  >
                    {submitting ? 'Sending Link...' : 'Send Reset Link'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setResetSent(false);
                    setErrorMsg('');
                  }}
                  className="w-full min-h-[40px] rounded-2xl border border-white/10 hover:bg-white/5 text-xs font-semibold text-zinc-300"
                >
                  Back to Log In
                </button>
              </form>
            )}

            <div className="pt-3 border-t border-white/10 flex items-center justify-center gap-3 text-[11px] text-zinc-400">
              <button
                type="button"
                onClick={() => setShowPrivacy(true)}
                className="hover:text-emerald-400 transition"
              >
                Privacy Policy
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setShowRules(true)}
                className="hover:text-emerald-400 transition"
              >
                Community Rules
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setShowSql(true)}
                className="hover:text-emerald-400 transition"
              >
                SMTP Setup
              </button>
            </div>
          </div>
        )}
      </div>

      <SetupSqlModal open={showSql} onClose={() => setShowSql(false)} />
      <RulesModal open={showRules} onClose={() => setShowRules(false)} />
      <PrivacyPolicyModal open={showPrivacy} onClose={() => setShowPrivacy(false)} />
    </div>
  );
}
