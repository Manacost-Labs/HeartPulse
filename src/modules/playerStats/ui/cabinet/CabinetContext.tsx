import { createContext, useContext } from 'react';
import type { PlayerStatsMode } from '../../model/stats';

export type CabinetData = { modes: Record<PlayerStatsMode, number> };

const Context = /* @__PURE__ */ createContext<CabinetData | null>(null);

/** Set by `CabinetLayout` in its ready state; page bodies read the mode counts from it. */
export const CabinetProvider = Context.Provider;

/** The ready cabinet's data; page bodies render only inside `CabinetLayout`, so it is always there. */
export function useCabinet(): CabinetData {
  const value = useContext(Context);
  if (!value) throw new Error('useCabinet() is used outside CabinetLayout');
  return value;
}
