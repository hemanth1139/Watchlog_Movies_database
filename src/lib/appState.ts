import { watchlogAuthHeaders } from './apiAuth';

export type AppStateKey = 'watch-log' | 'deleted-movies' | 'watchlist' | 'watchlist-only' | 'unwatched-movies' | 'tmdb-metadata';
const pendingWrites = new Map<string, Promise<void>>();
const REQUEST_TIMEOUT_MS = 15000;

function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  return fetch(url, { ...init, signal: init.signal ?? controller.signal })
    .finally(() => globalThis.clearTimeout(timeout));
}

export async function readAppState<T>(key: AppStateKey): Promise<T | null> {
  const response = await fetchWithTimeout(`/api/state?key=${key}`, { headers: watchlogAuthHeaders() });
  const result = await response.json().catch(() => null) as T | { message?: string } | null;
  if (!response.ok) {
    const details = result && typeof result === 'object' && 'message' in result ? result.message : null;
    throw new Error(typeof details === 'string' ? details : `Could not load ${key} from Neon (${response.status}).`);
  }
  return result as T | null;
}

export async function writeAppState(key: AppStateKey, value: unknown, entryId?: string): Promise<void> {
  const params = new URLSearchParams({ key });
  if (entryId) params.set('id', entryId);
  const queueKey = entryId ? `${key}:${entryId}` : key;
  const previous = pendingWrites.get(queueKey) ?? Promise.resolve();
  const write = previous.catch(() => undefined).then(async () => {
    const response = await fetchWithTimeout(`/api/state?${params}`, {
      method: 'PUT',
      headers: { ...watchlogAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null) as { message?: string } | null;
      throw new Error(result?.message ?? `Could not save ${key} to Neon (${response.status}).`);
    }
  });
  pendingWrites.set(queueKey, write);
  try { await write; } finally { if (pendingWrites.get(queueKey) === write) pendingWrites.delete(queueKey); }
}

export async function deleteAppStateEntry(entryId: string): Promise<void> {
  const response = await fetchWithTimeout(`/api/state?key=watch-log&id=${encodeURIComponent(entryId)}`, {
    method: 'DELETE',
    headers: watchlogAuthHeaders(),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(result?.message ?? `Could not remove watch log entry from Neon (${response.status}).`);
  }
}
