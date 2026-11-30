export interface PlayableTrackInput {
  id: string;
  audiusId?: string;
  previewUrl?: string;
  preview_url?: string;
  stream_url?: string;
}

/**
 * Resolves local in-app /sounds/*.mp3 files and direct media URLs instantly
 * without slow network probing so playback works on 3G and WiFi.
 */
export async function getPlayableUrl(track: PlayableTrackInput): Promise<string | null> {
  const candidate = [track.previewUrl, track.preview_url, track.stream_url].find(
    (u): u is string => typeof u === 'string' && u.trim().length > 0
  );
  return candidate ? candidate.trim() : null;
}

export function parseAudioTrimBounds(url: string): {
  baseUrl: string;
  startSec: number;
  endSec: number | null;
} {
  const match = url.match(/#t=(\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?$/i);
  if (!match) return { baseUrl: url, startSec: 0, endSec: null };
  const startSec = Math.max(0, Number(match[1]) || 0);
  const endSec = match[2] ? Math.max(startSec + 1, Number(match[2])) : null;
  return { baseUrl: url.slice(0, match.index), startSec, endSec };
}

// Single audio element for whole app - prevents double playing
let currentAudio: HTMLAudioElement | null = null;

export function playTrack(
  url: string,
  onError?: (err?: unknown) => void,
  trimOpts?: { startSec?: number; endSec?: number | null; loopSegment?: boolean }
): HTMLAudioElement {
  stopTrack();
  const parsed = parseAudioTrimBounds(url);
  const startSec = trimOpts?.startSec ?? parsed.startSec;
  const endSec = trimOpts?.endSec ?? parsed.endSec;

  const audio = new Audio(parsed.baseUrl || url);
  audio.preload = 'auto';
  currentAudio = audio;

  if (startSec > 0) {
    audio.addEventListener(
      'loadedmetadata',
      () => {
        try {
          if (startSec < (audio.duration || Infinity)) {
            audio.currentTime = startSec;
          }
        } catch {
          // ignore seek errors
        }
      },
      { once: true }
    );
  }

  if (endSec !== null) {
    audio.addEventListener('timeupdate', () => {
      if (audio.currentTime >= endSec) {
        if (trimOpts?.loopSegment) {
          audio.currentTime = startSec;
        } else {
          audio.pause();
          audio.currentTime = startSec;
          audio.dispatchEvent(new Event('ended'));
        }
      }
    });
  }

  audio.play().catch((err) => {
    if (onError) onError(err);
  });
  return audio;
}

export function stopTrack(): void {
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.ontimeupdate = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio.removeAttribute('src');
    currentAudio.load();
    currentAudio = null;
  }
}
