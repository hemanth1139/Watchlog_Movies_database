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
  Moon,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { useNavigate, type Route } from '../lib/router';
import { exportCsvMovies, exportJsonBackup } from '../lib/backup';
import { useTheme } from '../lib/theme';
import { MOTION, usePrefersReducedMotion } from './motion-primitives';

export interface NavItem {
  route: Route;
  label: string;
  icon: typeof Home;
}

export const NAV_ITEMS: NavItem[] = [
  { route: 'home', label: 'Home', icon: Home },
  { route: 'library', label: 'Library', icon: Film },
  { route: 'diary', label: 'Diary', icon: BookOpen },
  { route: 'stats', label: 'Stats', icon: BarChart3 },
];

export const CENTER_NAV_ITEMS = NAV_ITEMS;

export const ROUTE_TITLES: Record<Route, string> = {
  home: 'Home',
  library: 'Library',
  diary: 'Diary',
  stats: 'Stats',
  settings: 'Settings',
  wrapped: 'Recap',
};

export function routeTitle(route: Route): string {
  return ROUTE_TITLES[route];
}

/* ------------------------------ User menu ---------------------------------- */

interface UserMenuItemsProps {
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  watchlistOnly?: Record<string, boolean>;
  deletedMovies: Movie[];
  onNavigate: (route: Route) => void;
  onClose: () => void;
}

export function UserMenuItems({ movies, watchLog, watchlist, watchlistOnly = {}, deletedMovies, onNavigate, onClose }: UserMenuItemsProps) {
  const [theme, , toggleTheme] = useTheme();
  const go = (route: Route) => {
    onNavigate(route);
    onClose();
  };

  return (
    <div className="wl-usermenu">
      <p className="wl-usermenu-label">Appearance</p>
      <button type="button" className="wl-usermenu-item" onClick={toggleTheme}>
        {theme === 'gallery' ? <Moon size={15} aria-hidden="true" /> : <Sun size={15} aria-hidden="true" />}
        {theme === 'gallery' ? 'Switch to Matinee (Dark)' : 'Switch to Gallery (Light)'}
      </button>

      <p className="wl-usermenu-label">Account</p>
      <button type="button" className="wl-usermenu-item" onClick={() => go('settings')}>
        <Settings size={15} aria-hidden="true" /> Settings
      </button>

      <p className="wl-usermenu-label">Recap</p>
      <button type="button" className="wl-usermenu-item" onClick={() => go('wrapped')}>
        <Sparkles size={15} aria-hidden="true" /> Year in Review
      </button>

      <p className="wl-usermenu-label">Data</p>
      <button
        type="button"
        className="wl-usermenu-item"
        onClick={() => { exportJsonBackup(movies, watchLog, watchlist, deletedMovies, watchlistOnly); onClose(); }}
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
  watchlistOnly?: Record<string, boolean>;
  deletedMovies: Movie[];
  onOpenPalette: () => void;
  onLogWatch: () => void;
}

export default function Navbar({ route, movies, watchLog, watchlist, watchlistOnly, deletedMovies, onOpenPalette, onLogWatch }: NavbarProps) {
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();
  const [theme, , toggleTheme] = useTheme();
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
          <button
            type="button"
            className="wl-icon-btn"
            onClick={toggleTheme}
            aria-label={theme === 'gallery' ? 'Switch to dark theme' : 'Switch to light theme'}
            title={theme === 'gallery' ? 'Switch to Matinee (dark)' : 'Switch to Gallery (light)'}
          >
            {theme === 'gallery' ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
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
                  watchlistOnly={watchlistOnly}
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
