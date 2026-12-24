import type { Movie, TMDBSearchResult, TMDBMovieDetails } from '../types/movie';
import { readAppState, writeAppState } from './appState';
import { mapTmdbGenreIds, normalizeGenreName } from './genres';
import cachedMoviePosterJson from './cachedMoviePosters.json?raw';

const TMDB_API_KEY = import.meta.env.VITE_TMDB_API_KEY || '';
const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE_URL = 'https://image.tmdb.org/t/p';
const TMDB_CACHE_KEY = 'watchlog.tmdb-csv-metadata.v8';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

type TmdbMetadata = Pick<
  Movie,
  'tmdb_id' | 'poster_path' | 'backdrop_path' | 'release_year' | 'overview' | 'original_language' | 'origin_country' | 'runtime' | 'total_seasons' | 'season_episode_counts'
>;
type CachedMetadata = { checkedAt: number; runtimeCheckedAt?: number; metadata: TmdbMetadata | null };
type MetadataCache = Record<string, CachedMetadata>;
type BundledPosterMetadata = Pick<Movie, 'tmdb_id' | 'poster_path' | 'release_year' | 'overview'>;
const BUNDLED_MOVIE_POSTERS = JSON.parse(cachedMoviePosterJson) as Record<string, BundledPosterMetadata>;

function getBundledPoster(movie: Pick<Movie, 'title' | 'type'>): BundledPosterMetadata | undefined {
  const title = movie.title.trim().toLowerCase().replace(/\s+/g, ' ');
  return BUNDLED_MOVIE_POSTERS[`${movie.type.toLowerCase()}:${title}`];
}

const KNOWN_METADATA_FALLBACKS: Record<string, TmdbMetadata> = {
  'the backrooms': {
    tmdb_id: 1083381,
    poster_path: '/rhGx6E3qRNMgj3i5su2oukNHwIQ.jpg',
    release_year: 2026,
    overview: 'An aspiring young filmmaker goes missing while investigating the disappearance of a child and finds himself in an unsettling, otherworldly realm of infinite empty rooms.',
  },
  'backrooms': {
    tmdb_id: 1083381,
    poster_path: '/rhGx6E3qRNMgj3i5su2oukNHwIQ.jpg',
    release_year: 2026,
    overview: 'An aspiring young filmmaker goes missing while investigating the disappearance of a child and finds himself in an unsettling, otherworldly realm of infinite empty rooms.',
  },
  'perfect blue': {
    tmdb_id: 10494,
    poster_path: '/6WTiOCfDPP8XV4jqfloiVWf7KHq.jpg',
    release_year: 1997,
    overview: 'A pop idol sheds her "good girl" image to venture into the acting world, but she quickly finds that the darker side of fame and obsession can be devastating to her sanity.',
  },
};

export type TMDBSearchError = 'missing-key' | 'offline' | 'timeout' | 'api' | null;

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 20000): Promise<Response> {
  const controller = new AbortController();
  const upstreamSignal = init.signal;
  const abortFromCaller = () => controller.abort();
  upstreamSignal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeout = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timeout);
    upstreamSignal?.removeEventListener('abort', abortFromCaller);
  }
}

async function fetchJsonWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 15000,
): Promise<{ response: Response; data: unknown }> {
  const controller = new AbortController();
  const upstreamSignal = init.signal;
  const abortFromCaller = () => controller.abort();
  let timedOut = false;
  if (upstreamSignal?.aborted) controller.abort();
  else upstreamSignal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeout = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    const data: unknown = await response.json();
    return { response, data };
  } catch (error) {
    if (timedOut) {
      const timeoutError = new Error('TMDB request timed out.');
      timeoutError.name = 'TimeoutError';
      throw timeoutError;
    }
    throw error;
  } finally {
    globalThis.clearTimeout(timeout);
    upstreamSignal?.removeEventListener('abort', abortFromCaller);
  }
}


function movieCacheKey(movie: Pick<Movie, 'title' | 'type' | 'release_year' | 'genres'>): string {
  const title = movie.title.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  const genres = [...movie.genres].map((genre) => normalizeGenreName(genre).toLowerCase()).sort().join(',');
  return `${movie.type}:${title}:${movie.release_year ?? 'unknown'}:${genres}`;
}

