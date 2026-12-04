import './ModeHubPage.css';
import '@/src/route-parchment.css';
import type { ReactNode } from 'react';
import { MODE_HUB_ORDER, MODE_HUBS, type ModeHubId } from '@/apps/public-web/lib/modeHubs';
import { NavigationIcon } from '@/src/app/shell/NavigationIcon';
import { SectionBanner } from '@/src/shared/ui/EditorialRouteChrome';
import { SeoStructuredData } from './SeoStructuredData';
import { SharedPageShell } from './SharedPageShell';

/**
 * A mode hub (`/standard/`, `/arena/`, `/battlegrounds/`, `/wild/`): the banner
 * with the H1 and a one-line lead, the «Сейчас в режиме» block of open data
 * (`children`, absent without data), a card for every indexable page of the
 * mode and the other hubs. A server component: the whole text is server HTML,
 * the same for every visitor; only the shared site shell hydrates.
 * `updatedAt` dates the page's JSON-LD.
 */
export function ModeHubPage({ hub: id, updatedAt, children, compact = false }: {
  hub: ModeHubId; updatedAt?: string | null; children: ReactNode;
  /** The banner keeps to its title line: the hub's data is the point. */
  compact?: boolean;
}) {
  const hub = MODE_HUBS[id];
  const now = children ? <section className="mode-hub__now" aria-labelledby={`mode-hub-${id}-now`}>
    <h2 id={`mode-hub-${id}-now`}>{hub.nowTitle}</h2>
    <div className="mode-hub__groups">{children}</div>
  </section> : null;
  return <>
    <SeoStructuredData path={hub.path} data={{ updatedAt }} />
    <SharedPageShell pathname={`${hub.path}/`}>
      <article className="mode-hub">
        <SectionBanner title={hub.heading} subtitle={hub.lead} compact={compact} />
        {now}
        <section className="mode-hub__pages" aria-labelledby={`mode-hub-${id}-pages`}>
          <h2 id={`mode-hub-${id}-pages`}>Разделы режима</h2>
          <ul className="mode-hub__links">
            {hub.links.map(link => <li key={link.href}>
              <a href={link.href}>{link.title}</a>
              <span>{link.text}</span>
            </li>)}
          </ul>
        </section>
        <nav className="mode-hub__modes" aria-label="Другие режимы">
          <span>Другие режимы</span>
          {MODE_HUB_ORDER.filter(other => other !== id).map(other => <a key={other} href={`${MODE_HUBS[other].path}/`}>
            <NavigationIcon id={`mode-${other}`} size={32} />
            {MODE_HUBS[other].name}
          </a>)}
        </nav>
      </article>
    </SharedPageShell>
  </>;
}
