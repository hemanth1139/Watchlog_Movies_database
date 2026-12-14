import { neon } from '@neondatabase/serverless';
import { readFile } from 'node:fs/promises';

// Marks series watch-log entries as watched (all seasons, or a subset per PARTIAL).
// Preserves existing rating/review/watchedDate. Writes watch-log:<movieId> rows.
// Usage: node scripts/mark-series-watched.mjs [--apply]   (dry run without --apply)

const apply = process.argv.includes('--apply');

const env = Object.fromEntries((await readFile('.env', 'utf8')).split(/\r?\n/).flatMap((line) => {
  const value = line.trim();
  if (!value || value.startsWith('#')) return [];
  const i = value.indexOf('=');
  return i < 0 ? [] : [[value.slice(0, i).trim(), value.slice(i + 1).trim()]];
}));
const databaseUrl = process.env.NEON_DATABASE_URL || env.NEON_DATABASE_URL || env.DATABASE_URL;
if (!databaseUrl) throw new Error('NEON_DATABASE_URL is missing.');
const sql = neon(databaseUrl);

// Seasons the user actually watched, by exact movie title. Anything not listed = all seasons.
const PARTIAL = {
  'Emily in Paris': [1, 2, 3],
  'The Wheel of Time': [1, 2],
  'The Shannara Chronicles': [1],
};

const [series, stateRows] = await Promise.all([
  sql`SELECT id, title, release_year FROM movies WHERE type = 'TV Series' ORDER BY title`,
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
const today = new Date().toISOString().slice(0, 10);

const emptyEntry = () => ({
  rating: 0,
  watchedDate: today,
  loggedAt: new Date().toISOString(),
  rewatch: false,
  review: '',
  watchedEpisodes: [],
  totalSeasons: 0,
  watchedSeasons: [],
});

const writes = [];
for (const movie of series) {
  const t = norm(movie.title);
  const y = movie.release_year ?? 'unknown';
  const key = cacheKeys.find((k) => k.startsWith(`TV Series:${t}:${y}:`));
  const md = key ? metadataCache[key]?.metadata : null;
  const counts = md?.season_episode_counts ?? [];
  const totalSeasons = md?.total_seasons ?? counts.length;
  if (!totalSeasons) {
    console.log(`SKIP ${movie.title}: no season data in TMDB cache`);
    continue;
  }
  const all = Array.from({ length: totalSeasons }, (_, i) => i + 1);
  const wanted = PARTIAL[movie.title] ?? all;
  const watchedSeasons = wanted.filter((s) => s >= 1 && s <= totalSeasons);

  const existing = watchLog[movie.id];
  const base = existing && !existing.unwatched ? existing : emptyEntry();
  const next = {
    ...emptyEntry(),
    ...base,
    totalSeasons,
    watchedSeasons,
    watchedDate: base.watchedDate || today,
    loggedAt: base.loggedAt || new Date().toISOString(),
    unwatched: false,
    statusOverride: base.statusOverride === 'dropped' ? base.statusOverride : undefined,
  };
  writes.push({ id: movie.id, title: movie.title, totalSeasons, watchedSeasons, next });
}

for (const w of writes) {
  const partial = PARTIAL[w.title] ? ` (${w.watchedSeasons.length}/${w.totalSeasons} seasons)` : ' (complete)';
  console.log(`${apply ? 'WRITE' : 'PLAN '} ${w.title}${partial}`);
}
console.log(`\n${writes.length} series ${apply ? 'updated' : 'to update'}.`);

if (!apply) {
  console.log('Dry run — re-run with --apply to write.');
  process.exit(0);
}

for (const w of writes) {
  await sql`INSERT INTO app_state (key, value, updated_at) VALUES (${'watch-log:' + w.id}, ${JSON.stringify(w.next)}::jsonb, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
}
console.log('Done.');
