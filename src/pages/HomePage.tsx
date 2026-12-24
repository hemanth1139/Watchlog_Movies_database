import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { getLoggedMovies } from '../lib/stats';
import { summarizeWatches } from '../lib/logStats';
import { bannerWatchDate } from '../lib/dateLabel';
import { cacheMovieMetadata, getPosterUrl, getVerifiedMovieDetails } from '../lib/tmdb';
import { extractPosterColors } from '../lib/posterColors';
import { setAmbientGlowColors } from '../lib/theme';
import { navigate } from '../lib/router';
import PosterCard from '../components/PosterCard';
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

const BANNER_INTERVAL_MS = 6000;

export default function HomePage({
  movies,
  watchLog,
  watchlist,
  loading,
  onMovieOpen,
  onLogWatch,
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
  const [now] = useState(() => new Date());
  const wrappedYear = now.getMonth() === 11 ? now.getFullYear()
    : now.getMonth() === 0 ? now.getFullYear() - 1
    : null;
  const wrappedUnlocked = wrappedYear !== null
    && ((now.getMonth() === 11 && now.getDate() === 31) || now.getMonth() === 0);
  const wrappedReady = wrappedUnlocked && hasEnoughWrappedData(wrappedYear, { movies, watchLog });
  const [wrappedDismissed, setWrappedDismissed] = useState(() =>
    wrappedYear !== null && localStorage.getItem(`watchlog.wrapped-dismissed.${wrappedYear}`) === '1');

  // "On this day" from previous years.
  const onThisDay = useMemo(() => {
    const today = now;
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
  }, [logged, now]);

  // Stats (shared calculation with StatsPage).
  const summary = useMemo(() => summarizeWatches(logged), [logged]);
  const totalWatched = summary.total;
  const hoursWatched = summary.hours;
  const streak = summary.streak;
  const lastWatchDays = summary.daysSinceLastWatch;
  const avg = summary.averageRating;

  // "Pick something for tonight" from watchlist with shuffle animation.
  const watchlistMovies = useMemo(
    () => movies.filter((m) => Boolean(watchlist[m.id])),
    [movies, watchlist],
  );
  const [tonightPick, setTonightPick] = useState<Movie | null>(null);
  const tonightPickRef = useRef<Movie | null>(null);
  const [isShuffling, setIsShuffling] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const shuffleTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (shuffleTimer.current !== null) window.clearInterval(shuffleTimer.current);
  }, []);

  const scrollRail = (direction: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 520, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const pickForTonight = useCallback(() => {
    if (watchlistMovies.length === 0) return;
    if (shuffleTimer.current !== null) window.clearInterval(shuffleTimer.current);
    if (reducedMotion || watchlistMovies.length === 1) {
      const pick = watchlistMovies[0] ?? null;
      tonightPickRef.current = pick;
      setTonightPick(pick);
      return;
    }
    setIsShuffling(true);
    const startPick = tonightPickRef.current;
    let ticks = 0;
    shuffleTimer.current = window.setInterval(() => {
      ticks += 1;
      const random = watchlistMovies[Math.floor(Math.random() * watchlistMovies.length)];
      setTonightPick(random ?? null);
      if (ticks >= 6) {
        if (shuffleTimer.current !== null) window.clearInterval(shuffleTimer.current);
        shuffleTimer.current = null;
        const pool = startPick
          ? watchlistMovies.filter((m) => m.id !== startPick.id)
          : watchlistMovies;
        const finalPick = (pool.length ? pool : watchlistMovies)[
          Math.floor(Math.random() * (pool.length || watchlistMovies.length))
        ] ?? null;
        tonightPickRef.current = finalPick;
        setTonightPick(finalPick);
        setIsShuffling(false);
      }
    }, 75);
  }, [watchlistMovies, reducedMotion]);

  const deckPosters = useMemo(() => {
    if (tonightPick) {
      const others = watchlistMovies.filter((m) => m.id !== tonightPick.id).slice(0, 2);
      return [tonightPick, ...others];
    }
    return watchlistMovies.slice(0, 3);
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

  // Slowly adapt background ambient glow to the current banner poster's colors.
  useEffect(() => {
    if (!activePosterUrl) {
      setAmbientGlowColors(null, null);
      return;
    }
    let cancelled = false;
    void extractPosterColors(activePosterUrl).then((colors) => {
      if (cancelled) return;
      if (colors) {
        setAmbientGlowColors(colors.primary, colors.secondary);
      }
    });
    return () => { cancelled = true; };
  }, [activePosterUrl]);

  useEffect(() => () => setAmbientGlowColors(null, null), []);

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
          onTouchStart={(e) => {
            setBannerPaused(true);
            const touch = e.touches[0];
            if (touch) swipeStart.current = { x: touch.clientX, y: touch.clientY };
          }}
          onTouchEnd={(e) => {
            setBannerPaused(false);
            const start = swipeStart.current;
            swipeStart.current = null;
            const touch = e.changedTouches[0];
            if (!start || !touch || bannerSlides.length <= 1) return;
            const dx = touch.clientX - start.x;
            const dy = touch.clientY - start.y;
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
              setSlideIndex((prev) => (dx < 0 ? prev + 1 : prev - 1 + bannerSlides.length) % bannerSlides.length);
            }
          }}
          onTouchCancel={() => setBannerPaused(false)}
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
                {(() => {
                  const parts: string[] = [];
                  if (activeSlide.movie.release_year) {
                    parts.push(`Released ${activeSlide.movie.release_year}`);
                  }
                  if (activeSlide.entry.watchedDate && !activeSlide.entry.unknownDate) {
                    const watchedText = bannerWatchDate(activeSlide.entry.watchedDate);
                    parts.push(`Watched ${watchedText}`);
                  }
                  return parts.length > 0 ? <span>{parts.join(' · ')}</span> : null;
                })()}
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
              <div className="wl-banner-arrows">
                <button
                  type="button"
                  className="wl-banner-nav"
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
                  className="wl-banner-nav"
                  aria-label="Next recent watch"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSlideIndex((prev) => (prev + 1) % bannerSlides.length);
                  }}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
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

      {/* Slim Ticket-Shaped Stats Strip */}
      {totalWatched > 0 && (
        <FadeUp className="wl-ticket-strip" aria-label="Watchlog summary">
          <div className="wl-ticket-strip-cell">
            <span className="wl-slim-stat-icon" aria-hidden="true"><Clapperboard size={16} /></span>
            <div className="wl-slim-stat-body">
              <strong className="wl-slim-stat-value"><AnimatedNumber value={totalWatched} /></strong>
              <span className="wl-slim-stat-label">Total watched</span>
            </div>
          </div>

          <div className="wl-ticket-strip-cell">
            <span className="wl-slim-stat-icon" aria-hidden="true"><Clock size={16} /></span>
            <div className="wl-slim-stat-body">
              <strong className="wl-slim-stat-value"><AnimatedNumber value={hoursWatched} />h</strong>
              <span className="wl-slim-stat-label">Hours watched</span>
            </div>
          </div>

          <div className="wl-ticket-strip-cell">
            <span className="wl-slim-stat-icon" aria-hidden="true"><Flame size={16} /></span>
            <div className="wl-slim-stat-body">
              {streak > 0 ? (
                <>
                  <strong className="wl-slim-stat-value"><AnimatedNumber value={streak} />d</strong>
                  <span className="wl-slim-stat-label">Current streak</span>
                </>
              ) : (
                <>
                  <strong className="wl-slim-stat-value">
                    {lastWatchDays === null ? '—' : lastWatchDays === 0 ? 'Today' : `${lastWatchDays}d ago`}
                  </strong>
                  <span className="wl-slim-stat-label">Last watch</span>
                </>
              )}
            </div>
          </div>

          <div className="wl-ticket-strip-cell">
            <span className="wl-slim-stat-icon" aria-hidden="true"><Star size={16} /></span>
            <div className="wl-slim-stat-body">
              <strong className="wl-slim-stat-value">
                {avg === null ? '—' : <AnimatedNumber value={avg} decimals={1} />}
              </strong>
              <span className="wl-slim-stat-label">Average rating</span>
            </div>
          </div>
        </FadeUp>
      )}

      {/* Recently Watched Strip (hidden if empty when not loading) */}
      {(loading || recent.length > 0) && (
        <FadeUp className="wl-home-section" aria-labelledby="recent-heading">
          <div className="wl-home-section-head">
            <h2 id="recent-heading" className="wl-home-section-title">Recently watched</h2>
            <div className="wl-home-head-actions">
              {recent.length > 4 && (
                <>
                  <button
                    type="button"
                    className="wl-rail-arrow"
                    aria-label="Scroll recently watched left"
                    onClick={() => scrollRail(-1)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    className="wl-rail-arrow"
                    aria-label="Scroll recently watched right"
                    onClick={() => scrollRail(1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </>
              )}
              <button type="button" className="wl-link-btn" onClick={() => navigate('/diary')}>
                View diary <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
          {loading ? (
            <PosterSkeletonGrid count={8} rail />
          ) : (
            <div ref={railRef} className="wl-home-rail">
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
        </FadeUp>
      )}

      {/* "Pick something for tonight" Watchlist Shuffle Card */}
      {watchlistMovies.length > 0 && (
        <FadeUp className="wl-tonight-card" aria-label="Pick something for tonight">
          <div className="wl-tonight-deck" aria-hidden="true">
            {deckPosters.slice(0, 3).reverse().map((m, idx, arr) => {
              const isFront = idx === arr.length - 1;
              const offset = arr.length - 1 - idx;
              const url = m.poster_path ? getPosterUrl(m.poster_path, 'w342') : undefined;
              return (
                <motion.div
                  key={`${m.id}-${offset}`}
                  className={`wl-tonight-deck-card ${isFront ? 'is-front' : ''}`}
                  animate={
                    reducedMotion
                      ? undefined
                      : isShuffling
                        ? { rotate: (offset - 1) * 8, x: (offset - 1) * 14, scale: isFront ? 1.03 : 0.94 }
                        : { rotate: offset * -6, x: offset * -10, y: offset * 3, scale: 1 - offset * 0.05 }
                  }
                  transition={{ duration: 0.22, ease: MOTION.ease }}
                >
                  {url ? (
                    <img src={url} alt="" />
                  ) : (
                    <div className="wl-poster-fallback">
                      <Film size={20} />
                      <span>{m.title}</span>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </div>

          <div className="wl-tonight-card-body">
            <span className="wl-tonight-kicker">
              <Dice5 size={15} aria-hidden="true" /> Pick something for tonight
            </span>
            {tonightPick ? (
              <>
                <h2 className="wl-tonight-title">{tonightPick.title}</h2>
                <p className="wl-tonight-meta">
                  {[
                    tonightPick.release_year,
                    tonightPick.type === 'TV Series' ? 'Series' : 'Movie',
                    tonightPick.runtime ? `${tonightPick.runtime} min` : null,
                    tonightPick.genres.slice(0, 2).join(', ') || null,
                  ].filter(Boolean).join(' · ')}
                </p>
                {tonightPick.overview && (
                  <p className="wl-tonight-overview">{tonightPick.overview}</p>
                )}
              </>
            ) : (
              <>
                <h2 className="wl-tonight-title">Can&apos;t decide what to watch?</h2>
                <p className="wl-tonight-overview">
                  Shuffle through the {watchlistMovies.length} title{watchlistMovies.length === 1 ? '' : 's'} in your watchlist and let Watchlog pick tonight&apos;s feature.
                </p>
              </>
            )}
            <div className="wl-tonight-actions">
              <Button variant="primary" size="md" onClick={pickForTonight} disabled={isShuffling}>
                <RefreshCw size={14} className={isShuffling ? 'wl-spin' : undefined} aria-hidden="true" />
                {tonightPick ? 'Shuffle again' : 'Shuffle watchlist'}
              </Button>
              {tonightPick && (
                <Button variant="secondary" size="md" onClick={() => onMovieOpen(tonightPick)}>
                  View details <ArrowRight size={15} aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        </FadeUp>
      )}

      {/* On This Day from Past Years (hidden if empty) */}
      {onThisDay.length > 0 && (
        <FadeUp className="wl-home-section" aria-labelledby="otd-heading">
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
        </FadeUp>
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
    </div>
  );
}
