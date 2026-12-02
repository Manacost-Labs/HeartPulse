/**
 * Page state kept in the page's own history entry, so «Назад» returns the reader to what they
 * left. The App Router renders a page anew when the reader comes back to it while the browser
 * restores the scroll position: with plain `useState` the reader lands in the middle of a list
 * they never chose. A new visit is a new history entry and starts from the defaults (Next drops
 * custom history state on a push); Back, Forward and a reload return the entry's values.
 *
 * Writes pass the App Router's own markers (`__NA`), so Next stores them as they are and keeps
 * them when it restores the entry.
 */
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

const STORE = 'hpPageState';
/** Safari refuses more than 100 history writes in 10 s: a typed search is written once it settles. */
const WRITE_DELAY_MS = 250;
/** Values waiting for their delay, by key. */
const pendingWrites = new Map<string, () => void>();
let flushInstalled = false;

/**
 * A click may follow a link before a delayed value is written; the capture phase writes every
 * waiting value into the entry the reader is leaving, before the click reaches the link.
 */
function installFlush(): void {
  if (flushInstalled) return;
  flushInstalled = true;
  const flush = () => { for (const write of pendingWrites.values()) write(); };
  document.addEventListener('click', flush, true);
  window.addEventListener('pagehide', flush);
}

function currentState(): Record<string, unknown> {
  const state: unknown = window.history.state;
  return state && typeof state === 'object' ? state as Record<string, unknown> : {};
}

function entryValues(): Record<string, unknown> {
  const values = currentState()[STORE];
  return values && typeof values === 'object' ? values as Record<string, unknown> : {};
}

/** The value a page stored under `key` in the current history entry. */
export function readHistoryEntryValue(key: string): unknown {
  return entryValues()[key];
}

export function writeHistoryEntryValue(key: string, value: unknown): void {
  try {
    window.history.replaceState({ ...currentState(), [STORE]: { ...entryValues(), [key]: value } }, '', window.location.href);
  } catch {
    // A refused write only costs the restore on «Назад».
  }
}

/**
 * `useState` whose value survives «Назад» and «Вперёд». The first render uses `initial`, as the
 * server did; the stored value replaces it before the first paint, so the page neither
 * mismatches its HTML nor flashes the defaults. `accept` checks what the entry holds; it must
 * be one function for the page's lifetime (declared at module level), as it re-reads the entry.
 */
export function useHistoryEntryState<T>(
  key: string,
  initial: T,
  accept: (value: unknown) => value is T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(initial);
  const restored = useRef(false);
  const unmounting = useRef(false);
  useLayoutEffect(() => {
    const stored = readHistoryEntryValue(key);
    if (accept(stored)) setValue(stored);
    restored.current = true;
  }, [key, accept]);
  // Declared before the write below: on unmount React runs the cleanups in this order.
  useEffect(() => {
    unmounting.current = false;
    return () => { unmounting.current = true; };
  }, []);
  useEffect(() => {
    if (!restored.current) return undefined;
    if (JSON.stringify(readHistoryEntryValue(key)) === JSON.stringify(value)) return undefined;
    installFlush();
    const href = window.location.href;
    const write = () => {
      if (pendingWrites.get(key) === write) pendingWrites.delete(key);
      writeHistoryEntryValue(key, value);
    };
    pendingWrites.set(key, write);
    const timer = window.setTimeout(write, WRITE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      if (pendingWrites.get(key) !== write) return;
      pendingWrites.delete(key);
      // A value replaced by the next one is written by that one. A page that unmounts writes its last
      // value at once, unless a navigation has already moved the address to another entry.
      if (unmounting.current && window.location.href === href) writeHistoryEntryValue(key, value);
    };
  }, [key, value]);
  return [value, setValue];
}

export const isString = (value: unknown): value is string => typeof value === 'string';

export const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';

export const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(item => typeof item === 'string');

export const isOneOf = <T extends string>(values: readonly T[]) =>
  (value: unknown): value is T => typeof value === 'string' && (values as readonly string[]).includes(value);

/**
 * The query a page reads its address filters from when it mounts. On «Назад» the App Router
 * restores the page it rendered for the query of that visit, while the address keeps the filters
 * the reader picked afterwards (`replaceState`): the address wins. The server renders the
 * request's query, and hydration reads the same address the server did.
 */
export function addressSearch(serverSearch: string): string {
  return typeof window === 'undefined' ? serverSearch : window.location.search;
}
