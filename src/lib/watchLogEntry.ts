import type { WatchLogEntry } from '../types/watchLog';

export interface NormalizeWatchLogEntryOptions {
  /** Fallback universe when the entry does not define one (e.g. movie.universe ?? movie.franchise). */
  universeFallback?: string;
  /** Return false to blank out the universe (used by the one-time universe cleanup). */
  keepUniverse?: (universe: string) => boolean;
}

/**
 * Normalizes a partial/persisted watch-log entry into a full WatchLogEntry
 * with stable defaults. Centralizes the entry literal that was previously
 * duplicated across loadWatchLog, loadMovies, and handleMovieAdded.
 */
export function normalizeWatchLogEntry(
  entry: Partial<WatchLogEntry> | null | undefined,
  options: NormalizeWatchLogEntryOptions = {},
): WatchLogEntry {
  const universe = entry?.universe ?? options.universeFallback ?? '';
  return {
    rating: entry?.rating ?? 0,
    watchedDate: entry?.watchedDate ?? '',
    unknownDate: entry?.unknownDate,
    loggedAt: entry?.loggedAt ?? '',
    review: entry?.review ?? '',
    watchedEpisodes: entry?.watchedEpisodes ?? [],
    totalSeasons: entry?.totalSeasons ?? 0,
    universe: options.keepUniverse && !options.keepUniverse(universe) ? '' : universe,
    universeOrder: entry?.universeOrder,
    watchedSeasons: entry?.watchedSeasons ?? [],
    episodes: entry?.episodes,
    statusOverride: entry?.statusOverride,
    unwatched: entry?.unwatched,
  };
}
