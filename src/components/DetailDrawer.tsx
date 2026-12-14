import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { CalendarDays, Check, ChevronDown, Pencil, Play, RefreshCw, Star, Trash2, Tv, X } from 'lucide-react';
import type { Movie } from '../types/movie';
import { emptyWatchLogEntry, type WatchLogEntry } from '../types/watchLog';
import { cacheMovieMetadata, extractSeasonEpisodeCounts, getMediaTrailer, getPosterUrl, getVerifiedMovieDetails } from '../lib/tmdb';
import { getSeriesProgress } from '../lib/seriesProgress';
import { resolveWatchEntry } from '../lib/stats';
import {
  applyEpisodeChanges,
  getSeriesSeasons,
  getSeriesStatus,
  isEpisodeWatched,
  nextUpEpisode,
  type SeasonInfo,
} from '../lib/episodes';
import { Modal, ConfirmDialog } from './overlays';
import { Button, RatingStars } from './ui';
import { MOTION, usePrefersReducedMotion } from './motion-primitives';

interface DetailDrawerProps {
  movie: Movie | null;
  watchLogEntry?: WatchLogEntry;
  inWatchlist?: boolean;
  onClose: () => void;
  onLogWatch: (movie: Movie) => void;
  onEdit: (movie: Movie) => void;
  onDelete: (movie: Movie) => void;
  onToggleWatchlist: (movie: Movie) => void;
  onSeriesProgress?: (movieId: string, patch: Partial<WatchLogEntry>) => void;
  onMovieUpdated?: (movie: Movie) => void;
}

