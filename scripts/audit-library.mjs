import { neon } from '@neondatabase/serverless';
import https from 'node:https';
import { loadEnv, requireEnv } from './lib/env.mjs';

// Read-only audit:
//  1) watch-log watchedDate vs actual TMDB release date (flags impossible dates)
//  2) TV series season counts in the tmdb-metadata cache / watch-log vs live TMDB
// Usage: TMDB_API_KEY=... node scripts/audit-library.mjs

const env = await loadEnv();
const databaseUrl = env.NEON_DATABASE_URL || env.DATABASE_URL;
if (!databaseUrl) requireEnv(env, ['NEON_DATABASE_URL or DATABASE_URL']);
const tmdbKey = env.TMDB_API_KEY || env.VITE_TMDB_API_KEY;
if (!tmdbKey) requireEnv(env, ['TMDB_API_KEY or VITE_TMDB_API_KEY']);
const sql = neon(databaseUrl);

const [movies, stateRows] = await Promise.all([
  sql`SELECT id, title, type, release_year, tmdb_id, genres FROM movies ORDER BY title`,
  sql`SELECT key, value FROM app_state WHERE key IN ('watch-log', 'watchlist', 'unwatched-movies', 'tmdb-metadata') OR key LIKE 'watch-log:%'`,
]);

const watchLog = {};
let metadataCache = {};
for (const row of stateRows) {
  if (row.key === 'watch-log') Object.assign(watchLog, row.value ?? {});
  else if (row.key === 'tmdb-metadata') metadataCache = row.value ?? {};
  else if (row.key.startsWith('watch-log:')) watchLog[row.key.slice('watch-log:'.length)] = row.value;
}

const movieById = new Map(movies.map((m) => [m.id, m]));

// --- TMDB helpers -----------------------------------------------------------
// Local DNS resolves api.themoviedb.org to a bad IP on this network; pin to a
// known-good CloudFront address via a custom lookup (TLS/SNI still uses the hostname).
const TMDB_IPS = ['3.175.86.50', '3.175.86.67', '3.175.86.103', '3.175.86.37'];
let tmdbIpIndex = 0;
import dns from 'node:dns';
function tmdbGetJson(urlPath) {
  return new Promise((resolve, reject) => {
    const req = https.get(`https://api.themoviedb.org/3${urlPath}`, {
      lookup: (hostname, options, callback) => {
        if (hostname === 'api.themoviedb.org') {
          const ip = TMDB_IPS[tmdbIpIndex++ % TMDB_IPS.length];
          return options?.all ? callback(null, [{ address: ip, family: 4 }]) : callback(null, ip, 4);
        }
        return dns.lookup(hostname, options, callback);
      },
    }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try { resolve(res.statusCode === 200 ? JSON.parse(body) : null); }
        catch { resolve(null); }
      });
    });
    req.on('error', reject);
    req.setTimeout(20000, () => req.destroy(new Error('timeout')));
  });
}

const tmdbCache = new Map();
async function tmdbGet(path) {
  if (tmdbCache.has(path)) return tmdbCache.get(path);
  const sep = path.includes('?') ? '&' : '?';
  const data = await tmdbGetJson(`${path}${sep}api_key=${tmdbKey}`);
  tmdbCache.set(path, data);
  return data;
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }));
  return out;
}

function normalizeGenreName(genre) {
  const name = String(genre ?? '').trim();
  const compact = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (['kdrama', 'koreandrama', 'koreanseries', 'koreantv', 'southkoreandrama', 'southkoreanseries', 'southkoreantv'].includes(compact)) return 'K-Drama';
  return name;
}

