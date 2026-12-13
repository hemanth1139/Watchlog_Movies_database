export type ThemeName = 'emerald' | 'midnight' | 'ultraviolet' | 'gold';

export const THEME_KEY = 'watchlog.theme';
export const THEMES: { value: ThemeName; label: string }[] = [
  { value: 'emerald', label: 'Charcoal Emerald' },
  { value: 'midnight', label: 'Midnight Indigo' },
  { value: 'ultraviolet', label: 'Ultraviolet' },
  { value: 'gold', label: 'Gold' },
];

export function applyTheme(theme: ThemeName) {
  if (theme === 'emerald') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

export function getTheme(): ThemeName {
  const saved = window.localStorage.getItem(THEME_KEY);
  return saved === 'midnight' || saved === 'ultraviolet' || saved === 'gold' ? saved : 'emerald';
}

export function setTheme(theme: ThemeName) {
  applyTheme(theme);
  window.localStorage.setItem(THEME_KEY, theme);
}
