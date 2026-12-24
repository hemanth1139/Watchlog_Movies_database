import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowDownWideNarrow,
  BookmarkCheck,
  Check,
  ChevronDown,
  Clapperboard,
  Eye,
  Film,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { Movie, TMDBSearchResult } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { dedupeMovies } from '../lib/dedupe';
import { mapTmdbGenreIds, mapTmdbGenreNames, normalizeGenreName } from '../lib/genres';
import { mediaKindOf, resolveWatchEntry } from '../lib/stats';
import { createMovie, getMovieByTmdbId } from '../lib/database';
import {
  getMovieDetails,
  getPosterUrl,
  getReleaseYear,
  searchTMDBDetailed,
  tmdbErrorMessage,
  type TMDBSearchError,
} from '../lib/tmdb';
import GenreFilters from '../components/GenreFilters';
import PosterCard from '../components/PosterCard';
import { Modal } from '../components/overlays';
import { EmptyState, PosterSkeletonGrid } from '../components/ui';
import {
  ActiveFiltersBar,
  EMPTY_FILTERS,
  filtersActive,
  SORT_OPTIONS,
  type ListFilters,
  type SortMode,
  type ViewMode,
} from '../components/LibraryToolbar';
import {
  AnimatePresence,
  MOTION,
  StaggerItem,
  usePrefersReducedMotion,
} from '../components/motion-primitives';
import './HomeLibrary.css';

export type LibraryTab = 'all' | 'movie' | 'series' | 'anime' | 'watchlist';

interface LibraryPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  watchlistOnly?: Record<string, boolean>;
  loading: boolean;
  initialTab?: LibraryTab;
  onMovieOpen: (movie: Movie) => void;
  onToggleWatchlist: (movie: Movie) => void;
  onLogWatch: (movie?: Movie | null) => void;
  onMarkWatched: (movie: Movie) => void;
  onMovieAdded: (movie: Movie, options?: { watchlistOnly?: boolean }) => void;
}

const TAB_LABELS: { id: LibraryTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'movie', label: 'Movies' },
  { id: 'series', label: 'Series' },
  { id: 'anime', label: 'Anime' },
  { id: 'watchlist', label: 'Watchlist' },
];

