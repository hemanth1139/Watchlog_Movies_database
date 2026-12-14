/// <reference types="node" />
import { neon } from '@neondatabase/serverless';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const TableReady = `CREATE TABLE IF NOT EXISTS wrapped_snapshots (
  year INT PRIMARY KEY,
  stats JSONB NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;

export async function handleWrapped(request: Request, configuredConnectionString?: string): Promise<Response> {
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
    return json({ message: error instanceof Error ? error.message : 'Neon wrapped request failed.' }, 500);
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

export async function wrappedHandler(request: ServerlessRequest, response: ServerlessResponse) {
  try {
    const method = request.method ?? 'GET';
    const host = request.headers.host?.toString() ?? 'localhost';
    const protocol = request.headers['x-forwarded-proto']?.toString().split(',')[0] ?? 'https';
    const chunks: Buffer[] = [];
    let body: string | undefined;
    if (method !== 'GET' && method !== 'HEAD' && request.body !== undefined) {
      body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    } else if (method !== 'GET' && method !== 'HEAD') {
      for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      if (chunks.length) body = Buffer.concat(chunks).toString('utf8');
    }
    const headers = Object.fromEntries(Object.entries(request.headers).flatMap(([key, value]) => value == null ? [] : [[key, Array.isArray(value) ? value.join(', ') : value]]));
    const result = await handleWrapped(new Request(`${protocol}://${host}${request.url ?? '/'}`, { method, headers, body }));
    response.status(result.status).json(await result.json());
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : 'Neon wrapped request failed.' });
  }
}

export default wrappedHandler;
