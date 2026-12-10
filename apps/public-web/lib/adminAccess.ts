import 'server-only';
import { currentViewer, fetchAsViewer } from './viewerSession';

/** Checks the existing Express session without serializing user data into HTML. */
export async function canOpenAdminPage(requiredAccess: 'contest' | 'workspace' = 'contest'): Promise<boolean> {
  const response = await fetchAsViewer('/api/auth/me', await currentViewer());
  if (!response) return false;
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Admin session check unavailable');
  }
  const payload: unknown = await response.json();
  if (!payload || typeof payload !== 'object') throw new Error('Invalid admin session response');
  const access = payload as { user?: unknown; adminAllowed?: unknown; contestAdminAllowed?: unknown };
  return Boolean(access.user && typeof access.user === 'object'
    && (access.adminAllowed === true
      || (requiredAccess === 'contest' && access.contestAdminAllowed === true)));
}
