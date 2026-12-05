import type { Application, Request, RequestHandler } from 'express';
import { createArchetypeDeckCodeRouter } from '../adminArchetypeDeckCodeRoutes.js';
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
  /** A likely deck code for any archetype name (cached, else HSGuru), for `/deck-code`. */
  resolveDeckCode: (nameEn: string) => Promise<string | null>;
  deckCodeWaitMs?: number;
};

/**
 * One archetype translation tool, two doors: the HearthPulse admin under
 * `/api/admin/archetype-translations` and archetype.manacost.app under
 * `/api/manacost/admin/archetype-translations`. Both share the table, the
 * cache invalidation, the deck-code lookup and the audit log; only
 * authentication differs.
 */
export function registerArchetypeTranslations(dependencies: RegisterArchetypeTranslationsDependencies): void {
  const { app, adminGuard, adminAuth, manacostSite, resolveDeckCode, deckCodeWaitMs, ...router } = dependencies;
  const site = createManacostSiteApiAuth({ ...manacostSite, setPrivateNoStore: router.setPrivateNoStore });
  const deckCodes = (adminGuardForDoor: RequestHandler) => createArchetypeDeckCodeRouter({
    adminGuard: adminGuardForDoor, setPrivateNoStore: router.setPrivateNoStore, resolveDeckCode, waitMs: deckCodeWaitMs,
  });
  app.use('/api', createAdminArchetypeTranslationRouter({ ...router, adminGuard, adminAuth }));
  app.use('/api', deckCodes(adminGuard));
  app.use('/api/manacost', createAdminArchetypeTranslationRouter({ ...router, adminGuard: site.guard, adminAuth: site.authenticate }));
  app.use('/api/manacost', deckCodes(site.guard));
}
