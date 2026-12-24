import { useCallback, useEffect, useState } from 'react';

export type Route =
  | 'home' | 'library' | 'diary' | 'stats' | 'settings' | 'wrapped';

const ROUTE_PATHS: Record<Route, string> = {
  home: '/',
  library: '/library',
  diary: '/diary',
  stats: '/stats',
  settings: '/settings',
  wrapped: '/wrapped',
};

const PATH_ROUTES = new Map<string, Route>([
  ['/', 'home'],
  ['/library', 'library'],
  ['/movies', 'library'],
  ['/series', 'library'],
  ['/anime', 'library'],
  ['/watchlist', 'library'],
  ['/diary', 'diary'],
  ['/logbook', 'diary'],
  ['/stats', 'stats'],
  ['/settings', 'settings'],
  ['/wrapped', 'wrapped'],
]);

export function routeToPath(route: Route): string {
  return ROUTE_PATHS[route];
}

export function pathToRoute(pathname: string): Route {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/wrapped' || normalized.startsWith('/wrapped/')) return 'wrapped';
  return PATH_ROUTES.get(normalized) ?? 'home';
}

export function navigate(path: string): void {
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === path) return;
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function subscribeToPathChanges(listener: () => void): () => void {
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
}

/** Current pathname, updated on back/forward navigation and navigate() calls. */
export function usePathname(): string {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  useEffect(() => subscribeToPathChanges(() => setPathname(window.location.pathname)), []);
  return pathname;
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => pathToRoute(window.location.pathname));
  useEffect(() => subscribeToPathChanges(() => {
    setRoute(pathToRoute(window.location.pathname));
    window.scrollTo({ top: 0 });
  }), []);
  return route;
}

export function useNavigate(): (route: Route) => void {
  return useCallback((route: Route) => navigate(routeToPath(route)), []);
}
