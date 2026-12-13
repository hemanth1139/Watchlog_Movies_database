import { useEffect, useRef, useState } from 'react';
import { Download, FileJson, FileSpreadsheet, Palette, RotateCcw, Trash2, Upload } from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { Button, Card, PageHeading } from '../components/ui';
import { ConfirmDialog as OverlayConfirm, Modal } from '../components/overlays';
import { exportCsvMovies, exportJsonBackup } from '../lib/backup';
import { getTheme, setTheme, THEMES, type ThemeName } from '../lib/theme';

interface SettingsPageProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  deletedMovies: Movie[];
  onRestore: (movie: Movie) => void;
  onPermanentDelete: (movie: Movie) => void;
  onImportJson: (payload: unknown) => Promise<string | null>;
  onReset: (opts: { clearWatchData: boolean; deleteAllMovies: boolean }) => Promise<void>;
  onOpenCsvImport: () => void;
}

export default function SettingsPage({
  movies,
  watchLog,
  watchlist,
  deletedMovies,
  onRestore,
  onPermanentDelete,
  onImportJson,
  onReset,
  onOpenCsvImport,
}: SettingsPageProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmPurgeTitle, setConfirmPurgeTitle] = useState<Movie | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [theme, setThemeState] = useState<ThemeName>(getTheme);

  useEffect(() => {
    setTheme(theme);
  }, [theme]);

  const handleJsonFile = async (file: File) => {
    setImportError(null);
    setImporting(true);
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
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
            <Button variant="secondary" onClick={() => exportJsonBackup(movies, watchLog, watchlist, deletedMovies)}>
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
          <p className="wl-settings-desc">Choose your accent theme.</p>
          <div className="wl-settings-actions" role="radiogroup" aria-label="Theme">
            {THEMES.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={theme === value}
                className={`wl-chip ${theme === value ? 'wl-chip-active' : ''}`}
                onClick={() => setThemeState(value)}
              >
                {label}
              </button>
            ))}
          </div>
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

        <Card className="wl-settings-card wl-settings-card-danger">
          <h2 className="wl-settings-title">Reset</h2>
          <p className="wl-settings-desc">Permanently clear watch data and/or remove every title from your library.</p>
          <div className="wl-settings-actions">
            <Button variant="danger" onClick={() => setConfirmReset(true)}>
              <Trash2 size={15} aria-hidden="true" /> Reset data…
            </Button>
          </div>
        </Card>
      </div>

      <Modal isOpen={confirmReset} onClose={() => setConfirmReset(false)} title="Reset your data?">
        <p className="wl-confirm-message">
          This cannot be undone. Choose what to clear:
        </p>
        <ResetForm
          busy={resetBusy}
          onCancel={() => setConfirmReset(false)}
          onConfirm={async (opts) => {
            setResetBusy(true);
            try {
              await onReset(opts);
              setConfirmReset(false);
            } finally {
              setResetBusy(false);
            }
          }}
        />
      </Modal>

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

function ResetForm({ busy, onConfirm, onCancel }: {
  busy: boolean;
  onConfirm: (opts: { clearWatchData: boolean; deleteAllMovies: boolean }) => Promise<void>;
  onCancel: () => void;
}) {
  const [clearWatchData, setClearWatchData] = useState(true);
  const [deleteAllMovies, setDeleteAllMovies] = useState(false);
  return (
    <div className="wl-reset-form">
      <label className="wl-toggle-row">
        <input type="checkbox" checked={clearWatchData} onChange={(e) => setClearWatchData(e.target.checked)} />
        Clear watch log, watchlist, and recovery bin
      </label>
      <label className="wl-toggle-row">
        <input type="checkbox" checked={deleteAllMovies} onChange={(e) => setDeleteAllMovies(e.target.checked)} />
        Also delete every title from the library
      </label>
      <div className="wl-modal-actions">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button
          variant="danger"
          disabled={busy || (!clearWatchData && !deleteAllMovies)}
          onClick={() => void onConfirm({ clearWatchData, deleteAllMovies })}
        >
          {busy ? 'Resetting…' : 'Reset'}
        </Button>
      </div>
    </div>
  );
}
