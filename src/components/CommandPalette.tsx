import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CornerDownLeft, Film, Plus, Search, Tv } from 'lucide-react';
import type { Movie } from '../types/movie';
import { getPosterUrl } from '../lib/tmdb';
import { useNavigate } from '../lib/router';
import { NAV_ITEMS } from './Navbar';
import { MOTION, usePrefersReducedMotion } from './motion-primitives';

interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
  icon?: 'movie' | 'series';
  poster?: string;
  run: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  movies: Movie[];
  onOpenMovie: (movie: Movie) => void;
  onLogWatch: (movie?: Movie | null) => void;
}

export default function CommandPalette({ isOpen, onClose, movies, onOpenMovie, onLogWatch }: CommandPaletteProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [isOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    if (!isOpen) return [];
    const q = query.trim().toLowerCase();
    const results: PaletteItem[] = [];

    const pageItems = NAV_ITEMS.map((item) => ({
      id: `page-${item.route}`,
      label: `Go to ${item.label}`,
      hint: 'Page',
      run: () => navigate(item.route),
    })).filter((item) => !q || item.label.toLowerCase().includes(q));

    const actions: PaletteItem[] = [
      {
        id: 'action-log',
        label: 'Log a watch',
        hint: 'Action',
        run: () => onLogWatch(null),
      },
    ].filter((item) => !q || item.label.toLowerCase().includes(q));

    results.push(...actions, ...pageItems);

    if (q) {
      movies
        .filter((movie) => movie.title.toLowerCase().includes(q))
        .sort((a, b) => a.title.localeCompare(b.title))
        .slice(0, 8)
        .forEach((movie) => {
          results.push({
            id: `title-${movie.id}`,
            label: movie.title,
            hint: movie.type === 'TV Series' ? 'Series' : 'Movie',
            icon: movie.type === 'TV Series' ? 'series' : 'movie',
            poster: getPosterUrl(movie.poster_path, 'w92'),
            run: () => onOpenMovie(movie),
          });
        });
    }

    return results;
  }, [isOpen, query, movies, navigate, onOpenMovie, onLogWatch]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, isOpen]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!isOpen) return null;

  const runItem = (item: PaletteItem) => {
    item.run();
    onClose();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, items.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = items[activeIndex];
      if (item) runItem(item);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  let lastHint: string | undefined;

  return (
    <motion.div
      className="wl-overlay wl-overlay-center"
      onClick={onClose}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: MOTION.duration.fast }}
    >
      <motion.div
        className="wl-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onKeyDown}
        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', ...MOTION.spring }}
      >
        <div className="wl-palette-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search titles or type a command…"
            aria-label="Search titles and commands"
            autoFocus
          />
          <kbd className="wl-kbd" aria-hidden="true">Esc</kbd>
        </div>
        <div className="wl-palette-list" ref={listRef} role="listbox" aria-label="Results">
          {items.length === 0 && (
            <p className="wl-palette-empty">No matches for “{query}”.</p>
          )}
          {items.map((item, index) => {
            const showHeader = item.hint !== lastHint;
            lastHint = item.hint;
            return (
              <div key={item.id}>
                {showHeader && item.hint && (
                  <div className="wl-palette-group">{item.hint === 'Page' ? 'Pages' : item.hint === 'Action' ? 'Actions' : 'Titles'}</div>
                )}
                <button
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  data-active={index === activeIndex}
                  className={`wl-palette-item ${index === activeIndex ? 'wl-palette-item-active' : ''}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => runItem(item)}
                >
                  {index === activeIndex && (
                    <motion.span
                      layoutId="wl-palette-highlight"
                      className="wl-palette-highlight"
                      transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                      aria-hidden="true"
                    />
                  )}
                  {item.poster ? (
                    <img src={item.poster} alt="" className="wl-palette-poster" loading="lazy" />
                  ) : item.icon === 'series' ? (
                    <Tv size={16} aria-hidden="true" className="wl-palette-glyph" />
                  ) : item.icon === 'movie' ? (
                    <Film size={16} aria-hidden="true" className="wl-palette-glyph" />
                  ) : (
                    <Plus size={16} aria-hidden="true" className="wl-palette-glyph" />
                  )}
                  <span className="wl-palette-label">{item.label}</span>
                  {index === activeIndex && <CornerDownLeft size={14} aria-hidden="true" className="wl-palette-enter" />}
                </button>
              </div>
            );
          })}
        </div>
        <div className="wl-palette-footer">
          <span><kbd className="wl-kbd">↑↓</kbd> navigate</span>
          <span><kbd className="wl-kbd">↵</kbd> select</span>
          <span><kbd className="wl-kbd">L</kbd> log a watch</span>
        </div>
      </motion.div>
    </motion.div>
  );
}
