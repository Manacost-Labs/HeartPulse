import { existsSync, statSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import sharp from 'sharp';
import type { CardImageResult } from './cardImageRoutes.js';

/**
 * Smaller copies of a card's `thumb` (360 px) for pages that draw many cards small: the legendaries show ~500
 * of them 80–144 CSS px wide, the card gallery 120–220. A page lists the three in a `srcset`, so a screen takes
 * the smallest one that is sharp at its density.
 */
export const CARD_IMAGE_DERIVED_VARIANTS = {
  small: { width: 180, quality: 80 },
  medium: { width: 300, quality: 82 },
} as const;

export type CardImageDerivedVariant = keyof typeof CARD_IMAGE_DERIVED_VARIANTS;

type DerivedCardImageDependencies = {
  /** The card's cached `thumb`, downloading and caching it first when needed. */
  ensureThumb: (cardId: string) => Promise<CardImageResult>;
  resize?: (source: string, target: string, variant: CardImageDerivedVariant) => Promise<void>;
};

async function resizeThumb(source: string, target: string, variant: CardImageDerivedVariant): Promise<void> {
  const { width, quality } = CARD_IMAGE_DERIVED_VARIANTS[variant];
  await sharp(source).resize({ width, withoutEnlargement: true }).webp({ quality, effort: 4 }).toFile(target);
}

/** `<id>-thumb-<source>-<version>.webp` → `<id>-<variant>-<source>-<version>.webp`, beside it; null for another name. */
export function derivedCardImagePath(thumbPath: string, variant: CardImageDerivedVariant): string | null {
  const name = basename(thumbPath);
  return /^[^-]+-thumb-[^/]+\.webp$/.test(name) ? join(dirname(thumbPath), name.replace('-thumb-', `-${variant}-`)) : null;
}

/**
 * The `small` and `medium` card images: cut from the cached thumb, with no request to a source of its own, and
 * cut again when the thumb is newer (a repaired card). A stand-in thumb (`placeholder`, `composed`) is served
 * as it is: it keeps its short cache and its later repair. A copy is written under a temporary name and renamed,
 * so a request never streams a half-written file.
 */
export function createDerivedCardImages(dependencies: DerivedCardImageDependencies) {
  const resize = dependencies.resize ?? resizeThumb;
  const jobs = new Map<string, Promise<CardImageResult>>();
  return async (cardId: string, variant: CardImageDerivedVariant): Promise<CardImageResult> => {
    const thumb = await dependencies.ensureThumb(cardId);
    const path = derivedCardImagePath(thumb.path, variant);
    if (!path || (thumb.source !== 'blizzard' && thumb.source !== 'fallback')) return thumb;
    if (existsSync(path) && statSync(path).mtimeMs >= statSync(thumb.path).mtimeMs) return { path, source: thumb.source };
    const running = jobs.get(path);
    if (running) return running;
    const job = (async () => {
      const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
      try {
        await resize(thumb.path, temporary, variant);
        await rename(temporary, path);
        return { path, source: thumb.source };
      } catch {
        await rm(temporary, { force: true });
        return thumb;
      }
    })().finally(() => jobs.delete(path));
    jobs.set(path, job);
    return job;
  };
}