export default function DetailDrawer({
  movie,
  watchLogEntry,
  inWatchlist,
  onClose,
  onLogWatch,
  onEdit,
  onDelete,
  onToggleWatchlist,
  onSeriesProgress,
  onMovieUpdated,
}: DetailDrawerProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [details, setDetails] = useState<{ runtime?: number; seasons?: number; overview?: string; backdrop_path?: string } | null>(null);
  const [seasons, setSeasons] = useState<SeasonInfo[] | null>(null);
  const [trailer, setTrailer] = useState<{ key: string; name?: string } | null>(null);
  const [openSeasons, setOpenSeasons] = useState<Set<number>>(new Set());
  const [episodeRetryKey, setEpisodeRetryKey] = useState(0);
  const reducedMotion = usePrefersReducedMotion();
  const seasonCountsKey = movie?.season_episode_counts?.join(',') ?? '';

  useEffect(() => {
    setDetails(null);
    setSeasons(null);
    setTrailer(null);
    setOpenSeasons(new Set());
    setConfirmDelete(false);
    if (!movie) return;
    let cancelled = false;
    getVerifiedMovieDetails(movie).then((d) => {
      if (cancelled) return;
      const trailerId = d?.id ?? movie.tmdb_id;
      if (trailerId) {
        void getMediaTrailer(trailerId, movie.type === 'TV Series' ? 'tv' : 'movie').then((result) => {
          if (!cancelled) setTrailer(result);
        });
      }
      if (!d) return;
      const seasonCounts = movie.type === 'TV Series' ? extractSeasonEpisodeCounts(d) : undefined;
      const runtime = movie.type === 'Movie'
        ? (d.runtime && d.runtime > 0 ? d.runtime : movie.runtime)
        : (d.episode_run_time?.[0] && d.episode_run_time[0] > 0 ? d.episode_run_time[0] : movie.runtime);
      const totalSeasons = movie.type === 'TV Series'
        ? (seasonCounts?.length ?? d.number_of_seasons ?? movie.total_seasons)
        : movie.total_seasons;
      setDetails({
        runtime,
        seasons: totalSeasons,
        overview: d.overview ?? movie.overview,
        backdrop_path: d.backdrop_path ?? movie.backdrop_path,
      });
      const nextTmdbId = movie.tmdb_id ?? d.id;
      const nextBackdrop = movie.backdrop_path ?? d.backdrop_path;
      const nextOverview = movie.overview ?? d.overview;
      const nextSeasonCounts = seasonCounts ?? movie.season_episode_counts;
      const changed = nextTmdbId !== movie.tmdb_id
        || nextBackdrop !== movie.backdrop_path
        || nextOverview !== movie.overview
        || runtime !== movie.runtime
        || totalSeasons !== movie.total_seasons
        || nextSeasonCounts?.length !== movie.season_episode_counts?.length;
      if (changed) {
        const updated: Movie = {
          ...movie,
          tmdb_id: nextTmdbId,
          backdrop_path: nextBackdrop,
          overview: nextOverview,
          runtime,
          total_seasons: totalSeasons,
          season_episode_counts: nextSeasonCounts,
        };
        cacheMovieMetadata(updated);
        onMovieUpdated?.(updated);
      }
    });
    if (movie.type === 'TV Series') {
      void getSeriesSeasons(movie).then((data) => {
        if (cancelled) return;
        setSeasons(data ?? []);
        const entry = watchLogEntry;
        const next = data ? nextUpEpisode(entry, data) : null;
        if (next) setOpenSeasons(new Set([next.season]));
        else if (data?.length) setOpenSeasons(new Set([data[0].number]));
      });
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movie?.id, movie?.tmdb_id, movie?.total_seasons, seasonCountsKey, episodeRetryKey]);

  if (!movie) return null;

  const isSeries = movie.type === 'TV Series';
  const year = movie.release_year ?? movie.release_date?.slice(0, 4);
  const effectiveEntry = resolveWatchEntry(movie, watchLogEntry, Boolean(inWatchlist));
  const rating = effectiveEntry?.rating ?? watchLogEntry?.rating ?? 0;
  const isWatched = Boolean(effectiveEntry);
  const progress = isSeries ? getSeriesProgress(movie, watchLogEntry) : null;
  const seriesStatus = isSeries ? getSeriesStatus(movie, watchLogEntry, seasons) : null;

  const applyEpisodePatch = (changes: { season: number; episode: number; watched: boolean }[]) => {
    if (!movie || !onSeriesProgress || !changes.length) return;
    const base = watchLogEntry ?? emptyWatchLogEntry();
    const patch = applyEpisodeChanges(base, movie, seasons, changes);
    onSeriesProgress(movie.id, patch);
  };

  const toggleEpisode = (season: number, episode: number, watched: boolean) =>
    applyEpisodePatch([{ season, episode, watched }]);

  const markSeasonWatched = (season: SeasonInfo) =>
    applyEpisodePatch(season.episodes.map((ep) => ({ season: ep.season, episode: ep.number, watched: true })));

  const markAllUpTo = (seasonNumber: number, episodeNumber: number) => {
    if (!seasons) return;
    const changes: { season: number; episode: number; watched: boolean }[] = [];
    for (const season of seasons) {
      for (const ep of season.episodes) {
        if ((season.number < seasonNumber || (season.number === seasonNumber && ep.number <= episodeNumber))
          && !isEpisodeWatched(watchLogEntry, ep.season, ep.number)) {
          changes.push({ season: ep.season, episode: ep.number, watched: true });
        }
      }
    }
    applyEpisodePatch(changes);
  };

  const toggleSeasonOpen = (n: number) =>
    setOpenSeasons((prev) => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n); else next.add(n);
      return next;
    });
  const backdropPath = movie.backdrop_path ?? details?.backdrop_path;
  const poster = getPosterUrl(movie.poster_path, 'w342');
  const backdrop = backdropPath
    ? getPosterUrl(backdropPath, 'original')
    : movie.poster_path
      ? getPosterUrl(movie.poster_path, 'w780')
      : undefined;
  const usingPosterBackdrop = Boolean(!backdropPath && backdrop);
  const overview = movie.overview || details?.overview;
  const watchedDate = effectiveEntry?.watchedDate
    ? new Date(`${effectiveEntry.watchedDate.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
    : null;

  return (
    <>
      <Modal isOpen onClose={onClose} className="wl-modal-detail">
        <div className="wl-detail">
          <div className="wl-detail-banner">
            <button type="button" className="wl-detail-close" onClick={onClose} aria-label="Close details">
              <X size={18} />
            </button>

            {backdrop && (
              <motion.div
                className={`wl-detail-backdrop ${usingPosterBackdrop ? 'wl-detail-backdrop-fallback' : ''}`}
                style={{ backgroundImage: `url(${backdrop})` }}
                aria-hidden="true"
                initial={reducedMotion ? false : { scale: 1.08 }}
                animate={{ scale: 1 }}
                transition={{ duration: MOTION.duration.slow * 1.6, ease: MOTION.ease }}
              />
            )}
            <div className="wl-detail-scrim" aria-hidden="true" />

            <div className="wl-detail-hero">
              <span className="wl-detail-poster">
                {poster ? <img src={poster} alt={`${movie.title} poster`} /> : <FilmGlyph />}
              </span>
              <div className="wl-detail-heading">
                <p className="wl-detail-kicker">{isSeries ? 'Series' : 'Movie'}{year ? ` · ${year}` : ''}</p>
                <h2 className="wl-detail-title">{movie.title}</h2>
                {rating > 0 && <RatingStars rating={rating} size={15} />}
              </div>
            </div>
          </div>

          <div className="wl-detail-body">

            <dl className="wl-detail-meta">
              {year && <div><dt>Year</dt><dd>{year}</dd></div>}
              {isSeries ? (
                <div><dt>Seasons</dt><dd>{details?.seasons ?? movie.total_seasons ?? '—'}</dd></div>
              ) : (
                <div>
                  <dt>Runtime</dt>
                  <dd>{details?.runtime || movie.runtime ? formatRuntime(details?.runtime ?? movie.runtime ?? 0) : '—'}</dd>
                </div>
              )}
              {movie.genres.length > 0 && (
                <div className="wl-detail-meta-wide"><dt>Genres</dt><dd>{movie.genres.join(', ')}</dd></div>
              )}
              {movie.universe || movie.franchise ? (
                <div><dt>Universe</dt><dd>{movie.universe || movie.franchise}</dd></div>
              ) : null}
            </dl>

            {overview && <p className="wl-detail-overview">{overview}</p>}

            {isWatched && effectiveEntry && (
              <section className="wl-detail-log" aria-label="Your watch log">
                <h3 className="wl-detail-section-title">Your log</h3>
                <dl className="wl-detail-log-grid">
                  {watchedDate && (
                    <div><dt><CalendarDays size={13} aria-hidden="true" /> Watched</dt><dd>{watchedDate}</dd></div>
                  )}
                  {rating > 0 && (
                    <div><dt><Star size={13} aria-hidden="true" /> Rating</dt><dd>{rating.toFixed(1)} / 5</dd></div>
                  )}
                  {effectiveEntry.rewatch && (
                    <div><dt><RefreshCw size={13} aria-hidden="true" /> Rewatch</dt><dd>Yes</dd></div>
                  )}
                  {progress && progress.totalSeasons > 0 && (
                    <div><dt><Tv size={13} aria-hidden="true" /> Progress</dt><dd>{progress.watchedSeasons}/{progress.totalSeasons} seasons</dd></div>
                  )}
                </dl>
                {effectiveEntry.review && <p className="wl-detail-note">“{effectiveEntry.review}”</p>}
              </section>
            )}

            {isSeries && progress && progress.totalSeasons > 0 && (
              <div className="wl-detail-progress">
                <div className="wl-progress-track">
                  <div className="wl-progress-fill" style={{ width: `${progress.percentage}%` }} />
                </div>
                <span>{progress.percentage}% of seasons watched</span>
              </div>
            )}

            {isSeries && (
              <section className="wl-detail-episodes" aria-label="Episode tracking">
                <div className="wl-detail-episodes-head">
                  <h3 className="wl-detail-section-title">Episodes</h3>
                  {onSeriesProgress && seriesStatus !== 'dropped' && watchLogEntry && (
                    <button
                      type="button"
                      className="wl-link-btn"
                      onClick={() => onSeriesProgress(movie.id, { statusOverride: 'dropped' })}
                    >
                      Mark as dropped
                    </button>
                  )}
                  {onSeriesProgress && seriesStatus === 'dropped' && (
                    <button
                      type="button"
                      className="wl-link-btn"
                      onClick={() => onSeriesProgress(movie.id, { statusOverride: undefined })}
                    >
                      Undo dropped
                    </button>
                  )}
                </div>

                {seasons === null && <p className="wl-empty-inline">Loading episode data…</p>}
                {seasons?.length === 0 && (
                  <div className="wl-empty-inline">
                    <p>No episode data available for this series.</p>
                    <button type="button" className="wl-link-btn" onClick={() => setEpisodeRetryKey((key) => key + 1)}>
                      Try again
                    </button>
                  </div>
                )}

                {seasons?.map((season) => {
                  const watchedInSeason = season.episodes.filter((ep) => isEpisodeWatched(watchLogEntry, ep.season, ep.number)).length;
                  const pct = season.episodes.length ? Math.round((watchedInSeason / season.episodes.length) * 100) : 0;
                  const open = openSeasons.has(season.number);
                  return (
                    <div key={season.number} className="wl-season">
                      <button
                        type="button"
                        className="wl-season-head"
                        onClick={() => toggleSeasonOpen(season.number)}
                        aria-expanded={open}
                      >
                        <ChevronDown size={15} className={`wl-season-chevron ${open ? 'wl-season-chevron-open' : ''}`} aria-hidden="true" />
                        <span className="wl-season-name">
                          Season {season.number}{season.name && season.name !== `Season ${season.number}` ? ` — ${season.name}` : ''}
                        </span>
                        <span className="wl-season-count">{watchedInSeason}/{season.episodes.length}</span>
                        <span className="wl-progress-track wl-season-track">
                          <motion.span
                            className="wl-progress-fill"
                            initial={reducedMotion ? false : { width: 0 }}
                            animate={{ width: `${pct}%` }}
                            transition={{ duration: MOTION.duration.slow, ease: MOTION.ease }}
                          />
                        </span>
                      </button>

                      {open && (
                        <div className="wl-season-body">
                          {onSeriesProgress && (
                            <button
                              type="button"
                              className="wl-link-btn wl-season-mark"
                              onClick={() => markSeasonWatched(season)}
                            >
                              Mark season watched
                            </button>
                          )}
                          <ul className="wl-episode-list">
                            {season.episodes.map((ep) => {
                              const watched = isEpisodeWatched(watchLogEntry, ep.season, ep.number);
                              const epLog = watchLogEntry?.episodes?.[`${ep.season}:${ep.number}`];
                              return (
                                <li key={ep.number} className="wl-episode-row">
                                  <motion.button
                                    type="button"
                                    className={`wl-episode-check ${watched ? 'wl-episode-check-on' : ''}`}
                                    aria-pressed={watched}
                                    aria-label={`${watched ? 'Mark unwatched' : 'Mark watched'}: S${ep.season} E${ep.number}`}
                                    onClick={() => toggleEpisode(ep.season, ep.number, !watched)}
                                    disabled={!onSeriesProgress}
                                    whileTap={reducedMotion ? undefined : { scale: 0.85 }}
                                    transition={{ type: 'spring', ...MOTION.spring }}
                                  >
                                    {watched && (
                                      <motion.span
                                        initial={reducedMotion ? false : { scale: 0.4, opacity: 0 }}
                                        animate={{ scale: 1, opacity: 1 }}
                                        transition={{ type: 'spring', ...MOTION.spring }}
                                        style={{ display: 'inline-flex' }}
                                      >
                                        <Check size={12} strokeWidth={3} />
                                      </motion.span>
                                    )}
                                  </motion.button>
                                  <span className="wl-episode-num">E{ep.number}</span>
                                  <span className="wl-episode-title">
                                    {ep.title}
                                    {ep.airDate && (
                                      <small>{new Date(`${ep.airDate}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</small>
                                    )}
                                  </span>
                                  {epLog?.rating ? <span className="wl-episode-rating">★ {epLog.rating}</span> : null}
                                  {onSeriesProgress && !watched && (
                                    <button
                                      type="button"
                                      className="wl-link-btn wl-episode-up-to"
                                      onClick={() => markAllUpTo(ep.season, ep.number)}
                                    >
                                      Up to here
                                    </button>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>
            )}

            <div className="wl-detail-actions">
              <Button variant="primary" onClick={() => { onLogWatch(movie); }}>
                <Check size={15} aria-hidden="true" /> {isWatched ? 'Edit watch log' : 'Log a watch'}
              </Button>
              {trailer && (
                <Button
                  variant="secondary"
                  onClick={() => window.open(`https://www.youtube.com/watch?v=${trailer.key}`, '_blank', 'noopener,noreferrer')}
                  title={trailer.name ? `Trailer: ${trailer.name}` : 'Watch trailer'}
                >
                  <Play size={14} aria-hidden="true" /> Trailer
                </Button>
              )}
              <Button variant="secondary" onClick={() => onEdit(movie)}>
                <Pencil size={14} aria-hidden="true" /> Edit title
              </Button>
              <Button
                variant="secondary"
                onClick={() => onToggleWatchlist(movie)}
                aria-pressed={Boolean(inWatchlist)}
              >
                {inWatchlist ? 'Remove from watchlist' : 'Add to watchlist'}
              </Button>
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} aria-hidden="true" /> Delete
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={confirmDelete}
        title={`Delete “${movie.title}”?`}
        message="It will move to Recently Deleted in Settings, where you can restore it."
        confirmLabel="Delete"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          onDelete(movie);
        }}
      />
    </>
  );
}

function FilmGlyph() {
  return (
    <span className="wl-detail-poster-fallback" aria-hidden="true">
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" />
      </svg>
    </span>
  );
}

function formatRuntime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ') || '< 1m';
}
