import musicLibraryJson from '../../music-library.json';

export interface LocalSoundTrack {
  id: string;
  artist: string;
  title: string;
  category: string;
  cover: string;
  previewUrl: string;
  duration: number;
  source?: string;
  license?: string;
}

const rawTracks = Array.isArray((musicLibraryJson as { tracks?: unknown }).tracks)
  ? (musicLibraryJson as { tracks: LocalSoundTrack[] }).tracks
  : [];

export const LOCAL_SOUNDS_LIBRARY: LocalSoundTrack[] = rawTracks.filter(
  (t) => Boolean(t?.id && t?.previewUrl)
);

export const LOCAL_SOUND_CATEGORIES: string[] = (() => {
  const seen = new Set<string>(['Trending']);
  const list = ['All', 'Local Library', 'Trending', 'Original Sounds'];
  for (const t of LOCAL_SOUNDS_LIBRARY) {
    if (t.category && !seen.has(t.category)) {
      seen.add(t.category);
      list.push(t.category);
    }
  }
  return list;
})();

const warmedSoundUrls = new Set<string>();

/**
 * Warms up a few local MP3 files into the browser HTTP cache when idle so
 * Play responds instantaneously on mobile 3G/4G/WiFi without blocking startup.
 */
export function warmupLocalSoundsLibrary(limit = 4): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return;

  const targets = LOCAL_SOUNDS_LIBRARY.slice(0, limit)
    .map((t) => t.previewUrl)
    .filter((u) => u.startsWith('/sounds/') && !warmedSoundUrls.has(u));

  if (targets.length === 0) return;

  const runWarmup = () => {
    for (const url of targets) {
      warmedSoundUrls.add(url);
      fetch(url, { cache: 'force-cache' }).catch(() => {});
    }
  };

  const ric = (window as Window & { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback;
  if (typeof ric === 'function') {
    ric(runWarmup);
  } else {
    setTimeout(runWarmup, 1200);
  }
}
