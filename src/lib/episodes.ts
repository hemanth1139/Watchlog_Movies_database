import type { Movie } from '../types/movie';
import { episodeKey, type EpisodeLogEntry, type WatchLogEntry } from '../types/watchLog';
import { getTVSeason, getVerifiedMovieDetails } from './tmdb';
import { episodesWatchedCount } from './stats';

/* ------------------------------ TMDB episode data ----------------------------- */

export interface EpisodeInfo {
  season: number;
  number: number;
  title: string;
  airDate?: string;
  runtime?: number;
}

export interface SeasonInfo {
  number: number;
  name?: string;
  episodes: EpisodeInfo[];
}

const MAX_SEASONS_CACHE_ENTRIES = 500;
const seasonsCache = new Map<string, Promise<SeasonInfo[] | null>>();

function cacheSeasons(cacheKey: string, promise: Promise<SeasonInfo[] | null>) {
  if (seasonsCache.size >= MAX_SEASONS_CACHE_ENTRIES) {
    const oldest = seasonsCache.keys().next().value;
    if (oldest !== undefined) seasonsCache.delete(oldest);
  }
  seasonsCache.set(cacheKey, promise);
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Fetch (and cache) the full season/episode structure for a series. Returns null when no data is available. */
export function getSeriesSeasons(movie: Movie): Promise<SeasonInfo[] | null> {
  if (movie.type !== 'TV Series') return Promise.resolve(null);
  const cacheKey = [
    movie.id,
    movie.tmdb_id ?? '',
    movie.total_seasons ?? '',
    (movie.season_episode_counts ?? []).join(','),
  ].join('|');
  const cached = seasonsCache.get(cacheKey);
  if (cached) return cached;

  // Never leave the UI stuck on "Loading…": if TMDB is slow or unreachable,
  // fall back to locally cached season/episode counts after 12s.
  let timedOut = false;
  const promise = Promise.race([
    (async (): Promise<SeasonInfo[] | null> => {
    try {
      const details = await getVerifiedMovieDetails(movie);
      const tmdbId = details?.id ?? movie.tmdb_id;
      if (!details || !tmdbId) return fallbackSeasons(movie);

      const seasonNumbers = (details.seasons ?? [])
        .map((s) => s.season_number)
        .filter((n) => n > 0)
        .sort((a, b) => a - b);
      const episodeCountBySeason = new Map(
        (details.seasons ?? [])
          .filter((s) => s.season_number > 0)
          .map((s) => [s.season_number, s.episode_count] as const)
      );
      const numbers = seasonNumbers.length
        ? seasonNumbers
        : Array.from({ length: movie.total_seasons ?? details.number_of_seasons ?? movie.season_episode_counts?.length ?? 0 }, (_, i) => i + 1);
      if (!numbers.length) return fallbackSeasons(movie);

      const seasons = await Promise.all(numbers.map(async (n) => {
        const data = await getTVSeason(tmdbId, n);
        const episodes: EpisodeInfo[] = (data?.episodes ?? [])
          .filter((e) => typeof e.episode_number === 'number')
          .sort((a, b) => a.episode_number - b.episode_number)
          .map((e) => ({
            season: n,
            number: e.episode_number,
            title: e.name || `Episode ${e.episode_number}`,
            airDate: e.air_date ?? undefined,
            runtime: e.runtime ?? undefined,
          }));
        if (episodes.length) return { number: n, name: data?.name, episodes } satisfies SeasonInfo;
        const count = data?.episode_count || episodeCountBySeason.get(n) || movie.season_episode_counts?.[n - 1] || 0;
        return {
          number: n,
          name: data?.name ?? details.seasons?.find((s) => s.season_number === n)?.name,
          episodes: Array.from({ length: count }, (_, i) => ({
            season: n,
            number: i + 1,
            title: `Episode ${i + 1}`,
          })),
        } satisfies SeasonInfo;
      }));
      const usable = seasons.filter((s) => s.episodes.length > 0);
      return usable.length ? usable : fallbackSeasons(movie);
    } catch {
      return fallbackSeasons(movie);
    }
    })(),
    new Promise<SeasonInfo[] | null>((resolve) => {
      setTimeout(() => {
        timedOut = true;
        resolve(fallbackSeasons(movie));
      }, 12000);
    }),
  ]);

  cacheSeasons(cacheKey, promise);
  void promise.then((result) => {
    // Evict timed-out races and empty results so a later call retries fresh
    // data instead of serving a permanently cached fallback. The identity
    // check keeps a stale callback from deleting a newer cache entry.
    if ((timedOut || !result?.length) && seasonsCache.get(cacheKey) === promise) {
      seasonsCache.delete(cacheKey);
    }
  });
  return promise;
}

/** Build episode stubs from local season_episode_counts when TMDB is unavailable. */
function fallbackSeasons(movie: Movie): SeasonInfo[] | null {
  const counts = movie.season_episode_counts ?? [];
  const total = movie.total_seasons ?? counts.length;
  if (!total) return null;
  return Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    const count = counts[i] ?? 0;
    return {
      number: n,
      episodes: Array.from({ length: count }, (_, j) => ({
        season: n,
        number: j + 1,
        title: `Episode ${j + 1}`,
      })),
    };
  }).filter((s) => s.episodes.length > 0);
}

