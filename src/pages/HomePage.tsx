import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import { ArrowRight, Clapperboard, Flame, Sparkles, Star, Tv, X } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import {
  averageRating,
  currentStreakDays,
  getLoggedMovies,
  episodesWatchedCount,
  watchedThisMonth,
} from '../lib/stats';
import { selectSessionHero } from '../lib/heroSpotlight';
import { getSeriesProgress } from '../lib/seriesProgress';
import { cacheMovieMetadata, getPosterUrl, getVerifiedMovieDetails } from '../lib/tmdb';
import { navigate } from '../lib/router';
import PosterGrid from '../components/PosterGrid';
import ContinueWatching from '../components/ContinueWatching';
import { Button, EmptyState, RatingStars, StatCard } from '../components/ui';
import { AnimatedNumber, FadeUp, MOTION, usePrefersReducedMotion } from '../components/motion-primitives';
import { hasEnoughWrappedData } from '../lib/wrapped';

interface HomePageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  loading: boolean;
  onMovieOpen: (movie: Movie) => void;
  onLogWatch: (movie?: Movie | null) => void;
  onEpisodeWatched?: (movie: Movie, season: number, episode: number) => void;
}

export default function HomePage({ movies, watchLog, watchlist, loading, onMovieOpen, onLogWatch, onEpisodeWatched }: HomePageProps) {
  const logged = useMemo(() => getLoggedMovies(movies, watchLog, watchlist), [movies, watchLog, watchlist]);
  const recent = logged.slice(0, 12);
  const hero = useMemo(() => selectSessionHero(logged), [logged]);
  const isLatestHero = Boolean(hero && logged[0] && hero.movie.id === logged[0].movie.id);
  const [resolvedBackdrop, setResolvedBackdrop] = useState<{ id: string; path: string } | null>(null);

  // Wrapped banner: available Dec 31 – Jan 31 for the wrapped year.
  const now = new Date();
  const wrappedYear = now.getMonth() === 11 ? now.getFullYear()
    : now.getMonth() === 0 ? now.getFullYear() - 1
    : null;
  const wrappedUnlocked = wrappedYear !== null
    && ((now.getMonth() === 11 && now.getDate() === 31) || now.getMonth() === 0);
  const wrappedReady = wrappedUnlocked && hasEnoughWrappedData(wrappedYear, { movies, watchLog });
  const [wrappedDismissed, setWrappedDismissed] = useState(() =>
    wrappedYear !== null && localStorage.getItem(`watchlog.wrapped-dismissed.${wrappedYear}`) === '1');

  useEffect(() => {
    const movie = hero?.movie;
    if (!movie || movie.backdrop_path) return;
    let cancelled = false;
    void getVerifiedMovieDetails(movie).then((details) => {
      if (cancelled || !details?.backdrop_path) return;
      cacheMovieMetadata({ ...movie, backdrop_path: details.backdrop_path });
      setResolvedBackdrop({ id: movie.id, path: details.backdrop_path });
    });
    return () => { cancelled = true; };
  }, [hero]);
  const inProgress = useMemo(
    () => movies
      .filter((m) => m.type === 'TV Series' && getSeriesProgress(m, watchLog[m.id]).status === 'in-progress')
      .slice(0, 6),
    [movies, watchLog]
  );
  const continueWatching = useMemo(
    () => movies
      .filter((m) => m.type === 'TV Series' && watchLog[m.id]
        && (getSeriesProgress(m, watchLog[m.id]).status === 'in-progress'
          || episodesWatchedCount(m, watchLog[m.id]) > 0)),
    [movies, watchLog]
  );
  const avg = averageRating(logged);
  const streak = currentStreakDays(logged);

  const backdropPath = hero?.movie.backdrop_path
    ?? (hero && resolvedBackdrop?.id === hero.movie.id ? resolvedBackdrop.path : undefined);
  const heroPoster = hero ? getPosterUrl(hero.movie.poster_path, 'w342') : undefined;
  const heroBackdrop = backdropPath
    ? getPosterUrl(backdropPath, 'original')
    : hero?.movie.poster_path
      ? getPosterUrl(hero.movie.poster_path, 'w780')
      : undefined;
  const usingPosterBackdrop = Boolean(!backdropPath && heroBackdrop);
  const reducedMotion = usePrefersReducedMotion();
  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: heroRef, offset: ['start start', 'end start'] });
  const backdropY = useTransform(scrollYProgress, [0, 1], ['0%', '14%']);

  const reveal = (delay: number) => reducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 14 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: MOTION.duration.base, delay, ease: MOTION.ease },
      };

  return (
    <div className="wl-page wl-home">
      {/* Hero */}
      <motion.section ref={heroRef} className="wl-hero" {...reveal(0)}>
        {heroBackdrop && (
          <motion.div
            className={`wl-hero-backdrop ${usingPosterBackdrop ? 'wl-hero-backdrop-fallback' : ''}`}
            style={{ backgroundImage: `url(${heroBackdrop})`, y: reducedMotion ? 0 : backdropY }}
            aria-hidden="true"
          />
        )}
        <div className="wl-hero-scrim" aria-hidden="true" />
        <div className="wl-hero-content">
          {hero ? (
            <>
              <motion.p className="wl-hero-kicker" {...reveal(0.08)}>
                {isLatestHero ? 'Latest entry' : 'From your diary'}
              </motion.p>
              <motion.h1 className="wl-hero-title" {...reveal(0.14)}>{hero.movie.title}</motion.h1>
              <motion.div className="wl-hero-meta" {...reveal(0.2)}>
                <RatingStars rating={hero.entry.rating} size={14} />
                <span className="wl-hero-date">
                  {new Date(`${hero.entry.watchedDate.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}
                </span>
              </motion.div>
              <motion.div className="wl-hero-actions" {...reveal(0.26)}>
                <Button variant="primary" size="lg" onClick={() => onLogWatch(hero.movie)}>
                  <Clapperboard size={16} aria-hidden="true" /> Log a watch
                </Button>
                <Button variant="secondary" size="lg" onClick={() => onMovieOpen(hero.movie)}>
                  View details <ArrowRight size={15} aria-hidden="true" />
                </Button>
              </motion.div>
            </>
          ) : (
            <>
              <motion.p className="wl-hero-kicker" {...reveal(0.08)}>Your personal watch diary</motion.p>
              <motion.h1 className="wl-hero-title" {...reveal(0.14)}>Every film &amp; series, one journal.</motion.h1>
              <motion.p className="wl-hero-sub" {...reveal(0.2)}>Log what you watch, rate it, and watch your year unfold.</motion.p>
              <motion.div className="wl-hero-actions" {...reveal(0.26)}>
                <Button variant="primary" size="lg" onClick={() => onLogWatch(null)}>
                  <Clapperboard size={16} aria-hidden="true" /> Log your first watch
                </Button>
              </motion.div>
            </>
          )}
        </div>
        {heroPoster && (
          <div className="wl-hero-poster" aria-hidden="true">
            <img src={heroPoster} alt="" />
          </div>
        )}
      </motion.section>

      {/* Wrapped banner */}
      {wrappedReady && !wrappedDismissed && wrappedYear !== null && (
        <div className="wl-wrapped-banner">
          <span className="wl-wrapped-banner-icon" aria-hidden="true"><Sparkles size={18} /></span>
          <span className="wl-wrapped-banner-text">
            <strong>Your {wrappedYear} Wrapped is ready</strong>
            <small>Relive your year — titles, genres, binge days and more.</small>
          </span>
          <Button variant="primary" size="sm" onClick={() => navigate(`/wrapped/${wrappedYear}`)}>
            Open Wrapped
          </Button>
          <button
            type="button"
            className="wl-icon-btn wl-wrapped-banner-close"
            aria-label="Dismiss Wrapped banner"
            onClick={() => {
              setWrappedDismissed(true);
              localStorage.setItem(`watchlog.wrapped-dismissed.${wrappedYear}`, '1');
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Stats */}
      <FadeUp className="wl-stat-grid" aria-label="Library overview">
        <StatCard icon={<Clapperboard size={18} />} label="Titles logged" value={<AnimatedNumber value={logged.length} />} />
        <StatCard icon={<Star size={18} />} label="Watched this month" value={<AnimatedNumber value={watchedThisMonth(logged)} />} />
        <StatCard
          icon={<Flame size={18} />}
          label="Average rating"
          value={avg === null ? '—' : <><AnimatedNumber value={avg} decimals={1} /> / 5</>}
        />
        <StatCard icon={<Tv size={18} />} label="Day streak" value={<AnimatedNumber value={streak} />} hint={streak === 1 ? 'day' : 'days'} />
      </FadeUp>

      {/* Continue watching */}
      {onEpisodeWatched && continueWatching.length > 0 && (
        <section className="wl-home-section" aria-labelledby="continue-heading">
          <div className="wl-section-heading">
            <h2 id="continue-heading">Continue watching</h2>
          </div>
          <ContinueWatching
            movies={continueWatching}
            watchLog={watchLog}
            onMovieOpen={onMovieOpen}
            onEpisodeWatched={onEpisodeWatched}
          />
        </section>
      )}

      {/* Recently watched */}
      <section className="wl-home-section" aria-labelledby="recent-heading">
        <div className="wl-section-heading">
          <h2 id="recent-heading">Recently watched</h2>
          <button type="button" className="wl-link-btn" onClick={() => navigate('/logbook')}>
            View logbook <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
        {loading ? (
          <PosterGrid movies={[]} view="grid" loading rail />
        ) : recent.length === 0 ? (
          <EmptyState
            icon={<Clapperboard size={36} />}
            title="Nothing logged yet"
            message="Your recently watched titles will appear here."
            actionLabel="Log a watch"
            onAction={() => onLogWatch(null)}
          />
        ) : (
          <PosterGrid
            movies={recent.map(({ movie }) => movie)}
            view="grid"
            rail
            watchLog={watchLog}
            watchlist={watchlist}
            onMovieOpen={onMovieOpen}
          />
        )}
      </section>

      {/* Series in progress */}
      {inProgress.length > 0 && (
        <section className="wl-home-section" aria-labelledby="progress-heading">
          <div className="wl-section-heading">
            <h2 id="progress-heading">Series in progress</h2>
            <button type="button" className="wl-link-btn" onClick={() => navigate('/series')}>
              All series <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="wl-progress-cards">
            {inProgress.map((movie) => {
              const progress = getSeriesProgress(movie, watchLog[movie.id]);
              const poster = getPosterUrl(movie.poster_path, 'w154');
              return (
                <button key={movie.id} type="button" className="wl-progress-card" onClick={() => onMovieOpen(movie)}>
                  <span className="wl-progress-poster">
                    {poster ? <img src={poster} alt="" loading="lazy" /> : <Tv size={18} aria-hidden="true" />}
                  </span>
                  <span className="wl-progress-info">
                    <strong>{movie.title}</strong>
                    <span>{progress.watchedSeasons} of {progress.totalSeasons} seasons</span>
                    <span className="wl-progress-track">
                      <motion.span
                        className="wl-progress-fill"
                        initial={reducedMotion ? false : { width: 0 }}
                        whileInView={{ width: `${progress.percentage}%` }}
                        viewport={{ once: true }}
                        transition={{ duration: MOTION.duration.slow, ease: MOTION.ease }}
                      />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
