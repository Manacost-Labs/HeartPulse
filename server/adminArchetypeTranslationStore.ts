import type { DatabaseSync } from 'node:sqlite';
import { findDuplicateArchetypeLabels } from './modules/constructedArchetypes/public.js';

export function insertManualTranslation(
  database: DatabaseSync,
  translation: { nameEn: string; nameRu: string; nameKey: string; nameRuKey: string },
  actorId: string,
  timestamp: string,
): Record<string, unknown> {
  const result = database.prepare(`
    INSERT INTO archetype_translations (
      blizzcore_id, name_en, name_en_key, name_ru, name_ru_key, source, created_at, updated_at, synced_at, updated_by
    ) VALUES (NULL, ?, ?, ?, ?, 'manual', ?, ?, NULL, ?)
  `).run(translation.nameEn, translation.nameKey, translation.nameRu, translation.nameRuKey, timestamp, timestamp, actorId);
  return database.prepare('SELECT * FROM archetype_translations WHERE id = ?')
    .get(Number(result.lastInsertRowid)) as Record<string, unknown>;
}

/** Every translation row with its stored English key (the coverage and the site's label layers). */
export function loadTranslationRows(database: DatabaseSync): Array<{ nameEn: string; nameEnKey: string; nameRu: string; source: string }> {
  const rows = database.prepare('SELECT name_en, name_en_key, name_ru, source FROM archetype_translations').all() as Array<Record<string, unknown>>;
  return rows.map(row => ({
    nameEn: String(row.name_en || ''), nameEnKey: String(row.name_en_key || ''), nameRu: String(row.name_ru || ''), source: String(row.source || ''),
  }));
}

export function listDuplicateLabels(database: DatabaseSync) {
  const rows = database.prepare('SELECT name_en, name_ru FROM archetype_translations').all() as Array<{ name_en: string; name_ru: string }>;
  return findDuplicateArchetypeLabels(rows.map(row => ({ nameEn: String(row.name_en || ''), nameRu: String(row.name_ru || '') })));
}
