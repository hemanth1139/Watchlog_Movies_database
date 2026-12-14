/// <reference types="node" />
import { neon } from '@neondatabase/serverless';

type MovieRow = Record<string, unknown> & { id: string };

const writableColumns = ['title', 'type', 'genres', 'franchise', 'release_year', 'tmdb_id', 'poster_path'] as const;

function metadataFreshness(value: unknown): number {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 0;
  const entry = value as Record<string, unknown>;
  const checkedAt = typeof entry.checkedAt === 'number' ? entry.checkedAt : 0;
  const runtimeCheckedAt = typeof entry.runtimeCheckedAt === 'number' ? entry.runtimeCheckedAt : 0;
  return Math.max(checkedAt, runtimeCheckedAt);
}

function mergeTmdbMetadataCache(incoming: unknown, existing: unknown): unknown {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return incoming;
  if (!existing || typeof existing !== 'object' || Array.isArray(existing)) return incoming;
  const merged: Record<string, unknown> = { ...(existing as Record<string, unknown>) };
  for (const [key, value] of Object.entries(incoming as Record<string, unknown>)) {
    if (!(key in merged) || metadataFreshness(value) >= metadataFreshness(merged[key])) merged[key] = value;
  }
  return merged;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function asMovie(value: unknown, includeId = false): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Each movie must be an object.');
  const input = value as Record<string, unknown>;
  const movie: Record<string, unknown> = {};
  for (const key of writableColumns) if (key in input) movie[key] = input[key];
  if (includeId && typeof input.id === 'string') movie.id = input.id;
  if (!movie.title || !['Movie', 'TV Series'].includes(String(movie.type)) || !Array.isArray(movie.genres)) {
    throw new Error('A movie needs a title, a valid type, and a genres array.');
  }
  return movie;
}

export async function handleMovies(request: Request, configuredConnectionString?: string): Promise<Response> {
  const connectionString = configuredConnectionString || process.env.DATABASE_URL || process.env.NEON_DATABASE_URL;
  if (!connectionString) return json({ message: 'Set DATABASE_URL in the server environment to connect Neon.' }, 503);

  try {
    const sql = neon(connectionString);
    if (request.method === 'GET') {
      const url = new URL(request.url);
      const id = url.searchParams.get('id');
      const tmdbId = url.searchParams.get('tmdb_id');
      const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') ?? '0', 10) || 0);
      const limit = Math.min(1000, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '1000', 10) || 1000));
      let rows: MovieRow[];
      if (id) rows = await sql`SELECT * FROM movies WHERE id = ${id} LIMIT 1` as MovieRow[];
      else if (tmdbId) rows = await sql`SELECT * FROM movies WHERE tmdb_id = ${Number(tmdbId)} LIMIT 1` as MovieRow[];
      else rows = await sql`SELECT * FROM movies ORDER BY title ASC LIMIT ${limit} OFFSET ${offset}` as MovieRow[];
      return json(rows);
    }

    if (request.method === 'POST') {
      const body: unknown = await request.json();
      const movies = Array.isArray(body) ? body.map((item) => asMovie(item)) : [asMovie(body, true)];
      if (!movies.length) return json([]);
      const inserted: MovieRow[] = [];
      for (const movie of movies) {
        const keys = Object.keys(movie);
        const values = keys.map((key) => movie[key]);
        const placeholders = keys.map((_, index) => ` $${index + 1}`).join(',');
        const result = await sql.query(`INSERT INTO movies (${keys.join(', ')}) VALUES (${placeholders}) RETURNING *`, values) as MovieRow[];
        inserted.push(...result);
      }
      return json(inserted, 201);
    }

    if (request.method === 'PATCH') {
      const url = new URL(request.url);
      const id = url.searchParams.get('id');
      if (!id) return json({ message: 'An id query parameter is required.' }, 400);
      const body = await request.json() as Record<string, unknown>;
      const updates = Object.fromEntries(writableColumns.filter((key) => key in body).map((key) => [key, body[key]]));
      const keys = Object.keys(updates);
      if (!keys.length) return json({ message: 'No supported fields were provided.' }, 400);
      const assignments = keys.map((key, index) => `${key} = $${index + 1}`).join(', ');
      const rows = await sql.query(`UPDATE movies SET ${assignments} WHERE id = $${keys.length + 1} RETURNING *`, [...keys.map((key) => updates[key]), id]) as MovieRow[];
      return json(rows);
    }

    if (request.method === 'DELETE') {
      const id = new URL(request.url).searchParams.get('id');
      if (!id) return json({ message: 'An id query parameter is required.' }, 400);
      const rows = await sql`DELETE FROM movies WHERE id = ${id} RETURNING id` as MovieRow[];
      return json(rows);
    }

    return json({ message: 'Method not allowed.' }, 405);
  } catch (error) {
    return json({ message: error instanceof Error ? error.message : 'Neon database request failed.' }, 500);
  }
}

