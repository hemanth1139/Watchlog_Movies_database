import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toPng } from 'html-to-image';
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Download,
  Flame,
  List,
  Share2,
  Sparkles,
  Star,
  Tv,
  X,
} from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import {
  computeWrapped,
  hasEnoughWrappedData,
  wrappedCandidateYears,
  type WrappedStats,
  type WrappedTitleRef,
} from '../lib/wrapped';
import { getWrappedSnapshot, listWrappedSnapshots, saveWrappedSnapshot, type WrappedSnapshotMeta } from '../lib/wrappedApi';
import { getPosterUrl, type PosterSize } from '../lib/tmdb';
import { navigate } from '../lib/router';
import { ConfirmDialog } from '../components/overlays';
import { usePrefersReducedMotion } from '../components/motion-primitives';
import { Button, EmptyState, PageHeading } from '../components/ui';

/* --------------------------------- helpers --------------------------------- */

function yearFromPath(): number | null {
  const m = window.location.pathname.match(/\/wrapped\/(\d{4})/);
  return m ? Number(m[1]) : null;
}

function isArchivePath(): boolean {
  return window.location.pathname.replace(/\/+$/, '') === '/wrapped';
}

function unlockedForYear(year: number, now = new Date()): boolean {
  if (year === now.getFullYear()) return now.getMonth() === 11 && now.getDate() === 31;
  if (year === now.getFullYear() - 1) return now.getMonth() === 0;
  return true; // archived years are always viewable
}

function useCountUp(target: number, duration = 550): number {
  const reduced = usePrefersReducedMotion();
  const [value, setValue] = useState(reduced ? target : 0);
  useEffect(() => {
    if (reduced) { setValue(target); return; }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, reduced]);
  return value;
}

function BigNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const n = useCountUp(value);
  return <span className="wl-wrapped-big">{n.toLocaleString()}{suffix}</span>;
}

function Poster({ path, size = 'w342', className = '' }: { path?: string; size?: PosterSize; className?: string }) {
  const url = path ? getPosterUrl(path, size) : undefined;
  if (!url) return <span className={`wl-wrapped-poster-fallback ${className}`} aria-hidden="true"><Clapperboard size={22} /></span>;
  return <img className={className} src={url} alt="" crossOrigin="anonymous" loading="lazy" />;
}

function TitleCard({ title, rating }: { title: WrappedTitleRef; rating?: number }) {
  return (
    <div className="wl-wrapped-titlecard">
      <div className="wl-wrapped-titlecard-poster">
        <Poster path={title.backdrop_path ?? title.poster_path} size="w780" />
      </div>
      <p className="wl-wrapped-kicker">{title.franchise ?? 'Featured'}</p>
      <h3 className="wl-wrapped-titlecard-title">{title.title}</h3>
      <p className="wl-wrapped-titlecard-meta">
        {title.release_year ? `${title.release_year} · ` : ''}
        <Star size={13} aria-hidden="true" /> {(rating ?? title.rating).toFixed(1)} / 5
      </p>
    </div>
  );
}

/* --------------------------------- slides ---------------------------------- */

type SlideId =
  | 'intro' | 'totals' | 'time' | 'busiest' | 'genres' | 'franchise'
  | 'movie' | 'series' | 'toprated' | 'ratings' | 'binge' | 'runtimes'
  | 'oldest' | 'completion' | 'personality' | 'final';

interface SlideDef {
  id: SlideId;
  label: string;
  node: ReactNode;
}

