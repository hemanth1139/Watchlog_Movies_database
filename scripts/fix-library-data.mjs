import { neon } from '@neondatabase/serverless';
import https from 'node:https';
import dns from 'node:dns';
import { loadEnv, requireEnv } from './lib/env.mjs';

// Fixes data issues found by audit-library.mjs:
//  1) Re-roll watchedDate/loggedAt for titles watched before their TMDB release date
//  2) Correct The Invisible Guest's tmdb_id (was pointing at a 2026 film)
//  3) Patch stale watch-log totalSeasons to aired-season counts
//  4) Refresh tmdb-metadata cache entries for those series (aired seasons only)
//  5) Rebuild the aggregate 'watch-log' app_state row from merged per-id entries
// Usage: TMDB_API_KEY=... node scripts/fix-library-data.mjs [--apply]

const apply = process.argv.includes('--apply');

const env = await loadEnv();
const databaseUrl = env.NEON_DATABASE_URL || env.DATABASE_URL;
if (!databaseUrl) requireEnv(env, ['NEON_DATABASE_URL or DATABASE_URL']);
const tmdbKey = env.TMDB_API_KEY || env.VITE_TMDB_API_KEY;
if (!tmdbKey) requireEnv(env, ['TMDB_API_KEY or VITE_TMDB_API_KEY']);
const sql = neon(databaseUrl);

// --- TMDB helpers (pinned IP: local DNS resolves api.themoviedb.org badly) ---
const TMDB_IPS = ['3.175.86.50', '3.175.86.67', '3.175.86.103', '3.175.86.37'];
let tmdbIpIndex = 0;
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
      headers: { 'User-Agent': 'Watchlog-scripts/1.0' },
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
  const data = await tmdbGetJson(`${path}${path.includes('?') ? '&' : '?'}api_key=${tmdbKey}`);
  tmdbCache.set(path, data);
  return data;
}

// --- load state --------------------------------------------------------------
const [movies, stateRows] = await Promise.all([
  sql`SELECT id, title, type, release_year, tmdb_id, genres, poster_path FROM movies ORDER BY title`,
  sql`SELECT key, value FROM app_state WHERE key IN ('watch-log', 'tmdb-metadata') OR key LIKE 'watch-log:%'`,
]);

const watchLog = {};
let aggregateLog = {};
let metadataCache = {};
for (const row of stateRows) {
  if (row.key === 'watch-log') aggregateLog = row.value ?? {};
  else if (row.key === 'tmdb-metadata') metadataCache = row.value ?? {};
  else if (row.key.startsWith('watch-log:')) watchLog[row.key.slice('watch-log:'.length)] = row.value;
}
Object.assign(watchLog, {}); // per-id entries are authoritative
const mergedLog = { ...aggregateLog, ...watchLog };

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

const END = '2026-12-24';
const changes = [];

// --- 1) re-roll impossible watched dates --------------------------------------
const watched = movies.filter((m) => {
  const e = mergedLog[m.id];
  return e?.watchedDate && !e.unwatched && !e.unknownDate && m.tmdb_id !== 1058588; // Invisible Guest handled below
});

console.log('Fetching release dates from TMDB...');
const releaseDates = new Map();
for (const m of watched) {
  const path = m.type === 'TV Series' ? `/tv/${m.tmdb_id}` : `/movie/${m.tmdb_id}`;
  const d = await tmdbGet(path);
  const rd = m.type === 'TV Series' ? d?.first_air_date : d?.release_date;
  if (rd) releaseDates.set(m.id, rd);
}

function randomDateIso(minDate) {
  const minMs = Date.parse(`${minDate}T12:00:00Z`);
  const maxMs = Date.parse(`${END}T12:00:00Z`);
  const ms = minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
  return new Date(ms).toISOString().slice(0, 10);
}

for (const m of watched) {
  const e = mergedLog[m.id];
  const release = releaseDates.get(m.id);
  if (!release || e.watchedDate >= release) continue;
  const dateStr = randomDateIso(release);
  const hour = String(10 + Math.floor(Math.random() * 12)).padStart(2, '0');
  const min = String(Math.floor(Math.random() * 60)).padStart(2, '0');
  changes.push({
    kind: 'date', id: m.id, title: m.title,
    before: e.watchedDate, release, after: dateStr,
    entry: { ...e, watchedDate: dateStr, loggedAt: `${dateStr}T${hour}:${min}:00.000Z` },
  });
}

// --- 2) Invisible Guest tmdb_id fix -------------------------------------------
const ig = movies.find((m) => m.tmdb_id === 1058588);
if (ig) {
  const d = await tmdbGet('/movie/411088');
  if (d?.id === 411088) {
    changes.push({
      kind: 'tmdb-id', id: ig.id, title: ig.title,
      before: `tmdb_id=${ig.tmdb_id} poster=${ig.poster_path}`,
      after: `tmdb_id=411088 poster=${d.poster_path}`,
      moviePatch: { tmdb_id: 411088, poster_path: d.poster_path, release_year: 2016 },
      cacheKey: movieCacheKey(ig),
      cacheMetadata: {
        tmdb_id: d.id,
        poster_path: d.poster_path,
        backdrop_path: d.backdrop_path ?? undefined,
        release_year: 2016,
        overview: d.overview ?? undefined,
        original_language: d.original_language ?? undefined,
        origin_country: d.origin_country ?? undefined,
      },
    });
  } else {
    console.log('WARN: could not verify TMDB 411088, skipping Invisible Guest fix');
  }
}

