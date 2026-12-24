import { watchlogAuthHeaders } from './apiAuth';

export const neonDatabase = true;

export interface DatabaseError {
  message: string;
  code?: string;
  status?: number;
}

export async function requestDatabase<T>(
  query: Record<string, string> = {},
  init: RequestInit = {},
): Promise<{ data: T | null; error: DatabaseError | null }> {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), 15000);
  try {
    const search = new URLSearchParams(query);
    const response = await fetch(`/api/movies${search.size ? `?${search}` : ''}`, {
      ...init,
      signal: init.signal ?? controller.signal,
      headers: { ...watchlogAuthHeaders(), ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    });
    const body = await response.json().catch(() => null) as T | { message?: string } | null;
    if (!response.ok) {
      const details = body && typeof body === 'object' ? body as { message?: string } : null;
      return { data: null, error: { message: details?.message ?? `Neon request failed (${response.status}).`, status: response.status } };
    }
    return { data: body as T | null, error: null };
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === 'AbortError';
    return {
      data: null,
      error: {
        message: isTimeout
          ? 'Request timed out. Check your connection and try again.'
          : error instanceof Error ? error.message : 'Neon request failed.',
      },
    };
  } finally {
    globalThis.clearTimeout(timeout);
  }
}
