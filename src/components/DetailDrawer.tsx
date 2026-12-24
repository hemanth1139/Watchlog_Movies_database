import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { motion } from 'motion/react';
import { CalendarDays, Check, Pencil, Star, Trash2, User, X } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogEntry } from '../types/watchLog';
import {
  cacheMovieMetadata,
  extractSeasonEpisodeCounts,
  getMediaCredits,
  getPosterUrl,
  getVerifiedMovieDetails,
  type TMDBCastMember,
} from '../lib/tmdb';
import { extractPosterColors, type PosterPalette } from '../lib/posterColors';
import { getSeriesProgress } from '../lib/seriesProgress';
import { resolveWatchEntry } from '../lib/stats';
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
  onDelete,
  onToggleWatchlist,
  onSeriesProgress,
  onUpdateNotes,
  onMovieUpdated,
}: DetailDrawerProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [details, setDetails] = useState<{ runtime?: number; seasons?: number; overview?: string; backdrop_path?: string } | null>(null);
  const [cast, setCast] = useState<TMDBCastMember[]>([]);
  const [posterColors, setPosterColors] = useState<PosterPalette | null>(null);
  const [draftReview, setDraftReview] = useState(watchLogEntry?.review ?? '');
  const [notesSaved, setNotesSaved] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const onMovieUpdatedRef = useRef(onMovieUpdated);
  const notesTimer = useRef<number | null>(null);

  useEffect(() => {
    onMovieUpdatedRef.current = onMovieUpdated;
  });

  useEffect(() => () => {
    if (notesTimer.current !== null) window.clearTimeout(notesTimer.current);
  }, []);

  useEffect(() => {
    setDetails(null);
    setCast([]);
    setPosterColors(null);
    setOverviewOpen(false);
    setBackdropFailed(false);
    setConfirmDelete(false);
    setNotesSaved(false);
    if (notesTimer.current !== null) {
      window.clearTimeout(notesTimer.current);
      notesTimer.current = null;
    }
    if (!movie) return;
    let cancelled = false;
    const posterUrl = getPosterUrl(movie.poster_path, 'w342');
    if (posterUrl) {
      void extractPosterColors(posterUrl)
        .then((palette) => {
          if (!cancelled) setPosterColors(palette);
        })
        .catch(() => undefined);
    }
    getVerifiedMovieDetails(movie).then((d) => {
      if (cancelled) return;
      const mediaId = d?.id ?? movie.tmdb_id;
      const mediaType = movie.type === 'TV Series' ? 'tv' : 'movie';
      if (mediaId) {
        void getMediaCredits(mediaId, mediaType, 8)
          .then((members) => {
            if (!cancelled) setCast(members);
          })
          .catch(() => undefined);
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
        onMovieUpdatedRef.current?.(updated);
      }
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [movie]);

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
    if (notesTimer.current !== null) window.clearTimeout(notesTimer.current);
    notesTimer.current = window.setTimeout(() => {
      notesTimer.current = null;
      setNotesSaved(false);
    }, 2000);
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
            {(!isWatched || inWatchlist) && (
              <Button
                variant="secondary"
                onClick={() => onToggleWatchlist(movie)}
                aria-pressed={Boolean(inWatchlist)}
              >
                {inWatchlist ? 'Remove from watchlist' : 'Add to watchlist'}
              </Button>
            )}
            <Button
              variant="secondary"
              className="wl-detail-delete-btn"
              onClick={() => setConfirmDelete(true)}
              aria-label={`Delete ${movie.title}`}
            >
              <Trash2 size={15} aria-hidden="true" /> Delete
            </Button>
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
