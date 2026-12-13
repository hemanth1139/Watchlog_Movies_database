import { useDeferredValue, useMemo, useState } from 'react';
import { LayoutGrid, List, Search, X } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { dedupeMovies } from '../lib/dedupe';
import { getSeriesStatus } from '../lib/episodes';
import { normalizeGenreName } from '../lib/genres';
import { compareRecentlyLogged } from '../lib/recentlyLogged';
import { mediaKindOf } from '../lib/stats';
import GenreFilters from '../components/GenreFilters';
import PosterGrid from '../components/PosterGrid';
import { PageHeading } from '../components/ui';

export type LibraryType = 'movie' | 'series' | 'anime';
type SortMode = 'recent' | 'az' | 'year' | 'rating';
type ViewMode = 'grid' | 'list';
type SeriesFilter = 'all' | 'in-progress' | 'completed' | 'not-started' | 'dropped' | 'unknown';
type AnimeFilter = 'all' | 'movie' | 'series';

const TYPE_LABEL: Record<LibraryType, string> = { movie: 'Movies', series: 'Series', anime: 'Anime' };
const PAGE_SIZE = 48;

interface MediaLibraryPageProps {
  type: LibraryType;
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  loading: boolean;
  onMovieOpen: (movie: Movie) => void;
  onLogWatch: (movie?: Movie | null) => void;
}

