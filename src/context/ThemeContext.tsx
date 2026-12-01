import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppThemeMode } from '../types';

export type ResolvedTheme = 'dark' | 'light';

interface ThemeContextValue {
  theme: ResolvedTheme;
  themeMode: AppThemeMode;
  isGlassy: boolean;
  setTheme: (mode: AppThemeMode) => void;
  setThemeMode: (mode: AppThemeMode) => void;
  toggleTheme: () => void;
}

const VALID_MODES: AppThemeMode[] = ['dark', 'light', 'glassy_dark', 'glassy_light', 'system'];

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  themeMode: 'glassy_dark',
  isGlassy: true,
  setTheme: () => {},
  setThemeMode: () => {},
  toggleTheme: () => {},
});

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeMode, setThemeModeState] = useState<AppThemeMode>(() => {
    const saved = localStorage.getItem('letchat_theme_mode') as AppThemeMode | null;
    return saved && VALID_MODES.includes(saved) ? saved : 'glassy_dark';
  });
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(getSystemTheme);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => setSystemTheme(mq.matches ? 'light' : 'dark');
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const resolvedTheme: ResolvedTheme =
    themeMode === 'system'
      ? systemTheme
      : themeMode === 'light' || themeMode === 'glassy_light'
        ? 'light'
        : 'dark';

  const isGlassy = themeMode === 'glassy_dark' || themeMode === 'glassy_light';

  useEffect(() => {
    localStorage.setItem('letchat_theme_mode', themeMode);
    const root = document.documentElement;

    if (resolvedTheme === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
      root.style.colorScheme = 'light';
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    }

    root.classList.toggle('glassy', isGlassy);
    root.classList.toggle('glassy-dark', themeMode === 'glassy_dark');
    root.classList.toggle('glassy-light', themeMode === 'glassy_light');
  }, [themeMode, resolvedTheme, isGlassy]);

  const setThemeMode = (mode: AppThemeMode) => {
    setThemeModeState(mode);
  };

  const toggleTheme = () => {
    setThemeModeState((prev) => {
      if (prev === 'glassy_dark') return 'glassy_light';
      if (prev === 'glassy_light') return 'glassy_dark';
      return prev === 'light' ? 'dark' : 'light';
    });
  };

  return (
    <ThemeContext.Provider
      value={{
        theme: resolvedTheme,
        themeMode,
        isGlassy,
        setTheme: setThemeMode,
        setThemeMode,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
