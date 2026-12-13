import React, { useEffect, useState } from 'react';
import AccountRoute from '../accountRoute/public';
import { incomingReaderInteraction, pendingReaderInteraction, readerAuthContinuation, readerInteractionFragment } from './continuation';
import { fetchReaderSignInSite, type ReaderSignInSite } from './signInSite';

type Lookup = { uid: string; site: ReaderSignInSite | null };

/** Reader continuation belongs to the existing lazy account surface, never the public-page bootstrap. */
export default function ReaderAccountRoute(props: React.ComponentProps<typeof AccountRoute>) {
  const search = typeof window === 'undefined' ? '' : window.location.search;
  const hash = typeof window === 'undefined' ? '' : window.location.hash;
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const guest = !props.connect && !props.user && !props.checking;
  useEffect(() => {
    if (props.connect) return;
    const next = readerAuthContinuation(search, () => window.sessionStorage, Boolean(props.user), Date.now(), hash);
    // The browser-only handle must not linger in copied URLs or later navigation.
    if (hash.startsWith('#reader_interaction=')) window.history.replaceState(window.history.state, '', `${window.location.pathname}${search}`);
    if (next) window.location.replace(next);
  }, [search, hash, props.user, props.connect]);
  // Fixed on the first render: the fragment is removed from the URL below and storage may be unreadable, but the
  // card must hold the place for the site from its first frame to the last.
  const [uid] = useState(() => (typeof window === 'undefined' ? null : incomingReaderInteraction(search, hash, () => window.sessionStorage)));
  // A return from a provider can resume consent, but must never trigger a second trip to the provider.
  const [fresh] = useState(() => Boolean(readerInteractionFragment(search, hash)));
  const pendingUid = guest ? uid : null;
  useEffect(() => {
    if (!pendingUid) return undefined;
    const abort = new AbortController();
    void fetchReaderSignInSite(pendingUid, abort.signal).then(site => {
      if (abort.signal.aborted) return;
      const canStart = fresh && pendingReaderInteraction(() => window.sessionStorage) === pendingUid;
      setLookup({ uid: pendingUid, site: site && !canStart ? { name: site.name, host: site.host } : site });
    });
    return () => abort.abort();
  }, [pendingUid, fresh]);
  // Until the server answers, and if it never names a site, the neutral words stay: the card does not change height.
  const signInFor = pendingUid ? (lookup?.uid === pendingUid && lookup.site) || 'unnamed' : undefined;
  return <AccountRoute {...props} signInFor={signInFor} />;
}
