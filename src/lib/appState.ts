export type AppStateKey = 'watch-log' | 'deleted-movies';

export async function readAppState<T>(key: AppStateKey): Promise<T | null> {
  const response = await fetch(`/api/state?key=${key}`);
  if (!response.ok) throw new Error(`Could not load ${key} from Neon (${response.status}).`);
  return await response.json() as T | null;
}

export async function writeAppState(key: AppStateKey, value: unknown, entryId?: string): Promise<void> {
  const params = new URLSearchParams({ key });
  if (entryId) params.set('id', entryId);
  const response = await fetch(`/api/state?${params}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(result?.message ?? `Could not save ${key} to Neon (${response.status}).`);
  }
}
