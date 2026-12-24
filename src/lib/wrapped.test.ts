import { describe, expect, it } from 'vitest';
import type { Movie } from '../types/movie';
import type { WatchLogEntry, WatchLogMap } from '../types/watchLog';
import { computeWrapped, hasEnoughWrappedData, wrappedCandidateYears, type WrappedData } from './wrapped';

const YEAR = new Date().getFullYear();
const PREV_YEAR = YEAR - 1;

const dateIn = (year: number, month: number, day: number): string =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

function movie(partial: Partial<Movie> & { id: string; title: string }): Movie {
  return {
    type: 'Movie',
    genres: [],
    release_year: 2020,
    ...partial,
  } as Movie;
}

function entry(partial: Partial<WatchLogEntry> = {}): WatchLogEntry {
  return {
    rating: 0,
    watchedDate: dateIn(YEAR, 6, 1),
    review: '',
    watchedEpisodes: [],
    totalSeasons: 0,
    watchedSeasons: [],
    ...partial,
  };
}

function data(movies: Movie[], watchLog: WatchLogMap): WrappedData {
  return { movies, watchLog };
}

describe('computeWrapped', () => {
  it('returns safe empty stats for no data', () => {
    const stats = computeWrapped(YEAR, data([], {}));
    expect(stats.totals.titles).toBe(0);
    expect(stats.totals.hours).toBe(0);
    expect(stats.movieOfYear).toBeNull();
    expect(stats.topRated).toEqual([]);
    expect(stats.personality.title).toBeTruthy();
    expect(stats.previousYear).toBeNull();
  });

  it('counts only titles watched inside the year', () => {
    const movies = [
      movie({ id: 'a', title: 'In Year', runtime: 120 }),
      movie({ id: 'b', title: 'Other Year', runtime: 90 }),
    ];
    const log: WatchLogMap = {
      a: entry({ watchedDate: dateIn(YEAR, 3, 10), rating: 4 }),
      b: entry({ watchedDate: dateIn(PREV_YEAR, 11, 20), rating: 5 }),
    };
    const stats = computeWrapped(YEAR, data(movies, log));
    expect(stats.totals.movies).toBe(1);
    expect(stats.totals.titles).toBe(1);
    expect(stats.totals.hours).toBe(2);
    expect(stats.movieOfYear?.title).toBe('In Year');
    expect(stats.topRated[0]?.title).toBe('In Year');
    expect(stats.previousYear?.titles).toBe(1);
  });

  it('computes series episodes, hours and completion', () => {
    const series = movie({
      id: 's1',
      title: 'Show',
      type: 'TV Series',
      runtime: 30, // avg episode minutes
      season_episode_counts: [2, 2],
      total_seasons: 2,
    });
    const log: WatchLogMap = {
      s1: entry({
        watchedDate: dateIn(YEAR, 1, 5),
        rating: 5,
        watchedSeasons: [1, 2],
        totalSeasons: 2,
      }),
    };
    const stats = computeWrapped(YEAR, data([series], log));
    expect(stats.totals.series).toBe(1);
    expect(stats.totals.episodes).toBe(4);
    expect(stats.totals.hours).toBe(2);
    expect(stats.seriesCompleted).toBe(1);
    expect(stats.seriesOfYear?.title).toBe('Show');
  });

  it('counts only in-year episode watchedAt for explicit episode logs', () => {
    const series = movie({
      id: 's2',
      title: 'Show2',
      type: 'TV Series',
      runtime: 45,
      season_episode_counts: [3],
      total_seasons: 1,
    });
    const log: WatchLogMap = {
      s2: entry({
        watchedDate: dateIn(PREV_YEAR, 12, 30),
        episodes: {
          '1:1': { watched: true, watchedAt: dateIn(PREV_YEAR, 12, 31) },
          '1:2': { watched: true, watchedAt: dateIn(YEAR, 1, 2) },
          '1:3': { watched: true, watchedAt: dateIn(YEAR, 1, 3) },
        },
      }),
    };
    const statsThisYear = computeWrapped(YEAR, data([series], log));
    expect(statsThisYear.totals.episodes).toBe(2);
    expect(statsThisYear.totals.titles).toBe(1);
    const statsPrevYear = computeWrapped(PREV_YEAR, data([series], log));
    expect(statsPrevYear.totals.episodes).toBe(1);
  });

  it('skips unwatched and deleted-style entries', () => {
    const movies = [movie({ id: 'a', title: 'Gone', runtime: 100 })];
    const stats = computeWrapped(YEAR, data(movies, { a: entry({ watchedDate: dateIn(YEAR, 1, 1), unwatched: true }) }));
    expect(stats.totals.titles).toBe(0);
    expect(hasEnoughWrappedData(YEAR, data(movies, { a: entry({ watchedDate: dateIn(YEAR, 1, 1), unwatched: true }) }))).toBe(false);
  });

  it('ranks top genres with share and picks movie of the year by rating then recency', () => {
    const movies = [
      movie({ id: 'a', title: 'A', genres: ['Drama'], runtime: 100, release_year: 1999 }),
      movie({ id: 'b', title: 'B', genres: ['Drama', 'Thriller'], runtime: 110, release_year: 2001 }),
      movie({ id: 'c', title: 'C', genres: ['Comedy'], runtime: 95, release_year: 1985 }),
    ];
    const log: WatchLogMap = {
      a: entry({ watchedDate: dateIn(YEAR, 2, 1), rating: 3 }),
      b: entry({ watchedDate: dateIn(YEAR, 2, 2), rating: 5 }),
      c: entry({ watchedDate: dateIn(YEAR, 2, 3), rating: 5 }),
    };
    const stats = computeWrapped(YEAR, data(movies, log));
    expect(stats.topGenres[0]).toMatchObject({ genre: 'Drama', count: 2 });
    // Tie at 5 stars -> most recent watchedDate wins (C, Feb 3).
    expect(stats.movieOfYear?.title).toBe('C');
    expect(stats.oldestMovie?.title).toBe('C');
    expect(stats.longestMovie?.title).toBe('B');
    expect(stats.shortestMovie?.title).toBe('C');
    expect(stats.decades.length).toBeGreaterThan(0);
    expect(stats.ratingStats.label).toBe('Generous critic');
  });

  it('detects dropped series and busiest month/day', () => {
    const series = movie({
      id: 's',
      title: 'Dropped Show',
      type: 'TV Series',
      season_episode_counts: [2],
      total_seasons: 1,
    });
    const stats = computeWrapped(YEAR, data([series], {
      s: entry({ watchedDate: dateIn(YEAR, 7, 4), watchedSeasons: [1], totalSeasons: 1, statusOverride: 'dropped' }),
    }));
    expect(stats.seriesDropped).toBe(1);
    expect(stats.seriesCompleted).toBe(0);
    expect(stats.busiestMonth?.month).toBe(6); // July
  });
});

describe('wrappedCandidateYears / hasEnoughWrappedData', () => {
  it('lists years with watch activity and requires 5 titles', () => {
    const movies = Array.from({ length: 6 }, (_, i) => movie({ id: `m${i}`, title: `M${i}` }));
    const log: WatchLogMap = Object.fromEntries(
      movies.map((m, i) => [m.id, entry({ watchedDate: dateIn(YEAR, (i % 9) + 1, 15) })])
    );
    const d = data(movies, log);
    expect(wrappedCandidateYears(d, YEAR)).toContain(YEAR);
    expect(hasEnoughWrappedData(YEAR, d)).toBe(true);
    expect(hasEnoughWrappedData(PREV_YEAR, d)).toBe(false);
  });
});
