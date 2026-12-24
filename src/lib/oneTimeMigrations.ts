import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { emptyWatchLogEntry } from '../types/watchLog';
import { resolveWatchEntry } from './stats';

export const WATCH_LOG_STORAGE_KEY = 'watchlog.entries.v1';
export const UNIVERSE_CLEANUP_STORAGE_KEY = 'watchlog.universe-cleanup.v1';
export const OCTOBER_IMPORT_CLEANUP_STORAGE_KEY = 'watchlog.october-import-cleanup.v1';
export const ALLOWED_UNIVERSES = new Set(['Marvel Cinematic Universe', 'The Conjuring Universe', 'DC Universe', 'Disney & Pixar']);

export interface OneTimeMigrationsInput {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  /** True once the created_at date-backfill has run this session. */
  dateBackfillDone: boolean;
  /** True once the October-2026 import cleanup has run this session. */
  octoberCleanupDone: boolean;
}

export interface OneTimeMigrationsResult {
  /** Updated watch log when a migration changed entries; null when nothing changed. */
  watchLog: WatchLogMap | null;
  /** Toast messages to surface, in the order the migrations ran. */
  toasts: string[];
  dateBackfillDone: boolean;
  octoberCleanupDone: boolean;
}

export function shouldCleanWatchLogUniverses(): boolean {
  return window.localStorage.getItem(UNIVERSE_CLEANUP_STORAGE_KEY) !== 'done';
}

export function markUniverseCleanupDone(): void {
  window.localStorage.setItem(UNIVERSE_CLEANUP_STORAGE_KEY, 'done');
}

/**
 * Runs the one-time data cleanups that used to live in App.tsx effects:
 *  1. Date backfill — titles counted as watched only via the created_at
 *     fallback get yesterday's date so they show up in the Logbook/Stats.
 *  2. October-2026 import cleanup — bulk-imported titles whose watchedDate
 *     equals their import created_at date are marked "Watched earlier".
 * Both operate on a single evolving copy of the watch log so sequential
 * migrations see each other's changes.
 */
export function runOneTimeMigrations(input: OneTimeMigrationsInput): OneTimeMigrationsResult {
  const { movies, watchlist } = input;
  let watchLog = input.watchLog;
  let changed = false;
  const toasts: string[] = [];
  let dateBackfillDone = input.dateBackfillDone;
  let octoberCleanupDone = input.octoberCleanupDone;

  if (!dateBackfillDone) {
    dateBackfillDone = true;
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const yesterday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const next: WatchLogMap = { ...watchLog };
    let backfillCount = 0;
    for (const movie of movies) {
      const entry = watchLog[movie.id];
      if (entry?.watchedDate || entry?.unwatched) continue;
      if (!resolveWatchEntry(movie, entry, Boolean(watchlist[movie.id]))) continue;
      next[movie.id] = { ...(entry ?? emptyWatchLogEntry()), watchedDate: yesterday, loggedAt: entry?.loggedAt || yesterday };
      backfillCount += 1;
    }
    if (backfillCount) {
      watchLog = next;
      changed = true;
      toasts.push(`Set watch date to yesterday for ${backfillCount} title${backfillCount === 1 ? '' : 's'}`);
    }
  }

  if (!octoberCleanupDone) {
    octoberCleanupDone = true;
    if (window.localStorage.getItem(OCTOBER_IMPORT_CLEANUP_STORAGE_KEY) !== 'done') {
      const next: WatchLogMap = { ...watchLog };
      let octoberCount = 0;
      for (const movie of movies) {
        const entry = watchLog[movie.id];
        if (!entry || entry.unwatched || entry.unknownDate || !entry.watchedDate) continue;
        const watchedDay = entry.watchedDate.slice(0, 10);
        const createdDay = movie.created_at?.slice(0, 10) ?? '';
        if (watchedDay.startsWith('2026-10-') && watchedDay === createdDay) {
          next[movie.id] = { ...entry, watchedDate: '', unknownDate: true };
          octoberCount += 1;
        }
      }
      window.localStorage.setItem(OCTOBER_IMPORT_CLEANUP_STORAGE_KEY, 'done');
      if (octoberCount) {
        watchLog = next;
        changed = true;
        toasts.push(`Marked ${octoberCount} bulk-imported title${octoberCount === 1 ? '' : 's'} as Watched earlier`);
      }
    }
  }

  return {
    watchLog: changed ? watchLog : null,
    toasts,
    dateBackfillDone,
    octoberCleanupDone,
  };
}
