import { useCallback, useEffect, useRef, useState } from 'react';

interface ViewportMetrics {
  isIntersecting: boolean;
  ratio: number;
  visibleArea: number;
  distFromCenter: number;
}

export interface ViewportVideoFeedOptions {
  /** Ordered list of currently rendered video IDs */
  videoIds: string[];
  /** Optional scroll container element (null uses browser viewport) */
  root?: HTMLElement | null;
  /** Minimum intersectionRatio (0..1) required to count as majority visible (default 0.5) */
  minRatio?: number;
  /** Temporarily pause and disable observer (e.g. modal open or hidden mode) */
  disabled?: boolean;
  /** Controlled muted state synced onto active <video> elements */
  muted: boolean;
  /** Called if browser autoplay policy rejects unmuted playback and falls back to muted */
  onFallbackMute?: () => void;
  /** Unique key identifying this feed so concurrent feeds pause each other cleanly */
  feedKey: string;
}

const ACTIVE_FEED_EVENT = 'letchat:viewport-video-active';

export function playVideoWithCompatibility(
  videoEl: HTMLVideoElement,
  desiredMuted: boolean,
  onFallbackMute?: () => void
) {
  const forceVideoMute = videoEl.dataset.muteVideo === '1';
  videoEl.muted = desiredMuted || forceVideoMute;
  videoEl.playsInline = true;
  const playResult = videoEl.play();
  if (playResult && typeof playResult.catch === 'function') {
    playResult.catch(() => {
      // Browser autoplay policy blocks unmuted autoplay before user gesture:
      // switch to muted state and retry play() for compatibility.
      if (!videoEl.muted) {
        videoEl.muted = true;
        onFallbackMute?.();
        videoEl.play().catch(() => {});
      }
    });
  }
}

