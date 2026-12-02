export type AppStateKey = 'watch-log' | 'deleted-movies';
const pendingWrites = new Map<string, Promise<void>>();

export async function readAppState<T>(key: AppStateKey): Promise<T | null> {
  const response = await fetch(`/api/state?key=${key}`);
  if (!response.ok) throw new Error(`Could not load ${key} from Neon (${response.status}).`);
  return await response.json() as T | null;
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
