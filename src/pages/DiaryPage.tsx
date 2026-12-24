import { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { BookOpen, Calendar, CheckSquare, ChevronLeft, ChevronRight, List, Sparkles, Star } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogEntry, WatchLogMap } from '../types/watchLog';
import { episodesWatchedCount, getLoggedMovies, dayKey, type LoggedMovie } from '../lib/stats';
import { isAnimeTitle } from '../lib/animeUtils';
import { getPosterUrl } from '../lib/tmdb';
import { Chip, EmptyState, PageHeading, RatingStars } from '../components/ui';
import { useToast } from '../components/overlays';
import { MOTION, usePrefersReducedMotion } from '../components/motion-primitives';
import './DetailDiaryStats.css';

type TypeFilter = 'all' | 'movie' | 'series' | 'anime';
type DiaryView = 'timeline' | 'calendar';

interface DiaryPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist?: Record<string, string>;
  onMovieOpen: (movie: Movie) => void;
  onRate?: (movieId: string, entry: WatchLogEntry) => void;
  onOpenBulkEdit?: () => void;
  onOpenQuickRate?: () => void;
}

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'movie', label: 'Movies' },
  { value: 'series', label: 'Series' },
  { value: 'anime', label: 'Anime' },
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function kindOf(movie: Movie): Exclude<TypeFilter, 'all'> {
  if (isAnimeTitle(movie)) return 'anime';
  return movie.type === 'TV Series' ? 'series' : 'movie';
}

