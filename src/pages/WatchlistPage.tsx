import { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkCheck, Clapperboard, Eye, Film, Loader2, Plus, Search, X } from 'lucide-react';
import type { Movie, TMDBSearchResult } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { dedupeMovies } from '../lib/dedupe';
import PosterCard from '../components/PosterCard';
import { Modal } from '../components/overlays';
import { EmptyState, PosterSkeletonGrid } from '../components/ui';
import { PageHeader } from '../components/LibraryToolbar';
import { createMovie, getMovieByTmdbId } from '../lib/database';
import { getMovieDetails, getPosterUrl, getReleaseYear, searchTMDBDetailed, tmdbErrorMessage, type TMDBSearchError } from '../lib/tmdb';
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
  onMovieAdded: (movie: Movie, options?: { watchlistOnly?: boolean }) => void;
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

  const query = pickerQuery.trim().toLocaleLowerCase();
  const localMatches = useMemo(() => {
    if (!query) return [];
    return movies.filter((movie) => {
      const entry = watchLog[movie.id];
      const hasWatchedActivity = Boolean(entry && !entry.unwatched && (
        entry.watchedDate || entry.watchedSeasons.length || entry.watchedEpisodes.length
        || Object.values(entry.episodes ?? {}).some((episode) => episode.watched)
      ));
      return movie.title.toLocaleLowerCase().includes(query) && !watchlist[movie.id] && !hasWatchedActivity;
    }).sort((a, b) => a.title.localeCompare(b.title)).slice(0, 6);
  }, [movies, query, watchLog, watchlist]);

  const tmdbMatches = useMemo(() => {
    const localTitles = new Set(movies.map((movie) => movie.title.toLocaleLowerCase()));
    return pickerResults.filter((result) => {
      const title = (result.title || result.name || result.original_title || result.original_name || '').toLocaleLowerCase();
      const existing = movies.find((movie) => movie.tmdb_id === result.id);
      return !localTitles.has(title) && !(existing && watchlist[existing.id]);
    });
  }, [movies, pickerResults, watchlist]);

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
    return () => {
      window.clearTimeout(timer);
      if (searchAbort.current === controller) {
        controller.abort();
        searchAbort.current = null;
      }
    };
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

  return (
    <div className="wl-page">
      <PageHeader title="Watchlist" count={items.length} stats={`${items.length} planned ${items.length === 1 ? 'title' : 'titles'}`} />
      {items.length > 0 && (
        <div className="wl-watchlist-add">
          <button type="button" className="wl-btn wl-btn-primary" onClick={() => { setAddError(null); setPickerOpen(true); }}>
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
          onAction={() => { setAddError(null); setPickerOpen(true); }}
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

      <Modal
        isOpen={pickerOpen}
        onClose={() => { setPickerOpen(false); setPickerQuery(''); setAddError(null); }}
        wide
        ariaLabelledBy="wl-watchlist-picker-title"
      >
        <div className="wl-logwatch">
          <header className="wl-logwatch-header">
            <h2 id="wl-watchlist-picker-title" className="wl-logwatch-title">
              <Clapperboard size={18} aria-hidden="true" /> Add to watchlist
            </h2>
            <button type="button" className="wl-icon-btn" onClick={() => { setPickerOpen(false); setPickerQuery(''); setAddError(null); }} aria-label="Close">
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
                  <button key={`local-${movie.id}`} type="button" role="option" className="wl-choice" onClick={() => {
                    onToggleWatchlist(movie);
                    setPickerOpen(false);
                    setPickerQuery('');
                  }}>
                    <span className="wl-choice-poster">{poster ? <img src={poster} alt="" aria-hidden="true" loading="lazy" /> : <Film size={16} />}</span>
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
                  <button key={`tmdb-${result.media_type}-${result.id}`} type="button" role="option" className="wl-choice" onClick={() => void addTmdbTitle(result)} disabled={addingId !== null}>
                    <span className="wl-choice-poster">{poster ? <img src={poster} alt="" aria-hidden="true" loading="lazy" /> : <Film size={16} />}</span>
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