function buildSlides(stats: WrappedStats): SlideDef[] {
  const s = stats;
  const slides: SlideDef[] = [];

  slides.push({
    id: 'intro',
    label: `${s.year} Wrapped intro`,
    node: (
      <div className="wl-wrapped-slide wl-wrapped-intro">
        <p className="wl-wrapped-kicker"><Sparkles size={14} aria-hidden="true" /> WATCHLOG WRAPPED</p>
        <h2 className="wl-wrapped-year">{s.year}</h2>
        <p className="wl-wrapped-sub">
          {s.totals.titles} {s.totals.titles === 1 ? 'title' : 'titles'} logged
          {s.totals.episodes > 0 ? ` · ${s.totals.episodes} episodes` : ''}
        </p>
        <p className="wl-wrapped-personality-teaser">{s.personality.title}</p>
      </div>
    ),
  });

  slides.push({
    id: 'totals',
    label: 'Totals',
    node: (
      <div className="wl-wrapped-slide">
        <p className="wl-wrapped-kicker">The year in numbers</p>
        <div className="wl-wrapped-stat-row">
          <div><BigNumber value={s.totals.movies} /><span>movies</span></div>
          <div><BigNumber value={s.totals.series} /><span>series</span></div>
          <div><BigNumber value={s.totals.episodes} /><span>episodes</span></div>
        </div>
        {s.previousYear && (
          <p className="wl-wrapped-delta">
            vs {s.year - 1}: {s.totals.titles >= s.previousYear.titles ? '+' : ''}{s.totals.titles - s.previousYear.titles} titles
            {s.totals.episodes !== s.previousYear.episodes ? ` · ${s.totals.episodes - s.previousYear.episodes >= 0 ? '+' : ''}${s.totals.episodes - s.previousYear.episodes} episodes` : ''}
          </p>
        )}
      </div>
    ),
  });

  if (s.totals.hours > 0) {
    slides.push({
      id: 'time',
      label: 'Total watch time',
      node: (
        <div className="wl-wrapped-slide wl-wrapped-center">
          <p className="wl-wrapped-kicker">Total watch time</p>
          <BigNumber value={Math.round(s.totals.hours)} suffix="h" />
          <p className="wl-wrapped-sub">≈ {s.totals.days} days of non-stop watching</p>
        </div>
      ),
    });
  }

  if (s.busiestMonth && s.busiestMonth.count > 0) {
    const max = Math.max(...s.monthly.map((m) => m.count), 1);
    slides.push({
      id: 'busiest',
      label: 'Busiest month',
      node: (
        <div className="wl-wrapped-slide">
          <p className="wl-wrapped-kicker">Busiest month</p>
          <h3 className="wl-wrapped-headline">{s.busiestMonth.label} was your month</h3>
          <div className="wl-wrapped-bars" role="img" aria-label={`Watches per month, busiest ${s.busiestMonth.label}`}>
            {s.monthly.map((m) => (
              <div key={m.month} className="wl-wrapped-bar-col">
                <div className="wl-wrapped-bar-track">
                  <div className="wl-wrapped-bar" style={{ height: `${Math.max(4, (m.count / max) * 100)}%` }} />
                </div>
                <span>{m.label}</span>
              </div>
            ))}
          </div>
        </div>
      ),
    });
  }

  if (s.topGenres.length) {
    const maxGenre = s.topGenres[0].count;
    slides.push({
      id: 'genres',
      label: 'Top genres',
      node: (
        <div className="wl-wrapped-slide">
          <p className="wl-wrapped-kicker">Your taste</p>
          <h3 className="wl-wrapped-headline">Top genres</h3>
          <ul className="wl-wrapped-genre-list">
            {s.topGenres.map((g) => (
              <li key={g.genre}>
                <div className="wl-wrapped-genre-row">
                  <span>{g.genre}</span>
                  <span>{g.count} · {g.share}%</span>
                </div>
                <div className="wl-wrapped-bar-track wl-wrapped-bar-track-flat">
                  <div className="wl-wrapped-bar wl-wrapped-bar-flat" style={{ width: `${(g.count / maxGenre) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ),
    });
  }

  if (s.topFranchise) {
    slides.push({
      id: 'franchise',
      label: 'Top franchise',
      node: (
        <div className="wl-wrapped-slide wl-wrapped-center">
          <p className="wl-wrapped-kicker">Franchise faithful</p>
          <h3 className="wl-wrapped-headline wl-wrapped-headline-lg">{s.topFranchise.name}</h3>
          <p className="wl-wrapped-sub"><BigNumber value={s.topFranchise.count} /> titles from this universe</p>
        </div>
      ),
    });
  }

  if (s.movieOfYear) {
    slides.push({
      id: 'movie',
      label: 'Movie of the year',
      node: (
        <div className="wl-wrapped-slide wl-wrapped-center">
          <p className="wl-wrapped-kicker"><Clapperboard size={14} aria-hidden="true" /> MOVIE OF THE YEAR</p>
          <TitleCard title={s.movieOfYear} />
        </div>
      ),
    });
  }

  if (s.seriesOfYear) {
    slides.push({
      id: 'series',
      label: 'Series of the year',
      node: (
        <div className="wl-wrapped-slide wl-wrapped-center">
          <p className="wl-wrapped-kicker"><Tv size={14} aria-hidden="true" /> SERIES OF THE YEAR</p>
          <TitleCard title={s.seriesOfYear} />
        </div>
      ),
    });
  }

  if (s.topRated.length) {
    slides.push({
      id: 'toprated',
      label: 'Top rated titles',
      node: (
        <div className="wl-wrapped-slide">
          <p className="wl-wrapped-kicker">Critics choice</p>
          <h3 className="wl-wrapped-headline">Your top rated</h3>
          <div className="wl-wrapped-poster-row">
            {s.topRated.map((t) => (
              <figure key={t.id} className="wl-wrapped-poster-item">
                <Poster path={t.poster_path} />
                <figcaption>{t.title}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      ),
    });
  }

  if (s.ratingStats.average !== null) {
    slides.push({
      id: 'ratings',
      label: 'Rating personality',
      node: (
        <div className="wl-wrapped-slide wl-wrapped-center">
          <p className="wl-wrapped-kicker">Rating personality</p>
          <BigNumber value={Math.round(s.ratingStats.average * 10)} suffix="" />
          <p className="wl-wrapped-sub">/ 5 average · {s.ratingStats.label}</p>
          {s.ratingStats.fiveStar > 0 && (
            <p className="wl-wrapped-sub"><Flame size={13} aria-hidden="true" /> {s.ratingStats.fiveStar} five-star {s.ratingStats.fiveStar === 1 ? 'rating' : 'ratings'}</p>
          )}
        </div>
      ),
    });
  }

  if (s.biggestBingeDay) {
    slides.push({
      id: 'binge',
      label: 'Biggest binge day',
      node: (
        <div className="wl-wrapped-slide wl-wrapped-center">
          <p className="wl-wrapped-kicker">Peak binge</p>
          <h3 className="wl-wrapped-headline wl-wrapped-headline-lg">{s.biggestBingeDay.label}</h3>
          <p className="wl-wrapped-sub"><BigNumber value={s.biggestBingeDay.count} /> watches in a single day</p>
        </div>
      ),
    });
  }

  if (s.longestMovie || s.shortestMovie) {
    slides.push({
      id: 'runtimes',
      label: 'Longest and shortest',
      node: (
        <div className="wl-wrapped-slide">
          <p className="wl-wrapped-kicker">Runtime range</p>
          <h3 className="wl-wrapped-headline">Longest vs shortest</h3>
          <div className="wl-wrapped-duo">
            {s.longestMovie && <TitleCard title={s.longestMovie} rating={s.longestMovie.rating} />}
            {s.shortestMovie && <TitleCard title={s.shortestMovie} rating={s.shortestMovie.rating} />}
          </div>
        </div>
      ),
    });
  }

  if (s.oldestMovie || s.decades.length) {
    slides.push({
      id: 'oldest',
      label: 'Oldest movie and decades',
      node: (
        <div className="wl-wrapped-slide">
          <p className="wl-wrapped-kicker">Then and now</p>
          <h3 className="wl-wrapped-headline">Oldest pickup</h3>
          {s.oldestMovie && <TitleCard title={s.oldestMovie} rating={s.oldestMovie.rating} />}
          {s.decades.length > 0 && (
            <div className="wl-wrapped-decades" role="img" aria-label="Titles by decade">
              {s.decades.map((d) => (
                <span key={d.decade} className="wl-wrapped-decade">{d.decade}s · {d.count}</span>
              ))}
            </div>
          )}
        </div>
      ),
    });
  }

  if (s.seriesCompleted > 0 || s.seriesDropped > 0) {
    slides.push({
      id: 'completion',
      label: 'Series completion',
      node: (
        <div className="wl-wrapped-slide wl-wrapped-center">
          <p className="wl-wrapped-kicker">Series report card</p>
          <div className="wl-wrapped-stat-row">
            <div><BigNumber value={s.seriesCompleted} /><span>completed</span></div>
            <div><BigNumber value={s.seriesDropped} /><span>dropped</span></div>
          </div>
        </div>
      ),
    });
  }

  slides.push({
    id: 'personality',
    label: 'Watcher personality',
    node: (
      <div className="wl-wrapped-slide wl-wrapped-center">
        <p className="wl-wrapped-kicker">Watcher personality</p>
        <h3 className="wl-wrapped-headline wl-wrapped-headline-xl">{s.personality.title}</h3>
        <p className="wl-wrapped-sub">{s.personality.reason}</p>
      </div>
    ),
  });

  slides.push({
    id: 'final',
    label: 'Summary',
    node: (
      <div className="wl-wrapped-slide wl-wrapped-final">
        <p className="wl-wrapped-kicker">WATCHLOG WRAPPED {s.year}</p>
        <h3 className="wl-wrapped-headline wl-wrapped-headline-lg">{s.year}, wrapped.</h3>
        <div className="wl-wrapped-final-stats">
          <div><strong>{s.totals.titles}</strong><span>titles</span></div>
          <div><strong>{Math.round(s.totals.hours)}h</strong><span>watch time</span></div>
          <div><strong>{s.topGenres[0]?.genre ?? '—'}</strong><span>top genre</span></div>
          <div><strong>{s.personality.title}</strong><span>watcher type</span></div>
        </div>
        {s.topRated.length > 0 && (
          <div className="wl-wrapped-poster-row wl-wrapped-poster-row-sm">
            {s.topRated.slice(0, 5).map((t) => <Poster key={t.id} path={t.poster_path} />)}
          </div>
        )}
        <p className="wl-wrapped-brand">Watchlog Wrapped · {s.year}</p>
      </div>
    ),
  });

  return slides;
}

/* ------------------------------- Story player ------------------------------- */

function WrappedStory({
  stats,
  preview,
  onClose,
  onRegenerate,
  canRegenerate,
}: {
  stats: WrappedStats;
  preview: boolean;
  onClose: () => void;
  onRegenerate?: () => void;
  canRegenerate: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const slides = useMemo(() => buildSlides(stats), [stats]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [listView, setListView] = useState(false);
  const [sharing, setSharing] = useState(false);
  const slideRef = useRef<HTMLDivElement>(null);
  const holdTimer = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const slide = slides[index];

  const go = useCallback((delta: number) => {
    setIndex((i) => Math.min(slides.length - 1, Math.max(0, i + delta)));
  }, [slides.length]);

  // Auto-advance every 6s; pause on hidden tab or manual pause.
  useEffect(() => {
    if (paused || reduced || slides.length < 2) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % slides.length);
    }, 6000);
    return () => window.clearInterval(id);
  }, [paused, reduced, slides.length]);

  // Keyboard: arrows + Esc.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onClose]);

  // Lock body scroll.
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

  // Preload next slide backdrop/posters.
  useEffect(() => {
    const next = slides[(index + 1) % slides.length];
    void next;
  }, [index, slides]);

  const clearHold = () => {
    if (holdTimer.current) { window.clearTimeout(holdTimer.current); holdTimer.current = null; }
  };
  const startHold = () => {
    clearHold();
    holdTimer.current = window.setTimeout(() => setPaused(true), 350);
  };
  const endHold = () => { clearHold(); setPaused(false); };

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
    if (dy > 90) { onClose(); return; }
    if (Math.abs(dy) > 24) return; // it was a swipe, not a tap
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    if (x < 0.34) go(-1); else go(1);
  };

  const share = async () => {
    const node = slideRef.current;
    if (!node || sharing) return;
    setSharing(true);
    try {
      const dataUrl = await toPng(node, {
        width: 1080,
        height: 1920,
        pixelRatio: 1,
        cacheBust: true,
        backgroundColor: '#0B0A08',
      });
      const blob = await (await fetch(dataUrl)).blob();
      const file = new File([blob], `watchlog-wrapped-${stats.year}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `Watchlog Wrapped ${stats.year}` });
      } else {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `watchlog-wrapped-${stats.year}.png`;
        a.click();
      }
    } catch {
      // User cancelled share or canvas failed — ignore.
    } finally {
      setSharing(false);
    }
  };

  const backdropUrl = stats.backdropPath ? getPosterUrl(stats.backdropPath, 'w780') : undefined;

  return (
    <div className="wl-wrapped-overlay" role="dialog" aria-modal="true" aria-label={`${stats.year} Watchlog Wrapped`}>
      <div className="wl-wrapped-backdrop" style={backdropUrl ? { backgroundImage: `url(${backdropUrl})` } : undefined} aria-hidden="true" />
      <div className="wl-wrapped-stage">
        <div className="wl-wrapped-progress" role="progressbar" aria-valuemin={1} aria-valuemax={slides.length} aria-valuenow={index + 1} aria-label="Slide progress">
          {slides.map((s, i) => (
            <span key={s.id} className={`wl-wrapped-seg ${i < index ? 'wl-wrapped-seg-done' : ''} ${i === index ? 'wl-wrapped-seg-active' : ''}`} />
          ))}
        </div>

        <div className="wl-wrapped-topbar">
          {preview && <span className="wl-wrapped-preview-badge">Preview</span>}
          <div className="wl-wrapped-topbar-actions">
            <button type="button" className="wl-icon-btn" onClick={() => setListView(true)} aria-label="View stats as list">
              <List size={17} />
            </button>
            {canRegenerate && onRegenerate && (
              <button type="button" className="wl-icon-btn" onClick={onRegenerate} aria-label="Regenerate Wrapped">
                <Download size={17} />
              </button>
            )}
            <button type="button" className="wl-icon-btn" onClick={share} disabled={sharing} aria-label="Share this slide">
              <Share2 size={17} />
            </button>
            <button type="button" className="wl-icon-btn" onClick={onClose} aria-label="Close Wrapped">
              <X size={18} />
            </button>
          </div>
        </div>

        {listView ? (
          <div className="wl-wrapped-list">
            <h2 className="wl-wrapped-list-title">{stats.year} Wrapped — all stats</h2>
            <dl>
              <div><dt>Titles</dt><dd>{stats.totals.titles} ({stats.totals.movies} movies · {stats.totals.series} series)</dd></div>
              <div><dt>Episodes</dt><dd>{stats.totals.episodes}</dd></div>
              <div><dt>Watch time</dt><dd>{stats.totals.hours} hours ≈ {stats.totals.days} days</dd></div>
              <div><dt>Busiest month</dt><dd>{stats.busiestMonth ? `${stats.busiestMonth.label} (${stats.busiestMonth.count})` : '—'}</dd></div>
              <div><dt>Top genres</dt><dd>{stats.topGenres.map((g) => `${g.genre} ${g.share}%`).join(', ') || '—'}</dd></div>
              <div><dt>Top franchise</dt><dd>{stats.topFranchise ? `${stats.topFranchise.name} (${stats.topFranchise.count})` : '—'}</dd></div>
              <div><dt>Movie of the year</dt><dd>{stats.movieOfYear ? `${stats.movieOfYear.title} (${stats.movieOfYear.rating.toFixed(1)})` : '—'}</dd></div>
              <div><dt>Series of the year</dt><dd>{stats.seriesOfYear ? `${stats.seriesOfYear.title} (${stats.seriesOfYear.rating.toFixed(1)})` : '—'}</dd></div>
              <div><dt>Average rating</dt><dd>{stats.ratingStats.average ?? '—'} ({stats.ratingStats.label})</dd></div>
              <div><dt>Biggest binge day</dt><dd>{stats.biggestBingeDay ? `${stats.biggestBingeDay.label} — ${stats.biggestBingeDay.count} watches` : '—'}</dd></div>
              <div><dt>Longest movie</dt><dd>{stats.longestMovie?.title ?? '—'}</dd></div>
              <div><dt>Shortest movie</dt><dd>{stats.shortestMovie?.title ?? '—'}</dd></div>
              <div><dt>Oldest movie</dt><dd>{stats.oldestMovie ? `${stats.oldestMovie.title} (${stats.oldestMovie.release_year})` : '—'}</dd></div>
              <div><dt>Series completed / dropped</dt><dd>{stats.seriesCompleted} / {stats.seriesDropped}</dd></div>
              <div><dt>Watcher personality</dt><dd>{stats.personality.title} — {stats.personality.reason}</dd></div>
              {stats.previousYear && <div><dt>vs {stats.year - 1}</dt><dd>{stats.previousYear.titles} titles · {stats.previousYear.episodes} episodes · {stats.previousYear.hours}h</dd></div>}
            </dl>
            <Button variant="secondary" onClick={() => setListView(false)}>Back to story</Button>
          </div>
        ) : (
          <>
            <div
              key={slide.id}
              ref={slideRef}
              className={`wl-wrapped-slide-wrap ${reduced ? '' : 'wl-wrapped-slide-anim'}`}
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp}
              onPointerCancel={endHold}
              onPointerLeave={endHold}
            >
              {slide.node}
            </div>

            <div className="wl-wrapped-nav">
              <button type="button" className="wl-wrapped-nav-btn" onClick={() => go(-1)} disabled={index === 0} aria-label="Previous slide">
                <ChevronLeft size={20} />
              </button>
              <span className="wl-wrapped-counter">{index + 1} / {slides.length}</span>
              <button type="button" className="wl-wrapped-nav-btn" onClick={() => go(1)} disabled={index === slides.length - 1} aria-label="Next slide">
                <ChevronRight size={20} />
              </button>
            </div>
            <p className="wl-wrapped-hint">Tap right for next · hold to pause · swipe down to close</p>
          </>
        )}
      </div>
      <div className="wl-sr-only" aria-live="polite">{listView ? 'Stats list' : slide?.label}</div>
      {paused && <div className="wl-wrapped-paused" aria-hidden="true">Paused</div>}
    </div>
  );
}

/* --------------------------------- page ------------------------------------ */

interface WrappedPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
}

export default function WrappedPage({ movies, watchLog }: WrappedPageProps) {
  const archive = isArchivePath();
  const yearParam = yearFromPath();
  const preview = new URLSearchParams(window.location.search).get('preview') === '1';
  const currentYear = new Date().getFullYear();

  const [snapshots, setSnapshots] = useState<WrappedSnapshotMeta[]>([]);
  const [snapshot, setSnapshot] = useState<WrappedStats | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const savedRef = useRef(false);

  const data = useMemo(() => ({ movies, watchLog }), [movies, watchLog]);

  // Archive list.
  useEffect(() => {
    if (!archive) return;
    let cancelled = false;
    void listWrappedSnapshots().then((rows) => {
      if (!cancelled) setSnapshots(rows ?? []);
    });
    return () => { cancelled = true; };
  }, [archive]);

  // Story: load or compute the snapshot for the requested year.
  useEffect(() => {
    if (archive || yearParam === null) return;
    let cancelled = false;
    setLoading(true);
    savedRef.current = false;
    void (async () => {
      const existing = await getWrappedSnapshot(yearParam);
      if (cancelled) return;
      if (existing?.stats) {
        setSnapshot(existing.stats);
        setGeneratedAt(existing.generated_at);
        setLoading(false);
        return;
      }
      const computed = computeWrapped(yearParam, data);
      if (computed.totals.titles < 5) {
        setSnapshot(computed); // page renders the "not enough data" state
        setLoading(false);
        return;
      }
      // First open: persist the snapshot so numbers stay stable.
      setSnapshot(computed);
      setGeneratedAt(null);
      setLoading(false);
      if (!savedRef.current) {
        savedRef.current = true;
        void saveWrappedSnapshot(yearParam, computed).then((res) => {
          if (res?.saved) setSnapshots((s) => s.some((x) => x.year === yearParam) ? s : [...s, { year: yearParam, generated_at: new Date().toISOString() }]);
        });
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archive, yearParam, movies, watchLog]);

  const regenerate = useCallback(() => {
    if (yearParam === null || yearParam !== currentYear) return;
    const computed = computeWrapped(yearParam, data);
    void saveWrappedSnapshot(yearParam, computed).then((res) => {
      if (res?.saved) {
        setSnapshot(computed);
        setGeneratedAt(new Date().toISOString());
      }
    });
    setConfirmRegen(false);
  }, [yearParam, currentYear, data]);

  /* ------------------------------ Archive view ----------------------------- */

  if (archive) {
    const candidateYears = wrappedCandidateYears(data, currentYear);
    const years = [...new Set([...snapshots.map((s) => s.year), ...candidateYears])].sort((a, b) => b - a);
    const metaFor = (y: number) => snapshots.find((s) => s.year === y);

    return (
      <div className="wl-page">
        <PageHeading title="Wrapped" subtitle="Your year-in-review story archive" />
        {years.length === 0 ? (
          <EmptyState
            icon={<Sparkles size={40} />}
            title="No Wrapped yet"
            message="Wrapped unlocks on Dec 31. Keep logging — your first story is already being written."
          />
        ) : (
          <div className="wl-wrapped-archive">
            {years.map((y) => {
              const meta = metaFor(y);
              const ready = meta !== undefined || hasEnoughWrappedData(y, data);
              return (
                <button
                  key={y}
                  type="button"
                  className="wl-wrapped-archive-card"
                  onClick={() => navigate(`/wrapped/${y}`)}
                  disabled={!ready}
                >
                  <span className="wl-wrapped-archive-year">{y}</span>
                  <span className="wl-wrapped-archive-meta">
                    {ready ? (meta ? `Generated ${new Date(meta.generated_at).toLocaleDateString()}` : 'Ready to generate') : 'Not enough data'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  /* ------------------------------- Story view ------------------------------- */

  if (yearParam === null) {
    return (
      <div className="wl-page">
        <PageHeading title="Wrapped" subtitle="Pick a year from the archive" />
        <Button variant="secondary" onClick={() => navigate('/wrapped')}>Open archive</Button>
      </div>
    );
  }

  const locked = !preview && !unlockedForYear(yearParam) && snapshot === null;

  if (loading) {
    return (
      <div className="wl-page wl-wrapped-loading">
        <div className="wl-skeleton wl-wrapped-skeleton" />
        <p>Loading your {yearParam} Wrapped…</p>
      </div>
    );
  }

  if (locked) {
    return (
      <div className="wl-page">
        <EmptyState
          icon={<Sparkles size={40} />}
          title={`${yearParam} Wrapped isn't available yet`}
          message="Wrapped unlocks on December 31 and stays available through January. Check the archive later."
        />
        <Button variant="secondary" onClick={() => navigate('/wrapped')}>Back to archive</Button>
      </div>
    );
  }

  if (!snapshot || snapshot.totals.titles < 5) {
    return (
      <div className="wl-page">
        <EmptyState
          icon={<Sparkles size={40} />}
          title="Not enough data for a Wrapped yet"
          message={`You need at least 5 logged titles in ${yearParam} to generate a Wrapped. Keep watching!`}
        />
        <Button variant="secondary" onClick={() => navigate('/wrapped')}>Back to archive</Button>
      </div>
    );
  }

  return (
    <>
      <WrappedStory
        stats={snapshot}
        preview={preview}
        onClose={() => navigate('/wrapped')}
        onRegenerate={() => setConfirmRegen(true)}
        canRegenerate={yearParam === currentYear}
      />
      <ConfirmDialog
        isOpen={confirmRegen}
        title={`Regenerate ${yearParam} Wrapped?`}
        message="This recomputes the story from your current logs and replaces the saved snapshot."
        confirmLabel="Regenerate"
        danger={false}
        onConfirm={regenerate}
        onCancel={() => setConfirmRegen(false)}
      />
      {generatedAt && <span className="wl-sr-only">Snapshot generated {generatedAt}</span>}
    </>
  );
}
