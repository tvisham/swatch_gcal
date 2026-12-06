# Swatch

Turn any image into an aesthetic theme for Google Calendar. Share your theme with a code.

> Work in progress. See [PLAN.md](PLAN.md) for the roadmap; currently at **Phase 1 (background)**.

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

## Privacy

Swatch needs no Google sign-in and sends no data anywhere. It runs only on `calendar.google.com`.
