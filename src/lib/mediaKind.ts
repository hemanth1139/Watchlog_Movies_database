import type { Movie } from '../types/movie';
import { mediaKindOf, type MediaKind } from './stats';

export type { MediaKind };
export { mediaKindOf, mediaKindOf as kindOf };

export type TypeFilter = MediaKind | 'all';

export const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'movie', label: 'Movies' },
  { value: 'series', label: 'Series' },
  { value: 'anime', label: 'Anime' },
];

export const KIND_LABELS: Record<MediaKind, string> = {
  movie: 'Movie',
  series: 'Series',
  anime: 'Anime',
};

export function kindLabel(movie: Movie): string {
  return KIND_LABELS[mediaKindOf(movie)];
}
