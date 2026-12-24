/**
 * Request headers for Watchlog API calls.
 * The server enforces `x-watchlog-token` when the API_TOKEN env var is set;
 * the client sends the matching VITE_API_TOKEN when configured.
 */
export function watchlogAuthHeaders(): Record<string, string> {
  const token = import.meta.env.VITE_API_TOKEN as string | undefined;
  return token ? { 'x-watchlog-token': token } : {};
}
