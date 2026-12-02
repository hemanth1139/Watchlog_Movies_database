import type { Movie } from '../types/movie';
import { requestDatabase } from './neon';
import { csvMovies } from './csvMovies';

const MOVIE_PAGE_SIZE = 250;

function reportDatabaseError(operation: string, error: { message: string; code?: string }): void {
  console.error(`${operation}:`, error);
}

export async function getMovies(onPage?: (movies: Movie[], isFirstPage: boolean) => void): Promise<Movie[]> {
  const result: Movie[] = [];
  for (let offset = 0; ; offset += MOVIE_PAGE_SIZE) {
    const { data, error } = await requestDatabase<Movie[]>({ limit: String(MOVIE_PAGE_SIZE), offset: String(offset) });
    if (error) {
      reportDatabaseError('getMovies', error);
      onPage?.(csvMovies, true);
      return csvMovies;
    }
    const page = data ?? [];
    onPage?.(page, offset === 0);
    result.push(...page);
    if (page.length < MOVIE_PAGE_SIZE) break;
  }
  if (!result.length) onPage?.([], true);
  return result;
}

export async function getMovieById(id: string): Promise<Movie | null> {
  const { data, error } = await requestDatabase<Movie[]>({ id });
  if (error) { reportDatabaseError('getMovieById', error); return null; }
  return data?.[0] ?? null;
}

export async function getMovieByTmdbId(tmdbId: number): Promise<Movie | null> {
  const { data, error } = await requestDatabase<Movie[]>({ tmdb_id: String(tmdbId) });
  if (error) { reportDatabaseError('getMovieByTmdbId', error); return null; }
  return data?.[0] ?? null;
}

export async function createMovie(movie: Omit<Movie, 'id' | 'created_at' | 'updated_at'>): Promise<Movie | null> {
  const { data, error } = await requestDatabase<Movie[]>({}, { method: 'POST', body: JSON.stringify(movie) });
  if (error) { reportDatabaseError('createMovie', error); return null; }
  return data?.[0] ?? null;
}

export async function updateMovie(id: string, updates: Partial<Omit<Movie, 'id' | 'created_at' | 'updated_at'>>): Promise<Movie | null> {
  const { data, error } = await requestDatabase<Movie[]>({ id }, { method: 'PATCH', body: JSON.stringify(updates) });
  if (error) { reportDatabaseError('updateMovie', error); return null; }
  return data?.[0] ?? null;
}

export async function deleteMovie(id: string): Promise<boolean> {
  const { data, error } = await requestDatabase<Array<{ id: string }>>({ id }, { method: 'DELETE' });
  if (error) { reportDatabaseError('deleteMovie', error); return false; }
  return (data?.length ?? 0) > 0;
}

export async function restoreMovie(movie: Movie): Promise<Movie | null> {
  const { data, error } = await requestDatabase<Movie[]>({}, {
    method: 'POST',
    body: JSON.stringify({ ...movie, id: movie.id }),
  });
  if (error) { reportDatabaseError('restoreMovie', error); return null; }
  return data?.[0] ?? null;
}

export async function bulkCreateMovies(movies: Omit<Movie, 'id' | 'created_at' | 'updated_at'>[]): Promise<Movie[]> {
  if (!movies.length) return [];
  const { data, error } = await requestDatabase<Movie[]>({}, { method: 'POST', body: JSON.stringify(movies) });
  if (error) { reportDatabaseError('bulkCreateMovies', error); return []; }
  return data ?? [];
}
