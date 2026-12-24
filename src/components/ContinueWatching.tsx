import { useEffect, useState } from 'react';
import { Check, Play } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import {
  getSeriesSeasons,
  hasNewEpisode,
  nextUpEpisode,
  type NextUp,
  type SeasonInfo,
} from '../lib/episodes';
import { getPosterUrl } from '../lib/tmdb';
import { motion } from 'motion/react';
import { usePrefersReducedMotion } from './motion-primitives';

interface SeriesProgress {
  seasons: SeasonInfo[] | null;
  nextUp: NextUp | null;
  hasNew: boolean;
}

interface ContinueWatchingProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  heading?: string;
  onMovieOpen: (movie: Movie) => void;
  onEpisodeWatched: (movie: Movie, season: number, episode: number) => void;
}

export default function ContinueWatching({ movies, watchLog, heading, onMovieOpen, onEpisodeWatched }: ContinueWatchingProps) {
  const [progress, setProgress] = useState<Record<string, SeriesProgress>>({});
  const [pending, setPending] = useState<string | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    let cancelled = false;
    for (const movie of movies.slice(0, 6)) {
      void getSeriesSeasons(movie).then((seasons) => {
        if (cancelled) return;
        const entry = watchLog[movie.id];
        setProgress((prev) => ({
          ...prev,
          [movie.id]: {
            seasons,
            nextUp: nextUpEpisode(entry, seasons),
            hasNew: hasNewEpisode(entry, seasons),
          },
        }));
      });
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movies]);

  const items = movies
    .map((movie) => ({ movie, info: progress[movie.id] }))
    .filter((item): item is { movie: Movie; info: SeriesProgress } => Boolean(item.info?.nextUp));

  if (!items.length) return null;

  const row = (
    <div className="wl-continue-row" role="list" aria-label="Continue watching">
      {items.map(({ movie, info }) => {
        const next = info.nextUp!;
        const backdrop = movie.backdrop_path ? getPosterUrl(movie.backdrop_path, 'w780') : undefined;
        const poster = getPosterUrl(movie.poster_path, 'w154');
        const key = `${movie.id}:${next.season}:${next.episode}`;
        return (
          <article key={movie.id} className="wl-next-card" role="listitem">
            <button
              type="button"
              className="wl-next-backdrop"
              style={backdrop ? { backgroundImage: `url(${backdrop})` } : undefined}
              onClick={() => onMovieOpen(movie)}
              aria-label={`Open ${movie.title}`}
            >
              {!backdrop && poster && <img src={poster} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
            </button>
            <div className="wl-next-body">
              <span className="wl-next-kicker">
                Next up · S{next.season} E{next.episode}
                {info.hasNew && <span className="wl-next-new"> New</span>}
              </span>
              <strong className="wl-next-title">{movie.title}</strong>
              <span className="wl-next-ep">{next.title}</span>
              <div className="wl-next-actions">
                <motion.button
                  type="button"
                  className="wl-btn wl-btn-primary wl-btn-sm"
                  disabled={pending === key}
                  onClick={() => {
                    setPending(key);
                    onEpisodeWatched(movie, next.season, next.episode);
                    window.setTimeout(() => setPending((p) => (p === key ? null : p)), 600);
                  }}
                  whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                >
                  <Check size={13} aria-hidden="true" /> Watched
                </motion.button>
                <button type="button" className="wl-btn wl-btn-ghost wl-btn-sm" onClick={() => onMovieOpen(movie)}>
                  <Play size={13} aria-hidden="true" /> Details
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );

  if (!heading) return row;

  return (
    <section className="wl-home-section" aria-labelledby="continue-heading">
      <div className="wl-home-section-head">
        <h2 id="continue-heading" className="wl-home-section-title">{heading}</h2>
      </div>
      {row}
    </section>
  );
}
