import { useCallback, useEffect, useState } from 'react';

export type Route =
  | 'home' | 'movies' | 'series' | 'anime'
  | 'watchlist' | 'logbook' | 'stats' | 'settings' | 'wrapped';

const ROUTE_PATHS: Record<Route, string> = {
  home: '/',
  movies: '/movies',
  series: '/series',
  anime: '/anime',
  watchlist: '/watchlist',
  logbook: '/logbook',
  stats: '/stats',
  settings: '/settings',
  wrapped: '/wrapped',
};

const PATH_ROUTES = new Map(Object.entries(ROUTE_PATHS).map(([route, path]) => [path, route as Route]));

export function routeToPath(route: Route): string {
  return ROUTE_PATHS[route];
}

export function pathToRoute(pathname: string): Route {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/wrapped' || normalized.startsWith('/wrapped/')) return 'wrapped';
  return PATH_ROUTES.get(normalized) ?? 'home';
}

export function navigate(path: string): void {
  if (window.location.pathname === path) return;
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => pathToRoute(window.location.pathname));
  useEffect(() => {
    const onChange = () => {
      setRoute(pathToRoute(window.location.pathname));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', onChange);
    return () => window.removeEventListener('popstate', onChange);
  }, []);
  return route;
}

export function useNavigate(): (route: Route) => void {
  return useCallback((route: Route) => navigate(routeToPath(route)), []);
}
