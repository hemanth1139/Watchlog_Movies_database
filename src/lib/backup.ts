import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';

function download(filename: string, content: string, type: string): boolean {
  try {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    try {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
    } finally {
      URL.revokeObjectURL(url);
    }
    return true;
  } catch (error) {
    console.error(`Download failed for ${filename}:`, error);
    return false;
  }
}

export function exportJsonBackup(movies: Movie[], watchLog: WatchLogMap, watchlist: Record<string, string>, deletedMovies: Movie[], watchlistOnly: Record<string, boolean> = {}) {
  const payload = {
    app: 'watchlog',
    version: 1,
    exportedAt: new Date().toISOString(),
    movies,
    watchLog,
    watchlist,
    watchlistOnly,
    deletedMovies,
  };
  download(`watchlog-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(payload, null, 2), 'application/json');
}

export function exportCsvMovies(movies: Movie[], watchLog: WatchLogMap) {
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const header = ['Title', 'Type', 'Year', 'Genres', 'Rating', 'Watched Date'];
  const rows = movies.map((m) => {
    const entry = watchLog[m.id];
    return [
      m.title,
      m.type,
      m.release_year ?? '',
      m.genres.join('; '),
      entry?.rating ?? '',
      entry?.watchedDate ?? '',
    ].map((v) => escape(String(v))).join(',');
  });
  download(`watchlog-export-${new Date().toISOString().slice(0, 10)}.csv`, [header.join(','), ...rows].join('\n'), 'text/csv');
}