function normalizeTmdbTitle(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function canonicalGenreKey(genre: string): string {
  const compact = normalizeGenreName(genre).toLowerCase().replace(/[^a-z0-9]/g, '');
  return compact === 'scifi' ? 'sciencefiction' : compact;
}

function genreMatchScore(movie: Movie, candidate: TMDBSearchResult): number {
  const expectedGenres = new Set(movie.genres.map(canonicalGenreKey));
  return mapTmdbGenreIds(candidate.genre_ids)
    .filter((genre) => expectedGenres.has(canonicalGenreKey(genre))).length;
}

function readMetadataCache(): MetadataCache {
  try {
    const value = window.localStorage.getItem(TMDB_CACHE_KEY);
    return value ? JSON.parse(value) as MetadataCache : {};
  } catch {
    return {};
  }
}

function isCachedMetadata(value: unknown): value is CachedMetadata {
  if (!value || typeof value !== 'object') return false;
  const entry = value as CachedMetadata;
  return typeof entry.checkedAt === 'number'
    && (entry.metadata === null || typeof entry.metadata === 'object')
    && (entry.runtimeCheckedAt === undefined || typeof entry.runtimeCheckedAt === 'number');
}

function metadataFreshness(entry: CachedMetadata): number {
  return Math.max(entry.checkedAt, entry.runtimeCheckedAt ?? 0);
}

function writeLocalMetadataCache(cache: MetadataCache): boolean {
  const now = Date.now();
  const entries = Object.entries(cache).filter(([, value]) => now - value.checkedAt <= CACHE_TTL_MS);
  try {
    window.localStorage.setItem(TMDB_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
    return true;
  } catch {
    try {
      const trimmed = Object.fromEntries(entries.sort((a, b) => b[1].checkedAt - a[1].checkedAt).slice(0, 1500));
      window.localStorage.setItem(TMDB_CACHE_KEY, JSON.stringify(trimmed));
      return true;
    } catch {
      console.warn('TMDB metadata cache could not be saved; metadata remains available for this session.');
      return false;
    }
  }
}

let remoteMetadataSyncTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleRemoteMetadataSync(): void {
  if (typeof window === 'undefined') return;
  if (remoteMetadataSyncTimer) clearTimeout(remoteMetadataSyncTimer);
  remoteMetadataSyncTimer = setTimeout(() => {
    remoteMetadataSyncTimer = undefined;
    void writeAppState('tmdb-metadata', readMetadataCache()).catch(() => undefined);
  }, 1200);
}

function writeMetadataCache(cache: MetadataCache): boolean {
  const saved = writeLocalMetadataCache(cache);
  if (saved) scheduleRemoteMetadataSync();
  return saved;
}

/** Merge the shared Neon metadata cache into this browser before movies are enriched. */
export async function hydrateMetadataCacheFromServer(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const remote = await Promise.race([
      readAppState<MetadataCache>('tmdb-metadata'),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    if (!remote || typeof remote !== 'object') return;
    const local = readMetadataCache();
    const now = Date.now();
    let changed = false;
    for (const [key, value] of Object.entries(remote)) {
      if (!isCachedMetadata(value) || now - value.checkedAt > CACHE_TTL_MS) continue;
      const existing = local[key];
      const valueHasMetadata = Boolean(value.metadata);
      const existingHasMetadata = Boolean(existing?.metadata);
      if (!existing
        || (valueHasMetadata && !existingHasMetadata)
        || (valueHasMetadata === existingHasMetadata && metadataFreshness(value) > metadataFreshness(existing))) {
        local[key] = value;
        changed = true;
      }
    }
    if (changed) writeLocalMetadataCache(local);
  } catch {
    // The local cache remains usable when Neon is unavailable.
  }
}

export function applyCachedTmdbMetadata(movies: Movie[]): Movie[] {
  const cache = readMetadataCache();
  return movies.map((movie) => {
    const fallback = KNOWN_METADATA_FALLBACKS[movie.title.trim().toLowerCase()];
    const bundledPoster = getBundledPoster(movie);
    const cached = cache[movieCacheKey(movie)];
    if (!cached?.metadata || Date.now() - cached.checkedAt > CACHE_TTL_MS) {
      if ((fallback || bundledPoster) && !movie.poster_path) {
        return {
          ...movie,
          ...fallback,
          ...bundledPoster,
          release_year: movie.release_year ?? bundledPoster?.release_year ?? fallback?.release_year,
        };
      }
      return movie;
    }
    if (movie.release_year && cached.metadata.release_year && movie.release_year !== cached.metadata.release_year) return movie;
    return {
      ...movie,
      ...cached.metadata,
      poster_path: cached.metadata.poster_path || bundledPoster?.poster_path || fallback?.poster_path || movie.poster_path,
      tmdb_id: cached.metadata.tmdb_id || bundledPoster?.tmdb_id || fallback?.tmdb_id || movie.tmdb_id,
      release_year: movie.release_year ?? cached.metadata.release_year ?? bundledPoster?.release_year ?? fallback?.release_year,
    };
  });
}

export function cacheMovieMetadata(movie: Movie): void {
  if (!movie.tmdb_id && !movie.poster_path && !movie.original_language && movie.runtime === undefined && !movie.season_episode_counts?.length) return;
  const cache = readMetadataCache();
  const key = movieCacheKey(movie);
  const existing = cache[key]?.metadata;
  cache[key] = {
    checkedAt: Date.now(),
    runtimeCheckedAt: (movie.runtime !== undefined || movie.season_episode_counts?.length) ? Date.now() : cache[key]?.runtimeCheckedAt,
    metadata: {
      ...existing,
      tmdb_id: movie.tmdb_id ?? existing?.tmdb_id,
      poster_path: movie.poster_path ?? existing?.poster_path,
      backdrop_path: movie.backdrop_path ?? existing?.backdrop_path,
      release_year: movie.release_year ?? existing?.release_year,
      overview: movie.overview ?? existing?.overview,
      original_language: movie.original_language ?? existing?.original_language,
      origin_country: movie.origin_country ?? existing?.origin_country,
      runtime: movie.runtime ?? existing?.runtime,
      total_seasons: movie.total_seasons ?? existing?.total_seasons,
      season_episode_counts: movie.season_episode_counts ?? existing?.season_episode_counts,
    },
  };
  writeMetadataCache(cache);
}

export function extractSeasonEpisodeCounts(details: TMDBMovieDetails | null | undefined): number[] | undefined {
  if (!details?.seasons?.length) return undefined;
  const today = new Date().toISOString().slice(0, 10);
  const counts = details.seasons
    .filter((s) => s.season_number > 0 && (s.episode_count ?? 0) > 0 && (!s.air_date || s.air_date <= today))
    .sort((a, b) => a.season_number - b.season_number)
    .map((s) => s.episode_count ?? 0);
  return counts.length ? counts : undefined;
}

export async function enrichRuntimesFromTMDB(
  movies: Movie[],
  onBatchUpdated: (updates: Map<string, Partial<Movie>>) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!TMDB_API_KEY || typeof window === 'undefined') return;
  const cache = readMetadataCache();
  const now = Date.now();
  const queue = movies.filter((movie) => {
    const hasDuration = movie.type === 'Movie'
      ? (movie.runtime ?? 0) > 0
      : Boolean(movie.season_episode_counts?.length);
    if (hasDuration) return false;
    const cached = cache[movieCacheKey(movie)];
    if (cached?.runtimeCheckedAt && now - cached.runtimeCheckedAt <= CACHE_TTL_MS) return false;
    return true;
  });
  if (!queue.length) return;

  let nextIndex = 0;
  let consecutiveFailures = 0;
  let pending = new Map<string, Partial<Movie>>();

  const flush = () => {
    if (!pending.size) return;
    onBatchUpdated(pending);
    pending = new Map();
    writeMetadataCache(cache);
  };

  const worker = async () => {
    while (nextIndex < queue.length && consecutiveFailures < 4 && !signal?.aborted) {
      const movie = queue[nextIndex++];
      if (!movie) continue;
      const details = await getVerifiedMovieDetails(movie);
      if (signal?.aborted) return;
      if (!details) {
        consecutiveFailures += 1;
        continue;
      }
      consecutiveFailures = 0;
      const seasonCounts = movie.type === 'TV Series' ? extractSeasonEpisodeCounts(details) : undefined;
      const runtime = movie.type === 'Movie'
        ? (details.runtime && details.runtime > 0 ? details.runtime : undefined)
        : (details.episode_run_time?.[0] && details.episode_run_time[0] > 0 ? details.episode_run_time[0] : undefined);
      const totalSeasons = movie.type === 'TV Series'
        ? (seasonCounts?.length || details.number_of_seasons || undefined)
        : undefined;
      const patch: Partial<Movie> = {
        tmdb_id: movie.tmdb_id ?? details.id,
        poster_path: movie.poster_path ?? details.poster_path,
        backdrop_path: movie.backdrop_path ?? details.backdrop_path,
        overview: movie.overview ?? details.overview,
        runtime: runtime ?? movie.runtime,
        total_seasons: totalSeasons ?? movie.total_seasons,
        season_episode_counts: seasonCounts ?? movie.season_episode_counts,
      };
      const key = movieCacheKey(movie);
      const existing = cache[key]?.metadata;
      cache[key] = {
        checkedAt: cache[key]?.checkedAt ?? Date.now(),
        runtimeCheckedAt: Date.now(),
        metadata: {
          ...existing,
          tmdb_id: patch.tmdb_id,
          poster_path: patch.poster_path,
          backdrop_path: patch.backdrop_path,
          release_year: movie.release_year ?? existing?.release_year,
          overview: patch.overview,
          original_language: existing?.original_language,
          origin_country: existing?.origin_country,
          runtime: patch.runtime,
          total_seasons: patch.total_seasons,
          season_episode_counts: patch.season_episode_counts,
        },
      };
      if (patch.runtime || patch.season_episode_counts?.length || patch.backdrop_path) {
        pending.set(movie.id, patch);
      }
      if (pending.size >= 10) flush();
    }
  };

  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, () => worker()));
  if (!signal?.aborted) {
    flush();
    writeMetadataCache(cache);
  }
}

