# Swatch

Turn any image into an aesthetic theme for Google Calendar. Share your theme with a code.

> Work in progress. See [PLAN.md](PLAN.md) for the roadmap; currently at **Phase 2 (extract colors)**.

## Develop

```sh
npm install
npm run dev      # Vite + CRXJS with hot reload, writes to dist/
npm run build    # type-check and production build into dist/
npm test         # Vitest
npm run lint     # ESLint
npm run format   # Prettier
```

## Load in Chrome

1. Run `npm run dev` (or `npm run build`).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `dist/` folder.

## How the background works

- The photo is shrunk to at most 2560 px and stored in `chrome.storage.local` only.
- The content script puts a fixed layer (photo + a veil per region) under the page, then makes Google's plain white or dark panels see-through. Events, lines, buttons and pop-ups keep their colors.
- **Backing per region:** top bar, sidebar, day headers (with the all-day row and time labels) and time grid each get a color layer between the photo and the page, with its own opacity. Regions come from the boxes Swatch already finds (see [src/lib/backing.ts](src/lib/backing.ts)); a region only uses its backing where the placement shows the photo.
- **Auto readability** is text-aware: it measures the photo in each region (darkest and lightest parts after blur) against the label color actually in use, and picks a veil color on the far side from the text (a palette tone: deep in dark mode, a light tint in light mode) and the smallest opacity that brings labels to 4.5:1. Busy photos (Sobel edge density, [src/lib/busyness.ts](src/lib/busyness.ts)) get more blur and a little more veil; with **Label backdrops** on (Auto turns them on for busy photos) labels get frosted pills (`data-swatch-lbl`, `--swatch-pill`) and the region veil stays light.
- Every calendar.google.com selector is in [src/content/selectors.ts](src/content/selectors.ts).

## Placements

