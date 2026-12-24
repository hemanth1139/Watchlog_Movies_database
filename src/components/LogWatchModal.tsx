import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  Clapperboard,
  Film,
  Loader2,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { Movie, TMDBSearchResult } from '../types/movie';
import { emptyWatchLogEntry, type WatchLogEntry } from '../types/watchLog';
import {
  getMovieDetails,
  getPosterUrl,
  getReleaseYear,
  getVerifiedMovieDetails,
  searchTMDBDetailed,
  tmdbErrorMessage,
  type TMDBSearchError,
} from '../lib/tmdb';
import { createMovie, getMovieByTmdbId } from '../lib/database';
import { mapTmdbGenreIds, mapTmdbGenreNames } from '../lib/genres';
import { resolveWatchEntry } from '../lib/stats';
import { Modal } from './overlays';
import { MOTION, usePrefersReducedMotion } from './motion-primitives';

type Phase = 'search' | 'form';

interface LogWatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  movies: Movie[];
  watchLog: Record<string, WatchLogEntry>;
  watchlist?: Record<string, string>;
  initialMovie?: Movie | null;
  onSave: (movieId: string, entry: WatchLogEntry) => void;
  onMovieAdded: (movie: Movie) => void;
}

interface TmdbChoice {
  kind: 'tmdb';
  result: TMDBSearchResult;
}

interface NewTitleChoice {
  kind: 'new';
  title: string;
  type: 'Movie' | 'TV Series';
}

interface LocalChoice {
  kind: 'local';
  movie: Movie;
}

type Choice = LocalChoice | TmdbChoice | NewTitleChoice;

function resultTitle(result: TMDBSearchResult): string {
  return result.title || result.name || result.original_title || result.original_name || 'Untitled';
}

function resultYear(result: TMDBSearchResult): number | undefined {
  return getReleaseYear(result.release_date || result.first_air_date);
}

function resultType(result: TMDBSearchResult): 'Movie' | 'TV Series' {
  return result.media_type === 'tv' ? 'TV Series' : 'Movie';
}

