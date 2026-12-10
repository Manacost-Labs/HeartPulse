import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { browserSectionScrollHost, scrollToSectionWhenShown } from '../model/accountSectionScroll';
import { ACCOUNT_TABS, accountRedirectFromHash, accountTabFromHash, type AccountTab } from '../model/accountTabs';
import './AccountTabs.css';

/**
 * The account's four tabs. Every panel stays mounted and only the inactive
 * ones are `hidden`: an unsaved contact form survives a look at the plan, and
 * the sections keep loading exactly as they did on the single page.
 *
 * The open tab lives in the address hash (`#subscription`), so it survives a
 * reload and can be linked. An old section anchor (`#account-access`) opens
 * its tab and then scrolls to the section, which the browser cannot do itself
 * while the section is hidden or, like the Twitch block, not rendered yet.
 */
export default function AccountTabs({ panels }: { panels: Record<AccountTab, ReactNode> }) {
  const [active, setActive] = useState<AccountTab>('personal');
  const tabRefs = useRef<Partial<Record<AccountTab, HTMLButtonElement | null>>>({});
  // The scroll still waiting for its section. Any other choice of the visitor ends it: another anchor,
  // an address that names no section, a tab picked by hand (`replaceState` fires no `hashchange`).
  const pendingScroll = useRef<(() => void) | null>(null);
  const endPendingScroll = useCallback(() => {
    pendingScroll.current?.();
    pendingScroll.current = null;
  }, []);

  useEffect(() => {
    const follow = () => {
      endPendingScroll();
      // `replace`: Back from the statistics must not land on the anchor that sent the visitor there again.
      const moved = accountRedirectFromHash(window.location.hash);
      if (moved) {
        window.location.replace(moved);
        return;
      }
      const tab = accountTabFromHash(window.location.hash);
      if (!tab) return;
      setActive(tab);
      const section = window.location.hash.slice(1);
      if (section.startsWith('account-')) pendingScroll.current = scrollToSectionWhenShown(section, browserSectionScrollHost);
    };
    follow();
    window.addEventListener('hashchange', follow);
    return () => {
      endPendingScroll();
      window.removeEventListener('hashchange', follow);
    };
  }, [endPendingScroll]);

  const select = useCallback((tab: AccountTab, focus = false) => {
    endPendingScroll();
    setActive(tab);
    // replaceState: switching tabs is not a navigation the Back button should undo.
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}#${tab}`);
    if (focus) tabRefs.current[tab]?.focus();
  }, [endPendingScroll]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = ACCOUNT_TABS.findIndex(tab => tab.id === active);
    const last = ACCOUNT_TABS.length - 1;
    const next = event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
        : event.key === 'Home' ? 0
          : event.key === 'End' ? last
            : -1;
    if (next < 0) return;
    event.preventDefault();
    select(ACCOUNT_TABS[next].id, true);
  };

  return (
    <div className="account-tabs">
      <div className="account-tabs__list" role="tablist" aria-label="Разделы личного кабинета" data-tour-id="profile-tabs" onKeyDown={onKeyDown}>
        {ACCOUNT_TABS.map(tab => (
          <button
            key={tab.id}
            ref={element => { tabRefs.current[tab.id] = element; }}
            type="button"
            role="tab"
            id={`account-tab-${tab.id}`}
            className="account-tabs__tab"
            aria-selected={active === tab.id}
            aria-controls={`account-panel-${tab.id}`}
            tabIndex={active === tab.id ? 0 : -1}
            onClick={() => select(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {ACCOUNT_TABS.map(tab => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`account-panel-${tab.id}`}
          className="account-tabs__panel"
          aria-labelledby={`account-tab-${tab.id}`}
          hidden={active !== tab.id}
        >
          {panels[tab.id]}
        </div>
      ))}
    </div>
  );
}