export default function LibraryPage({
  movies,
  watchLog,
  watchlist,
  watchlistOnly = {},
  loading,
  initialTab = 'all',
  onMovieOpen,
  onToggleWatchlist,
  onLogWatch,
  onMarkWatched,
  onMovieAdded,
}: LibraryPageProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [activeTab, setActiveTab] = useState<LibraryTab>(initialTab);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [filters, setFilters] = useState<ListFilters>(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);

  // Watchlist picker modal state.
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerResults, setPickerResults] = useState<TMDBSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<number | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<number | null>(null);
  const sortRef = useRef<HTMLDivElement>(null);
  const searchAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Debounce search query (200ms).
  useEffect(() => () => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
  }, []);

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => setQuery(value), 200);
  };

  // "/" focuses search on desktop.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Close sort dropdown on outside click or Escape.
  useEffect(() => {
    if (!sortOpen) return;
    const onDown = (e: MouseEvent) => {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) setSortOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [sortOpen]);

  // Dedupe movies once and split into tab buckets.
  // Watchlist-only titles stay out of All/Movies/Series/Anime, but always appear in Watchlist.
  const allDeduped = useMemo(() => dedupeMovies(movies), [movies]);

  const tabBuckets = useMemo(() => {
    const all: Movie[] = [];
    const movie: Movie[] = [];
    const series: Movie[] = [];
    const anime: Movie[] = [];
    const wl: Movie[] = [];

    for (const m of allDeduped) {
      if (watchlist[m.id]) wl.push(m);
      if (watchlistOnly[m.id]) continue;
      all.push(m);
      const kind = mediaKindOf(m);
      if (kind === 'movie') movie.push(m);
      else if (kind === 'series') series.push(m);
      else anime.push(m);
    }

    return {
      all,
      movie,
      series,
      anime,
      watchlist: wl,
    };
  }, [allDeduped, watchlist, watchlistOnly]);

  const tabMovies = tabBuckets[activeTab];

  const franchises = useMemo(() => {
    const set = new Set<string>();
    for (const m of tabMovies) {
      const f = (m.franchise || watchLog[m.id]?.universe || '').trim();
      if (f) set.add(f);
    }
    return [...set].sort();
  }, [tabMovies, watchLog]);

  const filteredMovies = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const genreKeys = selectedGenres.map((g) => normalizeGenreName(g).toLocaleLowerCase());
    const fromY = filters.yearFrom ? Number(filters.yearFrom) : null;
    const toY = filters.yearTo ? Number(filters.yearTo) : null;

    const list = tabMovies.filter((movie) => {
      if (genreKeys.length && !genreKeys.some((g) =>
        g === 'mcu'
          ? /marvel/i.test(`${movie.universe ?? ''} ${movie.franchise ?? ''}`)
            || movie.genres.some((genre) => genre.toLowerCase() === 'mcu')
          : movie.genres.some((genre) => normalizeGenreName(genre).toLocaleLowerCase().includes(g)),
      )) return false;

      if (q && !movie.title.toLocaleLowerCase().includes(q)) return false;

      const entry = resolveWatchEntry(movie, watchLog[movie.id], Boolean(watchlist[movie.id]));
      if (filters.status === 'watched' && !entry) return false;
      if (filters.status === 'unwatched' && entry) return false;
      if (filters.rating > 0 && (entry?.rating ?? 0) < filters.rating) return false;
      if (fromY !== null && (movie.release_year ?? 0) < fromY) return false;
      if (toY !== null && (movie.release_year ?? 0) > toY) return false;
      if (filters.franchise) {
        const f = (movie.franchise || watchLog[movie.id]?.universe || '').trim();
        if (f !== filters.franchise) return false;
      }
      return true;
    });

    const byTitle = (a: Movie, b: Movie) => a.title.localeCompare(b.title);
    return [...list].sort((a, b) => {
      if (sortMode === 'year-desc') return (b.release_year ?? 0) - (a.release_year ?? 0) || byTitle(a, b);
      if (sortMode === 'year-asc') return (a.release_year ?? 0) - (b.release_year ?? 0) || byTitle(a, b);
      if (sortMode === 'az') return byTitle(a, b);
      if (sortMode === 'rating') return (watchLog[b.id]?.rating ?? 0) - (watchLog[a.id]?.rating ?? 0) || byTitle(a, b);
      if (sortMode === 'runtime') return (b.runtime ?? 0) - (a.runtime ?? 0) || byTitle(a, b);
      if (sortMode === 'added') return (b.created_at ?? '').localeCompare(a.created_at ?? '') || byTitle(a, b);

      // recent = recently logged/watched (or watchlist added date when on watchlist tab)
      if (activeTab === 'watchlist') {
        return (watchlist[b.id] ?? '').localeCompare(watchlist[a.id] ?? '') || byTitle(a, b);
      }
      const da = watchLog[a.id]?.loggedAt || watchLog[a.id]?.watchedDate || a.created_at || '';
      const db = watchLog[b.id]?.loggedAt || watchLog[b.id]?.watchedDate || b.created_at || '';
      return db.localeCompare(da) || byTitle(a, b);
    });
  }, [tabMovies, query, selectedGenres, filters, sortMode, watchLog, watchlist, activeTab]);

  // Watchlist picker TMDB + local search.
  const pickerQ = pickerQuery.trim().toLocaleLowerCase();
  const localMatches = useMemo(() => {
    if (!pickerQ) return [];
    return movies.filter((movie) => {
      const entry = watchLog[movie.id];
      const hasWatchedActivity = Boolean(entry && !entry.unwatched && (
        entry.watchedDate || entry.watchedSeasons.length || entry.watchedEpisodes.length
        || Object.values(entry.episodes ?? {}).some((episode) => episode.watched)
      ));
      return movie.title.toLocaleLowerCase().includes(pickerQ) && !watchlist[movie.id] && !hasWatchedActivity;
    }).sort((a, b) => a.title.localeCompare(b.title)).slice(0, 6);
  }, [movies, pickerQ, watchLog, watchlist]);

  const tmdbMatches = useMemo(() => {
    const localTitles = new Set(movies.map((movie) => movie.title.toLocaleLowerCase()));
    return pickerResults.filter((result) => {
      const title = (result.title || result.name || result.original_title || result.original_name || '').toLocaleLowerCase();
      const existing = movies.find((movie) => movie.tmdb_id === result.id);
      return !localTitles.has(title) && !(existing && watchlist[existing.id]);
    });
  }, [movies, pickerResults, watchlist]);

  useEffect(() => {
    const q = pickerQuery.trim();
    if (!pickerOpen || q.length < 2) {
      setPickerResults([]);
      setSearchError(null);
      setIsSearching(false);
      return;
    }
    setIsSearching(true);
    searchAbort.current?.abort();
    const controller = new AbortController();
    searchAbort.current = controller;
    const timer = window.setTimeout(async () => {
      const { results, error } = await searchTMDBDetailed(q, undefined, undefined, controller.signal);
      if (controller.signal.aborted) return;
      setPickerResults(results.filter((r) => r.media_type === 'movie' || r.media_type === 'tv').slice(0, 12));
      setSearchError(tmdbErrorMessage(error as TMDBSearchError));
      setIsSearching(false);
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [pickerQuery, pickerOpen]);

  const addTmdbTitle = async (result: TMDBSearchResult) => {
    if (!result.id || addingId !== null) return;
    setAddingId(result.id);
    setAddError(null);
    try {
      const type = result.media_type === 'tv' ? 'TV Series' : 'Movie';
      let movie = movies.find((item) => item.tmdb_id === result.id);
      let createdNew = false;
      if (!movie) movie = (await getMovieByTmdbId(result.id)) ?? undefined;
      if (!movie) {
        const details = await getMovieDetails(result.id, type === 'TV Series' ? 'tv' : 'movie');
        const created = await createMovie({
          title: result.title || result.name || result.original_title || result.original_name || 'Untitled',
          type,
          genres: details?.genres?.length ? mapTmdbGenreNames(details.genres) : mapTmdbGenreIds(result.genre_ids),
          franchise: null,
          release_year: getReleaseYear(result.release_date || result.first_air_date)
            ?? getReleaseYear(details?.release_date || details?.first_air_date),
          tmdb_id: result.id,
          poster_path: result.poster_path ?? details?.poster_path,
          backdrop_path: result.backdrop_path ?? details?.backdrop_path,
          overview: result.overview ?? details?.overview,
          original_language: result.original_language ?? details?.original_language,
          origin_country: result.origin_country ?? details?.origin_country,
          runtime: details?.runtime || details?.episode_run_time?.[0],
          total_seasons: details?.number_of_seasons,
        });
        if (!created) throw new Error('Could not save this title to the movie database. Please try again.');
        movie = created;
        createdNew = true;
      }
      onMovieAdded(movie, { watchlistOnly: createdNew });
      onToggleWatchlist(movie);
      setPickerOpen(false);
      setPickerQuery('');
    } catch (error) {
      setAddError(error instanceof Error ? error.message : 'Could not add this title. Please try again.');
    } finally {
      setAddingId(null);
    }
  };

  const patchFilters = (patch: Partial<ListFilters>) => setFilters((prev) => ({ ...prev, ...patch }));
  const clearAll = () => {
    setSearchInput('');
    setQuery('');
    setSelectedGenres([]);
    setFilters(EMPTY_FILTERS);
  };

  const hasActiveFilters = Boolean(query.trim()) || selectedGenres.length > 0 || filtersActive(filters);
  const activeFilterCount = (selectedGenres.length > 0 ? 1 : 0) + (filtersActive(filters) ? 1 : 0);
  const sortLabel = SORT_OPTIONS.find((o) => o.value === sortMode)?.label ?? 'Sort';

  return (
    <div className="wl-page wl-lib-page">
      {/* Header */}
      <header className="wl-lib-header">
        <div>
          <h1 className="wl-lib-title">Library</h1>
          <p className="wl-lib-sub">
            {tabMovies.length} {tabMovies.length === 1 ? 'title' : 'titles'}
            {activeTab === 'watchlist' ? ' planned to watch' : ' in this view'}
          </p>
        </div>
      </header>

      {/* Tabs */}
      <div className="wl-lib-tabs" role="tablist" aria-label="Library sections">
        {TAB_LABELS.map((tab) => {
          const active = activeTab === tab.id;
          const count = tabBuckets[tab.id].length;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`wl-lib-tab ${active ? 'is-active' : ''}`}
              onClick={() => {
                setActiveTab(tab.id);
                setSelectedGenres([]);
              }}
            >
              <span>{tab.label}</span>
              <span className="wl-lib-tab-count">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Toolbar: Search, Sort, Filters toggle, Grid/List toggle */}
      <div className="wl-lib-toolbar">
        <label className="wl-lib-search">
          <Search size={15} aria-hidden="true" />
          <input
            ref={searchRef}
            type="text"
            value={searchInput}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search titles…"
            aria-label="Search library titles"
            enterKeyHint="search"
          />
          {searchInput && (
            <button
              type="button"
              className="wl-icon-btn wl-icon-btn-sm"
              onClick={() => handleSearchChange('')}
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          )}
          <kbd className="wl-search-kbd" aria-hidden="true">/</kbd>
        </label>

        <div className="wl-lib-controls">
          {/* Sort Dropdown */}
          <div className="wl-pop-anchor" ref={sortRef}>
            <button
              type="button"
              className="wl-lib-btn"
              aria-haspopup="menu"
              aria-expanded={sortOpen}
              onClick={() => setSortOpen((o) => !o)}
            >
              <ArrowDownWideNarrow size={15} aria-hidden="true" />
              <span>{sortLabel}</span>
              <ChevronDown size={14} aria-hidden="true" className={sortOpen ? 'wl-tool-chevron-open' : ''} />
            </button>
            {sortOpen && (
              <div className="wl-pop wl-pop-menu" role="menu" aria-label="Sort titles">
                {SORT_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={sortMode === o.value}
                    className={`wl-pop-item ${sortMode === o.value ? 'wl-pop-item-active' : ''}`}
                    onClick={() => { setSortMode(o.value); setSortOpen(false); }}
                  >
                    <span className="wl-pop-check">{sortMode === o.value && <Check size={14} />}</span>
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Filters Toggle */}
          <button
            type="button"
            className={`wl-lib-btn ${filtersOpen || activeFilterCount > 0 ? 'is-active' : ''}`}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((o) => !o)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>Filters</span>
            {activeFilterCount > 0 && <span className="wl-tool-dot" aria-label="Filters active" />}
          </button>

          {/* Grid/List Toggle */}
          <div className="wl-segmented" role="radiogroup" aria-label="View mode">
            <button
              type="button"
              role="radio"
              aria-checked={viewMode === 'grid'}
              aria-label="Grid view"
              className={viewMode === 'grid' ? 'wl-segmented-active' : ''}
              onClick={() => setViewMode('grid')}
            >
              <LayoutGrid size={15} />
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={viewMode === 'list'}
              aria-label="List view"
              className={viewMode === 'list' ? 'wl-segmented-active' : ''}
              onClick={() => setViewMode('list')}
            >
              <List size={15} />
            </button>
          </div>
          {activeTab === 'watchlist' && tabMovies.length > 0 && (
            <button
              type="button"
              className="wl-btn wl-btn-primary wl-btn-sm"
              onClick={() => { setAddError(null); setPickerOpen(true); }}
            >
              <Plus size={15} aria-hidden="true" /> Add to watchlist
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Filters Panel */}
      <AnimatePresence initial={false}>
        {filtersOpen && (
          <motion.section
            className="wl-lib-filters-panel"
            aria-label="Filter options"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: MOTION.duration.base, ease: MOTION.ease }}
          >
            <div className="wl-lib-filter-group">
              <span className="wl-lib-filter-label">Genres</span>
              <GenreFilters
                movies={tabMovies}
                selectedGenres={selectedGenres}
                onGenreToggle={(genre) => {
                  if (genre === 'All') { setSelectedGenres([]); return; }
                  setSelectedGenres((prev) =>
                    prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre],
                  );
                }}
                excludeAnime={activeTab === 'anime'}
              />
            </div>

            <div className="wl-lib-filters-row">
              <div className="wl-lib-filter-group">
                <span className="wl-lib-filter-label">Status</span>
                <div className="wl-segmented wl-segmented-wide" role="radiogroup" aria-label="Status">
                  {(['all', 'watched', 'unwatched'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={filters.status === s}
                      className={filters.status === s ? 'wl-segmented-active' : ''}
                      onClick={() => patchFilters({ status: s })}
                    >
                      {s === 'all' ? 'All' : s === 'watched' ? 'Watched' : 'Not watched'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="wl-lib-filter-group">
                <span className="wl-lib-filter-label">Minimum rating</span>
                <div className="wl-segmented wl-segmented-wide" role="radiogroup" aria-label="Minimum rating">
                  {[0, 1, 2, 3, 4, 5].map((r) => (
                    <button
                      key={r}
                      type="button"
                      role="radio"
                      aria-checked={filters.rating === r}
                      className={filters.rating === r ? 'wl-segmented-active' : ''}
                      onClick={() => patchFilters({ rating: r })}
                    >
                      {r === 0 ? 'Any' : `${r}★`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="wl-lib-filter-group">
                <span className="wl-lib-filter-label">Release year</span>
                <div className="wl-filters-years">
                  <input
                    type="number"
                    className="wl-input"
                    placeholder="From"
                    aria-label="Release year from"
                    min={1900}
                    max={2100}
                    value={filters.yearFrom}
                    onChange={(e) => patchFilters({ yearFrom: e.target.value })}
                  />
                  <span aria-hidden="true">–</span>
                  <input
                    type="number"
                    className="wl-input"
                    placeholder="To"
                    aria-label="Release year to"
                    min={1900}
                    max={2100}
                    value={filters.yearTo}
                    onChange={(e) => patchFilters({ yearTo: e.target.value })}
                  />
                </div>
              </div>

              {franchises.length > 0 && (
                <div className="wl-lib-filter-group">
                  <label className="wl-lib-filter-label" htmlFor="wl-lib-franchise">Franchise</label>
                  <select
                    id="wl-lib-franchise"
                    className="wl-select"
                    value={filters.franchise}
                    onChange={(e) => patchFilters({ franchise: e.target.value })}
                  >
                    <option value="">All franchises</option>
                    {franchises.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
              )}
            </div>

            {hasActiveFilters && (
              <div className="wl-filters-actions">
                <button type="button" className="wl-link-btn" onClick={clearAll}>
                  Reset all filters
                </button>
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* Active Filter Pills */}
      <ActiveFiltersBar
        shown={filteredMovies.length}
        total={tabMovies.length}
        query={query}
        genres={selectedGenres}
        filters={filters}
        onRemoveQuery={() => handleSearchChange('')}
        onRemoveGenre={(g) => setSelectedGenres((prev) => prev.filter((x) => x !== g))}
        onPatchFilter={patchFilters}
        onClearAll={clearAll}
      />

      {/* Content */}
      {loading ? (
        <PosterSkeletonGrid count={12} />
      ) : tabMovies.length === 0 ? (
        activeTab === 'watchlist' ? (
          <EmptyState
            icon={<BookmarkCheck size={40} />}
            title="Your watchlist is empty"
            message="Search movies and series to save the titles you plan to watch next."
            actionLabel="Add to watchlist"
            onAction={() => { setAddError(null); setPickerOpen(true); }}
          />
        ) : (
          <EmptyState
            icon={<Clapperboard size={40} />}
            title="Nothing here yet"
            message="Log your first watch or add a title to start building your library."
            actionLabel="Log a watch"
            onAction={() => onLogWatch(null)}
          />
        )
      ) : filteredMovies.length === 0 ? (
        <EmptyState
          icon={<Search size={36} />}
          title="No titles match"
          message="Try adjusting your search or clearing the active filters."
          actionLabel="Clear filters"
          onAction={clearAll}
        />
      ) : viewMode === 'list' ? (
        <div className="wl-list">
          <AnimatePresence initial={false}>
            {filteredMovies.map((movie, index) => (
              <StaggerItem key={movie.id} index={index}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <PosterCard
                      movie={movie}
                      variant="list"
                      watchLogEntry={watchLog[movie.id]}
                      inWatchlist={Boolean(watchlist[movie.id])}
                      onOpen={onMovieOpen}
                      onRate={(m) => onLogWatch(m)}
                    />
                  </div>
                  {activeTab === 'watchlist' && (
                    <div className="wl-lib-wl-actions" style={{ flexShrink: 0 }}>
                      <button
                        type="button"
                        className="wl-btn wl-btn-primary wl-btn-sm"
                        onClick={() => onMarkWatched(movie)}
                      >
                        <Eye size={13} aria-hidden="true" /> Watched
                      </button>
                      <button
                        type="button"
                        className="wl-link-btn"
                        onClick={() => onToggleWatchlist(movie)}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              </StaggerItem>
            ))}
          </AnimatePresence>
        </div>
      ) : (
        <div className="wl-poster-grid">
          <AnimatePresence initial={false}>
            {filteredMovies.map((movie, index) => (
              <StaggerItem key={movie.id} index={index}>
                <div className={activeTab === 'watchlist' ? 'wl-lib-wl-card' : undefined}>
                  <PosterCard
                    movie={movie}
                    variant="grid"
                    watchLogEntry={watchLog[movie.id]}
                    inWatchlist={Boolean(watchlist[movie.id])}
                    onOpen={onMovieOpen}
                    onRate={(m) => onLogWatch(m)}
                  />
                  {activeTab === 'watchlist' && (
                    <div className="wl-lib-wl-actions">
                      <button
                        type="button"
                        className="wl-btn wl-btn-primary wl-btn-sm"
                        onClick={() => onMarkWatched(movie)}
                      >
                        <Eye size={13} aria-hidden="true" /> Mark watched
                      </button>
                      <button
                        type="button"
                        className="wl-link-btn"
                        onClick={() => onToggleWatchlist(movie)}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              </StaggerItem>
            ))}
          </AnimatePresence>
        </div>
      )}

      {/* Add to Watchlist Modal */}
      <Modal
        isOpen={pickerOpen}
        onClose={() => { setPickerOpen(false); setPickerQuery(''); setAddError(null); }}
        wide
        ariaLabelledBy="wl-lib-watchlist-picker-title"
      >
        <div className="wl-logwatch">
          <header className="wl-logwatch-header">
            <h2 id="wl-lib-watchlist-picker-title" className="wl-logwatch-title">
              <Clapperboard size={18} aria-hidden="true" /> Add to watchlist
            </h2>
            <button
              type="button"
              className="wl-icon-btn"
              onClick={() => { setPickerOpen(false); setPickerQuery(''); setAddError(null); }}
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </header>
          <div className="wl-logwatch-search">
            <div className="wl-search-box">
              <Search size={16} aria-hidden="true" />
              <input
                type="text"
                value={pickerQuery}
                onChange={(event) => setPickerQuery(event.target.value)}
                placeholder="Search your library, then TMDB…"
                aria-label="Search titles to add to your watchlist"
                autoFocus
              />
              {isSearching && <Loader2 size={16} className="wl-spin" aria-hidden="true" />}
            </div>
            {searchError && <p className="wl-form-error" role="alert">{searchError}</p>}
            {addError && <p className="wl-form-error" role="alert">{addError}</p>}
            <div className="wl-choice-list" role="listbox" aria-label="Title matches">
              {localMatches.map((movie) => {
                const poster = getPosterUrl(movie.poster_path, 'w92');
                return (
                  <button
                    key={`local-${movie.id}`}
                    type="button"
                    role="option"
                    className="wl-choice"
                    onClick={() => {
                      onToggleWatchlist(movie);
                      setPickerOpen(false);
                      setPickerQuery('');
                    }}
                  >
                    <span className="wl-choice-poster">
                      {poster ? <img src={poster} alt="" loading="lazy" /> : <Film size={16} />}
                    </span>
                    <span className="wl-choice-main">
                      <strong>{movie.title}</strong>
                      <small>{movie.type === 'TV Series' ? 'Series' : 'Movie'}{movie.release_year ? ` · ${movie.release_year}` : ''}</small>
                    </span>
                    <span className="wl-choice-tag">In library</span>
                    <Plus size={16} aria-hidden="true" />
                  </button>
                );
              })}
              {tmdbMatches.map((result) => {
                const title = result.title || result.name || result.original_title || result.original_name || 'Untitled';
                const poster = getPosterUrl(result.poster_path, 'w92');
                const year = getReleaseYear(result.release_date || result.first_air_date);
                return (
                  <button
                    key={`tmdb-${result.media_type}-${result.id}`}
                    type="button"
                    role="option"
                    className="wl-choice"
                    onClick={() => void addTmdbTitle(result)}
                    disabled={addingId !== null}
                  >
                    <span className="wl-choice-poster">
                      {poster ? <img src={poster} alt="" loading="lazy" /> : <Film size={16} />}
                    </span>
                    <span className="wl-choice-main">
                      <strong>{title}</strong>
                      <small>{result.media_type === 'tv' ? 'Series' : 'Movie'}{year ? ` · ${year}` : ''}</small>
                    </span>
                    <span className="wl-choice-tag wl-choice-tag-tmdb">TMDB</span>
                    {addingId === result.id ? <Loader2 size={16} className="wl-spin" /> : <Plus size={16} aria-hidden="true" />}
                  </button>
                );
              })}
              {pickerQuery.trim().length < 2 && <p className="wl-empty-inline">Type at least 2 characters to search.</p>}
              {pickerQuery.trim().length >= 2 && !isSearching && !localMatches.length && !tmdbMatches.length && !searchError && (
                <p className="wl-empty-inline">No matches — try a different spelling.</p>
              )}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
