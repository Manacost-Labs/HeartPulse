/**
 * «Лобби» (`/battlegrounds/lobby/`): which builds a lobby allows. A game of Battlegrounds offers five minion types;
 * a build is open in a lobby when each of its key minions is of a type the lobby has (a minion of several types
 * needs one of them, a minion of every type or of none needs nothing).
 */
export const LOBBY_TRIBES = [
  { code: 'ABERRATION', name: 'Аберрации', group: 'Аберрация', icon: 'аберрации' },
  { code: 'BEAST', name: 'Звери', group: 'Зверь', icon: 'зверь' },
  { code: 'DEMON', name: 'Демоны', group: 'Демон', icon: 'демоны' },
  { code: 'DRAGON', name: 'Драконы', group: 'Дракон', icon: 'драконы' },
  { code: 'ELEMENTAL', name: 'Элементали', group: 'Элементаль', icon: 'элементали' },
  { code: 'MECHANICAL', name: 'Механизмы', group: 'Механизм', icon: 'механизмы' },
  { code: 'MURLOC', name: 'Мурлоки', group: 'Мурлок', icon: 'мурлоки' },
  { code: 'NAGA', name: 'Наги', group: 'Нага', icon: 'наги' },
  { code: 'PIRATE', name: 'Пираты', group: 'Пират', icon: 'пираты' },
  { code: 'QUILBOAR', name: 'Свинобразы', group: 'Свинобраз', icon: 'свинобразы' },
  { code: 'UNDEAD', name: 'Нежить', group: 'Нежить', icon: 'нежить' },
] as const;

export type LobbyTribe = typeof LOBBY_TRIBES[number]['code'];
/** A game has five types: a lobby is complete with five. */
export const LOBBY_SIZE = 5;

const CODES = new Set<string>(LOBBY_TRIBES.map(tribe => tribe.code));
export const lobbyTribeIcon = (code: LobbyTribe) =>
  `/bg-legacy/assset/${encodeURIComponent(LOBBY_TRIBES.find(tribe => tribe.code === code)?.icon ?? 'общее')}-64.webp`;

type LobbyCard = { races: readonly string[] };
type LobbyBuild = { coreCards: readonly LobbyCard[]; avgPlacement: number | null };

/** The types a build needs: one per key minion that has a type (a minion of several types adds their set). */
export function buildNeeds(build: LobbyBuild): LobbyTribe[][] {
  return build.coreCards
    .map(card => card.races.filter(race => CODES.has(race)) as LobbyTribe[])
    .filter(races => races.length > 0);
}

/**
 * What a build needs, said shortly: each alternative once, and none that another already implies (a minion of
 * «Демоны или Драконы» next to a dragon needs nothing more than the dragon's type).
 */
export function minimalNeeds(build: LobbyBuild): LobbyTribe[][] {
  const needs = buildNeeds(build).map(races => [...new Set(races)]);
  const same = (left: LobbyTribe[], right: LobbyTribe[]) => left.length === right.length && left.every(race => right.includes(race));
  const unique = needs.filter((races, index) => needs.findIndex(other => same(other, races)) === index);
  return unique.filter(races => !unique.some(other => other.length < races.length && other.every(race => races.includes(race))));
}

export const lobbyTribeName = (code: string) => LOBBY_TRIBES.find(tribe => tribe.code === code)?.name ?? code;

/**
 * A build's types in a line, as its key minions need them («Нежить + Звери», «Демоны или Драконы»); null when they
 * need none (the lobby says «Без типа», a list falls back to the source's own label).
 */
export function buildTribesLabel(build: LobbyBuild): string | null {
  const needs = minimalNeeds(build).map(races => races.map(lobbyTribeName).join(' или '));
  return needs.length ? needs.join(' + ') : null;
}

/** Every tribe the builds of a list use, in the order of `LOBBY_TRIBES`: the tribes a lobby can be picked from. */
export function lobbyTribesOf(builds: readonly LobbyBuild[]): LobbyTribe[] {
  const used = new Set(builds.flatMap(build => buildNeeds(build).flat()));
  return LOBBY_TRIBES.map(tribe => tribe.code).filter(code => used.has(code));
}

export function buildFitsLobby(build: LobbyBuild, lobby: ReadonlySet<LobbyTribe>): boolean {
  return buildNeeds(build).every(races => races.some(race => lobby.has(race)));
}

/** The builds open in a lobby, best average place first, and the rest; with no type picked every build is open. */
export function lobbyBuilds<T extends LobbyBuild>(builds: readonly T[], lobby: ReadonlySet<LobbyTribe>): { open: T[]; closed: T[] } {
  const byPlace = [...builds].sort((left, right) => (left.avgPlacement ?? 9) - (right.avgPlacement ?? 9));
  if (!lobby.size) return { open: byPlace, closed: [] };
  return { open: byPlace.filter(build => buildFitsLobby(build, lobby)), closed: byPlace.filter(build => !buildFitsLobby(build, lobby)) };
}

/** `?tribes=DEMON,DRAGON` → the known types, each once, at most five. */
export function lobbyFromQuery(value: string | null | undefined): LobbyTribe[] {
  const picked = String(value ?? '').toUpperCase().split(',').map(part => part.trim()).filter(code => CODES.has(code));
  return [...new Set(picked)].slice(0, LOBBY_SIZE) as LobbyTribe[];
}

export const lobbyQuery = (lobby: readonly LobbyTribe[]) =>
  LOBBY_TRIBES.map(tribe => tribe.code).filter(code => lobby.includes(code)).join(',');
