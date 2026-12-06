/**
 * Every calendar.google.com selector lives here, and only here.
 * Prefer stable hooks (data attributes, ARIA roles) over Google's scrambled class names.
 * If Google changes its page, this is the only file that should need fixing.
 */
export const SELECTORS = {
  /** The page root the theme hangs its attributes and CSS variables on. */
  root: 'html',
  /** The main calendar area (day / week / month / schedule), right of the sidebar, under the header. */
  main: '[role="main"]',
  /** The grid of time slots or days inside the main area; "peek" placement shows the photo only here. */
  grid: '[role="grid"]',
  /** Event chips. Their colors are never touched by the background. */
  event: '[data-eventid], [data-eventchip]',
  /** Pop-ups and menus that must stay solid so they are readable over the photo. */
  overlay:
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="tooltip"]',
  /** Controls keep their own backgrounds. */
  control: 'button, [role="button"], input, textarea, select',
} as const;

/** Elements matching this (or inside a match) are never made see-through. */
export const NEVER_CLEAR = [SELECTORS.event, SELECTORS.overlay, SELECTORS.control].join(', ');
