import type { Movie } from '../types/movie';
import type { WatchLogEntry, WatchLogMap } from '../types/watchLog';
import { dedupeMovies } from './dedupe';
import { getMediaCredits } from './tmdb';
import { episodeKey } from '../types/watchLog';

/* ------------------------------ Wrapped types ------------------------------ */

export interface WrappedTitleRef {
  id: string;
  title: string;
  release_year?: number;
  rating: number;
  poster_path?: string;
  backdrop_path?: string;
  franchise?: string;
}

export interface WrappedGenre { genre: string; count: number; share: number }
export interface WrappedMonth { month: number; label: string; count: number }
export interface WrappedDecade { decade: number; count: number }

export interface WrappedStats {
  year: number;
  generatedAt: string;
  totals: {
    movies: number;
    series: number;
    episodes: number;
    titles: number;
    hours: number;
    days: number;
  };
  previousYear: { titles: number; episodes: number; hours: number } | null;
  monthly: WrappedMonth[];
  busiestMonth: WrappedMonth | null;
  topGenres: WrappedGenre[];
  topFranchise: { name: string; count: number } | null;
  movieOfYear: WrappedTitleRef | null;
  seriesOfYear: WrappedTitleRef | null;
  topRated: WrappedTitleRef[];
  ratingStats: { average: number | null; fiveStar: number; label: string };
  biggestBingeDay: { date: string; label: string; count: number } | null;
  longestMovie: WrappedTitleRef | null;
  shortestMovie: WrappedTitleRef | null;
  oldestMovie: WrappedTitleRef | null;
  decades: WrappedDecade[];
  seriesCompleted: number;
  seriesDropped: number;
  personality: { title: string; reason: string };
  backdropPath?: string;
}

export interface WrappedData {
  movies: Movie[];
  watchLog: WatchLogMap;
}

/* ------------------------------ Internal model ------------------------------ */

interface YearTitle {
  movie: Movie;
  entry: WatchLogEntry;
  episodesWatched: number;   // episodes counted inside the target year
  isSeries: boolean;
  lastActivity: string;      // ISO date/datetime of most recent in-year activity
}

const EP_FALLBACK_MINUTES = 45;
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function inYear(dateStr: string | undefined, year: number): boolean {
  return Boolean(dateStr && dateStr.slice(0, 4) === String(year));
}

function epRuntimeMinutes(movie: Movie): number {
  // For series, movie.runtime holds the average episode length (see lib/tmdb).
  return movie.runtime && movie.runtime > 0 ? movie.runtime : EP_FALLBACK_MINUTES;
}

/** Count a series' episodes watched inside `year`, honoring explicit per-episode watchedAt. */
function seriesEpisodesInYear(movie: Movie, entry: WatchLogEntry, year: number): number {
  const counts = movie.season_episode_counts ?? [];
  const explicit = entry.episodes ?? {};
  const hasExplicit = Object.keys(explicit).length > 0;
  let total = 0;

  if (hasExplicit) {
    for (const ep of Object.values(explicit)) {
      if (!ep.watched) continue;
      const at = ep.watchedAt?.slice(0, 10) || entry.watchedDate?.slice(0, 10) || '';
      if (inYear(at, year)) total += 1;
    }
    // Seasons marked watched that were never materialized into episode entries
    // still count fully when the entry date falls inside the year.
    if (inYear(entry.watchedDate, year)) {
      const materialized = new Set(Object.keys(explicit));
      for (const s of entry.watchedSeasons) {
        const seasonTotal = counts[s - 1] ?? 0;
        for (let e = 1; e <= seasonTotal; e += 1) {
          if (!materialized.has(episodeKey(s, e))) total += 1;
        }
      }
    }
    return total;
  }

  // Legacy season-level data only.
  if (!inYear(entry.watchedDate, year)) return 0;
  for (const s of entry.watchedSeasons) {
    total += counts[s - 1] ?? 0;
  }
  return total;
}

