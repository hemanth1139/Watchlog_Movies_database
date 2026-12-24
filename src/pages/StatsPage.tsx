import { useMemo } from 'react';
import { motion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BookOpen,
  CheckCheck,
  Clapperboard,
  Clock,
  Flame,
  Sparkles,
  Star,
  TrendingUp,
  Tv,
} from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import {
  episodesWatchedTotal,
  getLoggedMovies,
  mediaKindOf,
  ratingDistribution,
  titlesPerMonth,
  topGenres,
  totalEpisodesCount,
  typeSplit,
  yearInReview,
} from '../lib/stats';
import { summarizeWatches } from '../lib/logStats';
import { getSeriesStatus } from '../lib/episodes';
import { navigate } from '../lib/router';
import { EmptyState, PageHeading, StatCard } from '../components/ui';
import { AnimatedNumber, MOTION, usePrefersReducedMotion } from '../components/motion-primitives';
import './DetailDiaryStats.css';

function cssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

interface StatsPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist?: Record<string, string>;
  onOpenRecap?: () => void;
}

export default function StatsPage({ movies, watchLog, watchlist = {}, onOpenRecap }: StatsPageProps) {
  const reducedMotion = usePrefersReducedMotion();

  const logged = useMemo(
    () => getLoggedMovies(movies, watchLog, watchlist),
    [movies, watchLog, watchlist]
  );

  const summary = useMemo(() => summarizeWatches(logged), [logged]);
  const totalHours = summary.hours;

  const distribution = useMemo(
    () => ratingDistribution(logged),
    [logged]
  );
  const genres = useMemo(() => topGenres(logged, 8), [logged]);
  const maxGenreCount = genres[0]?.count ?? 1;
  const monthly = useMemo(() => titlesPerMonth(logged, 12), [logged]);
  const split = useMemo(() => typeSplit(logged).filter((s) => s.count > 0), [logged]);
  const review = useMemo(() => yearInReview(logged), [logged]);
  const streak = summary.streak;
  const moviesWatched = split.find((s) => s.kind === 'movie')?.count ?? 0;
  const completedSeries = logged.filter(({ movie, entry }) => {
    if (mediaKindOf(movie) !== 'series' || entry.statusOverride === 'dropped') return false;
    const status = getSeriesStatus(movie, entry);
    if (status === 'completed') return true;
    const hasExplicitEpisodes = Object.values(entry.episodes ?? {}).some((ep) => ep.watched);
    return !hasExplicitEpisodes && entry.watchedSeasons.length === 0;
  }).length;
  const avg = summary.averageRating;
  const ratedCount = logged.filter(({ entry }) => entry.rating > 0).length;
  const episodesWatched = episodesWatchedTotal(logged);
  const episodesTotal = logged.reduce((sum, { movie }) => sum + totalEpisodesCount(movie), 0);

  const theme = useMemo(() => ({
    accent: cssVar('--active-bg', '#5B3A66'),
    marigold: cssVar('--rating', '#B7791F'),
    accentSoft: cssVar('--accent-2-rgb', '91, 58, 102'),
    muted: cssVar('--text-muted', '#6B5870'),
    surface: cssVar('--surface', '#FBF9FD'),
    border: cssVar('--border', '#E2D9E9'),
    text: cssVar('--text', '#2A1B2E'),
  }), []);
  const { accent, marigold, accentSoft, muted } = theme;
  const tooltipStyle = {
    backgroundColor: theme.surface,
    border: `1px solid ${theme.border}`,
    borderRadius: 12,
    color: theme.text,
    fontSize: 13,
  };
  const gridStroke = 'rgba(42, 27, 46, 0.08)';
  const cursorFill = `rgba(${accentSoft},0.08)`;

  const handleOpenRecap = () => {
    if (onOpenRecap) onOpenRecap();
    else navigate('/wrapped');
  };

  if (!logged.length) {
    return (
      <div className="wl-page">
        <PageHeading title="Stats" subtitle="Your viewing analytics" />
        <EmptyState
          icon={<BookOpen size={40} />}
          title="No stats yet"
          message="Log a few watches and your analytics will appear here."
        />
      </div>
    );
  }

  return (
    <div className="wl-page">
      <PageHeading title="Stats" count={logged.length} subtitle="Your viewing analytics" />

      {/* Headline metric + 6 summary stats side-by-side on desktop */}
      <div className="wl-stats-top-grid">
        <motion.section
          className="wl-stats-hero"
          aria-label="Total hours watched"
          initial={reducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: MOTION.duration.base, ease: MOTION.ease }}
        >
          <div>
            <p className="wl-stats-hero-eyebrow">
              <Clock size={14} aria-hidden="true" /> Total time watched
            </p>
            <h2 className="wl-stats-hero-number">
              <AnimatedNumber value={totalHours} />
              <span className="wl-stats-hero-unit">{totalHours === 1 ? 'hour' : 'hours'}</span>
            </h2>
            <p className="wl-stats-hero-sub">
              Across {moviesWatched} {moviesWatched === 1 ? 'movie' : 'movies'} &amp; {episodesWatched}{' '}
              {episodesWatched === 1 ? 'episode' : 'episodes'}
            </p>
          </div>

          <button type="button" className="wl-stats-recap-btn" onClick={handleOpenRecap}>
            <Sparkles size={16} aria-hidden="true" /> Open Recap
          </button>
        </motion.section>

        {/* Streak & summary strip */}
        <div className="wl-stats-streak-strip">
          <StatCard
            icon={<Flame size={18} />}
            label="Current streak"
            value={`${streak} ${streak === 1 ? 'day' : 'days'}`}
          />
          <StatCard icon={<Clapperboard size={18} />} label="Movies watched" value={moviesWatched} />
          <StatCard icon={<CheckCheck size={18} />} label="Series completed" value={completedSeries} />
          <StatCard
            icon={<Tv size={18} />}
            label="Episodes watched"
            value={episodesWatched}
            hint={episodesTotal ? `of ~${episodesTotal} total` : undefined}
          />
          <StatCard
            icon={<Star size={18} />}
            label="Average rating"
            value={avg === null ? '—' : `${avg.toFixed(1)} / 5`}
            hint={ratedCount > 0 ? `from ${ratedCount} ${ratedCount === 1 ? 'title' : 'titles'}` : undefined}
          />
          <StatCard icon={<TrendingUp size={18} />} label="This year" value={review.titles} hint={`${review.year}`} />
        </div>
      </div>

      {/* Charts */}
      <div className="wl-stats-grid-2">
        <section className="wl-chart-card-matinee" aria-labelledby="genres-heading">
          <h2 id="genres-heading" className="wl-chart-title">Top genres</h2>
          {genres.length === 0 ? (
            <p className="wl-empty-inline">No genre data yet.</p>
          ) : (
            <div className="wl-genre-bars">
              {genres.map((g, idx) => {
                const pct = Math.round((g.count / maxGenreCount) * 100);
                return (
                  <div key={g.genre} className="wl-genre-bar-row">
                    <span className="wl-genre-bar-label" title={g.genre}>{g.genre}</span>
                    <div className="wl-genre-bar-track">
                      <motion.div
                        className="wl-genre-bar-fill"
                        initial={reducedMotion ? false : { width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{
                          duration: MOTION.duration.slow,
                          delay: reducedMotion ? 0 : idx * 0.04,
                          ease: MOTION.ease,
                        }}
                      />
                    </div>
                    <span className="wl-genre-bar-count">{g.count}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="wl-chart-card-matinee" aria-labelledby="monthly-heading">
          <h2 id="monthly-heading" className="wl-chart-title">Monthly activity</h2>
          <div className="wl-chart">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={monthly} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke} vertical={false} />
                <XAxis dataKey="label" tick={{ fill: muted, fontSize: 11 }} axisLine={false} tickLine={false} interval={1} />
                <YAxis tick={{ fill: muted, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: cursorFill }} />
                <Bar
                  dataKey="count"
                  fill={accent}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={26}
                  isAnimationActive={!reducedMotion}
                  animationDuration={550}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="wl-chart-card-matinee" aria-labelledby="ratings-heading" style={{ gridColumn: '1 / -1' }}>
          <h2 id="ratings-heading" className="wl-chart-title">Rating distribution</h2>
          <div className="wl-chart">
            <ResponsiveContainer width="100%" height={155}>
              <BarChart data={distribution} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke} vertical={false} />
                <XAxis dataKey="rating" tick={{ fill: muted, fontSize: 12 }} axisLine={false} tickLine={false} interval={0} />
                <YAxis tick={{ fill: muted, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: cursorFill }} />
                <Bar
                  dataKey="count"
                  fill={marigold}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={!reducedMotion}
                  animationDuration={550}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
}
