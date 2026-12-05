import { Router, type RequestHandler, type Response } from 'express';

// hs-data-api accepts archetype names up to 120 characters.
const MAX_NAME_LENGTH = 120;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const PENDING = Symbol('pending');

export type ArchetypeDeckCodeRouterDependencies = {
  adminGuard: RequestHandler;
  setPrivateNoStore: (response: Response) => void;
  /** A likely deck code for an archetype name: cached first, else looked up upstream and remembered. */
  resolveDeckCode: (nameEn: string) => Promise<string | null>;
  /** How long one request waits; a slower lookup keeps running and its result is cached for the next one. */
  waitMs?: number;
};

function archetypeName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name || name.length > MAX_NAME_LENGTH || CONTROL_CHARACTERS.test(name) || !/[a-z]/i.test(name)) return null;
  return name;
}

/**
 * `GET /admin/archetype-translations/deck-code?name=` — the translation
 * workspace asks for one archetype at a time (the one being translated), so
 * the coverage check itself never waits on per-name upstream lookups.
 * `{ deckCode: null, pending: true }` means the lookup is still running.
 */
export function createArchetypeDeckCodeRouter(dependencies: ArchetypeDeckCodeRouterDependencies): Router {
  const router = Router();
  const waitMs = dependencies.waitMs ?? 20_000;
  router.get('/admin/archetype-translations/deck-code', dependencies.adminGuard, async (request, response) => {
    dependencies.setPrivateNoStore(response);
    const nameEn = archetypeName(request.query.name);
    if (!nameEn) return response.status(400).json({ error: 'Нужно английское название архетипа' });
    // The lookup outlives a timed-out request; Promise.race keeps its later failure handled.
    const lookup = dependencies.resolveDeckCode(nameEn);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        lookup,
        new Promise<typeof PENDING>(resolve => { timer = setTimeout(() => resolve(PENDING), waitMs); }),
      ]);
      if (result === PENDING) return response.json({ nameEn, deckCode: null, pending: true });
      return response.json({ nameEn, deckCode: result ?? null });
    } catch {
      return response.status(502).json({ error: 'Не удалось подобрать колоду' });
    } finally {
      clearTimeout(timer);
    }
  });
  return router;
}