export function useViewportVideoFeed({
  videoIds,
  root = null,
  minRatio = 0.5,
  disabled = false,
  muted,
  onFallbackMute,
  feedKey,
}: ViewportVideoFeedOptions) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});

  const itemRefs = useRef<Record<string, HTMLElement | null>>({});
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const metricsRef = useRef<Map<string, ViewportMetrics>>(new Map());
  const activeIdRef = useRef<string | null>(null);
  const prevActiveIdRef = useRef<string | null>(null);
  const mutedRef = useRef(muted);
  const pausedMapRef = useRef(pausedMap);
  const videoIdsRef = useRef(videoIds);
  const onFallbackMuteRef = useRef(onFallbackMute);

  mutedRef.current = muted;
  pausedMapRef.current = pausedMap;
  videoIdsRef.current = videoIds;
  onFallbackMuteRef.current = onFallbackMute;

  const pauseAllExcept = useCallback((keepId: string | null) => {
    for (const [id, vid] of Object.entries(videoRefs.current)) {
      if (!vid) continue;
      if (id !== keepId) {
        if (!vid.paused) vid.pause();
        // Reset playback position when scrolling away from a video like TikTok
        if (vid.currentTime > 0) {
          try {
            vid.currentTime = 0;
          } catch {
            // ignore seek errors before metadata loads
          }
        }
      }
    }
  }, []);

  const setAndSyncActiveId = useCallback(
    (nextId: string | null) => {
      if (activeIdRef.current === nextId) return;
      const prevId = activeIdRef.current;
      prevActiveIdRef.current = prevId;
      activeIdRef.current = nextId;
      setActiveId(nextId);

      // Clear manual pause state on the video we just scrolled past so coming back plays fresh
      if (prevId && pausedMapRef.current[prevId]) {
        setPausedMap((prev) => {
          if (!prev[prevId]) return prev;
          const next = { ...prev };
          delete next[prevId];
          return next;
        });
      }

      // Immediately stop every other video so two clips never overlap
      pauseAllExcept(nextId);

      // Play the new active video immediately if mounted and not manually paused
      if (nextId && !pausedMapRef.current[nextId]) {
        const nextVid = videoRefs.current[nextId];
        if (nextVid) {
          playVideoWithCompatibility(nextVid, mutedRef.current, onFallbackMuteRef.current);
        }
        window.dispatchEvent(
          new CustomEvent(ACTIVE_FEED_EVENT, { detail: { feedKey, videoId: nextId } })
        );
      }
    },
    [feedKey, pauseAllExcept]
  );

  const pickMajorityWinner = useCallback(() => {
    if (disabled) {
      setAndSyncActiveId(null);
      return;
    }

    const ids = videoIdsRef.current;
    let bestId: string | null = null;
    let bestScore = -Infinity;

    for (const id of ids) {
      const m = metricsRef.current.get(id);
      if (!m || !m.isIntersecting || m.ratio < minRatio) continue;

      const score = m.ratio * 10000 + Math.min(m.visibleArea, 500000) * 0.001 - m.distFromCenter * 0.5;
      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }

    setAndSyncActiveId(bestId);
  }, [disabled, minRatio, setAndSyncActiveId]);

  const measureRootVisibilityNow = useCallback(() => {
    if (disabled) {
      setAndSyncActiveId(null);
      return;
    }
    const containerRect = root
      ? root.getBoundingClientRect()
      : new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    if (containerRect.height <= 0 || containerRect.width <= 0) return;
    const rootCenterY = containerRect.top + containerRect.height / 2;

    for (const id of videoIdsRef.current) {
      const el = itemRefs.current[id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.height <= 0 || r.width <= 0) continue;
      const interTop = Math.max(containerRect.top, r.top);
      const interBottom = Math.min(containerRect.bottom, r.bottom);
      const interLeft = Math.max(containerRect.left, r.left);
      const interRight = Math.min(containerRect.right, r.right);
      const interH = Math.max(0, interBottom - interTop);
      const interW = Math.max(0, interRight - interLeft);
      const visibleArea = interH * interW;
      const totalArea = r.height * r.width;
      const ratio = totalArea > 0 ? visibleArea / totalArea : 0;
      const elCenterY = r.top + r.height / 2;

      metricsRef.current.set(id, {
        isIntersecting: visibleArea > 0,
        ratio,
        visibleArea,
        distFromCenter: Math.abs(elCenterY - rootCenterY),
      });
    }

    pickMajorityWinner();
  }, [disabled, pickMajorityWinner, root, setAndSyncActiveId]);

  // Listen for another feed taking active playback so only one feed plays on screen
  useEffect(() => {
    const handleOtherFeedActive = (e: Event) => {
      const detail = (e as CustomEvent<{ feedKey: string; videoId: string }>).detail;
      if (!detail || detail.feedKey === feedKey) return;
      pauseAllExcept(null);
      activeIdRef.current = null;
      setActiveId(null);
    };
    window.addEventListener(ACTIVE_FEED_EVENT, handleOtherFeedActive);
    return () => window.removeEventListener(ACTIVE_FEED_EVENT, handleOtherFeedActive);
  }, [feedKey, pauseAllExcept]);

  // Pause when browser tab goes to background; resume active video when visible again
  useEffect(() => {
    const handleVisibility = () => {
      const current = activeIdRef.current;
      if (!current) return;
      const vid = videoRefs.current[current];
      if (!vid) return;
      if (document.hidden) {
        vid.pause();
      } else if (!pausedMapRef.current[current] && !disabled) {
        playVideoWithCompatibility(vid, mutedRef.current, onFallbackMuteRef.current);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [disabled]);

  // Core IntersectionObserver + scroll fallback monitoring all video containers
  const videoIdsKey = videoIds.join(',');
  useEffect(() => {
    if (disabled || videoIds.length === 0) {
      metricsRef.current.clear();
      setAndSyncActiveId(null);
      return;
    }

    const validSet = new Set(videoIds);
    for (const key of metricsRef.current.keys()) {
      if (!validSet.has(key)) metricsRef.current.delete(key);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const rootCenterY = entries[0]?.rootBounds
          ? entries[0].rootBounds.top + entries[0].rootBounds.height / 2
          : window.innerHeight / 2;

        for (const entry of entries) {
          const id = entry.target.getAttribute('data-vp-video-id');
          if (!id) continue;
          const rect = entry.intersectionRect;
          const elCenterY = entry.boundingClientRect.top + entry.boundingClientRect.height / 2;
          metricsRef.current.set(id, {
            isIntersecting: entry.isIntersecting,
            ratio: entry.intersectionRatio,
            visibleArea: rect.width * rect.height,
            distFromCenter: Math.abs(elCenterY - rootCenterY),
          });
        }

        pickMajorityWinner();
      },
      {
        root: root ?? null,
        threshold: [0, 0.2, 0.4, 0.5, 0.6, 0.8, 1.0],
      }
    );

    for (const id of videoIds) {
      const el = itemRefs.current[id];
      if (el) observer.observe(el);
    }

    // Immediate rAF-throttled scroll sync guarantees instant stop/play during fast swipe-ups
    let rafId = 0;
    const scrollTarget: HTMLElement | Window = root ?? window;
    const handleScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        measureRootVisibilityNow();
      });
    };
    scrollTarget.addEventListener('scroll', handleScroll, { passive: true });
    scrollTarget.addEventListener('scrollend', measureRootVisibilityNow, { passive: true });

    // Run initial evaluation right after mount/re-enable
    const initTimer = setTimeout(measureRootVisibilityNow, 30);

    return () => {
      clearTimeout(initTimer);
      if (rafId) cancelAnimationFrame(rafId);
      scrollTarget.removeEventListener('scroll', handleScroll);
      scrollTarget.removeEventListener('scrollend', measureRootVisibilityNow);
      observer.disconnect();
    };
  }, [videoIdsKey, root, disabled, pickMajorityWinner, measureRootVisibilityNow, setAndSyncActiveId]);

  // Keep native <video> muted property & play/pause state in sync with React state
  useEffect(() => {
    for (const id of videoIds) {
      const vid = videoRefs.current[id];
      if (!vid) continue;
      const effectiveMuted = muted || vid.dataset.muteVideo === '1';
      vid.muted = effectiveMuted;
      const shouldPlay = !disabled && id === activeId && !pausedMap[id];
      if (shouldPlay) {
        if (vid.paused) {
          playVideoWithCompatibility(vid, effectiveMuted, onFallbackMuteRef.current);
        }
      } else if (!vid.paused) {
        vid.pause();
      }
    }
  }, [activeId, muted, pausedMap, disabled, videoIdsKey]);

  const registerItemRef = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      itemRefs.current[id] = el;
    },
    []
  );

  const registerVideoRef = useCallback(
    (id: string) => (el: HTMLVideoElement | null) => {
      const prevEl = videoRefs.current[id];
      if (!el && prevEl && !prevEl.paused) {
        prevEl.pause();
      }
      videoRefs.current[id] = el;
      if (!el) return;
      const effectiveMuted = mutedRef.current || el.dataset.muteVideo === '1';
      el.muted = effectiveMuted;
      el.playsInline = true;
      if (!disabled && activeIdRef.current === id && !pausedMapRef.current[id]) {
        if (el.paused) {
          playVideoWithCompatibility(el, effectiveMuted, onFallbackMuteRef.current);
        }
      } else if (!el.paused) {
        el.pause();
      }
    },
    [disabled]
  );

  const toggleManualPause = useCallback((id: string) => {
    setPausedMap((prev) => {
      const nextPaused = !prev[id];
      const vid = videoRefs.current[id];
      if (vid) {
        if (nextPaused) {
          vid.pause();
        } else {
          playVideoWithCompatibility(
            vid,
            mutedRef.current || vid.dataset.muteVideo === '1',
            onFallbackMuteRef.current
          );
        }
      }
      return { ...prev, [id]: nextPaused };
    });
  }, []);

  const setManualPlay = useCallback(
    (id: string) => {
      setPausedMap((prev) => ({ ...prev, [id]: false }));
      setAndSyncActiveId(id);
    },
    [setAndSyncActiveId]
  );

  return {
    activeId,
    setActiveId: setAndSyncActiveId,
    pausedMap,
    setPausedMap,
    registerItemRef,
    registerVideoRef,
    toggleManualPause,
    setManualPlay,
  };
}
