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
  if (entry?.watchedDate) return entry;
  if (inWatchlist || entry?.unwatched) return null;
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
  return logged.filter(({ entry }) => entry.watchedDate.startsWith(key)).length;
}

export function averageRating(logged: LoggedMovie[]): number | null {
  const rated = logged.filter(({ entry }) => entry.rating > 0);
  if (!rated.length) return null;
  return rated.reduce((sum, { entry }) => sum + entry.rating, 0) / rated.length;
}

/** Consecutive days (ending today or yesterday) with at least one watch. */
export function currentStreakDays(logged: LoggedMovie[]): number {
  const days = new Set(
    logged.map(({ entry }) => entry.watchedDate.slice(0, 10)).filter(Boolean)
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
  return count;
}

export function totalEpisodesCount(movie: Movie): number {
  const counts = movie.season_episode_counts ?? [];
  return counts.reduce((a, b) => a + b, 0);
}

function runtimeMinutes(movie: Movie, entry?: WatchLogEntry): number {
  if (movie.type === 'Movie') return movie.runtime ?? 0;
  // Series: use known episode runtime or ~45 minutes per episode.
  const epMinutes = movie.runtime && movie.runtime > 0 ? movie.runtime : 45;
  const counts = movie.season_episode_counts ?? [];
  const watched = episodesWatchedCount(movie, entry);
  if (watched > 0) return watched * epMinutes;
  if (!counts.length) return 0;
  return counts.reduce((sum, n) => sum + n, 0) * epMinutes;
}

/** Rough hours-watched estimate: movie runtimes plus watched series episodes. */
export function hoursWatched(logged: LoggedMovie[]): number {
  const minutes = logged.reduce((sum, { movie, entry }) => sum + runtimeMinutes(movie, entry), 0);
  return Math.round((minutes / 60) * 10) / 10;
}

export function episodesWatchedTotal(logged: LoggedMovie[]): number {
  return logged.reduce((sum, { movie, entry }) => sum + episodesWatchedCount(movie, entry), 0);
}

export function titlesPerMonth(logged: LoggedMovie[], months = 12): { month: string; label: string; count: number }[] {
  const buckets = new Map<string, number>();
  for (const { entry } of logged) {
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
    logged.map(({ entry }) => entry.watchedDate.slice(0, 10))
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
  hours: number;
  averageRating: number | null;
  topGenre: string | null;
  favorite: LoggedMovie | null;
  topRated: LoggedMovie[];
  mostRewatched: LoggedMovie | null;
  mostWatchedMonth: string | null;
  longestStreak: number;
  rewatches: number;
  episodesWatched: number;
  split: { kind: MediaKind; label: string; count: number }[];
}

export function yearInReview(logged: LoggedMovie[], year = new Date().getFullYear()): YearInReview {
  const inYear = logged.filter(({ entry }) => entry.watchedDate.startsWith(String(year)));
  const genres = topGenres(inYear, 1);
  const months = titlesPerMonth(inYear, 12).filter((m) => m.month.startsWith(String(year)));
  const bestMonth = months.reduce((best, m) => (m.count > (best?.count ?? -1) ? { ...m, count: m.count } : best), null as { month: string; label: string; count: number } | null);
  const rated = inYear.filter(({ entry }) => entry.rating > 0);
  const sortedRated = [...rated].sort((a, b) => b.entry.rating - a.entry.rating);
  const favorite = sortedRated[0] ?? null;
  const rewatched = inYear.filter(({ entry }) => entry.rewatch);
  const mostRewatched = [...rewatched].sort((a, b) => b.entry.rating - a.entry.rating)[0] ?? null;
  return {
    year,
    titles: inYear.length,
    hours: hoursWatched(inYear),
    averageRating: averageRating(inYear),
    topGenre: genres[0]?.genre ?? null,
    favorite,
    topRated: sortedRated.slice(0, 5),
    mostRewatched,
    mostWatchedMonth: bestMonth && bestMonth.count > 0 ? bestMonth.label : null,
    longestStreak: longestStreakDays(inYear, year),
    rewatches: rewatched.length,
    episodesWatched: episodesWatchedTotal(inYear),
    split: typeSplit(inYear).filter((s) => s.count > 0),
  };
}
