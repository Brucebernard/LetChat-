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
import { isAtLeast18, isValidEmailAddress, useAuth } from '../../context/AuthContext';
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
    pendingVerificationEmail,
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
  } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<AuthScreenMode>('login');

  // Login & Shared Email/Password state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Sign Up Screen 1 state
  const [fullName, setFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [dateOfBirth, setDateOfBirth] = useState('');

  // Sign Up Screen 2 (6-digit OTP boxes + 60s countdown)
  const [codeDigits, setCodeDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [resendSeconds, setResendSeconds] = useState<number>(RESEND_COOLDOWN_SECONDS);
  const digitInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Forgot Password & Recovery state
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');

  // Onboarding Profile Setup fallback (for verified users without a profile row)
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

  // Focus first OTP box when entering verification step
  useEffect(() => {
    if (pendingVerificationEmail) {
      setCodeDigits(['', '', '', '', '', '']);
      setResendSeconds(RESEND_COOLDOWN_SECONDS);
      setTimeout(() => digitInputRefs.current[0]?.focus(), 50);
    }
  }, [pendingVerificationEmail]);

  // 60-second resend countdown timer
  useEffect(() => {
    if (!pendingVerificationEmail || resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pendingVerificationEmail, resendSeconds]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!isValidEmailAddress(loginEmail)) {
      setErrorMsg('Please enter a valid email address (must contain @ and .).');
      return;
    }
    if (!loginPassword) {
      setErrorMsg('Please enter your password.');
      return;
    }
    setSubmitting(true);
    try {
      await signInWithEmail({ email: loginEmail, password: loginPassword });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignupSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!fullName.trim()) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!isValidEmailAddress(signupEmail)) {
      setErrorMsg('Please enter a valid email address (must contain @ and .).');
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
      await sendSignupVerificationCode({
        fullName,
        email: signupEmail,
        password: signupPassword,
        dateOfBirth,
      });
      showToast('6-digit verification code sent to your email.', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDigitChange = (index: number, rawValue: string) => {
    const cleaned = rawValue.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...codeDigits];
      next[index] = '';
      setCodeDigits(next);
      return;
    }

    if (cleaned.length > 1) {
      const next = [...codeDigits];
      for (let i = 0; i < 6 && index + i < 6; i++) {
        next[index + i] = cleaned[i] || '';
      }
      setCodeDigits(next);
      const nextFocus = Math.min(5, index + cleaned.length);
      digitInputRefs.current[nextFocus]?.focus();
      return;
    }

    const next = [...codeDigits];
    next[index] = cleaned;
    setCodeDigits(next);
    if (index < 5) {
      digitInputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (codeDigits[index]) {
        const next = [...codeDigits];
        next[index] = '';
        setCodeDigits(next);
      } else if (index > 0) {
        const next = [...codeDigits];
        next[index - 1] = '';
        setCodeDigits(next);
        digitInputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      digitInputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      digitInputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setCodeDigits(next);
    digitInputRefs.current[Math.min(5, pasted.length)]?.focus();
  };

  const joinedCode = codeDigits.join('');

  const handleVerifyEmailCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingVerificationEmail) return;
    setErrorMsg('');
    if (joinedCode.length !== 6) {
      setErrorMsg('Wrong code, try again');
      return;
    }
    setSubmitting(true);
    try {
      await verifyEmailOtp(pendingVerificationEmail, joinedCode);
      showToast('Welcome to LetChat!', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Wrong code, try again');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendCode = async () => {
    if (!pendingVerificationEmail || resendSeconds > 0 || resending) return;
    setErrorMsg('');
    setResending(true);
    try {
      await resendVerificationEmail(pendingVerificationEmail);
      setCodeDigits(['', '', '', '', '', '']);
      setResendSeconds(RESEND_COOLDOWN_SECONDS);
      digitInputRefs.current[0]?.focus();
      showToast(`New verification code sent to ${pendingVerificationEmail}`, 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to resend code.');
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
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-[#0A0A0A] text-white relative overflow-hidden">
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-32 -left-24 w-80 h-80 rounded-full bg-[#7C3AED]/15 blur-[110px]" />
        <div className="absolute -bottom-36 -right-24 w-80 h-80 rounded-full bg-[#00E5FF]/12 blur-[110px]" />
      </div>

      <div className="relative z-10 w-full max-w-[400px] space-y-5">
        {/* Clean Minimal Brand Header */}
        <div className="text-center space-y-2">
          <LetChatLogo size={56} className="mx-auto" />
          <div className="flex items-center justify-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-white">LetChat</h1>
            <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-[#0A0A0A] text-[10px] font-extrabold tracking-widest">
              FLOW
            </span>
          </div>
          <p className="text-xs text-zinc-400">Private Messaging · Chronicles · 18+</p>
        </div>

        {/* Connectivity warning only when needed */}
        {(!connStatus.ok || missingTables.length > 0) && (
          <div className="rounded-2xl border border-white/10 bg-[#12121A]/90 p-3.5 text-xs space-y-2">
            <div className="flex items-start gap-2">
              {connStatus.ok ? (
                <Wifi size={15} className="text-[#00E5FF] shrink-0 mt-0.5" />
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
                    className="underline font-bold text-[#00E5FF] mt-1"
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
                <Database size={13} className="text-[#00E5FF]" />
                Setup SQL
              </button>
            </div>
          </div>
        )}

        {/* PASSWORD RECOVERY VIEW */}
        {isPasswordRecovery ? (
          <form
            onSubmit={handleRecoverySubmit}
            className="rounded-3xl border border-white/10 bg-[#12121A]/90 backdrop-blur-xl p-6 space-y-4 shadow-2xl"
          >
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
                className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF]"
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
                className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF]"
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
              className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-bold text-sm hover:opacity-95 disabled:opacity-50"
            >
              {submitting ? 'Updating...' : 'Save New Password'}
            </button>
          </form>
        ) : pendingVerificationEmail ? (
          /* SIGN UP SCREEN 2 — ENTER 6-DIGIT CODE */
          <form
            onSubmit={handleVerifyEmailCode}
            className="rounded-3xl border border-white/10 bg-[#12121A]/90 backdrop-blur-xl p-6 space-y-5 shadow-2xl text-center"
          >
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#00E5FF]/15 border border-[#00E5FF]/30 flex items-center justify-center text-[#00E5FF]">
              <Mail size={22} />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-lg font-extrabold text-white">Enter Verification Code</h2>
              <p className="text-xs text-zinc-300 leading-relaxed">
                We sent a 6-digit code to your email. Check your inbox and spam folder.
              </p>
              <p className="text-xs font-semibold text-[#00E5FF] truncate">
                {pendingVerificationEmail}
              </p>
            </div>

            {/* 6 Separate Digit Boxes */}
            <div className="flex items-center justify-center gap-2" role="group" aria-label="6-digit verification code">
              {codeDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    digitInputRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                  maxLength={6}
                  aria-label={`Digit ${idx + 1}`}
                  value={digit}
                  onChange={(e) => handleDigitChange(idx, e.target.value)}
                  onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                  onPaste={handleDigitPaste}
                  className="w-11 h-12 sm:w-12 sm:h-13 rounded-xl border border-white/15 bg-white/[0.06] text-center text-lg font-extrabold text-white outline-none focus:border-[#00E5FF] focus:ring-2 focus:ring-[#00E5FF]/30 transition"
                />
              ))}
            </div>

            {/* Timer / Resend */}
            <div className="text-xs">
              {resendSeconds > 0 ? (
                <p className="text-zinc-400">
                  Resend code in {resendSeconds} seconds
                </p>
              ) : (
                <button
                  type="button"
                  onClick={handleResendCode}
                  disabled={resending}
                  className="text-[#00E5FF] font-bold hover:underline min-h-[32px] px-2 disabled:opacity-50"
                >
                  {resending ? 'Sending new code...' : 'Resend Code'}
                </button>
              )}
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
                {errorMsg}
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="submit"
                disabled={submitting || joinedCode.length !== 6}
                className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-bold text-sm hover:opacity-95 disabled:opacity-50 transition"
              >
                {submitting ? 'Verifying...' : 'Verify & Enter LetChat'}
              </button>

              <button
                type="button"
                onClick={() => {
                  clearPendingVerification();
                  setCodeDigits(['', '', '', '', '', '']);
                  setErrorMsg('');
                  setMode('signup');
                }}
                className="w-full min-h-[40px] rounded-2xl text-xs font-semibold text-zinc-400 hover:text-white flex items-center justify-center gap-1.5"
              >
                <ArrowLeft size={14} /> Change Email
              </button>
            </div>
          </form>
        ) : session && needsProfileSetup ? (
          /* PROFILE SETUP FALLBACK (for verified accounts missing a profile row) */
          <div className="rounded-3xl border border-white/10 bg-[#12121A]/90 backdrop-blur-xl p-6 space-y-4 shadow-2xl">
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
                  className="relative w-18 h-18 rounded-3xl bg-white/5 border border-white/15 flex items-center justify-center overflow-hidden hover:border-[#00E5FF]/60 transition"
                >
                  {setupAvatarPreview ? (
                    <img
                      src={setupAvatarPreview}
                      alt="Avatar preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Camera size={22} className="text-[#00E5FF]" />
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
                  className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF]"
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
                  className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Bio</label>
                <input
                  type="text"
                  value={setupAbout}
                  onChange={(e) => setSetupAbout(e.target.value)}
                  placeholder="Hey there, I'm on LetChat FLOW"
                  className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF]"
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
                className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-bold text-sm flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50"
              >
                <CheckCircle2 size={16} />
                {submitting ? 'Saving...' : 'Enter LetChat'}
              </button>
            </form>
          </div>
        ) : (
          /* MAIN AUTH CARD: LOGIN / SIGN UP / FORGOT PASSWORD */
          <div className="rounded-3xl border border-white/10 bg-[#12121A]/90 backdrop-blur-xl p-6 space-y-5 shadow-2xl">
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
                      ? 'bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white shadow-sm'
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
                      ? 'bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white shadow-sm'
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
                    Enter your verified email to get a reset link
                  </p>
                </div>
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF]"
                  />
                </div>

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
                      className="text-xs font-semibold text-[#00E5FF] hover:underline"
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
                      className="w-full pl-3.5 pr-11 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF]"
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

                {errorMsg && (
                  <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-bold text-sm hover:opacity-95 disabled:opacity-50 transition"
                >
                  {submitting ? 'Signing in...' : 'Log In'}
                </button>
              </form>
            )}

            {mode === 'signup' && (
              <form onSubmit={handleSignupSendCode} className="space-y-3.5">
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
                    className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF]"
                  />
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
                      className="w-full pl-3.5 pr-11 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF]"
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
                    className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF] [color-scheme:dark]"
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
                  className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-bold text-sm hover:opacity-95 disabled:opacity-50 transition"
                >
                  {submitting ? 'Sending Code...' : 'Send Verification Code to My Email'}
                </button>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgotSubmit} className="space-y-3.5">
                {resetSent ? (
                  <div className="p-4 rounded-2xl bg-[#00E5FF]/10 border border-[#00E5FF]/25 text-center space-y-2">
                    <Lock size={20} className="mx-auto text-[#00E5FF]" />
                    <p className="text-xs text-zinc-200 leading-relaxed">
                      We sent a password reset link to{' '}
                      <span className="font-semibold text-[#00E5FF]">{forgotEmail}</span>. Check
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
                      className="w-full px-3.5 min-h-[44px] rounded-2xl border border-white/15 bg-white/5 text-sm text-white outline-none focus:border-[#00E5FF]"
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
                    className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-bold text-sm hover:opacity-95 disabled:opacity-50 transition"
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
                className="hover:text-[#00E5FF] transition"
              >
                Privacy Policy
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setShowRules(true)}
                className="hover:text-[#00E5FF] transition"
              >
                Community Rules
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
