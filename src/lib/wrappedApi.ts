import type { WrappedStats } from './wrapped';

export interface WrappedSnapshotMeta { year: number; generated_at: string }
export interface WrappedSnapshot extends WrappedSnapshotMeta { stats: WrappedStats }

async function wrappedFetch<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const response = await fetch(`/api/wrapped${path}`, init);
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export function listWrappedSnapshots(): Promise<WrappedSnapshotMeta[] | null> {
  return wrappedFetch<WrappedSnapshotMeta[]>('');
}

export function getWrappedSnapshot(year: number): Promise<WrappedSnapshot | null> {
  return wrappedFetch<WrappedSnapshot>(`?year=${year}`);
}

export function saveWrappedSnapshot(year: number, stats: WrappedStats): Promise<{ saved: boolean } | null> {
  return wrappedFetch<{ saved: boolean }>('', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ year, stats }),
  });
}
