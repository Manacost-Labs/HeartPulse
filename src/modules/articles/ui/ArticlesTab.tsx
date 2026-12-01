import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import { Breadcrumbs, SectionBanner } from '../../../shared/ui/EditorialRouteChrome';
import type { AuthUser } from '../../identity/public';
import type { SubscriptionStatus } from '../../subscriptions/public';
import { submitArticleVote } from '../api/articleRequests';
import type { Article, ArticlesData } from '../model/types';
import { ArticleCard, canAccessArticle } from './ArticleCard';
import { ArticleCardSkeleton } from './ArticleCardSkeleton';
import { LoadingSurface } from '../../../shared/ui/LoadingSurface';
import { openPage } from '../../../shared/navigation/pageNavigation';

function ArticlesToolbar({ articleSearch, articleTag, articleTags, setArticleSearch, setArticleTag }: {
  articleSearch: string; articleTag: string; articleTags: string[];
  setArticleSearch: (value: string) => void; setArticleTag: (value: string) => void;
}) {
  return <div className="articles-toolbar-modern mb-5">
    <label className="articles-search-modern">
      <Search size={17} aria-hidden="true" />
      <input name="article-search" value={articleSearch}
        onChange={event => setArticleSearch(event.target.value)}
        placeholder="Поиск по статьям" aria-label="Поиск по статьям" />
    </label>
    <div className="articles-tag-filter" aria-label="Фильтр по тегам">
      <button type="button" className={articleTag === '__all__' ? 'is-active' : ''} onClick={() => setArticleTag('__all__')}>Все</button>
      {articleTags.map(tag => <button key={tag} type="button"
        className={articleTag === tag ? 'is-active' : ''} onClick={() => setArticleTag(tag)}>{tag}</button>)}
    </div>
  </div>;
}

type ArticleVotes = Record<string, Pick<Article, 'likes' | 'dislikes' | 'userVote'>>;
const NO_VOTES: ArticleVotes = {};

// Tags are typed by editors; a known capitalisation slip is shown in Russian sentence case.
const TAG_LABELS: Record<string, string> = { 'Поля Сражений': 'Поля сражений' };

function articleTagLabel(tag: string | undefined): string {
  const value = tag?.trim() || '';
  return TAG_LABELS[value] ?? value;
}

function filterArticles(articles: Article[], votes: ArticleVotes, tag: string, search: string) {
  const query = search.trim().toLowerCase();
  const visible: Article[] = [];
  for (const base of articles) {
    const article = { ...base, ...(votes[base.id] ?? {}), tag: articleTagLabel(base.tag) };
    if (tag !== '__all__' && article.tag !== tag) continue;
    if (query && ![article.title, article.tag, article.date]
      .filter(Boolean).join(' ').toLowerCase().includes(query)) continue;
    visible.push(article);
  }
  return visible.sort((a, b) => {
    const left = Date.parse(a.date || '');
    const right = Date.parse(b.date || '');
    return (Number.isFinite(right) ? right : 0) - (Number.isFinite(left) ? left : 0);
  });
}

export function ArticlesTab({
  data,
  loading,
  onNavigate,
  authUser,
  subscriptionStatus,
  subscriptionLoading,
}: {
  data: ArticlesData;
  loading: boolean;
  onNavigate: (tab: string) => void;
  authUser?: AuthUser | null;
  subscriptionStatus?: SubscriptionStatus | null;
  subscriptionLoading?: boolean;
}) {
  const [articleSearch, setArticleSearch] = useState('');
  const deferredArticleSearch = useDeferredValue(articleSearch);
  const [articleTag, setArticleTag] = useState('__all__');
  // Votes cast here apply only to the articles they were cast on: new data (a
  // different viewer, or none) shows its own counts and votes in that render.
  const [castVotes, setCastVotes] = useState<{ articles: Article[]; votes: ArticleVotes }>(
    () => ({ articles: data.articles, votes: {} }));
  const articleVotes = castVotes.articles === data.articles ? castVotes.votes : NO_VOTES;
  const [votingArticleId, setVotingArticleId] = useState('');

  const articleTags = useMemo(() => {
    const tags = new Set<string>();
    data.articles.forEach(article => {
      const tag = articleTagLabel(article.tag);
      if (tag) tags.add(tag);
    });
    return Array.from(tags).sort((a, b) => a.localeCompare(b, 'ru'));
  }, [data.articles]);

  const visibleArticles = useMemo(() => filterArticles(data.articles, articleVotes, articleTag, deferredArticleSearch),
    [articleTag, articleVotes, data.articles, deferredArticleSearch]);

  const handleArticleVote = useCallback(async (article: Article, vote: 'like' | 'dislike') => {
    if (!authUser) {
      openPage('/?login');
      return;
    }
    if (subscriptionLoading) return;
    if (!canAccessArticle(article, subscriptionStatus, authUser)) {
      window.alert('Голосовать за эту статью могут только подписчики подходящего режима.');
      return;
    }
    setVotingArticleId(article.id);
    try {
      const result = await submitArticleVote(article.id, vote);
      setCastVotes(previous => ({
        articles: data.articles,
        votes: {
          ...(previous.articles === data.articles ? previous.votes : {}),
          [article.id]: { likes: result.likes, dislikes: result.dislikes, userVote: result.userVote },
        },
      }));
    } catch (err: unknown) {
      window.alert(err instanceof Error ? err.message : 'Не удалось сохранить голос.');
    } finally {
      setVotingArticleId('');
    }
  }, [authUser, data.articles, subscriptionLoading, subscriptionStatus]);

  return (
    <div className="articles-page">
      <SectionBanner title="Подборка статей" subtitle="Гайды, разборы меты и советы по Арене. Статьи открываются на kolodahearthstone.com" />
      <Breadcrumbs items={[
        { name: 'Главная', href: '/', onClick: () => onNavigate('home') },
        { name: 'Подборка', href: '/articles/' },
      ]} />

      <ArticlesToolbar articleSearch={articleSearch} articleTag={articleTag} articleTags={articleTags}
        setArticleSearch={setArticleSearch} setArticleTag={setArticleTag} />

      {loading ? (
        <LoadingSurface label="Загружаем статьи" quiet layout="rows"
          blocksClassName="articles-grid-modern grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map(index => <ArticleCardSkeleton key={index} />)}
        </LoadingSurface>
      ) : visibleArticles.length === 0 ? (
        <div className="articles-empty-modern text-center py-16">
          <BookOpen size={42} aria-hidden="true" className="mx-auto mb-3" />
          <p className="font-hs text-xl">{data.articles.length ? 'Статьи не найдены' : 'Статьи скоро появятся'}</p>
        </div>
      ) : (
        <div className="articles-grid-modern grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleArticles.map((article, index) => <ArticleCard key={article.id}
            article={article} idx={index} authUser={authUser}
            subscriptionStatus={subscriptionStatus} subscriptionLoading={subscriptionLoading}
            onVote={handleArticleVote} voting={votingArticleId === article.id} />)}
        </div>
      )}
    </div>
  );
}
