import React, { useEffect, useRef, useState } from 'react';
import type { EmailOtpType } from '@supabase/supabase-js';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import LetChatLogo from '../LetChatLogo';

interface AuthCallbackViewProps {
  onComplete: (outcome: 'authenticated' | 'recovery' | 'login') => void;
}

const VALID_OTP_TYPES = new Set<EmailOtpType>([
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
]);

export default function AuthCallbackView({ onComplete }: AuthCallbackViewProps) {
  const { refreshProfile, setPasswordRecoveryMode } = useAuth();
  const [status, setStatus] = useState<'verifying' | 'success' | 'error'>('verifying');
  const [message, setMessage] = useState('Confirming your LetChat session...');
  const startedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  const refreshProfileRef = useRef(refreshProfile);
  const setPasswordRecoveryModeRef = useRef(setPasswordRecoveryMode);

  onCompleteRef.current = onComplete;
  refreshProfileRef.current = refreshProfile;
  setPasswordRecoveryModeRef.current = setPasswordRecoveryMode;

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    let unmounted = false;
    let redirectTimer: number | null = null;

    const finishSuccess = (outcome: 'authenticated' | 'recovery') => {
      if (unmounted) return;
      setStatus('success');
      setMessage(
        outcome === 'recovery'
          ? 'Email verified! Opening password reset...'
          : 'Email verified! Opening Chats...'
      );
      window.history.replaceState({}, '', '/');
      if (outcome === 'authenticated') {
        window.dispatchEvent(new CustomEvent('flow:land-on-chats'));
      }
      redirectTimer = window.setTimeout(() => {
        if (!unmounted) onCompleteRef.current(outcome);
      }, 300);
    };

    const failWithMessage = (errText: string) => {
      if (unmounted) return;
      setStatus('error');
      setMessage(errText);
    };

    const handleCallback = async () => {
      try {
        const searchParams = new URLSearchParams(window.location.search);
        const rawHash = window.location.hash.startsWith('#')
          ? window.location.hash.slice(1)
          : window.location.hash;
        const hashParams = new URLSearchParams(rawHash);

        const urlErrorDesc =
          searchParams.get('error_description') ||
          hashParams.get('error_description') ||
          searchParams.get('error') ||
          hashParams.get('error');

        if (urlErrorDesc) {
          failWithMessage(
            urlErrorDesc.replace(/\+/g, ' ') ||
              'This verification link has expired or was already used. Please request a new confirmation email.'
          );
          return;
        }

        const code = searchParams.get('code');
        const tokenHash = searchParams.get('token_hash') || hashParams.get('token_hash');
        const rawType = (searchParams.get('type') || hashParams.get('type') || '').toLowerCase();
        const accessToken = hashParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token');

        // Wait for Supabase client's detectSessionInUrl initialization first so PKCE codes are not exchanged twice
        let { data: sessionData, error: sessionErr } = await supabase.auth.getSession();

        if (!sessionData.session) {
          if (code) {
            const { data: exchangeData, error: exchangeErr } =
              await supabase.auth.exchangeCodeForSession(code);
            if (exchangeData?.session) {
              sessionData = { session: exchangeData.session };
            } else if (exchangeErr) {
              const retry = await supabase.auth.getSession();
              if (retry.data.session) {
                sessionData = retry.data;
              } else {
                sessionErr = exchangeErr;
              }
            }
          } else if (tokenHash && VALID_OTP_TYPES.has(rawType as EmailOtpType)) {
            const { data: otpData, error: otpErr } = await supabase.auth.verifyOtp({
              token_hash: tokenHash,
              type: rawType as EmailOtpType,
            });
            if (otpData?.session) {
              sessionData = { session: otpData.session };
            } else if (otpErr) {
              sessionErr = otpErr;
            }
          } else if (accessToken && refreshToken) {
            const { data: setSessionData, error: setSessionErr } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (setSessionData?.session) {
              sessionData = { session: setSessionData.session };
            } else if (setSessionErr) {
              sessionErr = setSessionErr;
            }
          }
        }

        if (!sessionData.session) {
          const fallbackSession = await supabase.auth.getSession();
          if (fallbackSession.data.session) {
            sessionData = fallbackSession.data;
          }
        }

        if (!sessionData.session?.user) {
          failWithMessage(
            sessionErr?.message ||
              'This verification link is invalid or has already expired. Please log in or request a new email.'
          );
          return;
        }

        if (rawType === 'recovery') {
          setPasswordRecoveryModeRef.current(true);
          finishSuccess('recovery');
          return;
        }

        await refreshProfileRef.current();
        finishSuccess('authenticated');
      } catch (err) {
        failWithMessage(
          err instanceof Error
            ? err.message
            : 'Unable to complete verification. Please try logging in.'
        );
      }
    };

    void handleCallback();

    return () => {
      unmounted = true;
      if (redirectTimer !== null) {
        window.clearTimeout(redirectTimer);
      }
    };
  }, []);

  const handleBackToLogin = () => {
    window.history.replaceState({}, '', '/');
    onComplete('login');
  };

  return (
    <div
      className="min-h-screen w-full flex flex-col items-center justify-center px-5 py-8 text-white relative overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 20% 15%, rgba(16, 185, 129, 0.18), transparent 45%), radial-gradient(circle at 80% 85%, rgba(5, 150, 105, 0.14), transparent 50%), #070B09',
      }}
    >
      <div
        className="w-full max-w-md rounded-[24px] p-7 text-center relative overflow-hidden"
        style={{
          background: 'rgba(18, 22, 20, 0.78)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 20px 50px rgba(0, 0, 0, 0.55)',
        }}
      >
        <div className="flex justify-center mb-5">
          <LetChatLogo size={64} />
        </div>

        {status === 'verifying' && (
          <div className="space-y-3">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 mx-auto">
              <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white">Verifying Your Account</h1>
            <p className="text-sm text-zinc-300 leading-relaxed">{message}</p>
          </div>
        )}

        {status === 'success' && (
          <div className="space-y-3">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 mx-auto">
              <CheckCircle2 className="w-6 h-6 text-emerald-400" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white">Welcome to LetChat</h1>
            <p className="text-sm text-emerald-200/90 leading-relaxed">{message}</p>
          </div>
        )}

        {status === 'error' && (
          <div className="space-y-4">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-red-500/15 border border-red-400/30 mx-auto">
              <AlertCircle className="w-6 h-6 text-red-400" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white">Verification Issue</h1>
            <p className="text-sm text-zinc-300 leading-relaxed">{message}</p>
            <button
              type="button"
              onClick={handleBackToLogin}
              className="w-full py-3.5 px-4 rounded-2xl font-semibold text-white flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
              style={{
                background: 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 8px 24px rgba(16,185,129,0.28)',
              }}
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Log In
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
