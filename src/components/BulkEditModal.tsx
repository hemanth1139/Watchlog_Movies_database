import { useMemo, useState } from 'react';
import { CalendarDays, Check, CheckSquare, Clock, Film, Search, Square, Star, X } from 'lucide-react';
import type { Movie } from '../types/movie';
import { emptyWatchLogEntry, type WatchLogEntry, type WatchLogMap } from '../types/watchLog';
import { getLoggedMovies } from '../lib/stats';
import { getPosterUrl } from '../lib/tmdb';
import { Modal } from './overlays';

interface BulkEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist?: Record<string, string>;
  onBulkUpdate: (updates: Array<{ movieId: string; entry: WatchLogEntry }>) => void;
}

type FilterMode = 'all' | 'dated' | 'unknown' | 'unrated';

export default function BulkEditModal({
  isOpen,
  onClose,
  movies,
  watchLog,
  watchlist = {},
  onBulkUpdate,
}: BulkEditModalProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [bulkRating, setBulkRating] = useState(0);

  const logged = useMemo(() => getLoggedMovies(movies, watchLog, watchlist), [movies, watchLog, watchlist]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logged.filter(({ movie, entry }) => {
      if (q && !movie.title.toLowerCase().includes(q)) return false;
      if (filter === 'dated') return !entry.unknownDate && Boolean(entry.watchedDate);
      if (filter === 'unknown') return Boolean(entry.unknownDate || !entry.watchedDate);
      if (filter === 'unrated') return entry.rating <= 0;
      return true;
    });
  }, [logged, query, filter]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected = filtered.length > 0 && filtered.every(({ movie }) => selectedIds.has(movie.id));

  const toggleAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        filtered.forEach(({ movie }) => next.delete(movie.id));
      } else {
        filtered.forEach(({ movie }) => next.add(movie.id));
      }
      return next;
    });
  };

  const applyPatch = (buildPatch: (current: WatchLogEntry) => WatchLogEntry) => {
    if (selectedIds.size === 0) return;
    const byId = new Map(logged.map((item) => [item.movie.id, item.entry]));
    const updates: Array<{ movieId: string; entry: WatchLogEntry }> = [];
    selectedIds.forEach((movieId) => {
      const current = byId.get(movieId) ?? watchLog[movieId] ?? emptyWatchLogEntry();
      updates.push({ movieId, entry: buildPatch(current) });
    });
    onBulkUpdate(updates);
    setSelectedIds(new Set());
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} wide className="wl-bulk-modal">
      <div className="wl-bulk">
        <header className="wl-logwatch-header">
          <h2 className="wl-logwatch-title">
            <CheckSquare size={18} aria-hidden="true" /> Bulk edit entries
          </h2>
          <button type="button" className="wl-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="wl-bulk-controls">
          <div className="wl-search-box">
            <Search size={15} aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter watched titles…"
              aria-label="Filter watched titles"
            />
          </div>
          <div className="wl-chip-row" role="group" aria-label="Filter entries">
            {([
              ['all', 'All'],
              ['dated', 'With date'],
              ['unknown', 'Watched earlier'],
              ['unrated', 'Unrated'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`wl-chip ${filter === value ? 'wl-chip-active' : ''}`}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="wl-bulk-select-bar">
            <button type="button" className="wl-link-btn" onClick={toggleAllVisible}>
              {allVisibleSelected ? 'Deselect visible' : `Select all visible (${filtered.length})`}
            </button>
            {selectedIds.size > 0 && (
              <button type="button" className="wl-link-btn" onClick={() => setSelectedIds(new Set())}>
                Clear selection ({selectedIds.size})
              </button>
            )}
          </div>
        </div>

        <div className="wl-bulk-list" role="list">
          {filtered.length === 0 ? (
            <p className="wl-empty-inline">No watched entries match this filter.</p>
          ) : (
            filtered.map(({ movie, entry }) => {
              const checked = selectedIds.has(movie.id);
              const poster = getPosterUrl(movie.poster_path, 'w92');
              const dateLabel = entry.unknownDate || !entry.watchedDate
                ? 'Watched earlier (unknown date)'
                : entry.watchedDate.slice(0, 10);
              return (
                <button
                  key={movie.id}
                  type="button"
                  className={`wl-bulk-row ${checked ? 'wl-bulk-row-selected' : ''}`}
                  onClick={() => toggleId(movie.id)}
                  aria-pressed={checked}
                >
                  <span className="wl-bulk-check">
                    {checked ? <CheckSquare size={17} /> : <Square size={17} />}
                  </span>
                  <span className="wl-choice-poster">
                    {poster ? <img src={poster} alt="" loading="lazy" /> : <Film size={15} />}
                  </span>
                  <span className="wl-choice-main">
                    <strong>{movie.title}</strong>
                    <small>{dateLabel}{entry.rating > 0 ? ` · ${entry.rating.toFixed(1)} ★` : ' · Unrated'}</small>
                  </span>
                </button>
              );
            })
          )}
        </div>

        <footer className="wl-bulk-footer">
          <div className="wl-bulk-actions-row">
            <button
              type="button"
              className="wl-btn wl-btn-secondary wl-btn-sm"
              disabled={selectedIds.size === 0}
              onClick={() => applyPatch((e) => ({ ...e, watchedDate: '', unknownDate: true }))}
            >
              <Clock size={14} aria-hidden="true" /> Mark watched earlier ({selectedIds.size})
            </button>

            <span className="wl-bulk-inline-group">
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                aria-label="Set date for selected"
                className="wl-bulk-date-input"
              />
              <button
                type="button"
                className="wl-btn wl-btn-secondary wl-btn-sm"
                disabled={selectedIds.size === 0 || !newDate}
                onClick={() => applyPatch((e) => ({ ...e, watchedDate: newDate, unknownDate: false }))}
              >
                <CalendarDays size={14} aria-hidden="true" /> Set date
              </button>
            </span>

            <span className="wl-bulk-inline-group">
              <select
                value={bulkRating}
                onChange={(e) => setBulkRating(Number(e.target.value))}
                aria-label="Set rating for selected"
                className="wl-bulk-select-input"
              >
                <option value={0}>Clear rating</option>
                {[5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5].map((r) => (
                  <option key={r} value={r}>{r.toFixed(1)} ★</option>
                ))}
              </select>
              <button
                type="button"
                className="wl-btn wl-btn-primary wl-btn-sm"
                disabled={selectedIds.size === 0}
                onClick={() => applyPatch((e) => ({ ...e, rating: bulkRating }))}
              >
                <Star size={14} aria-hidden="true" /> Apply rating
              </button>
            </span>
          </div>
          <div className="wl-bulk-done">
            <button type="button" className="wl-btn wl-btn-primary wl-btn-md" onClick={onClose}>
              <Check size={15} aria-hidden="true" /> Done
            </button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}
