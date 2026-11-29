import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Disc3, Music2, Pause, Play, Search, Check, X, Volume2 } from 'lucide-react';
import musicLibraryJson from '../../../music-library.json';
import { supabase } from '../../supabaseClient';
import { fetchOriginalSounds } from '../../utils/originalSoundService';

export interface MusicTrack {
  id: string;
  artist: string;
  title: string;
  category: string;
  cover: string;
  previewUrl: string;
  duration: number;
  source?: string;
  license?: string;
  soundId?: string;
  creatorId?: string;
  useCount?: number;
  isOriginalSound?: boolean;
}

interface MusicPickerSheetProps {
  open: boolean;
  selectedTrackId?: string | null;
  onClose: () => void;
  onUseTrack: (track: MusicTrack) => void;
}

const ALL_TRACKS: MusicTrack[] = Array.isArray((musicLibraryJson as { tracks?: unknown }).tracks)
  ? ((musicLibraryJson as { tracks: MusicTrack[] }).tracks)
  : [];

export default function MusicPickerSheet({
  open,
  selectedTrackId,
  onClose,
  onUseTrack,
}: MusicPickerSheetProps) {
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('Trending');
  const [originalSoundTracks, setOriginalSoundTracks] = useState<MusicTrack[]>([]);
  const [remoteTracks, setRemoteTracks] = useState<MusicTrack[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [previewModeId, setPreviewModeId] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [audioErrorId, setAudioErrorId] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopAudio = () => {
    if (previewTimerRef.current) {
      clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    setPlayingId(null);
    setPreviewModeId(null);
    setProgressPct(0);
  };

  useEffect(() => {
    if (!open) {
      stopAudio();
      return;
    }
    let cancelled = false;
    fetchOriginalSounds(supabase, 40)
      .then((rows) => {
        if (cancelled) return;
        setOriginalSoundTracks(
          rows.map((r) => {
            const handleMatch = r.title.match(/@([a-zA-Z0-9_.-]+)/);
            return {
              id: `orig_${r.id}`,
              soundId: r.id,
              creatorId: r.creator_id,
              useCount: r.use_count || 0,
              isOriginalSound: true,
              artist: handleMatch ? `@${handleMatch[1]}` : 'Creator Sound',
              title: r.title || 'Original Sound',
              category: 'Original Sounds',
              cover: r.cover_url || '',
              previewUrl: r.audio_url,
              duration: 30,
              source: `${r.use_count || 0} ${r.use_count === 1 ? 'use' : 'uses'}`,
            };
          })
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stopAudio();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = search.trim();
    if (q.length < 2) {
      setRemoteTracks([]);
      setSearchingRemote(false);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setSearchingRemote(true);
      try {
        const res = await fetch(`/api/music/tracks?q=${encodeURIComponent(q)}`, {
          signal: ctrl.signal,
        });
        if (!res.ok) return;
        const json = (await res.json()) as { tracks?: MusicTrack[] };
        if (Array.isArray(json.tracks)) {
          setRemoteTracks(json.tracks);
        }
      } catch {
        // Keep local matches if offline or aborted
      } finally {
        setSearchingRemote(false);
      }
    }, 280);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, search]);

  const categories = useMemo(() => {
    const seen = new Set<string>(['Trending', 'Original Sounds']);
    const list = ['All', 'Trending', 'Original Sounds'];
    for (const t of ALL_TRACKS) {
      if (t.category && !seen.has(t.category)) {
        seen.add(t.category);
        list.push(t.category);
      }
    }
    return list;
  }, []);

  const filteredTracks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const combinedPool = [...originalSoundTracks, ...ALL_TRACKS];
    const localMatches = combinedPool.filter((t) => {
      const catOk = q ? true : activeCategory === 'All' || t.category === activeCategory;
      if (!catOk) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    });
    if (!q || remoteTracks.length === 0) return localMatches;
    const seenIds = new Set(localMatches.map((t) => t.id));
    const merged = [...localMatches];
    for (const rt of remoteTracks) {
      if (!seenIds.has(rt.id)) {
        seenIds.add(rt.id);
        merged.push(rt);
      }
    }
    return merged;
  }, [search, activeCategory, remoteTracks, originalSoundTracks]);

  const startTrack = (track: MusicTrack, isShortPreview: boolean) => {
    setAudioErrorId(null);
    if (playingId === track.id && !isShortPreview) {
      stopAudio();
      return;
    }
    stopAudio();

    const audio = new Audio(track.previewUrl);
    audio.preload = 'auto';
    audioRef.current = audio;
    setPlayingId(track.id);
    setPreviewModeId(isShortPreview ? track.id : null);

    audio.ontimeupdate = () => {
      const dur = audio.duration && Number.isFinite(audio.duration) ? audio.duration : track.duration || 30;
      const limit = isShortPreview ? Math.min(12, dur) : dur;
      setProgressPct(Math.min(100, Math.round((audio.currentTime / Math.max(limit, 1)) * 100)));
    };
    audio.onended = () => {
      stopAudio();
    };
    audio.onerror = () => {
      setAudioErrorId(track.id);
      stopAudio();
    };

    audio.play().catch(() => {
      setAudioErrorId(track.id);
      stopAudio();
    });

    if (isShortPreview) {
      previewTimerRef.current = setTimeout(() => {
        stopAudio();
      }, 12000);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        stopAudio();
        onClose();
      }}
    >
      <div
        className="w-full sm:max-w-lg max-h-[85vh] bg-[#12121A] border border-white/10 rounded-t-3xl sm:rounded-3xl text-white flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle & Header */}
        <div className="px-4 pt-3 pb-2 border-b border-white/10 shrink-0 space-y-2.5">
          <div className="w-10 h-1 rounded-full bg-white/20 mx-auto sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#FE2C55] to-[#25F4EE] flex items-center justify-center shadow">
                <Music2 size={16} className="text-white" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm">Sounds &amp; Music</h3>
                <p className="text-[11px] text-zinc-400">
                  {ALL_TRACKS.length} tracks · Tap Play, Preview, or Use
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                stopAudio();
                onClose();
              }}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
              aria-label="Close music picker"
            >
              <X size={16} />
            </button>
          </div>

          {/* Search */}
          <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-white/[0.07] border border-white/10 focus-within:border-[#00E5FF]">
            <Search size={15} className="text-zinc-400 shrink-0" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search artist, title, or genre..."
              className="flex-1 bg-transparent text-xs text-white placeholder:text-zinc-500 outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-zinc-400 hover:text-white"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Category Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {categories.map((cat) => {
              const active = !search.trim() && activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setActiveCategory(cat);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 transition ${
                    active
                      ? 'bg-[#FE2C55] text-white shadow-sm'
                      : 'bg-white/[0.07] text-zinc-300 hover:bg-white/15'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tracks List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {filteredTracks.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-400">
              {searchingRemote ? 'Searching catalog...' : <>No tracks matched &ldquo;{search}&rdquo;.</>}
            </div>
          ) : (
            filteredTracks.map((track) => {
              const isPlaying = playingId === track.id;
              const isPreviewing = previewModeId === track.id && isPlaying;
              const isSelected = selectedTrackId === track.id;
              const hasError = audioErrorId === track.id;

              return (
                <div
                  key={track.id}
                  className={`p-2.5 rounded-2xl border transition flex flex-col gap-2 ${
                    isSelected
                      ? 'bg-[#FE2C55]/15 border-[#FE2C55]/50'
                      : isPlaying
                        ? 'bg-white/[0.09] border-[#00E5FF]/40'
                        : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {/* TikTok-style Cover Art with Play/Pause tap */}
                    <button
                      type="button"
                      onClick={() => startTrack(track, false)}
                      className="relative w-14 h-14 rounded-xl overflow-hidden bg-zinc-900 shrink-0 group"
                      aria-label={isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                    >
                      {track.cover ? (
                        <img
                          src={track.cover}
                          alt={track.title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-[#7C3AED] to-[#00E5FF] flex items-center justify-center">
                          <Disc3 size={22} className="text-white" />
                        </div>
                      )}
                      <span
                        className={`absolute inset-0 flex items-center justify-center transition ${
                          isPlaying ? 'bg-black/45' : 'bg-black/30 group-hover:bg-black/45'
                        }`}
                      >
                        {isPlaying ? (
                          <Pause size={18} className="text-white" fill="currentColor" />
                        ) : (
                          <Play size={18} className="text-white translate-x-0.5" fill="currentColor" />
                        )}
                      </span>
                    </button>

                    {/* Track Title, Artist, Category */}
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-extrabold text-white truncate flex items-center gap-1.5">
                        {isPlaying && (
                          <Disc3 size={12} className="text-[#25F4EE] animate-spin shrink-0" />
                        )}
                        <span className="truncate">{track.title}</span>
                      </p>
                      <p className="text-[11px] text-zinc-300 truncate">{track.artist}</p>
                      <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                        {track.category} · 0:{String(track.duration || 30).padStart(2, '0')}
                        {track.source ? ` · ${track.source}` : ''}
                      </p>
                      {hasError && (
                        <p className="text-[10px] text-amber-400 mt-0.5">
                          Stream blocked on current network — you can still select this track name.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Live Audio Progress Bar when playing */}
                  {isPlaying && (
                    <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#FE2C55] to-[#25F4EE] transition-all duration-150"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  )}

                  {/* Action Row: Play/Pause | Preview | Use */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => startTrack(track, false)}
                      className={`flex-1 min-h-[32px] px-2.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 border ${
                        isPlaying && !isPreviewing
                          ? 'bg-[#00E5FF]/20 border-[#00E5FF]/50 text-[#00E5FF]'
                          : 'bg-white/[0.06] border-white/10 text-zinc-200 hover:bg-white/10'
                      }`}
                    >
                      {isPlaying && !isPreviewing ? (
                        <>
                          <Pause size={12} /> Pause
                        </>
                      ) : (
                        <>
                          <Play size={12} /> Play
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (isPreviewing) {
                          stopAudio();
                        } else {
                          startTrack(track, true);
                        }
                      }}
                      className={`flex-1 min-h-[32px] px-2.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 border ${
                        isPreviewing
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                          : 'bg-white/[0.06] border-white/10 text-zinc-200 hover:bg-white/10'
                      }`}
                    >
                      <Volume2 size={12} />
                      {isPreviewing ? 'Previewing...' : 'Preview'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        stopAudio();
                        onUseTrack(track);
                        onClose();
                      }}
                      className={`min-h-[32px] px-4 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 ${
                        isSelected
                          ? 'bg-emerald-500 text-white'
                          : 'bg-[#FE2C55] hover:bg-[#e52349] text-white'
                      }`}
                    >
                      {isSelected ? (
                        <>
                          <Check size={12} /> Used
                        </>
                      ) : (
                        'Use'
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
