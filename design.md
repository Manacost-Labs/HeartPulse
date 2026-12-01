---
name: HearthPulse Design System
colors:
  primary: "#8d171d"
  on-primary: "#fff0c8"
  secondary: "#8f536d"
  on-secondary: "#fff0c8"
  background: "#ead6a7"
  on-background: "#30251c"
  parchment: "#ead6a7"
  parchment-light: "#f7e8bf"
  ink: "#30251c"
  ink-muted: "#735e49"
  wood: "#2e160b"
  wood-soft: "#5f371d"
  arena-red: "#8d171d"
  arena-red-dark: "#5d0d13"
  battlegrounds-violet: "#8f536d"
  battlegrounds-violet-dark: "#3d2335"
  battlegrounds-violet-deep: "#2a1725"
  accent-gold: "#d9ab49"
  accent-gold-bright: "#efc96f"
  positive: "#2f7a3e"
  negative: "#a33a3a"
typography:
  display:
    fontFamily: HSDisplay
    fontSize: 32px
    fontWeight: "700"
    lineHeight: 38px
    letterSpacing: 0em
  body:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: "400"
    lineHeight: 24px
    letterSpacing: 0em
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 8px
  lg: 12px
  full: 9999px
spacing:
  base: 8px
  xs: 4px
  sm: 12px
  md: 24px
  lg: 40px
  xl: 64px
  gutter: 16px
  margin: 24px
---

# HearthPulse Design System

> This is the visual source of truth for `arena.hs-manacost.ru`. Read it before changing UI. Preserve product behavior, data loading and protected animations unless a task explicitly asks for functional changes.

## Product Direction

HearthPulse is a Hearthstone statistics product presented as a readable game compendium. The interface uses real Hearthstone materials without copying the game client: continuous parchment for content, a red textured navigation rail, wood for separators and frames, and one restrained accent per game mode. Cold white, milk-white and blue-white page backgrounds are never valid: every exposed page surface must be parchment, wood, red tavern cloth or the assigned game-mode material.

The design must feel authored and useful, not like a collection of unrelated rounded dashboard cards.

Primary goals:

- One continuous page canvas and one predictable content width across routes.
- Data remains fast to scan during a draft or Battlegrounds game.
- Real card, class and hero assets carry most of the visual energy.
- Decorative assets frame information; they never reduce legibility or steal interaction space.
- Existing filters, lightboxes, tier grids, drag/drop builders, exports and media behavior remain intact during visual passes.
- Deck-builder pages keep parchment only on the outer page canvas. Their framed work surface is red tavern cloth, and class choices use real crests inside profile-like deck frames rather than light dashboard cards.

## Material And Color Tokens

| Role | Value | Usage |
|---|---|---|
| Parchment | `#ead6a7`, `#f7e8bf` | page canvas, quiet panels |
| Rail red | `--arena-rail-red` (`#741a1a`) | the average tone of the red rail texture. It is the `html` background: what a rubber-band bounce, a scroll lock or an unpainted gap shows behind the page, which begins and ends with a red rail. It is also the `theme-color` (`apps/public-web/app/layout.tsx`), so the phone's status bar and the top bar read as one band. A token, never a light blue or white colour |
| Ink | `#30251c` | primary text |
| Muted ink | `#735e49` | descriptions and metadata |
| Wood | `#2e160b`, `#5f371d` | rules, frames, depth |
| Arena red | `#8d171d`, `#5d0d13` | Arena headings and active controls |
| BG violet | `#8f536d`, `#3d2335`, `#2a1725` | Battlegrounds headings, active controls, builders |
| Gold | `#d9ab49`, `#efc96f` | icons, tiny highlights, selected details |
| Positive data | `#2f7a3e` | good metrics only |
| Negative data | `#a33a3a` | bad metrics and errors only |

Gold is not a general panel fill. Use it for small accents, asset-native details and important selected states. Large surfaces stay parchment, red, violet or dark wood.

### Typography

| Token | Value | Usage |
|---|---|---|
| `--font-display` / `--font-hs` | `HSDisplay`, fallback serif | brand logo, headings and tier labels; never menu text (the menu is Inter) |
| `--font-body` | `Inter`, sans-serif | descriptions, filters, tables and metadata |

- Display type is expressive; body copy stays plain and compact.
- Uppercase is limited to kickers and small section labels.
- Long labels must use `min-width: 0` and wrap or truncate intentionally.

## Canonical Assets

| Asset | Purpose |
|---|---|
| `/wallpaper/arena-parchment-v2.webp` | continuous page material, always through `var(--arena-parchment-texture)`; the newsletter keeps `arena-parchment.jpg` |
| `/wallpaper/arena-rail-red.jpg` | fixed red navigation rail |
| `/wallpaper/main-page-rail-border.png` | major Arena and Battlegrounds wooden frame |
| `/wallpaper/deck-border.png` | compact dark frame for short profile statuses and BG hero media cards |
| `/wallpaper/wiki-battlegrounds-skin.webp` | Battlegrounds outer frame |
| `/wallpaper/battlegrounds-bartender-header.webp` | Battlegrounds title sign |

Do not hotlink these assets from wiki.gg in runtime CSS. Keep optimized local copies in `public/`.

## Layout Architecture

The app has two navigation contexts that share historical class names:

1. **App shell** in `src/app/shell/PublicPageShell.tsx` and `PublicNavigation.tsx`: desktop fixed sidebar at `1024px+`; mobile sticky topbar and fixed drawer below it. The drawer is a native popover kept closed in the server HTML, so its toggle and links work before hydration; every drawer link closes it as the page leaves.
2. **Legacy/tab shell** in deferred components: any `.arena-mobile-*` rule for this shell must stay scoped below `.arena-main`.

