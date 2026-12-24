import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'gallery' | 'matinee';

const THEME_STORAGE_KEY = 'watchlog.theme.v1';
const THEME_EVENT = 'watchlog-theme-change';

export function getSavedTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'matinee' ? 'matinee' : 'gallery';
  } catch {
    return 'gallery';
  }
}

export function applyTheme(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', mode);
  document.documentElement.style.colorScheme = mode === 'gallery' ? 'light' : 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', mode === 'gallery' ? '#F6F6F3' : '#141110');
  }
}

export function setThemeMode(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
  applyTheme(mode);
  window.dispatchEvent(new CustomEvent<ThemeMode>(THEME_EVENT, { detail: mode }));
}

export function initTheme(): ThemeMode {
  const mode = getSavedTheme();
  applyTheme(mode);
  return mode;
}

export function useTheme(): [ThemeMode, (mode: ThemeMode) => void, () => void] {
  const [theme, setTheme] = useState<ThemeMode>(getSavedTheme);

  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<ThemeMode>).detail;
      if (detail === 'gallery' || detail === 'matinee') setTheme(detail);
    };
    window.addEventListener(THEME_EVENT, onChange);
    return () => window.removeEventListener(THEME_EVENT, onChange);
  }, []);

  const update = useCallback((mode: ThemeMode) => {
    setTheme(mode);
    setThemeMode(mode);
  }, []);

  const toggle = useCallback(() => {
    update(theme === 'gallery' ? 'matinee' : 'gallery');
  }, [theme, update]);

  return [theme, update, toggle];
}
