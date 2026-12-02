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
  try {
    const search = new URLSearchParams(query);
    const response = await fetch(`/api/movies${search.size ? `?${search}` : ''}`, {
      ...init,
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    });
    const body = await response.json().catch(() => null) as T | { message?: string } | null;
    if (!response.ok) {
      const details = body && typeof body === 'object' ? body as { message?: string } : null;
      return { data: null, error: { message: details?.message ?? `Neon request failed (${response.status}).`, status: response.status } };
    }
    return { data: body as T | null, error: null };
  } catch (error) {
    return { data: null, error: { message: error instanceof Error ? error.message : 'Neon request failed.' } };
  }
}
