import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Navbar from './components/Navbar';
import MobileNav from './components/MobileNav';
import CommandPalette from './components/CommandPalette';
import LogWatchModal from './components/LogWatchModal';
import BulkEditModal from './components/BulkEditModal';
import QuickRateModal from './components/QuickRateModal';
import DetailDrawer from './components/DetailDrawer';
import EditModal from './components/EditModal';
import ImportModal from './components/ImportModal';
import HomePage from './pages/HomePage';
import LibraryPage from './pages/LibraryPage';
import DiaryPage from './pages/DiaryPage';
import StatsPage from './pages/StatsPage';
import WrappedPage from './pages/WrappedPage';
import SettingsPage from './pages/SettingsPage';
import BurstEffect from './components/BurstEffect';
import { ToastProvider, useToast } from './components/overlays';
import { AnimatePresence, PageTransition } from './components/motion-primitives';
import type { Movie } from './types/movie';
import type { WatchLogEntry, WatchLogMap } from './types/watchLog';
import { emptyWatchLogEntry } from './types/watchLog';
import { resolveWatchEntry } from './lib/stats';
import { navigate, useRoute } from './lib/router';
import { deleteAppStateEntry, readAppState, writeAppState } from './lib/appState';
import { deleteMovie, getMovies, restoreMovie, updateMovie } from './lib/database';
import { applyCachedTmdbMetadata, cacheMovieMetadata, enrichMoviesFromTMDB, enrichRuntimesFromTMDB, hydrateMetadataCacheFromServer } from './lib/tmdb';
import { applyEpisodeChanges, getSeriesSeasons } from './lib/episodes';
import { applyBundledPosters } from './lib/bundledPosters';

const WATCH_LOG_STORAGE_KEY = 'watchlog.entries.v1';
const DELETED_MOVIES_STORAGE_KEY = 'watchlog.deleted-movies.v1';
const WATCHLIST_STORAGE_KEY = 'watchlog.watchlist.v1';
const UNIVERSE_CLEANUP_STORAGE_KEY = 'watchlog.universe-cleanup.v1';
const ALLOWED_UNIVERSES = new Set(['Marvel Cinematic Universe', 'The Conjuring Universe', 'DC Universe', 'Disney & Pixar']);

function loadWatchLog(): WatchLogMap {
  try {
    const shouldCleanUniverses = window.localStorage.getItem(UNIVERSE_CLEANUP_STORAGE_KEY) !== 'done';
    const saved = window.localStorage.getItem(WATCH_LOG_STORAGE_KEY);
    if (!saved) {
      if (shouldCleanUniverses) window.localStorage.setItem(UNIVERSE_CLEANUP_STORAGE_KEY, 'done');
      return {};
    }
    const parsed = JSON.parse(saved) as Record<string, Partial<WatchLogEntry>>;
    const watchLog = Object.fromEntries(Object.entries(parsed).map(([id, entry]) => [id, {
      rating: entry.rating ?? 0,
      watchedDate: entry.watchedDate ?? '',
      unknownDate: entry.unknownDate,
      loggedAt: entry.loggedAt ?? '',
      review: entry.review ?? '',
      watchedEpisodes: entry.watchedEpisodes ?? [],
      totalSeasons: entry.totalSeasons ?? 0,
      universe: !shouldCleanUniverses || ALLOWED_UNIVERSES.has(entry.universe ?? '') ? entry.universe ?? '' : '',
      universeOrder: entry.universeOrder,
      watchedSeasons: entry.watchedSeasons ?? [],
      episodes: entry.episodes,
      statusOverride: entry.statusOverride,
      unwatched: entry.unwatched,
    }]));
    if (shouldCleanUniverses) window.localStorage.setItem(UNIVERSE_CLEANUP_STORAGE_KEY, 'done');
    return watchLog;
  } catch {
    return {};
  }
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const saved = window.localStorage.getItem(key);
    return saved ? JSON.parse(saved) as T : fallback;
  } catch {
    return fallback;
  }
}

function initialTabFromPath(pathname: string): 'all' | 'movie' | 'series' | 'anime' | 'watchlist' {
  const normalized = pathname.replace(/\/+$/, '');
  if (normalized === '/movies') return 'movie';
  if (normalized === '/series') return 'series';
  if (normalized === '/anime') return 'anime';
  if (normalized === '/watchlist') return 'watchlist';
  return 'all';
}

