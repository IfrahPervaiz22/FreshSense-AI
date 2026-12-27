import type { NavPageId } from '../components/SidebarLayout';

export type PublicPageId = 'home' | 'about' | 'contact' | 'sign-in' | 'sign-up';

export type AppRoute =
  | { kind: 'public'; page: PublicPageId }
  | { kind: 'dashboard'; page: NavPageId }
  | { kind: 'not-found' };

const DASHBOARD_PAGES: readonly NavPageId[] = [
  'dashboard',
  'fridge',
  'recipes',
  'waste',
  'shopping',
  'calories',
  'assistant',
  'freshness',
  'planner',
  'savings',
];

const DASHBOARD_PAGE_SET: ReadonlySet<string> = new Set(DASHBOARD_PAGES);

function isDashboardPage(value: string): value is NavPageId {
  return DASHBOARD_PAGE_SET.has(value);
}

export function resolveAppRoute(pathname: string): AppRoute {
  const path = pathname.replace(/\/+$/, '') || '/';
  const publicPages: Record<string, PublicPageId> = {
    '/': 'home',
    '/about': 'about',
    '/contact': 'contact',
    '/sign-in': 'sign-in',
    '/signin': 'sign-in',
    '/signup': 'sign-up',
  };
  const publicPage = publicPages[path];
  if (publicPage) return { kind: 'public', page: publicPage };

  if (path === '/dashboard') return { kind: 'dashboard', page: 'dashboard' };

  if (path.startsWith('/dashboard/')) {
    const page = path.slice('/dashboard/'.length);
    return isDashboardPage(page) ? { kind: 'dashboard', page } : { kind: 'not-found' };
  }

  const legacyPage = path.slice(1);
  return isDashboardPage(legacyPage)
    ? { kind: 'dashboard', page: legacyPage }
    : { kind: 'not-found' };
}

export function dashboardPath(page: NavPageId): string {
  return page === 'dashboard' ? '/dashboard' : `/dashboard/${page}`;
}