export async function enrichMoviesFromTMDB(
  movies: Movie[],
  onMovieEnriched: (movieId: string, metadata: TmdbMetadata) => void
): Promise<boolean> {
  if (!TMDB_API_KEY || typeof window === 'undefined') return false;

  const cache = readMetadataCache();
  const queue = movies.filter((movie) => {
    if (movie.poster_path || getBundledPoster(movie)?.poster_path) return false;
    const cached = cache[movieCacheKey(movie)];
    const cacheExpired = !cached || Date.now() - cached.checkedAt > CACHE_TTL_MS;
    const posterMissingFromCache = Boolean(cached && !movie.poster_path && !cached.metadata?.poster_path
      && !KNOWN_METADATA_FALLBACKS[movie.title.trim().toLowerCase()]?.poster_path
      && Date.now() - cached.checkedAt > 24 * 60 * 60 * 1000);
    return cacheExpired || posterMissingFromCache;
  });
  const batch = queue.slice(0, 24);
  let nextIndex = 0;
  let consecutiveFailures = 0;
  let nextEnrichmentStart = 0;
  let processedSinceCacheWrite = 0;

  const worker = async () => {
    while (nextIndex < batch.length && consecutiveFailures < 4) {
      const movie = batch[nextIndex++];
      if (!movie) continue;
      const scheduledStart = Math.max(Date.now(), nextEnrichmentStart);
      nextEnrichmentStart = scheduledStart + 900;
      if (scheduledStart > Date.now()) await new Promise((resolve) => window.setTimeout(resolve, scheduledStart - Date.now()));
      const key = movieCacheKey(movie);
      const type = movie.type === 'TV Series' ? 'tv' : 'movie';
      const initialSearch = await searchTMDBDetailed(movie.title, type, movie.release_year);

      if (initialSearch.error) {
        consecutiveFailures += 1;
        const existing = cache[key];
        cache[key] = {
          checkedAt: existing?.metadata ? existing.checkedAt : Date.now(),
          runtimeCheckedAt: existing?.runtimeCheckedAt,
          metadata: existing?.metadata ?? null,
        };
        processedSinceCacheWrite += 1;
        continue;
      }

      consecutiveFailures = 0;
      const findTitleMatches = (results: TMDBSearchResult[], searchTitle = movie.title) => {
        const norm = normalizeTmdbTitle(searchTitle);
        return results.filter((result) => [result.title, result.name, result.original_title, result.original_name]
          .some((candidate) => candidate && normalizeTmdbTitle(candidate) === norm));
      };
      let titleMatches = findTitleMatches(initialSearch.results);
      let yearMatches = movie.release_year
        ? titleMatches.filter((candidate) => getReleaseYear(candidate.release_date || candidate.first_air_date) === movie.release_year)
        : titleMatches;

      // Try an unfiltered title search when the CSV festival/release year differs from TMDB's main date.
      if (!yearMatches.length && movie.release_year) {
        const fallbackSearch = await searchTMDBDetailed(movie.title, type);
        if (!fallbackSearch.error) {
          titleMatches = findTitleMatches(fallbackSearch.results);
          yearMatches = titleMatches.filter((candidate) => getReleaseYear(candidate.release_date || candidate.first_air_date) === movie.release_year);
        }
      }

      // If searching with leading "The " returns no matches (e.g. "The Backrooms" vs TMDB's "Backrooms"),
      // strip leading "The " from the title and retry TMDB search query.
      const hasLeadingThe = /^the\s+/i.test(movie.title);
      const strippedTitle = movie.title.replace(/^the\s+/i, '').trim();
      if ((!yearMatches.length && !titleMatches.length) && hasLeadingThe) {
        const strippedSearch = await searchTMDBDetailed(strippedTitle, type, movie.release_year);
        if (!strippedSearch.error && strippedSearch.results.length) {
          titleMatches = findTitleMatches(strippedSearch.results, strippedTitle);
          yearMatches = movie.release_year
            ? titleMatches.filter((candidate) => getReleaseYear(candidate.release_date || candidate.first_air_date) === movie.release_year)
            : titleMatches;
        }
        if (!yearMatches.length && !titleMatches.length) {
          const strippedFallback = await searchTMDBDetailed(strippedTitle, type);
          if (!strippedFallback.error && strippedFallback.results.length) {
            titleMatches = findTitleMatches(strippedFallback.results, strippedTitle);
            yearMatches = movie.release_year
              ? titleMatches.filter((candidate) => getReleaseYear(candidate.release_date || candidate.first_air_date) === movie.release_year)
              : titleMatches;
          }
        }
      }

      const candidates = yearMatches.length ? yearMatches : titleMatches;
      const genreScore = (candidate: TMDBSearchResult) => genreMatchScore(movie, candidate);
      const ranked = [...candidates].sort((a, b) => genreScore(b) - genreScore(a));
      const topResult = ranked[0];
      const runnerUpResult = ranked[1];
      const uniquelyBestByGenre = topResult !== undefined && runnerUpResult !== undefined
        && genreScore(topResult) > genreScore(runnerUpResult) && genreScore(topResult) > 0;
      const hasYearMatch = yearMatches.length > 0;
      // Prefer the CSV year; when TMDB's date differs, accept only a unique title with a genre match.
      let result = hasYearMatch
        ? topResult
        : (ranked.length === 1 && topResult !== undefined && genreScore(topResult) > 0 ? topResult : uniquelyBestByGenre ? topResult : undefined);
      let posterPath = result?.poster_path || (result ? await getBestPosterPath(result.id, type) : undefined);

      // If still no poster and title starts with "The ", retry with stripped title
      if (!posterPath && hasLeadingThe) {
        const strippedSearch = await searchTMDBDetailed(strippedTitle, type, movie.release_year);
        const retryMatches = findTitleMatches(strippedSearch.results, strippedTitle);
        const retryCandidate = retryMatches.find((c) => getReleaseYear(c.release_date || c.first_air_date) === movie.release_year) || retryMatches[0];
        if (retryCandidate) {
          const retryPoster = retryCandidate.poster_path || await getBestPosterPath(retryCandidate.id, type);
          if (retryPoster) {
            result = retryCandidate;
            posterPath = retryPoster;
          }
        }
      }

      const fallbackMeta = KNOWN_METADATA_FALLBACKS[movie.title.trim().toLowerCase()];
      const metadata: TmdbMetadata | null = (result || fallbackMeta) ? {
        tmdb_id: result?.id ?? fallbackMeta?.tmdb_id,
        poster_path: posterPath ?? fallbackMeta?.poster_path ?? movie.poster_path,
        backdrop_path: result?.backdrop_path ?? fallbackMeta?.backdrop_path ?? movie.backdrop_path,
        release_year: movie.release_year ?? getReleaseYear(result?.release_date || result?.first_air_date) ?? fallbackMeta?.release_year,
        overview: result?.overview ?? fallbackMeta?.overview,
        original_language: result?.original_language,
        origin_country: result?.origin_country,
      } : null;
      cache[key] = { checkedAt: Date.now(), metadata };
      processedSinceCacheWrite += 1;
      if (processedSinceCacheWrite >= 20) {
        writeMetadataCache(cache);
        processedSinceCacheWrite = 0;
      }
      if (metadata && (metadata.tmdb_id !== movie.tmdb_id || metadata.poster_path !== movie.poster_path || metadata.backdrop_path !== movie.backdrop_path || metadata.original_language !== movie.original_language || metadata.origin_country?.join(',') !== movie.origin_country?.join(','))) {
        onMovieEnriched(movie.id, metadata);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(2, batch.length) }, () => worker()));
  writeMetadataCache(cache);
  return queue.length > batch.length;
}

