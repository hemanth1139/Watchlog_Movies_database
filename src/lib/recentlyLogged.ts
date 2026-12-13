import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';

function parseTimestamp(value: string | undefined): number {
  if (!value) return 0;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export function compareRecentlyLogged(a: Movie, b: Movie, watchLog: WatchLogMap): number {
  const activityTime = (movie: Movie) => {
    const entry = watchLog[movie.id];
    return parseTimestamp(entry?.loggedAt)
      || parseTimestamp(entry?.watchedDate)
      || parseTimestamp(movie.created_at);
  };

  return activityTime(b) - activityTime(a)
    || parseTimestamp(b.created_at) - parseTimestamp(a.created_at)
    || a.title.localeCompare(b.title);
}
