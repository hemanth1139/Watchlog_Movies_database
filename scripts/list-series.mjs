import { neon } from '@neondatabase/serverless';
import { readFile } from 'node:fs/promises';

// Lists all TV Series with cached TMDB season/episode counts and current watch-log state.
// Usage: node scripts/list-series.mjs

const env = Object.fromEntries((await readFile('.env', 'utf8')).split(/\r?\n/).flatMap((line) => {
  const value = line.trim();
  if (!value || value.startsWith('#')) return [];
  const i = value.indexOf('=');
  return i < 0 ? [] : [[value.slice(0, i).trim(), value.slice(i + 1).trim()]];
}));
const databaseUrl = process.env.NEON_DATABASE_URL || env.NEON_DATABASE_URL || env.DATABASE_URL;
if (!databaseUrl) throw new Error('NEON_DATABASE_URL is missing.');
const sql = neon(databaseUrl);

const [series, stateRows] = await Promise.all([
  sql`SELECT id, title, release_year, tmdb_id, genres FROM movies WHERE type = 'TV Series' ORDER BY title`,
  sql`SELECT key, value FROM app_state WHERE key IN ('watch-log', 'tmdb-metadata') OR key LIKE 'watch-log:%'`,
]);

const watchLog = {};
let metadataCache = {};
for (const row of stateRows) {
  if (row.key === 'watch-log') Object.assign(watchLog, row.value ?? {});
  else if (row.key === 'tmdb-metadata') metadataCache = row.value ?? {};
  else if (row.key.startsWith('watch-log:')) watchLog[row.key.slice('watch-log:'.length)] = row.value;
}

const cacheKeys = Object.keys(metadataCache);
const norm = (s) => String(s ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

const rows = series.map((movie) => {
  const t = norm(movie.title);
  const y = movie.release_year ?? 'unknown';
  const key = cacheKeys.find((k) => k.startsWith(`TV Series:${t}:${y}:`));
  const md = key ? metadataCache[key]?.metadata : null;
  const counts = md?.season_episode_counts ?? [];
  const seasons = md?.total_seasons ?? counts.length;
  const episodes = counts.reduce((a, b) => a + (Number(b) || 0), 0);
  const entry = watchLog[movie.id];
  return {
    id: movie.id,
    title: movie.title,
    year: movie.release_year,
    seasons,
    episodes,
    tmdbId: md?.tmdb_id ?? movie.tmdb_id ?? null,
    watchedSeasons: entry?.watchedSeasons ?? [],
    hasEntry: Boolean(entry && !entry.unwatched),
    dropped: entry?.statusOverride === 'dropped',
  };
});

for (const r of rows) {
  const status = r.dropped ? 'DROPPED'
    : r.hasEntry ? `logged (watchedSeasons: ${r.watchedSeasons.length ? r.watchedSeasons.join(',') : 'none'})`
    : 'not logged';
  console.log(`${r.title} (${r.year ?? '?'}) | ${r.seasons || '?'} seasons / ${r.episodes || '?'} eps | tmdb:${r.tmdbId ?? '-'} | ${status}`);
}
console.log(`\nTotal series: ${rows.length}`);
