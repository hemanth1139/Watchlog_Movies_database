import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  BookOpen,
  Clapperboard,
  FileJson,
  FileSpreadsheet,
  Film,
  Home,
  ListVideo,
  Palette,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Tv,
  User,
} from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { useNavigate, type Route } from '../lib/router';
import { exportCsvMovies, exportJsonBackup } from '../lib/backup';
import { getTheme, setTheme, THEMES, type ThemeName } from '../lib/theme';
import { MOTION, usePrefersReducedMotion } from './motion-primitives';

export interface NavItem {
  route: Route;
  label: string;
  icon: typeof Home;
}

export const NAV_ITEMS: NavItem[] = [
  { route: 'home', label: 'Home', icon: Home },
  { route: 'movies', label: 'Movies', icon: Film },
  { route: 'series', label: 'Series', icon: Tv },
  { route: 'anime', label: 'Anime', icon: Sparkles },
  { route: 'watchlist', label: 'Watchlist', icon: ListVideo },
  { route: 'logbook', label: 'Logbook', icon: BookOpen },
  { route: 'stats', label: 'Stats', icon: BarChart3 },
  { route: 'settings', label: 'Settings', icon: Settings },
];

export const CENTER_NAV_ITEMS = NAV_ITEMS.filter((i) => i.route !== 'settings');

export const ROUTE_TITLES: Record<Route, string> = {
  home: 'Watch Diary',
  movies: 'Movies',
  series: 'Series',
  anime: 'Anime',
  watchlist: 'Watchlist',
  logbook: 'Logbook',
  stats: 'Stats',
  settings: 'Settings',
  'year-in-review': 'Year in Review',
};

export function routeTitle(route: Route): string {
  return ROUTE_TITLES[route];
}

/* ------------------------------ User menu ---------------------------------- */

interface UserMenuItemsProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  deletedMovies: Movie[];
  onNavigate: (route: Route) => void;
  onClose: () => void;
}

export function UserMenuItems({ movies, watchLog, watchlist, deletedMovies, onNavigate, onClose }: UserMenuItemsProps) {
  const [theme, setThemeState] = useState<ThemeName>(getTheme);

  const go = (route: Route) => {
    onNavigate(route);
    onClose();
  };

  return (
    <div className="wl-usermenu">
      <p className="wl-usermenu-label">Account</p>
      <button type="button" className="wl-usermenu-item" onClick={() => go('settings')}>
        <Settings size={15} aria-hidden="true" /> Settings
      </button>

      <p className="wl-usermenu-label"><Palette size={12} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> Theme</p>
      <div className="wl-usermenu-themes" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={theme === t.value}
            className={`wl-chip ${theme === t.value ? 'wl-chip-active' : ''}`}
            onClick={() => { setTheme(t.value); setThemeState(t.value); }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <p className="wl-usermenu-label">Data</p>
      <button
        type="button"
        className="wl-usermenu-item"
        onClick={() => { exportJsonBackup(movies, watchLog, watchlist, deletedMovies); onClose(); }}
      >
        <FileJson size={15} aria-hidden="true" /> Export JSON backup
      </button>
      <button
        type="button"
        className="wl-usermenu-item"
        onClick={() => { exportCsvMovies(movies, watchLog); onClose(); }}
      >
        <FileSpreadsheet size={15} aria-hidden="true" /> Export CSV
      </button>
      <button type="button" className="wl-usermenu-item" onClick={() => go('settings')}>
        <Trash2 size={15} aria-hidden="true" /> Recently Deleted
        {deletedMovies.length > 0 && <span className="wl-chip-count">{deletedMovies.length}</span>}
      </button>
    </div>
  );
}

/* ------------------------------ Desktop nav -------------------------------- */

interface NavbarProps {
  route: Route;
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  deletedMovies: Movie[];
  onOpenPalette: () => void;
  onLogWatch: () => void;
}

export default function Navbar({ route, movies, watchLog, watchlist, deletedMovies, onOpenPalette, onLogWatch }: NavbarProps) {
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  return (
    <nav className={`wl-topnav ${scrolled ? 'wl-topnav-scrolled' : ''}`} aria-label="Primary">
      <div className="wl-topnav-inner">
        <button type="button" className="wl-topnav-brand" onClick={() => navigate('home')} aria-label="Watchlog home">
          <Clapperboard size={20} aria-hidden="true" />
          <span className="wl-topnav-brand-text">Watchlog</span>
        </button>

        <div className="wl-topnav-links" role="navigation" aria-label="Pages">
          {CENTER_NAV_ITEMS.map(({ route: itemRoute, label, icon: Icon }) => {
            const active = route === itemRoute;
            return (
              <button
                key={itemRoute}
                type="button"
                className={`wl-topnav-link ${active ? 'wl-topnav-link-active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate(itemRoute)}
                title={label}
              >
                {active && (
                  <motion.span
                    className="wl-topnav-pill"
                    layoutId="wl-topnav-pill"
                    transition={reduced ? { duration: 0 } : { type: 'spring', ...MOTION.spring }}
                    aria-hidden="true"
                  />
                )}
                <Icon size={16} aria-hidden="true" className="wl-topnav-link-icon" />
                <span className="wl-topnav-link-label">{label}</span>
              </button>
            );
          })}
        </div>

        <div className="wl-topnav-right">
          <button type="button" className="wl-topnav-search" onClick={onOpenPalette} aria-label="Search (Ctrl+K)">
            <Search size={14} aria-hidden="true" />
            <span className="wl-topnav-search-text">Search…</span>
            <kbd className="wl-kbd" aria-hidden="true">Ctrl K</kbd>
          </button>
          <button type="button" className="wl-btn wl-btn-primary wl-btn-sm wl-topnav-log" onClick={onLogWatch}>
            <Plus size={15} aria-hidden="true" />
            <span className="wl-topnav-log-text">Log a watch</span>
          </button>
          <div className="wl-topnav-avatar-wrap" ref={menuRef}>
            <button
              type="button"
              className={`wl-topnav-avatar ${menuOpen ? 'wl-topnav-avatar-open' : ''}`}
              onClick={() => setMenuOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Account menu"
            >
              <User size={16} aria-hidden="true" />
            </button>
            {menuOpen && (
              <motion.div
                className="wl-topnav-menu"
                role="menu"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: MOTION.duration.fast, ease: MOTION.ease }}
              >
                <UserMenuItems
                  movies={movies}
                  watchLog={watchLog}
                  watchlist={watchlist}
                  deletedMovies={deletedMovies}
                  onNavigate={(r) => navigate(r)}
                  onClose={() => setMenuOpen(false)}
                />
              </motion.div>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}
