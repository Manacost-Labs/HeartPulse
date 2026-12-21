import { createContext } from 'react';

export type Navigation = { turns: ReadonlyMap<string, number>; goTo: (step: number) => void };
export const ReplayNavigation = createContext<Navigation | null>(null);
