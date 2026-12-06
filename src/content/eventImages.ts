/**
 * Writes the event-picture stylesheet: one rule set per calendar that shows a picture, keyed on
 * the `data-swatch-cal` attribute the recolorer puts on that calendar's chips. Nothing is set on
 * the chips themselves, so the page never repaints in a loop.
 */
import { IMG_STYLE_ID } from './shared';
import { eventImageCss, type EventImageRule } from '../lib/eventImage';

export class EventImager {
  private last = '';

  apply(rules: EventImageRule[]): void {
    if (rules.length === 0) {
      this.clear();
      return;
    }
    const css = rules.map(eventImageCss).join('\n');
    let sheet = document.getElementById(IMG_STYLE_ID);
    if (!sheet) {
      sheet = document.createElement('style');
      sheet.id = IMG_STYLE_ID;
      (document.head ?? document.documentElement).append(sheet);
      this.last = '';
    }
    if (css !== this.last) {
      sheet.textContent = css;
      this.last = css;
    }
  }

  clear(): void {
    document.getElementById(IMG_STYLE_ID)?.remove();
    this.last = '';
  }
}
