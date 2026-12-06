# Swatch — Aesthetic Themes for Google Calendar: Build Plan

> **For Claude (and me):** Work one phase at a time. Read this whole file first, then build only the phase I name.
> Rules:
> - Never commit or push. I review and commit myself.
> - Keep every calendar.google.com selector in `src/content/selectors.ts`.
> - Put color math in `src/lib/` with Vitest tests.
> - Explain each file you create in one line.
> - After each phase, tell me exactly how to test it in Chrome (`chrome://extensions` → Load unpacked → `dist/`).
> - Tick the phase's checkboxes in this file when they are done.

## Overview

The extension turns any picture into a complete, matched look for Google Calendar: background, color palette and event style, designed together. It needs no Google sign-in, so it can ship publicly from day one.

**Pitch:** "Turn any image into an aesthetic theme for Google Calendar. Share your theme with a code."

### Three ways to start

| Start with | What you do | What you get |
| --- | --- | --- |
| A background | Upload a photo to sit behind your calendar | The photo as background, plus a palette pulled from it and applied to your events |
| A color picture only | Upload any image (a moodboard, a swatch screenshot, an outfit pic) without using it as the background | A palette from that image applied to your calendars; background stays plain or your choice |
| A preset or theme code | Pick a named look ("Soft Matcha") or paste a friend's code | The full theme in one click |

In every case the colors are **picked automatically**, and you can adjust them afterwards.

### What makes it different

| Capability | Existing extensions | This extension |
| --- | --- | --- |
| Background image | Yes (one image, settings for blur and brightness) | Yes, and the background drives the whole theme |
| Custom event colors | Yes, one color at a time from a picker | A full palette assigned to all calendars at once |
| Palette from an image | Not found | Yes, from the background or a separate picture |
| Color harmony (balanced, readable, distinct colors) | Not found | Yes, the core engine |
| Event styles beyond fill color | Not found | Pills, outlines, frosted glass, stickers, journal |
| Named aesthetic presets | Paid image packs only | Free full-theme presets |
| Shareable theme codes | Not found | Yes |

"Not found" means a Chrome Web Store search on 2026-12-05 turned up nothing; re-check before launch.

**Working name:** Swatch (check the store for conflicts). Other options: Tinted, Moodboard Cal, CalCanvas, Chroma Planner.

## How a theme is built

Every theme comes out of one engine, whichever way you start. A preset or a pasted code is already a finished theme, so it skips the engine.

```
Background photo ──┐
                   ├──> Harmony engine ──> Theme ──> Your calendar page
Color picture ─────┘    1. Extract main colors       (content script paints it)
                        2. Balance hues by mode
                        3. Check contrast, ΔE
Preset or theme code ─────────────────────> Theme   (ready-made, skips the engine)
```

A theme holds: background (photo, dim, blur, focal point), roles (tint, surface, accent), one color per calendar, and an event style.

A background photo and a color picture both go through the same three engine steps; the only difference is whether the picture is also shown behind your calendar.

## Features

Four features make up v1: the background, the harmony engine, event styles, and presets with theme codes.

### 1. Background

- Upload a photo; it is shrunk and stored on your computer only
- **Focal point:** drag a dot to pick which part of the photo stays in view when the window changes size
- **Auto readability:** the extension measures how bright the photo is behind the grid and sets dim and blur for you; sliders to override
- **Placement:** behind the grid, behind the whole page, or "peek" (shows only in empty time slots)
- **No background** is a valid choice: use a color picture just for the palette

### 2. Harmony engine (automatic color picks)

The engine does not just copy colors from the picture. It finds the picture's main colors, then builds a balanced, readable palette from them.

- **Extract:** k-means clustering finds the 5–8 main colors
- **Harmonize:** pick a harmony mode, or let it choose
  - *Match the image* (closest to the picture)
  - *Analogous* (neighboring hues, calm)
  - *Complementary* (one opposite accent, punchy)
  - *Triadic* (three evenly spaced hues, playful)