function lastActivityInYear(entry: WatchLogEntry, year: number): string {
  let latest = '';
  const explicit = entry.episodes ?? {};
  for (const ep of Object.values(explicit)) {
    if (!ep.watched) continue;
    const at = ep.watchedAt?.slice(0, 10) || entry.watchedDate?.slice(0, 10) || '';
    if (inYear(at, year) && at > latest) latest = at;
  }
  const wd = entry.watchedDate?.slice(0, 10) ?? '';
  if (inYear(wd, year) && wd > latest) latest = wd;
  return latest || wd;
}

/** Collect every title with in-year watch activity. */
function collectYear(data: WrappedData, year: number): YearTitle[] {
  const out: YearTitle[] = [];
  for (const movie of dedupeMovies(data.movies)) {
    const entry = data.watchLog[movie.id];
    if (!entry || entry.unwatched || entry.unknownDate || !entry.watchedDate) continue;
    const isSeries = movie.type === 'TV Series';
    const episodes = isSeries ? seriesEpisodesInYear(movie, entry, year) : 0;
    const titleInYear = isSeries
      ? episodes > 0 || (!Object.keys(entry.episodes ?? {}).length && !entry.watchedSeasons.length && inYear(entry.watchedDate, year))
      : inYear(entry.watchedDate, year);
    if (!titleInYear) continue;
    out.push({ movie, entry, episodesWatched: episodes, isSeries, lastActivity: lastActivityInYear(entry, year) });
  }
  return out;
}

function titleRef(t: YearTitle, ratingOverride?: number): WrappedTitleRef {
  return {
    id: t.movie.id,
    title: t.movie.title,
    release_year: t.movie.release_year,
    rating: ratingOverride ?? t.entry.rating,
    poster_path: t.movie.poster_path ?? undefined,
    backdrop_path: t.movie.backdrop_path ?? undefined,
    franchise: t.movie.franchise || t.entry.universe || undefined,
  };
}

/** Series completed = all known seasons/episodes watched (local fallback of getSeriesStatus). */
function seriesCompleted(movie: Movie, entry: WatchLogEntry): boolean {
  if (entry.statusOverride === 'dropped') return false;
  const counts = movie.season_episode_counts ?? [];
  const totalSeasons = entry.totalSeasons || movie.total_seasons || counts.length;
  if (!totalSeasons) return false;
  const explicit = entry.episodes ?? {};
  if (Object.keys(explicit).length) {
    // Every episode in every known season must be watched.
    for (let s = 1; s <= counts.length; s += 1) {
      for (let e = 1; e <= (counts[s - 1] ?? 0); e += 1) {
        if (!explicit[episodeKey(s, e)]?.watched) return false;
      }
    }
    return true;
  }
  return entry.watchedSeasons.length >= totalSeasons;
}

/* --------------------------- Personality rules ------------------------------ */
// Simple, documented heuristics — first match wins:
//  1. Night Owl      — ≥60% of in-year log timestamps fall between 22:00–05:00
//  2. Franchise Loyalist — one franchise/universe accounts for ≥40% of titles (min 3)
//  3. Genre Hopper   — titles span ≥6 distinct genres
//  4. Marathoner     — ≥20 titles or ≥150 episodes in the year
//  5. New Collector  — fewer than 10 titles
//  6. Steady Viewer  — everything else
function watcherPersonality(items: YearTitle[]): { title: string; reason: string } {
  const nightHours = items.filter(({ entry }) => {
    if (!entry.loggedAt) return false;
    const h = new Date(entry.loggedAt).getHours();
    return h >= 22 || h < 5;
  }).length;
  if (items.length >= 5 && nightHours / items.length >= 0.6) {
    return { title: 'Night Owl', reason: 'Most of your watches happened after 10pm.' };
  }

  const franchiseCounts = new Map<string, number>();
  for (const { movie, entry } of items) {
    const f = (movie.franchise || entry.universe || '').trim();
    if (f) franchiseCounts.set(f, (franchiseCounts.get(f) ?? 0) + 1);
  }
  const topFranchise = [...franchiseCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topFranchise && topFranchise[1] >= 3 && topFranchise[1] / items.length >= 0.4) {
    return { title: 'Franchise Loyalist', reason: `${topFranchise[0]} alone was ${Math.round((topFranchise[1] / items.length) * 100)}% of your year.` };
  }

  const genres = new Set(items.flatMap(({ movie }) => movie.genres));
  if (genres.size >= 6) {
    return { title: 'Genre Hopper', reason: `You watched across ${genres.size} different genres.` };
  }

  const episodes = items.reduce((s, t) => s + t.episodesWatched, 0);
  if (items.length >= 20 || episodes >= 150) {
    return { title: 'Marathoner', reason: episodes >= 150 ? `${episodes} episodes — serious commitment.` : `${items.length} titles logged this year.` };
  }
  if (items.length < 10) {
    return { title: 'New Collector', reason: 'A smaller year — every title counted.' };
  }
  return { title: 'Steady Viewer', reason: 'A consistent, well-rounded year of watching.' };
}

