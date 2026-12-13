import { memo } from 'react';
import { Clapperboard } from 'lucide-react';
import type { Movie } from '../types/movie';
import PosterCard from './PosterCard';
import type { WatchLogMap } from '../types/watchLog';
import { EmptyState, PosterSkeletonGrid } from './ui';
import { AnimatePresence, StaggerItem } from './motion-primitives';

interface PosterGridProps {
  movies: Movie[];
  view: 'grid' | 'list';
  loading?: boolean;
  isEmptyCollection?: boolean;
  hasActiveFilters?: boolean;
  onAddClick?: () => void;
  watchLog?: WatchLogMap;
  watchlist?: Record<string, string>;
  onMovieOpen?: (movie: Movie) => void;
  rail?: boolean;
}

const PosterGrid = function PosterGrid({
  movies,
  view,
  loading = false,
  isEmptyCollection = false,
  hasActiveFilters = false,
  onAddClick,
  watchLog = {},
  watchlist = {},
  onMovieOpen,
  rail = false,
}: PosterGridProps) {
  if (loading) {
    return view === 'list'
      ? <ListSkeleton />
      : <PosterSkeletonGrid count={rail ? 8 : 12} rail={rail} />;
  }

  if (isEmptyCollection) {
    return (
      <EmptyState
        icon={<Clapperboard size={40} />}
        title="Your watch diary is empty"
        message="Log your first watch — search your library or add a new title in the same flow."
        actionLabel="Log a watch"
        onAction={onAddClick}
      />
    );
  }

  if (movies.length === 0) {
    return (
      <EmptyState
        icon={<Clapperboard size={40} />}
        title="No titles match"
        message={hasActiveFilters ? 'Try clearing the search or filters.' : 'Nothing to show here yet.'}
        actionLabel={hasActiveFilters ? undefined : 'Log a watch'}
        onAction={hasActiveFilters ? undefined : onAddClick}
      />
    );
  }

  if (view === 'list') {
    return (
      <div className="wl-list">
        <AnimatePresence initial={false}>
          {movies.map((movie, index) => (
            <StaggerItem key={movie.id} index={index}>
              <PosterCard
                movie={movie}
                variant="list"
                watchLogEntry={watchLog[movie.id]}
                inWatchlist={Boolean(watchlist[movie.id])}
                onOpen={onMovieOpen}
              />
            </StaggerItem>
          ))}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className={rail ? 'wl-poster-rail' : 'wl-poster-grid'}>
      <AnimatePresence initial={false}>
        {movies.map((movie, index) => (
          <StaggerItem key={movie.id} index={index} className={rail ? 'wl-poster-rail-item' : undefined}>
            <PosterCard
              movie={movie}
              variant="grid"
              watchLogEntry={watchLog[movie.id]}
              inWatchlist={Boolean(watchlist[movie.id])}
              onOpen={onMovieOpen}
            />
          </StaggerItem>
        ))}
      </AnimatePresence>
    </div>
  );
};

function ListSkeleton() {
  return (
    <div className="wl-list" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="wl-list-row wl-list-row-skeleton">
          <span className="wl-skeleton wl-skeleton-thumb" />
          <span className="wl-skeleton-lines">
            <span className="wl-skeleton wl-skeleton-line wl-skeleton-line-lg" />
            <span className="wl-skeleton wl-skeleton-line" />
          </span>
        </div>
      ))}
    </div>
  );
}

export { PosterGrid };
export default memo(PosterGrid);
