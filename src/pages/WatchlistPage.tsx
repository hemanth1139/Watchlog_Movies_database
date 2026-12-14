import { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkCheck, Check, Eye, Loader2, Plus, Search } from 'lucide-react';
import type { Movie, TMDBSearchResult } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { dedupeMovies } from '../lib/dedupe';
import PosterCard from '../components/PosterCard';
import { Modal } from '../components/overlays';
import { EmptyState, PosterSkeletonGrid } from '../components/ui';
import { PageHeader } from '../components/LibraryToolbar';
import { createMovie, getMovieByTmdbId } from '../lib/database';
import { getMovieDetails, getReleaseYear, searchTMDBDetailed, tmdbErrorMessage, type TMDBSearchError } from '../lib/tmdb';
import { mapTmdbGenreIds, mapTmdbGenreNames } from '../lib/genres';

interface WatchlistPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  loading: boolean;
  onMovieOpen: (movie: Movie) => void;
  onMarkWatched: (movie: Movie) => void;
  onRemove: (movie: Movie) => void;
  onToggleWatchlist: (movie: Movie) => void;
  onMovieAdded: (movie: Movie) => void;
}

export default function WatchlistPage({
  movies, watchLog, watchlist, loading, onMovieOpen, onMarkWatched, onRemove,
  onToggleWatchlist, onMovieAdded,
}: WatchlistPageProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerResults, setPickerResults] = useState<TMDBSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<number | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const searchAbort = useRef<AbortController | null>(null);

  const items = useMemo(
    () => dedupeMovies(movies.filter((movie) => watchlist[movie.id]))
      .sort((a, b) => (watchlist[b.id] ?? '').localeCompare(watchlist[a.id] ?? '')),
    [movies, watchlist]
  );

  useEffect(() => {
    const query = pickerQuery.trim();
    if (!pickerOpen || query.length < 2) {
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
      const { results, error } = await searchTMDBDetailed(query, undefined, undefined, controller.signal);
      if (controller.signal.aborted) return;
      setPickerResults(results.filter((result) => result.media_type === 'movie' || result.media_type === 'tv').slice(0, 12));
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
      }
      onMovieAdded(movie);
      onToggleWatchlist(movie);
      setPickerOpen(false);
      setPickerQuery('');
    } catch (error) {
      setAddError(error instanceof Error ? error.message : 'Could not add this title. Please try again.');
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="wl-page">
      <PageHeader title="Watchlist" count={items.length} stats={`${items.length} planned ${items.length === 1 ? 'title' : 'titles'}`} />
      {items.length > 0 && (
        <div className="wl-watchlist-add">
          <button type="button" className="wl-btn wl-btn-primary" onClick={() => setPickerOpen(true)}>
            <Plus size={16} aria-hidden="true" /> Add title
          </button>
        </div>
      )}
      {loading ? (
        <PosterSkeletonGrid count={8} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<BookmarkCheck size={40} />}
          title="Your watchlist is empty"
          message="Search movies and series to add the titles you plan to watch."
          actionLabel="Add title"
          onAction={() => setPickerOpen(true)}
        />
      ) : (
        <div className="wl-poster-grid">
          {items.map((movie, index) => (
            <div key={movie.id} className="wl-poster-enter" style={{ animationDelay: `${Math.min(index * 25, 250)}ms` }}>
              <PosterCard
                movie={movie}
                variant="grid"
                watchLogEntry={watchLog[movie.id]}
                inWatchlist={Boolean(watchlist[movie.id])}
                onOpen={onMovieOpen}
              />
              <div className="wl-watchlist-actions">
                <button type="button" className="wl-btn wl-btn-primary wl-btn-sm" onClick={() => onMarkWatched(movie)}>
                  <Eye size={13} aria-hidden="true" /> Mark as watched
                </button>
                <button type="button" className="wl-link-btn" onClick={() => onRemove(movie)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal isOpen={pickerOpen} onClose={() => { setPickerOpen(false); setPickerQuery(''); setAddError(null); }} title="Add to watchlist">
        <label className="wl-search-box wl-watchlist-picker-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="text"
            value={pickerQuery}
            onChange={(event) => setPickerQuery(event.target.value)}
            placeholder="Search movies and series…"
            aria-label="Search movies and series"
            autoFocus
          />
        </label>
        {searchError && <p className="wl-watchlist-picker-error">{searchError}</p>}
        {addError && <p className="wl-watchlist-picker-error">{addError}</p>}
        <div className="wl-watchlist-picker-list">
          {isSearching ? (
            <p className="wl-watchlist-picker-empty"><Loader2 size={15} className="wl-spin" /> Searching…</p>
          ) : pickerQuery.trim().length < 2 ? (
            <p className="wl-watchlist-picker-empty">Type at least 2 characters to search.</p>
          ) : pickerResults.length === 0 ? (
            <p className="wl-watchlist-picker-empty">No movies or series found.</p>
          ) : pickerResults.map((result) => {
            const title = result.title || result.name || result.original_title || result.original_name || 'Untitled';
            const existing = movies.find((movie) => movie.tmdb_id === result.id);
            const alreadyPlanned = Boolean(existing && watchlist[existing.id]);
            const year = getReleaseYear(result.release_date || result.first_air_date);
            return (
              <button
                key={`${result.media_type}:${result.id}`}
                type="button"
                className="wl-watchlist-picker-item"
                disabled={addingId !== null || alreadyPlanned}
                onClick={() => void addTmdbTitle(result)}
              >
                <span className="wl-watchlist-picker-title">{title}</span>
                <span className="wl-watchlist-picker-meta">{year ? `${year} · ` : ''}{result.media_type === 'tv' ? 'Series' : 'Movie'}</span>
                <span className="wl-watchlist-picker-add">{addingId === result.id ? <Loader2 size={15} className="wl-spin" /> : alreadyPlanned ? <Check size={15} /> : <Plus size={15} />}</span>
              </button>
            );
          })}
        </div>
      </Modal>
    </div>
  );
}
