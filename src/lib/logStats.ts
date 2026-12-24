import {
  averageRating,
  computeTotalHours,
  currentStreakDays,
  daysSinceLastWatch,
  type LoggedMovie,
} from './stats';

/** Count of logged titles that still need a rating. */
export function unratedCount(logged: LoggedMovie[]): number {
  let count = 0;
  for (const { entry } of logged) {
    if (entry.rating <= 0) count += 1;
  }
  return count;
}

export interface WatchSummary {
  total: number;
  hours: number;
  streak: number;
  /** Days since the most recent dated watch; null when the streak is active or nothing is dated. */
  daysSinceLastWatch: number | null;
  averageRating: number | null;
}

/** Shared headline stats used by both Home and Stats pages. */
export function summarizeWatches(logged: LoggedMovie[]): WatchSummary {
  const streak = currentStreakDays(logged);
  return {
    total: logged.length,
    hours: computeTotalHours(logged),
    streak,
    daysSinceLastWatch: streak === 0 ? daysSinceLastWatch(logged) : null,
    averageRating: averageRating(logged),
  };
}
