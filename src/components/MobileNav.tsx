import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  BookOpen,
  Clapperboard,
  Ellipsis,
  Home,
  ListVideo,
  Plus,
  Search,
  Settings,
  Sparkles,
  Tv,
  User,
  X,
} from 'lucide-react';
import type { Movie } from '../types/movie';
import type { WatchLogMap } from '../types/watchLog';
import { useNavigate, type Route } from '../lib/router';
import { UserMenuItems } from './Navbar';
import { MOTION, usePrefersReducedMotion } from './motion-primitives';

const TAB_ROUTES: { route: Route; label: string; icon: typeof Home }[] = [
  { route: 'home', label: 'Home', icon: Home },
  { route: 'movies', label: 'Movies', icon: Clapperboard },
];

const TAIL_ROUTES: { route: Route; label: string; icon: typeof Home }[] = [
  { route: 'series', label: 'Series', icon: Tv },
  { route: 'anime', label: 'Anime', icon: Sparkles },
];

const MORE_ROUTES: { route: Route; label: string; icon: typeof Home }[] = [
  { route: 'watchlist', label: 'Watchlist', icon: ListVideo },
  { route: 'logbook', label: 'Logbook', icon: BookOpen },
  { route: 'stats', label: 'Stats', icon: BarChart3 },
  { route: 'settings', label: 'Settings', icon: Settings },
];

interface MobileNavProps {
  route: Route;
  movies: Movie[];
  watchLog: WatchLogMap;
  watchlist: Record<string, string>;
  watchlistOnly?: Record<string, boolean>;
  deletedMovies: Movie[];
  onOpenPalette: () => void;
  onLogWatch: () => void;
}

function BottomSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  useEffect(() => {
    if (!open) return;
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="wl-sheet-root">
      <motion.div
        className="wl-sheet-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: MOTION.duration.fast }}
        onClick={onClose}
        aria-hidden="true"
      />
      <motion.div
        className="wl-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        initial={reduced ? { opacity: 0 } : { y: '100%' }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: '100%' }}
        transition={reduced ? { duration: MOTION.duration.fast } : { type: 'spring', ...MOTION.spring }}
        drag={reduced ? false : 'y'}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.6 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 90 || info.velocity.y > 500) onClose();
        }}
      >
        <div className="wl-sheet-handle" aria-hidden="true" />
        <div className="wl-sheet-head">
          <h2 className="wl-sheet-title">{title}</h2>
          <button type="button" className="wl-icon-btn" onClick={onClose} aria-label="Close">
            <X size={17} />
          </button>
        </div>
        <div className="wl-sheet-body">{children}</div>
      </motion.div>
    </div>
  );
}

export default function MobileNav({
  route,
  movies,
  watchLog,
  watchlist,
  watchlistOnly,
  deletedMovies,
  onOpenPalette,
  onLogWatch,
}: MobileNavProps) {
  const navigate = useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [topbarHidden, setTopbarHidden] = useState(false);
  const lastY = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setTopbarHidden(y > lastY.current && y > 80);
      lastY.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const moreActive = MORE_ROUTES.some((i) => i.route === route);

  const tabButton = ({ route: itemRoute, label, icon: Icon }: { route: Route; label: string; icon: typeof Home }) => (
    <button
      key={itemRoute}
      type="button"
      className={`wl-tab-item ${route === itemRoute ? 'wl-tab-item-active' : ''}`}
      aria-current={route === itemRoute ? 'page' : undefined}
      onClick={() => navigate(itemRoute)}
    >
      <Icon size={19} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );

  return (
    <>
      {/* Slim top bar — hides on scroll down, reappears on scroll up */}
      <header className={`wl-mobile-topbar ${topbarHidden ? 'wl-mobile-topbar-hidden' : ''}`}>
        <button type="button" className="wl-mobile-topbar-brand" onClick={() => navigate('home')} aria-label="Watchlog home">
          <Clapperboard size={19} aria-hidden="true" />
          <span>Watchlog</span>
        </button>
        <div className="wl-mobile-topbar-actions">
          <button type="button" className="wl-icon-btn" onClick={onOpenPalette} aria-label="Search">
            <Search size={17} />
          </button>
          <button
            type="button"
            className="wl-topnav-avatar"
            onClick={() => setMenuOpen(true)}
            aria-label="Account menu"
          >
            <User size={15} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Bottom tab bar */}
      <nav className="wl-tabbar" aria-label="Mobile navigation">
        {TAB_ROUTES.map(tabButton)}
        <button
          type="button"
          className="wl-tab-log"
          onClick={onLogWatch}
          aria-label="Log a watch"
        >
          <Plus size={24} aria-hidden="true" />
        </button>
        {TAIL_ROUTES.map(tabButton)}
        <button
          type="button"
          className={`wl-tab-item ${moreOpen || moreActive ? 'wl-tab-item-active' : ''}`}
          onClick={() => setMoreOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
        >
          <Ellipsis size={19} aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      {/* More sheet */}
      <BottomSheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Browse">
        <nav className="wl-sheet-nav" aria-label="More pages">
          {MORE_ROUTES.map(({ route: itemRoute, label, icon: Icon }) => (
            <button
              key={itemRoute}
              type="button"
              className={`wl-sheet-link ${route === itemRoute ? 'wl-sheet-link-active' : ''}`}
              aria-current={route === itemRoute ? 'page' : undefined}
              onClick={() => { setMoreOpen(false); navigate(itemRoute); }}
            >
              <Icon size={18} aria-hidden="true" /> {label}
            </button>
          ))}
        </nav>
      </BottomSheet>

      {/* Account sheet */}
      <BottomSheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Account">
        <UserMenuItems
          movies={movies}
          watchLog={watchLog}
          watchlist={watchlist}
          watchlistOnly={watchlistOnly}
          deletedMovies={deletedMovies}
          onNavigate={(r) => { setMenuOpen(false); navigate(r); }}
          onClose={() => setMenuOpen(false)}
        />
      </BottomSheet>
    </>
  );
}