function monthLabel(dateStr: string): string {
  const d = new Date(`${dateStr.slice(0, 7)}-01T12:00:00`);
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

function parseStubDate(dateStr: string): { day: string; weekday: string } {
  const d = new Date(`${dateStr.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return { day: '—', weekday: 'EARLIER' };
  return {
    day: String(d.getDate()),
    weekday: d.toLocaleDateString(undefined, { weekday: 'short' }),
  };
}

export default function DiaryPage({
  movies,
  watchLog,
  watchlist = {},
  onMovieOpen,
  onRate,
  onOpenBulkEdit,
  onOpenQuickRate,
}: DiaryPageProps) {
  const [view, setView] = useState<DiaryView>('timeline');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [hoveredRating, setHoveredRating] = useState<{ id: string; value: number } | null>(null);
  const starPointerStart = useRef<{ x: number; y: number } | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const reducedMotion = usePrefersReducedMotion();
  const { toast } = useToast();

  const allLogged = useMemo(
    () => getLoggedMovies(movies, watchLog, watchlist),
    [movies, watchLog, watchlist]
  );

  const entries = useMemo(() => {
    return typeFilter === 'all'
      ? allLogged
      : allLogged.filter(({ movie }) => kindOf(movie) === typeFilter);
  }, [allLogged, typeFilter]);

  const unratedCount = useMemo(
    () => allLogged.filter(({ entry }) => entry.rating <= 0).length,
    [allLogged]
  );

  const groups = useMemo(() => {
    const map = new Map<string, LoggedMovie[]>();
    for (const item of entries) {
      const key =
        item.entry.unknownDate || !item.entry.watchedDate
          ? 'unknown'
          : item.entry.watchedDate.slice(0, 7);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return [...map.entries()].sort((a, b) => {
      if (a[0] === 'unknown') return 1;
      if (b[0] === 'unknown') return -1;
      return b[0].localeCompare(a[0]);
    });
  }, [entries]);

  const entriesByDay = useMemo(() => {
    const map = new Map<string, LoggedMovie[]>();
    for (const item of entries) {
      if (item.entry.unknownDate || !item.entry.watchedDate) continue;
      const key = item.entry.watchedDate.slice(0, 10);
      if (!key) continue;
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [entries]);

  const calendarCells = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDayOfWeek = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;
    const today = dayKey(new Date());

    return Array.from({ length: totalCells }, (_, idx) => {
      const dayNumber = idx - firstDayOfWeek + 1;
      if (dayNumber < 1 || dayNumber > daysInMonth) {
        return { key: `pad-${idx}`, dayNumber: null, dateKey: '', isToday: false, items: [] as LoggedMovie[] };
      }
      const date = new Date(year, month, dayNumber, 12, 0, 0);
      const dateKey = dayKey(date);
      return {
        key: dateKey,
        dayNumber,
        dateKey,
        isToday: dateKey === today,
        items: entriesByDay.get(dateKey) ?? [],
      };
    });
  }, [calendarMonth, entriesByDay]);

  const calendarMonthLabel = calendarMonth.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  const shiftMonth = (delta: number) => {
    setCalendarMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  return (
    <div className="wl-page">
      <PageHeading title="Diary" count={entries.length} subtitle="Every screening, ticket-stubbed" />

      <div className="wl-diary-toolbar">
        <div className="wl-chip-row" role="group" aria-label="Filter by type">
          {TYPE_FILTERS.map((f) => (
            <Chip
              key={f.value}
              label={f.label}
              active={typeFilter === f.value}
              onClick={() => setTypeFilter(f.value)}
            />
          ))}
        </div>

        <div className="wl-diary-controls">
          <div className="wl-diary-view-toggle" role="group" aria-label="Diary view">
            <button
              type="button"
              className={`wl-diary-view-btn ${view === 'timeline' ? 'is-active' : ''}`}
              aria-pressed={view === 'timeline'}
              onClick={() => setView('timeline')}
            >
              <List size={14} aria-hidden="true" /> Timeline
            </button>
            <button
              type="button"
              className={`wl-diary-view-btn ${view === 'calendar' ? 'is-active' : ''}`}
              aria-pressed={view === 'calendar'}
              onClick={() => setView('calendar')}
            >
              <Calendar size={14} aria-hidden="true" /> Calendar
            </button>
          </div>

          {onOpenQuickRate && (
            <button type="button" className="wl-btn wl-btn-secondary wl-btn-sm" onClick={onOpenQuickRate}>
              <Sparkles size={14} aria-hidden="true" /> Rate these{unratedCount > 0 ? ` (${unratedCount})` : ''}
            </button>
          )}
          {onOpenBulkEdit && (
            <button type="button" className="wl-btn wl-btn-secondary wl-btn-sm" onClick={onOpenBulkEdit}>
              <CheckSquare size={14} aria-hidden="true" /> Bulk edit
            </button>
          )}
        </div>
      </div>

      {entries.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={40} />}
          title="No entries yet"
          message="Log a watch and your ticket stubs will appear here."
        />
      ) : view === 'timeline' ? (
        <motion.div
          key="timeline"
          className="wl-diary-groups"
          initial={reducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: MOTION.duration.base, ease: MOTION.ease }}
        >
          {groups.map(([month, items]) => (
            <section key={month}>
              <h2 className="wl-diary-group-title">
                {month === 'unknown' ? 'Watched earlier (unknown date)' : monthLabel(month)}
              </h2>
              <ol className="wl-ticket-list">
                {items.map(({ movie, entry }) => {
                  const poster = getPosterUrl(movie.poster_path, 'w154');
                  const stub =
                    entry.unknownDate || !entry.watchedDate
                      ? { day: '—', weekday: 'EARLIER' }
                      : parseStubDate(entry.watchedDate);
                  const kind = kindOf(movie);
                  const kindLabel = kind === 'anime' ? 'Anime' : kind === 'series' ? 'Series' : 'Movie';
                  const eps = movie.type === 'TV Series' ? episodesWatchedCount(movie, entry) : 0;
                  const previewRating = hoveredRating?.id === movie.id ? hoveredRating.value : 0;

                  return (
                    <li key={movie.id}>
                      <div
                        className="wl-ticket"
                        role="button"
                        tabIndex={0}
                        onClick={() => onMovieOpen(movie)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onMovieOpen(movie);
                          }
                        }}
                      >
                        <div className="wl-ticket-stub" aria-hidden="true">
                          <span className="wl-ticket-day">{stub.day}</span>
                          <span className="wl-ticket-weekday">{stub.weekday}</span>
                        </div>
                        <div className="wl-ticket-body">
                          <span className="wl-ticket-poster">
                            {poster ? (
                              <img src={poster} alt="" loading="lazy" />
                            ) : (
                              <BookOpen size={18} aria-hidden="true" />
                            )}
                          </span>
                          <div className="wl-ticket-info">
                            <div className="wl-ticket-top">
                              <strong className="wl-ticket-title">{movie.title}</strong>
                            </div>
                            <div className="wl-ticket-meta">
                              <span>{kindLabel}</span>
                              {movie.release_year ? <span>· {movie.release_year}</span> : null}
                              {eps > 0 ? <span>· {eps} ep{eps === 1 ? '' : 's'}</span> : null}
                            </div>
                            {entry.rating > 0 ? (
                              <div className="wl-ticket-rating-row">
                                <RatingStars rating={entry.rating} size={13} />
                              </div>
                            ) : onRate ? (
                              <div
                                className="wl-ticket-inline-rate"
                                role="radiogroup"
                                aria-label={`Rate ${movie.title}`}
                                onClick={(e) => e.stopPropagation()}
                                onKeyDown={(e) => e.stopPropagation()}
                              >
                                {[1, 2, 3, 4, 5].map((value) => (
                                  <motion.button
                                    key={value}
                                    type="button"
                                    role="radio"
                                    aria-checked={false}
                                    aria-label={`Rate ${movie.title} ${value} stars`}
                                    className="wl-ticket-rate-star"
                                    whileTap={reducedMotion ? undefined : { scale: 1.32 }}
                                    transition={{ type: 'spring', stiffness: 420, damping: 20 }}
                                    onPointerDown={(e) => {
                                      starPointerStart.current = { x: e.clientX, y: e.clientY };
                                    }}
                                    onPointerEnter={() => setHoveredRating({ id: movie.id, value })}
                                    onPointerLeave={() => setHoveredRating(null)}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const start = starPointerStart.current;
                                      starPointerStart.current = null;
                                      if (start && (Math.abs(e.clientX - start.x) > 8 || Math.abs(e.clientY - start.y) > 8)) {
                                        return;
                                      }
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const half = (e.clientX - rect.left) < rect.width / 2;
                                      const target = half ? value - 0.5 : value;
                                      onRate(movie.id, { ...entry, rating: target });
                                      toast(`Rated “${movie.title}” ${target.toFixed(1)} ★`, {
                                        label: 'Undo',
                                        onClick: () => onRate(movie.id, { ...entry, rating: 0 }),
                                      });
                                    }}
                                  >
                                    <Star
                                      size={16}
                                      className={
                                        previewRating >= value
                                          ? 'wl-star-on'
                                          : previewRating >= value - 0.5
                                            ? 'wl-star-half'
                                            : 'wl-star-off'
                                      }
                                    />
                                  </motion.button>
                                ))}
                              </div>
                            ) : null}
                            {entry.review?.trim() && (
                              <p className="wl-ticket-note">{entry.review.trim()}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </motion.div>
      ) : (
        <motion.section
          key="calendar"
          className="wl-cal-shell"
          aria-label="Viewing calendar"
          initial={reducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: MOTION.duration.base, ease: MOTION.ease }}
        >
          <div className="wl-cal-header">
            <h2 className="wl-cal-title">{calendarMonthLabel}</h2>
            <div className="wl-cal-nav">
              <button
                type="button"
                className="wl-cal-nav-btn"
                onClick={() => shiftMonth(-1)}
                aria-label="Previous month"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                className="wl-btn wl-btn-secondary wl-btn-sm"
                onClick={() => {
                  const now = new Date();
                  setCalendarMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                }}
              >
                Today
              </button>
              <button
                type="button"
                className="wl-cal-nav-btn"
                onClick={() => shiftMonth(1)}
                aria-label="Next month"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>

          <div className="wl-cal-weekdays" aria-hidden="true">
            {WEEKDAYS.map((day) => (
              <span key={day} className="wl-cal-weekday">{day}</span>
            ))}
          </div>

          <div className="wl-cal-grid">
            {calendarCells.map((cell) => {
              if (cell.dayNumber === null) {
                return <div key={cell.key} className="wl-cal-cell is-outside" aria-hidden="true" />;
              }
              const primary = cell.items[0];
              const extraCount = cell.items.length - 1;
              if (!primary) {
                return (
                  <div
                    key={cell.key}
                    className={`wl-cal-cell ${cell.isToday ? 'is-today' : ''}`}
                  >
                    <span className="wl-cal-day-num">{cell.dayNumber}</span>
                  </div>
                );
              }
              const poster = getPosterUrl(primary.movie.poster_path, 'w185');
              const titlesLabel = cell.items.map((i) => i.movie.title).join(', ');
              return (
                <button
                  key={cell.key}
                  type="button"
                  className={`wl-cal-cell has-entry ${cell.isToday ? 'is-today' : ''}`}
                  onClick={() => onMovieOpen(primary.movie)}
                  aria-label={`${cell.dateKey}: ${titlesLabel}`}
                  title={titlesLabel}
                >
                  <span className="wl-cal-day-num">{cell.dayNumber}</span>
                  {poster ? (
                    <img className="wl-cal-poster" src={poster} alt={primary.movie.title} loading="lazy" />
                  ) : (
                    <span className="wl-cal-fallback">{primary.movie.title}</span>
                  )}
                  {extraCount > 0 && <span className="wl-cal-more">+{extraCount}</span>}
                </button>
              );
            })}
          </div>
        </motion.section>
      )}
    </div>
  );
}