| Placement              | Photo shows                                      | Stays solid                             |
| ---------------------- | ------------------------------------------------ | --------------------------------------- |
| Calendar area (`grid`) | Day headers, all-day row, time labels, time grid | Top bar, sidebar                        |
| Whole page (`page`)    | Everywhere                                       | Nothing                                 |
| Peek (`peek`)          | Empty slots of the time grid only                | Everything else                         |
| Frame (`frame`)        | Everywhere except the time grid                  | The time grid (in the page's own color) |

Events, pop-ups, buttons and the today marker keep their own look in every placement. The rules live in [src/lib/placement.ts](src/lib/placement.ts), shared by the page and the editor preview.

## How the harmony engine works

The picture's main colors (k-means in Lab) are only the starting point. [src/lib/harmony.ts](src/lib/harmony.ts) works in LCh (lightness, chroma, hue):

1. **Anchor:** the most colorful color that covers a fair part of the picture; its hue is h₀.
2. **Mode:** _Match_ keeps the picture's colors; _Analogous_ aims at h₀ ± 30°; _Complementary_ adds h₀ + 180°; _Triadic_ h₀ ± 120°. Each target takes the lightness and chroma of the picture color nearest in hue, so it still feels like the picture.
3. **Mood:** vivid, muted, pastel or dark limits lightness and chroma.
4. **Rules:** every color reads with white or dark text (4.5:1), and no two colors are closer than ΔE 15 (CIEDE2000). A color that breaks a rule moves to the nearest color that passes.
5. **Locks and Reshuffle:** locked colors never change; Reshuffle gives a related palette from a seeded random number, so the same settings always give the same colors.

The optional color-blindness check simulates protanopia, deuteranopia and tritanopia (Machado et al. 2009) and lists pairs closer than ΔE 10 under the simulation.

## How the colors work

Swatch never edits Google's styles. It reads each element's color and tags it with tokens in a `data-swatch-rc` attribute, for example `cbg-039be5` (calendar color #039be5 as a background) or `abg-0b57d0` (one of Google's blues). One generated stylesheet, `#swatch-rc-style`, gives every token its new color.

- **Calendar colors** (`c…`): each Google calendar color gets a palette color, saved in the theme. The busiest calendar on screen gets the first free color. Event titles are tinted in the calendar's hue, shaded until they reach 4.5:1. In dark mode the fills become deeper, muted versions of the palette color, with light tinted titles.
- **Text roles** (`xhd` headings, `xlb` labels, `xsc` secondary, `xic` icons, `xai` text on an accent fill, `l…` lines): neutral text is sorted by Google's own colors, size (18 px and up = heading), its muted grey, and SVG, with no extra selectors. Each role's color is a CSS variable on the page root (`--swatch-tx-headings`, `--swatch-tx-labels`, ...), worked out in [src/lib/textColors.ts](src/lib/textColors.ts) against everything the text sits on (panels and the veiled photo).
- **Accent** (`a…`): Google's blues (today marker, selected day, buttons, links). They keep their lightness and take the accent's hue.
- **Tint** (`tbg`) and **surface** (`sbg`): the page background and the panels, given a very faint hint of the tint and surface colors.

"Back to Google default" removes the tags, the stylesheet and the background, and keeps the theme for switching back. Drag a color from the Swatch button (bottom left of the calendar) onto an event or a calendar's checkbox to reassign it.

## Event styles

Pick one in the toolbar popup. Each style is a CSS file in [src/content/styles/events/](src/content/styles/events/), switched by `data-swatch-style` on the page root (Default has no file: it is the plain recolor).

- The recolorer marks each event's main colored fill with `data-swatch-ev` (month-view dots are too small and are left alone) and today's date marker with `data-swatch-today`.
- Styles never set colors directly. They use variables written for each calendar color (`--swatch-tone`, `--swatch-line`, ...) by [src/lib/eventStyles.ts](src/lib/eventStyles.ts), computed for the page's light or dark panels so every text color keeps 4.5:1 contrast.
- Shapes change without moving anything: edges and stripes are shadows, not borders.

## Calendar pictures

In the editor's calendar list, switch a calendar from **Color** to **Image** and upload a picture (or pick a recent one). The recolorer puts `data-swatch-cal="<google color>"` on that calendar's event chips, and [src/content/eventImages.ts](src/content/eventImages.ts) writes one stylesheet (`#swatch-img-style`) with one rule set per calendar: the picture, the tinted overlay, and the text color. The math lives in [src/lib/eventImage.ts](src/lib/eventImage.ts):

- Two layouts: **Title bar** (default; the title on a strip of the calendar color) and **Full overlay**.
- Each picture's brightness is stored on upload as luminance percentiles and a 40-column luminance map. Contrast is measured on the part a chip shows (the crop at the focal point for a 1.5:1 and a 4:1 chip, widened by that crop's busiest quarter). An automatic overlay is the lightest that keeps tinted titles at 4.5:1 (on the bar too, with Title bar); titles get a faint 1 px shadow.
- Chip sizes (`data-swatch-ev`): `tall` (48 px and up), `medium` (36–48), `short`, `tiny`. Title bar shows the picture on tall and medium chips, Full overlay on tall ones only; the rest keep the plain color.
- Switching back to Color, or "Back to Google default", removes the attribute and the stylesheet. Pictures no theme uses are deleted, except the newest six (offered as "recent").

The same-color warning reads calendar names from Google's sidebar list (`calendarCheckbox` and `calendarEntry` in [src/content/selectors.ts](src/content/selectors.ts), unverified). To check them on the real page, run `[...document.querySelectorAll('input[type="checkbox"][aria-label]')].map(b => [b.getAttribute('aria-label'), b.closest('[role="listitem"], li')])` in DevTools: it should list one row per calendar, each with its list entry. If it lists nothing, the warning simply doesn't show.

## Debugging placement

On calendar.google.com, open DevTools → Console and run:

```js
localStorage.setItem('swatch:debug', '1');
location.reload();
```

Swatch then outlines what it found (blue: calendar area, orange: scrolling area, green: day cells, pink: time grid) and logs a `[Swatch] debug` summary. Elements it made see-through carry `data-swatch-clear` (`s` = panel, `a` = container). Turn it off with `localStorage.removeItem('swatch:debug')`.

Peek and Frame pause rather than show the wrong region when Swatch cannot find the time grid. If the console says `background paused`, check whether the pink outline is missing or overlaps the day headers, all-day row, or time labels; the selector to inspect is `dayCell` in [src/content/selectors.ts](src/content/selectors.ts). In DevTools, `document.querySelectorAll('[role="gridcell"]')` shows the matched elements; compare their rectangles with the pink outline in both week and month view before changing that selector. To see which plain surfaces were cleared, inspect `[...document.querySelectorAll('[data-swatch-clear]')].map(e => ({ tag: e.tagName, role: e.getAttribute('role'), kind: e.getAttribute('data-swatch-clear') }))`; event chips, controls and pop-ups should not appear in the results.

## Debugging colors

In DevTools, `[...document.querySelectorAll('[data-swatch-rc]')].map(e => [e, e.dataset.swatchRc])` lists what was tagged, and `document.getElementById('swatch-rc-style').textContent` shows the rules. If an event is not recolored, check that it matches `event` in [src/content/selectors.ts](src/content/selectors.ts): `document.querySelectorAll('[data-eventid], [data-eventchip]')` should list every event chip.

If the today marker keeps a plain accent color in a style, check `today` in [src/content/selectors.ts](src/content/selectors.ts): `document.querySelectorAll('[aria-current="date"]')` should list the circle around today's date.

## Debugging text colors

Which roles Swatch found: in DevTools, `['xhd','xlb','xsc','xic','xai'].map(k => [k, document.querySelectorAll(`[data-swatch-rc*="${k}-"]`).length])` counts elements per role, and `getComputedStyle(document.documentElement).getPropertyValue('--swatch-tx-labels')` shows a role's color. **Check readability** in the editor (Text and accents) asks the calendar tab in view to list text under its target; the scan is in [src/content/readabilityCheck.ts](src/content/readabilityCheck.ts).

## Privacy

Swatch needs no Google sign-in and sends no data anywhere. It runs only on `calendar.google.com`.
