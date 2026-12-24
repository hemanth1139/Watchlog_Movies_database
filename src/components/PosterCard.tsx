import { memo, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Film, Star } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { Movie } from '../types/movie';
import type { WatchLogEntry } from '../types/watchLog';
import { getPosterUrl } from '../lib/tmdb';
import { getSeriesSeasons, hasNewEpisode } from '../lib/episodes';
import { resolveWatchEntry } from '../lib/stats';
import { MOTION, usePrefersReducedMotion } from './motion-primitives';

interface PosterCardProps {
  movie: Movie;
  variant?: 'grid' | 'list';
  style?: CSSProperties;
  watchLogEntry?: WatchLogEntry;
  inWatchlist?: boolean;
  onOpen?: (movie: Movie) => void;
  onRate?: (movie: Movie) => void;
}

const PosterCard = function PosterCard({
  movie,
  variant = 'grid',
  style,
  onOpen,
  onRate,
  watchLogEntry,
  inWatchlist,
}: PosterCardProps) {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const canHover = typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const hasPosterPath = Boolean(movie.poster_path);
  const imagePath = movie.poster_path || movie.backdrop_path;
  const posterUrl = getPosterUrl(imagePath, hasPosterPath ? 'w342' : 'w780');
  const srcSet = imagePath
    ? [92, 154, 185, 342, 500].map((w) => `${getPosterUrl(imagePath, `w${w}` as 'w92')} ${w}w`).join(', ')
    : undefined;
  const sizes = variant === 'list'
    ? '44px'
    : '(max-width: 480px) 45vw, (max-width: 768px) 30vw, (max-width: 1100px) 18vw, (max-width: 1400px) 14vw, 11vw';

  const effectiveEntry = resolveWatchEntry(movie, watchLogEntry, Boolean(inWatchlist));
  const rating = effectiveEntry?.rating ?? watchLogEntry?.rating ?? 0;
  const isWatched = Boolean(effectiveEntry);
  const [hasNewEpisodeBadge, setHasNewEpisodeBadge] = useState(false);

  useEffect(() => {
    if (movie.type !== 'TV Series' || !isWatched) {
      setHasNewEpisodeBadge(false);
      return;
    }
    let cancelled = false;
    void getSeriesSeasons(movie).then((seasons) => {
      if (!cancelled) setHasNewEpisodeBadge(hasNewEpisode(watchLogEntry, seasons));
    });
    return () => { cancelled = true; };
  }, [movie, isWatched, watchLogEntry]);
  const year = movie.release_year ?? movie.release_date?.slice(0, 4);

  const poster = posterUrl && !imageFailed ? (
    <motion.img
      src={posterUrl}
      srcSet={srcSet}
      sizes={sizes}
      alt={`${movie.title} poster`}
      loading="lazy"
      decoding="async"
      onLoad={() => setImageLoaded(true)}
      onError={() => setImageFailed(true)}
      className="wl-poster-img"
      initial={reducedMotion ? false : { opacity: 0, scale: 1.05 }}
      animate={imageLoaded ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 1.05 }}
      transition={{ duration: 0.4, ease: MOTION.ease }}
    />
  ) : (
    <div className="wl-poster-fallback">
      <Film aria-hidden="true" />
      <span>{movie.title}</span>
      {year && <small>{year}</small>}
    </div>
  );

  const badges = (inWatchlist && !isWatched) || hasNewEpisodeBadge ? (
    <div className="wl-poster-badges">
      {inWatchlist && !isWatched && (
        <span className="wl-badge wl-badge-watchlist" title="In watchlist">Watchlist</span>
      )}
      {hasNewEpisodeBadge && (
        <span className="wl-badge wl-badge-new" title="New episode aired">New ep</span>
      )}
    </div>
  ) : null;

  if (variant === 'list') {
    return (
      <motion.button
        type="button"
        style={style}
        className="wl-list-row"
        onClick={() => onOpen?.(movie)}
        whileHover={reducedMotion ? undefined : { x: 3 }}
        whileTap={reducedMotion ? undefined : { scale: 0.99 }}
        transition={{ duration: MOTION.duration.fast, ease: MOTION.ease }}
      >
        <span className="wl-list-thumb" style={{ borderRadius: '10px', borderColor: 'transparent' }}>
          {poster}
        </span>
        <span className="wl-list-main">
          <span className="wl-list-title-line">
            <strong className="wl-list-title">{movie.title}</strong>
            {year && <span className="wl-list-year">{year}</span>}
          </span>
          <span className="wl-list-meta">
            {movie.genres.slice(0, 3).join(' · ') || movie.type}
            {effectiveEntry?.watchedDate && (
              <span className="wl-list-date">
                Watched {new Date(`${effectiveEntry.watchedDate.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
            )}
          </span>
        </span>
        {rating > 0 ? (
          <span className="wl-list-rating" aria-label={`Rated ${rating.toFixed(1)} out of 5`}>
            <Star size={13} className="wl-badge-star" style={{ color: 'var(--rating)', fill: 'var(--rating)' }} aria-hidden="true" />
            <span style={{ color: 'var(--text)' }}>{rating.toFixed(1)}</span>
          </span>
        ) : isWatched && onRate ? (
          <button
            type="button"
            className="wl-poster-rate-btn is-list"
            onClick={(e) => {
              e.stopPropagation();
              onRate(movie);
            }}
            aria-label={`Rate ${movie.title}`}
          >
            <Star size={12} aria-hidden="true" /> Rate
          </button>
        ) : null}
      </motion.button>
    );
  }

  return (
    <motion.article
      style={style}
      className="wl-poster-card"
      onClick={() => onOpen?.(movie)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen?.(movie);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`Open ${movie.title}`}
      whileHover={reducedMotion || !canHover ? undefined : { y: -5, rotate: -1.5, scale: 1.015 }}
      whileTap={reducedMotion ? undefined : { scale: 0.97 }}
      transition={{ duration: MOTION.duration.fast, ease: MOTION.ease }}
    >
      <div
        className="wl-poster-frame"
        style={{ borderRadius: '14px', border: 'none' }}
      >
        {poster}
        {badges}
        <div className="wl-poster-hover">
          <strong>{movie.title}</strong>
          <span>{year ?? movie.type}{movie.genres[0] ? ` · ${movie.genres[0]}` : ''}</span>
        </div>
      </div>
      <div className="wl-poster-caption">
        <span className="wl-poster-title">{movie.title}</span>
        <div
          className="wl-poster-meta-row"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginTop: '2px' }}
        >
          {year ? <span className="wl-poster-year">{year}</span> : <span className="wl-poster-year">{movie.type === 'TV Series' ? 'Series' : 'Movie'}</span>}
          {rating > 0 ? (
            <span
              className="wl-poster-rating"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '12px', fontWeight: 600 }}
              aria-label={`Rated ${rating.toFixed(1)} out of 5`}
            >
              <Star size={12} className="wl-poster-rating-star" style={{ color: 'var(--rating)', fill: 'var(--rating)' }} aria-hidden="true" />
              <span style={{ color: 'var(--text)' }}>{rating.toFixed(1)}</span>
            </span>
          ) : isWatched && onRate ? (
            <button
              type="button"
              className="wl-poster-rate-btn"
              onClick={(e) => {
                e.stopPropagation();
                onRate(movie);
              }}
              aria-label={`Rate ${movie.title}`}
            >
              <Star size={11} aria-hidden="true" /> Rate
            </button>
          ) : null}
        </div>
      </div>
    </motion.article>
  );
};

export default memo(PosterCard);
