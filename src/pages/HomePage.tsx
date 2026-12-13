import { useMemo, useRef } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import { ArrowRight, Clapperboard, Flame, Star, Tv } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import {
  averageRating,
  buildHeatmap,
  currentStreakDays,
  getLoggedMovies,
  episodesWatchedCount,
  maxHeatmapCount,
  watchedThisMonth,
} from '../lib/stats';
import { getSeriesProgress } from '../lib/seriesProgress';
import { getPosterUrl } from '../lib/tmdb';
import { navigate } from '../lib/router';
import PosterGrid from '../components/PosterGrid';
import ContinueWatching from '../components/ContinueWatching';
import { Button, EmptyState, RatingStars, StatCard } from '../components/ui';
import { AnimatedNumber, FadeUp, MOTION, usePrefersReducedMotion } from '../components/motion-primitives';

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
  const logged = useMemo(() => getLoggedMovies(movies, watchLog), [movies, watchLog]);
  const recent = logged.slice(0, 12);
  const hero = logged[0] ?? null;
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
  const now = new Date();
  const yirYear = now.getMonth() === 11 ? now.getFullYear() : now.getMonth() === 0 ? now.getFullYear() - 1 : null;
  const heatmap = useMemo(() => buildHeatmap(logged, 26), [logged]);
  const heatMax = useMemo(() => maxHeatmapCount(heatmap), [heatmap]);
  const avg = averageRating(logged);
  const streak = currentStreakDays(logged);

  const heroBackdrop = hero?.movie.backdrop_path ? getPosterUrl(hero.movie.backdrop_path, 'original') : undefined;
  const heroPoster = hero ? getPosterUrl(hero.movie.poster_path, 'w342') : undefined;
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
            className="wl-hero-backdrop"
            style={{ backgroundImage: `url(${heroBackdrop})`, y: reducedMotion ? 0 : backdropY }}
            aria-hidden="true"
          />
        )}
        <div className="wl-hero-scrim" aria-hidden="true" />
        <div className="wl-hero-content">
          {hero ? (
            <>
              <motion.p className="wl-hero-kicker" {...reveal(0.08)}>Latest entry</motion.p>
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

      {/* Year in review entry (Dec/Jan) */}
      {yirYear !== null && (
        <button type="button" className="wl-yir-banner" onClick={() => navigate('/year-in-review')}>
          <span className="wl-yir-banner-icon" aria-hidden="true"><Clapperboard size={18} /></span>
          <span className="wl-yir-banner-text">
            <strong>Your {yirYear} Year in Review is ready</strong>
            <small>Relive your year — titles, hours, top genres and more.</small>
          </span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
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

      {/* Heatmap */}
      {logged.length > 0 && (
        <section className="wl-home-section" aria-labelledby="heatmap-heading">
          <div className="wl-section-heading">
            <h2 id="heatmap-heading">Activity</h2>
            <span className="wl-heatmap-legend">
              Less
              {[0, 1, 2, 3, 4].map((level) => (
                <span key={level} className="wl-heatmap-cell" data-level={level} aria-hidden="true" />
              ))}
              More
            </span>
          </div>
          <div className="wl-heatmap" role="img" aria-label={`Watch activity heatmap, last ${heatmap.length} days`}>
            {heatmap.map((day, index) => {
              const level = day.count === 0 ? 0 : day.count >= heatMax ? 4 : Math.min(3, Math.ceil((day.count / heatMax) * 3));
              const col = Math.floor(index / 7);
              const row = index % 7;
              const waveDelay = reducedMotion ? 0 : Math.min((col + row) * 0.014, 0.55);
              return (
                <motion.span
                  key={day.date}
                  className="wl-heatmap-cell"
                  data-level={level}
                  title={`${day.date}: ${day.count} watch${day.count === 1 ? '' : 'es'}`}
                  initial={reducedMotion ? false : { opacity: 0, scale: 0.5 }}
                  whileInView={{ opacity: 1, scale: 1 }}
                  viewport={{ once: true, margin: '-20px' }}
                  transition={{ duration: MOTION.duration.fast, delay: waveDelay, ease: MOTION.ease }}
                />
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