Never add an unscoped duplicate `.arena-mobile-*` rule. The App drawer must remain `position: fixed`; an inline dropdown may use `position: absolute` only inside a positioned parent.

The public menu is organised by what the reader plays or does, not by tool type. Search is the header field (`/` or Ctrl+K). The sidebar always shows one flat list under the logo: the **mode switch**, **Главная**, then every item of the current mode (the same order in the drawer). There are five modes: **Стандарт** (Мета, Матчапы, Архетипы, Фан-колоды, VS Gold, Карты, Конструктор колод, Патчноуты), **Вольный** (the same pages opened in the Wild format: Мета, Матчапы, Архетипы, Фан-колоды, Карты, Конструктор колод, Патчноуты; no VS Gold; the format is in the address, `?format=wild`, so the page's format buttons and the menu are one state), **Арена**, **Поля сражений** (the strategy and tier-list builders are ordinary items) and **Сообщество** (Подборка, Таблицы лидеров, Стримеры, Конкурсы, Галерея, Косметика, Архив гайдов). The administrator panel sits alone at the bottom of the list and only for administrators. The mode switch is a small banner button, 76 px high (80 px in the drawer), built on a native `<details>`, so it opens without JavaScript: the art of the current mode (`/menu/banners/<mode>-face.webp`, 520×160, `object-fit: cover`) under a darkening in the sidebar's colour, the mode emblem, eyebrow «Режим», the mode name (Inter 700, 19 px) and a round gold chevron that turns when the panel is open; thin gold frame, on hover and focus the art grows by at most 6 % and the frame lightens. It opens a panel of five banner cards (painted art from a `srcset`, the mode emblem at 44 px standing on the art without a backing, name, one line of description over a shade that covers only the lower part of the card, a gold «Текущий» badge on the current mode, a gold frame with a soft glow on that card): right of the sidebar with its top level with the button, five in a row from 1360 px, three and two (the second row centered) below, and inside the drawer under the button as one column of wide rows at least 88 px high with the strip `<mode>-face.webp` behind the emblem, name and description and «Текущий» on the right. The panel appears from the button (opacity and scale 0.98→1, 200 ms) and its cards one by one 40 ms apart; a hovered or focused card rises 4 px, its art grows to 1.06 over 420 ms, the frame turns gold and a band of light crosses it once; a press scales it to 0.985. Only `transform` and `opacity` move, and with `prefers-reduced-motion` nothing moves, the frame only changes colour. In the rail the button shows the emblem alone and its face art is not requested. Each banner is a plain link to the mode's main page (Стандарт `/standard/meta/`, Вольный `/standard/meta/?format=wild`, Арена `/classes/`, Поля сражений `/heroes/`, Сообщество `/articles/`). Escape, a press elsewhere, focus leaving or choosing a banner closes it. The lists of all five modes are in the server HTML of every page and CSS shows one: the page's own mode (a Standard page that `?format=wild` turns into Wild is marked by the head script, not the server), else the last chosen one (`localStorage` `hp:nav:mode`, written to `<html data-nav-mode>` by the head script before first paint), else Standard. The compact rail shows the current mode's icons only; its mode button is the mode emblem and opens the same panel. The art of the five faces is in the server HTML but `loading="lazy"` inside a `display: none` box, so the browser fetches only the visible face. The menu never scrolls horizontally (`tests/next-menu-overflow-browser.test.mjs`).

### Page Width

- Standard data and editorial pages: one open parchment surface, `max-width` around `1280–1320px`.
- Builders use the full width left after the `252px` desktop rail. Their decorative BG frame is `20–28px` with only `8–12px` inner breathing room; never spend the same wide inset twice as both border and padding.
- Do not create route-specific narrow wrappers without a content reason.
- Do not restore the old independent rounded parchment block around every page.

### Responsive Rules

- App shell switches at `1024px`; compact layout must be verified at `390px`.
- On mobile Arena data routes, only the route root paints the parchment texture; workspace, main and open content stay transparent to avoid stacked iOS compositing and dark rectangular bands.
- No horizontal page scrolling at `390px`.
- Touch targets are at least `42px`, preferably `46px`.
- Long filter rows wrap or scroll locally; they never widen the document.
- Hover-only information must not be required to use the site.
- A locked subscription route is a single access panel on mobile; never leave a dimmed, scrollable data preview behind it.
- Mobile profile badges use their real container width and a normal grid. Negative margins or calculated over-width hacks are not valid.

## Shared Surface Language

- Parchment is a material, not a flat beige color. Use the local texture plus a translucent gradient for readability.
- Wood separators are thin (`4–6px`) and appear at major section boundaries.
- Most content sections are nearly square (`4–8px` radius), with a quiet neutral border.
- Do not use colored vertical inset rails or left-border accent strips on BG content panels, cards or directory entries. They read as generic dashboard decoration rather than Hearthstone material.
- Separate major BG regions with the canonical wooden frame assets or a horizontal wooden rule; use spacing and quiet neutral borders inside those regions.
- Avoid a grid of identical large rounded cards. Use grouping, rules, typography and spacing first.
- Shadows are warm, soft and sparse. No dirty gray halos behind raw card art.
- Card art, hero portraits, mana gems and rarity assets are never recolored by CSS filters.

### Constructed Deck Rows

- Read-only deck rows reproduce the vendored [`Zulut30/hsreplay-deck-view`](https://github.com/Zulut30/hsreplay-deck-view) snapshot at commit `a2860ee286e4f85adbbaf007003bfcab23800318`; local redesigns of the tile are not valid.
- Preserve the upstream `.hsrdv` markup contract. Its unscaled reference geometry remains `486px` list width, `62px` row, `62px` rarity/mana block, `44px` count block and artwork ending `40px` from the right when the count block is present.
- Rarity colors are the upstream values: free/common `#858585`, rare `#315376`, epic `#644c82` and legendary `#866027`. Copy counts and the legendary star use `#f7db48`.
- Card art is a real `<img>` with `object-fit: cover`, followed by the upstream `65deg` dark fade. Do not add masks, mana-crystal PNGs, forged frames or class tinting to read-only rows.
- Count `2+` is shown in the right count block; a one-copy legendary uses the gold star. Card names remain one line with the upstream black outline.
- Every non-interactive `DeckListView` uses one shared compact profile on archetype galleries and details, Fun Decks, meta deck composition and constructed-card details: `25px` rows and rarity blocks, an `18px` count block, a `16px` artwork offset and `4px` name inset. Compact card art covers 90% of its frame and is anchored to the right, so the pale left edge present in some upstream HearthstoneJSON tiles remains beneath the opaque fade instead of appearing as a vertical strip.
- Multi-column archetype galleries initially show the first five rows; an explicit `44px` control expands or collapses the complete deck without discarding cards or hiding the copy action. Fun Decks remain the complete six-column comparison: every main-deck and sideboard entry is visible and no reveal control is used. Their default order is newest `firstSeenAt` first, with an optional fun-score order, a visible dataset refresh time and a “Новая” badge for entries added within 72 hours of that refresh.
- The interactive deck builder may keep `44px` rows solely to preserve its controls, while retaining the same HSReplay visual structure.

## Statistics And Data Visualization

Use the shared `src/shared/ui/analytics/` surfaces for charts and tables.
Keep one quiet parchment card per chart, a visible title, labelled units and
tabular numerals. Use solid violet, green, blue and gold series colours rather
than gradients. Percentage bars use a stated 0–100% scale; sample counts never
acquire a negative axis. Average Battleground placement uses the 1–8 scale.

Dense histories show one selected marker. Missing observations break the line;
numeric turn gaps keep their distance. Pointer and range controls share the
selected value, and the range remains available to keyboard users. Charts fit
the viewport with readable text; wide tables scroll inside a labelled region.

Chart headers expose PNG and SVG downloads. The exported image includes its
title, units, selected observation when available and HearthPulse attribution.
Tables offer CSV with the export scope stated; native tables preserve their
existing server sorting and pagination. The meta map labels its selected point
and provides a selector and a popularity filter to reduce crowded clusters.

## Navigation

- Desktop rail uses red texture, a compact HearthPulse fire-mark, quiet gold duotone icons and expressive cream text.
- Menu art is painted, not drawn in the browser: a WebP icon per item and per mode emblem in three sizes (`public/menu/icons/<id>-{40,80,120}.webp`, `mode-<mode>-…`), shown at 40 px (the emblem at 48 px) as an `<img>` with a width-descriptor `srcset` (`40w, 80w, 120w`), a `sizes` equal to the slot, explicit width and height, `loading="lazy"`, `decoding="async"` and an empty `alt`, so a 1x screen takes the 40 px file (the emblem the 80 px one) and a 2x screen the 80 px one; the ids are listed in `src/app/shell/menuArt.json` and `tests/routes.test.ts` rejects an item or mode without its files. The icons already carry their own soft shadow, so nothing is drawn around them: no plate, border or filter except the hover `scale(1.08)` with `brightness(1.12)`. Origin: the silhouettes are Material Symbols (Apache-2.0), the material («мягкое золото»: a flat silhouette with a soft light-to-warm gold gradient, a hint of volume on its edges and a soft shadow; no outline, metal, facets or relief) is rendered by `render_soft` in the team script `render_art.py`, and the S of both «Тир-лист» items is set in Inter at weight 850; the tier marks come from the same script but keep a thin dark-brown outline, which they need for contrast on parchment; the banners are painted art per mode in two sizes (`public/menu/banners/<mode>-440.webp`, 440×616, and `-571.webp`, 571×800) plus the wide face strip `<mode>-face.webp` (520×160). Menu text is Inter 600 at 17 px (mode names 20 px / 700), cream `#fbefd5`, so the icon stays the accent; rows are at least 52 px (56 px in the drawer) with a 4 px gap. The current item sits on an embossed plaque (gold hairline, lit top edge, dark lower lip) with a gold bar on the left.
- Active link uses a darker red field plus a gold left rule; it must stay readable without glow.
- Profile badge stays in the Hearthstone deck frame.
- Mobile uses the same red material, a compact brand and a burger/X button with `aria-expanded`.
- Opening the mobile drawer locks the document at its current scroll position; the login entry uses a compact inset-gold border rather than an oversized card-art frame.
- Navigation structure: Home, then Standard and Wild, Arena, Battlegrounds and Community groups, then the administrator panel (see Layout Architecture). Item ids and paths are fixed; a new page joins the group of the mode it belongs to.
- A page outside the menu that belongs to a mode shows that mode and never marks «Главная»: a mode hub (`/standard/`, `/wild/`, `/arena/`, `/battlegrounds/`) highlights no item, the deck pages of Standard and the weekly meta reports sit under «Мета» (`routing/navigationPlace.ts`).
- The header search shows the short «Поиск по сайту» instead of its placeholder below 640 px, and no `Ctrl K` hint on a touch screen or a phone.
- The «Поддержать проект» pill appears on desktop after 12 s or a screen of scrolling, is dismissed for three days, and steps aside (fades out, not clickable) while a button, field or link no larger than four pills is under it, so it never hides a control; a corner of a whole-card link (an article or deck card) does not count.
- The public footer is global to `.arena-app-shell`: every route uses the same red tavern cloth, wooden top rule, cream links and muted gold legal copy. Route-specific footer skins are not valid.

## Home Page

- The home page is a utility dashboard, not a promotional landing page. Start with live freshness, the current Arena leader, data-source count and direct actions; avoid oversized slogans, quotes and repeated explanatory copy.
- Keep the first viewport compact enough to expose the beginning of the product directories on a typical laptop. The live class summary reads as a small tavern scoreboard, not a decorative orbit.
- The first screen uses `/wallpaper/home-paladin-hero.webp` as a masked character mural behind the live Arena scoreboard. Keep the face and hammer clearly visible beside the class board with a left-biased desktop composition, preserve the red text field, and never place essential copy directly over the artwork. On narrow screens the mural becomes a short panorama between actions and live rankings.
- Do not repeat freshness, source count and leader data in a separate footer strip inside the hero; the label and live ranking already communicate that context, so the wood frame should close directly below the main composition.
- After the quick index, show **Latest articles** first, then the **Battlegrounds directory**, then the **Arena directory**. Each directory links directly to the work users can perform in that mode.
- The directories and the FAQ are static links and text and render with the page: every heading the quick index links to is in the document before any script runs, and no placeholder reserves a guessed height for them.
- Do not restore the removed home “Мета в цифрах” aggregate: class leaders, best cards and legendary groups already have dedicated pages and made the home unnecessarily long.
- Use the canonical wood frame for the hero spotlight and major directory boundaries. Internal rows stay quiet and readable; do not add generic colored side rails or a grid of white dashboard cards.
- The live class board is the Arena's while the H1 names the site's meta, so its caption says so first («Арена: топ классов») and its link is «Рейтинг классов Арены». Win rates on the home page are ru-RU with one decimal (`53,4%`, `60,0%`).
- Each directory sign is the bartender sign asset used as a mask (twice, the asset is a ~66% opaque stamp) over dark wood, with the mode's plate behind the text: BG violet for Поля сражений, Arena red for Арена; the kicker and title never sit on bare parchment. Every tile of a directory has one look (HSDisplay title, Inter description, one padding, no fixed height); in the two-column layout an odd last tile spans the row.
- On mobile, directories stack before articles and community content, and the page never gains document-level horizontal scrolling.

## Profile

- The profile header is a wood-framed red reliquary with the local tavern artwork visible through a dark red readability veil.
- Its route plaque always reads `Профиль`, independent of the previously open game mode. The profile route must not inherit `arena-app-battlegrounds` or another stale surface class.
- Align the local tavern artwork to the top edge on desktop so the bartender's face remains visible; balance the left column with a centered `96–110px` avatar instead of adding unrelated filler decoration.
- Statuses may use the horizontal `/wallpaper/deck-border.png` asset because their short labels fit its proportions.
- Settings and subscription panels use the larger wooden rail frame; form controls themselves stay plain parchment for readability.
- Subscription sources and winner entries may use the smaller deck frame, but ordinary rows remain unframed so the page does not become visually noisy.
- Profile decoration never changes authentication, subscription checks, contest history or form behavior.

## Arena Pages

- Arena uses red as its mode accent.
- Main titles and important summaries may sit inside a red framed panel.
- Filters remain parchment with red selected states.
- Tier grid, source switching, card preview, lightbox and export behavior are protected.
- The tier list, classes and legendaries pages end with their data: no explanatory block, FAQ, chart disclosure or note below it (owner rule, 2026-11-19).
- Pages carry no explanation text; under the H1 there is at most one line (data freshness and source). No slogan that repeats the H1, no paragraph that retells the interface.
- A guest's open data is the page's content from the first screen (`/tierlist/`, `/classes/`): no gate or dimmed preview over it, the same HTML for everyone. A paid value is shown as a lock in the data itself, not as a separate block: a hatched closed column with a dashed red lock button («Ещё») in the table head, and dashed lock chips among the filters. A tap opens the subscription offer and keeps the page address (class included). A subscriber's full view replaces the open one only once its data has loaded. The same dashed red lock is the one on the legendaries page.
- The open tier list groups cards by tier under the site `TierBadge` (one mark per tier group, never one per card row); its columns keep their headings whole at 360 px («Винрейт, %», «Выбор, %»), and a table never scrolls sideways.

## Battlegrounds Pages

Battlegrounds uses the shared parchment canvas with dusty violet as the mode accent.

The root hook is `.arena-app-battlegrounds`. Route roots use:

- `.bg-heroes-page`
- `.bg-hero-detail-page`
- `.bg-library-page`
- `.bg-library-detail-page`
- `.bg-tier-list-page`
- `.bg-builder-page`

BG-specific styles live in `src/battlegrounds-parchment.css` and must stay scoped below `.arena-app-battlegrounds`.

### Heroes

- Hero tiles use a quiet parchment field so portraits stay dominant.
- Average placement and pick rate have separate, readable treatments.
- Search and tier counts are compact.
- The heroes introduction keeps one wooden divider below the title, then combines metric guidance and search in one quiet parchment tool panel without decorative bottom rails.
- Related-card and hero-power reveals are protected interactions.
- Hero details use a clear three-level asset hierarchy: the identity dossier uses the full `/wallpaper/main-page-rail-border.png`, primary ledger sections use its thin border slice, and hero-power/companion cards use `/wallpaper/deck-border.png`. Do not frame every chart row or minor statistic.
- The identity dossier uses dark aubergine/walnut surfaces with cream copy and gold metadata; cold white and blue cards are not valid inside this hierarchy.
- Long hero, hero-power and companion names use balanced wrapping with `overflow-wrap`; descriptions remain fully readable and are never line-clamped merely to equalize card heights.
- Hero detail charts may use violet-to-gold data bars; chart meaning must remain distinguishable.
- Gallery, soundboard and hero-power media lightboxes keep keyboard and close behavior.

### Library, Creatures And Spells

- Section switcher, pool state and filters share parchment controls with violet active states.
- The library directory and filters form one tavern catalogue: `main-page-rail-border.png` supplies the timber frame, `arena-rail-red.jpg` supplies the restrained red cloth, and parchment remains the reading surface. Avoid stacked white dashboard cards and repeated loose bottom rails.
- Library mechanic labels are normalized before rendering: `BACON_REFRESH_TOOLTIP` → `В следующих обновлениях`, `BACON_BLOOD_GEM_TOOLTIP` → `Кровавые самоцветы`, `BACON_ACTIVATE_TOOLTIP` → `Активация`, and `IMMUNE` → `Неуязвимость`; `BACON_PASS_TOOLTIP` and `SECRET` are hidden from filters and card metadata. The open card page (`server/battlegroundLibrarySeoRoutes.ts`) follows the same labels; any other raw token is not shown.
- Card names sit on small parchment captions; card images remain visually unboxed.
- Golden card reveal is protected: base card moves left and golden layer appears to the right on pointer hover/focus.
- Do not change golden image fallback order, `opacity`, `translate` or event behavior while restyling.
- Detail pages retain statistics, round charts, wiki links, similar cards and strategy links.
- Card detail pages use the canonical timber rail around the identity dossier and thin timber slices around major statistic/related-content ledgers. Their inner fields are honey parchment, never cold white; long card names, group labels, source labels and metric values must wrap inside `min-width: 0` containers.
- Archive pagination uses the same active violet treatment as the current pool switcher.

### BG Tier List

- One timber-framed section under the banner holds the whole tool: a segmented list switcher (Существа / Стратегии / Заклинания / Аксессуары) with a one-line status (count, source, refresh time), then a single filter row. Secondary filters (tavern tier for minions, player rating and period for trinkets) sit behind one toggle whose label summarises their current values. Components: `TierListToolbar`, `TierListChoices`, `TierListChoice` in `src/modules/battlegrounds/ui/TierListToolbar.tsx`.
- Dusty violet (`--bg-violet-dark` fill, `--bg-violet` focus and highlight) marks only the selected state; idle controls and cards stay parchment. No cold white or blue surfaces.
- Tiers are separated by `--arena-paper-line`, not boxes, and are marked with the site `TierBadge` (a painted image from `/tier-marks/`, see `assets.md`); the badge and the tier's count sit in a sticky left column on wide screens and above the entries on phones.
- Minion and spell cards show the art, the name, the ranking metric (influence for minions, average place for spells) and at most two supporting numbers. No chips, no English labels, no tavern number (the art shows it).
- Strategy cards keep the title, one meta line (archetype · average place · games · difficulty) and the key/extra card thumbnails.
- The trinket table is a parchment ledger: one header per tier, no per-cell captions while the header is visible, numbers plus the 1–8 placement chart. Phones get compact captions under each number.
- On phones the switcher becomes 2 × 2, the race filter scrolls inside its own row, and the page never scrolls horizontally.
- Every rank entry has an explicit themed hook; styling must not depend on `:last-child`, visible limits or whether a “show more” control is present.
- Tier card click/lightbox behavior and URL state (`list`, `source`, `size`, `mmr`, `timeRange`, `view`, `strategy`, `q`) are protected.
- Raw card images remain large enough to recognize and are not filtered.

### Builders

- Strategy and tier builders sit inside `/wallpaper/wiki-battlegrounds-skin.webp`.
- The work canvas stays dark for drag/drop contrast, using aubergine, brown, muted gold and parchment text.
- On wide screens, reserve roughly `32%` for the searchable library and the remaining width for the canvas/tier rows. The canvas must stay at least `620px` high and should read as a broad workbench rather than a narrow portrait column.
- Annotation tools respond to the canvas container: below `860px` of canvas width they move into a wrapped horizontal rail below the board, freeing the full board width.
- Restyle through CSS variables and wrapper surfaces first.
- Do not edit legacy drag/drop, compression, export, canvas or ordering JavaScript during a design-only task.
- Verify card library mount, drag/drop target, PNG/WebP buttons and mobile overflow after every pass.

## Patch Notes

`/standard/patches/` is a reading page, not a dashboard. Two newest patches, each an `h2` (HSDisplay, large) with a wood rule, each game mode an `h3` on a thin rule. A changed card is one parchment panel with a quiet border: the card before (`До`), an arrow, the card after (`После`) and between them short plates of the change («Мана 9 → 10», «Тир 4 → 5»). The pictures carry the page: 404×558 archived renders, two pairs in a row on wide content, one pair per row below, and on a phone the two pictures side by side (about 45 % each) with the plates under them. Small text is Inter; there is no search, filter, contents, version switcher, accordion or per-card menu, and no new decorative icon. Direction is the colour of the new value plus text for assistive technology, never colour alone.

## Lightboxes And Hover Details

- Backdrops are dark and lightly blurred.
- Every content lightbox—Arena cards, deck cards, BG strategies, BG hero media and gallery art—uses the canonical timber rail over red tavern cloth with cream/gold copy. Plain white, transparent and black modal panels are not valid; a dark wine inner art stage is allowed when it improves artwork contrast.
- Stats rows are compact, high contrast and use metric color only for meaning.
- Card art has no extra fake frame unless the canonical asset supplies it.
- Mobile order is art first, stats second; both are compacted to the viewport instead of adding modal scrolling.
- Arena card lightboxes must fit the complete card and all statistic rows inside `100dvh`; the modal shell itself must not require scrolling.
- Every drawer and content lightbox locks both the root document and the iOS body at the current scroll position, then restores that exact position on close. Only the modal panel may scroll locally.
- Hover tooltip stays `pointer-events: none` and never becomes the only source of information.
- Every viewer of pictures (gallery art, the media of a card page) is the shared `MediaLightbox`
  (`src/components/ModalSurface/MediaLightbox.tsx`) on `ModalSurface zoom`; a new picture viewer
  passes it items instead of building its own markup. It opens from the pressed thumbnail and closes
  back into the thumbnail of the picture on show, and has a counter («3 из 24»), the labelled buttons
  «Предыдущая картинка» and «Следующая картинка», the caller's own actions beside «Закрыть» (the
  gallery's «Скачать»), and a caption of one fixed height so that paging never resizes the stage.
  Dialog name and the «Картинка 3 из 24: <название>» announcement follow the picture on show; the
  neighbours of that picture are mounted beside it and preloaded.
- Its gestures are Pointer Events on the stage (`touch-action: none`): a swipe sideways pages, a swipe
  down closes (the picture follows the finger and the backdrop dims in proportion; a long or quick
  pull closes, a short one settles back), a pinch zooms from fitted to the file's natural size (never
  less than 2×), a double tap or double click zooms in at the point and back, and a zoomed picture is
  dragged within its edges and is not paged by a swipe. A tap beside the picture closes. Keys: ← →
  page, `+` `-` zoom, `0` fitted, Esc closes; Tab stays inside the dialog and the focus returns to the
  thumbnail that opened it. The arithmetic is `mediaLightboxGestures.ts` (property-tested).

## Motion And Protected Interactions

Protected behavior includes:

- Arena card hover and lightbox transitions (the Arena tier list's
  `card-modal-shell`). The shared content lightboxes on `ModalSurface zoom`
  open with a zoom from the pressed thumbnail and close back into it
  (`docs/specs/public-client-navigation.md`, modals).
- `MediaLightbox` motion: a page turn by a button or a swipe slides the picture track by
  `--motion-base` scaled to the distance left (never under `--motion-instant`), the ← → keys turn
  the page at once, a double tap zooms over `--motion-base` and a key or wheel zoom is instant; a
  drag, pinch and pan write `transform` straight to the picture, nothing else is animated, and
  `will-change` is set only on a picture that is zoomed or being dragged. Under `prefers-reduced-motion` a swipe is read but does not
  carry the picture, a page turn and the closing only fade (`--motion-fast`), and no picture flies.
- Battlegrounds related-card and hero-power reveals.
- Golden card base/golden two-layer animation.
- Builder drag/drop, canvas placement and export.

Rules:

- Take every duration, delay and easing from the motion tokens in
  `src/styles/tokens.css` (`--motion-instant` 90 ms, `--motion-fast` 140 ms,
  `--motion-base` 220 ms, `--motion-slow` 360 ms, `--motion-stagger`,
  `--motion-ease`, `--motion-ease-exit`). Endless loops and the protected
  interactions above keep their own timing; `tests/motion-tokens.test.mjs`
  enforces the rest.
- A page enters once, on a load that no view transition animates: the
  frame and the page header are in place at once, and the sections under
  the header rise by `--motion-rise` one step apart. Never animate the
  page header or another likely largest paint: Chrome records LCP only
  when an animation on that element ends. Mark such a section (the intro
  text of the arena pages, the meta filters on a phone) with
  `data-page-still`. A navigation between pages fades through with the same
  rise at a quicker tempo (old page out over `--motion-instant`, new page in
  over `--motion-fast`). Do not add separate entrance choreography to a
  page; the home page is the one exception. The card, cosmetics and
  articles pages (`.constructed-cards`, `.cosmetics-page`, `.articles-page`)
  skip the rise, because their largest paint is a picture inside a section;
  the first article card also skips its card entrance.
- Content cards (home article and directory cards, article, guide and
  legendary cards) share one hover: they rise by `--motion-lift` at
  `--motion-fast`, a card picture grows to `--motion-zoom` at
  `--motion-base`, the lift sits inside `@media (hover: hover)` so a tap does
  not leave a card raised, and keyboard focus (`:focus-visible`, or
  `:has(:focus-visible)` on a card holding several controls) raises it the
  same way next to its focus ring. Game-card hovers (arena tier cards, the
  card gallery, legendary thumbnails) keep their own motion.
- Menus, the drawer, navigation groups and FAQ answers drop in from their
  trigger by `--motion-drop` over `--motion-base` and fold away over
  `--motion-instant` with `--motion-ease-exit` where they stay in the page
  (transitions with `@starting-style` and `allow-discrete`); a menu that
  mounts on open uses the shared `surface-enter` keyframes.
- No endless animation on a page banner or other always-visible decoration:
  an idle page draws no frames.
- Scripted scrolling asks `preferredScrollBehavior()`
  (`src/shared/ui/scrollBehavior.ts`) instead of passing `'smooth'`, which
  would override the reduced-motion rule.
- Data loads behind one loading state, `LoadingSurface` from
  `src/shared/ui/LoadingSurface.tsx` (legacy markup: `.skeleton`): a polite
  `role="status"` with its label (`Загружаем …`), placeholder blocks shaped
  like the content, and the owning surface's class reserving the content's
  size. Its only motion is `loading-pulse`, an opacity pulse on the blocks
  timed by `--motion-loop`, static under reduced motion. Do not add page
  spinners, shimmers that move `background-position`, or plain «Загрузка…»
  text; spinners stay inside controls (search fields, buttons) and modals.
- Data that replaces a loader after the page has painted arrives once: a fade
  and a rise by `--motion-rise` over `--motion-base`, neighbours a
  `--motion-stagger` step apart (`RouteTransition`), or by opacity alone
  (`.data-surface.data-arrive`), and stays on screen,
  dimmed and `aria-busy`, while it refreshes. Never on a header, a likely
  largest paint (the card and cosmetics grids) or content the server already
  rendered; public data the page can read anonymously is server-rendered and
  shows no loader at all.
- Prefer `opacity`, `translate`, `transform` and background-position.
- A locked paywall preview never animates: `PaywallGate.css` stops the
  `.skeleton` pulse and Tailwind `animate-*` loops inside it, so a loader
  there takes a class, not an inline `animation` style.
- Do not add permanent `will-change` to repeated cards.
- Honor `prefers-reduced-motion` by shortening transitions, not by breaking state changes.
- A visual pass should add semantic root hooks rather than rewriting component state.

## Accessibility

- Active filter buttons expose `aria-pressed` where appropriate.
- Focus-visible states must be at least as clear as hover states.
- Color is never the only signal for a metric or selected control.
- Decorative title frames do not replace real headings in the DOM.
- Images keep meaningful `alt` text; decorative icons use empty alt or `aria-hidden`.

## Performance

- Reuse local compressed textures; do not add large remote runtime backgrounds.
- Keep route-heavy BG code deferred: guests on a gated BG route load the gate,
  not the paid view or its stylesheet (`apps/public-web/ui/lazyBattlegrounds.tsx`).
- While access is checked, a gated page holds the gate's height
  (`PaywallPending`), and a paid view keeps it while it mounts
  (`.arena-paid-view`), so the footer does not jump when the gate or the paid
  view arrives.
- Avoid `content-visibility: auto` on visible grids; it breaks full-page and mobile paint.
- Every `content-visibility: auto` row or card carries `contain-intrinsic-size: auto <median content height>` per breakpoint, measured in the browser. An estimate that is too small makes the page grow, and the scrollbar jump, as the list is scrolled; without `auto` the box snaps back to the guess when it scrolls away.
- Do not add JS for effects achievable in CSS.
- Editorial covers load a `/api/article-cover?w=` WebP variant through
  `srcset` and a measured `sizes`. Only the first `/articles/` cover, the
  phone LCP, is `loading="eager"` with `fetchpriority="high"`; every other
  cover, including the home teasers, stays lazy.
- Run `npm run budget:next` when changing bundles or adding assets.

## Primary Files

- `STABILIZATION.md` — measurable reliability baseline, route/access inventory, SLOs and Definition of Done.
- `assets.md` — portable design guide and the complete production-URL asset catalogue for integrations.
- `src/app/shell/PublicPageShell.tsx` — page shell, navigation and route-level root classes.
- `src/index.css` — base shell and navigation.
- `src/parchment-theme.css` — shared Arena/editorial parchment system.
- `src/battlegrounds-parchment.css` — scoped Battlegrounds skin.
- `src/features/Battlegrounds.css` — protected BG interaction animations.
- `src/features/Battlegrounds.tsx` — hero, tier and builder routes.
- `src/features/BgLibrary.tsx` — library, creature/spell lists and detail pages.
- `public/bg-legacy/strategy-builder.gridfix2.css` — legacy builder presentation only.

## QA Checklist

1. `npm run lint`.
2. `npm run build:next` (the pages) and `npm run build` (static root and server). `build:static` empties its output directory and refuses any existing directory that is not an earlier static root.
3. Desktop screenshot at `1440px` and mobile screenshot at `390px` for every changed route family.
4. Confirm `document.documentElement.scrollWidth === innerWidth` at `390px`.
5. Heroes: search filters results; hero hover still changes the media layer; detail media opens/closes.
6. Library: filters work; card navigation works; golden hover layer reaches visible opacity and translates independently.
7. BG tier list: list/source/filter state and lightbox still work.
8. Builders: mount contains cards, drag/drop target exists, PNG/WebP buttons exist, no document overflow.
9. Inspect console errors; mocked API failures used for fallback QA are expected and must be identified as such.
10. Never deploy during a GitHub-only task. Push the feature branch and update the existing PR.

## Known Pitfalls

1. Unscoped `.arena-mobile-menu` rules previously placed the App drawer thousands of pixels below the viewport.
2. Global text-color overrides can make tier letters and metric pills unreadable; components with colored backgrounds own their foreground.
3. CSS filters damage mana, rarity and card assets.
4. Broad surface selectors must stay below route root hooks.
5. Existing `dist/` may be owned by the production user; do not delete or replace it unless deployment is explicitly requested.
6. The former root `Design.md` compatibility pointer has been retired to [`docs/design/legacy-summary.md`](docs/design/legacy-summary.md) and is no longer authoritative. This file is the only canonical design specification; do not reintroduce a root-level file whose name differs from it only by case.
7. The `html` background is visible whenever the page is displaced or unpainted (overscroll bounce, scroll lock, a texture still loading). The browser paints one flat colour there, so it is the `--arena-rail-red` token; the pale blue it once had showed as a white band above the header and below the footer. A shell whose `background` shorthand resets the colour (the Battlegrounds shell) sets `background-color` to parchment so the red never shows through.

## Changelog

- **2026-11-19** — Menu v4 and tier marks (E22 D, #467): the mode switch moved to the top of the menu as a small banner with the art of the current mode, banner cards got a `srcset`, emblems, a gold frame and hover motion, menu icons moved to three sizes, and `TierBadge` became a painted image from `/tier-marks/` used everywhere a tier is drawn.
- **2026-11-19** — Open data first (E21 R6, #410, #462): `/tierlist/` and `/classes/` show the open data from the first screen, paid values as locks in the data, tier groups under `TierBadge`, and the narrow-phone table headings fit.
- **2026-11-19** — Clean UI (E22 D1, #468): the «О странице» block under the tier list, classes and legendaries pages and the «График классов и скачивание» disclosure under the classes ranking were removed with their code, text data and styles; the pages end with their data. Replaces the 2026-10-29 and 2026-11-18 entries about that text.
- **2026-11-19** — Patch notes (E22, #483): the page shows the two newest patches; each changed card is the card before, the plates of the change and the card after; search, filters, contents, highlights, archetype flow, version switcher and card menus were removed.
- **2026-11-19** — Menu v3 (E22 C, #458): groups gave way to one flat list of the current mode and a mode switch that opens a panel of four banner cards; painted 40 px icons and mode emblems replaced the SVG set; menu text moved from HSDisplay to Inter 600 at 17 px.
- **2026-11-18** — Menu cleanup (E22): groups by game mode (Стандарт и Вольный, Арена, Поля сражений, Сообщество) instead of «Конструкторы» and «Разное», the deck builder moved to Standard, builders of Battlegrounds became plain items, every item got its own icon from the site's duotone SVG set of one size and stroke, groups got coats of arms, icon plates and gold coin emblems removed, the active item sits on an embossed plaque, administrator panel moved to the bottom, `Ctrl K` hint in the header search.
- **2026-11-18** — Clean UI (E22 A, #450): the Arena text under the tier list, classes and legendaries pages became one collapsed «О странице» block; the slogan lines under H1 and explanatory paragraphs were removed from the main public pages; the rule above.
- **2026-10-29** — Added the plain server-rendered methodology text under the Arena tier list, classes and legendaries pages.
- **2026-10-29** — Removed the white bands at the edges of a scrolled page: the `html` backdrop is the `--arena-rail-red` token and `.bg-wood` is parchment instead of pale blue, `theme-color` follows the red rail, and the archetype rows and meta cards reserve measured heights.
- **2026-10-04** — Performance wave 3: one LoadingSurface, server-rendered public previews with a 600 ms budget, sidebar prefetch, quicker fade-through, popover mobile drawer, shared hover and overlay motion.
- **2026-10-04** — Performance wave 2: lighter parchment/fonts/banners with early LCP preloads, a split and lighter card catalogue, bfcache-restorable public pages with viewer re-verification, reserved paywall height and lazy paid Battlegrounds views.
- **2026-10-04** — Performance wave 1: edge-cached immutable static files, canonical trailing-slash links everywhere, resized WebP article covers with srcset, and per-page RUM dimensions.
- **2026-10-03** — Added motion tokens and one page entrance for every public page; transitions and entrances across the site now share four durations and two easings.
- **2026-08-01** — Promoted the `25px` compact HSReplay-derived row profile and 90% right-anchored art crop from Fun Decks to every public read-only `DeckListView`, including archetype, meta and card-detail pages; interactive builder rows remain `44px`.
- **2026-08-01** — Expanded the Fun Decks canvas to six cards per wide row and fixed each card to a five-row non-expandable comparison preview, with 4/3/2/1 responsive fallbacks.
- **2026-07-31** — Tightened read-only deck ledgers to 28/27 px rows and a 1 px rhythm so 40-card lists use roughly one quarter less vertical space than the original forged-row layout.
- **2026-07-31** — Replaced the black gap beside deck-list mana crystals with a continuous class-tinted spine and standardized compact read-only rows at 32/31 px while preserving 44 px builder targets.
- **2026-07-11** — Added `assets.md` with portable visual rules, integration-ready CSS recipes and verified production URLs for every public visual asset.
- **2026-07-11** — Contained mobile section-banner pseudo-elements within their timber header; they previously resolved `inset: 0` against the full content canvas and shaded every Arena route.
- **2026-07-11** — Removed route-level opacity as a page-visibility dependency after iOS WebKit could miss the animation frame and leave Arena content at 72% opacity.
- **2026-07-11** — Removed stacked mobile Arena parchment layers and the full-list source-loading tint that produced the remaining iOS dimmed-content state.
- **2026-07-11** — Hardened the Arena legendary data path against empty upstream and persisted caches, preserving the latest non-empty scraper snapshot and rotating the client cache after recovery.
- **2026-07-11** — Grouped both Battlegrounds builders under “Конструкторы” and Gallery, Guides Archive and Contests under the final “Разное” menu, with desktop hover/focus and mobile tap behavior.
- **2026-07-11** — Applied the canonical timber-and-red-cloth subscription gate to all Battlegrounds routes, replacing the last white-and-blue paywall variant.
- **2026-07-11** — Removed the misleading partially dimmed mobile subscription preview, stabilized profile badges and long BG copy, simplified the mobile login frame, and added shared iOS-safe background scroll locking to drawers and all content lightboxes.
- **2026-07-11** — Shifted the home hero character left on desktop to align his torso with the intended central focal point while preserving the mobile composition.
- **2026-07-11** — Added timber frames to BG tier navigation and the tier ledger, introduced the restrained `#4A2F66` active accent, and added the local Hearthstone heading ornament.
- **2026-07-11** — Rebuilt the BG library directory and filters as a timber-framed tavern catalogue with red cloth, parchment controls and asset-backed search framing.
- **2026-07-11** — Localized the remaining BG mechanic labels and removed the pass/secret placeholder mechanics from the library UI.
- **2026-07-11** — Moved Latest articles above the Battlegrounds and Arena directories on the home page.
- **2026-07-11** — Applied the canonical tavern footer to every public route, including all Battlegrounds pages.
- **2026-07-11** — Simplified the BG heroes controls into one rail-free metric and search panel.
- **2026-07-10** — Wide BG workbench and contrast pass: reclaimed ornamental-frame space, expanded both builders, made annotation tools container-responsive, replaced cold tier-list whites/blues with walnut, aubergine and honey parchment, and corrected the profile plaque/art/avatar composition.
- **2026-07-10** — Battlegrounds parchment system: added a scoped BG shell, local bartender title sign, violet/gold controls, parchment library and hero surfaces, wiki skin builder frame, warm builder variables, protected golden-card and hero animations, and expanded route-specific QA rules.
- **2026-07-10** — Unified site direction: continuous parchment page canvas, red textured menu, thicker wooden separators and Hearthstone profile frame.
- **2026-07-02** — Repository and asset hygiene, deferred route work and screenshot QA.
- **2026-07-01** — App/BG mobile shell scoping fix.