- **Tune for use:** every event color gets readable text (4.5:1 contrast), no two colors look alike (minimum color distance), and an optional colorblind-safe check
- **Mood slider:** the same palette as vivid, muted, pastel or dark
- **Lock and reshuffle:** keep colors you like, regenerate the rest
- **Roles:** the palette is assigned to roles, not just a list: background tint, surface, accent (today marker, buttons), and one color per calendar
- **Assignment:** your busiest calendars get the most distinct colors; drag a swatch onto a calendar in the sidebar to change it

### 3. Event styles

Each style changes the shape and feel of events, not just their fill.

| Style | Looks like |
| --- | --- |
| Default | Google's look with your palette colors |
| Soft pill | Rounded, pastel fill, darker text in the same hue |
| Outline | White fill, colored border and left dot |
| Frosted | See-through fill that lets the background show |
| Sticker | Bold fill, thick white border, slight tilt on hover |
| Journal | Handwritten-style heading font, washi-tape strip on top |

A style also sets corner roundness, font and the look of the today marker, so the whole page matches.

### 4. Presets and theme codes

- **Presets:** 8–12 named looks to start from (for example Soft Matcha, Dark Academia, Coastal, Sunset Film, Lavender Haze, Monochrome). Each is a full theme: palette, style, harmony mode, and a sample background made by you or free-to-use
- **Theme code:** "Share" turns your theme into a short code like `SW1-...` that a friend pastes in to get the same look
- Photos are never in the code (too big, and private); the code carries colors, style and settings, and the friend adds their own photo or keeps the plain background
- **My themes:** save and switch between your own themes in one click, plus "Back to Google default"

## Architecture and stack

Everything runs inside the browser: a popup and options page build the theme, storage holds it, and a content script paints it onto calendar.google.com. There is no server and no Google sign-in.

**Stack**

- Manifest V3 Chrome extension, Vite + TypeScript, CRXJS plugin for hot reload
- React for the popup and options page (the theme editor)
- Vitest for the color code
- Permissions: `storage`, `unlimitedStorage` (for photos), and a content script on `https://calendar.google.com/*` only. No `identity`, no other sites

**Folder structure**

```
manifest.json
vite.config.ts
src/
  popup/            // quick controls: theme picker, shuffle, share
  options/          // full theme editor: upload, palette, roles, style
  content/
    content.ts      // applies the theme, watches the page
    selectors.ts    // every calendar.google.com selector, in one place
    styles/         // one CSS file per event style
  lib/
    extract.ts      // image -> main colors (k-means)
    harmony.ts      // main colors -> balanced palette
    color.ts        // hex/RGB/Lab/LCh, contrast, color distance
    theme.ts        // the Theme type, defaults, presets
    themeCode.ts    // theme <-> short share code
    storage.ts      // typed chrome.storage wrappers
```

**The theme object**

```ts
type Theme = {
  name: string;
  background: { imageKey?: string; focus: [number, number]; dim: number; blur: number; placement: 'grid' | 'page' | 'peek' } | null;
  harmony: 'match' | 'analogous' | 'complementary' | 'triadic';
  mood: 'vivid' | 'muted' | 'pastel' | 'dark';
  palette: string[];                     // hex, 5–8 colors
  roles: { tint: string; surface: string; accent: string };
  calendarColors: Record<string, string>; // Google's color -> palette color
  eventStyle: 'default' | 'pill' | 'outline' | 'frosted' | 'sticker' | 'journal';
};
```

| Storage key | Where | Holds |
| --- | --- | --- |
| `activeTheme` | sync | The current Theme (without the photo) |
| `myThemes` | sync | Saved themes, by name |
| `bg:<id>` | local | Photo data, shrunk (local because sync allows only about 8 KB per item) |

## Build phases

Build in seven phases; each ends with something you can load and show. Phases 0–3 are the minimum demo (background + automatic colors on your events); 4–6 add what makes it unique.

### Phase 0: Setup

- [x] Repo with Vite + TypeScript + CRXJS; `manifest.json` with `storage` and the calendar content script
- [x] Popup says hello, content script logs on calendar.google.com
- [x] Load unpacked from `chrome://extensions` (point at `dist/`)
- [x] ESLint, Prettier, Vitest, README stub

