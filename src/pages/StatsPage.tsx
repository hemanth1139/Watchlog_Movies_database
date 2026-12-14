import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BookOpen, CalendarDays, CheckCheck, Clapperboard, Flame, Star, TrendingUp, Tv } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import {
  averageRating,
  currentStreakDays,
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
import { getSeriesStatus } from '../lib/episodes';
import { getPosterUrl } from '../lib/tmdb';
import { PageHeading, StatCard, EmptyState } from '../components/ui';

function cssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

interface StatsPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist?: Record<string, string>;
}

export default function StatsPage({ movies, watchLog, watchlist = {} }: StatsPageProps) {
  const logged = useMemo(() => getLoggedMovies(movies, watchLog, watchlist), [movies, watchLog, watchlist]);
  const distribution = useMemo(() => ratingDistribution(logged).filter((d) => d.count > 0), [logged]);
  const genres = useMemo(() => topGenres(logged, 8), [logged]);
  const monthly = useMemo(() => titlesPerMonth(logged, 12), [logged]);
  const split = useMemo(() => typeSplit(logged).filter((s) => s.count > 0), [logged]);
  const review = useMemo(() => yearInReview(logged), [logged]);
  const streak = currentStreakDays(logged);
  const moviesWatched = split.find((s) => s.kind === 'movie')?.count ?? 0;
  const completedSeries = logged.filter(
    ({ movie, entry }) => mediaKindOf(movie) === 'series' && getSeriesStatus(movie, entry) === 'completed'
  ).length;
  const avg = averageRating(logged);
  const episodesWatched = episodesWatchedTotal(logged);
  const episodesTotal = logged.reduce((sum, { movie }) => sum + totalEpisodesCount(movie), 0);

  const accent = cssVar('--accent', '#C7A46A');
  const accentSoft = cssVar('--accent-rgb', '52,211,153');
  const muted = cssVar('--text-muted', '#A1A1AA');
  const pieColors = [1, 2, 3, 4, 5, 6].map((i) => cssVar(`--chart-${i}`, muted));
  const tooltipStyle = {
    backgroundColor: cssVar('--surface-2', '#222226'),
    border: `1px solid ${cssVar('--border', 'rgba(255,255,255,0.08)')}`,
    borderRadius: 12,
    color: cssVar('--text', '#F5F5F4'),
    fontSize: 12,
  };
  const gridStroke = 'rgba(255,255,255,0.06)';
  const cursorFill = `rgba(${accentSoft},0.06)`;
  const barSoft = `rgba(${accentSoft},0.35)`;

  if (!logged.length) {
    return (
      <div className="wl-page">
        <PageHeading title="Stats" subtitle="Your viewing analytics" />
        <EmptyState icon={<BookOpen size={40} />} title="No stats yet" message="Log a few watches and your analytics will appear here." />
      </div>
    );
  }

  return (
    <div className="wl-page">
      <div className="wl-stats-heading-row">
        <PageHeading title="Stats" count={logged.length} subtitle="Your viewing analytics" />
      </div>

      <div className="wl-stat-grid wl-stat-grid-4">
        <StatCard icon={<Flame size={18} />} label="Day streak" value={streak} hint={streak === 1 ? 'day' : 'days'} />
        <StatCard icon={<Clapperboard size={18} />} label="Movies watched" value={moviesWatched} />
        <StatCard icon={<CheckCheck size={18} />} label="Series completed" value={completedSeries} />
        <StatCard icon={<Tv size={18} />} label="Episodes watched" value={episodesWatched} hint={episodesTotal ? `of ~${episodesTotal} total` : undefined} className="wl-stat-wide" />
        <StatCard
          icon={<Star size={18} />}
          label="Average rating"
          value={avg === null ? '—' : `${avg.toFixed(1)} / 5`}
          className="wl-stat-wide"
        />
        <StatCard icon={<TrendingUp size={18} />} label="This year" value={review.titles} hint={`${review.year}`} />
      </div>

      <div className="wl-stats-grid">
        <div className="wl-chart-card" aria-labelledby="ratings-heading">
          <h2 id="ratings-heading" className="wl-chart-title">Rating distribution</h2>
          <div className="wl-chart">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={distribution} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke} vertical={false} />
                <XAxis dataKey="rating" tick={{ fill: muted, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: muted, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: cursorFill }} />
                <Bar dataKey="count" fill={accent} radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="wl-chart-card" aria-labelledby="split-heading">
          <h2 id="split-heading" className="wl-chart-title">Movies vs series vs anime</h2>
          <div className="wl-chart wl-chart-pie">
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={split}
                  dataKey="count"
                  nameKey="label"
                  innerRadius={52}
                  outerRadius={80}
                  paddingAngle={3}
                  stroke="none"
                  isAnimationActive={false}
                >
                  {split.map((entry, i) => (
                    <Cell key={entry.kind} fill={pieColors[i % pieColors.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="wl-legend">
            {split.map((s, i) => (
              <li key={s.kind}>
                <span className="wl-legend-dot" style={{ background: pieColors[i % pieColors.length] }} />
                {s.label} · {s.count}
              </li>
            ))}
          </ul>
        </div>

        <div className="wl-chart-card" aria-labelledby="genres-heading">
          <h2 id="genres-heading" className="wl-chart-title">Top genres</h2>
          <div className="wl-chart">
            <ResponsiveContainer width="100%" height={Math.max(220, genres.length * 34)}>
              <BarChart data={genres} layout="vertical" margin={{ top: 0, right: 12, left: 8, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke} horizontal={false} />
                <XAxis type="number" tick={{ fill: muted, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <YAxis type="category" dataKey="genre" width={110} tick={{ fill: muted, fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: cursorFill }} />
                <Bar dataKey="count" fill={barSoft} radius={[0, 6, 6, 0]} maxBarSize={18} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="wl-chart-card" aria-labelledby="monthly-heading">
          <h2 id="monthly-heading" className="wl-chart-title">Titles per month</h2>
          <div className="wl-chart">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={monthly} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke} vertical={false} />
                <XAxis dataKey="label" tick={{ fill: muted, fontSize: 10 }} axisLine={false} tickLine={false} interval={1} />
                <YAxis tick={{ fill: muted, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: cursorFill }} />
                <Bar dataKey="count" fill={accent} radius={[6, 6, 0, 0]} maxBarSize={26} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Year in review */}
      <div className="wl-review">
        <div className="wl-review-head">
          <div>
            <p className="wl-eyebrow"><CalendarDays size={13} aria-hidden="true" /> YEAR IN REVIEW</p>
            <h2 id="review-heading">{review.year}</h2>
          </div>
        </div>
        <div className="wl-review-grid">
          <div className="wl-review-stat"><strong>{review.titles}</strong><span>titles watched</span></div>
          <div className="wl-review-stat"><strong>{review.averageRating === null ? '—' : review.averageRating.toFixed(1)}</strong><span>average rating</span></div>
          <div className="wl-review-stat"><strong>{review.topGenre ?? '—'}</strong><span>top genre</span></div>
          <div className="wl-review-stat"><strong>{review.mostWatchedMonth ?? '—'}</strong><span>most active month</span></div>
        </div>
        {review.favorite && (
          <div className="wl-review-favorite">
            <span className="wl-review-favorite-poster">
              {getPosterUrl(review.favorite.movie.poster_path, 'w154') && (
                <img src={getPosterUrl(review.favorite.movie.poster_path, 'w154')} alt="" />
              )}
            </span>
            <div>
              <p className="wl-eyebrow">TOP RATED</p>
              <strong>{review.favorite.movie.title}</strong>
              <span>{review.favorite.entry.rating.toFixed(1)} / 5{review.favorite.entry.review ? ` — “${review.favorite.entry.review.slice(0, 80)}${review.favorite.entry.review.length > 80 ? '…' : ''}”` : ''}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