function movieCacheKey(movie) {
  const title = String(movie.title ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  const genres = [...(movie.genres ?? [])].map((g) => normalizeGenreName(g).toLowerCase()).sort().join(',');
  return `${movie.type}:${title}:${movie.release_year ?? 'unknown'}:${genres}`;
}

// --- Audit 1: watchedDate vs release date ------------------------------------
const watched = movies.filter((m) => {
  const e = watchLog[m.id];
  return e?.watchedDate && !e.unwatched && !e.unknownDate;
});
console.log(`Movies total: ${movies.length} | with watchedDate: ${watched.length}`);

const releaseInfo = await pool(watched, 5, async (m) => {
  if (!m.tmdb_id) return { movie: m, releaseDate: null, error: 'no-tmdb-id' };
  const path = m.type === 'TV Series' ? `/tv/${m.tmdb_id}` : `/movie/${m.tmdb_id}`;
  const d = await tmdbGet(path);
  if (!d) return { movie: m, releaseDate: null, error: 'tmdb-miss' };
  const rd = m.type === 'TV Series' ? d.first_air_date : d.release_date;
  return { movie: m, releaseDate: rd || null, tmdbTitle: d.title || d.name, tmdbYear: (rd || '').slice(0, 4) };
});

const violations = [];
const noDate = [];
for (const r of releaseInfo) {
  const e = watchLog[r.movie.id];
  if (!r.releaseDate) { noDate.push(r); continue; }
  if (e.watchedDate < r.releaseDate) violations.push({ ...r, watchedDate: e.watchedDate, entry: e });
}

console.log(`\n=== AUDIT 1: watchedDate before release ===`);
console.log(`Checked: ${releaseInfo.length} | violations: ${violations.length} | no release date: ${noDate.length}`);
for (const v of violations.sort((a, b) => a.watchedDate.localeCompare(b.watchedDate))) {
  console.log(`  ${v.movie.title} | dbYear=${v.movie.release_year} tmdb=${v.tmdbTitle} (${v.tmdbYear}) | released=${v.releaseDate} | watched=${v.watchedDate}`);
}
if (noDate.length) {
  console.log(`  -- no release date (${noDate.length}):`);
  for (const n of noDate.slice(0, 30)) console.log(`     ${n.movie.title} (${n.movie.type}) tmdb_id=${n.movie.tmdb_id} err=${n.error}`);
  if (noDate.length > 30) console.log(`     ... and ${noDate.length - 30} more`);
}

// --- Audit 2: season counts ---------------------------------------------------
const series = movies.filter((m) => m.type === 'TV Series' && m.tmdb_id);
console.log(`\n=== AUDIT 2: TV series season counts ===`);
console.log(`TV Series with tmdb_id: ${series.length}`);

const seasonInfo = await pool(series, 5, async (m) => {
  const d = await tmdbGet(`/tv/${m.tmdb_id}`);
  if (!d) return { movie: m, error: 'tmdb-miss' };
  const today = new Date().toISOString().slice(0, 10);
  // Only seasons that have aired count: episodes > 0 and air date in the past.
  const seasons = (d.seasons ?? []).filter((s) => s.season_number > 0 && (s.episode_count ?? 0) > 0 && s.air_date && s.air_date <= today).sort((a, b) => a.season_number - b.season_number);
  return {
    movie: m,
    tmdbTitle: d.name,
    tmdbSeasons: seasons.length,
    counts: seasons.map((s) => s.episode_count ?? 0),
  };
});

const seasonMismatches = [];
for (const s of seasonInfo) {
  if (s.error) continue;
  const key = movieCacheKey(s.movie);
  const cached = metadataCache[key]?.metadata;
  const cachedCounts = cached?.season_episode_counts ?? [];
  const cachedTotal = cached?.total_seasons ?? 0;
  const entry = watchLog[s.movie.id];
  const entryTotal = entry?.totalSeasons ?? 0;
  const problems = [];
  if (cachedCounts.length && cachedCounts.length !== s.counts.length) problems.push(`cache counts ${cachedCounts.length} vs tmdb ${s.counts.length}`);
  if (cachedTotal && cachedTotal !== s.tmdbSeasons) problems.push(`cache total ${cachedTotal} vs tmdb ${s.tmdbSeasons}`);
  if (entryTotal && entryTotal !== s.tmdbSeasons) problems.push(`watchlog totalSeasons ${entryTotal} vs tmdb ${s.tmdbSeasons}`);
  if (problems.length) {
    seasonMismatches.push({ ...s, cachedCounts, cachedTotal, entryTotal, problems });
  }
}

console.log(`Mismatches: ${seasonMismatches.length}`);
for (const m of seasonMismatches) {
  console.log(`  ${m.movie.title} | tmdb="${m.tmdbTitle}" seasons=${m.tmdbSeasons} counts=[${m.counts.join(',')}] | cacheTotal=${m.cachedTotal} cacheCounts=${m.cachedCounts.length} entryTotal=${m.entryTotal} | ${m.problems.join('; ')}`);
}

// series missing from cache entirely
const missingCache = seasonInfo.filter((s) => !s.error && !metadataCache[movieCacheKey(s.movie)]?.metadata?.season_episode_counts?.length);
console.log(`\nSeries with NO cached season_episode_counts: ${missingCache.length}`);
for (const m of missingCache.slice(0, 30)) console.log(`  ${m.movie.title} (tmdb seasons=${m.tmdbSeasons})`);
if (missingCache.length > 30) console.log(`  ... and ${missingCache.length - 30} more`);
