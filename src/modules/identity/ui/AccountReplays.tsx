import { useEffect, useState } from 'react';
import { Film } from 'lucide-react';
import { replayModeLabel, replayResultLabel } from '../../../shared/text/replayLabels';
import { deleteAccountReplay, fetchAccountReplays, type AccountReplay } from '../api/replaysApi';
import AccountSectionHead from './AccountSectionHead';
import './AccountReplays.css';

type Props = {
  /** Loads the list (tests and stories pass their own). */
  load?: typeof fetchAccountReplays;
  remove?: (id: string) => Promise<void>;
  /** Asks before deleting; the browser's own dialog by default. */
  confirmDelete?: (message: string) => boolean;
};

/** A replay's line in the list: mode and result (or place) in Russian. */
export function accountReplayTitle(replay: AccountReplay): string {
  const mode = replayModeLabel(replay.mode, replay.gameType);
  if (replay.kind === 'battlegrounds' && replay.placement > 0) return `${mode}, ${replay.placement}-е место`;
  const result = replayResultLabel(replay.result);
  return result ? `${mode} · ${result}` : mode;
}

/**
 * Replays the player uploaded from the Hearthpulse app (plan 2.2): a link to each and deleting it, after a question.
 * Shown while the account has some, or when the list failed to load (with a retry); they are deleted on their own
 * after 180 days.
 */
export default function AccountReplays({
  load = fetchAccountReplays,
  remove = deleteAccountReplay,
  confirmDelete = message => window.confirm(message),
}: Props) {
  const [replays, setReplays] = useState<AccountReplay[] | null | 'failed'>(null);
  const [error, setError] = useState('');
  const [next, setNext] = useState<string | null>(null);
  const [request, setRequest] = useState<{ before?: string }>({});
  const [pending, setPending] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal, request.before).then(page => {
      if (controller.signal.aborted) return;
      setPending(false);
      if (!page) {
        if (request.before) setError('Не удалось загрузить следующие реплеи. Попробуйте ещё раз.');
        else setReplays('failed');
        return;
      }

      setNext(page.next);
      setReplays(current => request.before && Array.isArray(current) ? [...current, ...page.replays] : page.replays);
    });
    return () => controller.abort();
  }, [load, request]);

  const loadPage = (before?: string) => {
    setError('');
    setPending(true);
    setRequest(before ? { before } : {});
  };
  if (replays === null || (Array.isArray(replays) && replays.length === 0 && !next)) return null;
  const deleteReplay = (replay: AccountReplay) => {
    if (deleting || !confirmDelete(`Удалить реплей «${accountReplayTitle(replay)}» с сайта? Ссылка на него перестанет работать.`)) return;
    setError('');
    setDeleting(replay.id);
    remove(replay.id)
      .then(() => setReplays(current => (Array.isArray(current) ? current.filter(item => item.id !== replay.id) : current)))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Не удалось удалить реплей'))
      .finally(() => setDeleting(null));
  };

  return (
    <section id="account-replays" className="account-section account-tracker-data" aria-labelledby="account-replays-title">
      <AccountSectionHead
        id="account-replays-title"
        icon={<Film size={15} aria-hidden="true" />}
        eyebrow="Hearthpulse"
        title="Реплеи на сайте"
        description="Реплей доступен всем, у кого есть ссылка. Записи хранятся 180 дней."
      />
      {replays === 'failed' ? (
        <p className="account-tracker-data__error" role="alert">
          Не удалось загрузить список реплеев.{' '}
          <button type="button" className="account-button account-button--secondary"
            disabled={pending} onClick={() => loadPage()}>
            Повторить
          </button>
        </p>
      ) : (
        <ul className="account-replays__list">
          {replays.map(replay => (
            <li key={replay.id}>
              <a href={`/replay/${replay.id}`}>{accountReplayTitle(replay)}</a>
              <time dateTime={replay.createdAt}>{new Date(replay.createdAt).toLocaleDateString('ru-RU')}</time>
              <button type="button" className="account-button account-button--secondary account-button--small"
                disabled={deleting !== null} onClick={() => deleteReplay(replay)}>
                {deleting === replay.id ? 'Удаление…' : 'Удалить'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button type="button" className="account-replays__more account-button account-button--secondary" disabled={pending}
          onClick={() => loadPage(next)}>
          {pending ? 'Загрузка…' : 'Показать ещё'}
        </button>
      )}
      {error ? <p className="account-tracker-data__error" role="alert">{error}</p> : null}
    </section>
  );
}
