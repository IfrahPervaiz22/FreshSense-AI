import { useCallback, useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { SidebarLayout, type NavPageId } from './components/SidebarLayout';
import type { UserProfile } from './shared/types';
import { ApiError, api } from './lib/api';
import { notifyError, notifySuccess } from './lib/notifications';
import { dashboardPath, resolveAppRoute, type AppRoute } from './lib/appRoutes';
import { SignInPage, SignUpPage } from './pages/AuthPages';
import { AssistantPage } from './pages/AssistantPage';
import { AboutPage } from './pages/AboutPage';
import { CalorieEstimatorPage } from './pages/CalorieEstimatorPage';
import { ContactPage } from './pages/ContactPage';
import { DashboardPage } from './pages/DashboardPage';
import { FreshnessPage } from './pages/FreshnessPage';
import { HomePage } from './pages/HomePage';
import { MealPlannerPage } from './pages/MealPlannerPage';
import { NotFoundPage } from './pages/PublicStatusPages';
import { RecipesPage } from './pages/RecipesPage';
import { SavingsPage } from './pages/SavingsPage';
import { ShoppingPlannerPage } from './pages/ShoppingPlannerPage';
import { SmartFridgePage } from './pages/SmartFridgePage';
import { WastePredictionPage } from './pages/WastePredictionPage';

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error';

function safeDashboardDestination(value: string | null): string {
  if (!value) return '/dashboard';
  try {
    const destination = new URL(value, window.location.origin);
    if (destination.origin !== window.location.origin) return '/dashboard';
    if (resolveAppRoute(destination.pathname).kind !== 'dashboard') return '/dashboard';
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return '/dashboard';
  }
}

function AuthCheckStatus({
  error,
  onRetry,
}: {
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <main className="grid min-h-screen place-items-center bg-[#F6F8F6] px-5">
      <section className="w-full max-w-md rounded-3xl border border-[#E3EAE4] bg-white p-8 text-center shadow-sm">
        {error ? (
          <>
            <h1 className="font-display text-2xl font-bold text-[#18241D]">
              Could not verify your session
            </h1>
            <p className="mt-3 text-sm leading-6 text-[#617267]">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-6 rounded-xl bg-[#3D6B53] px-5 py-3 text-sm font-semibold text-white hover:bg-[#2F5642]"
            >
              Try again
            </button>
          </>
        ) : (
          <p role="status" className="text-sm font-medium text-[#52685A]">
            Verifying your session…
          </p>
        )}
      </section>
    </main>
  );
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    resolveAppRoute(window.location.pathname),
  );
  const activePage: NavPageId = route.kind === 'dashboard' ? route.page : 'dashboard';
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [authUser, setAuthUser] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [expiringCount, setExpiringCount] = useState<number>(0);

  const checkAuth = useCallback(async () => {
    setAuthStatus('loading');
    setAuthError(null);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const result = await api.getCurrentUser();
        setAuthUser(result.user);
        setAuthStatus('authenticated');
        return;
      } catch (error) {
        if (attempt === 0 && error instanceof ApiError && error.status === 0) {
          await new Promise((resolve) => window.setTimeout(resolve, 250));
          continue;
        }
        setAuthUser(null);
        if (error instanceof ApiError && error.status === 401) {
          setAuthStatus('unauthenticated');
          return;
        }
        setAuthError(error instanceof Error ? error.message : 'Please try again.');
        setAuthStatus('error');
        return;
      }
    }
  }, []);

  const refreshCounts = useCallback(async () => {
    try {
      const summary = await api.getDashboard();
      setExpiringCount(summary.expiring_soon_count);
    } catch {
      // Quietly keep previous badge count if background refresh fails
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    const handlePopState = () => setRoute(resolveAppRoute(window.location.pathname));
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    const handleAuthRequired = () => {
      const returnTo = `${window.location.pathname}${window.location.search}`;
      const signInPath = `/signin?returnTo=${encodeURIComponent(returnTo)}`;
      window.history.replaceState({}, '', signInPath);
      setAuthUser(null);
      setAuthStatus('unauthenticated');
      setRoute({ kind: 'public', page: 'sign-in' });
    };
    window.addEventListener('freshsense:auth-required', handleAuthRequired);
    return () => window.removeEventListener('freshsense:auth-required', handleAuthRequired);
  }, []);

  useEffect(() => {
    if (authStatus === 'unauthenticated' && route.kind === 'dashboard') {
      const returnTo = `${window.location.pathname}${window.location.search}`;
      const signInPath = `/signin?returnTo=${encodeURIComponent(returnTo)}`;
      window.history.replaceState({}, '', signInPath);
      setRoute({ kind: 'public', page: 'sign-in' });
    } else if (
      authStatus === 'authenticated' &&
      route.kind === 'public' &&
      (route.page === 'sign-in' || route.page === 'sign-up')
    ) {
      const destination = safeDashboardDestination(
        new URLSearchParams(window.location.search).get('returnTo')
      );
      window.history.replaceState({}, '', destination);
      setRoute(resolveAppRoute(destination));
    }
  }, [authStatus, route]);

  const handleNavigate = (page: NavPageId) => {
    if (route.kind !== 'dashboard' || route.page !== page) {
      window.history.pushState({}, '', dashboardPath(page));
    }
    setRoute({ kind: 'dashboard', page });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAuthenticated = (user: UserProfile) => {
    setAuthUser(user);
    setAuthStatus('authenticated');
    const destination = safeDashboardDestination(
      new URLSearchParams(window.location.search).get('returnTo')
    );
    window.history.replaceState({}, '', destination);
    setRoute(resolveAppRoute(destination));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = async () => {
    try {
      await api.logout();
      setAuthUser(null);
      setAuthStatus('unauthenticated');
      window.history.replaceState({}, '', '/signin');
      setRoute({ kind: 'public', page: 'sign-in' });
      notifySuccess('You have been signed out.', 'auth-logout');
    } catch (error) {
      notifyError(error instanceof Error ? error : new Error('Could not sign you out.'));
    }
  };

  useEffect(() => {
    if (route.kind === 'dashboard' && authStatus === 'authenticated') refreshCounts();
  }, [authStatus, refreshCounts, route.kind]);

  const toaster = (
    <Toaster
      position="top-right"
      duration={4000}
      theme="light"
      toastOptions={{
        duration: 4000,
        style: {
          background: '#F4F7F4',
          border: '1px solid #D8E3DA',
          color: '#18241D',
        },
      }}
    />
  );

  if (route.kind === 'public') {
    const publicPage = {
      home: <HomePage />,
      about: <AboutPage />,
      contact: <ContactPage />,
      'sign-in': <SignInPage onAuthenticated={handleAuthenticated} />,
      'sign-up': <SignUpPage onAuthenticated={handleAuthenticated} />,
    }[route.page];

    return (
      <>
        {toaster}
        {publicPage}
      </>
    );
  }

  if (route.kind === 'not-found') {
    return (
      <>
        {toaster}
        <NotFoundPage />
      </>
    );
  }

  if (authStatus !== 'authenticated' || !authUser) {
    return (
      <>
        {toaster}
        <AuthCheckStatus
          error={authStatus === 'error' ? authError : null}
          onRetry={() => void checkAuth()}
        />
      </>
    );
  }

  return (
    <>
      {toaster}
      <SidebarLayout
        activePage={activePage}
        onNavigate={handleNavigate}
        expiringCount={expiringCount}
        user={authUser}
        onLogout={handleLogout}
      >
        {activePage === 'dashboard' && (
          <DashboardPage onNavigate={handleNavigate} onInventoryChanged={refreshCounts} />
        )}
        {activePage === 'fridge' && <SmartFridgePage onInventoryChanged={refreshCounts} />}
        {activePage === 'recipes' && <RecipesPage />}
        {activePage === 'waste' && <WastePredictionPage onInventoryChanged={refreshCounts} />}
        {activePage === 'shopping' && <ShoppingPlannerPage onInventoryChanged={refreshCounts} />}
        {activePage === 'calories' && <CalorieEstimatorPage />}
        {activePage === 'assistant' && <AssistantPage onInventoryChanged={refreshCounts} />}
        {activePage === 'freshness' && <FreshnessPage />}
        {activePage === 'planner' && <MealPlannerPage />}
        {activePage === 'savings' && <SavingsPage />}
      </SidebarLayout>
    </>
  );
}
