import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toPng } from 'html-to-image';
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  Download,
  Film,
  Share2,
  Sparkles,
  Star,
  Tv,
  User,
  X,
} from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import {
  computeFavoriteActor,
  computeWrapped,
  wrappedCandidateYears,
  type FavoriteActor,
  type WrappedStats,
} from '../lib/wrapped';
import { getPosterUrl, type PosterSize } from '../lib/tmdb';
import { navigate } from '../lib/router';
import { AnimatedNumber, usePrefersReducedMotion } from '../components/motion-primitives';
import './WrappedPage.css';

/* --------------------------------- helpers --------------------------------- */

const FULL_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function yearFromPath(): number | null {
  const m = window.location.pathname.match(/\/wrapped\/(\d{4})/);
  return m ? Number(m[1]) : null;
}

function Poster({
  path,
  size = 'w342',
  className = '',
  alt = '',
}: {
  path?: string;
  size?: PosterSize;
  className?: string;
  alt?: string;
}) {
  const url = path ? getPosterUrl(path, size) : undefined;
  if (!url) {
    return (
      <span className={className} aria-hidden="true">
        <Clapperboard size={22} />
      </span>
    );
  }
  return <img className={className} src={url} alt={alt} crossOrigin="anonymous" loading="lazy" />;
}

/* --------------------------------- slides ---------------------------------- */

type SlideId =
  | 'intro'
  | 'hours'
  | 'genres'
  | 'toprated'
  | 'busiest'
  | 'actor'
  | 'summary';

interface SlideDef {
  id: SlideId;
  label: string;
  node: ReactNode;
}

