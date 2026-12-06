/**
 * Switches the event style on the calendar page: one stylesheet holding every style, and an
 * attribute on the page root naming the one in use. The recolorer marks the chips and sets the
 * colors the styles use.
 */
import { SELECTORS } from './selectors';
import { EV_STYLE_ID } from './shared';
import { STYLE_ATTR } from '../lib/eventStyles';
import type { EventStyle } from '../lib/theme';
import frosted from './styles/events/frosted.css?inline';
import journal from './styles/events/journal.css?inline';
import outline from './styles/events/outline.css?inline';
import pill from './styles/events/pill.css?inline';

const CSS = [pill, outline, frosted, journal].join('\n');

export class EventStyler {
  private get root(): HTMLElement {
    return document.querySelector<HTMLElement>(SELECTORS.root) ?? document.documentElement;
  }

  apply(style: EventStyle): void {
    if (style === 'default') {
      this.clear();
      return;
    }
    let sheet = document.getElementById(EV_STYLE_ID);
    if (!sheet) {
      sheet = document.createElement('style');
      sheet.id = EV_STYLE_ID;
      (document.head ?? document.documentElement).append(sheet);
    }
    if (sheet.textContent !== CSS) sheet.textContent = CSS; // a previous copy may have left older CSS
    if (this.root.getAttribute(STYLE_ATTR) !== style) this.root.setAttribute(STYLE_ATTR, style);
  }

  /** Back to Google's shapes. */
  clear(): void {
    this.root.removeAttribute(STYLE_ATTR);
    document.getElementById(EV_STYLE_ID)?.remove();
  }
}
