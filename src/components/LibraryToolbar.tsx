import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow,
  Check,
  ChevronDown,
  List,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';

/* ------------------------------ Page header -------------------------------- */

export function PageHeader({ title, count, stats }: { title: string; count?: number; stats?: string }) {
  return (
    <div className="wl-page-heading">
      <h1 className="wl-page-title">
        {title}
        {count !== undefined && <span className="wl-page-count">{count}</span>}
      </h1>
      {stats && <p className="wl-page-stats">{stats}</p>}
    </div>
  );
}

/* ------------------------------ Filter model ------------------------------- */

export type SortMode = 'recent' | 'added' | 'az' | 'year-desc' | 'year-asc' | 'rating' | 'runtime';
export type StatusFilter = 'all' | 'watched' | 'unwatched';
export type ViewMode = 'grid' | 'list';

export interface ListFilters {
  status: StatusFilter;
  rating: number; // 0 = any
  yearFrom: string;
  yearTo: string;
  franchise: string; // '' = all
}

export const EMPTY_FILTERS: ListFilters = { status: 'all', rating: 0, yearFrom: '', yearTo: '', franchise: '' };

export const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: 'recent', label: 'Recently watched' },
  { value: 'added', label: 'Recently added' },
  { value: 'az', label: 'Title A–Z' },
  { value: 'year-desc', label: 'Year new–old' },
  { value: 'year-asc', label: 'Year old–new' },
  { value: 'rating', label: 'Rating high–low' },
  { value: 'runtime', label: 'Runtime' },
];

export function filtersActive(f: ListFilters): boolean {
  return f.status !== 'all' || f.rating > 0 || Boolean(f.yearFrom) || Boolean(f.yearTo) || Boolean(f.franchise);
}

/* ------------------------------- Popover ---------------------------------- */

function Popover({
  open,
  onClose,
  label,
  children,
  className = '',
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div ref={ref} className={`wl-pop ${className}`} role="dialog" aria-label={label}>
      {children}
    </div>
  );
}

/* ------------------------------- Toolbar ---------------------------------- */

interface LibraryToolbarProps {
  query: string;
  onQueryCommit: (q: string) => void;
  sort: SortMode;
  onSortChange: (s: SortMode) => void;
  view: ViewMode;
  onViewChange: (v: ViewMode) => void;
  filters: ListFilters;
  onFiltersChange: (patch: Partial<ListFilters>) => void;
  franchises: string[];
}