function Shell() {
  const route = useRoute();
  const { toast } = useToast();

  const [movies, setMovies] = useState<Movie[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMoreMovies, setLoadingMoreMovies] = useState(true);
  const [enrichingMetadata, setEnrichingMetadata] = useState(false);
  const [moreMetadataAvailable, setMoreMetadataAvailable] = useState(false);
  const [watchLog, setWatchLog] = useState<WatchLogMap>(loadWatchLog);
  const [unwatchedMovies, setUnwatchedMovies] = useState<Record<string, boolean>>({});
  const [deletedMovies, setDeletedMovies] = useState<Movie[]>(() => loadJson<Movie[]>(DELETED_MOVIES_STORAGE_KEY, []));
  const [watchlist, setWatchlist] = useState<Record<string, string>>(() => loadJson<Record<string, string>>(WATCHLIST_STORAGE_KEY, {}));
  const [watchlistOnly, setWatchlistOnly] = useState<Record<string, boolean>>({});
  const deletedMoviesRef = useRef(deletedMovies);
  const [databaseError, setDatabaseError] = useState('');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [logWatchOpen, setLogWatchOpen] = useState(false);
  const [logWatchInitial, setLogWatchInitial] = useState<Movie | null>(null);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [quickRateOpen, setQuickRateOpen] = useState(false);
  const [burstTrigger, setBurstTrigger] = useState(0);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editingMovie, setEditingMovie] = useState<Movie | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const loadStarted = useRef(false);
  const appStateLoaded = useRef(false);
  const dateBackfillDone = useRef(false);

  /* ------------------------------ data loading ----------------------------- */

  useEffect(() => {
    let cancelled = false;
    const legacyWatchLog = loadWatchLog();
    const legacyDeleted = loadJson<Movie[]>(DELETED_MOVIES_STORAGE_KEY, []);
    const legacyWatchlist = loadJson<Record<string, string>>(WATCHLIST_STORAGE_KEY, {});
    void Promise.all([
      readAppState<WatchLogMap>('watch-log'),
      readAppState<Movie[]>('deleted-movies'),
      readAppState<Record<string, string>>('watchlist'),
      readAppState<Record<string, boolean>>('watchlist-only'),
      readAppState<Record<string, boolean>>('unwatched-movies'),
    ]).then(async ([savedLog, savedDeleted, savedWatchlist, savedWatchlistOnly, savedUnwatchedMovies]) => {
      if (cancelled) return;
      const mergedLog = { ...legacyWatchLog, ...(savedLog ?? {}) };
      const mergedUnwatchedMovies = { ...(savedUnwatchedMovies ?? {}) };
      Object.entries(mergedLog).forEach(([id, entry]) => {
        if (entry?.unwatched) mergedUnwatchedMovies[id] = true;
      });
      Object.keys(mergedUnwatchedMovies).forEach((id) => {
        mergedLog[id] = {
          ...(mergedLog[id] ?? emptyWatchLogEntry()),
          watchedDate: '',
          loggedAt: '',
          unwatched: true,
        };
      });
      const deletedById = new Map([...(legacyDeleted ?? []), ...(savedDeleted ?? [])].map((m) => [m.id, m]));
      const mergedDeleted = [...deletedById.values()];
      const mergedWatchlist = { ...legacyWatchlist, ...(savedWatchlist ?? {}) };
      // One-time sweep: drop watchlist entries that are already explicitly watched.
      const staleIds = Object.keys(mergedWatchlist).filter((id) => Boolean(mergedLog[id]?.watchedDate || mergedLog[id]?.unknownDate));
      if (staleIds.length) {
        for (const id of staleIds) delete mergedWatchlist[id];
        toast(`${staleIds.length} title${staleIds.length === 1 ? '' : 's'} removed from watchlist — already watched`);
      }
      setWatchLog(mergedLog);
      setUnwatchedMovies(mergedUnwatchedMovies);
      setDeletedMovies(mergedDeleted);
      deletedMoviesRef.current = mergedDeleted;
      setWatchlist(mergedWatchlist);
      setWatchlistOnly(savedWatchlistOnly ?? {});
      const persistedLog = Object.fromEntries(Object.entries(mergedLog).filter(([id, entry]) => !entry.unwatched && !mergedUnwatchedMovies[id]));
      await Promise.all([
        ...Object.entries(mergedLog).filter(([, entry]) => entry.unwatched).map(([id]) => deleteAppStateEntry(id)),
      ]);
      await Promise.all([
        writeAppState('watch-log', persistedLog),
        writeAppState('deleted-movies', mergedDeleted),
        writeAppState('watchlist', mergedWatchlist),
        writeAppState('watchlist-only', savedWatchlistOnly ?? {}),
        writeAppState('unwatched-movies', mergedUnwatchedMovies),
      ]);
      window.localStorage.removeItem(WATCH_LOG_STORAGE_KEY);
      window.localStorage.removeItem(DELETED_MOVIES_STORAGE_KEY);
      window.localStorage.removeItem(WATCHLIST_STORAGE_KEY);
      appStateLoaded.current = true;
    }).catch((error: unknown) => {
      console.error('Could not sync personal data with Neon.', error);
      if (!cancelled) {
        setDatabaseError(`Could not load or save your data in Neon: ${error instanceof Error ? error.message : 'unknown database error'}. Your previous browser copy is still available.`);
        appStateLoaded.current = true;
      }
    });
    return () => { cancelled = true; };
  }, []);

  const runMetadataBatch = async (sourceMovies: Movie[]) => {
    setEnrichingMetadata(true);
    setMoreMetadataAvailable(false);
    try {
      const hasMore = await enrichMoviesFromTMDB(
        sourceMovies.filter((movie) => !movie.poster_path),
        (movieId, metadata) => {
          setMovies((current) => current.map((movie) => movie.id === movieId ? { ...movie, ...metadata } : movie));
          const { tmdb_id, poster_path, release_year } = metadata;
          void updateMovie(movieId, { tmdb_id, poster_path, release_year });
        }
      );
      setMoreMetadataAvailable(hasMore);
    } finally {
      setEnrichingMetadata(false);
    }
  };

  const loadMovies = async () => {
    setLoading(true);
    setLoadingMoreMovies(true);
    let allMovies: Movie[] = [];
    const data = await getMovies((page, firstPage) => {
      const enrichedPage = applyBundledPosters(applyCachedTmdbMetadata(page));
      allMovies = firstPage ? enrichedPage : [...allMovies, ...enrichedPage];
      setMovies(allMovies);
      setLoading(false);
      setWatchLog((current) => {
        const next = { ...current };
        enrichedPage.forEach((movie) => {
          const previous = next[movie.id];
          next[movie.id] = {
            rating: previous?.rating ?? 0,
            watchedDate: previous?.watchedDate ?? '',
            unknownDate: previous?.unknownDate,
            loggedAt: previous?.loggedAt ?? '',
            review: previous?.review ?? '',
            watchedEpisodes: previous?.watchedEpisodes ?? [],
            watchedSeasons: previous?.watchedSeasons ?? [],
            episodes: previous?.episodes,
            statusOverride: previous?.statusOverride,
            unwatched: previous?.unwatched,
            totalSeasons: previous?.totalSeasons ?? 0,
            universe: previous?.universe ?? movie.universe ?? movie.franchise ?? '',
            universeOrder: previous?.universeOrder,
          };
        });
        return next;
      });
    }).catch((error: unknown) => {
      console.error('Could not load the collection.', error);
      setDatabaseError('Could not finish loading the collection. Check your connection and reload to try again.');
      return [] as Movie[];
    });
    if (!allMovies.length && data.length) {
      allMovies = applyBundledPosters(applyCachedTmdbMetadata(data));
      setMovies(allMovies);
    }
    setLoading(false);
    setLoadingMoreMovies(false);
    void runMetadataBatch(allMovies).then(() => {
      void enrichRuntimesFromTMDB(allMovies, (updates) => {
        setMovies((current) => current.map((movie) => {
          const patch = updates.get(movie.id);
          return patch ? { ...movie, ...patch } : movie;
        }));
      });
    });
  };

  useEffect(() => {
    if (loadStarted.current) return;
    loadStarted.current = true;
    void loadMovies();
    void hydrateMetadataCacheFromServer().then(() => {
      setMovies((current) => (current.length ? applyBundledPosters(applyCachedTmdbMetadata(current)) : current));
    });
  }, []);

  useEffect(() => {
    if (!appStateLoaded.current) return;
    deletedMoviesRef.current = deletedMovies;
    const timer = window.setTimeout(() => {
      void writeAppState('deleted-movies', deletedMovies)
        .catch((error: unknown) => setDatabaseError(error instanceof Error ? error.message : 'Could not save recovery data to Neon.'));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [deletedMovies]);

  useEffect(() => {
    if (!appStateLoaded.current) return;
    const timer = window.setTimeout(() => {
      void writeAppState('watchlist', watchlist)
        .catch((error: unknown) => setDatabaseError(error instanceof Error ? error.message : 'Could not save watchlist to Neon.'));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [watchlist]);

  useEffect(() => {
    if (!appStateLoaded.current) return;
    const timer = window.setTimeout(() => {
      void writeAppState('watchlist-only', watchlistOnly)
        .catch((error: unknown) => setDatabaseError(error instanceof Error ? error.message : 'Could not save watchlist to Neon.'));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [watchlistOnly]);

  useEffect(() => {
    if (!appStateLoaded.current) return;
    const timer = window.setTimeout(() => {
      void writeAppState('unwatched-movies', unwatchedMovies)
        .catch((error: unknown) => setDatabaseError(error instanceof Error ? error.message : 'Could not save watched history changes to Neon.'));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [unwatchedMovies]);

  // One-time backfill: titles counted as watched only via the created_at fallback
  // get yesterday's date so they show up correctly in the Logbook/Stats.
  useEffect(() => {
    if (dateBackfillDone.current || !appStateLoaded.current || loading || loadingMoreMovies || !movies.length) return;
    dateBackfillDone.current = true;
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const yesterday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const next = { ...watchLog };
    let changed = 0;
    for (const movie of movies) {
      const entry = watchLog[movie.id];
      if (entry?.watchedDate || entry?.unwatched) continue;
      if (!resolveWatchEntry(movie, entry, Boolean(watchlist[movie.id]))) continue;
      next[movie.id] = { ...(entry ?? emptyWatchLogEntry()), watchedDate: yesterday, loggedAt: entry?.loggedAt || yesterday };
      changed += 1;
    }
    if (!changed) return;
    setWatchLog(next);
    void writeAppState('watch-log', next)
      .catch((error: unknown) => setDatabaseError(error instanceof Error ? error.message : 'Could not save watch dates to Neon.'));
    toast(`Set watch date to yesterday for ${changed} title${changed === 1 ? '' : 's'}`);
  }, [movies, watchLog, watchlist, loading, loadingMoreMovies, toast]);

  // One-time cleanup: bulk-imported titles from October 2026 whose watchedDate
  // equals their import created_at date are marked "Watched earlier" (unknownDate).
  const octoberCleanupDone = useRef(false);
  useEffect(() => {
    const CLEANUP_KEY = 'watchlog.october-import-cleanup.v1';
    if (octoberCleanupDone.current || !appStateLoaded.current || loading || loadingMoreMovies || !movies.length) return;
    if (window.localStorage.getItem(CLEANUP_KEY) === 'done') {
      octoberCleanupDone.current = true;
      return;
    }
    octoberCleanupDone.current = true;
    const next = { ...watchLog };
    let changed = 0;
    for (const movie of movies) {
      const entry = watchLog[movie.id];
      if (!entry || entry.unwatched || entry.unknownDate || !entry.watchedDate) continue;
      const watchedDay = entry.watchedDate.slice(0, 10);
      const createdDay = movie.created_at?.slice(0, 10) ?? '';
      if (watchedDay.startsWith('2026-10-') && watchedDay === createdDay) {
        next[movie.id] = { ...entry, watchedDate: '', unknownDate: true };
        changed += 1;
      }
    }
    window.localStorage.setItem(CLEANUP_KEY, 'done');
    if (!changed) return;
    setWatchLog(next);
    void writeAppState('watch-log', next)
      .catch((error: unknown) => setDatabaseError(error instanceof Error ? error.message : 'Could not save watch dates to Neon.'));
    toast(`Marked ${changed} bulk-imported title${changed === 1 ? '' : 's'} as Watched earlier`);
  }, [movies, watchLog, loading, loadingMoreMovies, toast]);

  /* ------------------------------- handlers -------------------------------- */

  const openLogWatch = useCallback((movie: Movie | null = null) => {
    setLogWatchInitial(movie);
    setLogWatchOpen(true);
  }, []);

  const openDetail = useCallback((movie: Movie) => setDetailId(movie.id), []);

  const saveWatchLog = useCallback((movieId: string, entry: WatchLogEntry, options?: { silentToast?: boolean }) => {
    const loggedEntry: WatchLogEntry = { ...entry, loggedAt: new Date().toISOString(), unwatched: false };
    setWatchLog((prev) => ({ ...prev, [movieId]: loggedEntry }));
    setMovies((current) => current.map((movie) => movie.id === movieId
      ? { ...movie, universe: entry.universe || undefined, universeOrder: entry.universeOrder, franchise: entry.universe || null }
      : movie));
    setSaveStatus('saving');
    // Keep the catalog record, while moving the title from planned into watched history.
    let nextWatchlist = watchlist;
    let nextUnwatchedMovies = unwatchedMovies;
    const isWatched = Boolean(entry.watchedDate || entry.unknownDate);
    if (isWatched) {
      if (watchlist[movieId]) {
        nextWatchlist = { ...watchlist };
        delete nextWatchlist[movieId];
        setWatchlist(nextWatchlist);
      }
      if (unwatchedMovies[movieId]) {
        nextUnwatchedMovies = { ...unwatchedMovies };
        delete nextUnwatchedMovies[movieId];
        setUnwatchedMovies(nextUnwatchedMovies);
      }
    }
    const writes = [
      writeAppState('watch-log', loggedEntry, movieId),
      updateMovie(movieId, { franchise: entry.universe || null }),
      ...(nextWatchlist !== watchlist ? [writeAppState('watchlist', nextWatchlist)] : []),
    ];
    void Promise.all(writes)
      .then(() => nextUnwatchedMovies !== unwatchedMovies
        ? writeAppState('unwatched-movies', nextUnwatchedMovies)
        : undefined)
      .then(() => setSaveStatus('saved'))
      .catch(() => setSaveStatus('error'));
    if (!options?.silentToast) {
      toast(isWatched ? 'Watch logged' : 'Watch list updated');
      if (isWatched) setBurstTrigger((c) => c + 1);
    }
  }, [toast, watchlist, unwatchedMovies]);

  const bulkUpdateWatchLog = useCallback((updates: Array<{ movieId: string; entry: WatchLogEntry }>) => {
    if (!updates.length) return;
    const now = new Date().toISOString();
    setWatchLog((prev) => {
      const next = { ...prev };
      updates.forEach(({ movieId, entry }) => {
        next[movieId] = { ...entry, loggedAt: entry.loggedAt || now, unwatched: false };
      });
      return next;
    });
    setSaveStatus('saving');
    void Promise.all(
      updates.map(({ movieId, entry }) =>
        writeAppState('watch-log', { ...entry, loggedAt: entry.loggedAt || now, unwatched: false }, movieId)
      )
    )
      .then(() => setSaveStatus('saved'))
      .catch(() => setSaveStatus('error'));
    toast(`Updated ${updates.length} ${updates.length === 1 ? 'entry' : 'entries'}`);
  }, [toast]);

  /** Merge episode-level series progress into a watch log entry and persist it. */
  const updateSeriesProgress = useCallback((movieId: string, patch: Partial<WatchLogEntry>) => {
    const base = watchLog[movieId] ?? emptyWatchLogEntry();
    const next = { ...base, ...patch };
    setWatchLog((prev) => ({ ...prev, [movieId]: next }));
    setSaveStatus('saving');
    void writeAppState('watch-log', next, movieId)
      .then(() => setSaveStatus('saved'))
      .catch(() => setSaveStatus('error'));
    toast('Progress saved');
  }, [watchLog, toast]);

  /** One-tap "watched" for the next episode of a series (Home continue-watching). */
  const markEpisodeWatched = useCallback(async (movie: Movie, season: number, episode: number) => {
    const seasons = await getSeriesSeasons(movie);
    const base = watchLog[movie.id] ?? emptyWatchLogEntry();
    const patch = applyEpisodeChanges(base, movie, seasons, [{ season, episode, watched: true }]);
    updateSeriesProgress(movie.id, patch);
  }, [watchLog, updateSeriesProgress]);

  const handleMovieAdded = useCallback((movie: Movie, options?: { watchlistOnly?: boolean }) => {
    cacheMovieMetadata(movie);
    setMovies((prev) => prev.some((m) => m.id === movie.id) ? prev : [...prev, movie]);
    if (options?.watchlistOnly) {
      setWatchlistOnly((prev) => prev[movie.id] ? prev : { ...prev, [movie.id]: true });
    }
    setWatchLog((prev) => ({
      ...prev,
      [movie.id]: prev[movie.id] ?? { ...emptyWatchLogEntry(), watchedDate: '' },
    }));
  }, []);

  const handleMovieUpdated = useCallback((updated: Movie) => {
    setMovies((prev) => prev.map((m) => m.id === updated.id ? updated : m));
  }, []);

  const handleMovieDelete = async (movie: Movie) => {
    setDatabaseError('');
    const nextDeleted = [...deletedMoviesRef.current.filter((m) => m.id !== movie.id), movie];
    try {
      await writeAppState('deleted-movies', nextDeleted);
      deletedMoviesRef.current = nextDeleted;
    } catch (error) {
      setDatabaseError(error instanceof Error ? `Could not save a recovery copy to Neon: ${error.message}` : 'Could not save a recovery copy to Neon.');
      return;
    }
    if (await deleteMovie(movie.id)) {
      setDeletedMovies(deletedMoviesRef.current);
      setMovies((prev) => prev.filter((m) => m.id !== movie.id));
      setWatchlist((prev) => {
        if (!prev[movie.id]) return prev;
        const next = { ...prev };
        delete next[movie.id];
        return next;
      });
      setWatchlistOnly((prev) => {
        if (!prev[movie.id]) return prev;
        const next = { ...prev };
        delete next[movie.id];
        return next;
      });
      setDetailId(null);
      toast(`“${movie.title}” moved to Recently Deleted`);
    } else {
      const rollback = deletedMoviesRef.current.filter((m) => m.id !== movie.id);
      deletedMoviesRef.current = rollback;
      setDeletedMovies(rollback);
      void writeAppState('deleted-movies', rollback);
      setDatabaseError('Could not delete this title from the database. Check your connection and try again.');
    }
  };

  const handleMovieRestore = async (movie: Movie) => {
    setDatabaseError('');
    const restored = await restoreMovie(movie);
    if (!restored) {
      setDatabaseError('Could not restore this title. Check your connection and try again.');
      return;
    }
    setMovies((current) => [...current, { ...movie, ...restored }].sort((a, b) => a.title.localeCompare(b.title)));
    const remaining = deletedMoviesRef.current.filter((m) => m.id !== movie.id);
    deletedMoviesRef.current = remaining;
    setDeletedMovies(remaining);
    toast(`“${movie.title}” restored`);
  };

  const handlePermanentDelete = async (movie: Movie) => {
    const remaining = deletedMoviesRef.current.filter((m) => m.id !== movie.id);
    deletedMoviesRef.current = remaining;
    setDeletedMovies(remaining);
    void writeAppState('deleted-movies', remaining);
    await deleteMovie(movie.id);
    toast(`“${movie.title}” permanently deleted`);
  };

  const toggleWatchlist = useCallback((movie: Movie) => {
    const removing = Boolean(watchlist[movie.id]);
    const wasWatchlistOnly = Boolean(watchlistOnly[movie.id]);
    setWatchlist((prev) => {
      const next = { ...prev };
      if (next[movie.id]) {
        delete next[movie.id];
        toast(`Removed “${movie.title}” from watchlist`);
      } else {
        next[movie.id] = new Date().toISOString();
        toast(`Added “${movie.title}” to watchlist`);
      }
      return next;
    });
    // Watchlist-only titles exist solely for the watchlist — removing them
    // deletes the catalog row so they don't linger in the library.
    if (removing && wasWatchlistOnly) {
      setWatchlistOnly((prev) => {
        if (!prev[movie.id]) return prev;
        const next = { ...prev };
        delete next[movie.id];
        return next;
      });
      setMovies((prev) => prev.filter((m) => m.id !== movie.id));
      void deleteMovie(movie.id).then((deleted) => {
        if (!deleted) setDatabaseError('Could not delete this title from the database. It may reappear after reload.');
      });
    }
  }, [toast, watchlist, watchlistOnly]);

  const handleImportJson = useCallback(async (payload: unknown): Promise<string | null> => {
    const data = payload as {
      movies?: Movie[];
      watchLog?: WatchLogMap;
      watchlist?: Record<string, string>;
      watchlistOnly?: Record<string, boolean>;
      deletedMovies?: Movie[];
    };
    if (!data || !Array.isArray(data.movies)) return 'This does not look like a Watchlog backup.';
    try {
      for (const movie of data.movies) {
        await restoreMovie(movie);
      }
      const log = data.watchLog ?? {};
      const list = data.watchlist ?? {};
      const deleted = data.deletedMovies ?? [];
      await Promise.all([
        writeAppState('watch-log', log),
        writeAppState('watchlist', list),
        ...(data.watchlistOnly ? [writeAppState('watchlist-only', data.watchlistOnly)] : []),
        writeAppState('deleted-movies', deleted),
      ]);
      toast('Backup imported — reloading…');
      window.setTimeout(() => window.location.reload(), 900);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Import failed.';
    }
  }, [toast]);

  /* --------------------------- keyboard shortcuts --------------------------- */

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target?.isContentEditable;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (!typing && !event.metaKey && !event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'l') {
        event.preventDefault();
        openLogWatch(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openLogWatch]);

  /* --------------------------------- render --------------------------------- */

  const detailMovie = detailId ? movies.find((m) => m.id === detailId) ?? null : null;
  // Titles added straight from the watchlist picker stay out of the library
  // pages and counts; they only live on the Watchlist (and in watch history).
  const libraryMovies = useMemo(() => {
    const ids = Object.keys(watchlistOnly);
    if (!ids.length) return movies;
    const hidden = new Set(ids);
    return movies.filter((m) => !hidden.has(m.id));
  }, [movies, watchlistOnly]);
  const pageProps = {
    movies: libraryMovies,
    watchLog,
    watchlist,
    loading,
    onMovieOpen: openDetail,
    onLogWatch: openLogWatch,
  };

  return (
    <div className="wl-app">
      <Navbar
        route={route}
        movies={movies}
        watchLog={watchLog}
        watchlist={watchlist}
        watchlistOnly={watchlistOnly}
        deletedMovies={deletedMovies}
        onOpenPalette={() => setPaletteOpen(true)}
        onLogWatch={() => openLogWatch(null)}
      />
      <div className="wl-main">
        <main className="wl-content">
          {databaseError && (
            <div className="wl-banner wl-banner-error" role="alert">{databaseError}</div>
          )}
          {saveStatus === 'error' && (
            <div className="wl-banner wl-banner-error" role="alert">
              Could not save your watch log.{' '}
              <button
                type="button"
                className="wl-link-btn"
                onClick={() => {
                  setSaveStatus('saving');
                  void Promise.all([
                    writeAppState('unwatched-movies', unwatchedMovies),
                    ...Object.entries(watchLog).map(([id, entry]) => entry.unwatched
                      ? deleteAppStateEntry(id)
                      : writeAppState('watch-log', entry, id)),
                  ])
                    .then(() => setSaveStatus('saved'))
                    .catch(() => setSaveStatus('error'));
                }}
              >
                Retry
              </button>
            </div>
          )}
          {loadingMoreMovies && !loading && (
            <p className="wl-loading-note" role="status">Loading more titles from your collection…</p>
          )}
          {enrichingMetadata && (
            <p className="wl-loading-note" role="status">Fetching missing poster details…</p>
          )}
          {moreMetadataAvailable && !enrichingMetadata && (
            <button type="button" className="wl-link-btn wl-metadata-btn" onClick={() => void runMetadataBatch(movies)}>
              Fetch the next batch of poster matches
            </button>
          )}

          <AnimatePresence mode="wait" initial={false}>
            <PageTransition key={route}>
              {route === 'home' && <HomePage {...pageProps} movies={movies} onEpisodeWatched={(m, s, e) => void markEpisodeWatched(m, s, e)} />}
              {route === 'library' && (
                <LibraryPage
                  {...pageProps}
                  movies={movies}
                  watchlistOnly={watchlistOnly}
                  initialTab={initialTabFromPath(window.location.pathname)}
                  onToggleWatchlist={toggleWatchlist}
                  onMarkWatched={(movie) => openLogWatch(movie)}
                  onMovieAdded={handleMovieAdded}
                />
              )}
              {route === 'diary' && (
                <DiaryPage
                  movies={movies}
                  watchLog={watchLog}
                  watchlist={watchlist}
                  onMovieOpen={openDetail}
                  onRate={(id, entry) => saveWatchLog(id, entry, { silentToast: true })}
                  onOpenBulkEdit={() => setBulkEditOpen(true)}
                  onOpenQuickRate={() => setQuickRateOpen(true)}
                />
              )}
              {route === 'stats' && (
                <StatsPage
                  movies={movies}
                  watchLog={watchLog}
                  watchlist={watchlist}
                  onOpenRecap={() => navigate('/wrapped')}
                />
              )}
              {route === 'wrapped' && <WrappedPage movies={movies} watchLog={watchLog} />}
              {route === 'settings' && (
                <SettingsPage
                  movies={movies}
                  watchLog={watchLog}
                  watchlist={watchlist}
                  watchlistOnly={watchlistOnly}
                  deletedMovies={deletedMovies}
                  onRestore={(movie) => void handleMovieRestore(movie)}
                  onPermanentDelete={(movie) => void handlePermanentDelete(movie)}
                  onImportJson={handleImportJson}
                  onOpenCsvImport={() => setIsImportModalOpen(true)}
                />
              )}
            </PageTransition>
          </AnimatePresence>
        </main>
      </div>
      <MobileNav
        route={route}
        movies={movies}
        watchLog={watchLog}
        watchlist={watchlist}
        watchlistOnly={watchlistOnly}
        deletedMovies={deletedMovies}
        onOpenPalette={() => setPaletteOpen(true)}
        onLogWatch={() => openLogWatch(null)}
      />

      <CommandPalette
        isOpen={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        movies={libraryMovies}
        onOpenMovie={openDetail}
        onLogWatch={(movie) => openLogWatch(movie ?? null)}
      />

      <LogWatchModal
        isOpen={logWatchOpen}
        onClose={() => { setLogWatchOpen(false); setLogWatchInitial(null); }}
        movies={movies}
        watchLog={watchLog}
        watchlist={watchlist}
        initialMovie={logWatchInitial}
        onSave={saveWatchLog}
        onMovieAdded={handleMovieAdded}
      />

      <BulkEditModal
        isOpen={bulkEditOpen}
        onClose={() => setBulkEditOpen(false)}
        movies={movies}
        watchLog={watchLog}
        watchlist={watchlist}
        onBulkUpdate={bulkUpdateWatchLog}
      />

      <QuickRateModal
        isOpen={quickRateOpen}
        onClose={() => setQuickRateOpen(false)}
        movies={movies}
        watchLog={watchLog}
        watchlist={watchlist}
        onRate={(id, entry) => saveWatchLog(id, entry, { silentToast: true })}
      />

      <DetailDrawer
        movie={detailMovie}
        watchLogEntry={detailMovie ? watchLog[detailMovie.id] : undefined}
        inWatchlist={detailMovie ? Boolean(watchlist[detailMovie.id]) : false}
        onClose={() => setDetailId(null)}
        onLogWatch={(movie) => { setDetailId(null); openLogWatch(movie); }}
        onEdit={(movie) => { setEditingMovie(movie); setIsEditModalOpen(true); }}
        onDelete={(movie) => void handleMovieDelete(movie)}
        onToggleWatchlist={toggleWatchlist}
        onSeriesProgress={updateSeriesProgress}
        onMovieUpdated={handleMovieUpdated}
      />

      {editingMovie && isEditModalOpen && (
        <Suspense fallback={null}>
          <EditModal
            isOpen
            onClose={() => { setIsEditModalOpen(false); setEditingMovie(null); }}
            movie={editingMovie}
            onMovieUpdated={handleMovieUpdated}
          />
        </Suspense>
      )}

      {isImportModalOpen && (
        <Suspense fallback={null}>
          <ImportModal
            isOpen
            onClose={() => setIsImportModalOpen(false)}
            onImportComplete={() => window.location.reload()}
          />
        </Suspense>
      )}
      <BurstEffect trigger={burstTrigger} />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
