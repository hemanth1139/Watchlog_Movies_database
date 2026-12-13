import { useCallback, useEffect, useRef, useState } from 'react';
import { Film, Loader2 } from 'lucide-react';
import type { Movie, MediaType } from '../types/movie';
import { getPosterUrl } from '../lib/tmdb';
import { updateMovie } from '../lib/database';
import { GENRES, uniqueGenres } from '../lib/genres';
import { Modal } from './overlays';
import { Button } from './ui';

interface EditModalProps {
  isOpen: boolean;
  onClose: () => void;
  movie: Movie;
  onMovieUpdated: (movie: Movie) => void;
}

export default function EditModal({ isOpen, onClose, movie, onMovieUpdated }: EditModalProps) {
  const [title, setTitle] = useState(movie.title);
  const [type, setType] = useState<MediaType>(movie.type);
  const [genres, setGenres] = useState<string[]>(movie.genres);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const latestMovie = useRef(movie);

  useEffect(() => { latestMovie.current = movie; }, [movie]);

  useEffect(() => {
    if (!isOpen) return;
    const currentMovie = latestMovie.current;
    setTitle(currentMovie.title);
    setType(currentMovie.type);
    setGenres(currentMovie.genres);
    setFormError(null);
    setIsSaving(false);
  }, [isOpen, movie.id]);

  const handleGenreToggle = (genre: string) => {
    setGenres((prev) => (prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]));
  };

  const handleSave = useCallback(async () => {
    if (isSaving) return;
    if (!title.trim()) {
      setFormError('Add a name for this title.');
      return;
    }
    setIsSaving(true);
    setFormError(null);
    try {
      const updated = await updateMovie(movie.id, { title: title.trim(), type, genres });
      if (!updated) {
        setFormError('Could not save changes. Check your connection and try again.');
        return;
      }
      onMovieUpdated(updated);
      onClose();
    } catch {
      setFormError('Could not save changes. Check your connection and try again.');
    } finally {
      setIsSaving(false);
    }
  }, [isSaving, title, genres, movie.id, type, onMovieUpdated, onClose]);

  if (!isOpen) return null;

  const posterUrl = getPosterUrl(movie.poster_path);
  const genreOptions = uniqueGenres([...GENRES, ...genres]);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Edit title">
      <div className="wl-edit">
        <div className="wl-edit-media">
          <span className="wl-edit-poster">
            {posterUrl ? <img src={posterUrl} alt="" /> : <Film size={22} aria-hidden="true" />}
          </span>
          <div className="wl-edit-fields">
            <label className="wl-field">
              <span className="wl-field-label">Name</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
            </label>
            <div className="wl-field">
              <span className="wl-field-label">Type</span>
              <div className="wl-segmented">
                {([{ value: 'Movie', label: 'Movie' }, { value: 'TV Series', label: 'Series' }] as const).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={type === option.value}
                    className={type === option.value ? 'wl-segmented-active' : ''}
                    onClick={() => setType(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="wl-field">
          <span className="wl-field-label">Genres</span>
          <div className="wl-chip-row wl-chip-scroll-wrap">
            {genreOptions.map((genre) => (
              <button
                key={genre}
                type="button"
                className={`wl-chip ${genres.includes(genre) ? 'wl-chip-active' : ''}`}
                aria-pressed={genres.includes(genre)}
                onClick={() => handleGenreToggle(genre)}
              >
                {genre}
              </button>
            ))}
          </div>
        </div>

        {formError && <p className="wl-form-error" role="alert">{formError}</p>}

        <footer className="wl-modal-actions">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void handleSave()} disabled={isSaving}>
            {isSaving && <Loader2 size={15} className="wl-spin" aria-hidden="true" />}
            Save
          </Button>
        </footer>
      </div>
    </Modal>
  );
}
