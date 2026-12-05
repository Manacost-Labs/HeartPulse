import type { Application, Request, RequestHandler } from 'express';
import {
  createAdminArchetypeTranslationRouter,
  type AdminArchetypeTranslationRouterDependencies,
} from '../adminArchetypeTranslationRoutes.js';
import { createManacostSiteApiAuth, type ManacostSiteApiDependencies } from '../modules/coverAdminSso/public.js';

type AdminUser = { id: string; name?: string };

type RegisterArchetypeTranslationsDependencies = Omit<AdminArchetypeTranslationRouterDependencies, 'adminGuard' | 'adminAuth'> & {
  app: Application;
  /** The HearthPulse admin («Переводы» in /admin): its own session cookie. */
  adminGuard: RequestHandler;
  adminAuth: (request: Request) => AdminUser | null;
  /** archetype.manacost.app: zone gateway key + zone session, see `createManacostSiteApiAuth`. */
  manacostSite: Omit<ManacostSiteApiDependencies<AdminUser>, 'setPrivateNoStore'>;
};

/**
 * One archetype translation tool, two doors: the HearthPulse admin under
 * `/api/admin/archetype-translations` and archetype.manacost.app under
 * `/api/manacost/admin/archetype-translations`. Both share the table, the
 * cache invalidation and the audit log; only authentication differs.
 */
export function registerArchetypeTranslations(dependencies: RegisterArchetypeTranslationsDependencies): void {
  const { app, adminGuard, adminAuth, manacostSite, ...router } = dependencies;
  app.use('/api', createAdminArchetypeTranslationRouter({ ...router, adminGuard, adminAuth }));
  const site = createManacostSiteApiAuth({ ...manacostSite, setPrivateNoStore: router.setPrivateNoStore });
  app.use('/api/manacost', createAdminArchetypeTranslationRouter({
    ...router, adminGuard: site.guard, adminAuth: site.authenticate,
  }));
}
