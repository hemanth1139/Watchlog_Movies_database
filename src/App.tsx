import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, LayoutGrid, List, Plus, RefreshCw, Search, X } from 'lucide-react';
import Header from './components/Header';
import type { AppView } from './components/Sidebar';
import NetflixBillboard from './components/NetflixBillboard';
import type { Movie } from './types/movie';
import { deleteMovie, getMovies, restoreMovie, updateMovie } from './lib/database';
import { deleteAppStateEntry, readAppState, writeAppState } from './lib/appState';
import { emptyWatchLogEntry, type WatchLogEntry, type WatchLogMap } from './types/watchLog';
import { applyCachedTmdbMetadata, cacheMovieMetadata, enrichMoviesFromTMDB, getMovieDetails } from './lib/tmdb';
import { applyBundledPosters } from './lib/bundledPosters';
import { normalizeGenreName } from './lib/genres';
import { isAnimeTitle } from './lib/animeUtils';

type SortMode = 'recent' | 'az' | 'year' | 'rating' | 'timeline';
type ViewMode = 'grid' | 'list';
type SaveStatus = 'saved' | 'saving' | 'error';
const WATCH_LOG_STORAGE_KEY = 'watchlog.entries.v1';
const INITIAL_VISIBLE_MOVIES = 48;
const MOVIES_PER_PAGE = 48;
const FEATURED_MOVIES_STORAGE_KEY = 'watchlog.featured-movies.v1';
const DELETED_MOVIES_STORAGE_KEY = 'watchlog.deleted-movies.v1';
const UNIVERSE_CLEANUP_STORAGE_KEY = 'watchlog.universe-cleanup.v1';
const ALLOWED_UNIVERSES = new Set(['Marvel Cinematic Universe', 'The Conjuring Universe', 'DC Universe', 'Disney & Pixar']);
const EMPTY_WATCH_LOG: WatchLogMap = {};
const NetflixDetailModal = lazy(() => import('./components/NetflixDetailModal'));
const AddTitleModal = lazy(() => import('./components/AddTitleModal'));
const EditModal = lazy(() => import('./components/EditModal'));
const WatchLogModal = lazy(() => import('./components/WatchLogModal'));
const LogbookPage = lazy(() => import('./components/LogbookPage'));
const CategoryShelf = lazy(() => import('./components/CategoryShelf'));
const GenreFilters = lazy(() => import('./components/GenreFilters'));
const PosterGrid = lazy(() => import('./components/PosterGrid'));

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
      rewatch: entry.rewatch ?? false,
      review: entry.review ?? '',
      watchedEpisodes: entry.watchedEpisodes ?? [],
      totalSeasons: entry.totalSeasons ?? 0,
      universe: !shouldCleanUniverses || ALLOWED_UNIVERSES.has(entry.universe ?? '') ? entry.universe ?? '' : '',
      universeOrder: entry.universeOrder,
      watchedSeasons: entry.watchedSeasons ?? [],
    }]));
    if (shouldCleanUniverses) window.localStorage.setItem(UNIVERSE_CLEANUP_STORAGE_KEY, 'done');
    return watchLog;
  } catch {
    return {};
  }
}

function loadDeletedMovies(): Movie[] {
  try {
    const saved = window.localStorage.getItem(DELETED_MOVIES_STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) as unknown : [];
    return Array.isArray(parsed) ? parsed as Movie[] : [];
  } catch { return []; }
}

