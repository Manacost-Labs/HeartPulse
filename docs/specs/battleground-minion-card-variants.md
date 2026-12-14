# Spec: варианты существ Полей сражений

> **Moved to hs-manacost.ru (2026-12-14).** The HearthPulse pages this spec
> describes were no longer rendered: each old address answers one permanent
> redirect to its page on hs-manacost.ru
> (`docs/specs/external-page-redirects.md`). The rest of this document is kept
> as the record of how the pages worked; its page tests were removed with the
> pages.

## Objective

На странице существа Полей сражений показать переключатель
«Обычная / Золотая», если в каталоге существует золотая версия карты.
Переключение должно менять изображение, текст эффекта, атаку, здоровье и
ссылку на wiki на данные выбранной записи.

## Tech stack and commands

- React 19, TypeScript 5.8, Vite 6, Storybook 10.
- Test: `tsx tests/battleground-card-variants.test.ts`
- Type check: `npm run lint`
- Storybook: `npm run test:storybook && npm run build-storybook`
- Build: `npm run build`

## Project structure

- `src/features/BgLibrary.tsx` — загрузка и страница карточки.
- `src/shared/ui/CardVariantSwitch.tsx` — общий переключатель версий карты
  (скользящая подложка, роль `radio`) и стопка изображений с плавной сменой.
- `src/features/battlegroundCardVariants.ts` — связь обычной и золотой записей.
- `tests/battleground-card-variants.test.ts` — контракт выбора пары.

## Code style and accessibility

- Использовать существующие цвета, типографику и скругления библиотеки.
- Переключатель — группа `radiogroup` из нативных `<button role="radio">`,
  стрелки переводят выбор. Все версии изображения загружаются сразу и
  сменяются прозрачностью (`--motion-base`), без перезагрузки и сдвига.
- Существо показывает полную карту в обеих версиях: обычную — рендер
  HearthstoneJSON 512 px базового `card_id`, золотую — `golden/<базовый id>.png`.
  Рендеры по `_G`-идентификатору не используются: в HearthstoneJSON их нет, а
  закешированный показывает другую карту (0/4 вместо 2/2 у «Безобидной
  черепушки»). Овальный портрет со стола (`framed`) остаётся запасным.
- Не вычислять золотые характеристики: отображать только значения записи API.
- Не показывать переключатель, если нет ни точной золотой записи с изображением,
  ни золотого рендера в статистике HSReplay (`images.cardGolden` при непустой
  `golden`, см. `battleground-minion-stats.md`). Без золотой записи каталога
  переключатель не показывает характеристики золотой версии.

## Testing strategy

- Unit: поиск золотой записи по базовому `card_id`, включая суффиксы `_G` и `_Gt`.
- Storybook: обычное и золотое состояния, выбор пункта `radio`.
- Browser: архивная страница DBF 106487 на desktop и mobile, консоль и сеть
  без новых ошибок.

## Boundaries

- Always: запрашивать только пару текущей карты через `q`, сохранять обычный
  вариант по умолчанию.
- Ask first: изменение схемы каталога или миграция данных.
- Never: удваивать характеристики или текст эвристикой, загружать весь архив
  ради одной пары.

## Success criteria

- На DBF 106487 видны две кнопки; золотая версия показывает 4/4 и эффект
  +2/+2, обычная — 2/2 и +1/+1.
- Кнопки работают мышью, клавиатурой и сообщают выбранное состояние
  assistive technology.
- Карты без надёжной золотой пары сохраняют прежний вид без пустого переключателя.
