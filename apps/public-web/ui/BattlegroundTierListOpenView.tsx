'use client';

import { useMemo } from 'react';
import { BattlegroundTierList } from '@/src/features/BattlegroundTierList';
import { bgTierListRequest, OPEN_TIER_LIST } from '@/src/features/battlegroundTierListState';
import type { BattlegroundTierListSource } from '@/src/features/useBattlegroundTierListData';
import type { PaywallAccessState } from '@/src/components/PaywallGate';
import type { PublicBattlegroundBuilds, PublicBuildCard } from '@/apps/public-web/lib/publicBattlegroundBuildsData';
import { battlegroundBuildTitle } from '@/apps/public-web/lib/publicBattlegroundBuildTitle';

const TIERS = ['S', 'A', 'B', 'C', 'D'] as const;
const UNAVAILABLE = 'Сборки временно недоступны. Попробуйте позже.';

/**
 * A card as the subscriber's strategy card reads it: the framed render first, the card render in the lightbox, the
 * minion types for the line under the build's name.
 */
const card = (entry: PublicBuildCard) => ({
  id: entry.cardId || undefined, dbfId: entry.dbfId, name: entry.name, ruName: entry.name,
  frame: entry.frame ?? undefined, card: entry.image ?? undefined, ruText: entry.text ?? undefined, races: entry.races,
});

/** The open builds as the tier-list answer the subscriber's view reads (`list: strategies`, entries by tier). */
function openBuildsTierList(data: PublicBattlegroundBuilds) {
  const tiers = Object.fromEntries(TIERS.map(tier => [tier, data.builds.filter(build => build.tier === tier).map(build => ({
    key: build.key, tier, title: battlegroundBuildTitle(build.title), description: build.description, difficulty: build.difficulty,
    archetype: build.archetype, avgPlacement: build.avgPlacement,
    coreCards: build.coreCards.map(card), additionalCards: build.additionalCards.map(card),
  }))]));
  return { list: OPEN_TIER_LIST, source: data.list === 'compositions' ? 'hsreplay' : 'firestone', fetchedAt: data.updatedAt, count: data.builds.length,
    tiers, ...(data.outdated ? { outdated: true } : {}) };
}

/**
 * The open builds as the source the subscriber's tier list reads. Both open lists are in the page: the Firestone
 * strategies (the default: they carry the average place) and the HSReplay compositions, so `peek` answers either in
 * the first (server) render. A list the server could not read says it is unavailable, as the server HTML does. Any
 * other slice is refused: the view never asks for one while its tabs are locked.
 */
function openBuildsSource(lists: Record<'firestone' | 'hsreplay', PublicBattlegroundBuilds | null>): BattlegroundTierListSource {
  const answers = new Map([
    [bgTierListRequest(OPEN_TIER_LIST, 'firestone'), lists.firestone ? openBuildsTierList(lists.firestone) : null],
    [bgTierListRequest(OPEN_TIER_LIST, 'hsreplay'), lists.hsreplay ? openBuildsTierList(lists.hsreplay) : null],
  ]);
  return {
    peek: request => answers.get(request) ?? null,
    unavailable: request => answers.has(request) && !answers.get(request) ? UNAVAILABLE : null,
    load: request => {
      if (!answers.has(request)) return Promise.reject(new Error('Этот тир-лист доступен подписчикам.'));
      const answer = answers.get(request);
      return answer ? Promise.resolve(answer) : Promise.reject(new Error(UNAVAILABLE));
    },
  };
}

/**
 * What a viewer without access (a guest, a robot, a signed-in visitor without a subscription) gets on
 * `/battlegrounds/tier-list/`, in the server HTML: the subscriber's tier list on the open builds, with the closed
 * lists (minions, spells, trinkets) locked in place. Without the open builds the same view says they are unavailable.
 */
export function BattlegroundTierListOpenView({ strategies, compositions, paywall, offerFromAddress }: {
  strategies: PublicBattlegroundBuilds | null;
  compositions: PublicBattlegroundBuilds | null;
  paywall: PaywallAccessState;
  offerFromAddress: boolean;
}) {
  const source = useMemo(() => openBuildsSource({ firestone: strategies, hsreplay: compositions }), [strategies, compositions]);
  return <BattlegroundTierList source={source} paywall={paywall} serverRendered offerFromAddress={offerFromAddress} />;
}
