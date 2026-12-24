import { useMemo, useState } from 'react';
import { Check, Film, Sparkles, Star, X } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogEntry, WatchLogMap } from '../types/watchLog';
import { getLoggedMovies } from '../lib/stats';
import { getPosterUrl } from '../lib/tmdb';
import { Modal } from './overlays';

interface QuickRateModalProps {
  isOpen: boolean;
  onClose: () => void;
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist?: Record<string, string>;
  onRate: (movieId: string, entry: WatchLogEntry) => void;
}

export default function QuickRateModal({
  isOpen,
  onClose,
  movies,
  watchLog,
  watchlist = {},
  onRate,
}: QuickRateModalProps) {
  const [hovered, setHovered] = useState<{ id: string; value: number } | null>(null);
  const [ratedThisSession, setRatedThisSession] = useState(0);

  const unrated = useMemo(
    () => getLoggedMovies(movies, watchLog, watchlist).filter(({ entry }) => entry.rating <= 0),
    [movies, watchLog, watchlist]
  );

  const rateItem = (movie: Movie, entry: WatchLogEntry, rating: number) => {
    onRate(movie.id, { ...entry, rating });
    setRatedThisSession((c) => c + 1);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} wide className="wl-quickrate-modal">
      <div className="wl-quickrate">
        <header className="wl-logwatch-header">
          <h2 className="wl-logwatch-title">
            <Sparkles size={18} aria-hidden="true" /> Rate these
          </h2>
          <button type="button" className="wl-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <p className="wl-quickrate-sub">
          {unrated.length === 0
            ? 'Every watched title is rated!'
            : `${unrated.length} unrated title${unrated.length === 1 ? '' : 's'} — tap a star to rate (left half for ½★).`}
          {ratedThisSession > 0 && ` · ${ratedThisSession} rated now`}
        </p>

        <div className="wl-quickrate-list">
          {unrated.length === 0 ? (
            <div className="wl-quickrate-empty">
              <Check size={28} aria-hidden="true" />
              <p>All caught up!</p>
            </div>
          ) : (
            unrated.map(({ movie, entry }) => {
              const poster = getPosterUrl(movie.poster_path, 'w154');
              const preview = hovered?.id === movie.id ? hovered.value : 0;
              const dateText = entry.unknownDate || !entry.watchedDate
                ? 'Watched earlier'
                : entry.watchedDate.slice(0, 10);
              return (
                <div key={movie.id} className="wl-quickrate-item">
                  <span className="wl-quickrate-poster">
                    {poster ? <img src={poster} alt="" loading="lazy" /> : <Film size={18} />}
                  </span>
                  <div className="wl-quickrate-info">
                    <strong>{movie.title}</strong>
                    <small>
                      {movie.type === 'TV Series' ? 'Series' : 'Movie'}
                      {movie.release_year ? ` · ${movie.release_year}` : ''}
                      {` · ${dateText}`}
                    </small>
                  </div>
                  <div className="wl-rating-input wl-quickrate-stars" role="radiogroup" aria-label={`Rate ${movie.title}`}>
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={false}
                        aria-label={`Rate ${movie.title} ${value} stars`}
                        className="wl-rating-star"
                        onPointerEnter={() => setHovered({ id: movie.id, value })}
                        onPointerLeave={() => setHovered(null)}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const half = (e.clientX - rect.left) < rect.width / 2;
                          const target = half ? value - 0.5 : value;
                          rateItem(movie, entry, target);
                        }}
                      >
                        <Star
                          size={20}
                          className={preview >= value ? 'wl-star-on' : preview >= value - 0.5 ? 'wl-star-half' : 'wl-star-off'}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <footer className="wl-logwatch-footer">
          <button type="button" className="wl-btn wl-btn-primary wl-btn-md" onClick={onClose}>
            Done
          </button>
        </footer>
      </div>
    </Modal>
  );
}
