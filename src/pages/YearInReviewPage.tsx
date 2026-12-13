import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { toPng } from 'html-to-image';
import { CalendarDays, Clapperboard, Copy, Download, Sparkles, Star, TrendingUp } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { getLoggedMovies, yearInReview, type YearInReview as YearReview } from '../lib/stats';
import { getPosterUrl } from '../lib/tmdb';
import { Button, EmptyState, PageHeading } from '../components/ui';
import { FadeUp, MOTION, usePrefersReducedMotion } from '../components/motion-primitives';

interface YearInReviewPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist?: Record<string, string>;
}

const KIND_LABEL: Record<string, string> = { movie: 'Movies', series: 'Series', anime: 'Anime' };

function Slide({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  return (
    <section className="wl-yir-slide">
      <FadeUp className="wl-yir-slide-inner" delay={delay}>
        {children}
      </FadeUp>
    </section>
  );
}

export default function YearInReviewPage({ movies, watchLog, watchlist = {} }: YearInReviewPageProps) {
  const logged = useMemo(() => getLoggedMovies(movies, watchLog, watchlist), [movies, watchLog, watchlist]);
  const reducedMotion = usePrefersReducedMotion();

  const years = useMemo(() => {
    const set = new Set<number>([new Date().getFullYear()]);
    for (const { entry } of logged) {
      const y = Number(entry.watchedDate.slice(0, 4));
      if (y) set.add(y);
    }
    return [...set].sort((a, b) => b - a);
  }, [logged]);

  const [year, setYear] = useState<number>(() => years[0] ?? new Date().getFullYear());
  const review: YearReview = useMemo(() => yearInReview(logged, year), [logged, year]);
  const inYearLogged = useMemo(
    () => logged.filter(({ entry }) => entry.watchedDate.startsWith(String(year))),
    [logged, year]
  );

  const cardRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [cardScale, setCardScale] = useState(0.4);
  const [exporting, setExporting] = useState<'image' | 'copy' | null>(null);
  const [copied, setCopied] = useState(false);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => setCardScale(stage.clientWidth / 1080);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  if (!inYearLogged.length) {
    return (
      <div className="wl-page">
        <PageHeading title="Year in Review" subtitle="Your year, retold" />
        <EmptyState
          icon={<Sparkles size={40} />}
          title={`No watches logged in ${year}`}
          message="Pick a different year or log some watches first."
        />
        <div className="wl-yir-controls">
          <select className="wl-select" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Select year">
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
      </div>
    );
  }

  const collage = review.topRated.slice(0, 6);
  const splitMax = Math.max(1, ...review.split.map((s) => s.count));

  const downloadCard = async () => {
    if (!cardRef.current || exporting) return;
    setExporting('image');
    try {
      const dataUrl = await toPng(cardRef.current, { pixelRatio: 1, cacheBust: true });
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `watchlog-year-in-review-${year}.png`;
      a.click();
    } finally {
      setExporting(null);
    }
  };

  const copyCard = async () => {
    if (!cardRef.current || exporting) return;
    setExporting('copy');
    try {
      const blob = await toPng(cardRef.current, { pixelRatio: 1, cacheBust: true }).then((url) => fetch(url).then((r) => r.blob()));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard image write may be unavailable; fall back silently.
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="wl-page wl-yir">
      <PageHeading title="Year in Review" subtitle="Your year, retold" />

      <div className="wl-yir-controls">
        <label className="wl-field-label" htmlFor="yir-year">Year</label>
        <select
          id="yir-year"
          className="wl-select"
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          aria-label="Select year"
        >
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <span className="wl-yir-hint">Scroll through your story</span>
      </div>

      <div className="wl-yir-viewport">
        {/* Slide 1 — intro */}
        <Slide>
          <p className="wl-yir-kicker"><Clapperboard size={13} aria-hidden="true" /> WATCHLOG · {year}</p>
          <h2 className="wl-yir-big">{year}, in reviews.</h2>
          <p className="wl-yir-sub">
            {review.titles} {review.titles === 1 ? 'title' : 'titles'} logged{review.hours > 0 ? ` · ${review.hours} hours` : ''} ·{' '}
            {review.averageRating === null ? 'no ratings yet' : `${review.averageRating.toFixed(1)} average rating`}
          </p>
        </Slide>

        {/* Slide 2 — totals */}
        <Slide delay={0.05}>
          <p className="wl-yir-kicker">The numbers</p>
          <div className="wl-yir-stat-grid">
            <div className="wl-yir-stat"><strong>{review.titles}</strong><span>titles watched</span></div>
            {review.hours > 0 && (
              <div className="wl-yir-stat"><strong>{review.hours}</strong><span>hours logged</span></div>
            )}
            <div className="wl-yir-stat"><strong>{review.episodesWatched}</strong><span>episodes watched</span></div>
            <div className="wl-yir-stat"><strong>{review.averageRating === null ? '—' : review.averageRating.toFixed(1)}</strong><span>average rating</span></div>
          </div>
        </Slide>

        {/* Slide 3 — taste */}
        <Slide delay={0.05}>
          <p className="wl-yir-kicker">Your taste</p>
          <div className="wl-yir-stat-grid">
            <div className="wl-yir-stat"><strong>{review.topGenre ?? '—'}</strong><span>top genre</span></div>
            <div className="wl-yir-stat"><strong>{review.rewatches}</strong><span>rewatches</span></div>
          </div>
          <div className="wl-yir-stat-grid" style={{ marginTop: 4 }}>
            {review.split.map((s) => (
              <div key={s.kind} className="wl-yir-stat">
                <strong>{s.count}</strong>
                <span>{KIND_LABEL[s.kind] ?? s.label}</span>
                <span
                  className="wl-progress-track"
                  style={{ marginTop: 6 }}
                  role="img"
                  aria-label={`${s.label}: ${s.count}`}
                >
                  <motion.span
                    className="wl-progress-fill"
                    initial={reducedMotion ? false : { width: 0 }}
                    whileInView={{ width: `${(s.count / splitMax) * 100}%` }}
                    viewport={{ once: true }}
                    transition={{ duration: MOTION.duration.slow, ease: MOTION.ease }}
                  />
                </span>
              </div>
            ))}
          </div>
        </Slide>

        {/* Slide 4 — rhythm */}
        <Slide delay={0.05}>
          <p className="wl-yir-kicker">Your rhythm</p>
          <div className="wl-yir-stat-grid">
            <div className="wl-yir-stat"><strong><CalendarDays size={18} aria-hidden="true" style={{ verticalAlign: '-3px' }} /> {review.mostWatchedMonth ?? '—'}</strong><span>busiest month</span></div>
            <div className="wl-yir-stat"><strong><TrendingUp size={18} aria-hidden="true" style={{ verticalAlign: '-3px' }} /> {review.longestStreak}</strong><span>day longest streak</span></div>
          </div>
        </Slide>

        {/* Slide 5 — top rated */}
        {review.topRated.length > 0 && (
          <Slide delay={0.05}>
            <p className="wl-yir-kicker"><Star size={13} aria-hidden="true" /> TOP RATED</p>
            <div className="wl-yir-poster-row">
              {review.topRated.map(({ movie, entry }, i) => {
                const poster = getPosterUrl(movie.poster_path, 'w342');
                return (
                  <div key={movie.id} className="wl-yir-poster">
                    {poster && <img src={poster} alt={`${movie.title} poster`} loading="lazy" />}
                    <span className="wl-yir-poster-rank">#{i + 1}</span>
                    <span className="wl-yir-poster-label">{movie.title} · {entry.rating.toFixed(1)}</span>
                  </div>
                );
              })}
            </div>
          </Slide>
        )}

        {/* Slide 6 — most rewatched */}
        {review.mostRewatched && (
          <Slide delay={0.05}>
            <p className="wl-yir-kicker">Most rewatched</p>
            <div className="wl-yir-stat">
              <strong style={{ fontSize: 26 }}>{review.mostRewatched.movie.title}</strong>
              <span>
                {review.mostRewatched.movie.type} · rated {review.mostRewatched.entry.rating.toFixed(1)}/5
                {review.mostRewatched.entry.review ? ` — “${review.mostRewatched.entry.review.slice(0, 90)}${review.mostRewatched.entry.review.length > 90 ? '…' : ''}”` : ''}
              </span>
            </div>
          </Slide>
        )}

        {/* Slide 7 — final card */}
        <Slide delay={0.05}>
          <p className="wl-yir-kicker">Your {year} card</p>
          <div className="wl-yir-card-stage" ref={stageRef}>
            <div className="wl-yir-card-scale" style={{ transform: `scale(${cardScale})` }}>
              <div className="wl-yir-final-card" ref={cardRef}>
                <div className="wl-yir-final-inner">
                  <div>
                    <p className="wl-yir-kicker" style={{ color: 'rgba(243,240,250,0.6)' }}>WATCHLOG</p>
                    <h2 className="wl-yir-final-title">Year in Review</h2>
                    <p className="wl-yir-final-year">{year}</p>
                  </div>
                  <div className="wl-yir-final-stats">
                    <div className="wl-yir-final-stat"><strong>{review.titles}</strong><span>titles watched</span></div>
                    <div className="wl-yir-final-stat"><strong>{review.hours}</strong><span>hours logged</span></div>
                    <div className="wl-yir-final-stat"><strong>{review.episodesWatched}</strong><span>episodes</span></div>
                    <div className="wl-yir-final-stat"><strong>{review.averageRating === null ? '—' : review.averageRating.toFixed(1)}</strong><span>avg rating</span></div>
                    <div className="wl-yir-final-stat"><strong>{review.topGenre ?? '—'}</strong><span>top genre</span></div>
                    <div className="wl-yir-final-stat"><strong>{review.longestStreak}d</strong><span>longest streak</span></div>
                  </div>
                  {collage.length > 0 && (
                    <div className="wl-yir-final-collage">
                      {collage.map(({ movie }) => {
                        const poster = getPosterUrl(movie.poster_path, 'w342');
                        return (
                          <div key={movie.id} className="wl-yir-final-poster">
                            {poster && <img src={poster} alt="" />}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="wl-yir-final-footer">
                    <span className="wl-yir-final-brand">Watchlog</span>
                    <span style={{ color: 'rgba(243,240,250,0.55)', fontSize: 20 }}>
                      {review.mostWatchedMonth ? `Busiest month: ${review.mostWatchedMonth}` : ''}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="wl-yir-actions">
            <Button variant="primary" onClick={() => void downloadCard()} disabled={exporting !== null}>
              <Download size={15} aria-hidden="true" /> {exporting === 'image' ? 'Rendering…' : 'Download as image'}
            </Button>
            <Button variant="secondary" onClick={() => void copyCard()} disabled={exporting !== null}>
              <Copy size={15} aria-hidden="true" /> {copied ? 'Copied!' : exporting === 'copy' ? 'Copying…' : 'Copy to clipboard'}
            </Button>
          </div>
        </Slide>
      </div>
    </div>
  );
}
