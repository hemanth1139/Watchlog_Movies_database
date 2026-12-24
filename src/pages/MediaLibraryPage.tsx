import { useEffect, useMemo, useRef, useState } from 'react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { dedupeMovies } from '../lib/dedupe';
import { normalizeGenreName } from '../lib/genres';
import { resolveWatchEntry } from '../lib/stats';
import { isAnimeTitle } from '../lib/animeUtils';
import { getSeriesStatus } from '../lib/episodes';
import GenreFilters from '../components/GenreFilters';
import PosterGrid from '../components/PosterGrid';
import {
  ActiveFiltersBar,
  EMPTY_FILTERS,
  filtersActive,
  LibraryToolbar,
  PageHeader,
  type ListFilters,
  type SortMode,
  type StatusFilter,
  type ViewMode,
} from '../components/LibraryToolbar';

export type LibraryType = 'movie' | 'series' | 'anime';
type AnimeFilter = 'all' | 'movie' | 'series';

const TYPE_LABEL: Record<LibraryType, string> = { movie: 'Movies', series: 'Series', anime: 'Anime' };

interface LibraryState {
  query: string;
  genres: string[];
  sort: SortMode;
  view: ViewMode;
  filters: ListFilters;
  animeFilter: AnimeFilter;
}

function readStateFromUrl(): LibraryState {
  const p = new URLSearchParams(window.location.search);
  const sort = p.get('sort');
  const view = p.get('view');
  const status = p.get('status');
  const rating = Number(p.get('rating'));
  const anime = p.get('anime');
  return {
    query: p.get('q') ?? '',
    genres: (p.get('genre') ?? '').split(',').map((g) => g.trim()).filter(Boolean),
    sort: (['recent', 'added', 'az', 'year-desc', 'year-asc', 'rating', 'runtime'] as const).includes(sort as SortMode) ? sort as SortMode : 'recent',
    view: view === 'list' ? 'list' : 'grid',
    filters: {
      status: (['all', 'watched', 'unwatched'] as const).includes(status as StatusFilter) ? status as StatusFilter : 'all',
      rating: Number.isFinite(rating) && rating >= 1 && rating <= 5 ? rating : 0,
      yearFrom: p.get('yfrom') ?? '',
      yearTo: p.get('yto') ?? '',
      franchise: p.get('franchise') ?? '',
    },
    animeFilter: (['all', 'movie', 'series'] as const).includes(anime as AnimeFilter) ? anime as AnimeFilter : 'all',
  };
}