export function LibraryToolbar({
  query,
  onQueryCommit,
  sort,
  onSortChange,
  view,
  onViewChange,
  filters,
  onFiltersChange,
  franchises,
}: LibraryToolbarProps) {
  const [input, setInput] = useState(query);
  const [sortOpen, setSortOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState<ListFilters>(filters);
  const searchRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<number | null>(null);
  const onQueryCommitRef = useRef(onQueryCommit);

  useEffect(() => {
    onQueryCommitRef.current = onQueryCommit;
  });

  // Debounce search commits (200ms).
  useEffect(() => {
    setInput(query);
  }, [query]);
  useEffect(() => () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  const commit = (value: string) => {
    setInput(value);
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      onQueryCommitRef.current(value);
    }, 200);
  };

  // "/" focuses search on desktop.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const sortLabel = SORT_OPTIONS.find((o) => o.value === sort)?.label ?? 'Sort';
  const activeCount = (filtersActive(filters) ? 1 : 0);

  const openFilters = () => { setDraft(filters); setFiltersOpen(true); };
  const applyFilters = () => { onFiltersChange(draft); setFiltersOpen(false); };

  return (
    <div className="wl-toolbar wl-toolbar-v2">
      <label className="wl-search-box wl-toolbar-search">
        <Search size={15} aria-hidden="true" />
        <input
          ref={searchRef}
          type="text"
          value={input}
          onChange={(e) => commit(e.target.value)}
          placeholder="Search titles…"
          aria-label="Search titles"
          enterKeyHint="search"
        />
        {input && (
          <button type="button" className="wl-icon-btn wl-icon-btn-sm" onClick={() => commit('')} aria-label="Clear search">
            <X size={13} />
          </button>
        )}
        <kbd className="wl-search-kbd" aria-hidden="true">/</kbd>
      </label>

      <div className="wl-toolbar-controls">
        {/* Sort dropdown */}
        <div className="wl-pop-anchor">
          <button
            type="button"
            className="wl-tool-btn"
            aria-haspopup="menu"
            aria-expanded={sortOpen}
            onClick={() => setSortOpen((o) => !o)}
          >
            <ArrowDownWideNarrow size={15} aria-hidden="true" />
            <span className="wl-tool-btn-label">{sortLabel}</span>
            <ChevronDown size={14} aria-hidden="true" className={sortOpen ? 'wl-tool-chevron-open' : ''} />
          </button>
          <Popover open={sortOpen} onClose={() => setSortOpen(false)} label="Sort titles" className="wl-pop-menu">
            <div role="menu" aria-label="Sort titles">
              {SORT_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={sort === o.value}
                  className={`wl-pop-item ${sort === o.value ? 'wl-pop-item-active' : ''}`}
                  onClick={() => { onSortChange(o.value); setSortOpen(false); }}
                >
                  <span className="wl-pop-check">{sort === o.value && <Check size={14} />}</span>
                  {o.label}
                </button>
              ))}
            </div>
          </Popover>
        </div>

        {/* Filters */}
        <div className="wl-pop-anchor">
          <button
            type="button"
            className="wl-tool-btn"
            aria-haspopup="dialog"
            aria-expanded={filtersOpen}
            onClick={() => (filtersOpen ? setFiltersOpen(false) : openFilters())}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span className="wl-tool-btn-label">Filters</span>
            {activeCount > 0 && <span className="wl-tool-dot" aria-label="Filters active" />}
          </button>
          <Popover open={filtersOpen} onClose={() => setFiltersOpen(false)} label="Filters" className="wl-pop-filters">
            <div className="wl-filters-panel">
              <div className="wl-filters-group">
                <span className="wl-field-label">Status</span>
                <div className="wl-segmented wl-segmented-wide" role="radiogroup" aria-label="Status">
                  {(['all', 'watched', 'unwatched'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={draft.status === s}
                      className={draft.status === s ? 'wl-segmented-active' : ''}
                      onClick={() => setDraft((d) => ({ ...d, status: s }))}
                    >
                      {s === 'all' ? 'All' : s === 'watched' ? 'Watched' : 'Not watched'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="wl-filters-group">
                <span className="wl-field-label">My rating</span>
                <div className="wl-segmented wl-segmented-wide" role="radiogroup" aria-label="Minimum rating">
                  {[0, 1, 2, 3, 4, 5].map((r) => (
                    <button
                      key={r}
                      type="button"
                      role="radio"
                      aria-checked={draft.rating === r}
                      className={draft.rating === r ? 'wl-segmented-active' : ''}
                      onClick={() => setDraft((d) => ({ ...d, rating: r }))}
                    >
                      {r === 0 ? 'Any' : `${r}★`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="wl-filters-group">
                <span className="wl-field-label">Release year</span>
                <div className="wl-filters-years">
                  <input
                    type="number"
                    className="wl-input"
                    placeholder="From"
                    aria-label="Release year from"
                    min={1900}
                    max={2100}
                    value={draft.yearFrom}
                    onChange={(e) => setDraft((d) => ({ ...d, yearFrom: e.target.value }))}
                  />
                  <span aria-hidden="true">–</span>
                  <input
                    type="number"
                    className="wl-input"
                    placeholder="To"
                    aria-label="Release year to"
                    min={1900}
                    max={2100}
                    value={draft.yearTo}
                    onChange={(e) => setDraft((d) => ({ ...d, yearTo: e.target.value }))}
                  />
                </div>
              </div>
              {franchises.length > 0 && (
                <div className="wl-filters-group">
                  <label className="wl-field-label" htmlFor="wl-filter-franchise">Franchise / universe</label>
                  <select
                    id="wl-filter-franchise"
                    className="wl-select"
                    value={draft.franchise}
                    onChange={(e) => setDraft((d) => ({ ...d, franchise: e.target.value }))}
                  >
                    <option value="">All franchises</option>
                    {franchises.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
              )}
              <div className="wl-filters-actions">
                <button type="button" className="wl-link-btn" onClick={() => { setDraft(EMPTY_FILTERS); onFiltersChange(EMPTY_FILTERS); }}>Reset</button>
                <button type="button" className="wl-btn wl-btn-primary wl-btn-sm" onClick={applyFilters}>Apply</button>
              </div>
            </div>
          </Popover>
        </div>

        <span className="wl-toolbar-spacer" />

        {/* View toggle */}
        <div className="wl-segmented" role="radiogroup" aria-label="View mode">
          <button
            type="button"
            role="radio"
            aria-checked={view === 'grid'}
            aria-label="Grid view"
            className={view === 'grid' ? 'wl-segmented-active' : ''}
            onClick={() => onViewChange('grid')}
          >
            <LayoutGrid size={15} />
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={view === 'list'}
            aria-label="List view"
            className={view === 'list' ? 'wl-segmented-active' : ''}
            onClick={() => onViewChange('list')}
          >
            <List size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------- Active filter pills ----------------------------- */

interface ActiveFiltersProps {
  shown: number;
  total: number;
  query: string;
  genres: string[];
  filters: ListFilters;
  onRemoveQuery: () => void;
  onRemoveGenre: (g: string) => void;
  onPatchFilter: (patch: Partial<ListFilters>) => void;
  onClearAll: () => void;
}

export function ActiveFiltersBar({
  shown,
  total,
  query,
  genres,
  filters,
  onRemoveQuery,
  onRemoveGenre,
  onPatchFilter,
  onClearAll,
}: ActiveFiltersProps) {
  const pills = useMemo(() => {
    const out: { key: string; label: string; onRemove: () => void }[] = [];
    if (query.trim()) out.push({ key: 'q', label: `“${query.trim()}”`, onRemove: onRemoveQuery });
    for (const g of genres) out.push({ key: `g:${g}`, label: g, onRemove: () => onRemoveGenre(g) });
    if (filters.status !== 'all') out.push({ key: 'status', label: filters.status === 'watched' ? 'Watched' : 'Not watched', onRemove: () => onPatchFilter({ status: 'all' }) });
    if (filters.rating > 0) out.push({ key: 'rating', label: `${filters.rating}★+`, onRemove: () => onPatchFilter({ rating: 0 }) });
    if (filters.yearFrom || filters.yearTo) {
      out.push({
        key: 'year',
        label: `${filters.yearFrom || '…'}–${filters.yearTo || '…'}`,
        onRemove: () => onPatchFilter({ yearFrom: '', yearTo: '' }),
      });
    }
    if (filters.franchise) {
      out.push({ key: 'franchise', label: filters.franchise, onRemove: () => onPatchFilter({ franchise: '' }) });
    }
    return out;
  }, [query, genres, filters, onRemoveQuery, onRemoveGenre, onPatchFilter]);

  if (!pills.length) return null;

  return (
    <div className="wl-active-filters">
      <span className="wl-active-filters-count">Showing {shown} of {total}</span>
      <div className="wl-active-filters-pills">
        {pills.map((p) => (
          <button key={p.key} type="button" className="wl-filter-pill" onClick={p.onRemove} aria-label={`Remove filter ${p.label}`}>
            {p.label} <X size={11} aria-hidden="true" />
          </button>
        ))}
      </div>
      <button type="button" className="wl-link-btn wl-active-filters-clear" onClick={onClearAll}>Clear all</button>
    </div>
  );
}
