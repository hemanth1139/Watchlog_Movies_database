/// <reference types="node" />
import { neon } from '@neondatabase/serverless';
import { requireApiToken } from '../server/auth.js';
import { sendJson, toWebRequest, type ServerlessRequest, type ServerlessResponse } from '../server/http.js';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const TableReady = `CREATE TABLE IF NOT EXISTS wrapped_snapshots (
  year INT PRIMARY KEY,
  stats JSONB NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;

export async function handleWrapped(request: Request, configuredConnectionString?: string): Promise<Response> {
  const unauthorized = requireApiToken(request);
  if (unauthorized) return unauthorized;
  const connectionString = configuredConnectionString || process.env.DATABASE_URL || process.env.NEON_DATABASE_URL;
  if (!connectionString) return json({ message: 'Set DATABASE_URL in the server environment to connect Neon.' }, 503);

  try {
    const sql = neon(connectionString);
    await sql.unsafe(TableReady);
    const url = new URL(request.url);

    if (request.method === 'GET') {
      const yearParam = url.searchParams.get('year');
      if (yearParam) {
        const year = Number.parseInt(yearParam, 10);
        if (!Number.isFinite(year)) return json({ message: 'Invalid year.' }, 400);
        const rows = await sql`SELECT year, stats, generated_at FROM wrapped_snapshots WHERE year = ${year} LIMIT 1`;
        return json(rows[0] ?? null);
      }
      const rows = await sql`SELECT year, generated_at FROM wrapped_snapshots ORDER BY year DESC`;
      return json(rows);
    }

    if (request.method === 'PUT') {
      const body = await request.json() as { year?: unknown; stats?: unknown };
      const year = Number(body?.year);
      if (!Number.isInteger(year) || year < 1990 || year > 2100) return json({ message: 'Invalid year.' }, 400);
      if (!body?.stats || typeof body.stats !== 'object') return json({ message: 'stats object required.' }, 400);
      await sql`INSERT INTO wrapped_snapshots (year, stats, generated_at) VALUES (${year}, ${JSON.stringify(body.stats)}::jsonb, NOW())
        ON CONFLICT (year) DO UPDATE SET stats = EXCLUDED.stats, generated_at = NOW()`;
      return json({ saved: true });
    }

    return json({ message: 'Method not allowed.' }, 405);
  } catch (error) {
    console.error('Neon wrapped request failed:', error);
    return json({ message: 'Neon wrapped request failed.' }, 500);
  }
}

export async function wrappedHandler(request: ServerlessRequest, response: ServerlessResponse) {
  try {
    const result = await handleWrapped(await toWebRequest(request));
    await sendJson(result, response);
  } catch (error) {
    console.error('Neon wrapped request failed:', error);
    response.status(500).json({ message: 'Neon wrapped request failed.' });
  }
}

export default wrappedHandler;
