import type { Movie } from '../types/movie';
import type { WatchLogEntry } from '../types/watchLog';

export type SeriesProgressStatus = 'not-started' | 'in-progress' | 'all-watched' | 'unknown';

export interface SeriesProgress {
  watchedSeasons: number;
  totalSeasons: number;
  percentage: number;
  status: SeriesProgressStatus;
}

export function getSeriesProgress(movie: Movie, entry?: WatchLogEntry): SeriesProgress {
  const totalSeasons = movie.total_seasons || entry?.totalSeasons || 0;
  const watchedSeasons = new Set((entry?.watchedSeasons ?? [])
    .filter((season) => totalSeasons > 0 && season > 0 && season <= totalSeasons)).size;

  if (!totalSeasons) {
    return { watchedSeasons, totalSeasons, percentage: 0, status: 'unknown' };
  }

  if (watchedSeasons >= totalSeasons) {
    return { watchedSeasons, totalSeasons, percentage: 100, status: 'all-watched' };
  }

  if (watchedSeasons > 0) {
    return {
      watchedSeasons,
      totalSeasons,
      percentage: Math.round((watchedSeasons / totalSeasons) * 100),
      status: 'in-progress',
    };
  }

  return { watchedSeasons, totalSeasons, percentage: 0, status: 'not-started' };
}