/** Select a well-rated poster from all languages for an already title/year/genre-matched TMDB record. */
async function getBestPosterPath(tmdbId: number, type: 'movie' | 'tv'): Promise<string | undefined> {
  if (!TMDB_API_KEY) return undefined;
  try {
    const params = new URLSearchParams({ api_key: TMDB_API_KEY });
    const response = await fetchWithTimeout(`${TMDB_BASE_URL}/${type}/${tmdbId}/images?${params}`);
    if (!response.ok) return undefined;
    const data = await response.json() as { posters?: Array<{ file_path: string; iso_639_1: string | null; vote_average?: number; vote_count?: number }> };
    const posters = data.posters ?? [];
    posters.sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0)
      || (b.vote_average ?? 0) - (a.vote_average ?? 0));
    return posters[0]?.file_path;
  } catch (error) {
    console.error('Error fetching TMDB posters:', error);
    return undefined;
  }
}

export type PosterSize = 'w92' | 'w154' | 'w185' | 'w300' | 'w342' | 'w500' | 'w780' | 'original';

export function getPosterUrl(
  path: string | null | undefined,
  size: PosterSize = 'w500'
): string | undefined {
  if (path === '/7FRO4N5nQ7D1B7m1202eD33j0kM.jpg') path = '/6WTiOCfDPP8XV4jqfloiVWf7KHq.jpg';
  if (!path) return undefined;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${TMDB_IMAGE_BASE_URL}/${size}${path}`;
}

export async function searchTMDBDetailed(
  query: string,
  type?: 'movie' | 'tv',
  year?: number,
  signal?: AbortSignal
): Promise<{ results: TMDBSearchResult[]; error: TMDBSearchError }> {
  if (!TMDB_API_KEY) return { results: [], error: 'missing-key' };

  try {
    const mediaType = type || 'multi';
    const params = new URLSearchParams({ api_key: TMDB_API_KEY, query });
    if (year && mediaType === 'movie') params.set('year', String(year));
    if (year && mediaType === 'tv') params.set('first_air_date_year', String(year));
    const { response, data } = await fetchJsonWithTimeout(
      `${TMDB_BASE_URL}/search/${mediaType}?${params.toString()}`,
      { signal }
    );

    if (!response.ok) {
      throw new Error(`TMDB API error: ${response.statusText}`);
    }

    const payload = data as { results?: TMDBSearchResult[] };
    return { results: payload.results || [], error: null };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError' && signal?.aborted) return { results: [], error: null };
    if (error instanceof Error && error.name === 'TimeoutError') return { results: [], error: 'timeout' };
    console.error('Error searching TMDB:', error);
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return { results: [], error: offline ? 'offline' : 'api' };
  }
}

export async function searchTMDB(query: string, type?: 'movie' | 'tv'): Promise<TMDBSearchResult[]> {
  const { results } = await searchTMDBDetailed(query, type);
  return results;
}

export async function getMovieDetails(tmdbId: number, type: 'movie' | 'tv', signal?: AbortSignal): Promise<TMDBMovieDetails | null> {
  if (!TMDB_API_KEY) return null;

  try {
    const response = await fetchWithTimeout(`${TMDB_BASE_URL}/${type}/${tmdbId}?api_key=${TMDB_API_KEY}`, { signal });

    if (!response.ok) {
      throw new Error(`TMDB API error: ${response.statusText}`);
    }

    return await response.json();
  } catch (error) {
    if (!(error instanceof Error && error.name === 'AbortError')) {
      console.error('Error fetching movie details:', error);
    }
    return null;
  }
}

export interface TMDBEpisode {
  id?: number;
  episode_number: number;
  name?: string;
  overview?: string;
  air_date?: string | null;
  runtime?: number | null;
  still_path?: string | null;
  vote_average?: number;
}

export interface TMDBSeasonDetails {
  id?: number;
  name?: string;
  season_number: number;
  episode_count: number;
  air_date?: string | null;
  poster_path?: string | null;
  episodes?: TMDBEpisode[];
}

export async function getTVSeason(tvId: number, seasonNumber: number, signal?: AbortSignal): Promise<TMDBSeasonDetails | null> {
  if (!TMDB_API_KEY) return null;
  try {
    const response = await fetchWithTimeout(
      `${TMDB_BASE_URL}/tv/${tvId}/season/${seasonNumber}?api_key=${TMDB_API_KEY}`,
      { signal }
    );
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    if (!(error instanceof Error && error.name === 'AbortError')) {
      console.error('Error fetching TMDB season:', error);
    }
    return null;
  }
}

export interface TMDBTrailer {
  key: string;
  name?: string;
}

const trailerCache = new Map<string, Promise<TMDBTrailer | null>>();

/** Fetch the best YouTube trailer for a title. Cached per browser session to avoid repeat TMDB calls. */
export function getMediaTrailer(tmdbId: number, type: 'movie' | 'tv', signal?: AbortSignal): Promise<TMDBTrailer | null> {
  const cacheKey = `${type}:${tmdbId}`;
  const cached = trailerCache.get(cacheKey);
  if (cached) return cached;

  const promise = (async (): Promise<TMDBTrailer | null> => {
    if (!TMDB_API_KEY) return null;
    try {
      const response = await fetchWithTimeout(
        `${TMDB_BASE_URL}/${type}/${tmdbId}/videos?api_key=${TMDB_API_KEY}`,
        { signal }
      );
      if (!response.ok) return null;
      const data = await response.json() as {
        results?: Array<{ key?: string; name?: string; site?: string; type?: string; official?: boolean }>;
      };
      const youtubeVideos = (data.results ?? []).filter((video) => video.site === 'YouTube' && video.key);
      const trailer = youtubeVideos.find((video) => video.type === 'Trailer' && video.official)
        ?? youtubeVideos.find((video) => video.type === 'Trailer')
        ?? youtubeVideos[0];
      return trailer?.key ? { key: trailer.key, name: trailer.name } : null;
    } catch {
      return null;
    }
  })();

  trailerCache.set(cacheKey, promise);
  return promise;
}

export async function getVerifiedMovieDetails(movie: Movie): Promise<TMDBMovieDetails | null> {
  const mediaType = movie.type === 'TV Series' ? 'tv' : 'movie';
  const expectedTitle = normalizeTmdbTitle(movie.title);
  const hasLeadingThe = /^the\s+/i.test(movie.title);
  const strippedTitle = movie.title.replace(/^the\s+/i, '').trim();
  const strippedExpectedTitle = normalizeTmdbTitle(strippedTitle);

  const matchesMovie = (details: TMDBMovieDetails) => {
    const titles = [details.title, details.name, details.original_title, details.original_name].filter(Boolean);
    const titleMatches = titles.some((title) => {
      const norm = normalizeTmdbTitle(title ?? '');
      return norm === expectedTitle || (hasLeadingThe && norm === strippedExpectedTitle);
    });
    const releaseYear = getReleaseYear(details.release_date || details.first_air_date);
    return titleMatches && (!movie.release_year || releaseYear === movie.release_year);
  };

  const fallback = KNOWN_METADATA_FALLBACKS[movie.title.trim().toLowerCase()];
  const tmdbId = movie.tmdb_id || fallback?.tmdb_id;

  if (tmdbId) {
    const details = await getMovieDetails(tmdbId, mediaType);
    if (details && matchesMovie(details)) return details;
    if (details && fallback?.tmdb_id === tmdbId) return details;
  }

  const { results, error } = await searchTMDBDetailed(movie.title, mediaType, movie.release_year);
  if (!error && results.length) {
    const result = results.find((candidate) => {
      const titles = [candidate.title, candidate.name, candidate.original_title, candidate.original_name].filter(Boolean);
      const titleMatches = titles.some((title) => normalizeTmdbTitle(title ?? '') === expectedTitle);
      const releaseYear = getReleaseYear(candidate.release_date || candidate.first_air_date);
      return titleMatches && (!movie.release_year || releaseYear === movie.release_year);
    });
    if (result) return getMovieDetails(result.id, mediaType);
  }

  // Fallback: If title starts with "The ", retry search with stripped title
  if (hasLeadingThe) {
    const retrySearch = await searchTMDBDetailed(strippedTitle, mediaType, movie.release_year);
    if (!retrySearch.error && retrySearch.results.length) {
      const result = retrySearch.results.find((candidate) => {
        const titles = [candidate.title, candidate.name, candidate.original_title, candidate.original_name].filter(Boolean);
        const titleMatches = titles.some((title) => {
          const norm = normalizeTmdbTitle(title ?? '');
          return norm === strippedExpectedTitle || norm === expectedTitle;
        });
        const releaseYear = getReleaseYear(candidate.release_date || candidate.first_air_date);
        return titleMatches && (!movie.release_year || releaseYear === movie.release_year);
      });
      if (result) return getMovieDetails(result.id, mediaType);
    }
  }

  // Last resort: accept a unique exact-title match, or a clear genre winner, when the
  // CSV release year does not line up with TMDB's primary date.
  const looseSearches = [
    { query: movie.title, titles: new Set([expectedTitle, strippedExpectedTitle]) },
    ...(hasLeadingThe ? [{ query: strippedTitle, titles: new Set([strippedExpectedTitle, expectedTitle]) }] : []),
  ];
  for (const search of looseSearches) {
    const loose = await searchTMDBDetailed(search.query, mediaType);
    if (loose.error || !loose.results.length) continue;
    const matches = loose.results.filter((candidate) =>
      [candidate.title, candidate.name, candidate.original_title, candidate.original_name]
        .filter(Boolean)
        .some((title) => search.titles.has(normalizeTmdbTitle(title ?? '')))
    );
    if (!matches.length) continue;
    const ranked = [...matches].sort((a, b) => genreMatchScore(movie, b) - genreMatchScore(movie, a));
    const best = ranked[0];
    if (!best) continue;
    const bestScore = genreMatchScore(movie, best);
    const runnerUpScore = ranked[1] ? genreMatchScore(movie, ranked[1]) : 0;
    const chosen = matches.length === 1 || (bestScore > 0 && bestScore > runnerUpScore) ? best : undefined;
    if (chosen) {
      const details = await getMovieDetails(chosen.id, mediaType);
      if (details) return details;
    }
  }

  if (fallback?.tmdb_id) {
    return getMovieDetails(fallback.tmdb_id, mediaType);
  }

  return null;
}

export function getReleaseYear(date: string | undefined): number | undefined {
  if (!date) return undefined;
  return new Date(date).getFullYear();
}

export function tmdbErrorMessage(error: TMDBSearchError): string | null {
  if (error === 'missing-key') return 'TMDB is not configured. Add VITE_TMDB_API_KEY to your environment.';
  if (error === 'offline') return 'You appear to be offline. Check your connection and try again.';
  if (error === 'timeout') return 'TMDB is taking too long to respond. Check your connection and try again.';
  if (error === 'api') return 'Could not reach TMDB right now. Try again in a moment.';
  return null;
}

export interface TMDBCastMember {
  id: number;
  name: string;
  character?: string;
  profile_path?: string | null;
}

const CREDITS_CACHE_KEY = 'watchlog.tmdb-credits.v1';
const memoryCreditsCache = new Map<string, TMDBCastMember[]>();

function readCreditsCache(): Record<string, TMDBCastMember[]> {
  try {
    const raw = window.localStorage.getItem(CREDITS_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, TMDBCastMember[]>) : {};
  } catch {
    return {};
  }
}

function writeCreditsCache(key: string, cast: TMDBCastMember[]): void {
  memoryCreditsCache.set(key, cast);
  try {
    const current = readCreditsCache();
    current[key] = cast;
    window.localStorage.setItem(CREDITS_CACHE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage quota errors
  }
}

export async function getMediaCredits(
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  limit = 10,
): Promise<TMDBCastMember[]> {
  if (!TMDB_API_KEY || !tmdbId) return [];
  const key = `${mediaType}:${tmdbId}`;
  const fromMem = memoryCreditsCache.get(key);
  if (fromMem) return fromMem.slice(0, limit);

  const fromStorage = readCreditsCache()[key];
  if (Array.isArray(fromStorage)) {
    memoryCreditsCache.set(key, fromStorage);
    return fromStorage.slice(0, limit);
  }

  try {
    const { response, data } = await fetchJsonWithTimeout(
      `${TMDB_BASE_URL}/${mediaType}/${tmdbId}/credits?api_key=${TMDB_API_KEY}`,
      {},
      10000,
    );
    if (!response.ok || !data || typeof data !== 'object' || !('cast' in data)) return [];
    const rawCast = Array.isArray((data as { cast?: unknown[] }).cast)
      ? (data as { cast: Array<Record<string, unknown>> }).cast
      : [];
    const cast: TMDBCastMember[] = rawCast
      .slice(0, 12)
      .map((member) => ({
        id: Number(member.id),
        name: String(member.name ?? ''),
        character: typeof member.character === 'string' ? member.character : undefined,
        profile_path: typeof member.profile_path === 'string' ? member.profile_path : null,
      }))
      .filter((member) => Number.isFinite(member.id) && member.name.length > 0);
    writeCreditsCache(key, cast);
    return cast.slice(0, limit);
  } catch {
    return [];
  }
}
