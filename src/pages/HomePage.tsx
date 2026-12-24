import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  CalendarHeart,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  Dice5,
  Film,
  Flame,
  RefreshCw,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import {
  averageRating,
  currentStreakDays,
  episodesWatchedCount,
  getLoggedMovies,
  type LoggedMovie,
} from '../lib/stats';
import { getSeriesProgress } from '../lib/seriesProgress';
import { cacheMovieMetadata, getPosterUrl, getVerifiedMovieDetails } from '../lib/tmdb';
import { navigate } from '../lib/router';
import PosterCard from '../components/PosterCard';
import ContinueWatching from '../components/ContinueWatching';
import { Modal } from '../components/overlays';
import { Button, EmptyState, PosterSkeletonGrid, RatingStars } from '../components/ui';
import {
  AnimatedNumber,
  AnimatePresence,
  FadeUp,
  MOTION,
  StaggerItem,
  usePrefersReducedMotion,
} from '../components/motion-primitives';
import { hasEnoughWrappedData } from '../lib/wrapped';
import './HomeLibrary.css';

interface HomePageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  loading: boolean;
  onMovieOpen: (movie: Movie) => void;
  onLogWatch: (movie?: Movie | null) => void;
  onEpisodeWatched?: (movie: Movie, season: number, episode: number) => void;
}

const EPISODE_FALLBACK_MINUTES = 45;
const BANNER_INTERVAL_MS = 6000;

function computeHoursWatched(logged: LoggedMovie[]): number {
  let totalMinutes = 0;
  for (const { movie, entry } of logged) {
    if (movie.type === 'TV Series') {
      const eps = episodesWatchedCount(movie, entry);
      if (eps > 0) {
        const epLen = movie.runtime && movie.runtime > 0 ? movie.runtime : EPISODE_FALLBACK_MINUTES;
        totalMinutes += eps * epLen;
      } else if (movie.runtime && movie.runtime > 0) {
        totalMinutes += movie.runtime;
      }
    } else if (movie.runtime && movie.runtime > 0) {
      totalMinutes += movie.runtime;
    }
  }
  return Math.round(totalMinutes / 60);
}

