import React from 'react';
import { X, ShieldCheck, Lock, EyeOff, Flag, Trash2, AlertTriangle } from 'lucide-react';

interface PrivacyPolicyModalProps {
  open: boolean;
  onClose: () => void;
}

const PRIVACY_SECTIONS = [
  {
    icon: ShieldCheck,
    title: '1. 18+ Adult Community Eligibility',
    body: 'LetChat FLOW and Chronicles are built exclusively for adults aged 18 and older. By creating an account or posting in Chronicles, you confirm that you are at least 18 years old and will not upload explicit sexual content, minors, harassment, or harmful material.',
  },
  {
    icon: Lock,
    title: '2. Data We Collect & How It Is Used',
    body: 'We store only what is needed to run your account and real-time conversations: your verified email, date of birth (for 18+ verification), display name, @username, avatar, Chronicles posts (photos, videos, captions, sounds), and messages. Unfinished Chronicles drafts are saved locally on your device until you publish or delete them.',
  },
  {
    icon: AlertTriangle,
    title: '3. Original Content & External App Video Protection',
    body: 'Chronicles is for authentic, user-created photos and videos. If our uploader detects a video downloaded from an external social app (such as TikTok, Instagram Reels, CapCut, or YouTube Shorts), a warning is shown and the file is automatically removed from your device session before upload.',
  },
  {
    icon: Flag,
    title: '4. Blocking & Private Reporting Controls',
    body: 'You can Block or Report any user, Chronicle post, comment, or message at any time. Blocking immediately hides all posts, comments, and chats from that user. Reports are submitted privately to our moderation team without notifying the reported account.',
  },
  {
    icon: EyeOff,
    title: '5. Visibility, Downloads & Creator Attribution',
    body: 'Each Chronicle lets you choose who sees your post (Everyone, Friends, or Only Me). Media downloaded from Chronicles includes LetChat FLOW creator attribution so original creators remain credited.',
  },
  {
    icon: Trash2,
    title: '6. Account Deletion & Data Control',
    body: 'You remain in full control of your data. You can edit your profile, delete any Chronicle post or comment at any time, or permanently delete your account and associated records directly from Profile Settings.',
  },
];

export default function PrivacyPolicyModal({ open, onClose }: PrivacyPolicyModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-policy-heading"
    >
      <div className="bg-[#12121A] text-white border border-white/15 rounded-3xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <header className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 flex items-center justify-center text-[#00E5FF] shrink-0">
              <ShieldCheck size={20} />
            </div>
            <div className="min-w-0">
              <h2 id="privacy-policy-heading" className="font-extrabold text-base sm:text-lg truncate">
                Privacy Policy &amp; 18+ Safety
              </h2>
              <p className="text-xs text-zinc-400">
                LetChat FLOW · Effective December 2026
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-300 hover:text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
            aria-label="Close Privacy Policy"
          >
            <X size={20} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 text-sm text-zinc-200 leading-relaxed">
            <p className="font-bold text-white mb-1">18+ Community Notice</p>
            <p className="text-zinc-300">
              LetChat FLOW provides private messaging, HD calls, and Chronicles for adults aged 18+. We prioritize transparent privacy, zero tolerance for external spam, and instant user-controlled blocking and reporting.
            </p>
          </div>

          <div className="space-y-3">
            {PRIVACY_SECTIONS.map((sec) => {
              const Icon = sec.icon;
              return (
                <section
                  key={sec.title}
                  className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-1.5"
                >
                  <h3 className="font-bold text-sm text-white flex items-center gap-2">
                    <Icon size={16} className="text-[#00E5FF] shrink-0" />
                    <span>{sec.title}</span>
                  </h3>
                  <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                    {sec.body}
                  </p>
                </section>
              );
            })}
          </div>
        </div>

        <footer className="p-4 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-bold text-sm hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
          >
            I Understand
          </button>
        </footer>
      </div>
    </div>
  );
}
