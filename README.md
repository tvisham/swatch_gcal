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
- The content script puts a fixed layer (photo + a veil in the page's own color) under the page, then makes Google's plain white or dark panels see-through. Events, lines, buttons and pop-ups keep their colors.
- **Auto readability** measures the part of the photo behind the calendar and picks dim and blur so Google's text keeps about 4.5:1 contrast.
- Every calendar.google.com selector is in [src/content/selectors.ts](src/content/selectors.ts).

## Placements

| Placement              | Photo shows                                      | Stays solid                             |
| ---------------------- | ------------------------------------------------ | --------------------------------------- |
| Calendar area (`grid`) | Day headers, all-day row, time labels, time grid | Top bar, sidebar                        |
| Whole page (`page`)    | Everywhere                                       | Nothing                                 |
| Peek (`peek`)          | Empty slots of the time grid only                | Everything else                         |
| Frame (`frame`)        | Everywhere except the time grid                  | The time grid (in the page's own color) |

Events, pop-ups, buttons and the today marker keep their own look in every placement. The rules live in [src/lib/placement.ts](src/lib/placement.ts), shared by the page and the editor preview.

## How the colors work

Swatch never edits Google's styles. It reads each element's color and tags it with tokens in a `data-swatch-rc` attribute, for example `cbg-039be5` (calendar color #039be5 as a background) or `abg-0b57d0` (one of Google's blues). One generated stylesheet, `#swatch-rc-style`, gives every token its new color.

- **Calendar colors** (`c…`): each Google calendar color gets a palette color, saved in the theme. The busiest calendar on screen gets the first free color. Text on a recolored event switches between white and near-black, whichever reads better.
- **Accent** (`a…`): Google's blues (today marker, selected day, buttons, links). They keep their lightness and take the accent's hue.
- **Tint** (`tbg`) and **surface** (`sbg`): the page background and the panels, given a very faint hint of the tint and surface colors.

"Back to Google default" removes the tags, the stylesheet and the background, and keeps the theme for switching back. Drag a color from the Swatch button (bottom left of the calendar) onto an event or a calendar's checkbox to reassign it.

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

## Privacy

Swatch needs no Google sign-in and sends no data anywhere. It runs only on `calendar.google.com`.
