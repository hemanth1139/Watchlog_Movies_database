import { useMemo, useState } from 'react';
import { BookOpen, CheckSquare, Sparkles } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { episodesWatchedCount, getLoggedMovies } from '../lib/stats';
import { KIND_LABELS, TYPE_FILTERS, kindOf, type TypeFilter } from '../lib/mediaKind';
import { monthLabel, watchDateLabel } from '../lib/dateLabel';
import { unratedCount } from '../lib/logStats';
import { getPosterUrl } from '../lib/tmdb';
import { RatingStars, EmptyState, PageHeading } from '../components/ui';
import { Chip } from '../components/ui';

interface LogbookPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist?: Record<string, string>;
  onMovieOpen: (movie: Movie) => void;
  onOpenBulkEdit?: () => void;
  onOpenQuickRate?: () => void;
}

export default function LogbookPage({
  movies,
  watchLog,
  watchlist = {},
  onMovieOpen,
  onOpenBulkEdit,
  onOpenQuickRate,
}: LogbookPageProps) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');

  const allLogged = useMemo(
    () => getLoggedMovies(movies, watchLog, watchlist),
    [movies, watchLog, watchlist]
  );

  const entries = useMemo(() => {
    return typeFilter === 'all'
      ? allLogged
      : allLogged.filter(({ movie }) => kindOf(movie) === typeFilter);
  }, [allLogged, typeFilter]);

  const unratedTotal = useMemo(() => unratedCount(entries), [entries]);

  const groups = useMemo(() => {
    const map = new Map<string, typeof entries>();
    for (const item of entries) {
      const key = item.entry.unknownDate || !item.entry.watchedDate ? 'unknown' : item.entry.watchedDate.slice(0, 7);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return [...map.entries()].sort((a, b) => {
      if (a[0] === 'unknown') return 1;
      if (b[0] === 'unknown') return -1;
      return b[0].localeCompare(a[0]);
    });
  }, [entries]);

  return (
    <div className="wl-page">
      <PageHeading title="Logbook" count={entries.length} subtitle="Your viewing diary, newest first" />

      <div className="wl-filter-row wl-logbook-filters">
        <div className="wl-chip-row" role="group" aria-label="Filter by type">
          {TYPE_FILTERS.map((f) => (
            <Chip key={f.value} label={f.label} active={typeFilter === f.value} onClick={() => setTypeFilter(f.value)} />
          ))}
        </div>
        <div className="wl-logbook-actions">
          {onOpenQuickRate && (
            <button type="button" className="wl-btn wl-btn-secondary wl-btn-sm" onClick={onOpenQuickRate}>
              <Sparkles size={14} aria-hidden="true" /> Rate these{unratedTotal > 0 ? ` (${unratedTotal})` : ''}
            </button>
          )}
          {onOpenBulkEdit && (
            <button type="button" className="wl-btn wl-btn-secondary wl-btn-sm" onClick={onOpenBulkEdit}>
              <CheckSquare size={14} aria-hidden="true" /> Bulk edit
            </button>
          )}
        </div>
      </div>

      {groups.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={40} />}
          title="No entries yet"
          message="Log a watch and it will appear here, grouped by month."
        />
      ) : (
        <div className="wl-timeline">
          {groups.map(([month, items]) => (
            <section key={month} className="wl-timeline-group">
              <h2 className="wl-timeline-month">{month === 'unknown' ? 'Watched earlier (unknown date)' : monthLabel(month)}</h2>
              <ol className="wl-timeline-list">
                {items.map(({ movie, entry }) => {
                  const poster = getPosterUrl(movie.poster_path, 'w154');
                  const date = entry.unknownDate || !entry.watchedDate
                    ? 'Watched earlier'
                    : watchDateLabel(entry.watchedDate);
                  const kindLabel = KIND_LABELS[kindOf(movie)];
                  const eps = movie.type === 'TV Series' ? episodesWatchedCount(movie, entry) : 0;
                  return (
                    <li key={movie.id}>
                      <button type="button" className="wl-log-entry" onClick={() => onMovieOpen(movie)}>
                        <span className="wl-log-poster">
                          {poster ? <img src={poster} alt="" aria-hidden="true" loading="lazy" /> : <BookOpen size={16} aria-hidden="true" />}
                        </span>
                        <span className="wl-log-main">
                          <span className="wl-log-title-line">
                            <strong>{movie.title}</strong>
                            <span className="wl-log-date">{date}</span>
                          </span>
                          <span className="wl-log-sub">
                            {kindLabel}
                            {movie.release_year ? ` · ${movie.release_year}` : ''}
                            {eps > 0 && <span className="wl-ep-count"> · {eps} eps</span>}
                          </span>
                        </span>
                        {entry.rating > 0 && <RatingStars rating={entry.rating} size={12} />}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