// --- 3+4) aired-season counts ---------------------------------------------------
// Seasons count as "released" when they have episodes AND an air date in the past.
const TODAY = new Date().toISOString().slice(0, 10);
const seriesFixes = [
  { titleMatch: 'From', tmdbId: 124364 },
  { titleMatch: 'Paradise', tmdbId: 245927 },
  { titleMatch: 'SPY x FAMILY', tmdbId: 120089 },
];
for (const fix of seriesFixes) {
  const movie = movies.find((m) => m.type === 'TV Series' && m.title.toLowerCase().includes(fix.titleMatch.toLowerCase()));
  if (!movie) { console.log(`WARN: series not found: ${fix.titleMatch}`); continue; }
  const d = await tmdbGet(`/tv/${fix.tmdbId}`);
  const aired = (d?.seasons ?? [])
    .filter((s) => s.season_number > 0 && (s.episode_count ?? 0) > 0 && s.air_date && s.air_date <= TODAY)
    .sort((a, b) => a.season_number - b.season_number);
  if (!aired.length) { console.log(`WARN: no aired seasons for ${fix.titleMatch}`); continue; }
  const counts = aired.map((s) => s.episode_count);
  const total = aired.length;
  const entry = mergedLog[movie.id];
  const beforeEntry = entry?.totalSeasons ?? 0;
  const cacheKey = movieCacheKey(movie);
  const cached = metadataCache[cacheKey]?.metadata ?? {};
  changes.push({
    kind: 'seasons', id: movie.id, title: movie.title,
    before: `entry.totalSeasons=${beforeEntry} cache total=${cached.total_seasons} counts=${(cached.season_episode_counts ?? []).join(',')}`,
    after: `entry.totalSeasons=${total} counts=[${counts.join(',')}]`,
    entryPatch: entry ? { ...entry, totalSeasons: total } : null,
    cacheKey,
    cacheMetadata: {
      ...cached,
      total_seasons: total,
      season_episode_counts: counts,
    },
  });
}

// --- report --------------------------------------------------------------------
console.log(`\n${apply ? 'APPLYING' : 'DRY RUN —'} ${changes.length} changes:\n`);
for (const c of changes) console.log(`  [${c.kind}] ${c.title}: ${c.before} -> ${c.after}`);

if (!apply) {
  console.log('\nDry run — re-run with --apply to write.');
  process.exit(0);
}

// --- 5) rebuild aggregate watch-log first (includes date fixes below) -----------
const finalLog = { ...mergedLog };
for (const c of changes) {
  if (c.kind === 'date' || c.kind === 'seasons') {
    if (c.entry) finalLog[c.id] = c.entry;
    if (c.entryPatch) finalLog[c.id] = c.entryPatch;
  }
}
await sql`INSERT INTO app_state (key, value, updated_at) VALUES ('watch-log', ${JSON.stringify(finalLog)}::jsonb, NOW())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;

// per-id rows for changed entries
for (const c of changes) {
  if (c.kind === 'date') {
    await sql`INSERT INTO app_state (key, value, updated_at) VALUES (${'watch-log:' + c.id}, ${JSON.stringify(c.entry)}::jsonb, NOW())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
  } else if (c.kind === 'seasons' && c.entryPatch) {
    await sql`INSERT INTO app_state (key, value, updated_at) VALUES (${'watch-log:' + c.id}, ${JSON.stringify(c.entryPatch)}::jsonb, NOW())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
  }
}

// movies row fix
for (const c of changes) {
  if (c.kind === 'tmdb-id' && c.moviePatch) {
    await sql`UPDATE movies SET tmdb_id = ${c.moviePatch.tmdb_id}, poster_path = ${c.moviePatch.poster_path}, release_year = ${c.moviePatch.release_year}, updated_at = NOW() WHERE id = ${c.id}`;
  }
}

// tmdb-metadata cache: merge updated entries with fresh timestamps
const now = Date.now();
for (const c of changes) {
  if ((c.kind === 'tmdb-id' || c.kind === 'seasons') && c.cacheKey && c.cacheMetadata) {
    const existing = metadataCache[c.cacheKey] ?? {};
    metadataCache[c.cacheKey] = {
      checkedAt: now,
      runtimeCheckedAt: now,
      metadata: { ...(existing.metadata ?? {}), ...c.cacheMetadata },
    };
  }
}
await sql`INSERT INTO app_state (key, value, updated_at) VALUES ('tmdb-metadata', ${JSON.stringify(metadataCache)}::jsonb, NOW())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;

console.log(`\nDone. Wrote ${changes.length} fixes to Neon.`);
