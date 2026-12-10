import { createHash } from 'node:crypto';
import type { ConstructedDetail } from '../model/game.js';

/** A deck is its deck code; a game without one groups by class and archetype (or name). */
export function constructedDeckKey(detail: Pick<ConstructedDetail, 'deckCode' | 'playerClass' | 'archetype' | 'deckName'>): string {
  return detail.deckCode ?? `${detail.playerClass}:${detail.archetype ?? detail.deckName ?? ''}`;
}

/**
 * The deck's address in `/me/<format>/decks/<id>/`: a deck code holds `+`, `/`
 * and `=`, and a fallback key holds free text, so the page uses a fixed-length
 * URL-safe digest of the key instead. Same key, same id, on every answer.
 */
export function deckIdOf(key: string): string {
  return createHash('sha256').update(key).digest('base64url').slice(0, 16);
}