export default function MediaLibraryPage({
  type,
  movies,
  watchLog,
  watchlist,
  loading,
  onMovieOpen,
  onLogWatch,
}: MediaLibraryPageProps) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [seriesFilter, setSeriesFilter] = useState<SeriesFilter>('all');
  const [animeFilter, setAnimeFilter] = useState<AnimeFilter>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const typeMovies = useMemo(
    () => dedupeMovies(movies.filter((m) => mediaKindOf(m) === type)),
    [movies, type]
  );

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLocaleLowerCase();
    const genreKeys = selectedGenres.map((g) => normalizeGenreName(g).toLocaleLowerCase());
    const list = typeMovies.filter((movie) => {
      if (genreKeys.length && !genreKeys.some((g) =>
        movie.genres.some((genre) => normalizeGenreName(genre).toLocaleLowerCase().includes(g))
      )) return false;
      if (type === 'series' && seriesFilter !== 'all') {
        const status = getSeriesStatus(movie, watchLog[movie.id]);
        const effective = status === 'completed' ? 'completed' : status;
        if (seriesFilter === 'completed' ? effective !== 'completed' : effective !== seriesFilter) return false;
      }
      if (type === 'anime' && animeFilter !== 'all'
        && (animeFilter === 'movie' ? movie.type !== 'Movie' : movie.type !== 'TV Series')) return false;
      return !q || movie.title.toLocaleLowerCase().includes(q);
    });
    return [...list].sort((a, b) => {
      if (sortMode === 'year') return (b.release_year ?? 0) - (a.release_year ?? 0) || a.title.localeCompare(b.title);
      if (sortMode === 'rating') return (watchLog[b.id]?.rating ?? 0) - (watchLog[a.id]?.rating ?? 0) || a.title.localeCompare(b.title);
      if (sortMode === 'az') return a.title.localeCompare(b.title);
      return compareRecentlyLogged(a, b, watchLog);
    });
  }, [typeMovies, deferredQuery, selectedGenres, sortMode, type, seriesFilter, animeFilter, watchLog]);

  const hasActiveFilters = Boolean(deferredQuery.trim()) || selectedGenres.length > 0
    || (type === 'series' && seriesFilter !== 'all') || (type === 'anime' && animeFilter !== 'all');

  const clearFilters = () => {
    setQuery('');
    setSelectedGenres([]);
    setSeriesFilter('all');
    setAnimeFilter('all');
  };

  const toggleGenre = (genre: string) => {
    if (genre === 'All') { setSelectedGenres([]); return; }
    setSelectedGenres((prev) => prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]);
  };

  const visible = filtered.slice(0, visibleCount);
  const seriesCounts = useMemo(() => {
    if (type !== 'series') return null;
    const count = (status: SeriesFilter) =>
      typeMovies.filter((m) => {
        if (status === 'all') return true;
        const s = getSeriesStatus(m, watchLog[m.id]);
        return status === 'completed' ? s === 'completed' : s === status;
      }).length;
    return {
      all: typeMovies.length,
      'in-progress': count('in-progress'),
      completed: count('completed'),
      'not-started': count('not-started'),
      dropped: count('dropped'),
    };
  }, [type, typeMovies, watchLog]);

  const animeCounts = useMemo(() => {
    if (type !== 'anime') return null;
    return {
      all: typeMovies.length,
      movie: typeMovies.filter((m) => m.type === 'Movie').length,
      series: typeMovies.filter((m) => m.type === 'TV Series').length,
    };
  }, [type, typeMovies]);

  return (
    <div className="wl-page">
      <PageHeading
        title={TYPE_LABEL[type]}
        count={typeMovies.length}
        subtitle={type === 'movie' ? 'Your film collection' : type === 'series' ? 'Every series you track' : 'Anime films and series'}
      />

      <div className="wl-toolbar">
        <label className="wl-search-box wl-toolbar-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setVisibleCount(PAGE_SIZE); }}
            placeholder={`Search ${TYPE_LABEL[type].toLowerCase()}…`}
            aria-label={`Search ${TYPE_LABEL[type]}`}
          />
          {query && (
            <button type="button" className="wl-icon-btn wl-icon-btn-sm" onClick={() => setQuery('')} aria-label="Clear search">
              <X size={13} />
            </button>
          )}
        </label>

        <div className="wl-toolbar-row">
          <select
            className="wl-select"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            aria-label="Sort titles"
          >
            <option value="recent">Recently watched</option>
            <option value="rating">Highest rated</option>
            <option value="year">Release year</option>
            <option value="az">Title A–Z</option>
          </select>

          <div className="wl-segmented" role="group" aria-label="View mode">
            <button type="button" aria-pressed={viewMode === 'grid'} aria-label="Grid view" onClick={() => setViewMode('grid')}>
              <LayoutGrid size={15} />
            </button>
            <button type="button" aria-pressed={viewMode === 'list'} aria-label="List view" onClick={() => setViewMode('list')}>
              <List size={15} />
            </button>
          </div>
        </div>
      </div>

      {type === 'series' && seriesCounts && (
        <div className="wl-filter-row" role="group" aria-label="Filter by progress">
          {([
            ['all', 'All', seriesCounts.all],
            ['in-progress', 'In progress', seriesCounts['in-progress']],
            ['completed', 'Completed', seriesCounts.completed],
            ['not-started', 'Not started', seriesCounts['not-started']],
            ['dropped', 'Dropped', seriesCounts.dropped],
          ] as const).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              className={`wl-chip ${seriesFilter === value ? 'wl-chip-active' : ''}`}
              aria-pressed={seriesFilter === value}
              onClick={() => { setSeriesFilter(value); setVisibleCount(PAGE_SIZE); }}
            >
              {label} <span className="wl-chip-count">{count}</span>
            </button>
          ))}
        </div>
      )}

      {type === 'anime' && animeCounts && (
        <div className="wl-filter-row" role="group" aria-label="Filter anime format">
          {([
            ['all', 'All', animeCounts.all],
            ['movie', 'Movies', animeCounts.movie],
            ['series', 'Series', animeCounts.series],
          ] as const).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              className={`wl-chip ${animeFilter === value ? 'wl-chip-active' : ''}`}
              aria-pressed={animeFilter === value}
              onClick={() => { setAnimeFilter(value); setVisibleCount(PAGE_SIZE); }}
            >
              {label} <span className="wl-chip-count">{count}</span>
            </button>
          ))}
        </div>
      )}

      <GenreFilters
        movies={typeMovies}
        selectedGenres={selectedGenres}
        onGenreToggle={toggleGenre}
        excludeAnime={type === 'anime'}
      />

      {hasActiveFilters && (
        <button type="button" className="wl-link-btn wl-clear-filters" onClick={clearFilters}>
          Clear all filters
        </button>
      )}

      <PosterGrid
        movies={visible}
        view={viewMode}
        loading={loading}
        isEmptyCollection={!loading && typeMovies.length === 0}
        hasActiveFilters={hasActiveFilters}
        onAddClick={() => onLogWatch(null)}
        watchLog={watchLog}
        watchlist={watchlist}
        onMovieOpen={onMovieOpen}
      />

      {visibleCount < filtered.length && (
        <button type="button" className="wl-btn wl-btn-secondary wl-btn-md wl-load-more" onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}>
          Show more ({filtered.length - visibleCount} remaining)
        </button>
      )}
    </div>
  );
}
