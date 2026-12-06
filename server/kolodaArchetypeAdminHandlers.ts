import type { Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  createKolodaTranslation,
  fetchKolodaArchetypeDictionary,
  fetchKolodaCoverage,
  KolodaArchetypeApiError,
  updateKolodaTranslation,
  type KolodaArchetypeApiConfig,
  type KolodaArchetypeItem,
} from './kolodaArchetypeTranslationsClient.js';
import {
  mirrorDictionaryToSqlite,
  mirrorItemToSqlite,
  paginateKolodaDictionary,
} from './kolodaArchetypeMirror.js';

type AdminIdentity = { id: string; name?: string };
type AuditFn = (actor: AdminIdentity, action: string, entityId: string, details?: Record<string, unknown>) => void;

export type KolodaAdminRouteContext = {
  kolodaApi: KolodaArchetypeApiConfig;
  getDatabase: () => DatabaseSync;
  invalidateTranslations: () => void;
  recordAudit?: AuditFn;
};

export async function handleKolodaList(
  context: KolodaAdminRouteContext,
  request: Request,
  response: Response,
) {
  try {
    const fetched = await fetchKolodaArchetypeDictionary({
      origin: context.kolodaApi.origin,
      timeoutMs: context.kolodaApi.timeoutMs ?? 8_000,
      fetchImpl: context.kolodaApi.fetchImpl,
    });
    if ('dictionary' in fetched) {
      return response.json(paginateKolodaDictionary(fetched.dictionary, request));
    }
    return response.status(502).json({ error: 'api.kolodahearthstone.com не вернул справочник переводов' });
  } catch (err) {
    console.warn('[admin/archetype-translations] Koloda API list unavailable:', err instanceof Error ? err.message : err);
    // Fail closed on admin list when Koloda API is authoritative so local SQLite IDs
    // can never be sent to the browser and later PATCHed against a different Koloda row.
    return response.status(502).json({ error: 'Справочник переводов на api.kolodahearthstone.com временно недоступен' });
  }
}

export async function handleKolodaUntranslated(
  context: KolodaAdminRouteContext,
  response: Response,
) {
  if (!context.kolodaApi.adminKey) {
    return response.status(503).json({ error: 'Не настроен ключ HS_DATA_API_ADMIN_KEY для проверки покрытия' });
  }
  try {
    return response.json(await fetchKolodaCoverage(context.kolodaApi));
  } catch (err) {
    console.warn('[admin/archetype-translations] Koloda API coverage unavailable:', err instanceof Error ? err.message : err);
    return response.status(502).json({ error: 'Не удалось проверить актуальные архетипы в api.kolodahearthstone.com' });
  }
}

export async function handleKolodaCreate(
  context: KolodaAdminRouteContext,
  actor: AdminIdentity,
  translation: { nameEn: string; nameRu: string },
  response: Response,
) {
  if (!context.kolodaApi.adminKey) {
    return response.status(503).json({ error: 'Не настроен ключ HS_DATA_API_ADMIN_KEY для сохранения переводов' });
  }
  try {
    const created = await createKolodaTranslation(context.kolodaApi, translation, actor);
    mirrorItemToSqlite(context.getDatabase(), created);
    context.invalidateTranslations();
    context.recordAudit?.(actor, 'archetype-translation.created', String(created.id), {
      nameEn: created.nameEn,
      upstream: 'koloda-api',
    });
    return response.status(201).json({ success: true, translation: created });
  } catch (error) {
    if (error instanceof KolodaArchetypeApiError) {
      const status = error.status === 409 ? 409 : error.status === 422 || error.status === 400 ? 400 : 502;
      return response.status(status).json({ error: error.message });
    }
    return response.status(502).json({ error: 'Не удалось сохранить перевод в api.kolodahearthstone.com' });
  }
}

export async function handleKolodaUpdate(
  context: KolodaAdminRouteContext,
  actor: AdminIdentity,
  id: number,
  translation: { nameEn: string; nameRu: string },
  response: Response,
) {
  if (!context.kolodaApi.adminKey) {
    return response.status(503).json({ error: 'Не настроен ключ HS_DATA_API_ADMIN_KEY для обновления переводов' });
  }
  try {
    const updated = await updateKolodaTranslation(context.kolodaApi, id, translation, actor);
    mirrorItemToSqlite(context.getDatabase(), updated);
    context.invalidateTranslations();
    context.recordAudit?.(actor, 'archetype-translation.updated', String(id), {
      nameEn: updated.nameEn,
      upstream: 'koloda-api',
    });
    return response.json({ success: true, translation: updated });
  } catch (error) {
    if (error instanceof KolodaArchetypeApiError) {
      const status = error.status === 404 ? 404 : error.status === 409 ? 409 : error.status === 422 || error.status === 400 ? 400 : 502;
      return response.status(status).json({ error: error.message });
    }
    return response.status(502).json({ error: 'Не удалось обновить перевод в api.kolodahearthstone.com' });
  }
}

export async function handleKolodaSync(
  context: KolodaAdminRouteContext,
  actor: AdminIdentity,
  timestamp: string,
  response: Response,
) {
  let items: KolodaArchetypeItem[];
  try {
    const fetched = await fetchKolodaArchetypeDictionary({
      origin: context.kolodaApi.origin,
      timeoutMs: context.kolodaApi.timeoutMs ?? 10_000,
      fetchImpl: context.kolodaApi.fetchImpl,
    });
    if (!('dictionary' in fetched)) {
      return response.status(502).json({ error: 'api.kolodahearthstone.com не вернул таблицу переводов' });
    }
    items = fetched.dictionary.items;
  } catch {
    return response.status(502).json({ error: 'Не удалось получить таблицу переводов из api.kolodahearthstone.com' });
  }
  try {
    const result = mirrorDictionaryToSqlite(context.getDatabase(), items, timestamp);
    context.invalidateTranslations();
    context.recordAudit?.(actor, 'archetype-translation.synced', 'koloda-api', {
      rows: items.length,
      ...result,
    });
    return response.json({ success: true, rows: items.length, ...result, syncedAt: timestamp });
  } catch {
    return response.status(500).json({ error: 'Не удалось сохранить локальное зеркало переводов' });
  }
}