function ratingLabel(avg: number | null): string {
  if (avg === null) return 'Unrated year';
  if (avg >= 4) return 'Generous critic';
  if (avg < 3) return 'Tough crowd';
  return 'Balanced viewer';
}

/* --------------------------------- compute ---------------------------------- */

export function computeWrapped(year: number, data: WrappedData): WrappedStats {
  const items = collectYear(data, year);
  const movies = items.filter((t) => !t.isSeries);
  const series = items.filter((t) => t.isSeries);
  const episodes = items.reduce((s, t) => s + t.episodesWatched, 0);

  const minutes =
    movies.reduce((s, t) => s + (t.movie.type === 'Movie' ? t.movie.runtime ?? 0 : 0), 0) +
    series.reduce((s, t) => s + t.episodesWatched * epRuntimeMinutes(t.movie), 0);
  const hours = Math.round((minutes / 60) * 10) / 10;

  // Monthly + binge-day buckets keyed by local YYYY-MM-DD / YYYY-MM.
  const monthly = new Array(12).fill(0) as number[];
  const dayCounts = new Map<string, number>();
  const bump = (dateStr: string | undefined, n: number) => {
    if (!dateStr) return;
    const d = dateStr.slice(0, 10);
    const month = Number(d.slice(5, 7)) - 1;
    if (month >= 0 && month < 12) monthly[month] = (monthly[month] ?? 0) + n;
    dayCounts.set(d, (dayCounts.get(d) ?? 0) + n);
  };
  for (const t of items) {
    if (t.isSeries) {
      // Distribute episode count across days when per-episode dates exist;
      // otherwise attribute the whole count to the entry date.
      const explicit = Object.values(t.entry.episodes ?? {}).filter((e) => e.watched);
      if (explicit.length) {
        for (const ep of explicit) {
          const at = ep.watchedAt?.slice(0, 10) || t.entry.watchedDate?.slice(0, 10);
          if (inYear(at, year)) bump(at, 1);
        }
      } else {
        bump(t.entry.watchedDate, t.episodesWatched);
      }
    } else {
      bump(t.entry.watchedDate, 1);
    }
  }
  const monthlyList: WrappedMonth[] = monthly.map((count, i) => ({ month: i, label: MONTH_LABELS[i] ?? '', count }));
  const busiestMonth = monthlyList.reduce<WrappedMonth | null>((best, m) => (m.count > (best?.count ?? 0) ? m : best), null);

  const binge = [...dayCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  const bingeLabel = binge
    ? new Date(`${binge[0]}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : '';

  // Genres with share of in-year titles.
  const genreCounts = new Map<string, number>();
  for (const t of items) for (const g of new Set(t.movie.genres)) genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
  const topGenres: WrappedGenre[] = [...genreCounts.entries()]
    .map(([genre, count]) => ({ genre, count, share: items.length ? Math.round((count / items.length) * 100) : 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const franchiseCounts = new Map<string, number>();
  for (const t of items) {
    const f = (t.movie.franchise || t.entry.universe || '').trim();
    if (f) franchiseCounts.set(f, (franchiseCounts.get(f) ?? 0) + 1);
  }
  const topFranchiseEntry = [...franchiseCounts.entries()].sort((a, b) => b[1] - a[1])[0];

  const rated = items.filter((t) => t.entry.rating > 0);
  const byRating = (a: YearTitle, b: YearTitle) =>
    b.entry.rating - a.entry.rating || b.lastActivity.localeCompare(a.lastActivity);
  const pickOfYear = (pool: YearTitle[]) => {
    const candidates = pool.filter((t) => t.entry.rating > 0).sort(byRating);
    return candidates[0] ? titleRef(candidates[0]) : null;
  };

  const ratedMovies = movies.filter((t) => t.movie.runtime && t.movie.runtime > 0);
  const longest = [...ratedMovies].sort((a, b) => (b.movie.runtime ?? 0) - (a.movie.runtime ?? 0))[0];
  const shortest = [...ratedMovies].sort((a, b) => (a.movie.runtime ?? 0) - (b.movie.runtime ?? 0))[0];
  const withYear = items.filter((t) => t.movie.release_year);
  const oldest = [...withYear].sort((a, b) => (a.movie.release_year ?? 0) - (b.movie.release_year ?? 0))[0];

  const decadeMap = new Map<number, number>();
  for (const t of withYear) {
    const d = Math.floor((t.movie.release_year ?? 0) / 10) * 10;
    if (d) decadeMap.set(d, (decadeMap.get(d) ?? 0) + 1);
  }
  const decades: WrappedDecade[] = [...decadeMap.entries()]
    .map(([decade, count]) => ({ decade, count }))
    .sort((a, b) => b.decade - a.decade);

  const avg = rated.length ? rated.reduce((s, t) => s + t.entry.rating, 0) / rated.length : null;
  const fiveStar = rated.filter((t) => t.entry.rating >= 5).length;

  const seriesCompletedCount = series.filter((t) => seriesCompleted(t.movie, t.entry)).length;
  const seriesDroppedCount = series.filter((t) => t.entry.statusOverride === 'dropped').length;

  // Previous-year totals for comparison (titles / episodes / hours only).
  let previousYear: WrappedStats['previousYear'] = null;
  const prevItems = collectYear(data, year - 1);
  if (prevItems.length) {
    const prevMovies = prevItems.filter((t) => !t.isSeries);
    const prevSeries = prevItems.filter((t) => t.isSeries);
    const prevEpisodes = prevItems.reduce((s, t) => s + t.episodesWatched, 0);
    const prevMinutes =
      prevMovies.reduce((s, t) => s + (t.movie.runtime ?? 0), 0) +
      prevSeries.reduce((s, t) => s + t.episodesWatched * epRuntimeMinutes(t.movie), 0);
    previousYear = {
      titles: prevItems.length,
      episodes: prevEpisodes,
      hours: Math.round((prevMinutes / 60) * 10) / 10,
    };
  }

  const backdrop =
    items.map((t) => t.movie.backdrop_path).find(Boolean)
    ?? items.map((t) => t.movie.poster_path).find(Boolean);

  return {
    year,
    generatedAt: new Date().toISOString(),
    totals: {
      movies: movies.length,
      series: series.length,
      episodes,
      titles: items.length,
      hours,
      days: Math.round((hours / 24) * 10) / 10,
    },
    previousYear,
    monthly: monthlyList,
    busiestMonth,
    topGenres,
    topFranchise: topFranchiseEntry ? { name: topFranchiseEntry[0], count: topFranchiseEntry[1] } : null,
    movieOfYear: pickOfYear(movies),
    seriesOfYear: pickOfYear(series),
    topRated: [...items].sort(byRating).slice(0, 5).map((t) => titleRef(t)),
    ratingStats: {
      average: avg === null ? null : Math.round(avg * 10) / 10,
      fiveStar,
      label: ratingLabel(avg),
    },
    biggestBingeDay: binge ? { date: binge[0], label: bingeLabel, count: binge[1] } : null,
    longestMovie: longest ? titleRef(longest) : null,
    shortestMovie: shortest && shortest !== longest ? titleRef(shortest) : null,
    oldestMovie: oldest ? titleRef(oldest) : null,
    decades,
    seriesCompleted: seriesCompletedCount,
    seriesDropped: seriesDroppedCount,
    personality: watcherPersonality(items),
    backdropPath: backdrop ?? undefined,
  };
}

/** Years worth showing in the archive: any year with ≥5 logged titles. */
export function wrappedCandidateYears(data: WrappedData, currentYear: number): number[] {
  const years = new Set<number>();
  for (const movie of dedupeMovies(data.movies)) {
    const entry = data.watchLog[movie.id];
    if (!entry?.watchedDate || entry.unwatched) continue;
    const y = Number(entry.watchedDate.slice(0, 4));
    if (y >= 2000 && y <= currentYear) years.add(y);
    // Episode-level activity can fall in a different year than watchedDate.
    for (const ep of Object.values(entry.episodes ?? {})) {
      if (ep.watched && ep.watchedAt) {
        const ey = Number(ep.watchedAt.slice(0, 4));
        if (ey >= 2000 && ey <= currentYear) years.add(ey);
      }
    }
  }
  return [...years].sort((a, b) => b - a);
}

/** A year has enough data for a Wrapped when ≥5 titles were logged in it. */
export function hasEnoughWrappedData(year: number, data: WrappedData): boolean {
  return computeWrapped(year, data).totals.titles >= 5;
}

export interface FavoriteActor {
  id: number;
  name: string;
  profile_path: string | null;
  count: number;
  titles: string[];
}

/**
 * Find the actor who appeared most frequently across watched titles in `year`.
 * Caps TMDB credit lookups to the top 25 most-watched/highest-rated titles for speed.
 */
export async function computeFavoriteActor(
  movies: Movie[],
  watchLog: WatchLogMap,
  year: number,
): Promise<FavoriteActor | null> {
  const candidates = collectYear({ movies, watchLog }, year)
    .filter(
      (t): t is YearTitle & { movie: Movie & { tmdb_id: number } } =>
        typeof t.movie.tmdb_id === 'number' && t.movie.tmdb_id > 0,
    )
    .sort(
      (a, b) =>
        b.entry.rating - a.entry.rating ||
        b.episodesWatched - a.episodesWatched ||
        b.lastActivity.localeCompare(a.lastActivity),
    )
    .slice(0, 25);

  if (candidates.length < 2) return null;

  const creditsList = await Promise.all(
    candidates.map(async (item) => {
      try {
        const mediaType = item.movie.type === 'TV Series' ? 'tv' : 'movie';
        const cast = await getMediaCredits(item.movie.tmdb_id, mediaType, 6);
        return { title: item.movie.title, cast };
      } catch {
        return { title: item.movie.title, cast: [] };
      }
    }),
  );

  const actorMap = new Map<
    number,
    { id: number; name: string; profile_path: string | null; titles: string[] }
  >();

  for (const { title, cast } of creditsList) {
    const seenInTitle = new Set<number>();
    for (const member of cast) {
      if (!member.id || !member.name || seenInTitle.has(member.id)) continue;
      seenInTitle.add(member.id);
      const existing = actorMap.get(member.id);
      if (existing) {
        existing.titles.push(title);
        if (!existing.profile_path && member.profile_path) {
          existing.profile_path = member.profile_path;
        }
      } else {
        actorMap.set(member.id, {
          id: member.id,
          name: member.name,
          profile_path: member.profile_path ?? null,
          titles: [title],
        });
      }
    }
  }

  let best: FavoriteActor | null = null;
  for (const actor of actorMap.values()) {
    const count = actor.titles.length;
    if (count < 2) continue;
    if (
      !best ||
      count > best.count ||
      (count === best.count && Boolean(actor.profile_path) && !best.profile_path)
    ) {
      best = {
        id: actor.id,
        name: actor.name,
        profile_path: actor.profile_path,
        count,
        titles: actor.titles,
      };
    }
  }

  return best;
}
