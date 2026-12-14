import { useMemo, useState } from 'react';
import { BookmarkCheck, Eye, Plus, Search } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { dedupeMovies } from '../lib/dedupe';
import { navigate } from '../lib/router';
import PosterCard from '../components/PosterCard';
import { Modal } from '../components/overlays';
import { EmptyState, PosterSkeletonGrid } from '../components/ui';
import { PageHeader } from '../components/LibraryToolbar';
import { resolveWatchEntry } from '../lib/stats';

interface WatchlistPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  loading: boolean;
  onMovieOpen: (movie: Movie) => void;
  onMarkWatched: (movie: Movie) => void;
  onRemove: (movie: Movie) => void;
  onToggleWatchlist: (movie: Movie) => void;
}

export default function WatchlistPage({
  movies,
  watchLog,
  watchlist,
  loading,
  onMovieOpen,
  onMarkWatched,
  onRemove,
  onToggleWatchlist,
}: WatchlistPageProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');

  const items = useMemo(
    () => dedupeMovies(movies.filter((m) => watchlist[m.id]))
      .sort((a, b) => (watchlist[b.id] ?? '').localeCompare(watchlist[a.id] ?? '')),
    [movies, watchlist]
  );

  const watchedCount = useMemo(
    () => items.filter((m) => resolveWatchEntry(m, watchLog[m.id], true)).length,
    [items, watchLog]
  );

  // Titles not already on the watchlist, searchable in the add picker.
  const pickerResults = useMemo(() => {
    const q = pickerQuery.trim().toLocaleLowerCase();
    return dedupeMovies(movies.filter((m) => !watchlist[m.id]))
      .filter((m) => !q || m.title.toLocaleLowerCase().includes(q))
      .sort((a, b) => a.title.localeCompare(b.title))
      .slice(0, 30);
  }, [movies, watchlist, pickerQuery]);

  return (
    <div className="wl-page">
      <PageHeader
        title="Watchlist"
        count={items.length}
        stats={`${items.length} titles · ${watchedCount} watched`}
      />
      <div className="wl-watchlist-add">
        <button type="button" className="wl-btn wl-btn-primary" onClick={() => setPickerOpen(true)}>
          <Plus size={16} aria-hidden="true" /> Add title
        </button>
      </div>
      {loading ? (
        <PosterSkeletonGrid count={8} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<BookmarkCheck size={40} />}
          title="Your watchlist is empty"
          message="Open any title and choose “Add to watchlist”, or search for something new."
          actionLabel="Browse movies"
          onAction={() => navigate('/movies')}
        />
      ) : (
        <div className="wl-poster-grid">
          {items.map((movie, index) => (
            <div key={movie.id} className="wl-poster-enter" style={{ animationDelay: `${Math.min(index * 25, 250)}ms` }}>
              <PosterCard
                movie={movie}
                variant="grid"
                watchLogEntry={watchLog[movie.id]}
                inWatchlist={Boolean(watchlist[movie.id])}
                onOpen={onMovieOpen}
              />
              <div className="wl-watchlist-actions">
                <button type="button" className="wl-btn wl-btn-primary wl-btn-sm" onClick={() => onMarkWatched(movie)}>
                  <Eye size={13} aria-hidden="true" /> Mark as watched
                </button>
                <button type="button" className="wl-link-btn" onClick={() => onRemove(movie)}>
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal isOpen={pickerOpen} onClose={() => { setPickerOpen(false); setPickerQuery(''); }} title="Add to watchlist">
        <label className="wl-search-box wl-watchlist-picker-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="text"
            value={pickerQuery}
            onChange={(e) => setPickerQuery(e.target.value)}
            placeholder="Search your library…"
            aria-label="Search titles to add"
            autoFocus
          />
        </label>
        <div className="wl-watchlist-picker-list">
          {pickerResults.length === 0 ? (
            <p className="wl-watchlist-picker-empty">No titles found.</p>
          ) : (
            pickerResults.map((movie) => (
              <button
                key={movie.id}
                type="button"
                className="wl-watchlist-picker-item"
                onClick={() => onToggleWatchlist(movie)}
              >
                <span className="wl-watchlist-picker-title">{movie.title}</span>
                <span className="wl-watchlist-picker-meta">
                  {movie.release_year ? `${movie.release_year} · ` : ''}{movie.type === 'TV Series' ? 'Series' : 'Movie'}
                </span>
              </button>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}
