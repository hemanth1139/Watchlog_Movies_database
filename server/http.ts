/// <reference types="node" />

export type ServerlessRequest = AsyncIterable<Buffer | string> & {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};

export type ServerlessResponse = {
  status: (code: number) => { json: (body: unknown) => void };
};

/** Build a web `Request` from a Vercel serverless request, buffering the body when needed. */
export async function toWebRequest(request: ServerlessRequest): Promise<Request> {
  const method = request.method ?? 'GET';
  const protocol = request.headers['x-forwarded-proto']?.toString().split(',')[0] ?? 'https';
  const host = request.headers.host?.toString() ?? 'localhost';
  let body: string | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    if (request.body !== undefined) {
      body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    } else {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      if (chunks.length) body = Buffer.concat(chunks).toString('utf8');
    }
  }
  const headers = Object.fromEntries(
    Object.entries(request.headers).flatMap(([key, value]) =>
      value == null ? [] : [[key, Array.isArray(value) ? value.join(', ') : value]])
  );
  return new Request(`${protocol}://${host}${request.url ?? '/'}`, { method, headers, body });
}

export async function sendJson(result: Response, response: ServerlessResponse): Promise<void> {
  response.status(result.status).json(await result.json());
}
