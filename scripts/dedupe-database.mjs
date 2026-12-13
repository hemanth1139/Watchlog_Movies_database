import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { neon } from '@neondatabase/serverless';

/**
 * Merges duplicate movie rows that share the same type + normalized title
 * (the same rule the UI's dedupeMovies() uses), preserving watch-log and
 * watchlist data by moving it onto the surviving row.
 *
 *   node scripts/dedupe-database.mjs          # dry run — prints the plan
 *   node scripts/dedupe-database.mjs --apply  # writes a backup, then merges
 */

const root = process.cwd();
const apply = process.argv.includes('--apply');

function parseEnv(text) {
  return Object.fromEntries(text.split(/\r?\n/).flatMap((line) => {
    const value = line.trim();
    if (!value || value.startsWith('#')) return [];
    const separator = value.indexOf('=');
    if (separator < 0) return [];
    const key = value.slice(0, separator).trim();
    let contents = value.slice(separator + 1).trim();
    if ((contents.startsWith('"') && contents.endsWith('"')) || (contents.startsWith("'") && contents.endsWith("'"))) {
      contents = contents.slice(1, -1);
    }
    return [[key, contents]];
  }));
}

const normalizeTitle = (title) =>
  String(title ?? '').normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ');

const movieKey = (movie) => `${movie.type}:${normalizeTitle(movie.title)}`;

function richness(movie) {
  return (
    Number(Boolean(movie.poster_path)) * 4 +
    Number(Boolean(movie.tmdb_id)) * 2 +
    Number(Boolean(movie.overview)) +
    (Array.isArray(movie.genres) ? movie.genres.length : 0)
  );
}

const unionGenres = (lists) => {
  const seen = new Map();
  for (const list of lists) {
    for (const genre of Array.isArray(list) ? list : []) {
      const key = String(genre).toLocaleLowerCase();
      if (!seen.has(key)) seen.set(key, genre);
    }
  }
  return [...seen.values()];
};

function unionNumbers(...lists) {
  return [...new Set(lists.flat().filter((n) => Number.isFinite(n)))].sort((a, b) => a - b);
}

function mergeEpisodes(base = {}, extra = {}) {
  const merged = { ...base };
  for (const [key, entry] of Object.entries(extra)) {
    const current = merged[key];
    if (!current) { merged[key] = entry; continue; }
    merged[key] = {
      watched: Boolean(current.watched || entry.watched),
      watchedAt: current.watched ? current.watchedAt : entry.watchedAt,
      rating: current.rating ?? entry.rating,
      note: current.note ?? entry.note,
    };
  }
  return merged;
}

/** Merge a duplicate's watch-log entry into the keeper's entry. */
function mergeWatchEntries(keeper, dup) {
  if (!keeper) return dup;
  if (!dup) return keeper;
  const episodes = mergeEpisodes(dup.episodes, keeper.episodes);
  return {
    ...keeper,
    rating: keeper.rating || dup.rating,
    watchedDate: keeper.watchedDate || dup.watchedDate,
    rewatch: Boolean(keeper.rewatch || dup.rewatch),
    review: (keeper.review ?? '').length >= (dup.review ?? '').length ? keeper.review : dup.review,
    watchedEpisodes: unionNumbers(keeper.watchedEpisodes, dup.watchedEpisodes),
    totalSeasons: Math.max(keeper.totalSeasons ?? 0, dup.totalSeasons ?? 0),
    watchedSeasons: unionNumbers(keeper.watchedSeasons, dup.watchedSeasons),
    episodes: Object.keys(episodes).length ? episodes : undefined,
    statusOverride: keeper.statusOverride ?? dup.statusOverride,
    universe: keeper.universe || dup.universe,
    universeOrder: keeper.universeOrder ?? dup.universeOrder,
  };
}

const env = parseEnv(await readFile(resolve(root, '.env'), 'utf8'));
const databaseUrl = env.NEON_DATABASE_URL || env.DATABASE_URL;
if (!databaseUrl) throw new Error('NEON_DATABASE_URL or DATABASE_URL must be set in .env.');
const sql = neon(databaseUrl);