export async function handleAppState(request: Request, configuredConnectionString?: string): Promise<Response> {
  const connectionString = configuredConnectionString || process.env.DATABASE_URL || process.env.NEON_DATABASE_URL;
  if (!connectionString) return json({ message: 'Set DATABASE_URL in the server environment to connect Neon.' }, 503);
  try {
    const sql = neon(connectionString);
    await sql`CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
    const key = new URL(request.url).searchParams.get('key');
    if (!key || !['watch-log', 'deleted-movies', 'watchlist', 'watchlist-only', 'unwatched-movies', 'tmdb-metadata'].includes(key)) return json({ message: 'Invalid state key.' }, 400);
    if (request.method === 'GET') {
      if (key === 'watch-log') {
        const rows = await sql`SELECT key, value FROM app_state WHERE key = 'watch-log' OR key LIKE 'watch-log:%'`;
        const result: Record<string, unknown> = rows.find((row) => row.key === 'watch-log')?.value as Record<string, unknown> ?? {};
        rows.filter((row) => row.key.startsWith('watch-log:')).forEach((row) => { result[row.key.slice('watch-log:'.length)] = row.value; });
        return json(result);
      }
      const rows = await sql`SELECT value FROM app_state WHERE key = ${key}`;
      return json(rows[0]?.value ?? null);
    }
    if (request.method === 'PUT') {
      const value = await request.json();
      const entryId = new URL(request.url).searchParams.get('id');
      const storageKey = key === 'watch-log' && entryId ? `watch-log:${entryId}` : key;
      let storedValue = value;
      if (key === 'tmdb-metadata') {
        const existingRows = await sql`SELECT value FROM app_state WHERE key = 'tmdb-metadata'`;
        storedValue = mergeTmdbMetadataCache(value, existingRows[0]?.value);
      }
      await sql`INSERT INTO app_state (key, value, updated_at) VALUES (${storageKey}, ${JSON.stringify(storedValue)}::jsonb, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
      return json({ saved: true });
    }
    if (request.method === 'DELETE') {
      if (key !== 'watch-log') return json({ message: 'Only watch-log entries can be deleted.' }, 405);
      const entryId = new URL(request.url).searchParams.get('id');
      if (!entryId) return json({ message: 'An id query parameter is required.' }, 400);
      await sql`DELETE FROM app_state WHERE key = ${`watch-log:${entryId}`}`;
      await sql`UPDATE app_state SET value = value - ${entryId}, updated_at = NOW() WHERE key = 'watch-log'`;
      return json({ deleted: true });
    }
    return json({ message: 'Method not allowed.' }, 405);
  } catch (error) {
    return json({ message: error instanceof Error ? error.message : 'Neon state request failed.' }, 500);
  }
}

type ServerlessRequest = AsyncIterable<Buffer | string> & {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};

type ServerlessResponse = {
  status: (code: number) => { json: (body: unknown) => void };
};

export default async function handler(request: ServerlessRequest, response: ServerlessResponse) {
  const method = request.method ?? 'GET';
  const protocol = request.headers['x-forwarded-proto']?.toString().split(',')[0] ?? 'https';
  const host = request.headers.host?.toString() ?? 'localhost';
  const chunks: Buffer[] = [];
  let body: string | undefined;
  if (method !== 'GET' && method !== 'HEAD' && request.body !== undefined) {
    body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
  } else if (method !== 'GET' && method !== 'HEAD') {
    for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    if (chunks.length) body = Buffer.concat(chunks).toString('utf8');
  }
  const webRequest = new Request(`${protocol}://${host}${request.url ?? '/'}`, {
    method,
    headers: Object.fromEntries(Object.entries(request.headers).flatMap(([key, value]) => value == null ? [] : [[key, Array.isArray(value) ? value.join(', ') : value]])),
    body,
  });
  const result = await handleMovies(webRequest);
  response.status(result.status).json(await result.json());
}

export async function stateHandler(request: ServerlessRequest, response: ServerlessResponse) {
  try {
    const method = request.method ?? 'GET';
    const host = request.headers.host?.toString() ?? 'localhost';
    const protocol = request.headers['x-forwarded-proto']?.toString().split(',')[0] ?? 'https';
    const chunks: Buffer[] = [];
    let body: string | undefined;
    if (method !== 'GET' && method !== 'HEAD' && request.body !== undefined) body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    else if (method !== 'GET' && method !== 'HEAD') {
      for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      if (chunks.length) body = Buffer.concat(chunks).toString('utf8');
    }
    const headers = Object.fromEntries(Object.entries(request.headers).flatMap(([key, value]) => value == null ? [] : [[key, Array.isArray(value) ? value.join(', ') : value]]));
    const result = await handleAppState(new Request(`${protocol}://${host}${request.url ?? '/'}`, { method, headers, body }));
    response.status(result.status).json(await result.json());
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : 'Neon state request failed.' });
  }
}
