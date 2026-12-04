import React, { type ReactNode } from 'react';

export function Breadcrumbs({
  items,
}: {
  items: Array<{ name: string; href: string; onClick?: () => void }>;
}) {
  return (
    <nav aria-label="Breadcrumb" className="mb-3">
      <ol
        className="flex items-center gap-1 flex-wrap text-xs text-[#8b6c42]"
        itemScope
        itemType="https://schema.org/BreadcrumbList"
      >
        {items.map((item, index) => (
          <li
            key={`${item.href}:${item.name}`}
            className="flex items-center gap-1"
            itemProp="itemListElement"
            itemScope
            itemType="https://schema.org/ListItem"
          >
            {index < items.length - 1 ? (
              <>
                <a
                  itemProp="item"
                  href={item.href}
                  onClick={item.onClick ? event => {
                    event.preventDefault();
                    item.onClick?.();
                  } : undefined}
                  className="inline-flex min-h-11 items-center hover:text-[#4a3018] transition-colors"
                  style={{ textDecoration: 'none', color: 'inherit' }}
                >
                  <span itemProp="name">{item.name}</span>
                </a>
                <span className="opacity-50">›</span>
              </>
            ) : (
              <span itemProp="name" className="text-[#4a3018] font-medium">
                {item.name}
              </span>
            )}
            <meta itemProp="position" content={String(index + 1)} />
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function SectionBanner({
  title,
  subtitle,
  titleId,
  children,
  compact = false,
}: {
  title: string;
  subtitle?: string;
  titleId?: string;
  children?: ReactNode;
  /** A title line only, for a page whose data is the point (PublicPageBanner.css). */
  compact?: boolean;
}) {
  return (
    <header className={compact ? 'section-banner-modern page-banner--compact' : 'section-banner-modern'}>
      <div className="traditional-mode-banner__copy">
        <h1 id={titleId}>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
        {children}
      </div>
    </header>
  );
}
