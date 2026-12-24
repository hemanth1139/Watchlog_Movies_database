import type { Movie } from '../types/movie';
import { emptyWatchLogEntry, type WatchLogEntry, type WatchLogMap } from '../types/watchLog';
import { isAnimeTitle } from './animeUtils';
import { dedupeMovies } from './dedupe';
import { compareRecentlyLogged } from './recentlyLogged';

export interface LoggedMovie {
  movie: Movie;
  entry: NonNullable<WatchLogMap[string]>;
}

export function createdAtDateKey(createdAt: string | undefined): string {
  if (!createdAt) return '';
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return '';
  return dayKey(date);
}

/**
 * Resolves a movie's effective watch-log entry.
 * Titles added to the library before explicit watch-log persistence (no saved
 * `watchedDate`, not on the watchlist, and not explicitly unmarked) fall back
 * to their library `created_at` date.
 */
export function resolveWatchEntry(
  movie: Movie,
  entry?: WatchLogEntry,
  inWatchlist = false,
): WatchLogEntry | null {
  if (inWatchlist || entry?.unwatched) return null;
  if (entry?.unknownDate) {
    return {
      ...entry,
      watchedDate: '',
      unknownDate: true,
    };
  }
  if (entry?.watchedDate) return entry;
  const fallbackDate = createdAtDateKey(movie.created_at);
  if (!fallbackDate) return null;
  return {
    ...(entry ?? emptyWatchLogEntry()),
    watchedDate: fallbackDate,
    loggedAt: entry?.loggedAt || movie.created_at,
  };
}

/** Movies considered watched/logged, deduped and sorted newest first. */
export function getLoggedMovies(
  movies: Movie[],
  watchLog: WatchLogMap,
  watchlist: Record<string, string> = {},
): LoggedMovie[] {
  return dedupeMovies(movies)
    .flatMap((movie) => {
      const entry = resolveWatchEntry(movie, watchLog[movie.id], Boolean(watchlist[movie.id]));
      return entry ? [{ movie, entry }] : [];
    })
    .sort((a, b) => compareRecentlyLogged(a.movie, b.movie, watchLog));
}

export function watchedThisMonth(logged: LoggedMovie[]): number {
  const now = new Date();
  const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return logged.filter(({ entry }) => !entry.unknownDate && entry.watchedDate.startsWith(key)).length;
}

export function averageRating(logged: LoggedMovie[]): number | null {
  const rated = logged.filter(({ entry }) => entry.rating > 0);
  if (rated.length === 0) return null;
  const total = rated.reduce((sum, { entry }) => sum + entry.rating, 0);
  return total / rated.length;
}

/** Consecutive days (ending today or yesterday) with at least one watch. */
export function currentStreakDays(logged: LoggedMovie[]): number {
  const days = new Set(
    logged
      .filter(({ entry }) => !entry.unknownDate && Boolean(entry.watchedDate))
      .map(({ entry }) => entry.watchedDate.slice(0, 10))
      .filter(Boolean)
  );
  if (!days.size) return 0;
  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);
  // Allow the streak to still count if today simply has no entry yet.
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function ratingDistribution(logged: LoggedMovie[]): { rating: number; count: number }[] {
  const buckets = new Map<number, number>();
  for (const { entry } of logged) {
    if (entry.rating <= 0) continue;
    const rounded = Math.round(entry.rating * 2) / 2; // nearest half star
    buckets.set(rounded, (buckets.get(rounded) ?? 0) + 1);
  }
  return [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]
    .map((rating) => ({ rating, count: buckets.get(rating) ?? 0 }));
}

