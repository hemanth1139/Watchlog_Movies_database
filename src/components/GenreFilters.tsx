import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { normalizeGenreName, uniqueGenres } from '../lib/genres';
import type { Movie } from '../types/movie';

interface GenreFiltersProps {
  movies: Movie[];
  selectedGenres: string[];
  onGenreToggle: (genre: string) => void;
  excludeAnime?: boolean;
}

export default function GenreFilters({ movies, selectedGenres, onGenreToggle, excludeAnime = false }: GenreFiltersProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const hasMcuMovies = movies.some((movie) => /marvel/i.test(movie.universe || movie.franchise || ''));
  const genres = uniqueGenres([
    ...movies.flatMap((movie) => movie.genres),
    ...(hasMcuMovies ? ['MCU'] : []),
  ]).filter((genre) => !excludeAnime || genre.toLowerCase() !== 'anime');

  const countForGenre = (genre: string) =>
    movies.filter((movie) =>
      genre.toLowerCase() === 'mcu'
        ? /marvel/i.test(movie.universe || movie.franchise || '') || movie.genres.some((item) => item.toLowerCase() === 'mcu')
        : movie.genres.some((item) => normalizeGenreName(item).toLowerCase().includes(normalizeGenreName(genre).toLowerCase()))
    ).length;

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const update = () => {
      setCanScrollLeft(element.scrollLeft > 1);
      setCanScrollRight(element.scrollLeft + element.clientWidth < element.scrollWidth - 1);
    };
    update();
    element.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      element.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [genres.length]);

  // Scroll the active chip into view when selection changes.
  useEffect(() => {
    const el = scrollRef.current?.querySelector('.wl-chip-active');
    if (el) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [selectedGenres]);

  return (
    <div
      className={`wl-genre-shell ${canScrollLeft ? 'can-left' : ''} ${canScrollRight ? 'can-right' : ''}`}
    >
      <button
        type="button"
        className="wl-genre-arrow"
        disabled={!canScrollLeft}
        aria-label="Scroll genres left"
        onClick={() => scrollRef.current?.scrollBy({ left: -280, behavior: 'smooth' })}
      >
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <div ref={scrollRef} className="wl-chip-scroll" role="group" aria-label="Filter by genre">
        <button
          type="button"
          className={`wl-chip ${selectedGenres.length === 0 ? 'wl-chip-active' : ''}`}
          aria-pressed={selectedGenres.length === 0}
          onClick={() => onGenreToggle('All')}
        >
          All genres
        </button>
        {genres.map((genre) => {
          const selected = selectedGenres.includes(genre);
          return (
            <button
              key={genre}
              type="button"
              className={`wl-chip ${selected ? 'wl-chip-active' : ''}`}
              aria-pressed={selected}
              onClick={() => onGenreToggle(genre)}
            >
              {genre}
              <span className="wl-chip-count">{countForGenre(genre)}</span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="wl-genre-arrow"
        disabled={!canScrollRight}
        aria-label="Scroll genres right"
        onClick={() => scrollRef.current?.scrollBy({ left: 280, behavior: 'smooth' })}
      >
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