function buildSlides(
  stats: WrappedStats,
  favoriteActor: FavoriteActor | null,
  summaryCardRef: React.RefObject<HTMLDivElement | null>,
  onDownloadSummary: () => void,
  sharing: boolean,
): SlideDef[] {
  const s = stats;
  const slides: SlideDef[] = [];

  // 1) Intro / Titles watched
  slides.push({
    id: 'intro',
    label: `${s.year} Recap intro`,
    node: (
      <div className="wl-recap-slide wl-recap-center">
        <p className="wl-recap-kicker">
          <Sparkles size={14} aria-hidden="true" /> WATCHLOG RECAP
        </p>
        <h2 className="wl-recap-year-hero">{s.year}</h2>

        <div className="wl-recap-hero-stat">
          <span className="wl-recap-big-num">
            <AnimatedNumber value={s.totals.titles} />
          </span>
          <span className="wl-recap-big-label">
            {s.totals.titles === 1 ? 'title watched' : 'titles watched'}
          </span>
        </div>

        <div className="wl-recap-split-pills">
          <span className="wl-recap-pill">
            <Film size={14} aria-hidden="true" />
            {s.totals.movies} {s.totals.movies === 1 ? 'Movie' : 'Movies'}
          </span>
          <span className="wl-recap-pill">
            <Tv size={14} aria-hidden="true" />
            {s.totals.series} {s.totals.series === 1 ? 'Series' : 'Series'}
            {s.totals.episodes > 0 ? ` · ${s.totals.episodes} eps` : ''}
          </span>
        </div>

        <span className="wl-recap-pill wl-recap-pill-accent">{s.personality.title}</span>
      </div>
    ),
  });

  // 2) Hours watched
  if (s.totals.hours > 0) {
    const roundedHours = Math.round(s.totals.hours);
    const titleDiff = s.previousYear ? s.totals.titles - s.previousYear.titles : null;
    slides.push({
      id: 'hours',
      label: 'Hours watched',
      node: (
        <div className="wl-recap-slide wl-recap-center">
          <p className="wl-recap-kicker">
            <Clock size={14} aria-hidden="true" /> SCREEN TIME
          </p>
          <h3 className="wl-recap-headline">Time in the theater</h3>

          <div className="wl-recap-hero-stat">
            <div>
              <span className="wl-recap-big-num">
                <AnimatedNumber value={roundedHours} />
              </span>
              <span className="wl-recap-hours-unit">hrs</span>
            </div>
            <span className="wl-recap-big-label">
              ≈ {s.totals.days} {s.totals.days === 1 ? 'day' : 'days'} of movies &amp; series
            </span>
          </div>

          {s.previousYear && titleDiff !== null && (
            <span className="wl-recap-pill">
              vs {s.year - 1}: {titleDiff >= 0 ? '+' : ''}
              {titleDiff} titles · {s.totals.hours - s.previousYear.hours >= 0 ? '+' : ''}
              {Math.round(s.totals.hours - s.previousYear.hours)}h
            </span>
          )}
        </div>
      ),
    });
  }

  // 3) Top genres
  if (s.topGenres.length > 0) {
    const maxGenre = Math.max(s.topGenres[0]?.count ?? 0, 1);
    slides.push({
      id: 'genres',
      label: 'Top genres',
      node: (
        <div className="wl-recap-slide">
          <p className="wl-recap-kicker">YOUR PALETTE</p>
          <h3 className="wl-recap-headline">Top Genres</h3>
          <ul className="wl-recap-genre-list">
            {s.topGenres.map((g) => (
              <li key={g.genre} className="wl-recap-genre-item">
                <div className="wl-recap-genre-row">
                  <span className="wl-recap-genre-name">{g.genre}</span>
                  <span className="wl-recap-genre-meta">
                    {g.count} {g.count === 1 ? 'title' : 'titles'} · {g.share}%
                  </span>
                </div>
                <div className="wl-recap-genre-track">
                  <div
                    className="wl-recap-genre-fill"
                    style={{ width: `${Math.max(8, (g.count / maxGenre) * 100)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ),
    });
  }

  // 4) Top-rated titles
  if (s.topRated.length > 0) {
    const ratedList = s.topRated.slice(0, 4);
    slides.push({
      id: 'toprated',
      label: 'Top-rated titles',
      node: (
        <div className="wl-recap-slide">
          <p className="wl-recap-kicker">CRITICS&apos; CHOICE</p>
          <h3 className="wl-recap-headline">Your Highest Rated</h3>
          <div className="wl-recap-poster-grid">
            {ratedList.map((t) => (
              <figure key={t.id} className="wl-recap-poster-card">
                <div className="wl-recap-poster-media">
                  <Poster path={t.poster_path} size="w342" alt={t.title} />
                  {t.rating > 0 && (
                    <span className="wl-recap-rating-badge" aria-label={`Rated ${t.rating} out of 5`}>
                      <Star size={11} fill="currentColor" aria-hidden="true" />
                      {t.rating.toFixed(1)}
                    </span>
                  )}
                </div>
                <figcaption className="wl-recap-poster-title">{t.title}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      ),
    });
  }

  // 5) Busiest month
  if (s.busiestMonth && s.busiestMonth.count > 0) {
    const maxMonth = Math.max(...s.monthly.map((m) => m.count), 1);
    const fullMonth = FULL_MONTH_NAMES[s.busiestMonth.month] ?? s.busiestMonth.label;
    slides.push({
      id: 'busiest',
      label: 'Busiest month',
      node: (
        <div className="wl-recap-slide">
          <p className="wl-recap-kicker">PEAK SEASON</p>
          <h3 className="wl-recap-headline">{fullMonth} was your busiest month</h3>
          <p className="wl-recap-sub">
            {s.busiestMonth.count} {s.busiestMonth.count === 1 ? 'watch' : 'watches'} logged in{' '}
            {fullMonth}
          </p>

          <div
            className="wl-recap-bars-card"
            role="img"
            aria-label={`Monthly watches chart, busiest ${fullMonth} with ${s.busiestMonth.count}`}
          >
            <div className="wl-recap-bars">
              {s.monthly.map((m) => {
                const isPeak = m.month === s.busiestMonth?.month;
                return (
                  <div key={m.month} className="wl-recap-bar-col">
                    <div className="wl-recap-bar-track">
                      <div
                        className={`wl-recap-bar ${isPeak ? 'wl-recap-bar-peak' : ''}`}
                        style={{ height: `${m.count > 0 ? Math.max(8, (m.count / maxMonth) * 100) : 4}%` }}
                      />
                    </div>
                    <span className={`wl-recap-bar-label ${isPeak ? 'wl-recap-bar-label-peak' : ''}`}>
                      {m.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ),
    });
  }

  // 6) Favorite actor
  if (favoriteActor) {
    const profileUrl = favoriteActor.profile_path
      ? getPosterUrl(favoriteActor.profile_path, 'w185')
      : null;
    const shownTitles = favoriteActor.titles.slice(0, 5);
    const extraCount = favoriteActor.titles.length - shownTitles.length;

    slides.push({
      id: 'actor',
      label: 'Favorite actor',
      node: (
        <div className="wl-recap-slide wl-recap-center">
          <p className="wl-recap-kicker">STARRING IN YOUR YEAR</p>
          <div className="wl-recap-actor-avatar">
            {profileUrl ? (
              <img src={profileUrl} alt={favoriteActor.name} crossOrigin="anonymous" />
            ) : (
              <User size={44} aria-hidden="true" />
            )}
          </div>
          <h3 className="wl-recap-headline">{favoriteActor.name}</h3>
          <p className="wl-recap-sub">
            Appeared in <strong style={{ color: '#F2B441' }}>{favoriteActor.count}</strong> titles you
            watched
          </p>
          <div className="wl-recap-actor-titles">
            {shownTitles.map((title) => (
              <span key={title} className="wl-recap-pill">
                {title}
              </span>
            ))}
            {extraCount > 0 && (
              <span className="wl-recap-pill wl-recap-pill-accent">+{extraCount} more</span>
            )}
          </div>
        </div>
      ),
    });
  }

  // 7) Shareable final summary card
  slides.push({
    id: 'summary',
    label: 'Summary card',
    node: (
      <div className="wl-recap-slide">
        <div ref={summaryCardRef} className="wl-recap-summary-card">
          <div className="wl-recap-summary-header">
            <div>
              <p className="wl-recap-kicker" style={{ marginBottom: 4 }}>
                WATCHLOG RECAP
              </p>
              <h3 className="wl-recap-summary-title">{s.year}, wrapped.</h3>
            </div>
            <span className="wl-recap-pill wl-recap-pill-accent">{s.personality.title}</span>
          </div>

          <div className="wl-recap-summary-grid">
            <div className="wl-recap-summary-cell">
              <strong>{s.totals.titles}</strong>
              <span>Titles watched</span>
            </div>
            <div className="wl-recap-summary-cell">
              <strong>{Math.round(s.totals.hours)}h</strong>
              <span>Watch time</span>
            </div>
            <div className="wl-recap-summary-cell">
              <strong>{s.topGenres[0]?.genre ?? '—'}</strong>
              <span>Top genre</span>
            </div>
            <div className="wl-recap-summary-cell">
              <strong>
                {favoriteActor
                  ? favoriteActor.name
                  : s.busiestMonth && s.busiestMonth.count > 0
                    ? FULL_MONTH_NAMES[s.busiestMonth.month]
                    : '—'}
              </strong>
              <span>{favoriteActor ? 'Favorite actor' : 'Busiest month'}</span>
            </div>
          </div>

          {s.topRated.length > 0 && (
            <div className="wl-recap-summary-posters">
              {s.topRated.slice(0, 4).map((t) => (
                <div key={t.id} className="wl-recap-summary-poster">
                  <Poster path={t.poster_path} size="w185" alt={t.title} />
                </div>
              ))}
            </div>
          )}

          <div className="wl-recap-summary-footer">
            <span>
              {s.totals.movies} movies · {s.totals.series} series
            </span>
            <span>Watchlog · {s.year}</span>
          </div>
        </div>

        <button
          type="button"
          className="wl-recap-share-btn"
          onClick={onDownloadSummary}
          disabled={sharing}
        >
          <Download size={18} aria-hidden="true" />
          {sharing ? 'Preparing image…' : 'Download / Share Recap Card'}
        </button>
      </div>
    ),
  });

  return slides;
}

/* --------------------------------- page ------------------------------------ */

interface WrappedPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
}

export default function WrappedPage({ movies, watchLog }: WrappedPageProps) {
  const reduced = usePrefersReducedMotion();
  const [currentYear] = useState(() => new Date().getFullYear());
  const data = useMemo(() => ({ movies, watchLog }), [movies, watchLog]);
  const candidateYears = useMemo(
    () => wrappedCandidateYears(data, currentYear),
    [data, currentYear],
  );

  const urlYear = yearFromPath();
  const defaultYear = urlYear ?? candidateYears[0] ?? currentYear;

  const [selectedYear, setSelectedYear] = useState<number>(defaultYear);
  const [favoriteActor, setFavoriteActor] = useState<FavoriteActor | null>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [sharing, setSharing] = useState(false);

  const stageSlideRef = useRef<HTMLDivElement>(null);
  const summaryCardRef = useRef<HTMLDivElement>(null);
  const holdTimer = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  // Sync if URL year changes externally
  useEffect(() => {
    if (urlYear !== null) {
      setSelectedYear(urlYear);
      setIndex(0);
    } else if (!candidateYears.includes(selectedYear) && candidateYears[0]) {
      setSelectedYear(candidateYears[0]);
      setIndex(0);
    }
  }, [urlYear, candidateYears, selectedYear]);

  const stats = useMemo(
    () => computeWrapped(selectedYear, data),
    [selectedYear, data],
  );

  // Compute favorite actor asynchronously for the selected year
  useEffect(() => {
    let cancelled = false;
    setFavoriteActor(null);
    if (stats.totals.titles < 5) return;

    void computeFavoriteActor(movies, watchLog, selectedYear).then((actor) => {
      if (!cancelled) setFavoriteActor(actor);
    });
    return () => {
      cancelled = true;
    };
  }, [movies, watchLog, selectedYear, stats.totals.titles]);

  const shareNode = useCallback(
    async (target: HTMLElement | null) => {
      if (!target || sharing) return;
      setSharing(true);
      try {
        const dataUrl = await toPng(target, {
          pixelRatio: 2,
          cacheBust: true,
          backgroundColor: '#F3EFF7',
        });
        const blob = await (await fetch(dataUrl)).blob();
        const file = new File([blob], `watchlog-recap-${selectedYear}.png`, {
          type: 'image/png',
        });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: `Watchlog Recap ${selectedYear}`,
          });
        } else {
          const a = document.createElement('a');
          a.href = dataUrl;
          a.download = `watchlog-recap-${selectedYear}.png`;
          a.click();
        }
      } catch (error) {
        console.error('Could not share recap card.', error);
      } finally {
        setSharing(false);
      }
    },
    [selectedYear, sharing],
  );

  const handleDownloadSummary = useCallback(() => {
    void shareNode(summaryCardRef.current ?? stageSlideRef.current);
  }, [shareNode]);

  const slides = useMemo(
    () =>
      buildSlides(
        stats,
        favoriteActor,
        summaryCardRef,
        handleDownloadSummary,
        sharing,
      ),
    [stats, favoriteActor, handleDownloadSummary, sharing],
  );

  // Clamp slide index if slide count changes (e.g. actor slide appears)
  useEffect(() => {
    setIndex((i) => Math.min(i, Math.max(0, slides.length - 1)));
  }, [slides.length]);

  const go = useCallback(
    (delta: number) => {
      setIndex((i) => Math.min(slides.length - 1, Math.max(0, i + delta)));
    },
    [slides.length],
  );

  const handleClose = useCallback(() => {
    navigate('/stats');
  }, []);

  const handleYearChange = (nextYear: number) => {
    setSelectedYear(nextYear);
    setIndex(0);
    navigate(`/wrapped/${nextYear}`);
  };

  // Auto-advance every 6s unless paused, reduced motion, or on final slide
  useEffect(() => {
    if (paused || reduced || slides.length < 2 || index >= slides.length - 1) return;
    const id = window.setInterval(() => {
      if (!document.hidden) {
        setIndex((i) => Math.min(slides.length - 1, i + 1));
      }
    }, 6000);
    return () => window.clearInterval(id);
  }, [paused, reduced, slides.length, index]);

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, handleClose]);

  // Lock body scroll while story overlay is open
  useEffect(() => {
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, []);

  const clearHold = () => {
    if (holdTimer.current) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  };
  const startHold = () => {
    clearHold();
    holdTimer.current = window.setTimeout(() => setPaused(true), 350);
  };
  const endHold = () => {
    clearHold();
    setPaused(false);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return;
    touchStartY.current = e.clientY;
    startHold();
  };

  const onPointerUp = (e: React.PointerEvent) => {
    endHold();
    const startY = touchStartY.current;
    touchStartY.current = null;
    if (startY === null) return;
    const dy = e.clientY - startY;
    if (dy > 90) {
      handleClose();
      return;
    }
    if (Math.abs(dy) > 24) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    if (x < 0.34) go(-1);
    else go(1);
  };

  const backdropUrl = stats.backdropPath ? getPosterUrl(stats.backdropPath, 'w780') : undefined;
  const yearsForSelect = candidateYears.includes(selectedYear)
    ? candidateYears
    : [selectedYear, ...candidateYears].sort((a, b) => b - a);

  const slide = slides[index] ?? slides[0];
  if (!slide) return null;

  if (stats.totals.titles < 5) {
    return (
      <div
        className="wl-recap-overlay"
        role="dialog"
        aria-modal="true"
        aria-label={`${selectedYear} Watchlog Recap`}
      >
        <div className="wl-recap-backdrop" aria-hidden="true" />
        <div className="wl-recap-stage">
          <div className="wl-recap-topbar">
            <div className="wl-recap-brand-wrap">
              <span className="wl-recap-brand-pill">
                <Sparkles size={13} aria-hidden="true" /> Recap
              </span>
              {yearsForSelect.length > 1 ? (
                <select
                  className="wl-recap-year-select"
                  value={selectedYear}
                  onChange={(e) => handleYearChange(Number(e.target.value))}
                  aria-label="Select recap year"
                >
                  {yearsForSelect.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="wl-recap-year-badge">{selectedYear}</span>
              )}
            </div>
            <button
              type="button"
              className="wl-recap-icon-btn"
              onClick={handleClose}
              aria-label="Close Recap"
            >
              <X size={18} />
            </button>
          </div>

          <div className="wl-recap-slide-wrap">
            <div className="wl-recap-empty-card">
              <Sparkles size={36} color="#F2B441" aria-hidden="true" />
              <h2 className="wl-recap-headline">Not enough data for {selectedYear} yet</h2>
              <p className="wl-recap-sub">
                Log at least 5 watched titles in {selectedYear} to unlock your Recap story.
              </p>
              <div className="wl-recap-empty-actions">
                <button type="button" className="wl-recap-btn-primary" onClick={handleClose}>
                  Back to Stats
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="wl-recap-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`${selectedYear} Watchlog Recap`}
    >
      <div
        className="wl-recap-backdrop"
        style={backdropUrl ? { backgroundImage: `url(${backdropUrl})` } : undefined}
        aria-hidden="true"
      />
      <div className="wl-recap-stage">
        <div
          className="wl-recap-progress"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={slides.length}
          aria-valuenow={index + 1}
          aria-label="Recap slide progress"
        >
          {slides.map((s, i) => {
            const isDone = i < index;
            const isActive = i === index;
            const segClass = [
              'wl-recap-seg',
              isDone ? 'wl-recap-seg-done' : '',
              isActive ? 'wl-recap-seg-active' : '',
              isActive && paused ? 'wl-recap-seg-paused' : '',
              isActive && (reduced || i === slides.length - 1) ? 'wl-recap-seg-static' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <button
                key={s.id}
                type="button"
                className={segClass}
                onClick={() => setIndex(i)}
                aria-label={`Go to slide ${i + 1}: ${s.label}`}
              />
            );
          })}
        </div>

        <div className="wl-recap-topbar">
          <div className="wl-recap-brand-wrap">
            <span className="wl-recap-brand-pill">
              <Sparkles size={13} aria-hidden="true" /> Recap
            </span>
            {yearsForSelect.length > 1 ? (
              <select
                className="wl-recap-year-select"
                value={selectedYear}
                onChange={(e) => handleYearChange(Number(e.target.value))}
                aria-label="Select recap year"
              >
                {yearsForSelect.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            ) : (
              <span className="wl-recap-year-badge">{selectedYear}</span>
            )}
          </div>

          <div className="wl-recap-topbar-actions">
            <button
              type="button"
              className="wl-recap-icon-btn"
              onClick={() => void shareNode(summaryCardRef.current ?? stageSlideRef.current)}
              disabled={sharing}
              aria-label="Share current slide"
            >
              <Share2 size={17} />
            </button>
            <button
              type="button"
              className="wl-recap-icon-btn"
              onClick={handleClose}
              aria-label="Close Recap"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div
          key={`${selectedYear}-${slide.id}`}
          ref={stageSlideRef}
          className={`wl-recap-slide-wrap ${reduced ? '' : 'wl-recap-slide-anim'}`}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={endHold}
          onPointerLeave={endHold}
        >
          {slide.node}
        </div>

        <div className="wl-recap-nav">
          <button
            type="button"
            className="wl-recap-nav-btn"
            onClick={() => go(-1)}
            disabled={index === 0}
            aria-label="Previous slide"
          >
            <ChevronLeft size={18} />
            Prev
          </button>
          <span className="wl-recap-counter">
            {index + 1} / {slides.length}
          </span>
          <button
            type="button"
            className="wl-recap-nav-btn"
            onClick={() => go(1)}
            disabled={index === slides.length - 1}
            aria-label="Next slide"
          >
            Next
            <ChevronRight size={18} />
          </button>
        </div>

        <p className="wl-recap-hint">
          Tap left or right · arrow keys to navigate · swipe down to close
        </p>
      </div>

      <div className="wl-sr-only" aria-live="polite">
        {slide.label}
      </div>
      {paused && (
        <div className="wl-recap-paused" aria-hidden="true">
          Paused
        </div>
      )}
    </div>
  );
}
