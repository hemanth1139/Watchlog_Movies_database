import { describe, expect, it } from 'vitest';
import type { Movie } from '../types/movie';
import { emptyWatchLogEntry } from '../types/watchLog';
import {
  averageRating,
  currentStreakDays,
  dayKey,
  getLoggedMovies,
  resolveWatchEntry,
  titlesPerMonth,
  watchedThisMonth,
} from './stats';
import { computeWrapped } from './wrapped';

const daysAgo = (n: number): string => {
  const d = new Date(Date.now() - n * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const makeMovie = (id: string, title: string): Movie => ({
  id,
  title,
  type: 'Movie',
  genres: ['Drama'],
  release_year: 2020,
  created_at: `${daysAgo(60)}T10:00:00.000Z`,
  updated_at: `${daysAgo(60)}T10:00:00.000Z`,
});

describe('unknownDate (watched earlier) behavior', () => {
  it('counts unknownDate entries as watched but excludes them from monthly charts, streaks, and wrapped', () => {
    const today = dayKey(new Date());
    const currentYear = new Date().getFullYear();
    const m1 = makeMovie('m1', 'Recent Film');
    const m2 = makeMovie('m2', 'Old Film');

    const watchLog = {
      m1: { ...emptyWatchLogEntry(), watchedDate: today, rating: 4 },
      m2: { ...emptyWatchLogEntry(), watchedDate: '', unknownDate: true, rating: 5 },
    };

    const resolvedOld = resolveWatchEntry(m2, watchLog.m2, false);
    expect(resolvedOld).not.toBeNull();
    expect(resolvedOld?.unknownDate).toBe(true);
    expect(resolvedOld?.watchedDate).toBe('');

    const logged = getLoggedMovies([m1, m2], watchLog, {});
    expect(logged).toHaveLength(2);
    expect(averageRating(logged)).toBe(4.5);

    expect(watchedThisMonth(logged)).toBe(1);
    expect(currentStreakDays(logged)).toBe(1);

    const monthly = titlesPerMonth(logged, 12);
    const totalInMonthly = monthly.reduce((sum, m) => sum + m.count, 0);
    expect(totalInMonthly).toBe(1);

    const wrapped = computeWrapped(currentYear, { movies: [m1, m2], watchLog });
    expect(wrapped.totals.titles).toBe(1);
  });
});