**Done when:** the popup opens and your log shows on Google Calendar.

### Phase 1: Background

- [x] Options page: upload, preview, shrink to about 2560 px wide, save to local storage
- [x] Content script: fixed background layer behind the calendar; grid panes made see-through
- [x] Focal point picker, placement (grid / page / peek), dim and blur sliders
- [x] Auto readability: measure brightness of the photo area behind the grid and set dim and blur
- [x] `MutationObserver` reapplies on view changes; `storage.onChanged` updates live

**Done when:** a bright photo and a dark photo both leave events easy to read in day, week and month view.

### Phase 2: Extract colors

- [ ] `color.ts`: hex/RGB/Lab/LCh conversions, contrast ratio, color distance (ΔE)
- [ ] `extract.ts`: shrink to about 100×100, k-means++ in Lab, ranked by area
- [ ] Show swatches with hex codes; "Use my background" and "Use another picture" buttons

**Done when:** five very different pictures each give colors that look right to you.

### Phase 3: Apply colors to the calendar

- [ ] Content script finds each event's current Google color and maps it to a palette color (`calendarColors`)
- [ ] Text color per event picked for contrast
- [ ] Roles: tint, surface and accent applied as CSS variables (today marker, buttons, sidebar)
- [ ] Sidebar: drag a swatch onto a calendar to reassign; "Shuffle"
- [ ] "Back to Google default" removes everything

**Done when:** one click re-colors your whole week and one click undoes it.

### Phase 4: Harmony engine

- [ ] `harmony.ts`: modes (match, analogous, complementary, triadic) working in LCh
- [ ] Readability and distinctness rules (contrast 4.5:1, minimum ΔE between calendar colors)
- [ ] Mood slider (vivid, muted, pastel, dark), lock and reshuffle
- [ ] Optional colorblind-safe check with a warning on look-alike pairs
- [ ] Unit tests: same input gives same palette; every output passes the rules

**Done when:** a muddy or low-contrast photo still gives a palette you would actually use.

### Phase 5: Event styles

- [ ] One CSS file per style (pill, outline, frosted, sticker, journal), switched by a class on the page root
- [ ] Each style sets corner radius, border, font and today-marker look
- [ ] Style picker with small live previews in the popup

**Done when:** all six styles look good in week and month view, light and dark mode.

### Phase 6: Presets, theme codes, launch

- [ ] 8–12 presets with free-to-use or self-made sample backgrounds
- [ ] `themeCode.ts`: encode and decode; "Share" copies the code; "Paste a code" applies it
- [ ] Save, rename and switch between your own themes
- [ ] First-run screen: "Start with a photo / a color picture / a preset"
- [ ] Icons, store screenshots, privacy policy, publish

**Done when:** a friend installs it from the store, pastes your code and gets your look without help.

## Key technical details

Three pieces carry the product: the harmony engine (math in LCh color space), re-coloring Google's events on the page, and a compact theme code.

### Harmony engine

Work in LCh: L is lightness, C is how colorful, h is hue as an angle. Rotating h changes the color family without changing how light or bold it feels.

1. **Extract** the main colors with k-means++ in Lab (about 10,000 sampled pixels, k = 8, fixed random seed so results repeat)
2. **Anchor** on the most colorful large cluster; its hue is h₀
3. **Target hues** by mode: analogous h₀ ± 30°, complementary h₀ + 180°, triadic h₀ ± 120°; *match* skips this step
4. **Pull toward targets:** for each target, take the nearest extracted color and rotate its hue onto the target, keeping its L and C so it still feels like the picture
5. **Mood:** clamp L and C into the mood's range (pastel: high L, low C; dark: low L, mid C; muted: low C; vivid: high C)
6. **Distinct:** if two calendar colors are closer than ΔE 15, step one's L up or down until they separate
7. **Readable:** pick black or white text for each color; if neither reaches 4.5:1, nudge L until one does

