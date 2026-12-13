import type { Movie } from '../types/movie';

/**
 * Collapses duplicate library entries that share the same type + normalized
 * title, keeping the record with the richest metadata.
 */
export function dedupeMovies(movies: Movie[]): Movie[] {
  const byTitle = new Map<string, Movie>();
  const score = (movie: Movie) =>
    Number(Boolean(movie.poster_path)) * 4 +
    Number(Boolean(movie.tmdb_id)) * 2 +
    Number(Boolean(movie.overview)) +
    movie.genres.length;
  for (const movie of movies) {
    const year = movie.release_year ?? movie.release_date?.slice(0, 4) ?? '';
    const key = `${movie.type}:${movie.title.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ')}:${year}`;
    const previous = byTitle.get(key);
    if (!previous) {
      byTitle.set(key, movie);
      continue;
    }
    const preferred = score(movie) > score(previous) ? movie : previous;
    const other = preferred === movie ? previous : movie;
    byTitle.set(key, {
      ...other,
      ...preferred,
      id: preferred.id,
      poster_path: preferred.poster_path || other.poster_path,
      tmdb_id: preferred.tmdb_id || other.tmdb_id,
      overview: preferred.overview || other.overview,
      release_year: preferred.release_year || other.release_year,
      genres: [...new Map([...preferred.genres, ...other.genres].map((genre) => [genre.toLowerCase(), genre])).values()],
    });
  }
  return [...byTitle.values()];
}