export function topGenres(logged: LoggedMovie[], limit = 8): { genre: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { movie } of logged) {
    for (const genre of new Set(movie.genres)) {
      counts.set(genre, (counts.get(genre) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre))
    .slice(0, limit);
}

/**
 * Count watched episodes for a series entry. Explicit per-episode entries win;
 * episodes inside legacy watchedSeasons are counted via season_episode_counts.
 */
export function episodesWatchedCount(movie: Movie, entry?: WatchLogEntry): number {
  if (!entry) return 0;
  const explicit = entry.episodes ?? {};
  const counts = movie.season_episode_counts ?? [];
  const seen = new Set(Object.keys(explicit));
  let count = 0;
  for (const ep of Object.values(explicit)) {
    if (ep.watched) count += 1;
  }
  for (const s of entry.watchedSeasons) {
    const seasonTotal = counts[s - 1] ?? 0;
    for (let e = 1; e <= seasonTotal; e += 1) {
      const key = `${s}:${e}`;
      if (!seen.has(key)) {
        seen.add(key);
        count += 1;
      }
    }
  }
  // Series with no episode-level data contribute 0 — counting every known
  // episode here would inflate episode totals and estimated hours.
  return count;
}

export function totalEpisodesCount(movie: Movie): number {
  const counts = movie.season_episode_counts ?? [];
  return counts.reduce((a, b) => a + b, 0);
}

export function episodesWatchedTotal(logged: LoggedMovie[]): number {
  return logged.reduce((sum, { movie, entry }) => sum + episodesWatchedCount(movie, entry), 0);
}

/** Shared total hours calculation used by both Home and Stats. */
export function computeTotalHours(logged: LoggedMovie[]): number {
  let totalMinutes = 0;
  for (const { movie, entry } of logged) {
    if (movie.type === 'TV Series') {
      totalMinutes += episodesWatchedCount(movie, entry) * (movie.runtime && movie.runtime > 0 ? movie.runtime : 45);
    } else if (movie.runtime && movie.runtime > 0) {
      totalMinutes += movie.runtime;
    }
  }
  return Math.round(totalMinutes / 60);
}

/** Days elapsed since the most recent dated watch (excluding unknownDate entries). */
export function daysSinceLastWatch(logged: LoggedMovie[]): number | null {
  let latest = '';
  for (const { entry } of logged) {
    if (entry.unknownDate || !entry.watchedDate) continue;
    const d = entry.watchedDate.slice(0, 10);
    if (d > latest) latest = d;
  }
  if (!latest) return null;
  const lastDate = new Date(`${latest}T12:00:00`);
  if (Number.isNaN(lastDate.getTime())) return null;
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return Math.max(0, Math.round((today.getTime() - lastDate.getTime()) / 86400000));
}

export function titlesPerMonth(logged: LoggedMovie[], months = 12): { month: string; label: string; count: number }[] {
  const buckets = new Map<string, number>();
  for (const { entry } of logged) {
    if (entry.unknownDate || !entry.watchedDate) continue;
    const key = entry.watchedDate.slice(0, 7);
    if (key) buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  const result: { month: string; label: string; count: number }[] = [];
  const cursor = new Date();
  cursor.setDate(1);
  cursor.setHours(12, 0, 0, 0);
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(cursor.getFullYear(), cursor.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    result.push({
      month: key,
      label: d.toLocaleDateString(undefined, { month: 'short' }),
      count: buckets.get(key) ?? 0,
    });
  }
  return result;
}

export type MediaKind = 'movie' | 'series' | 'anime';

export function mediaKindOf(movie: Movie): MediaKind {
  if (isAnimeTitle(movie)) return 'anime';
  return movie.type === 'TV Series' ? 'series' : 'movie';
}

export function typeSplit(logged: LoggedMovie[]): { kind: MediaKind; label: string; count: number }[] {
  const counts: Record<MediaKind, number> = { movie: 0, series: 0, anime: 0 };
  for (const { movie } of logged) counts[mediaKindOf(movie)] += 1;
  return [
    { kind: 'movie', label: 'Movies', count: counts.movie },
    { kind: 'series', label: 'Series', count: counts.series },
    { kind: 'anime', label: 'Anime', count: counts.anime },
  ];
}

/** Longest run of consecutive days with at least one watch, within the given year. */
export function longestStreakDays(logged: LoggedMovie[], year: number): number {
  const prefix = String(year);
  const days = [...new Set(
    logged
      .filter(({ entry }) => !entry.unknownDate && Boolean(entry.watchedDate))
      .map(({ entry }) => entry.watchedDate.slice(0, 10))
      .filter((d) => d.startsWith(prefix))
  )].sort();
  if (!days.length) return 0;
  let best = 1;
  let run = 1;
  for (let i = 1; i < days.length; i += 1) {
    const prev = new Date(`${days[i - 1]}T12:00:00`);
    const curr = new Date(`${days[i]}T12:00:00`);
    const diff = Math.round((curr.getTime() - prev.getTime()) / 86400000);
    run = diff === 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

export interface YearInReview {
  year: number;
  titles: number;
  averageRating: number | null;
  topGenre: string | null;
  favorite: LoggedMovie | null;
  topRated: LoggedMovie[];
  mostWatchedMonth: string | null;
  longestStreak: number;
  episodesWatched: number;
  split: { kind: MediaKind; label: string; count: number }[];
}

export function yearInReview(logged: LoggedMovie[], year = new Date().getFullYear()): YearInReview {
  const inYear = logged.filter(({ entry }) => !entry.unknownDate && entry.watchedDate.startsWith(String(year)));
  const genres = topGenres(inYear, 1);
  const months = titlesPerMonth(inYear, 12).filter((m) => m.month.startsWith(String(year)));
  const bestMonth = months.reduce((best, m) => (m.count > (best?.count ?? -1) ? { ...m, count: m.count } : best), null as { month: string; label: string; count: number } | null);
  const rated = inYear.filter(({ entry }) => entry.rating > 0);
  const sortedRated = [...rated].sort((a, b) => b.entry.rating - a.entry.rating);
  const favorite = sortedRated[0] ?? null;
  return {
    year,
    titles: inYear.length,
    averageRating: averageRating(inYear),
    topGenre: genres[0]?.genre ?? null,
    favorite,
    topRated: sortedRated.slice(0, 5),
    mostWatchedMonth: bestMonth && bestMonth.count > 0 ? bestMonth.label : null,
    longestStreak: longestStreakDays(inYear, year),
    episodesWatched: episodesWatchedTotal(inYear),
    split: typeSplit(inYear).filter((s) => s.count > 0),
  };
}
