import type { Request } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { archetypeTranslationKey } from './modules/constructedArchetypes/public.js';
import type { KolodaArchetypeItem } from './kolodaArchetypeTranslationsClient.js';

const DEFAULT_PAGE_SIZE = 40;
const MAX_PAGE_SIZE = 100;
const MAX_NAME_LENGTH = 180;

function normalizeMirrorKeys(item: KolodaArchetypeItem): {
  nameEn: string;
  nameRu: string;
  nameKey: string;
  nameRuKey: string;
} | null {
  const nameEn = item.nameEn.trim().replace(/\s+/g, ' ');
  const nameRu = item.nameRu.trim().replace(/\s+/g, ' ');
  if (!nameEn || !nameRu) return null;
  const nameKey = archetypeTranslationKey(nameEn);
  const nameRuKey = nameRu.toLocaleLowerCase('ru-RU');
  if (!nameKey || !nameRuKey) return null;
  return { nameEn, nameRu, nameKey, nameRuKey };
}

export function mirrorItemToSqlite(database: DatabaseSync, item: KolodaArchetypeItem): void {
  const keys = normalizeMirrorKeys(item);
  if (!keys) return;
  try {
    database.exec('BEGIN IMMEDIATE');
    try {
      const byBlizzcore = item.blizzcoreId !== null
        ? database.prepare('SELECT id FROM archetype_translations WHERE blizzcore_id = ?').get(item.blizzcoreId) as { id: number } | undefined
        : undefined;
      const byKey = database.prepare('SELECT id FROM archetype_translations WHERE name_en_key = ?').get(keys.nameKey) as { id: number } | undefined;
      if (byBlizzcore && byKey && byBlizzcore.id !== byKey.id) {
        database.prepare('DELETE FROM archetype_translations WHERE id = ?').run(byKey.id);
      }
      const target = byBlizzcore ?? byKey;
      if (target) {
        database.prepare(`
          UPDATE archetype_translations
          SET blizzcore_id = ?, name_en = ?, name_en_key = ?, name_ru = ?, name_ru_key = ?,
              source = ?, updated_at = ?, updated_by = ?
          WHERE id = ?
        `).run(
          item.blizzcoreId, keys.nameEn, keys.nameKey, keys.nameRu, keys.nameRuKey,
          item.source, item.updatedAt, item.updatedBy, target.id,
        );
      } else {
        database.prepare(`
          INSERT INTO archetype_translations (
            blizzcore_id, name_en, name_en_key, name_ru, name_ru_key, source, created_at, updated_at, synced_at, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          item.blizzcoreId, keys.nameEn, keys.nameKey, keys.nameRu, keys.nameRuKey,
          item.source, item.createdAt || item.updatedAt, item.updatedAt, item.syncedAt, item.updatedBy,
        );
      }
      database.exec('COMMIT');
    } catch (inner) {
      try { database.exec('ROLLBACK'); } catch { /* not started */ }
      throw inner;
    }
  } catch {
    // Best-effort offline cache mirror; never fail the primary API write.
  }
}

export function mirrorDictionaryToSqlite(
  database: DatabaseSync,
  items: KolodaArchetypeItem[],
  timestamp: string,
): { imported: number; updated: number; preservedManual: number } {
  const valid: Array<{ item: KolodaArchetypeItem; keys: NonNullable<ReturnType<typeof normalizeMirrorKeys>> }> = [];
  const seenKeys = new Set<string>();
  const seenBlizzcore = new Set<number>();
  for (const item of items) {
    const keys = normalizeMirrorKeys(item);
    if (!keys || seenKeys.has(keys.nameKey)) continue;
    seenKeys.add(keys.nameKey);
    const blizzcoreId = item.blizzcoreId !== null && !seenBlizzcore.has(item.blizzcoreId) ? item.blizzcoreId : null;
    if (blizzcoreId !== null) seenBlizzcore.add(blizzcoreId);
    valid.push({ item: { ...item, blizzcoreId }, keys });
  }
  if (!valid.length) return { imported: 0, updated: 0, preservedManual: 0 };

  let imported = 0;
  let updated = 0;
  database.exec('BEGIN IMMEDIATE');
  try {
    const existingRows = database.prepare(
      'SELECT name_en_key, name_en, name_ru, source FROM archetype_translations',
    ).all() as Array<{ name_en_key: string; name_en: string; name_ru: string; source: string }>;
    const previousByKey = new Map(existingRows.map(row => [row.name_en_key, row]));

    // Authoritative full-snapshot mirror: replace cleanly so renames/deletes/blizzcore_id
    // shifts from api.kolodahearthstone.com never hit UNIQUE(blizzcore_id) or leave orphans.
    database.exec('DELETE FROM archetype_translations');
    const insert = database.prepare(`
      INSERT INTO archetype_translations (
        blizzcore_id, name_en, name_en_key, name_ru, name_ru_key, source, created_at, updated_at, synced_at, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const { item, keys } of valid) {
      insert.run(
        item.blizzcoreId, keys.nameEn, keys.nameKey, keys.nameRu, keys.nameRuKey,
        item.source, item.createdAt || timestamp, item.updatedAt || timestamp, timestamp, item.updatedBy,
      );
      const prev = previousByKey.get(keys.nameKey);
      if (!prev) imported += 1;
      else if (prev.name_en !== keys.nameEn || prev.name_ru !== keys.nameRu || prev.source !== item.source) updated += 1;
    }
    database.exec('COMMIT');
  } catch (error) {
    try { database.exec('ROLLBACK'); } catch { /* not started */ }
    throw error;
  }
  return { imported, updated, preservedManual: valid.filter(({ item }) => item.source === 'manual').length };
}

export function paginateKolodaDictionary(
  dictionary: {
    items: KolodaArchetypeItem[];
    duplicates: Array<{ nameRu: string; namesEn: string[] }>;
    stats: { total: number; manual: number; blizzcore: number; lastSyncedAt: string | null };
  },
  request: Request,
) {
  const query = String(request.query.q || '').trim().slice(0, MAX_NAME_LENGTH).toLocaleLowerCase('ru-RU');
  const source = request.query.source === 'manual' || request.query.source === 'blizzcore'
    ? String(request.query.source)
    : '';
  const page = Math.max(1, Math.floor(Number(request.query.page) || 1));
  const pageSize = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(Number(request.query.pageSize) || DEFAULT_PAGE_SIZE)));

  const filtered = dictionary.items.filter((item) => {
    if (source && item.source !== source) return false;
    if (!query) return true;
    return item.nameEn.toLocaleLowerCase('en-US').includes(query)
      || item.nameRu.toLocaleLowerCase('ru-RU').includes(query);
  });
  filtered.sort((a, b) => a.nameEn.localeCompare(b.nameEn, 'en', { sensitivity: 'base' }));

  const total = filtered.length;
  const start = (page - 1) * pageSize;
  return {
    items: filtered.slice(start, start + pageSize),
    duplicates: dictionary.duplicates,
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    stats: dictionary.stats,
  };
}