// Discover real columns so we never UPDATE a column that does not exist.
const columnRows = await sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'movies'`;
const columns = new Set(columnRows.map((row) => row.column_name));
const mergeableColumns = [
  'title', 'type', 'genres', 'franchise', 'release_year', 'tmdb_id', 'poster_path',
  'backdrop_path', 'overview', 'original_language', 'origin_country', 'release_date',
  'runtime', 'total_seasons', 'season_episode_counts',
].filter((name) => columns.has(name));

const movies = await sql`SELECT * FROM movies`;
const groups = new Map();
for (const movie of movies) {
  const key = movieKey(movie);
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(movie);
}
const duplicates = [...groups.values()].filter((group) => group.length > 1);

// Load app state (watch-log map + per-entry rows + watchlist).
const stateRows = await sql`SELECT key, value FROM app_state WHERE key = 'watch-log' OR key LIKE 'watch-log:%' OR key = 'watchlist'`;
const watchLogRows = stateRows.filter((row) => row.key === 'watch-log' || row.key.startsWith('watch-log:'));
const watchLog = { ...(watchLogRows.find((row) => row.key === 'watch-log')?.value ?? {}) };
for (const row of watchLogRows) {
  if (row.key.startsWith('watch-log:')) watchLog[row.key.slice('watch-log:'.length)] = row.value;
}
const watchlist = { ...(stateRows.find((row) => row.key === 'watchlist')?.value ?? {}) };

const plan = [];
for (const group of duplicates) {
  const sorted = [...group].sort((a, b) => richness(b) - richness(a));
  const [keeper, ...dups] = sorted;
  const merged = { ...keeper };
  for (const dup of dups) {
    for (const column of mergeableColumns) {
      if (column === 'genres') {
        merged.genres = unionGenres([merged.genres, dup.genres]);
      } else if (merged[column] === null || merged[column] === undefined || merged[column] === '') {
        if (dup[column] !== null && dup[column] !== undefined && dup[column] !== '') merged[column] = dup[column];
      }
    }
    const keeperEntry = watchLog[keeper.id];
    const dupEntry = watchLog[dup.id];
    const mergedEntry = mergeWatchEntries(keeperEntry, dupEntry);
    if (mergedEntry) watchLog[keeper.id] = mergedEntry;
    delete watchLog[dup.id];
    if (dup.id in watchlist && !(keeper.id in watchlist)) watchlist[keeper.id] = watchlist[dup.id];
    delete watchlist[dup.id];
  }
  plan.push({ keeper, dups, merged });
}

console.log(`Movies in DB: ${movies.length}`);
console.log(`Duplicate groups: ${plan.length}`);
for (const { keeper, dups } of plan) {
  console.log(`- "${keeper.title}" (${keeper.type}): keep ${keeper.id}, remove ${dups.map((d) => `${d.id} "${d.title}"`).join(', ')}`);
}
if (!plan.length) {
  console.log('Nothing to do.');
  process.exit(0);
}
if (!apply) {
  console.log('\nDry run only. Re-run with --apply to merge.');
  process.exit(0);
}

// Backup before touching anything.
const backupDir = resolve(root, 'backups');
await mkdir(backupDir, { recursive: true });
const backupPath = resolve(backupDir, `dedupe-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
await writeFile(backupPath, JSON.stringify({ movies, watchLog, watchlist }, null, 2));
console.log(`\nBackup written to ${backupPath}`);

const removedIds = plan.flatMap(({ dups }) => dups.map((d) => d.id));
const keeperIds = new Set(plan.map(({ keeper }) => keeper.id));

// 1. Update keeper rows with merged metadata.
for (const { keeper, merged } of plan) {
  const sets = [];
  const values = [];
  let index = 1;
  for (const column of mergeableColumns) {
    const before = keeper[column];
    const after = merged[column];
    const changed = Array.isArray(after)
      ? JSON.stringify(after) !== JSON.stringify(before ?? [])
      : after !== before;
    if (!changed) continue;
    sets.push(`${column} = $${index++}`);
    values.push(column === 'genres' || column === 'season_episode_counts' || column === 'origin_country' ? JSON.stringify(after) : after);
  }
  if (sets.length) {
    values.push(keeper.id);
    await sql.query(`UPDATE movies SET ${sets.join(', ')} WHERE id = $${index}`, values);
  }
}

// 2. Move per-entry watch-log rows onto keeper ids, then drop duplicate rows.
for (const { keeper, dups } of plan) {
  const keeperEntry = watchLog[keeper.id];
  if (keeperEntry) {
    await sql`INSERT INTO app_state (key, value, updated_at) VALUES (${'watch-log:' + keeper.id}, ${JSON.stringify(keeperEntry)}::jsonb, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
  }
  for (const dup of dups) {
    await sql`DELETE FROM app_state WHERE key = ${'watch-log:' + dup.id}`;
  }
}

// 3. Rewrite the watch-log index map and watchlist without duplicate keys.
await sql`INSERT INTO app_state (key, value, updated_at) VALUES ('watch-log', ${JSON.stringify(watchLog)}::jsonb, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
await sql`INSERT INTO app_state (key, value, updated_at) VALUES ('watchlist', ${JSON.stringify(watchlist)}::jsonb, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;

// 4. Delete the duplicate movie rows.
for (const id of removedIds) {
  await sql`DELETE FROM movies WHERE id = ${id}`;
}

const remaining = await sql`SELECT count(*)::int AS n FROM movies`;
console.log(`Done. Removed ${removedIds.length} duplicate rows; ${remaining[0].n} movies remain (${keeperIds.size} keepers updated).`);
