import type { CardAssembleData } from './cardAssemble';

/**
 * «Сборка» moved to hs-manacost.ru; `/standard/assemble/` here is a permanent redirect
 * (`apps/public-web/externalRedirects.mjs`). The card page links straight to the new address,
 * in the query order that site uses: `format=wild` first, then `card`.
 */
const ASSEMBLE_TOOL_URL = 'https://hs-manacost.ru/standard/assemble/';

/** The address of the tool for a card, in a format. Standard leaves no `format` parameter. */
export function assemblePageHref(format: CardAssembleData['format'], cardId: string | null): string {
  const params = new URLSearchParams();
  if (format === 'wild') params.set('format', 'wild');
  if (cardId) params.set('card', cardId);
  const query = params.toString();
  return query ? `${ASSEMBLE_TOOL_URL}?${query}` : ASSEMBLE_TOOL_URL;
}