export default function LogWatchModal({
  isOpen,
  onClose,
  movies,
  watchLog,
  watchlist,
  initialMovie,
  onSave,
  onMovieAdded,
}: LogWatchModalProps) {
  const [phase, setPhase] = useState<Phase>('search');
  const [movie, setMovie] = useState<Movie | null>(null);
  const [pendingDraft, setPendingDraft] = useState<Omit<Movie, 'id' | 'created_at' | 'updated_at'> | null>(null);
  const [query, setQuery] = useState('');
  const [tmdbResults, setTmdbResults] = useState<TMDBSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [tmdbError, setTmdbError] = useState<string | null>(null);
  const [isCommitting, setIsCommitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const searchAbort = useRef<AbortController | null>(null);
  const isOpenRef = useRef(isOpen);
  const beginFormRef = useRef<(selected: Movie) => void>(() => {});
  const initialMovieRef = useRef<Movie | null | undefined>(initialMovie);

  useEffect(() => {
    isOpenRef.current = isOpen;
    initialMovieRef.current = initialMovie;
  }, [isOpen, initialMovie]);

  useEffect(() => () => {
    searchAbort.current?.abort();
    searchAbort.current = null;
  }, []);

  // Form state
  const [rating, setRating] = useState(0);
  const [hoveredRating, setHoveredRating] = useState(0);
  const [watchedDate, setWatchedDate] = useState('');
  const [unknownDate, setUnknownDate] = useState(false);
  const [universe, setUniverse] = useState('');
  const [totalSeasons, setTotalSeasons] = useState(0);
  const [watchedSeasons, setWatchedSeasons] = useState<number[]>([]);
  const [seasonDetails, setSeasonDetails] = useState<Array<{ season_number: number; episode_count: number }>>([]);
  const [runtime, setRuntime] = useState<number | null>(null);
  const [detailsOverview, setDetailsOverview] = useState('');

  const resetAll = useCallback(() => {
    setPhase('search');
    setMovie(null);
    setPendingDraft(null);
    setQuery('');
    setTmdbResults([]);
    setTmdbError(null);
    setIsSearching(false);
    setIsCommitting(false);
    setFormError(null);
    setRating(0);
    setHoveredRating(0);
    setWatchedDate(new Date().toISOString().slice(0, 10));
    setUnknownDate(false);
    setUniverse('');
    setTotalSeasons(0);
    setWatchedSeasons([]);
    setSeasonDetails([]);
    setRuntime(null);
    setDetailsOverview('');
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    resetAll();
    const selected = initialMovieRef.current;
    if (selected) {
      void beginFormRef.current(selected);
    }
  }, [isOpen, resetAll]);

  // Debounced TMDB search while in search phase
  useEffect(() => {
    if (!isOpen || phase !== 'search') return;
    const q = query.trim();
    if (q.length < 2) {
      setTmdbResults([]);
      setTmdbError(null);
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
      setTmdbResults(results.filter((r) => r.media_type !== 'person'));
      setTmdbError(tmdbErrorMessage(error as TMDBSearchError));
      setIsSearching(false);
    }, 450);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, isOpen, phase]);

  const localMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return movies
      .filter((m) => m.title.toLowerCase().includes(q))
      .sort((a, b) => a.title.localeCompare(b.title))
      .slice(0, 6);
  }, [movies, query]);

  const tmdbFiltered = useMemo(() => {
    const localTitles = new Set(localMatches.map((m) => m.title.toLowerCase()));
    return tmdbResults.filter((r) => !localTitles.has(resultTitle(r).toLowerCase())).slice(0, 8);
  }, [tmdbResults, localMatches]);

  const beginForm = async (selected: Movie) => {
    setMovie(selected);
    setPhase('form');
    const rawEntry = watchLog[selected.id];
    const effective = resolveWatchEntry(selected, rawEntry, Boolean(watchlist?.[selected.id]));
    const data = effective ?? rawEntry ?? emptyWatchLogEntry();
    setRating(data.rating);
    const isUnknown = Boolean(data.unknownDate);
    setUnknownDate(isUnknown);
    setWatchedDate(isUnknown ? '' : (data.watchedDate || new Date().toISOString().slice(0, 10)));
    setUniverse(data.universe || selected.universe || selected.franchise || '');
    setTotalSeasons(data.totalSeasons || selected.total_seasons || 0);
    setWatchedSeasons(data.watchedSeasons ?? []);
    setFormError(null);
    setIsMetadataLoadingFor(selected);
  };
  beginFormRef.current = beginForm;

  const [isMetadataLoadingFor, setIsMetadataLoadingFor] = useState<Movie | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  // Fetch verified details (seasons/runtime/backdrop) once a movie is chosen
  useEffect(() => {
    if (!isOpen || phase !== 'form' || !movie) return;
    let cancelled = false;
    getVerifiedMovieDetails(movie).then((details) => {
      if (cancelled || !details) return;
      setDetailsOverview(details.overview ?? movie.overview ?? '');
      if (movie.type === 'Movie') {
        setRuntime(details.runtime ?? movie.runtime ?? null);
      } else {
        const seasons = (details.seasons ?? [])
          .filter((s) => s.season_number > 0)
          .sort((a, b) => a.season_number - b.season_number)
          .map(({ season_number, episode_count }) => ({ season_number, episode_count }));
        setSeasonDetails(seasons);
        const count = seasons.length || details.number_of_seasons || movie.total_seasons || 0;
        setTotalSeasons(count);
        setWatchedSeasons((current) => current.filter((s) => s <= count));
      }
    }).catch(() => undefined).finally(() => {
      if (!cancelled) setIsMetadataLoadingFor(null);
    });
    return () => { cancelled = true; };
  }, [isOpen, phase, movie]);

  const pickLocal = (m: Movie) => {
    setPendingDraft(null);
    void beginForm(m);
  };

  const pickTmdb = async (result: TMDBSearchResult) => {
    setIsCommitting(true);
    setFormError(null);
    try {
      const type = resultType(result);
      const details = await getMovieDetails(result.id, type === 'TV Series' ? 'tv' : 'movie');
      const existing = await getMovieByTmdbId(result.id);
      if (!isOpenRef.current) return;
      if (existing) {
        setPendingDraft(null);
        onMovieAdded(existing);
        await beginForm(existing);
        return;
      }
      const draft: Omit<Movie, 'id' | 'created_at' | 'updated_at'> = {
        title: resultTitle(result),
        type,
        genres: details?.genres?.length ? mapTmdbGenreNames(details.genres) : mapTmdbGenreIds(result.genre_ids),
        franchise: null,
        release_year: resultYear(result) ?? getReleaseYear(details?.release_date || details?.first_air_date),
        tmdb_id: result.id,
        poster_path: result.poster_path ?? details?.poster_path,
        backdrop_path: result.backdrop_path ?? details?.backdrop_path,
        overview: result.overview ?? details?.overview,
        original_language: result.original_language ?? details?.original_language,
        origin_country: result.origin_country ?? details?.origin_country,
        runtime: details?.runtime,
        total_seasons: details?.number_of_seasons,
      };
      const now = new Date().toISOString();
      setPendingDraft(draft);
      await beginForm({ ...draft, id: `__draft__:${result.id}`, created_at: now, updated_at: now });
    } catch {
      if (isOpenRef.current) {
        setFormError('Could not load details for this title. Check your connection and try again.');
      }
    } finally {
      setIsCommitting(false);
    }
  };

  const pickNewTitle = async (choice: NewTitleChoice) => {
    setFormError(null);
    const draft: Omit<Movie, 'id' | 'created_at' | 'updated_at'> = {
      title: choice.title.trim(),
      type: choice.type,
      genres: [],
      franchise: null,
    };
    const now = new Date().toISOString();
    setPendingDraft(draft);
    await beginForm({ ...draft, id: `__draft__:new:${draft.title}`, created_at: now, updated_at: now });
  };

  const isSeries = movie?.type === 'TV Series';

  const seasonNumbers = useMemo(() => {
    if (!isSeries) return [];
    if (seasonDetails.length) return seasonDetails.map((s) => s.season_number);
    const count = totalSeasons || movie?.total_seasons || 0;
    return count > 0 ? Array.from({ length: count }, (_, i) => i + 1) : [1];
  }, [isSeries, seasonDetails, totalSeasons, movie?.total_seasons]);

  const allSeasonsSelected = seasonNumbers.length > 0 && seasonNumbers.every((s) => watchedSeasons.includes(s));
  const toggleSeason = (n: number) =>
    setWatchedSeasons((prev) => (prev.includes(n) ? prev.filter((s) => s !== n) : [...prev, n].sort((a, b) => a - b)));

  const submit = async () => {
    if (!movie || isCommitting) return;
    let targetId = movie.id;
    if (pendingDraft) {
      setIsCommitting(true);
      setFormError(null);
      try {
        const created = await createMovie(pendingDraft);
        if (!created) {
          setFormError('Could not add this title. Check your connection and try again.');
          return;
        }
        const movieWithMeta: Movie = pendingDraft.tmdb_id ? { ...created, tmdb_id: pendingDraft.tmdb_id } : created;
        onMovieAdded(movieWithMeta);
        targetId = movieWithMeta.id;
      } catch {
        setFormError('Could not add this title. Check your connection and try again.');
        return;
      } finally {
        setIsCommitting(false);
      }
    }
    const finalTotal = isSeries ? (seasonNumbers.length || totalSeasons) : totalSeasons;
    const existing = !pendingDraft ? watchLog[movie.id] : undefined;
    onSave(targetId, {
      ...(existing ?? {}),
      rating,
      watchedDate: unknownDate ? '' : watchedDate,
      unknownDate: unknownDate || undefined,
      review: existing?.review ?? '',
      watchedEpisodes: existing?.watchedEpisodes ?? [],
      totalSeasons: finalTotal,
      watchedSeasons,
      universe: universe.trim(),
      universeOrder: existing?.universeOrder,
    });
    onClose();
  };

  const formatRuntime = (minutes: number) => {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ') || '< 1m';
  };

  const overview = movie?.overview || detailsOverview;
  const posterUrl = movie ? getPosterUrl(movie.poster_path, 'w342') : undefined;
  const entry = movie ? watchLog[movie.id] : undefined;
  const isLogged = Boolean(movie && !pendingDraft && resolveWatchEntry(movie, entry, Boolean(watchlist?.[movie.id])));
  const trimmedQuery = query.trim();

  const choices: Choice[] = [];
  if (phase === 'search') {
    localMatches.forEach((m) => choices.push({ kind: 'local', movie: m }));
    tmdbFiltered.forEach((r) => choices.push({ kind: 'tmdb', result: r }));
    if (trimmedQuery.length >= 2 && !isSearching && !localMatches.length && !tmdbFiltered.length && !tmdbError) {
      choices.push({ kind: 'new', title: trimmedQuery, type: 'Movie' });
      choices.push({ kind: 'new', title: trimmedQuery, type: 'TV Series' });
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} wide className="wl-logwatch-modal">
      <div className="wl-logwatch">
        <header className="wl-logwatch-header">
          {phase === 'form' && !initialMovie && (
            <button type="button" className="wl-logwatch-back" onClick={resetAll}>
              <ChevronLeft size={16} aria-hidden="true" /> Back
            </button>
          )}
          <h2 className="wl-logwatch-title">
            <Clapperboard size={18} aria-hidden="true" /> {phase === 'form' && isLogged ? 'Edit watch log' : 'Log a watch'}
          </h2>
          <button type="button" className="wl-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        {phase === 'search' ? (
          <div className="wl-logwatch-search">
            <div className="wl-search-box">
              <Search size={16} aria-hidden="true" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search your library, then TMDB…"
                aria-label="Search for a title"
                autoFocus
              />
              {isSearching && <Loader2 size={16} className="wl-spin" aria-hidden="true" />}
            </div>
            {tmdbError && <p className="wl-form-error" role="alert">{tmdbError}</p>}
            <div className="wl-choice-list" role="listbox" aria-label="Title matches">
              {choices.map((choice) => {
                if (choice.kind === 'local') {
                  const m = choice.movie;
                  const p = getPosterUrl(m.poster_path, 'w92');
                  return (
                    <button key={`local-${m.id}`} type="button" role="option" className="wl-choice" onClick={() => pickLocal(m)}>
                      <span className="wl-choice-poster">{p ? <img src={p} alt="" loading="lazy" /> : <Film size={16} />}</span>
                      <span className="wl-choice-main">
                        <strong>{m.title}</strong>
                        <small>{m.type === 'TV Series' ? 'Series' : 'Movie'}{m.release_year ? ` · ${m.release_year}` : ''}</small>
                      </span>
                      <span className="wl-choice-tag">In library</span>
                    </button>
                  );
                }
                if (choice.kind === 'tmdb') {
                  const r = choice.result;
                  const p = getPosterUrl(r.poster_path, 'w92');
                  return (
                    <button key={`tmdb-${r.media_type}-${r.id}`} type="button" role="option" className="wl-choice" onClick={() => void pickTmdb(r)} disabled={isCommitting}>
                      <span className="wl-choice-poster">{p ? <img src={p} alt="" loading="lazy" /> : <Film size={16} />}</span>
                      <span className="wl-choice-main">
                        <strong>{resultTitle(r)}</strong>
                        <small>{resultType(r) === 'TV Series' ? 'Series' : 'Movie'}{resultYear(r) ? ` · ${resultYear(r)}` : ''}</small>
                      </span>
                      <span className="wl-choice-tag wl-choice-tag-tmdb">TMDB</span>
                    </button>
                  );
                }
                return (
                  <div key={`new-${choice.type}`} className="wl-choice wl-choice-new">
                    <span className="wl-choice-poster wl-choice-poster-new"><Plus size={16} /></span>
                    <span className="wl-choice-main">
                      <strong>Add “{choice.title}” to your library</strong>
                      <small>{choice.type === 'TV Series' ? 'As a series' : 'As a movie'}</small>
                    </span>
                    <button
                      type="button"
                      className="wl-btn wl-btn-primary wl-btn-sm"
                      disabled={isCommitting}
                      onClick={() => void pickNewTitle(choice)}
                    >
                      {isCommitting ? <Loader2 size={14} className="wl-spin" /> : 'Add'}
                    </button>
                  </div>
                );
              })}
              {trimmedQuery.length >= 2 && !isSearching && !choices.length && !tmdbError && (
                <p className="wl-empty-inline">No matches — try a different spelling.</p>
              )}
              {trimmedQuery.length < 2 && (
                <p className="wl-empty-inline">Type at least 2 characters to search.</p>
              )}
            </div>
          </div>
        ) : movie ? (
          <div className="wl-logwatch-form">
            <div className="wl-logwatch-selected">
              <span className="wl-logwatch-poster">
                {posterUrl ? <img src={posterUrl} alt="" /> : <Film size={28} aria-hidden="true" />}
              </span>
              <div className="wl-logwatch-selected-info">
                <h3>{movie.title}</h3>
                <p>
                  {movie.type === 'TV Series' ? 'Series' : 'Movie'}
                  {movie.release_year ? ` · ${movie.release_year}` : ''}
                  {movie.type === 'Movie'
                    ? ` · ${runtime ? formatRuntime(runtime) : isMetadataLoadingFor ? 'Loading…' : 'Runtime n/a'}`
                    : ` · ${totalSeasons || '—'} seasons`}
                </p>
                {movie.genres.length > 0 && (
                  <div className="wl-chip-row">
                    {movie.genres.slice(0, 4).map((g) => <span key={g} className="wl-tag">{g}</span>)}
                  </div>
                )}
              </div>
            </div>
            {overview && <p className="wl-logwatch-overview">{overview}</p>}

            <div className="wl-form-grid">
              <div className="wl-field">
                <span className="wl-field-label">Watched date</span>
                <span className="wl-input-icon">
                  <CalendarDays size={15} aria-hidden="true" />
                  <input
                    type="date"
                    value={unknownDate ? '' : watchedDate}
                    disabled={unknownDate}
                    onChange={(e) => setWatchedDate(e.target.value)}
                  />
                </span>
                <label className="wl-checkbox-inline">
                  <input
                    type="checkbox"
                    checked={unknownDate}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setUnknownDate(next);
                      if (!next && !watchedDate) {
                        setWatchedDate(new Date().toISOString().slice(0, 10));
                      }
                    }}
                  />
                  <span>Watched earlier (unknown date)</span>
                </label>
              </div>
              <div className="wl-field">
                <span className="wl-field-label">Your rating</span>
                <div className="wl-rating-input" role="radiogroup" aria-label="Rating">
                  {[1, 2, 3, 4, 5].map((value) => {
                    const preview = hoveredRating || rating;
                    return (
                      <motion.button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={rating >= value - 0.5}
                        aria-label={`Rate ${value} stars`}
                        onPointerEnter={() => setHoveredRating(value)}
                        onPointerLeave={() => setHoveredRating(0)}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const half = (e.clientX - rect.left) < rect.width / 2;
                          const target = half ? value - 0.5 : value;
                          setRating(rating === target ? 0 : target);
                        }}
                        className="wl-rating-star"
                        whileTap={reducedMotion ? undefined : { scale: 1.22 }}
                        transition={{ type: 'spring', ...MOTION.spring }}
                      >
                        <motion.span
                          key={`${value}-${rating >= value - 0.5 ? 'on' : 'off'}`}
                          initial={reducedMotion ? false : { scale: rating >= value - 0.5 ? 0.4 : 1 }}
                          animate={{ scale: 1 }}
                          transition={{ type: 'spring', ...MOTION.spring }}
                          style={{ display: 'inline-flex' }}
                        >
                          <Star
                            size={22}
                            className={preview >= value ? 'wl-star-on' : preview >= value - 0.5 ? 'wl-star-half' : 'wl-star-off'}
                          />
                        </motion.span>
                      </motion.button>
                    );
                  })}
                  <span className="wl-rating-value">{rating ? `${rating.toFixed(1)} / 5` : 'Not rated'}</span>
                </div>
              </div>
            </div>

            <div className="wl-form-row">
              <label className="wl-field wl-field-inline">
                <span className="wl-field-label">Universe / collection</span>
                <input
                  value={universe}
                  onChange={(e) => setUniverse(e.target.value)}
                  placeholder="e.g. Marvel Cinematic Universe"
                />
              </label>
            </div>

            {isSeries && seasonNumbers.length > 0 && (
              <div className="wl-seasons">
                <div className="wl-seasons-head">
                  <span className="wl-field-label">Seasons watched</span>
                  <button
                    type="button"
                    className="wl-link-btn"
                    onClick={() => setWatchedSeasons(allSeasonsSelected ? [] : seasonNumbers)}
                  >
                    {allSeasonsSelected ? 'Clear all' : 'Select all'}
                  </button>
                </div>
                <div className="wl-chip-row">
                  {seasonNumbers.map((n) => {
                    const active = watchedSeasons.includes(n);
                    return (
                      <button
                        key={n}
                        type="button"
                        className={`wl-chip ${active ? 'wl-chip-active' : ''}`}
                        aria-pressed={active}
                        onClick={() => toggleSeason(n)}
                      >
                        {active && <Check size={12} aria-hidden="true" />}
                        S{n}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {formError && <p className="wl-form-error" role="alert">{formError}</p>}

            <footer className="wl-logwatch-footer">
              <span className="wl-modal-actions">
                <button type="button" className="wl-btn wl-btn-secondary wl-btn-md wl-logwatch-cancel" onClick={onClose}>Cancel</button>
                <button type="button" className="wl-btn wl-btn-primary wl-btn-md" disabled={isCommitting} onClick={() => void submit()}>
                  {isCommitting ? <Loader2 size={15} className="wl-spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />} Save to watchlog
                </button>
              </span>
            </footer>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
