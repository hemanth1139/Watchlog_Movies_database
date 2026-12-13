import { useMemo } from 'react';
import { BookmarkCheck, Eye } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { dedupeMovies } from '../lib/dedupe';
import { navigate } from '../lib/router';
import PosterCard from '../components/PosterCard';
import { EmptyState, PageHeading, PosterSkeletonGrid } from '../components/ui';

interface WatchlistPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  loading: boolean;
  onMovieOpen: (movie: Movie) => void;
  onMarkWatched: (movie: Movie) => void;
  onRemove: (movie: Movie) => void;
}

export default function WatchlistPage({
  movies,
  watchLog,
  watchlist,
  loading,
  onMovieOpen,
  onMarkWatched,
  onRemove,
}: WatchlistPageProps) {
  const items = useMemo(
    () => dedupeMovies(movies.filter((m) => watchlist[m.id]))
      .sort((a, b) => (watchlist[b.id] ?? '').localeCompare(watchlist[a.id] ?? '')),
    [movies, watchlist]
  );

  return (
    <div className="wl-page">
      <PageHeading
        title="Watchlist"
        count={items.length}
        subtitle="Titles you want to watch"
      />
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
    </div>
  );
}