/* ------------------------------ Watched-state helpers ------------------------ */

/** Effective watched state: explicit episode entry wins; otherwise legacy season-level marks apply (migration). */
export function isEpisodeWatched(entry: WatchLogEntry | undefined, season: number, episode: number): boolean {
  if (!entry) return false;
  const explicit = entry.episodes?.[episodeKey(season, episode)];
  if (explicit) return explicit.watched;
  return entry.watchedSeasons.includes(season);
}

export function countEpisodesWatched(movie: Movie, entry: WatchLogEntry | undefined): number {
  return episodesWatchedCount(movie, entry);
}

export function totalEpisodeCount(movie: Movie, seasons: SeasonInfo[] | null): number {
  if (seasons?.length) return seasons.reduce((sum, s) => sum + s.episodes.length, 0);
  const counts = movie.season_episode_counts ?? [];
  if (counts.length) return counts.reduce((a, b) => a + b, 0);
  return 0;
}

export interface NextUp {
  season: number;
  episode: number;
  title: string;
  airDate?: string;
}

/** First unwatched episode in airing order. */
export function nextUpEpisode(
  entry: WatchLogEntry | undefined,
  seasons: SeasonInfo[] | null
): NextUp | null {
  if (!seasons?.length || !entry) return null;
  for (const season of seasons) {
    for (const ep of season.episodes) {
      if (!isEpisodeWatched(entry, ep.season, ep.number)) {
        return { season: ep.season, episode: ep.number, title: ep.title, airDate: ep.airDate };
      }
    }
  }
  return null;
}

export type DerivedSeriesStatus = 'not-started' | 'in-progress' | 'completed' | 'dropped' | 'unknown';

/** Auto status with manual 'dropped' override. */
export function getSeriesStatus(
  movie: Movie,
  entry: WatchLogEntry | undefined,
  seasons: SeasonInfo[] | null = null
): DerivedSeriesStatus {
  if (entry?.statusOverride === 'dropped') return 'dropped';

  const watched = countEpisodesWatched(movie, entry);
  const total = totalEpisodeCount(movie, seasons);

  if (watched > 0 && total > 0) {
    return watched >= total ? 'completed' : 'in-progress';
  }
  if (watched > 0) return 'in-progress';

  // Fall back to season-level progress when episode data is unavailable.
  const totalSeasons = entry?.totalSeasons || movie.total_seasons || 0;
  const watchedSeasons = new Set((entry?.watchedSeasons ?? []).filter((s) => s > 0 && (!totalSeasons || s <= totalSeasons))).size;
  if (!totalSeasons) return 'unknown';
  if (watchedSeasons >= totalSeasons) return 'completed';
  if (watchedSeasons > 0) return 'in-progress';
  return 'not-started';
}