export default function App() {
  const [movies, setMovies] = useState<Movie[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMoreMovies, setLoadingMoreMovies] = useState(true);
  const [enrichingMetadata, setEnrichingMetadata] = useState(false);
  const [moreMetadataAvailable, setMoreMetadataAvailable] = useState(false);
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState(''); // global navbar search
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [localSearchQuery, setLocalSearchQuery] = useState(''); // per-tab search
  const deferredLocalSearchQuery = useDeferredValue(localSearchQuery);
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [animeKind, setAnimeKind] = useState<'all' | 'movie' | 'series'>('all');
  const [selectedUniverse, setSelectedUniverse] = useState('');
  const [featuredIndex, setFeaturedIndex] = useState(() => Math.floor(Math.random() * 5));
  const [featuredSeed] = useState(() => Math.random());
  const [previousFeaturedIds] = useState<string[]>(() => {
    try { return JSON.parse(window.localStorage.getItem(FEATURED_MOVIES_STORAGE_KEY) || '[]') as string[]; }
    catch { return []; }
  });
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [activeView, setActiveView] = useState<AppView>('Home');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isWatchModalOpen, setIsWatchModalOpen] = useState(false);
  const [watchingMovie, setWatchingMovie] = useState<Movie | null>(null);
  const [detailsMovie, setDetailsMovie] = useState<Movie | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingMovie, setEditingMovie] = useState<Movie | null>(null);
  const [watchLog, setWatchLog] = useState<WatchLogMap>(loadWatchLog);
  const [deletedMovies, setDeletedMovies] = useState<Movie[]>(loadDeletedMovies);
  const deletedMoviesRef = useRef(deletedMovies);
  const [deleteError, setDeleteError] = useState('');
  const [databaseError, setDatabaseError] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [visibleCountState, setVisibleCountState] = useState({ key: '', count: INITIAL_VISIBLE_MOVIES });
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const loadStarted = useRef(false);
  const appStateLoaded = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const legacyWatchLog = loadWatchLog();
    const legacyDeletedMovies = loadDeletedMovies();
    void Promise.all([readAppState<WatchLogMap>('watch-log'), readAppState<Movie[]>('deleted-movies')]).then(async ([savedLog, savedDeleted]) => {
      if (cancelled) return;
      const mergedLog = { ...legacyWatchLog, ...(savedLog ?? {}) };
      const deletedById = new Map([...(legacyDeletedMovies ?? []), ...(savedDeleted ?? [])].map((movie) => [movie.id, movie]));
      const mergedDeleted = [...deletedById.values()];
      setWatchLog(mergedLog);
      setDeletedMovies(mergedDeleted);
      deletedMoviesRef.current = mergedDeleted;
      await Promise.all([writeAppState('watch-log', mergedLog), writeAppState('deleted-movies', mergedDeleted)]);
      window.localStorage.removeItem(WATCH_LOG_STORAGE_KEY);
      window.localStorage.removeItem(DELETED_MOVIES_STORAGE_KEY);
      appStateLoaded.current = true;
    }).catch((error: unknown) => {
      console.error('Could not sync personal data with Neon.', error);
      if (!cancelled) {
        setDatabaseError(`Could not load or save your watch log in Neon: ${error instanceof Error ? error.message : 'unknown database error'}. Your previous browser copy is still available.`);
        appStateLoaded.current = true;
      }
    });
    return () => { cancelled = true; };
  }, []);

  const runMetadataBatch = async (sourceMovies: Movie[]) => {
    setEnrichingMetadata(true);
    setMoreMetadataAvailable(false);
    try {
      const hasMore = await enrichMoviesFromTMDB(sourceMovies.filter((movie) => !movie.poster_path), (movieId, metadata) => {
        setMovies((current) => current.map((movie) => movie.id === movieId ? { ...movie, ...metadata } : movie));
        const { tmdb_id, poster_path, release_year } = metadata;
        void updateMovie(movieId, { tmdb_id, poster_path, release_year });
      });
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
            rewatch: previous?.rewatch ?? false,
            review: previous?.review ?? '',
            watchedEpisodes: previous?.watchedEpisodes ?? [],
            watchedSeasons: previous?.watchedSeasons ?? [],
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
    void runMetadataBatch(allMovies);
  };

  useEffect(() => {
    if (loadStarted.current) return;
    loadStarted.current = true;
    void loadMovies();
  }, []);

  useEffect(() => {
    if (!appStateLoaded.current) return;
    deletedMoviesRef.current = deletedMovies;
    const timer = window.setTimeout(() => { void writeAppState('deleted-movies', deletedMovies).catch((error: unknown) => setDatabaseError(error instanceof Error ? error.message : 'Could not save recovery data to Neon.')); }, 500);
    return () => window.clearTimeout(timer);
  }, [deletedMovies]);

  useEffect(() => {
    const onScroll = () => setShowBackToTop(window.scrollY > 500);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const visibleCountKey = JSON.stringify([activeView, searchQuery, localSearchQuery, selectedGenres, selectedUniverse, animeKind, sortMode]);
  const visibleMovieCount = visibleCountState.key === visibleCountKey ? visibleCountState.count : INITIAL_VISIBLE_MOVIES;
  const showMoreMovies = () => setVisibleCountState({ key: visibleCountKey, count: visibleMovieCount + MOVIES_PER_PAGE });

  const handleGenreToggle = useCallback((genre: string) => {
    if (genre === 'All') { setSelectedGenres([]); return; }
    setSelectedGenres((prev) => prev.includes(genre) ? prev.filter((item) => item !== genre) : [...prev, genre]);
  }, []);

  const hasActiveFilters = selectedGenres.length > 0
    || localSearchQuery.trim().length > 0
    || searchQuery.trim().length > 0
    || Boolean(selectedUniverse)
    || (activeView === 'Anime' && animeKind !== 'all');

  const clearFilters = useCallback(() => {
    setSelectedGenres([]);
    setSearchQuery('');
    setLocalSearchQuery('');
    setSelectedUniverse('');
    setAnimeKind('all');
  }, []);

  const handleTitleAdded = useCallback((movie: Movie) => {
    cacheMovieMetadata(movie);
    setMovies((prev) => [...prev, movie]);
    setWatchLog((prev) => ({
      ...prev,
      [movie.id]: {
        ...emptyWatchLogEntry(),
        watchedDate: new Date().toISOString().slice(0, 10),
      },
    }));
  }, []);

  const handleMovieEdit = useCallback((movie: Movie) => {
    setEditingMovie(movie);
    setIsEditModalOpen(true);
  }, []);

  const handleMovieUpdated = useCallback((updatedMovie: Movie) => {
    setMovies((prev) => prev.map((item) => item.id === updatedMovie.id ? updatedMovie : item));
  }, []);

  const handleMovieDelete = async (movie: Movie) => {
    setDeleteError('');
    const nextDeletedMovies = [...deletedMoviesRef.current.filter((item) => item.id !== movie.id), movie];
    try {
      await writeAppState('deleted-movies', nextDeletedMovies);
      deletedMoviesRef.current = nextDeletedMovies;
    } catch (error) {
      setDeleteError(error instanceof Error ? `Could not save a recovery copy to Neon: ${error.message}` : 'Could not save a recovery copy to Neon.');
      return;
    }
    if (await deleteMovie(movie.id)) {
      setDeletedMovies(deletedMoviesRef.current);
      setMovies((prev) => prev.filter((item) => item.id !== movie.id));
    } else {
      const rollback = deletedMoviesRef.current.filter((item) => item.id !== movie.id);
      deletedMoviesRef.current = rollback;
      setDeletedMovies(rollback);
      void writeAppState('deleted-movies', rollback);
      setDeleteError('Could not delete this title from the database. Check your connection and try again.');
    }
  };

  const handleMovieRestore = async (movie: Movie) => {
    setDeleteError('');
    const restored = await restoreMovie(movie);
    if (!restored) {
      setDeleteError('Could not restore this title. Check your connection and try again.');
      return;
    }
    setMovies((current) => [...current, { ...movie, ...restored }].sort((a, b) => a.title.localeCompare(b.title)));
    const remainingDeletedMovies = deletedMoviesRef.current.filter((item) => item.id !== movie.id);
    deletedMoviesRef.current = remainingDeletedMovies;
    setDeletedMovies(remainingDeletedMovies);
  };

  const handlePageChange = useCallback((view: AppView) => {
    setActiveView(view);
    setSearchQuery(''); // Clears global search so user isn't trapped in search view
    setSelectedGenres([]);
    setLocalSearchQuery('');
    setSortMode('recent');
    setSelectedUniverse('');
    setAnimeKind('all');
    setExpandedCategories({});
  }, []);

  const openWatchLog = useCallback((movie: Movie | null = null) => {
    setWatchingMovie(movie);
    setIsWatchModalOpen(true);
  }, []);

  const saveWatchLog = useCallback((movieId: string, entry: WatchLogEntry) => {
    setWatchLog((prev) => ({ ...prev, [movieId]: entry }));
    setMovies((current) => current.map((movie) => movie.id === movieId ? { ...movie, universe: entry.universe || undefined, universeOrder: entry.universeOrder, franchise: entry.universe || null } : movie));
    setSaveStatus('saving');
    void Promise.all([writeAppState('watch-log', entry, movieId), updateMovie(movieId, { franchise: entry.universe || null })])
      .then(() => setSaveStatus('saved'))
      .catch(() => setSaveStatus('error'));
  }, []);

  const removeWatchLog = useCallback((movieId: string) => {
    setWatchLog((prev) => {
      const next = { ...prev };
      delete next[movieId];
      return next;
    });
    setSaveStatus('saving');
    void deleteAppStateEntry(movieId)
      .then(() => setSaveStatus('saved'))
      .catch(() => setSaveStatus('error'));
  }, []);

  const categoryWatchLog = selectedUniverse ? watchLog : EMPTY_WATCH_LOG;
  const titleSearchIndex = useMemo(() => new Map(movies.map((movie) => [movie.id, movie.title.toLocaleLowerCase()])), [movies]);
  const selectedGenreKeys = useMemo(() => selectedGenres.map((genre) => normalizeGenreName(genre).toLocaleLowerCase()), [selectedGenres]);

  // Split categoryMovies into smaller memoized computations
  const moviesByTypeAndAnime = useMemo(() => {
    return movies.filter((movie) => {
      if (activeView === 'Movies' && (movie.type !== 'Movie' || isAnimeTitle(movie))) return false;
      if (activeView === 'Series' && (movie.type !== 'TV Series' || isAnimeTitle(movie))) return false;
      if (activeView === 'Anime' && !isAnimeTitle(movie)) return false;
      if (activeView === 'Anime' && animeKind === 'movie' && movie.type !== 'Movie') return false;
      if (activeView === 'Anime' && animeKind === 'series' && movie.type !== 'TV Series') return false;
      return true;
    });
  }, [movies, activeView, animeKind]);

  const categoryMovies = useMemo(() => {
    return moviesByTypeAndAnime.filter((movie) => {
      if (selectedUniverse && activeView === 'Movies') {
        const universe = categoryWatchLog[movie.id]?.universe || movie.universe || movie.franchise || '';
        if (universe !== selectedUniverse || movie.type !== 'Movie') return false;
      }
      if (selectedUniverse && (activeView === 'Series' || activeView === 'Anime') && (categoryWatchLog[movie.id]?.universe || movie.universe || movie.franchise || '') !== selectedUniverse) return false;
      return true;
    });
  }, [moviesByTypeAndAnime, selectedUniverse, activeView, categoryWatchLog]);

  const sortWatchLog = watchLog;

  const globalFilteredMovies = useMemo(() => {
    const query = deferredSearchQuery.trim().toLowerCase();
    if (!query) return [];
    return dedupeMovies(movies.filter((movie) => titleSearchIndex.get(movie.id)?.includes(query)))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [movies, deferredSearchQuery, titleSearchIndex]);

  const filteredMovies = useMemo(() => {
    const query = deferredLocalSearchQuery.trim().toLowerCase();
    const matchingMovies = categoryMovies.filter((movie) => {
      if (selectedGenreKeys.length && !selectedGenreKeys.some((genre) => genre === 'mcu'
        ? /marvel/i.test(movie.universe || movie.franchise || '') || movie.genres.some((item) => item.toLowerCase() === 'mcu')
        : movie.genres.some((item) => normalizeGenreName(item).toLocaleLowerCase().includes(genre)))) return false;
      return !query || titleSearchIndex.get(movie.id)?.includes(query);
    });
    const titles = dedupeMovies(matchingMovies);
    if (activeView === 'Home') {
      const watchedAt = (movie: Movie) => new Date(sortWatchLog[movie.id]?.watchedDate || movie.created_at).getTime() || 0;
      return titles.sort((a, b) => watchedAt(b) - watchedAt(a) || (b.release_year ?? 0) - (a.release_year ?? 0) || a.title.localeCompare(b.title));
    }
    return titles.sort((a, b) => {
      if (sortMode === 'timeline' && activeView === 'Movies' && selectedUniverse) {
        return (sortWatchLog[a.id]?.universeOrder ?? Number.MAX_SAFE_INTEGER) - (sortWatchLog[b.id]?.universeOrder ?? Number.MAX_SAFE_INTEGER) || (a.release_year ?? 0) - (b.release_year ?? 0);
      }
      if (sortMode === 'year') return (b.release_year ?? 0) - (a.release_year ?? 0) || a.title.localeCompare(b.title);
      if (sortMode === 'rating') return (sortWatchLog[b.id]?.rating ?? 0) - (sortWatchLog[a.id]?.rating ?? 0) || a.title.localeCompare(b.title);
      if (sortMode === 'az') return a.title.localeCompare(b.title);
      // 'recent'
      const aTime = sortWatchLog[a.id]?.watchedDate ? new Date(sortWatchLog[a.id].watchedDate).getTime() : 0;
      const bTime = sortWatchLog[b.id]?.watchedDate ? new Date(sortWatchLog[b.id].watchedDate).getTime() : 0;
      return bTime - aTime || (b.release_year ?? 0) - (a.release_year ?? 0) || a.title.localeCompare(b.title);
    });
  }, [categoryMovies, activeView, selectedGenreKeys, titleSearchIndex, deferredLocalSearchQuery, sortMode, selectedUniverse, sortWatchLog]);

  const collectionView = ['Movies', 'Series', 'Anime'].includes(activeView);

  // Split curatedSections into smaller memoized computations
  const recentlyLoggedMovies = useMemo(() => {
    return [...movies].sort((a, b) => {
      const aTime = watchLog[a.id]?.watchedDate ? new Date(watchLog[a.id].watchedDate).getTime() : (a.release_year ? new Date(`${a.release_year}-01-01`).getTime() : 0);
      const bTime = watchLog[b.id]?.watchedDate ? new Date(watchLog[b.id].watchedDate).getTime() : (b.release_year ? new Date(`${b.release_year}-01-01`).getTime() : 0);
      return bTime - aTime;
    }).slice(0, 24);
  }, [movies, watchLog]);

  const sectionMovies = useMemo(() => {
    const sections = new Map<string, Movie[]>([
      ['2025 & 2026 Releases', []], ['5-Star Masterpieces', []], ['Cinematic Universes Spotlight', []],
      ['Spine-Chilling Horror', []], ['Sci-Fi & Mind-Benders', []], ['K-Dramas & International', []], ['Anime Showcase', []],
    ]);
    for (const movie of movies) {
      const genres = movie.genres.map((genre) => normalizeGenreName(genre).toLowerCase());
      const add = (name: string) => sections.get(name)?.push(movie);
      if (movie.release_year === 2025 || movie.release_year === 2026) add('2025 & 2026 Releases');
      if ((watchLog[movie.id]?.rating ?? 0) === 5) add('5-Star Masterpieces');
      if (watchLog[movie.id]?.universe || movie.universe || movie.franchise) add('Cinematic Universes Spotlight');
      if (genres.includes('horror')) add('Spine-Chilling Horror');
      if (genres.some((genre) => genre === 'science fiction' || genre === 'mystery')) add('Sci-Fi & Mind-Benders');
      if (movie.type === 'TV Series' && genres.some((genre) => genre === 'foreign' || genre === 'drama')) add('K-Dramas & International');
      if (isAnimeTitle(movie)) add('Anime Showcase');
    }
    return sections;
  }, [movies, watchLog]);

  const curatedSections = useMemo(() => {
    return [
      { title: 'Recently Logged', movies: dedupeMovies(recentlyLoggedMovies) },
      ...[...sectionMovies].map(([title, items]) => ({ title, movies: dedupeMovies(items) })),
    ].filter((section) => section.movies.length > 0);
  }, [recentlyLoggedMovies, sectionMovies]);

  const renderCategory = (title: string, items: Movie[]) => {
    const key = `Home-${title}`;
    return <CategoryShelf
      key={key}
      title={title}
      movies={items}
      view="grid"
      expanded={Boolean(expandedCategories[key])}
      previewOnly={true}
      rail={true}
      showRanks={false}
      onToggle={() => setExpandedCategories((current) => ({ ...current, [key]: !current[key] }))}
      onAddClick={() => setIsAddModalOpen(true)}
      onMovieEdit={handleMovieEdit}
      onMovieDelete={(movie) => void handleMovieDelete(movie)}
      onMovieOpen={openWatchLog}
      watchLog={watchLog}
    />;
  };

  const featuredMovies = useMemo(() => {
    const eligible = movies.filter((movie) => movie.backdrop_path || movie.poster_path);
    const getRandomRank = (movie: Movie) => {
      let hash = Math.floor(featuredSeed * 0x7fffffff) | 0;
      for (const character of movie.id) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
      return hash >>> 0;
    };
    const randomized = (items: Movie[]) => [...items].sort((a, b) => getRandomRank(a) - getRandomRank(b));
    const freshPool = eligible.filter((movie) => !previousFeaturedIds.includes(movie.id));
    const previousPool = eligible.filter((movie) => previousFeaturedIds.includes(movie.id));
    const allowPrevious = freshPool.length < 5;
    const moviesPool = [...randomized(freshPool.filter((movie) => movie.type === 'Movie')),
      ...(allowPrevious ? randomized(previousPool.filter((movie) => movie.type === 'Movie')) : [])];
    const seriesPool = [...randomized(freshPool.filter((movie) => movie.type === 'TV Series')),
      ...(allowPrevious ? randomized(previousPool.filter((movie) => movie.type === 'TV Series')) : [])];
    const selected: Movie[] = [];
    const firstPool = featuredSeed < 0.5 ? moviesPool : seriesPool;
    const secondPool = featuredSeed < 0.5 ? seriesPool : moviesPool;
    let firstIndex = 0;
    let secondIndex = 0;
    while (selected.length < 5 && (firstIndex < firstPool.length || secondIndex < secondPool.length)) {
      if (firstIndex < firstPool.length && selected.length < 5) selected.push(firstPool[firstIndex++]);
      if (secondIndex < secondPool.length && selected.length < 5) selected.push(secondPool[secondIndex++]);
    }
    return randomized(selected);
  }, [movies, featuredSeed, previousFeaturedIds]);

  useEffect(() => {
    if (!featuredMovies.length) return;
    try { window.localStorage.setItem(FEATURED_MOVIES_STORAGE_KEY, JSON.stringify(featuredMovies.map((movie) => movie.id))); }
    catch { /* Storage may be disabled. */ }
  }, [featuredMovies]);

  const billboardMovie = activeView === 'Home' && !searchQuery.trim() && !globalFilteredMovies.length && featuredMovies.length
    ? featuredMovies[featuredIndex % featuredMovies.length]
    : null;

  useEffect(() => {
    if (activeView !== 'Home' || searchQuery.trim() || globalFilteredMovies.length || featuredMovies.length < 2) return;
    const rotateBillboard = window.setInterval(() => {
      if (document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      setFeaturedIndex((index) => (index + 1) % featuredMovies.length);
    }, 5000);
    return () => window.clearInterval(rotateBillboard);
  }, [activeView, searchQuery, globalFilteredMovies.length, featuredMovies.length]);

  useEffect(() => {
    if (!billboardMovie?.tmdb_id || billboardMovie.backdrop_path) return;
    const controller = new AbortController();
    const mediaType = billboardMovie.type === 'TV Series' ? 'tv' : 'movie';
    void getMovieDetails(billboardMovie.tmdb_id, mediaType, controller.signal).then((details) => {
      if (controller.signal.aborted || !details) return;
      setMovies((items) => items.map((item) => item.id === billboardMovie.id
        ? { ...item, backdrop_path: details.backdrop_path ?? undefined, overview: details.overview ?? item.overview }
        : item));
    });
    return () => controller.abort();
  }, [billboardMovie?.id, billboardMovie?.tmdb_id, billboardMovie?.backdrop_path, billboardMovie?.type]);

  return (
    <div className="watch-app">
      <div className="app-main">
        <Header
          searchQuery={searchQuery}
          onSearchChange={(q) => setSearchQuery(q)}
          onAddClick={() => setIsAddModalOpen(true)}
          activeView={activeView}
          onViewChange={handlePageChange}
        />
        <div className="mx-auto flex max-w-screen-2xl justify-end px-5 pt-2 text-xs text-gray-400" aria-live="polite">
          {saveStatus === 'saving' ? 'Saving watch log…' : saveStatus === 'saved' ? 'Watch log saved' : (
            <button type="button" className="inline-flex items-center gap-1 text-red-300 hover:text-red-200" onClick={() => {
              const pending = Object.entries(watchLog);
              setSaveStatus('saving');
              void Promise.all(pending.map(([id, entry]) => writeAppState('watch-log', entry, id)))
                .then(() => setSaveStatus('saved'))
                .catch(() => setSaveStatus('error'));
            }}><RefreshCw size={12} /> Save failed. Retry</button>
          )}
        </div>

        {billboardMovie && (
          <div className="home-hero-wrap">
            <NetflixBillboard
              key={billboardMovie.id}
              movie={billboardMovie}
              rating={watchLog[billboardMovie.id]?.rating ?? 0}
              onEditLog={() => openWatchLog(billboardMovie)}
              onDetails={() => setDetailsMovie(billboardMovie)}
            />
            <div className="hero-carousel-dots" aria-label="Featured titles">
              {featuredMovies.map((movie, index) => (
                <button
                  key={movie.id}
                  type="button"
                  aria-label={`Show featured title ${index + 1}: ${movie.title}`}
                  aria-current={featuredIndex % featuredMovies.length === index ? 'true' : undefined}
                  onClick={() => setFeaturedIndex(index)}
                />
              ))}
            </div>
          </div>
        )}

        {/* Global search results shown across all pages */}
        {searchQuery.trim() && globalFilteredMovies.length > 0 && (
          <section className="global-search-results page-content">
            <div className="global-search-header">
              <p className="global-search-label">
                Search results for <strong>"{searchQuery.trim()}"</strong> — {globalFilteredMovies.length} {globalFilteredMovies.length === 1 ? 'title' : 'titles'} found
              </p>
              <button type="button" className="genre-clear-button" onClick={() => setSearchQuery('')}>Clear search</button>
            </div>
            <Suspense fallback={null}><PosterGrid
              movies={globalFilteredMovies.slice(0, visibleMovieCount)}
              view="grid"
              isEmptyCollection={false}
              hasActiveFilters={true}
              onAddClick={() => setIsAddModalOpen(true)}
              onMovieEdit={handleMovieEdit}
              onMovieDelete={(movie) => void handleMovieDelete(movie)}
              onMovieOpen={openWatchLog}
              watchLog={watchLog}
            /></Suspense>
            {visibleMovieCount < globalFilteredMovies.length && (
              <button type="button" className="load-more-movies" onClick={showMoreMovies}>
                Show more ({globalFilteredMovies.length - visibleMovieCount} remaining)
              </button>
            )}
          </section>
        )}
        {searchQuery.trim() && globalFilteredMovies.length === 0 && (
          <section className="global-search-results page-content">
            <div className="global-search-header">
              <p className="global-search-label">No results found for <strong>"{searchQuery.trim()}"</strong></p>
              <button type="button" className="genre-clear-button" onClick={() => setSearchQuery('')}>Clear search</button>
            </div>
          </section>
        )}

        <main className={`page-content ${activeView === 'Logbook' ? 'logbook-page-content' : collectionView ? 'category-page-content' : 'home-page-content'}`} style={searchQuery.trim() ? { display: 'none' } : undefined}>
          {deleteError && <div className="mb-5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">{deleteError}</div>}
          {databaseError && <div className="mb-5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">{databaseError}</div>}
          {loadingMoreMovies && !loading && <p className="metadata-loading" role="status">Loading more titles from your collection…</p>}
          {enrichingMetadata && <p className="metadata-loading" role="status">Fetching missing poster details…</p>}
          {moreMetadataAvailable && !enrichingMetadata && <button type="button" className="metadata-batch-button" onClick={() => void runMetadataBatch(movies)}>Fetch the next 24 metadata matches</button>}

          {activeView === 'Home' && (
            <div className="browse-sections">
              {loading ? (
                <div className="poster-grid">
                  {Array.from({ length: 12 }, (_, index) => (
                    <div key={index}>
                      <div className="poster-skeleton mb-2.5 aspect-[2/3] rounded-wl-md" />
                      <div className="poster-skeleton h-4 w-4/5 rounded" />
                    </div>
                  ))}
                </div>
              ) : curatedSections.length ? (
                curatedSections.map((section) => renderCategory(section.title, section.movies))
              ) : (
                <section className="empty-rail">
                  <h2>Your collection is empty</h2>
                  <p>Add a movie or series to start your watch log.</p>
                  <button type="button" onClick={() => openWatchLog()} className="netflix-primary-button"><Plus size={16} /> Log a watch</button>
                </section>
              )}
            </div>
          )}

          {activeView === 'Logbook' && (
            <Suspense fallback={<p className="metadata-loading" role="status">Opening Logbook…</p>}>
              <LogbookPage
                movies={movies}
                watchLog={watchLog}
                onMovieOpen={openWatchLog}
                deletedMovies={deletedMovies}
                onMovieRestore={(movie) => void handleMovieRestore(movie)}
              />
            </Suspense>
          )}

          {collectionView && (
            <section className="collection-section">
              <div className="category-header">
                <div className="category-heading-copy">
                  <h1>{activeView}</h1>
                </div>
                <div className="collection-controls">
                  <div className="tab-local-search">
                    <Search size={15} />
                    <input
                      type="text"
                      value={localSearchQuery}
                      onChange={(e) => setLocalSearchQuery(e.target.value)}
                      placeholder={`Search ${activeView.toLowerCase()}…`}
                      className="tab-local-search-input"
                      aria-label={`Search ${activeView}`}
                    />
                    {localSearchQuery && (
                      <button type="button" className="tab-local-search-clear" onClick={() => setLocalSearchQuery('')} aria-label="Clear local search">
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {/* Sort Controls */}
                  <div className="collection-sort-control">
                    <select
                      value={sortMode}
                      onChange={(e) => setSortMode(e.target.value as SortMode)}
                      className="collection-sort-select"
                      aria-label="Sort collection by"
                    >
                      <option value="recent">Recently Logged</option>
                      <option value="az">Title (A–Z)</option>
                      <option value="year">Release Year</option>
                      <option value="rating">Highest Rating</option>
                      {selectedUniverse && <option value="timeline">Franchise Timeline</option>}
                    </select>
                  </div>

                  {/* View Mode Toggle */}
                  <div className="segmented-control view-control" role="group" aria-label="View mode">
                    <button type="button" onClick={() => setViewMode('grid')} aria-pressed={viewMode === 'grid'} aria-label="Grid view">
                      <LayoutGrid className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => setViewMode('list')} aria-pressed={viewMode === 'list'} aria-label="List view">
                      <List className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="genre-toolbar">
                <div className="genre-toolbar-heading">
                  <div>
                    <span className="genre-label">BROWSE BY GENRE</span>
                    <p>{selectedGenres.length ? `${selectedGenres.length} genre${selectedGenres.length === 1 ? '' : 's'} selected` : 'Find a film by its mood or style'}</p>
                  </div>
                  {hasActiveFilters && (
                    <button type="button" onClick={clearFilters} className="genre-clear-button">Clear filters</button>
                  )}
                </div>
                <Suspense fallback={null}><GenreFilters
                  movies={categoryMovies}
                  selectedGenres={selectedGenres}
                  onGenreToggle={handleGenreToggle}
                /></Suspense>
              </div>

              {activeView === 'Movies' && (
                <UniverseHub
                  movies={movies}
                  watchLog={watchLog}
                  selectedUniverse={selectedUniverse}
                  onSelect={setSelectedUniverse}
                />
              )}

              {(activeView === 'Series' || activeView === 'Anime') && (
                <div className="universe-tag-row" role="group" aria-label="Filter by universe">
                  {[...new Set(movies.filter((movie) => activeView === 'Anime' ? isAnimeTitle(movie) : movie.type === 'TV Series').map((movie) => watchLog[movie.id]?.universe || movie.universe || movie.franchise).filter((name): name is string => Boolean(name)))].map((name) => (
                    <button
                      key={name}
                      type="button"
                      className={selectedUniverse === name ? 'universe-tag active' : 'universe-tag'}
                      aria-pressed={selectedUniverse === name}
                      onClick={() => setSelectedUniverse(selectedUniverse === name ? '' : name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}

              {activeView === 'Anime' && (
                <div className="anime-kind-filters" role="group" aria-label="Filter anime by format">
                  {([['all','All Anime'],['movie','Anime Movies'],['series','Anime Series']] as const).map(([kind,label]) => (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={animeKind === kind}
                      onClick={() => setAnimeKind(kind)}
                    >
                      {label} ({kind === 'all' ? dedupeMovies(movies.filter(isAnimeTitle)).length : dedupeMovies(movies.filter((movie) => isAnimeTitle(movie) && (kind === 'movie' ? movie.type === 'Movie' : movie.type === 'TV Series'))).length})
                    </button>
                  ))}
                </div>
              )}

              {loading ? (
                  <div className="poster-grid" aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <div key={index} className="poster-skeleton aspect-[2/3] rounded-wl-md" />)}</div>
              ) : (
                <>
                  <Suspense fallback={null}><PosterGrid
                    movies={filteredMovies.slice(0, visibleMovieCount)}
                    view={viewMode}
                    isEmptyCollection={false}
                    hasActiveFilters={hasActiveFilters}
                    onAddClick={() => setIsAddModalOpen(true)}
                    onMovieEdit={handleMovieEdit}
                    onMovieDelete={(movie) => void handleMovieDelete(movie)}
                    onMovieOpen={openWatchLog}
                    watchLog={watchLog}
                  /></Suspense>
                  {visibleMovieCount < filteredMovies.length && (
                    <button type="button" className="load-more-movies" onClick={showMoreMovies}>
                      Show more titles ({filteredMovies.length - visibleMovieCount} remaining)
                    </button>
                  )}
                </>
              )}
            </section>
          )}
        </main>
      </div>

      {showBackToTop && (
        <button
          type="button"
          className="back-to-top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Back to top"
        >
          <ArrowDown className="h-4 w-4 rotate-180" />
        </button>
      )}

      {isAddModalOpen && (
        <Suspense fallback={<p className="metadata-loading" role="status">Opening Add Title…</p>}>
          <AddTitleModal isOpen onClose={() => setIsAddModalOpen(false)} onTitleAdded={handleTitleAdded} />
        </Suspense>
      )}

      {isWatchModalOpen && (
        <Suspense fallback={<p className="metadata-loading" role="status">Opening watch log…</p>}>
          <WatchLogModal
            isOpen
            movies={movies}
            initialMovie={watchingMovie}
            watchLog={watchLog}
            onRemove={removeWatchLog}
            onClose={() => { setIsWatchModalOpen(false); setWatchingMovie(null); }}
            onSave={saveWatchLog}
            onAddTitle={() => { setIsWatchModalOpen(false); setWatchingMovie(null); setIsAddModalOpen(true); }}
          />
        </Suspense>
      )}

      {detailsMovie && (
        <Suspense fallback={<p className="metadata-loading" role="status">Loading details…</p>}>
          <NetflixDetailModal
            movie={detailsMovie}
            rating={watchLog[detailsMovie.id]?.rating ?? 0}
            watchedDate={watchLog[detailsMovie.id]?.watchedDate ?? ''}
            review={watchLog[detailsMovie.id]?.review ?? ''}
            onClose={() => setDetailsMovie(null)}
            onEdit={(movie) => openWatchLog(movie)}
          />
        </Suspense>
      )}

      {editingMovie && isEditModalOpen && (
        <Suspense fallback={<p className="metadata-loading" role="status">Opening editor…</p>}>
          <EditModal
            isOpen
            onClose={() => { setIsEditModalOpen(false); setEditingMovie(null); }}
            movie={editingMovie}
            onMovieUpdated={handleMovieUpdated}
          />
        </Suspense>
      )}
    </div>
  );
}

function UniverseHub({ movies, watchLog, selectedUniverse, onSelect }: {
  movies: Movie[];
  watchLog: WatchLogMap;
  selectedUniverse: string;
  onSelect: (value: string) => void;
}) {
  const counts = new Map<string, number>();
  for (const movie of movies) {
    if (movie.type !== 'Movie' || isAnimeTitle(movie)) continue;
    const name = watchLog[movie.id]?.universe || movie.universe || movie.franchise;
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const universes = [...counts].filter(([, count]) => count > 1).map(([name]) => name).sort();
  if (!universes.length) return null;
  return (
    <section className="universe-section" aria-label="Movie universes">
      <div className="universe-hub">
        {universes.map((name) => {
          const active = selectedUniverse === name;
          const theme = name === 'Marvel Cinematic Universe' ? 'mcu' : name === 'The Conjuring Universe' ? 'conjuring' : name === 'DC Universe' ? 'dc' : name === 'Disney & Pixar' ? 'disney' : 'default';
          return (
            <button
              key={name}
              type="button"
              className={`universe-card universe-card-${theme}${active ? ' active' : ''}`}
              aria-pressed={active}
              onClick={() => onSelect(active ? '' : name)}
            >
              <strong>{name}</strong>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function dedupeMovies(movies: Movie[]) {
  const byTitle = new Map<string, Movie>();
  const score = (movie: Movie) => Number(Boolean(movie.poster_path)) * 4 + Number(Boolean(movie.tmdb_id)) * 2 + Number(Boolean(movie.overview)) + movie.genres.length;
  for (const movie of movies) {
    const key = `${movie.type}:${movie.title.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ')}`;
    const previous = byTitle.get(key);
    if (!previous) {
      byTitle.set(key, movie);
      continue;
    }
    const preferred = score(movie) > score(previous) ? movie : previous;
    const other = preferred === movie ? previous : movie;
    byTitle.set(key, {
      ...other,
      ...preferred,
      id: preferred.id,
      poster_path: preferred.poster_path || other.poster_path,
      tmdb_id: preferred.tmdb_id || other.tmdb_id,
      overview: preferred.overview || other.overview,
      release_year: preferred.release_year || other.release_year,
      genres: [...new Map([...preferred.genres, ...other.genres].map((genre) => [genre.toLowerCase(), genre])).values()],
    });
  }
  return [...byTitle.values()];
}
