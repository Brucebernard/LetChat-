import React, { useState } from 'react';
import { X, Flag, CheckCircle2, Ban } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { toggleBlockUser, getChatPrefs } from '../../utils/chatPrefsStorage';
import { ReportTarget } from '../../types';

const REASONS = ['Spam', 'Harassment', 'Hate Speech', 'Nudity / 18+ Violation', 'Scam', 'External Spam / Fake', 'Other'];

interface ReportModalProps {
  target: ReportTarget | null;
  onClose: () => void;
}

export default function ReportModal({ target, onClose }: ReportModalProps) {
  const { profile } = useAuth();
  const [reason, setReason] = useState('Spam');
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  if (!target) return null;

  const canBlockAuthor = Boolean(
    profile?.id && target.reportedUserId && target.reportedUserId !== profile.id
  );
  const alreadyBlocked =
    canBlockAuthor &&
    getChatPrefs(profile?.id).blockedUserIds.includes(target.reportedUserId!);

  const submitReport = async () => {
    if (!profile) return;
    setSubmitting(true);
    try {
      const fullReason = details.trim() ? `${reason}: ${details.trim()}` : reason;
      await supabase.from('reports').insert({
        reporter_id: profile.id,
        reported_user_id: target.reportedUserId || null,
        content_type: target.contentType,
        content_id: String(target.contentId),
        content_text: (target.contentText || '').slice(0, 500),
        reason: fullReason,
        status: 'pending',
      });

      if (target.contentType === 'message' && target.contentId) {
        const { count } = await supabase
          .from('reports')
          .select('*', { count: 'exact', head: true })
          .eq('content_type', 'message')
          .eq('content_id', String(target.contentId));
        if (typeof count === 'number') {
          await supabase
            .from('messages')
            .update({ report_count: count })
            .eq('id', target.contentId);
        }
      }

      if (canBlockAuthor && alsoBlock && !alreadyBlocked && target.reportedUserId) {
        toggleBlockUser(profile.id, target.reportedUserId);
      }

      setDone(true);
      setTimeout(() => {
        setDone(false);
        setDetails('');
        setAlsoBlock(false);
        onClose();
      }, 1300);
    } finally {
      setSubmitting(false);
    }
  };

  const labelType = target.contentType === 'moment' ? 'chronicle' : target.contentType.replace('_', ' ');

  return (
    <div className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#12121A] text-white border border-white/10 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2 text-red-400 font-bold">
            <Flag size={18} />
            <span className="capitalize">Report {labelType}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/10"
            aria-label="Close report modal"
          >
            <X size={18} />
          </button>
        </div>

        {done ? (
          <div className="p-6 text-center space-y-2">
            <CheckCircle2 size={36} className="mx-auto text-[#00E5FF]" />
            <p className="font-semibold">Report Submitted Privately</p>
            <p className="text-xs text-zinc-400">
              Our moderation team will review this. The reported user is not notified.
            </p>
          </div>
        ) : (
          <div className="p-4 space-y-3">
            <p className="text-xs text-zinc-300">Why are you reporting this?</p>
            <div className="grid grid-cols-2 gap-2">
              {REASONS.map((r) => (
                <button
                  type="button"
                  key={r}
                  onClick={() => setReason(r)}
                  className={`px-3 min-h-[44px] rounded-xl text-xs font-medium border text-left transition ${
                    reason === r
                      ? 'bg-red-600 text-white border-red-600'
                      : 'border-white/10 bg-white/[0.03] text-zinc-200 hover:bg-white/[0.08]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Optional extra context..."
              className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white outline-none focus:border-[#00E5FF]"
            />
            {canBlockAuthor && !alreadyBlocked && (
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-zinc-200 cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={alsoBlock}
                  onChange={(e) => setAlsoBlock(e.target.checked)}
                  className="w-4 h-4 accent-red-500 shrink-0"
                />
                <Ban size={14} className="text-red-400 shrink-0" />
                <span>Also block this user and hide all their posts</span>
              </label>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={submitReport}
              className="w-full min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold text-sm disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
