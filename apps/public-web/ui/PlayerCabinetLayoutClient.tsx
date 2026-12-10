'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { PublicPageShell } from '@/src/app/shell/PublicPageShell';
import { loginUrlReturningTo } from '@/src/modules/identity/public';
import { CabinetLayout, cabinetSectionOfPath, fetchCabinetModes, type CabinetState } from '@/src/modules/playerStats/public';
import { useLocationSearch } from '@/src/shared/navigation/locationSearch';
import { navigate } from './navigation';
import { usePublicAccess } from './usePublicAccess';

/**
 * The shell of every `/me/` page, kept mounted by `app/me/layout.tsx` while the
 * player moves between them. It decides the section's state from the session
 * and the mode counts; the page below renders only once they are known.
 */
export function PlayerCabinetLayoutClient({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const search = useLocationSearch();
  const access = usePublicAccess();
  const [attempt, setAttempt] = useState(0);
  // The answer belongs to the account it was fetched for: after a sign-out or an
  // account switch the shell shows nothing of the previous one (bfcache rule).
  const [loaded, setLoaded] = useState<{ userId: string; state: CabinetState } | null>(null);
  const userId = access.user ? access.user.id ?? access.user.name : null;
  const checking = access.checking || access.provisional;
  useEffect(() => {
    if (checking || !userId) return undefined;
    const controller = new AbortController();
    fetchCabinetModes(controller.signal).then(state => setLoaded({ userId, state })).catch(() => {});
    return () => controller.abort();
  }, [checking, userId, attempt]);

  const state: CabinetState = checking ? { status: 'checking' } : !userId ? { status: 'signed-out' }
    : loaded?.userId === userId ? loaded.state : { status: 'checking' };
  const retry = () => {
    setLoaded(null);
    setAttempt(value => value + 1);
  };
  return <PublicPageShell activeTab="home" pathname={pathname} account access={access} navigate={navigate}>
    <CabinetLayout current={cabinetSectionOfPath(pathname)} accountName={access.user?.name ?? null} state={state}
      loginHref={loginUrlReturningTo(`${pathname}${search ?? ''}`)} onRetry={retry}>
      {children}
    </CabinetLayout>
  </PublicPageShell>;
}
