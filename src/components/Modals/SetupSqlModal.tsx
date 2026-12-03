import React, { useMemo, useState } from 'react';
import { X, Copy, Check, Mail, Database, History } from 'lucide-react';
import { CHAT_MIGRATION_SQL, SETUP_SQL } from '../../setupSql';
import { copyToClipboard } from '../../utils/mediaUtils';
import {
  buildVerificationCodeEmailHtml,
  LETCHAT_CONFIRM_EMAIL_SUBJECT,
  LETCHAT_LOGIN_CODE_SUBJECT,
  RESEND_SMTP_SETTINGS,
} from '../../utils/emailTemplates';

interface SetupSqlModalProps {
  open: boolean;
  onClose: () => void;
  defaultTab?: 'sql' | 'recover' | 'smtp';
}

export default function SetupSqlModal({
  open,
  onClose,
  defaultTab = 'sql',
}: SetupSqlModalProps) {
  const [tab, setTab] = useState<'sql' | 'recover' | 'smtp'>(defaultTab);
  const [copied, setCopied] = useState(false);

  const codeTemplateHtml = useMemo(
    () => buildVerificationCodeEmailHtml('{{ .Token }}'),
    []
  );

  if (!open) return null;

  const copyActive = async () => {
    const content =
      tab === 'sql'
        ? SETUP_SQL
        : tab === 'recover'
          ? CHAT_MIGRATION_SQL
          : codeTemplateHtml;
    const ok = await copyToClipboard(content);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#111118] text-white border border-white/10 rounded-3xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 gap-2">
          <div>
            <h3 className="font-bold text-base">
              {tab === 'sql'
                ? 'Supabase Database Setup SQL'
                : tab === 'recover'
                  ? 'Recover Old Chats & Merge Account SQL'
                  : 'Resend SMTP & 6-Digit Code Template'}
            </h3>
            <p className="text-xs text-zinc-400">
              {tab === 'sql'
                ? 'Run full schema + safe migration in Supabase SQL Editor'
                : tab === 'recover'
                  ? 'Safely moves all chats, messages & Chronicles from @letchat.app to @gmail.com'
                  : 'Paste this 6-digit {{ .Token }} template into Supabase Auth -> Email Templates'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={copyActive}
              className="flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-gradient-to-r from-[#34D399] via-[#10B981] to-[#059669] text-white text-xs font-semibold hover:brightness-110 whitespace-nowrap"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied
                ? 'Copied'
                : tab === 'sql'
                  ? 'Copy Full SQL'
                  : tab === 'recover'
                    ? 'Copy Recovery SQL'
                    : 'Copy 6-Digit Template'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/10"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="px-4 py-2 border-b border-white/10 flex flex-wrap gap-2 bg-white/[0.02]">
          <button
            type="button"
            onClick={() => {
              setTab('sql');
              setCopied(false);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              tab === 'sql'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Database size={13} /> Database SQL
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('recover');
              setCopied(false);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              tab === 'recover'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <History size={13} /> Recover Old Chats SQL
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('smtp');
              setCopied(false);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              tab === 'smtp'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Mail size={13} /> 6-Digit Code &amp; Resend SMTP
          </button>
        </div>

        {tab === 'sql' ? (
          <pre className="p-4 text-[11px] leading-relaxed overflow-auto font-mono bg-[#0A0A0A] text-zinc-200">
            {SETUP_SQL}
          </pre>
        ) : tab === 'recover' ? (
          <pre className="p-4 text-[11px] leading-relaxed overflow-auto font-mono bg-[#0A0A0A] text-zinc-200">
            {CHAT_MIGRATION_SQL}
          </pre>
        ) : (
          <div className="p-4 overflow-auto space-y-4 bg-[#0A0A0A] text-xs">
            <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/5 p-3.5 space-y-2">
              <p className="font-bold text-emerald-300">
                1. Supabase Auth → Custom SMTP (Resend)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono text-zinc-200">
                <div className="p-2 rounded-xl bg-white/5">
                  <span className="text-zinc-400">Host:</span> {RESEND_SMTP_SETTINGS.host}
                </div>
                <div className="p-2 rounded-xl bg-white/5">
                  <span className="text-zinc-400">Port:</span> {RESEND_SMTP_SETTINGS.port} (SSL)
                </div>
                <div className="p-2 rounded-xl bg-white/5">
                  <span className="text-zinc-400">Username:</span> {RESEND_SMTP_SETTINGS.username}
                </div>
                <div className="p-2 rounded-xl bg-white/5">
                  <span className="text-zinc-400">Password:</span> Your Resend API Key
                </div>
              </div>
              <p className="text-[11px] text-zinc-300 leading-relaxed">
                Paste the HTML below into both{' '}
                <strong className="text-white">Confirm signup</strong> and{' '}
                <strong className="text-white">Magic Link</strong> in Supabase Auth → Email Templates
                so emails send a <strong className="text-emerald-300">6-digit code</strong> ({' '}
                <code>{'{{ .Token }}'}</code> ) instead of a confirmation link.
              </p>
            </div>

            <div className="space-y-1.5">
              <p className="font-bold text-white">
                2. Email Subjects:{' '}
                <span className="text-emerald-300">{LETCHAT_CONFIRM_EMAIL_SUBJECT}</span> ·{' '}
                <span className="text-emerald-300">{LETCHAT_LOGIN_CODE_SUBJECT}</span>
              </p>
              <pre className="p-3 rounded-2xl border border-white/10 text-[11px] leading-relaxed overflow-auto font-mono bg-[#111118] text-zinc-200 max-h-72">
                {codeTemplateHtml}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