function writeStateToUrl(s: LibraryState) {
  const p = new URLSearchParams();
  if (s.query.trim()) p.set('q', s.query.trim());
  if (s.genres.length) p.set('genre', s.genres.join(','));
  if (s.sort !== 'recent') p.set('sort', s.sort);
  if (s.view !== 'grid') p.set('view', s.view);
  if (s.filters.status !== 'all') p.set('status', s.filters.status);
  if (s.filters.rating > 0) p.set('rating', String(s.filters.rating));
  if (s.filters.yearFrom) p.set('yfrom', s.filters.yearFrom);
  if (s.filters.yearTo) p.set('yto', s.filters.yearTo);
  if (s.filters.franchise) p.set('franchise', s.filters.franchise);
  if (s.animeFilter !== 'all') p.set('anime', s.animeFilter);
  const qs = p.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
}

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
  const [state, setState] = useState<LibraryState>(readStateFromUrl);
  const { query, genres: selectedGenres, sort: sortMode, view: viewMode, filters, animeFilter } = state;
  const stickyRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  // Keep URL in sync + respond to back/forward.
  useEffect(() => {
    const onPop = () => setState(readStateFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // Debounce URL writes so rapid typing doesn't rewrite history on every keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => writeStateToUrl(state), 250);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Sticky "stuck" detection for the border fade.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setStuck(!entry.isIntersecting);
    }, { threshold: 0 });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  const patch = (p: Partial<LibraryState>) => setState((s) => ({ ...s, ...p }));
  const patchFilters = (p: Partial<ListFilters>) => setState((s) => ({ ...s, filters: { ...s.filters, ...p } }));

  const typeMovies = useMemo(
    () => dedupeMovies(movies.filter((m) => {
      if (type === 'anime') return isAnimeTitle(m);
      return type === 'movie' ? m.type === 'Movie' && !isAnimeTitle(m) : m.type === 'TV Series';
    })),
    [movies, type]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const genreKeys = selectedGenres.map((g) => normalizeGenreName(g).toLocaleLowerCase());
    const fromY = filters.yearFrom ? Number(filters.yearFrom) : null;
    const toY = filters.yearTo ? Number(filters.yearTo) : null;
    const list = typeMovies.filter((movie) => {
      if (genreKeys.length && !genreKeys.some((g) =>
        g === 'mcu'
          ? /marvel/i.test(`${movie.universe ?? ''} ${movie.franchise ?? ''}`) || movie.genres.some((genre) => genre.toLowerCase() === 'mcu')
          : movie.genres.some((genre) => normalizeGenreName(genre).toLocaleLowerCase().includes(g))
      )) return false;
      if (type === 'anime' && animeFilter !== 'all'
        && (animeFilter === 'movie' ? movie.type !== 'Movie' : movie.type !== 'TV Series')) return false;
      if (type === 'anime' && !isAnimeTitle(movie)) return false;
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
      // recent = recently logged/watched
      const da = watchLog[a.id]?.loggedAt || watchLog[a.id]?.watchedDate || a.created_at || '';
      const db = watchLog[b.id]?.loggedAt || watchLog[b.id]?.watchedDate || b.created_at || '';
      return db.localeCompare(da) || byTitle(a, b);
    });
  }, [typeMovies, query, selectedGenres, sortMode, type, animeFilter, filters, watchLog, watchlist]);

  // Header stats line.
  const statsLine = useMemo(() => {
    const watched = typeMovies.filter((m) => resolveWatchEntry(m, watchLog[m.id], Boolean(watchlist[m.id]))).length;
    if (type === 'series') {
      let completed = 0, inProgress = 0;
      for (const m of typeMovies) {
        const e = watchLog[m.id];
        if (!resolveWatchEntry(m, e, Boolean(watchlist[m.id]))) continue;
        const status = getSeriesStatus(m, e);
        if (status === 'completed') completed += 1;
        else if (status === 'in-progress') inProgress += 1;
      }
      return `${typeMovies.length} series · ${completed} completed · ${inProgress} in progress`;
    }
    if (type === 'anime') {
      const eps = typeMovies.filter((m) => m.type === 'TV Series').length;
      return `${typeMovies.length} titles · ${watched} watched · ${eps} series`;
    }
    return `${typeMovies.length} titles · ${watched} watched`;
  }, [typeMovies, type, watchLog, watchlist]);

  const franchises = useMemo(() => {
    const set = new Set<string>();
    for (const m of typeMovies) {
      const f = (m.franchise || watchLog[m.id]?.universe || '').trim();
      if (f) set.add(f);
    }
    return [...set].sort();
  }, [typeMovies, watchLog]);

  const hasActiveFilters = Boolean(query.trim()) || selectedGenres.length > 0 || filtersActive(filters)
    || (type === 'anime' && animeFilter !== 'all');
  const visible = filtered;
  const animeCounts = useMemo(() => {
    if (type !== 'anime') return null;
    return {
      all: typeMovies.length,
      movie: typeMovies.filter((m) => m.type === 'Movie').length,
      series: typeMovies.filter((m) => m.type === 'TV Series').length,
    };
  }, [type, typeMovies]);

  const clearAll = () => {
    setState({ query: '', genres: [], sort: 'recent', view: 'grid', filters: EMPTY_FILTERS, animeFilter: 'all' });
  };

  return (
    <div className="wl-page">
      <PageHeader title={TYPE_LABEL[type]} count={typeMovies.length} stats={statsLine} />

      <div ref={sentinelRef} aria-hidden="true" />
      <div ref={stickyRef} className={`wl-list-sticky ${stuck ? 'is-stuck' : ''}`}>
        <LibraryToolbar
          query={query}
          onQueryCommit={(q) => patch({ query: q })}
          sort={sortMode}
          onSortChange={(s) => patch({ sort: s })}
          view={viewMode}
          onViewChange={(v) => patch({ view: v })}
          filters={filters}
          onFiltersChange={patchFilters}
          franchises={franchises}
        />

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
                onClick={() => { patch({ animeFilter: value }); }}
              >
                {label} <span className="wl-chip-count">{count}</span>
              </button>
            ))}
          </div>
        )}

        <GenreFilters
          movies={typeMovies}
          selectedGenres={selectedGenres}
          onGenreToggle={(genre) => {
            if (genre === 'All') { patch({ genres: [] }); return; }
            patch({ genres: selectedGenres.includes(genre) ? selectedGenres.filter((g) => g !== genre) : [...selectedGenres, genre] });
          }}
          excludeAnime={type === 'anime'}
        />
      </div>

      <ActiveFiltersBar
        shown={visible.length}
        total={typeMovies.length}
        query={query}
        genres={selectedGenres}
        filters={filters}
        onRemoveQuery={() => patch({ query: '' })}
        onRemoveGenre={(g) => patch({ genres: selectedGenres.filter((x) => x !== g) })}
        onPatchFilter={patchFilters}
        onClearAll={clearAll}
      />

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

    </div>
  );
}


