/**
 * Every calendar.google.com selector lives here, and only here.
 * Prefer stable hooks (data attributes, ARIA roles) over Google's scrambled class names.
 * If Google changes its page, this is the only file that should need fixing.
 *
 * Hooks marked UNVERIFIED have not been checked against the live page yet. Turn on debug mode
 * (see README, "Debugging placement") to see what each one matches.
 */
export const SELECTORS = {
  /** The page root the theme hangs its attributes and CSS variables on. */
  root: 'html',
  /** UNVERIFIED. The calendar area (day / week / month / schedule), right of the sidebar, under the top bar. */
  main: '[role="main"]',
  /**
   * UNVERIFIED. One element per day: the day columns of the time grid (day / week view) or the
   * day squares (month view). Must NOT match day headers or all-day cells, or Peek and Frame will
   * include them. The visible time grid is these cells cut down to the on-screen part of the
   * area that scrolls (found by structure, not by selector).
   */
  dayCell: '[role="gridcell"]',
  /** UNVERIFIED. Event chips. Their colors are never touched by the background. */
  event: '[data-eventid], [data-eventchip]',
  /**
   * UNVERIFIED. Today's date marker: the filled circle on today's date in the day headers (and
   * the mini calendar). Event styles restyle it; if it matches nothing, it simply keeps the accent
   * color. Must match the circle itself, not the whole header cell.
   */
  today: '[aria-current="date"]',
  /**
   * UNVERIFIED. The checkboxes in Google's sidebar calendar list ("My calendars", "Other
   * calendars"). Their aria-label is the calendar's name. Used only to warn when two calendars
   * share one Google color; if it matches nothing, there is simply no warning.
   */
  calendarCheckbox: 'input[type="checkbox"][aria-label]',
  /** UNVERIFIED. One entry of that list (holds the checkbox and its colored box). */
  calendarEntry: '[role="listitem"], li',
  /** Pop-ups and menus that must stay solid so they are readable over the photo. */
  overlay:
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="tooltip"]',
  /** Controls keep their own backgrounds. */
  control: 'button, [role="button"], input, textarea, select',
} as const;

/** Elements matching this (or inside a match) are never made see-through. */
export const NEVER_CLEAR = [SELECTORS.event, SELECTORS.overlay, SELECTORS.control].join(', ');