export default function HomePage({
  movies,
  watchLog,
  watchlist,
  loading,
  onMovieOpen,
  onLogWatch,
  onEpisodeWatched,
}: HomePageProps) {
  const reducedMotion = usePrefersReducedMotion();
  const logged = useMemo(() => getLoggedMovies(movies, watchLog, watchlist), [movies, watchLog, watchlist]);
  const recent = useMemo(() => logged.slice(0, 12), [logged]);
  const bannerSlides = useMemo(() => recent.slice(0, 6), [recent]);

  const [slideIndex, setSlideIndex] = useState(0);
  const [bannerPaused, setBannerPaused] = useState(false);
  const [resolvedBackdrops, setResolvedBackdrops] = useState<Record<string, string>>({});

  // Keep slideIndex in bounds when recent watches change.
  const activeIndex = bannerSlides.length > 0 ? slideIndex % bannerSlides.length : 0;
  const activeSlide = bannerSlides[activeIndex] ?? null;

  // Auto-rotate banner every ~6s when not paused and reduced motion is off.
  useEffect(() => {
    if (bannerSlides.length <= 1 || bannerPaused || reducedMotion) return;
    const timer = window.setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % bannerSlides.length);
    }, BANNER_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [bannerSlides.length, bannerPaused, reducedMotion]);

  // Lazily resolve missing backdrop_path for the active slide.
  useEffect(() => {
    const movie = activeSlide?.movie;
    if (!movie || movie.backdrop_path || resolvedBackdrops[movie.id]) return;
    let cancelled = false;
    void getVerifiedMovieDetails(movie).then((details) => {
      if (cancelled || !details?.backdrop_path) return;
      cacheMovieMetadata({ ...movie, backdrop_path: details.backdrop_path });
      setResolvedBackdrops((prev) => ({ ...prev, [movie.id]: details.backdrop_path! }));
    });
    return () => { cancelled = true; };
  }, [activeSlide, resolvedBackdrops]);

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

  // Continue watching series.
  const continueWatching = useMemo(
    () => movies.filter(
      (m) => m.type === 'TV Series'
        && watchLog[m.id]
        && (getSeriesProgress(m, watchLog[m.id]).status === 'in-progress'
          || episodesWatchedCount(m, watchLog[m.id]) > 0),
    ),
    [movies, watchLog],
  );

  // "On this day" from previous years.
  const onThisDay = useMemo(() => {
    const today = new Date();
    const currentYear = today.getFullYear();
    const monthDay = `${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    return logged
      .filter(({ entry }) => {
        if (entry.unknownDate || !entry.watchedDate) return false;
        const iso = entry.watchedDate.slice(0, 10);
        const year = Number(iso.slice(0, 4));
        return Number.isFinite(year) && year < currentYear && iso.slice(5, 10) === monthDay;
      })
      .map(({ movie, entry }) => {
        const year = Number(entry.watchedDate.slice(0, 4));
        return { movie, entry, year, yearsAgo: currentYear - year };
      });
  }, [logged]);

  // Stats.
  const totalWatched = logged.length;
  const hoursWatched = useMemo(() => computeHoursWatched(logged), [logged]);
  const streak = useMemo(() => currentStreakDays(logged), [logged]);
  const avg = useMemo(() => averageRating(logged), [logged]);

  // "Pick something for tonight" from watchlist.
  const watchlistMovies = useMemo(
    () => movies.filter((m) => Boolean(watchlist[m.id])),
    [movies, watchlist],
  );
  const [tonightPick, setTonightPick] = useState<Movie | null>(null);

  const pickForTonight = useCallback(() => {
    if (watchlistMovies.length === 0) return;
    const pool = watchlistMovies.length > 1 && tonightPick
      ? watchlistMovies.filter((m) => m.id !== tonightPick.id)
      : watchlistMovies;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    setTonightPick(chosen ?? null);
  }, [watchlistMovies, tonightPick]);

  // Active slide imagery.
  const activeBackdropPath = activeSlide
    ? (activeSlide.movie.backdrop_path ?? resolvedBackdrops[activeSlide.movie.id])
    : undefined;
  const activeBackdropUrl = activeBackdropPath
    ? getPosterUrl(activeBackdropPath, 'original')
    : activeSlide?.movie.poster_path
      ? getPosterUrl(activeSlide.movie.poster_path, 'w780')
      : undefined;
  const usingPosterFallback = Boolean(!activeBackdropPath && activeBackdropUrl);
  const activePosterUrl = activeSlide?.movie.poster_path
    ? getPosterUrl(activeSlide.movie.poster_path, 'w342')
    : undefined;

  return (
    <div className="wl-page wl-home-matinee">
      {/* Rotating Backdrop Banner or Friendly Welcome */}
      {bannerSlides.length > 0 && activeSlide ? (
        <section
          className="wl-banner"
          aria-label="Recent watches spotlight"
          onMouseEnter={() => setBannerPaused(true)}
          onMouseLeave={() => setBannerPaused(false)}
          onFocus={() => setBannerPaused(true)}
          onBlur={() => setBannerPaused(false)}
        >
          <div className="wl-banner-bg-wrap" aria-hidden="true">
            <AnimatePresence mode="wait">
              {activeBackdropUrl && (
                <motion.div
                  key={activeSlide.movie.id}
                  className={`wl-banner-bg ${usingPosterFallback ? 'wl-banner-bg-fallback' : ''}`}
                  style={{ backgroundImage: `url(${activeBackdropUrl})` }}
                  initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 1 }}
                  animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1.07 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
                  transition={{
                    opacity: { duration: 0.55, ease: MOTION.ease },
                    scale: { duration: 6.5, ease: 'linear' },
                  }}
                />
              )}
            </AnimatePresence>
          </div>
          <div className="wl-banner-scrim" aria-hidden="true" />

          <div
            className="wl-banner-inner"
            role="button"
            tabIndex={0}
            aria-label={`Open details for ${activeSlide.movie.title}`}
            onClick={() => onMovieOpen(activeSlide.movie)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onMovieOpen(activeSlide.movie);
              }
            }}
          >
            <div className="wl-banner-content">
              <p className="wl-banner-kicker">
                {activeIndex === 0 ? 'Latest watch' : 'Recently watched'}
              </p>
              <h1 className="wl-banner-title">{activeSlide.movie.title}</h1>
              <div className="wl-banner-meta">
                {activeSlide.entry.rating > 0 && (
                  <RatingStars rating={activeSlide.entry.rating} size={14} />
                )}
                {activeSlide.entry.watchedDate && !activeSlide.entry.unknownDate && (
                  <span>
                    {new Date(`${activeSlide.entry.watchedDate.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, {
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </span>
                )}
                {activeSlide.movie.release_year && <span>{activeSlide.movie.release_year}</span>}
              </div>
              {activeSlide.movie.overview && (
                <p className="wl-banner-overview">{activeSlide.movie.overview}</p>
              )}
            </div>
            {activePosterUrl && (
              <div className="wl-banner-poster" aria-hidden="true">
                <img src={activePosterUrl} alt="" />
              </div>
            )}
          </div>

          {bannerSlides.length > 1 && (
            <>
              <button
                type="button"
                className="wl-banner-nav wl-banner-nav-prev"
                aria-label="Previous recent watch"
                onClick={(e) => {
                  e.stopPropagation();
                  setSlideIndex((prev) => (prev - 1 + bannerSlides.length) % bannerSlides.length);
                }}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                className="wl-banner-nav wl-banner-nav-next"
                aria-label="Next recent watch"
                onClick={(e) => {
                  e.stopPropagation();
                  setSlideIndex((prev) => (prev + 1) % bannerSlides.length);
                }}
              >
                <ChevronRight size={18} />
              </button>
              <div className="wl-banner-dots" role="tablist" aria-label="Choose spotlight title">
                {bannerSlides.map((slide, idx) => (
                  <button
                    key={slide.movie.id}
                    type="button"
                    role="tab"
                    aria-selected={idx === activeIndex}
                    aria-label={`Show ${slide.movie.title}`}
                    className={`wl-banner-dot ${idx === activeIndex ? 'is-active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSlideIndex(idx);
                    }}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      ) : !loading ? (
        <section className="wl-banner" style={{ cursor: 'default' }}>
          <div className="wl-banner-scrim" aria-hidden="true" />
          <div className="wl-banner-inner">
            <div className="wl-banner-content">
              <p className="wl-banner-kicker">Your Matinee diary</p>
              <h1 className="wl-banner-title">Every film &amp; series, one journal.</h1>
              <p className="wl-banner-overview">
                Log what you watch, rate it with marigold stars, and build your personal cinema archive.
              </p>
              <div className="wl-banner-actions">
                <Button variant="primary" size="lg" onClick={() => onLogWatch(null)}>
                  <Clapperboard size={16} aria-hidden="true" /> Log your first watch
                </Button>
                {watchlistMovies.length > 0 && (
                  <Button variant="secondary" size="lg" onClick={pickForTonight}>
                    <Dice5 size={16} aria-hidden="true" /> Pick something for tonight
                  </Button>
                )}
              </div>
            </div>
          </div>
        </section>
      ) : null}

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

      {/* Slim Stats Strip + Pick Something for Tonight */}
      {(totalWatched > 0 || watchlistMovies.length > 0) && (
        <FadeUp className="wl-stats-bar" aria-label="Watchlog summary">
          <div className="wl-slim-stat">
            <span className="wl-slim-stat-icon" aria-hidden="true"><Clapperboard size={17} /></span>
            <div className="wl-slim-stat-body">
              <strong className="wl-slim-stat-value"><AnimatedNumber value={totalWatched} /></strong>
              <span className="wl-slim-stat-label">Total watched</span>
            </div>
          </div>

          <div className="wl-slim-stat">
            <span className="wl-slim-stat-icon" aria-hidden="true"><Clock size={17} /></span>
            <div className="wl-slim-stat-body">
              <strong className="wl-slim-stat-value"><AnimatedNumber value={hoursWatched} />h</strong>
              <span className="wl-slim-stat-label">Hours watched</span>
            </div>
          </div>

          <div className="wl-slim-stat">
            <span className="wl-slim-stat-icon" aria-hidden="true"><Flame size={17} /></span>
            <div className="wl-slim-stat-body">
              <strong className="wl-slim-stat-value"><AnimatedNumber value={streak} />d</strong>
              <span className="wl-slim-stat-label">Current streak</span>
            </div>
          </div>

          <div className="wl-slim-stat">
            <span className="wl-slim-stat-icon" aria-hidden="true"><Star size={17} /></span>
            <div className="wl-slim-stat-body">
              <strong className="wl-slim-stat-value">
                {avg === null ? '—' : <AnimatedNumber value={avg} decimals={1} />}
              </strong>
              <span className="wl-slim-stat-label">Average rating</span>
            </div>
          </div>

          <motion.button
            type="button"
            className="wl-tonight-btn"
            disabled={watchlistMovies.length === 0}
            title={watchlistMovies.length === 0 ? 'Add titles to your watchlist first' : 'Pick a random title from your watchlist'}
            onClick={pickForTonight}
            whileHover={reducedMotion || watchlistMovies.length === 0 ? undefined : { y: -2 }}
            whileTap={reducedMotion || watchlistMovies.length === 0 ? undefined : { scale: 0.97 }}
          >
            <Dice5 size={17} aria-hidden="true" />
            <span>Pick something for tonight</span>
          </motion.button>
        </FadeUp>
      )}

      {/* Continue Watching (hidden if empty) */}
      {onEpisodeWatched && continueWatching.length > 0 && (
        <section className="wl-home-section" aria-labelledby="continue-heading">
          <div className="wl-home-section-head">
            <h2 id="continue-heading" className="wl-home-section-title">Continue watching</h2>
          </div>
          <ContinueWatching
            movies={continueWatching}
            watchLog={watchLog}
            onMovieOpen={onMovieOpen}
            onEpisodeWatched={onEpisodeWatched}
          />
        </section>
      )}

      {/* Recently Watched Strip (hidden if empty when not loading) */}
      {(loading || recent.length > 0) && (
        <section className="wl-home-section" aria-labelledby="recent-heading">
          <div className="wl-home-section-head">
            <h2 id="recent-heading" className="wl-home-section-title">Recently watched</h2>
            <button type="button" className="wl-link-btn" onClick={() => navigate('/logbook')}>
              View logbook <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          {loading ? (
            <PosterSkeletonGrid count={8} rail />
          ) : (
            <div className="wl-home-rail">
              {recent.map(({ movie }, index) => (
                <StaggerItem key={movie.id} index={index}>
                  <PosterCard
                    movie={movie}
                    variant="grid"
                    watchLogEntry={watchLog[movie.id]}
                    inWatchlist={Boolean(watchlist[movie.id])}
                    onOpen={onMovieOpen}
                  />
                </StaggerItem>
              ))}
            </div>
          )}
        </section>
      )}

      {/* On This Day from Past Years (hidden if empty) */}
      {onThisDay.length > 0 && (
        <section className="wl-home-section" aria-labelledby="otd-heading">
          <div className="wl-home-section-head">
            <h2 id="otd-heading" className="wl-home-section-title">
              <CalendarHeart size={20} style={{ color: 'var(--rating)' }} aria-hidden="true" />
              On this day
            </h2>
          </div>
          <div className="wl-otd-grid">
            {onThisDay.map(({ movie, year, yearsAgo }) => (
              <div key={`${movie.id}-${year}`} className="wl-otd-item">
                <span className="wl-otd-year-pill">
                  {yearsAgo === 1 ? '1 year ago' : `${yearsAgo} years ago`} · {year}
                </span>
                <PosterCard
                  movie={movie}
                  variant="grid"
                  watchLogEntry={watchLog[movie.id]}
                  inWatchlist={Boolean(watchlist[movie.id])}
                  onOpen={onMovieOpen}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Friendly empty state when nothing is logged yet */}
      {!loading && logged.length === 0 && (
        <EmptyState
          icon={<Clapperboard size={40} />}
          title="Nothing logged yet"
          message="Your recent watches, stats, and memories will appear here once you log your first film or series."
          actionLabel="Log a watch"
          onAction={() => onLogWatch(null)}
        />
      )}

      {/* "Pick something for tonight" Spotlight Modal */}
      <Modal
        isOpen={tonightPick !== null}
        onClose={() => setTonightPick(null)}
        ariaLabelledBy="wl-tonight-title"
      >
        {tonightPick && (
          <div className="wl-tonight-modal">
            <div className="wl-tonight-head">
              <span className="wl-tonight-kicker">
                <Dice5 size={15} aria-hidden="true" /> Tonight&apos;s pick from your watchlist
              </span>
              <button
                type="button"
                className="wl-icon-btn"
                aria-label="Close"
                onClick={() => setTonightPick(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="wl-tonight-body">
              <div className="wl-tonight-poster">
                {tonightPick.poster_path ? (
                  <img src={getPosterUrl(tonightPick.poster_path, 'w342')} alt={`${tonightPick.title} poster`} />
                ) : (
                  <div className="wl-poster-fallback">
                    <Film aria-hidden="true" />
                    <span>{tonightPick.title}</span>
                  </div>
                )}
              </div>
              <div className="wl-tonight-info">
                <h2 id="wl-tonight-title" className="wl-tonight-title">{tonightPick.title}</h2>
                <div className="wl-tonight-meta">
                  {[
                    tonightPick.release_year,
                    tonightPick.type === 'TV Series' ? 'Series' : 'Movie',
                    tonightPick.runtime ? `${tonightPick.runtime} min` : null,
                    tonightPick.genres.slice(0, 2).join(', ') || null,
                  ].filter(Boolean).join(' · ')}
                </div>
                {tonightPick.overview && (
                  <p className="wl-tonight-overview">{tonightPick.overview}</p>
                )}
                <div className="wl-tonight-actions">
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => {
                      const chosen = tonightPick;
                      setTonightPick(null);
                      onMovieOpen(chosen);
                    }}
                  >
                    View details <ArrowRight size={15} aria-hidden="true" />
                  </Button>
                  {watchlistMovies.length > 1 && (
                    <Button variant="secondary" size="md" onClick={pickForTonight}>
                      <RefreshCw size={14} aria-hidden="true" /> Pick another
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
