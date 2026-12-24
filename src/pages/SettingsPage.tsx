import { useRef, useState } from 'react';
import { Download, FileJson, FileSpreadsheet, Palette, RotateCcw, Trash2, Upload } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { Button, Card, PageHeading } from '../components/ui';
import { ConfirmDialog as OverlayConfirm } from '../components/overlays';
import { exportCsvMovies, exportJsonBackup } from '../lib/backup';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function isValidBackupShape(payload: unknown): boolean {
  if (!isRecord(payload) || !Array.isArray(payload.movies)) return false;
  return (payload.watchLog === undefined || isRecord(payload.watchLog))
    && (payload.watchlist === undefined || isRecord(payload.watchlist))
    && (payload.watchlistOnly === undefined || isRecord(payload.watchlistOnly))
    && (payload.deletedMovies === undefined || Array.isArray(payload.deletedMovies));
}

interface SettingsPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  watchlistOnly?: Record<string, boolean>;
  deletedMovies: Movie[];
  onRestore: (movie: Movie) => void;
  onPermanentDelete: (movie: Movie) => void;
  onImportJson: (payload: unknown) => Promise<string | null>;
  onOpenCsvImport: () => void;
}

export default function SettingsPage({
  movies,
  watchLog,
  watchlist,
  watchlistOnly = {},
  deletedMovies,
  onRestore,
  onPermanentDelete,
  onImportJson,
  onOpenCsvImport,
}: SettingsPageProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [confirmPurgeTitle, setConfirmPurgeTitle] = useState<Movie | null>(null);
  const handleJsonFile = async (file: File) => {
    setImportError(null);
    setImporting(true);
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      if (!isValidBackupShape(parsed)) {
        setImportError('That file is not a valid Watchlog backup.');
        return;
      }
      const error = await onImportJson(parsed);
      if (error) setImportError(error);
    } catch {
      setImportError('That file is not valid JSON.');
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="wl-page">
      <PageHeading title="Settings" subtitle="Data, backups, and recovery" />

      <div className="wl-settings-grid">
        <Card className="wl-settings-card">
          <h2 className="wl-settings-title">Export</h2>
          <p className="wl-settings-desc">Download your full library, watch log, and watchlist.</p>
          <div className="wl-settings-actions">
            <Button variant="secondary" onClick={() => exportJsonBackup(movies, watchLog, watchlist, deletedMovies, watchlistOnly)}>
              <Download size={15} aria-hidden="true" /> Export JSON
            </Button>
            <Button variant="secondary" onClick={() => exportCsvMovies(movies, watchLog)}>
              <FileSpreadsheet size={15} aria-hidden="true" /> Export CSV
            </Button>
          </div>
        </Card>

        <Card className="wl-settings-card">
          <h2 className="wl-settings-title">Import</h2>
          <p className="wl-settings-desc">Restore a JSON backup, or bulk-import a CSV collection.</p>
          <div className="wl-settings-actions">
            <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={importing}>
              <Upload size={15} aria-hidden="true" /> {importing ? 'Importing…' : 'Import JSON'}
            </Button>
            <Button variant="secondary" onClick={onOpenCsvImport}>
              <FileJson size={15} aria-hidden="true" /> Import CSV collection
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="wl-hidden-input"
              aria-label="Import JSON backup"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleJsonFile(file);
              }}
            />
          </div>
          {importError && <p className="wl-form-error" role="alert">{importError}</p>}
        </Card>

        <Card className="wl-settings-card">
          <h2 className="wl-settings-title"><Palette size={15} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />Appearance</h2>
          <p className="wl-settings-desc">Watchlog uses the Velvet Dusk palette with plum surfaces, warm apricot actions, and butter-gold ratings.</p>
          <span className="wl-appearance-swatch"><span aria-hidden="true" /> Velvet Dusk</span>
        </Card>

        <Card className="wl-settings-card wl-settings-card-wide">
          <h2 className="wl-settings-title">Recently deleted</h2>
          <p className="wl-settings-desc">Deleted titles are kept here so you can restore them.</p>
          {deletedMovies.length === 0 ? (
            <p className="wl-settings-empty">Nothing in the recovery bin.</p>
          ) : (
            <ul className="wl-deleted-list">
              {[...deletedMovies].reverse().map((movie) => (
                <li key={movie.id} className="wl-deleted-row">
                  <span className="wl-deleted-info">
                    <strong>{movie.title}</strong>
                    <small>{movie.type}{movie.release_year ? ` · ${movie.release_year}` : ''}</small>
                  </span>
                  <span className="wl-deleted-actions">
                    <Button variant="secondary" size="sm" onClick={() => onRestore(movie)}>
                      <RotateCcw size={13} aria-hidden="true" /> Restore
                    </Button>
                    <Button variant="danger" size="sm" onClick={() => setConfirmPurgeTitle(movie)}>
                      <Trash2 size={13} aria-hidden="true" /> Delete permanently
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

      </div>

      <OverlayConfirm
        isOpen={Boolean(confirmPurgeTitle)}
        title={`Permanently delete “${confirmPurgeTitle?.title ?? ''}”?`}
        message="This removes it from Recently Deleted forever."
        confirmLabel="Delete permanently"
        onCancel={() => setConfirmPurgeTitle(null)}
        onConfirm={() => {
          if (confirmPurgeTitle) onPermanentDelete(confirmPurgeTitle);
          setConfirmPurgeTitle(null);
        }}
      />
    </div>
  );
}
