import { useMemo, useState } from 'react';
import { BookOpen } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { episodesWatchedCount, getLoggedMovies } from '../lib/stats';
import { isAnimeTitle } from '../lib/animeUtils';
import { getPosterUrl } from '../lib/tmdb';
import { RatingStars, EmptyState, PageHeading } from '../components/ui';
import { Chip } from '../components/ui';

type TypeFilter = 'all' | 'movie' | 'series' | 'anime';

interface LogbookPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist?: Record<string, string>;
  onMovieOpen: (movie: Movie) => void;
}

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'movie', label: 'Movies' },
  { value: 'series', label: 'Series' },
  { value: 'anime', label: 'Anime' },
];

function kindOf(movie: Movie): Exclude<TypeFilter, 'all'> {
  if (isAnimeTitle(movie)) return 'anime';
  return movie.type === 'TV Series' ? 'series' : 'movie';
}

function monthLabel(dateStr: string): string {
  const d = new Date(`${dateStr.slice(0, 7)}-01T12:00:00`);
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export default function LogbookPage({ movies, watchLog, watchlist = {}, onMovieOpen }: LogbookPageProps) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [fromMonth, setFromMonth] = useState('');
  const [toMonth, setToMonth] = useState('');

  const entries = useMemo(() => {
    let list = getLoggedMovies(movies, watchLog, watchlist);
    if (typeFilter !== 'all') list = list.filter(({ movie }) => kindOf(movie) === typeFilter);
    if (fromMonth) list = list.filter(({ entry }) => entry.watchedDate.slice(0, 7) >= fromMonth);
    if (toMonth) list = list.filter(({ entry }) => entry.watchedDate.slice(0, 7) <= toMonth);
    return list;
  }, [movies, watchLog, watchlist, typeFilter, fromMonth, toMonth]);

  const groups = useMemo(() => {
    const map = new Map<string, typeof entries>();
    for (const item of entries) {
      const key = item.entry.watchedDate.slice(0, 7) || 'undated';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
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
        <div className="wl-date-range">
          <label className="wl-field-label" htmlFor="logbook-from">From</label>
          <input id="logbook-from" type="month" className="wl-input" value={fromMonth} onChange={(e) => setFromMonth(e.target.value)} />
          <label className="wl-field-label" htmlFor="logbook-to">To</label>
          <input id="logbook-to" type="month" className="wl-input" value={toMonth} onChange={(e) => setToMonth(e.target.value)} />
          {(fromMonth || toMonth) && (
            <button type="button" className="wl-link-btn" onClick={() => { setFromMonth(''); setToMonth(''); }}>Clear</button>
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
              <h2 className="wl-timeline-month">{month === 'undated' ? 'Undated' : monthLabel(month)}</h2>
              <ol className="wl-timeline-list">
                {items.map(({ movie, entry }) => {
                  const poster = getPosterUrl(movie.poster_path, 'w154');
                  const date = entry.watchedDate
                    ? new Date(`${entry.watchedDate.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
                    : 'Date unknown';
                  return (
                    <li key={movie.id}>
                      <button type="button" className="wl-log-entry" onClick={() => onMovieOpen(movie)}>
                        <span className="wl-log-poster">
                          {poster ? <img src={poster} alt="" loading="lazy" /> : <BookOpen size={16} aria-hidden="true" />}
                        </span>
                        <span className="wl-log-main">
                          <span className="wl-log-title-line">
                            <strong>{movie.title}</strong>
                            <span className="wl-log-date">{date}</span>
                          </span>
                          <span className="wl-log-sub">
                            {kindOf(movie) === 'anime' ? 'Anime' : kindOf(movie) === 'series' ? 'Series' : 'Movie'}
                            {movie.release_year ? ` · ${movie.release_year}` : ''}
                            {movie.type === 'TV Series' && episodesWatchedCount(movie, entry) > 0 && (
                              <span className="wl-ep-count"> · {episodesWatchedCount(movie, entry)} eps</span>
                            )}
                            {entry.rewatch && <span className="wl-rewatch-badge">Rewatch</span>}
                          </span>
                          {entry.review && <span className="wl-log-note">{entry.review}</span>}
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
