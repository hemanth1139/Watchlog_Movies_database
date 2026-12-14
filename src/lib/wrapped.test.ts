import { describe, expect, it } from 'vitest';
import type { Movie } from '../types/movie';
import type { WatchLogEntry, WatchLogMap } from '../types/watchLog';
import { computeWrapped, hasEnoughWrappedData, wrappedCandidateYears, type WrappedData } from './wrapped';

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
    watchedDate: '2026-06-01',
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
    const stats = computeWrapped(2026, data([], {}));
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
      a: entry({ watchedDate: '2026-03-10', rating: 4 }),
      b: entry({ watchedDate: '2025-11-20', rating: 5 }),
    };
    const stats = computeWrapped(2026, data(movies, log));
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
        watchedDate: '2026-01-05',
        rating: 5,
        watchedSeasons: [1, 2],
        totalSeasons: 2,
      }),
    };
    const stats = computeWrapped(2026, data([series], log));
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
        watchedDate: '2025-12-30',
        episodes: {
          '1:1': { watched: true, watchedAt: '2025-12-31' },
          '1:2': { watched: true, watchedAt: '2026-01-02' },
          '1:3': { watched: true, watchedAt: '2026-01-03' },
        },
      }),
    };
    const stats2026 = computeWrapped(2026, data([series], log));
    expect(stats2026.totals.episodes).toBe(2);
    expect(stats2026.totals.titles).toBe(1);
    const stats2025 = computeWrapped(2025, data([series], log));
    expect(stats2025.totals.episodes).toBe(1);
  });

  it('skips unwatched and deleted-style entries', () => {
    const movies = [movie({ id: 'a', title: 'Gone', runtime: 100 })];
    const stats = computeWrapped(2026, data(movies, { a: entry({ watchedDate: '2026-01-01', unwatched: true }) }));
    expect(stats.totals.titles).toBe(0);
    expect(hasEnoughWrappedData(2026, data(movies, { a: entry({ watchedDate: '2026-01-01', unwatched: true }) }))).toBe(false);
  });

  it('ranks top genres with share and picks movie of the year by rating then recency', () => {
    const movies = [
      movie({ id: 'a', title: 'A', genres: ['Drama'], runtime: 100, release_year: 1999 }),
      movie({ id: 'b', title: 'B', genres: ['Drama', 'Thriller'], runtime: 110, release_year: 2001 }),
      movie({ id: 'c', title: 'C', genres: ['Comedy'], runtime: 95, release_year: 1985 }),
    ];
    const log: WatchLogMap = {
      a: entry({ watchedDate: '2026-02-01', rating: 3 }),
      b: entry({ watchedDate: '2026-02-02', rating: 5 }),
      c: entry({ watchedDate: '2026-02-03', rating: 5 }),
    };
    const stats = computeWrapped(2026, data(movies, log));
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
    const stats = computeWrapped(2026, data([series], {
      s: entry({ watchedDate: '2026-07-04', watchedSeasons: [1], totalSeasons: 1, statusOverride: 'dropped' }),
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
      movies.map((m, i) => [m.id, entry({ watchedDate: `2026-0${(i % 9) + 1}-15` })])
    );
    const d = data(movies, log);
    expect(wrappedCandidateYears(d, 2026)).toContain(2026);
    expect(hasEnoughWrappedData(2026, d)).toBe(true);
    expect(hasEnoughWrappedData(2025, d)).toBe(false);
  });
});
