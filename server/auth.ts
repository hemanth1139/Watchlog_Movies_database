/// <reference types="node" />

/**
 * Shared-secret gate for the serverless API. When API_TOKEN is configured,
 * requests must send it back in the `x-watchlog-token` header; when unset
 * (local dev default) all requests are allowed.
 */
export function requireApiToken(request: Request): Response | null {
  const token = process.env.API_TOKEN;
  if (!token) return null;
  if (request.headers.get('x-watchlog-token') !== token) {
    return new Response(JSON.stringify({ message: 'Unauthorized.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return null;
}