/** True when an aired episode is newer than the most recent watch activity. */
export function hasNewEpisode(
  entry: WatchLogEntry | undefined,
  seasons: SeasonInfo[] | null
): boolean {
  if (!entry || !seasons?.length) return false;
  const today = todayKey();
  let latestAired: string | undefined;
  let lastWatched: string | undefined;
  for (const season of seasons) {
    for (const ep of season.episodes) {
      if (ep.airDate && ep.airDate <= today && (!latestAired || ep.airDate > latestAired)) {
        latestAired = ep.airDate;
      }
      const log = entry.episodes?.[episodeKey(ep.season, ep.number)];
      const at = log?.watchedAt;
      if (at && (!lastWatched || at > lastWatched)) lastWatched = at;
    }
  }
  const baseline = lastWatched ?? entry.watchedDate?.slice(0, 10);
  if (!latestAired || !baseline) return false;
  if (latestAired <= baseline) return false;
  // Only badge when that newest aired episode (or any aired ep after baseline) is unwatched.
  for (const season of seasons) {
    for (const ep of season.episodes) {
      if (ep.airDate && ep.airDate > baseline && ep.airDate <= today && !isEpisodeWatched(entry, ep.season, ep.number)) {
        return true;
      }
    }
  }
  return false;
}

/* ------------------------------ Episode mutations ---------------------------- */

/**
 * Materialize legacy season-level watched data into explicit per-episode entries
 * (the migration), without discarding anything: explicit entries always win.
 */
export function materializeEpisodes(
  entry: WatchLogEntry,
  seasons: SeasonInfo[] | null,
  movie: Movie
): Record<string, EpisodeLogEntry> {
  const episodes: Record<string, EpisodeLogEntry> = { ...(entry.episodes ?? {}) };
  const counts = movie.season_episode_counts ?? [];
  for (const seasonNumber of entry.watchedSeasons) {
    const season = seasons?.find((s) => s.number === seasonNumber);
    if (season?.episodes.length) {
      for (const ep of season.episodes) {
        const key = episodeKey(ep.season, ep.number);
        episodes[key] ??= { watched: true, watchedAt: entry.watchedDate?.slice(0, 10) || undefined };
      }
    } else {
      const count = counts[seasonNumber - 1] ?? 0;
      for (let n = 1; n <= count; n += 1) {
        const key = episodeKey(seasonNumber, n);
        episodes[key] ??= { watched: true, watchedAt: entry.watchedDate?.slice(0, 10) || undefined };
      }
    }
  }
  return episodes;
}

export interface EpisodePatch {
  episodes: Record<string, EpisodeLogEntry>;
  watchedSeasons: number[];
  watchedDate?: string;
}

/** Apply episode-level changes and recompute the season summary. */
export function applyEpisodeChanges(
  entry: WatchLogEntry,
  movie: Movie,
  seasons: SeasonInfo[] | null,
  changes: { season: number; episode: number; watched: boolean; rating?: number; note?: string }[]
): EpisodePatch {
  const episodes = materializeEpisodes(entry, seasons, movie);
  const today = todayKey();
  for (const change of changes) {
    const key = episodeKey(change.season, change.episode);
    const existing = episodes[key];
    episodes[key] = {
      watched: change.watched,
      watchedAt: change.watched ? (existing?.watchedAt ?? today) : existing?.watchedAt,
      rating: change.rating ?? existing?.rating,
      note: change.note ?? existing?.note,
    };
  }

  // Recompute watchedSeasons: a season counts as watched when every known episode is watched.
  const watchedSeasons = new Set<number>();
  if (seasons?.length) {
    for (const season of seasons) {
      if (season.episodes.length && season.episodes.every((ep) => episodes[episodeKey(ep.season, ep.number)]?.watched)) {
        watchedSeasons.add(season.number);
      }
    }
  } else {
    const counts = movie.season_episode_counts ?? [];
    for (let s = 1; s <= counts.length; s += 1) {
      const total = counts[s - 1] ?? 0;
      if (total > 0) {
        let all = true;
        for (let e = 1; e <= total; e += 1) {
          if (!episodes[episodeKey(s, e)]?.watched) { all = false; break; }
        }
        if (all) watchedSeasons.add(s);
      }
    }
  }
  // Preserve seasons marked watched that have no episode data at all.
  for (const s of entry.watchedSeasons) {
    const known = seasons?.find((season) => season.number === s);
    if (!known || known.episodes.length === 0) watchedSeasons.add(s);
  }

  const watchedDate = entry.watchedDate || today;
  return { episodes, watchedSeasons: [...watchedSeasons].sort((a, b) => a - b), watchedDate };
}
