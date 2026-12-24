import type { LoggedMovie } from './stats';

const LAST_HERO_STORAGE_KEY = 'watchlog.last-hero-id.v1';
let sessionHeroId: string | null = null;

/**
 * Pick a logged title to feature in the Home hero for the current page load.
 * Keeps the choice stable across in-app route changes and avoids repeating
 * the previous visit's hero when multiple entries exist.
 */
export function selectSessionHero(logged: LoggedMovie[]): LoggedMovie | null {
  if (!logged.length) return null;

  if (sessionHeroId) {
    const existing = logged.find(({ movie }) => movie.id === sessionHeroId);
    if (existing) return existing;
  }

  const withArtwork = logged.filter(({ movie }) => Boolean(movie.backdrop_path || movie.poster_path));
  const pool = withArtwork.length > 0 ? withArtwork : logged;

  let lastHeroId: string | null = null;
  try {
    lastHeroId = window.localStorage.getItem(LAST_HERO_STORAGE_KEY);
  } catch {
    lastHeroId = null;
  }

  const candidates = pool.length > 1 && lastHeroId
    ? pool.filter(({ movie }) => movie.id !== lastHeroId)
    : pool;

  const picked = candidates[Math.floor(Math.random() * candidates.length)];
  if (!picked) return null;
  sessionHeroId = picked.movie.id;

  try {
    window.localStorage.setItem(LAST_HERO_STORAGE_KEY, sessionHeroId);
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }

  return picked;
}
