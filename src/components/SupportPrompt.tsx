import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Gift, X } from 'lucide-react';
import './SupportPrompt.css';

const STORAGE_KEY = 'manacost_support_prompt_closed_at';
const INTERVAL_MS = 3 * 24 * 60 * 60 * 1000;
const SUPPORT_URL = 'https://boosty.to/kolodahearthstone';
/**
 * What a reader can press or type into: the pill must never sit on one of these. Focusable wrappers
 * (`tabindex` scroll regions of tables, tab panels) and labels are not controls themselves: counting
 * them would hide the pill over every data table.
 */
const CONTROLS = 'a[href], button, input, select, textarea, summary, [role="button"], [role="tab"], [role="link"]';

/**
 * A control larger than this many pills (a whole article or deck card that is one link) stays usable with
 * a corner under the pill, so the pill does not step aside for it.
 */
const LARGE_CONTROL_PILLS = 4;

/**
 * Whether a control of the page that the pill could hide lies under it: a grid of points over its box is
 * hit-tested, and the topmost element under each point that is not the pill itself decides.
 */
function controlUnder(prompt: HTMLElement): boolean {
  const box = prompt.getBoundingClientRect();
  if (!box.width || !box.height) return false;
  const largest = box.width * box.height * LARGE_CONTROL_PILLS;
  for (const y of [box.top + 1, box.top + box.height / 2, box.bottom - 1]) {
    for (let step = 0; step <= 5; step += 1) {
      const x = box.left + 8 + ((box.width - 16) * step) / 5;
      const under = document.elementsFromPoint(x, y).find(element => !prompt.contains(element));
      const control = under?.closest(CONTROLS);
      if (!control) continue;
      const rect = control.getBoundingClientRect();
      if (rect.width * rect.height <= largest) return true;
    }
  }
  return false;
}

/**
 * How long the page has to stay still before the pill looks under itself again. Each look is 18 hit tests,
 * and a hit test lays the page out: done in every frame of a scroll it made scrolling a long page stutter.
 */
const SETTLE_MS = 150;

/**
 * The collapsed pill steps aside (`data-covering`) while a control of the page is under it,
 * so it never hides a button the reader needs; it comes back once the page moves on.
 * It looks once the page settles, not during a scroll.
 */
function useStepAside(ref: RefObject<HTMLElement | null>, active: boolean): boolean {
  const [covering, setCovering] = useState(false);
  useEffect(() => {
    if (!active) { setCovering(false); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      timer = undefined;
      if (ref.current) setCovering(controlUnder(ref.current));
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(check, SETTLE_MS);
    };
    check();
    // A scroll, a resize, or a press or key that opened something can move a control under the pill.
    const events = ['scroll', 'resize', 'click', 'keyup'] as const;
    for (const event of events) window.addEventListener(event, schedule, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, schedule);
    };
  }, [ref, active]);
  return covering;
}

export default function SupportPrompt() {
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const pillRef = useRef<HTMLElement>(null);
  const covering = useStepAside(pillRef, visible && !expanded);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia('(max-width: 760px)').matches) return;
    try {
      const closedAt = Number(window.localStorage.getItem(STORAGE_KEY) || 0);
      if (closedAt && Date.now() - closedAt < INTERVAL_MS) return;
    } catch { /* storage may be disabled */ }

    const reveal = () => setVisible(true);
    const handleScroll = () => {
      if (window.scrollY < 700) return;
      reveal();
      window.removeEventListener('scroll', handleScroll);
    };
    const timer = window.setTimeout(reveal, 12000);
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  const close = useCallback(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(Date.now()));
    } catch { /* storage may be disabled */ }
    setVisible(false);
  }, []);

  if (!visible) return null;
  if (!expanded) {
    return (
      <aside ref={pillRef} className="support-prompt support-prompt--collapsed" aria-label="Поддержать Манакост"
        data-covering={covering ? '' : undefined} inert={covering}>
        <button type="button" className="support-prompt__trigger" onClick={() => setExpanded(true)} aria-expanded="false">
          <Gift size={16} aria-hidden="true" />
          Поддержать проект
        </button>
        <button type="button" className="support-prompt__dismiss" onClick={close} aria-label="Скрыть предложение поддержки">
          <X size={14} aria-hidden="true" />
        </button>
      </aside>
    );
  }

  return (
    <aside className="support-prompt support-prompt--expanded" aria-label="Поддержать Манакост">
      <button type="button" className="support-prompt__close" onClick={close} aria-label="Закрыть уведомление">
        <X size={15} aria-hidden="true" />
      </button>
      <div className="support-prompt__copy">
        <strong>Манакост держится на вашей поддержке</strong>
        <span>Донат или подписка помогают оплачивать серверы, парсинг статистики и новые инструменты.</span>
        <span>Отсканируйте QR или откройте Boosty.</span>
      </div>
      <a className="support-prompt__qr" href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" aria-label="Открыть Boosty">
        <img src="/ad/donate-qr.png" alt="QR код Boosty Манакоста" width={124} height={124} loading="lazy" decoding="async" />
      </a>
      <a className="support-prompt__button" href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" onClick={close}>
        Открыть Boosty
      </a>
    </aside>
  );
}
