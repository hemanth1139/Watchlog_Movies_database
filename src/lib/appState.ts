export type AppStateKey = 'watch-log' | 'deleted-movies' | 'watchlist' | 'watchlist-only' | 'unwatched-movies' | 'tmdb-metadata';
const pendingWrites = new Map<string, Promise<void>>();

export async function readAppState<T>(key: AppStateKey): Promise<T | null> {
  const response = await fetch(`/api/state?key=${key}`);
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
    const response = await fetch(`/api/state?${params}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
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
  const response = await fetch(`/api/state?key=watch-log&id=${encodeURIComponent(entryId)}`, { method: 'DELETE' });
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(result?.message ?? `Could not remove watch log entry from Neon (${response.status}).`);
  }
}
