import { neon } from '@neondatabase/serverless';
import { readFile } from 'node:fs/promises';

// Spreads watchedDate & loggedAt across 2024-01-01 .. 2026-12-24 randomly,
// respecting each title's release date/year so nothing is watched before release.
// Usage: node scripts/spread-watch-dates.mjs [--apply]

const apply = process.argv.includes('--apply');

const env = Object.fromEntries(
  (await readFile('.env', 'utf8')).split(/\r?\n/).flatMap((line) => {
    const value = line.trim();
    if (!value || value.startsWith('#')) return [];
    const i = value.indexOf('=');
    return i < 0 ? [] : [[value.slice(0, i).trim(), value.slice(i + 1).trim()]];
  })
);
const databaseUrl = process.env.NEON_DATABASE_URL || env.NEON_DATABASE_URL || env.DATABASE_URL;
if (!databaseUrl) throw new Error('NEON_DATABASE_URL is missing.');
const sql = neon(databaseUrl);

const START_MS = Date.UTC(2024, 0, 1, 12, 0, 0);
const END_MS = Date.UTC(2026, 11, 24, 12, 0, 0);

function earliestMsFor(movie) {
  let minMs = START_MS;
  if (movie.release_date && /^\d{4}-\d{2}-\d{2}/.test(movie.release_date)) {
    const parsed = Date.parse(`${movie.release_date.slice(0, 10)}T12:00:00Z`);
    if (!Number.isNaN(parsed) && parsed > minMs) minMs = parsed;
  } else if (movie.release_year && movie.release_year >= 2024) {
    const parsed = Date.UTC(movie.release_year, 0, 1, 12, 0, 0);
    if (parsed > minMs) minMs = parsed;
  }
  return Math.min(minMs, END_MS);
}

function randomDateIso(minMs, maxMs) {
  const span = Math.max(0, maxMs - minMs);
  const ms = minMs + Math.floor(Math.random() * (span + 1));
  return new Date(ms).toISOString().slice(0, 10);
}

const [movies, stateRows] = await Promise.all([
  sql`SELECT id, title, type, release_year, release_date, created_at FROM movies ORDER BY title`,
  sql`SELECT key, value FROM app_state WHERE key IN ('watch-log', 'watchlist', 'unwatched-movies') OR key LIKE 'watch-log:%'`,
]);

const watchLog = {};
let watchlist = {};
let unwatched = {};
for (const row of stateRows) {
  if (row.key === 'watch-log') Object.assign(watchLog, row.value ?? {});
  else if (row.key === 'watchlist') watchlist = row.value ?? {};
  else if (row.key === 'unwatched-movies') unwatched = row.value ?? {};
  else if (row.key.startsWith('watch-log:')) watchLog[row.key.slice('watch-log:'.length)] = row.value;
}

const yearCounts = { 2024: 0, 2025: 0, 2026: 0 };
const writes = [];

for (const movie of movies) {
  const existing = watchLog[movie.id];
  if (watchlist[movie.id] || unwatched[movie.id] || existing?.unwatched) continue;

  const minMs = earliestMsFor(movie);
  const dateStr = randomDateIso(minMs, END_MS);
  const hour = String(10 + Math.floor(Math.random() * 12)).padStart(2, '0');
  const min = String(Math.floor(Math.random() * 60)).padStart(2, '0');
  const loggedAt = `${dateStr}T${hour}:${min}:00.000Z`;

  const year = dateStr.slice(0, 4);
  yearCounts[year] = (yearCounts[year] ?? 0) + 1;

  const next = {
    rating: existing?.rating ?? 0,
    watchedDate: dateStr,
    loggedAt,
    review: existing?.review ?? '',
    watchedEpisodes: existing?.watchedEpisodes ?? [],
    watchedSeasons: existing?.watchedSeasons ?? [],
    episodes: existing?.episodes,
    statusOverride: existing?.statusOverride,
    totalSeasons: existing?.totalSeasons ?? 0,
    universe: existing?.universe ?? '',
    universeOrder: existing?.universeOrder,
    unknownDate: undefined,
    unwatched: false,
  };
  writes.push({ id: movie.id, title: movie.title, type: movie.type, release_year: movie.release_year, dateStr, next });
}

console.log(`Planned ${writes.length} updates across years:`, yearCounts);
console.log('Sample:', writes.slice(0, 8).map((w) => `${w.title} (${w.release_year ?? '?'}) -> ${w.dateStr}`));

if (!apply) {
  console.log('Dry run — re-run with --apply to write.');
  process.exit(0);
}

for (const w of writes) {
  await sql`
    INSERT INTO app_state (key, value, updated_at)
    VALUES (${'watch-log:' + w.id}, ${JSON.stringify(w.next)}::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
  `;
}
console.log(`Updated ${writes.length} watch-log entries in Neon.`);
