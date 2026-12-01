import { useState } from 'react';
import { BookOpen, ThumbsDown, ThumbsUp } from 'lucide-react';
import { canAccessAdminWorkspace, type AuthUser } from '../../identity/public';
import { hasSubscriptionEntitlement, type SubscriptionEntitlementKey, type SubscriptionStatus } from '../../subscriptions/public';
import { requestArticleAccessLink } from '../api/articleRequests';
import { ARTICLE_CARD_COVER_SIZES, responsiveArticleCover } from '../model/articleCover';
import type { Article } from '../model/types';
import { openPage } from '../../../shared/navigation/pageNavigation';

function isKolodaArticleUrl(value?: string): boolean {
  const raw = String(value ?? '').trim();
  if (!raw) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === 'kolodahearthstone.com'
      || host === 'www.kolodahearthstone.com'
      || host === 'kolodahearthstone.ru'
      || host === 'www.kolodahearthstone.ru';
  } catch {
    return false;
  }
}

function formatArticleDate(value: string): string {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function articleEntitlement(article: Article): SubscriptionEntitlementKey | null {
  const explicitMode = String(article.mode || '').toLowerCase();
  if (explicitMode === 'battlegrounds') return 'battlegroundsArticles';
  if (explicitMode === 'arena') return 'arenaArticles';
  if (explicitMode === 'standard' || explicitMode === 'wild') return 'standard';
  if (explicitMode === 'general') return null;
  const haystack = [article.tag, article.title, article.excerpt, article.url]
    .map(value => String(value || '').toLowerCase().replace(/ё/g, 'е'))
    .join(' ');
  if (/(поля сражений|полей сражений|battleground|battle grounds|tavern|таверна|боб|bob|бг)/.test(haystack)) return 'battlegroundsArticles';
  if (/(арена|arena)/.test(haystack)) return 'arenaArticles';
  return null;
}

export function canAccessArticle(article: Article, subscription: SubscriptionStatus | null | undefined, authUser?: AuthUser | null): boolean {
  if (canAccessAdminWorkspace(authUser)) return true;
  return hasSubscriptionEntitlement(subscription, articleEntitlement(article));
}

function useArticleLink(article: Article, authUser?: AuthUser | null, subscriptionStatus?: SubscriptionStatus | null, subscriptionLoading = false) {
  const [opening, setOpening] = useState(false);
  const isVipArticle = isKolodaArticleUrl(article.url);
  const hasArticleAccess = canAccessArticle(article, subscriptionStatus, authUser);
  const readLabel = opening ? 'Открываю…'
    : authUser && isVipArticle && hasArticleAccess ? 'Читать VIP →'
      : authUser && isVipArticle && subscriptionLoading ? 'Проверяем →' : 'Читать →';
  const href = publicArticleHref(article.url);
  const openVipArticle = async () => {
    if (!authUser) { openPage('/?login'); return; }
    if (subscriptionLoading) return;
    if (!hasArticleAccess) {
      window.alert('Для VIP-статьи нужна подписка подходящего режима.');
      return;
    }
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    setOpening(true);
    try {
      const nextUrl = await requestArticleAccessLink(article);
      if (tab) tab.location.href = nextUrl;
      else window.open(nextUrl, '_blank', 'noopener,noreferrer');
    } catch (err: unknown) {
      if (tab) tab.close();
      window.alert(err instanceof Error ? err.message : 'Не удалось открыть разблокированную статью.');
    } finally { setOpening(false); }
  };
  return { href, isVipArticle, openVipArticle, readLabel };
}

function publicArticleHref(value?: string): string | null {
  try {
    const url = new URL(String(value ?? '').trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

export function ArticleCard({
  article,
  idx,
  authUser,
  subscriptionStatus,
  subscriptionLoading = false,
  onVote,
  voting = false,
}: {
  article: Article;
  idx: number;
  authUser?: AuthUser | null;
  subscriptionStatus?: SubscriptionStatus | null;
  subscriptionLoading?: boolean;
  onVote: (article: Article, vote: 'like' | 'dislike') => void;
  voting?: boolean;
}) {
  const [imgErr, setImgErr] = useState(false);
  const isFeatured = idx === 0;
  const cover = responsiveArticleCover(article.image);
  const { href, isVipArticle, openVipArticle, readLabel } = useArticleLink(article, authUser, subscriptionStatus, subscriptionLoading);
  const label = `Читать статью: ${article.title}`;
  const targetClassName = 'flex flex-col flex-grow w-full text-left bg-transparent border-0 p-0';

  // The first cover is the phone LCP: it loads eagerly at high priority, and
  // its card does not enter, because Chrome records LCP only once an
  // animation on the image or an ancestor ends.
  const content = (
    <>
      <div className="article-image-shell relative w-full overflow-hidden flex-shrink-0">
        {!imgErr ? (
          <picture className="contents">
            {cover.avifSrcSet && <source type="image/avif" srcSet={cover.avifSrcSet} sizes={ARTICLE_CARD_COVER_SIZES} />}
            <img src={cover.src} srcSet={cover.srcSet} sizes={cover.srcSet && ARTICLE_CARD_COVER_SIZES}
              width={1176} height={597} alt={article.title}
              loading={isFeatured ? 'eager' : 'lazy'} fetchPriority={isFeatured ? 'high' : undefined}
              decoding={isFeatured ? undefined : 'async'}
              onError={() => setImgErr(true)} className="w-full h-full object-contain" />
          </picture>
        ) : (
          <div className="article-image-fallback w-full h-full flex items-center justify-center">
            <BookOpen size={36} aria-hidden="true" />
          </div>
        )}
        {article.tag && (
          <span className="article-tag absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-bold">
            {article.tag}
          </span>
        )}
      </div>
      <div className="article-body-modern p-4 flex flex-col flex-grow gap-3">
        <h3 className="font-hs text-base leading-snug">{article.title}</h3>
        <div className="article-meta-modern flex items-center justify-between mt-auto pt-2">
          <span className="text-xs">{formatArticleDate(article.date)}</span>
          <span className="article-read-link text-xs font-bold">{readLabel}</span>
        </div>
      </div>
    </>
  );

  // A real link lets crawlers and readers follow every card. A VIP article
  // still opens through the access flow; its href is the public (locked) page.
  return (
    <article className={`article-card-modern rounded-2xl overflow-hidden flex flex-col ${isFeatured ? 'article-card-featured' : 'anim-scale-in'}`}>
      {href ? (
        <a href={href} target="_blank" rel="noopener" aria-label={label} className={targetClassName}
          onClick={isVipArticle ? event => { event.preventDefault(); void openVipArticle(); } : undefined}>
          {content}
        </a>
      ) : (
        <div className={targetClassName}>{content}</div>
      )}
      {/* A zero count is not shown: rows of «0» read as a dead site. The buttons stay. */}
      <div className="article-vote-row flex items-center gap-2 px-4 pt-1">
        <button type="button" className={`article-vote-button ${article.userVote === 'like' ? 'is-active' : ''}`}
          disabled={voting} onClick={() => onVote(article, 'like')} aria-label="Поставить лайк статье">
          <ThumbsUp size={15} />{article.likes ? <span>{article.likes}</span> : null}
        </button>
        <button type="button" className={`article-vote-button ${article.userVote === 'dislike' ? 'is-active' : ''}`}
          disabled={voting} onClick={() => onVote(article, 'dislike')} aria-label="Поставить дизлайк статье">
          <ThumbsDown size={15} />{article.dislikes ? <span>{article.dislikes}</span> : null}
        </button>
      </div>
    </article>
  );
}