```ts
export function harmonize(seeds: LCh[], mode: Mode, mood: Mood, n: number): LCh[] {
  const anchor = mostColorful(seeds);
  const targets = mode === 'match' ? seeds.map(s => s.h) : hueTargets(anchor.h, mode, n);
  let out = targets.map(h => ({ ...nearestByHue(seeds, h), h }));
  out = out.map(c => clampToMood(c, mood));
  out = separate(out, 15);          // minimum ΔE between colors
  return out.map(ensureReadable);   // 4.5:1 with black or white text
}
```

### Re-coloring Google's events without sign-in

- Each calendar's events show in that calendar's Google color. The content script reads each event's current background color and looks it up in `calendarColors` (Google color → palette color)
- It sets the new background and text color on the event with `!important` and marks it with a data attribute so it is not processed twice
- A `MutationObserver` reapplies when Google redraws (switching weeks, opening an event, scrolling)
- Selectors live only in `selectors.ts`. Find the stable hooks in DevTools first (for example `[data-eventid]`, `[role="gridcell"]`) and avoid Google's scrambled class names
- If the key selectors stop matching after a Google update, remove all styling and show a small "Theme paused" note instead of breaking the page
- Trade-off to state in the store listing: colors show in Chrome on your computer, not in the phone app

### Theme code

- Pack the theme into a short array (palette as 3 bytes per color, style and mode as small numbers, calendar mapping as palette indexes)
- Compress with the built-in `CompressionStream('deflate-raw')` and encode as base64url; prefix with a version, like `SW1-`
- A theme with 8 colors should come out around 40–60 characters
- Treat pasted codes as untrusted: decode with strict checks (lengths, value ranges, known style names), never `eval`, and show a preview before applying

## Testing and publishing

The color code gets automated tests; the page styling gets a hand checklist before every release. Publishing is simple because there is no Google sign-in.

**Automated (Vitest)**

- [ ] Color conversions round-trip; black on white contrast is 21
- [ ] Same image + same settings always gives the same palette
- [ ] Every harmonized palette passes the rules: 4.5:1 text contrast, ΔE ≥ 15 between calendar colors
- [ ] Theme code: encode → decode returns the same theme; broken or oversized codes are rejected

**By hand**

- [ ] Day, week, month and schedule views; zoom at 80% and 150%; light and dark mode
- [ ] A bright photo, a dark photo, a busy photo, a nearly one-color photo
- [ ] All six event styles with 1, 5 and 12 calendars visible
- [ ] Fresh Chrome profile: first-run flow, preset, paste a code
- [ ] "Back to Google default" leaves no trace
- [ ] No errors from the extension in the console

**Publishing**

1. Separate Google account for publishing; register in the Chrome Web Store Developer Dashboard ($5 one-time)
2. `npm run build`, zip `dist/` with `manifest.json` at the top
3. Listing: name, short description, 128 px icon, 3–5 screenshots (before/after works best), category: Productivity or Lifestyle
4. Privacy: single purpose ("Theme Google Calendar from an image"), reason for each permission, "no data leaves your browser", privacy policy page
5. Make sure every preset background is your own photo or free to use, and nothing in the listing implies Google made or endorses it
6. Submit; bump `version` for each update and keep a `CHANGELOG.md`

## Timeline and portfolio

At about 6–8 hours a week: working demo after week 2, public launch after week 5. The order matters more than the dates.

| Week | Phases | Focus | Milestone |
| --- | --- | --- | --- |
| 1 | 0–1 | Setup and background | |
| 2 | 2–3 | Extract and apply colors | Minimum demo |
| 3 | 4 | Harmony engine | |
| 4 | 5 | Event styles | |
| 5 | 6 | Presets, codes, store listing | Public launch |

### Portfolio pieces

- [ ] Before/after GIF: plain calendar → drop in a photo → themed calendar, in under 15 seconds
- [ ] README section "How the harmony engine works" with the LCh hue wheel and one example palette per mode
- [ ] Store link and install count on my portfolio site and GitHub profile
- [ ] A résumé bullet with numbers: install count, palette generation time in ms, number of shared theme codes
