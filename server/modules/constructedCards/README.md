# Constructed cards server module

## Catalog readers

`createConstructedCardCatalogReaders` isolates anonymous identity reads from
full statistics reads while sharing injected source catalogs and invalidation.
Public rows contain no statistics, do not trigger statistics requests or history
writes, and use catalog publication time. Full rows retain statistics validation,
warning fallback, period/rank metadata and history recording. Legacy callers
without `loadPublicCards` retain the old full-reader fallback through
`constructedCatalogReaderForAccess`.

A warm anonymous result is reused during one background source refresh for up
to three result TTLs after expiry, capped at 15 minutes. It is marked `stale` /
`LKG` and retains its publication and verification times. The stale-library
warning is added to such a copy, and to every other last good copy, only when
its `catalogVerifiedAt` is more than an hour old
([contract](../../../docs/specs/public-card-catalog-response-cache.md#stale-library-notice)). A failed warm refresh
has a 30-second cooldown; neither failure nor serving the old result resets its
expiry. Invalidation generations protect both the cache and cooldown from late
jobs. A refreshed catalog replaces the old membership, and the public card reader
still rejects a missing identity in a stale snapshot instead of returning 404.
Cold reads and full-statistics reads keep their existing awaited behavior.
The one exception is the public card endpoint: `peekPublicCards` returns the
latest public result or the stored catalog without a source read, and the
public card reader answers a unique indexable card found there at once while
`loadPublicCards` refreshes in the background (#630). The stored catalog is
read synchronously (through the store's fast `readServingCopy`), so the
readers keep it per format and generation for 30 s and release it then, or
earlier once a load caches a catalog for the format. A failed source load
reuses the held copy (`heldStoredCatalog`) instead of reading it again.

## History context

`createCardHistoryContextReader` adds what a card's history chart cannot derive
from its own points: the first snapshot of the card in the slice
(`ConstructedCardHistoryStore.trackedSince`) and play-weighted average winrates
of sampled cards of its class and of the whole format
(`ConstructedCardHistoryStore.readAverages`). The format average reads the whole
slice synchronously (about 0.1 s on production data), so averages are cached per
slice, class, range start and collection update. Callers expose it only to
readers with statistics access.

## Decks with a card

`constructedDecksContainingCard` (`cardDecks.ts`) picks the decks of the deck
source that contain a card for «Колоды с этой картой». A deck is listed only
when its deckstring holds as many cards as the game requires: 30, 40 with
Prince Renathal or Timethief Rafaam, 20 with Azalina Soulsever. Metastats sends
partial lists, and «Копировать код» must import a deck the game can build.
