import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { neon } from '@neondatabase/serverless';

const root = process.cwd();

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      row.push(field.trim());
      field = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field.trim());
      if (row.some((value) => value.length)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }

  row.push(field.trim());
  if (row.some((value) => value.length)) rows.push(row);
  return rows;
}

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

function normalizeGenre(value) {
  const genre = value.trim();
  const compact = genre.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (['kdrama', 'koreandrama', 'koreanseries', 'koreantv', 'southkoreandrama', 'southkoreanseries', 'southkoreantv'].includes(compact)) return 'K-Drama';
  if (compact === 'anime') return 'Anime';
  return genre;
}

const [csvText, envText] = await Promise.all([
  readFile(resolve(root, 'movies.csv'), 'utf8'),
  readFile(resolve(root, '.env'), 'utf8'),
]);
const env = parseEnv(envText);
const databaseUrl = env.NEON_DATABASE_URL || env.DATABASE_URL;
if (!databaseUrl) throw new Error('NEON_DATABASE_URL or DATABASE_URL must be set in .env. No database changes were made.');

const rows = parseCsv(csvText);
if (rows.length < 2) throw new Error('movies.csv contains no title rows. No database changes were made.');
const headers = rows[0].map((header) => header.toLowerCase().trim());
const column = (...names) => headers.findIndex((header) => names.includes(header));
const titleColumn = column('title');
const typeColumn = column('type');
const genreColumn = column('genre');
const yearColumn = column('year', 'release year', 'release_year');
if ([titleColumn, typeColumn, genreColumn].some((index) => index < 0)) {
  throw new Error('movies.csv needs Title, Type, and Genre columns. No database changes were made.');
}

const movies = rows.slice(1).map((row, index) => {
  const title = row[titleColumn]?.trim();
  const rawType = row[typeColumn]?.trim() ?? '';
  const rawGenres = row[genreColumn] ?? '';
  if (!title || !rawType || !rawGenres.trim()) {
    throw new Error(`CSV row ${index + 2} is missing Title, Type, or Genre. No database changes were made.`);
  }
  const type = /series|tv/i.test(rawType) ? 'TV Series' : 'Movie';
  const genres = [...new Set(rawGenres.split(/[,|;/]/).map(normalizeGenre).filter(Boolean))];
  const year = yearColumn < 0 ? undefined : Number.parseInt(row[yearColumn] ?? '', 10);
  return {
    title,
    type,
    genres,
    ...(Number.isFinite(year) && year > 0 ? { release_year: year } : {}),
  };
});

const sql = neon(databaseUrl);

// Read all current rows first, then keep a local recovery copy before mutating the table.
const existing = await sql`SELECT * FROM movies ORDER BY id`;

const backupDir = resolve(root, 'archive');
await mkdir(backupDir, { recursive: true });
const timestamp = new Date().toISOString().replaceAll(':', '-');
const backupPath = resolve(backupDir, `database-before-csv-replace-${timestamp}.json`);
await writeFile(backupPath, `${JSON.stringify(existing, null, 2)}\n`, 'utf8');

await sql`DELETE FROM movies`;

for (let offset = 0; offset < movies.length; offset += 100) {
  const batch = movies.slice(offset, offset + 100);
  const values = [];
  const tuples = batch.map((movie, index) => {
    values.push(movie.title, movie.type, movie.genres, movie.franchise ?? null, movie.release_year ?? null, null, null);
    return `(${Array.from({ length: 7 }, (_, column) => `$${index * 7 + column + 1}`).join(', ')})`;
  });
  try {
    await sql.query(`INSERT INTO movies (title, type, genres, franchise, release_year, tmdb_id, poster_path) VALUES ${tuples.join(', ')}`, values);
  } catch (error) {
    throw new Error(`Database deletion succeeded, but insertion stopped at CSV row ${offset + 1}. Recovery copy: ${backupPath}. ${error instanceof Error ? error.message : String(error)}`);
  }
}

const countResult = await sql`SELECT count(*)::int AS count FROM movies`;
const count = countResult[0]?.count;

console.log(`Replaced database records from movies.csv: ${existing.length} backed up, ${movies.length} inserted, ${count} confirmed.`);
console.log(`Recovery copy saved at ${backupPath}`);
