import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { motion } from 'motion/react';
import { CalendarDays, Check, ChevronDown, Ellipsis, Pencil, Play, Star, Trash2, User, X } from 'lucide-react';
import type { Movie } from '../types/movie';
import { emptyWatchLogEntry, type WatchLogEntry } from '../types/watchLog';
import {
  cacheMovieMetadata,
  extractSeasonEpisodeCounts,
  getMediaCredits,
  getMediaTrailer,
  getPosterUrl,
  getVerifiedMovieDetails,
  type TMDBCastMember,
} from '../lib/tmdb';
import { extractPosterColors, type PosterPalette } from '../lib/posterColors';
import { getSeriesProgress } from '../lib/seriesProgress';
import { resolveWatchEntry } from '../lib/stats';
import {
  applyEpisodeChanges,
  getSeriesSeasons,
  isEpisodeWatched,
  nextUpEpisode,
  type SeasonInfo,
} from '../lib/episodes';
import { Modal, ConfirmDialog } from './overlays';
import { Button, RatingStars } from './ui';
import { MOTION, usePrefersReducedMotion } from './motion-primitives';
import '../pages/DetailDiaryStats.css';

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
  onUpdateNotes?: (movieId: string, review: string) => void;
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
  onUpdateNotes,
  onMovieUpdated,
}: DetailDrawerProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [details, setDetails] = useState<{ runtime?: number; seasons?: number; overview?: string; backdrop_path?: string } | null>(null);
  const [seasons, setSeasons] = useState<SeasonInfo[] | null>(null);
  const [trailer, setTrailer] = useState<{ key: string; name?: string } | null>(null);
  const [cast, setCast] = useState<TMDBCastMember[]>([]);
  const [posterColors, setPosterColors] = useState<PosterPalette | null>(null);
  const [draftReview, setDraftReview] = useState(watchLogEntry?.review ?? '');
  const [notesSaved, setNotesSaved] = useState(false);
  const [openSeason, setOpenSeason] = useState<number | null>(null);
  const [episodeRetryKey, setEpisodeRetryKey] = useState(0);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const seasonCountsKey = movie?.season_episode_counts?.join(',') ?? '';

  useEffect(() => {
    setDetails(null);
    setSeasons(null);
    setTrailer(null);
    setCast([]);
    setPosterColors(null);
    setOpenSeason(null);
    setOverviewOpen(false);
    setBackdropFailed(false);
    setActionsOpen(false);
    setConfirmDelete(false);
    setNotesSaved(false);
    if (!movie) return;
    let cancelled = false;
    const posterUrl = getPosterUrl(movie.poster_path, 'w342');
    if (posterUrl) {
      void extractPosterColors(posterUrl).then((palette) => {
        if (!cancelled) setPosterColors(palette);
      });
    }
    getVerifiedMovieDetails(movie).then((d) => {
      if (cancelled) return;
      const mediaId = d?.id ?? movie.tmdb_id;
      const mediaType = movie.type === 'TV Series' ? 'tv' : 'movie';
      if (mediaId) {
        void getMediaTrailer(mediaId, mediaType).then((result) => {
          if (!cancelled) setTrailer(result);
        });
        void getMediaCredits(mediaId, mediaType, 8).then((members) => {
          if (!cancelled) setCast(members);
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
        setOpenSeason(next?.season ?? data?.[0]?.number ?? null);
      });
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movie?.id, movie?.tmdb_id, movie?.total_seasons, seasonCountsKey, episodeRetryKey]);

  useEffect(() => {
    if (!actionsOpen) return;
    const onDown = (event: MouseEvent) => {
      if (actionsRef.current && !actionsRef.current.contains(event.target as Node)) setActionsOpen(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setActionsOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [actionsOpen]);

  useEffect(() => {
    setDraftReview(watchLogEntry?.review ?? '');
    setNotesSaved(false);
  }, [movie?.id, watchLogEntry?.review]);

  if (!movie) return null;

  const isSeries = movie.type === 'TV Series';
  const year = movie.release_year ?? movie.release_date?.slice(0, 4);
  const effectiveEntry = resolveWatchEntry(movie, watchLogEntry, Boolean(inWatchlist));
  const rating = effectiveEntry?.rating ?? watchLogEntry?.rating ?? 0;
  const isWatched = Boolean(effectiveEntry);
  const progress = isSeries ? getSeriesProgress(movie, watchLogEntry) : null;
  const progressWatched = progress?.watchedSeasons ?? 0;
  const progressTotal = progress?.totalSeasons ?? 0;
  const progressPct = progress?.percentage ?? 0;
  const dateLabel = isSeries && progressPct === 0 ? 'Started' : 'Watched';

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

  const toggleSeasonOpen = (n: number) => setOpenSeason((prev) => (prev === n ? null : n));

  const backdropPath = movie.backdrop_path ?? details?.backdrop_path;
  const poster = getPosterUrl(movie.poster_path, 'w342');
  const backdrop = backdropPath
    ? getPosterUrl(backdropPath, 'original')
    : movie.poster_path
      ? getPosterUrl(movie.poster_path, 'w780')
      : undefined;
  const usingPosterBackdrop = Boolean(!backdropPath && backdrop);
  const showBackdrop = Boolean(backdrop) && !backdropFailed;
  const overview = movie.overview || details?.overview;
  const canExpandOverview = (overview?.length ?? 0) > 180;
  const watchedDate = effectiveEntry?.watchedDate
    ? new Date(`${effectiveEntry.watchedDate.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
    : null;

  const seasonTotal = details?.seasons ?? movie.total_seasons;
  const runtimeMinutes = isSeries ? undefined : (details?.runtime || movie.runtime);
  const metaChips = [
    year ? String(year) : null,
    isSeries
      ? (seasonTotal ? `${seasonTotal} season${seasonTotal === 1 ? '' : 's'}` : null)
      : (runtimeMinutes ? formatRuntime(runtimeMinutes) : null),
    ...movie.genres,
    movie.universe || movie.franchise || null,
  ].filter((chip): chip is string => Boolean(chip));

  const adaptiveStyle = posterColors
    ? ({
        '--detail-accent': posterColors.primary,
        '--detail-accent-2': posterColors.secondary,
      } as CSSProperties)
    : undefined;

  const savedReview = effectiveEntry?.review ?? watchLogEntry?.review ?? '';
  const canEditNotes = Boolean(onUpdateNotes || onSeriesProgress);
  const notesDirty = draftReview !== savedReview;

  const handleSaveNotes = () => {
    if (!movie || !canEditNotes) return;
    if (onUpdateNotes) {
      onUpdateNotes(movie.id, draftReview);
    } else if (onSeriesProgress) {
      onSeriesProgress(movie.id, { review: draftReview });
    }
    setNotesSaved(true);
    window.setTimeout(() => setNotesSaved(false), 2000);
  };

  return (
    <>
      <Modal isOpen onClose={onClose} className="wl-modal-detail" ariaLabelledBy="wl-detail-title">
        <div className="wl-detail wl-detail-adaptive" style={adaptiveStyle}>
          <div className="wl-detail-banner">
            <span className="wl-detail-handle" aria-hidden="true" />
            <button type="button" className="wl-detail-close" onClick={onClose} aria-label="Close details">
              <X size={18} />
            </button>

            {showBackdrop && backdrop && (
              <img
                className={`wl-detail-backdrop ${usingPosterBackdrop ? 'wl-detail-backdrop-fallback' : ''}`}
                src={backdrop}
                alt=""
                loading="lazy"
                onError={() => setBackdropFailed(true)}
              />
            )}
            <div className="wl-detail-scrim" aria-hidden="true" />

            <div className="wl-detail-hero">
              <div className="wl-detail-heading">
                <p className="wl-detail-kicker">{isSeries ? 'Series' : 'Movie'}{year ? ` · ${year}` : ''}</p>
                <h2 className="wl-detail-title" id="wl-detail-title">{movie.title}</h2>
              </div>
            </div>
          </div>

          <span className="wl-detail-poster">
            {poster ? <img src={poster} alt={`${movie.title} poster`} /> : <FilmGlyph />}
          </span>

          <div className="wl-detail-scroll">
            <div className={`wl-detail-cols${isWatched ? '' : ' wl-detail-cols-solo'}`}>
              <div className="wl-detail-main">
                {metaChips.length > 0 && (
                  <div className="wl-detail-chips" aria-label="Title details">
                    {metaChips.map((chip) => <span key={chip} className="wl-detail-chip">{chip}</span>)}
                  </div>
                )}

                {isSeries && progress && progressTotal > 0 && (
                  <div className="wl-detail-progress" aria-label="Series progress">
                    <span className="wl-detail-progress-label">{progressWatched}/{progressTotal} seasons · {progressPct}%</span>
                    <span className="wl-progress-track">
                      <span className="wl-progress-fill" style={{ width: `${progressPct}%` }} />
                    </span>
                  </div>
                )}

                {overview && (
                  <div className="wl-detail-overview-wrap">
                    <p className={`wl-detail-overview ${overviewOpen ? '' : 'wl-detail-overview-clamped'}`}>{overview}</p>
                    {canExpandOverview && (
                      <button type="button" className="wl-link-btn wl-detail-overview-toggle" onClick={() => setOverviewOpen((v) => !v)}>
                        {overviewOpen ? 'Show less' : 'Read more'}
                      </button>
                    )}
                  </div>
                )}

                {cast.length > 0 && (
                  <motion.section
                    className="wl-detail-cast"
                    aria-label="Top cast"
                    initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: MOTION.duration.base, ease: MOTION.ease }}
                  >
                    <h3 className="wl-detail-section-title">Top cast</h3>
                    <div className="wl-detail-cast-strip">
                      {cast.map((member) => {
                        const profile = getPosterUrl(member.profile_path, 'w185');
                        return (
                          <div key={member.id} className="wl-detail-cast-card">
                            <span className="wl-detail-cast-photo">
                              {profile ? (
                                <img src={profile} alt={member.name} loading="lazy" />
                              ) : (
                                <User size={22} aria-hidden="true" />
                              )}
                            </span>
                            <span className="wl-detail-cast-name">{member.name}</span>
                            {member.character && (
                              <span className="wl-detail-cast-role" title={member.character}>
                                {member.character}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </motion.section>
                )}

                {isSeries && (
              <section className="wl-detail-episodes" aria-label="Episode tracking">
                <div className="wl-detail-episodes-head">
                  <h3 className="wl-detail-section-title">Episodes</h3>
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
                  const open = openSeason === season.number;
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
                      {onSeriesProgress && (
                        <button
                          type="button"
                          className="wl-btn wl-btn-secondary wl-btn-sm wl-season-mark-hover"
                          onClick={() => markSeasonWatched(season)}
                        >
                          Mark season watched
                        </button>
                      )}

                      {open && (
                        <motion.div
                          className="wl-season-body"
                          initial={reducedMotion ? false : { opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: MOTION.duration.fast, ease: MOTION.ease }}
                        >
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
                        </motion.div>
                      )}
                    </div>
                  );
                })}
              </section>
                )}
              </div>

              {isWatched && effectiveEntry && (
                <aside className="wl-detail-log" aria-label="Your watch log">
                  <h3 className="wl-detail-section-title">Your log</h3>
                  {watchedDate && (
                    <div className="wl-detail-log-row">
                      <span className="wl-detail-log-item">
                        <CalendarDays size={13} aria-hidden="true" /> {dateLabel}: {watchedDate}
                      </span>
                    </div>
                  )}
                  <div className="wl-detail-log-rating-row">
                    <button
                      type="button"
                      className="wl-detail-log-rating"
                      onClick={() => onLogWatch(movie)}
                      aria-label={rating > 0 ? 'Edit rating' : 'Rate this'}
                    >
                      {rating > 0 ? (
                        <RatingStars rating={rating} size={13} />
                      ) : (
                        <span className="wl-detail-rate-empty">
                          {[1, 2, 3, 4, 5].map((star) => <Star key={star} size={13} aria-hidden="true" />)}
                          <span>Rate this</span>
                        </span>
                      )}
                    </button>
                  </div>
                  <div className="wl-detail-notes-wrap">
                    <div className="wl-detail-notes-head">
                      <label htmlFor="wl-detail-notes" className="wl-detail-notes-label">Personal notes</label>
                      {notesSaved && (
                        <span className="wl-detail-notes-saved">
                          <Check size={12} aria-hidden="true" /> Saved
                        </span>
                      )}
                    </div>
                    <textarea
                      id="wl-detail-notes"
                      className="wl-detail-notes-input"
                      placeholder="Write a quick thought or review…"
                      value={draftReview}
                      onChange={(e) => setDraftReview(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && notesDirty) {
                          e.preventDefault();
                          handleSaveNotes();
                        }
                      }}
                      readOnly={!canEditNotes}
                    />
                    {canEditNotes && notesDirty && (
                      <div className="wl-detail-notes-actions">
                        <Button variant="secondary" size="sm" onClick={() => setDraftReview(savedReview)}>
                          Reset
                        </Button>
                        <Button variant="primary" size="sm" onClick={handleSaveNotes}>
                          Save note
                        </Button>
                      </div>
                    )}
                  </div>
                </aside>
              )}
            </div>
          </div>

          <div className="wl-detail-footer">
            <Button variant="primary" onClick={() => { onLogWatch(movie); }}>
              <Pencil size={15} aria-hidden="true" /> {isWatched ? 'Edit watch log' : 'Log a watch'}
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
            {(!isWatched || inWatchlist) && (
              <Button
                variant="secondary"
                onClick={() => onToggleWatchlist(movie)}
                aria-pressed={Boolean(inWatchlist)}
              >
                {inWatchlist ? 'Remove from watchlist' : 'Add to watchlist'}
              </Button>
            )}
            <div className="wl-detail-menu-wrap" ref={actionsRef}>
              <Button
                variant="secondary"
                className="wl-detail-menu-btn"
                onClick={() => setActionsOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={actionsOpen}
                aria-label="More actions"
              >
                <Ellipsis size={16} aria-hidden="true" />
              </Button>
              {actionsOpen && (
                <div className="wl-detail-menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => { setActionsOpen(false); onEdit(movie); }}>
                    <Pencil size={14} aria-hidden="true" /> Edit title
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="wl-detail-menu-danger"
                    onClick={() => { setActionsOpen(false); setConfirmDelete(true); }}
                  >
                    <Trash2 size={14} aria-hidden="true" /> Delete
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={confirmDelete}
        title={`Delete “${movie.title}”?`}
        message="This can't be undone."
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
