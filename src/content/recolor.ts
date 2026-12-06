/**
 * Recolors Google Calendar with the palette: each calendar's color becomes its assigned palette
 * color (events and sidebar checkboxes), with readable text, and Google's blues, page background
 * and panels take the accent, tint and surface roles.
 *
 * It never edits Google's styles. It reads each element's colors, tags it with tokens
 * (src/lib/tokens.ts) in `data-swatch-rc`, and writes one stylesheet that maps tokens to colors.
 */
import { SELECTORS } from './selectors';
import { CLEAR_ATTR, RC_ATTR, RC_STYLE_ID, isOwnNode, withOwnStylesOff } from './shared';
import type { Mapping, SeenColor } from '../lib/assign';
import { parseCssColor, rgbToHex, type RGB, type RGBA } from '../lib/color';
import { GOOGLE_EVENT_COLORS, rehue, type Roles } from '../lib/roles';
import {
  buildRecolorCss,
  calendarKeyOf,
  isCalendarCandidate,
  tokensFor,
  type ColorSample,
  type Token,
} from '../lib/tokens';

export type RecolorInput = { palette: string[]; mapping: Mapping; roles: Roles };

/** Checkboxes and dots are at most this big (px); anything larger is a panel or button. */
const SMALL_MAX = 40;
const RESET_DELAY_MS = 300;
const SEEN_DELAY_MS = 400;
const TINT_VARS = ['--swatch-tint-frame', '--swatch-tint-surface'];

const cssRgb = ({ r, g, b }: RGB) => `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;

function firstOpaqueBackground(start: Element | null): RGB | null {
  for (let el = start; el; el = el.parentElement) {
    const c = parseCssColor(getComputedStyle(el).backgroundColor);
    if (c && c.a >= 0.95) return c;
  }
  return null;
}

/** Reads the colors Swatch cares about from one element. */
function sample(el: HTMLElement): ColorSample {
  const cs = getComputedStyle(el);
  const border = (width: string, color: string): RGBA | null => {
    if (parseFloat(width) <= 0) return null;
    const c = parseCssColor(color);
    return c && c.a > 0 ? c : null;
  };
  const bg = parseCssColor(cs.backgroundColor);
  return {
    bg: bg && bg.a > 0 ? bg : null,
    borders: [
      border(cs.borderTopWidth, cs.borderTopColor),
      border(cs.borderRightWidth, cs.borderRightColor),
      border(cs.borderBottomWidth, cs.borderBottomColor),
      border(cs.borderLeftWidth, cs.borderLeftColor),
    ],
    text: parseCssColor(cs.color),
    small: el.offsetWidth <= SMALL_MAX && el.offsetHeight <= SMALL_MAX,
  };
}

/** Event id for counting how many events use each calendar color. */
const eventIds = new WeakMap<Element, string>();
let nextEventId = 0;
function eventIdOf(root: Element): string {
  const id = root.getAttribute('data-eventid');
  if (id) return id;
  let anon = eventIds.get(root);
  if (!anon) eventIds.set(root, (anon = `anon-${nextEventId++}`));
  return anon;
}

/**
 * The single calendar color under `el` or its nearest ancestor that has one, for drag-and-drop.
 * Returns null over areas that hold several calendars (like the whole grid).
 */
export function calendarAt(el: Element | null): { el: Element; key: string } | null {
  for (let cur = el, depth = 0; cur && depth < 8; cur = cur.parentElement, depth++) {
    if (isOwnNode(cur)) return null;
    const keys = new Set<string>();
    for (const n of [cur, ...cur.querySelectorAll(`[${RC_ATTR}]`)]) {
      for (const name of (n.getAttribute(RC_ATTR) ?? '').split(' ')) {
        const key = calendarKeyOf(name);
        if (key) keys.add(key);
      }
    }
    if (keys.size === 1) return { el: cur, key: [...keys][0] };
    if (keys.size > 1) return null;
  }
  return null;
}

export class Recolorer {
  private input: RecolorInput | null = null;
  private style: HTMLStyleElement | null = null;
  /** Every token in use, by name. */
  private tokens = new Map<string, Token>();
  /** Event id -> its calendar color and the area of that color. */
  private events = new Map<string, { key: string; area: number }>();
  private frame: RGB | null = null;
  private panel: RGB | null = null;
  private observer: MutationObserver | null = null;
  private pendingRoots = new Set<Element>();
  private pendingAttrs = new Set<Element>();
  private batchFrame = 0;
  private resetTimer = 0;
  private seenTimer = 0;
  private lastCss = '';

  /**
   * @param onSeen called (debounced) with the calendar colors on the page, busiest unknown.
   * @param isAlive false once the extension was reloaded and this script is orphaned.
   */
  constructor(
    private readonly onSeen: (seen: SeenColor[]) => void,
    private readonly isAlive: () => boolean,
  ) {}

  private get html() {
    return document.documentElement;
  }

  /** Calendar colors on the page now, with how many events use each. */
  get seen(): SeenColor[] {
    const counts = new Map<string, number>();
    for (const { key } of this.events.values()) counts.set(key, (counts.get(key) ?? 0) + 1);
    return [...counts].map(([key, count]) => ({ key, count }));
  }

  apply(input: RecolorInput): void {
    const first = !this.input;
    this.input = input;
    if (first) {
      this.mount();
      this.reset();
    } else {
      this.writeCss();
    }
  }

  /** Full rescan soon (for example after the background was switched on or off). */
  rescan(): void {
    if (this.input) this.scheduleReset();
  }

  /** Removes every tag, the stylesheet and the variables. */
  clear(): void {
    this.input = null;
    this.observer?.disconnect();
    this.observer = null;
    cancelAnimationFrame(this.batchFrame);
    clearTimeout(this.resetTimer);
    clearTimeout(this.seenTimer);
    this.batchFrame = this.resetTimer = this.seenTimer = 0;
    this.pendingRoots.clear();
    this.pendingAttrs.clear();
    for (const el of document.querySelectorAll(`[${RC_ATTR}]`)) el.removeAttribute(RC_ATTR);
    document.getElementById(RC_STYLE_ID)?.remove();
    for (const v of TINT_VARS) this.html.style.removeProperty(v);
    if (this.html.getAttribute('style') === '') this.html.removeAttribute('style');
    this.style = null;
    this.tokens.clear();
    this.events.clear();
    this.lastCss = '';
  }

  private mount(): void {
    document.getElementById(RC_STYLE_ID)?.remove(); // left by a previous copy of this script
    const style = document.createElement('style');
    style.id = RC_STYLE_ID;
    (document.head ?? this.html).append(style);
    this.style = style;
    this.observer = new MutationObserver(this.onMutations);
    this.observer.observe(this.html, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
  }

  // ---- Change tracking -------------------------------------------------------------------

  private onMutations = (records: MutationRecord[]): void => {
    let relevant = false;
    for (const r of records) {
      const t = r.target;
      if (isOwnNode(t)) continue;
      if (t === this.html) {
        if (r.type === 'attributes' && r.attributeName === 'class') this.scheduleReset();
        continue; // our CSS variables live in <html style>
      }
      relevant = true;
      if (r.type === 'attributes') {
        if (t instanceof Element) this.pendingAttrs.add(t);
      } else {
        for (const n of r.addedNodes) {
          if (isOwnNode(n)) continue;
          if (
            n instanceof HTMLStyleElement ||
            (n instanceof HTMLLinkElement && n.rel === 'stylesheet')
          ) {
            this.scheduleReset();
          } else if (n instanceof Element) {
            this.pendingRoots.add(n);
          }
        }
      }
    }
    if (relevant) this.scheduleBatch();
  };

  private scheduleBatch(): void {
    if (this.batchFrame || !this.input) return;
    this.batchFrame = requestAnimationFrame(() => {
      this.batchFrame = 0;
      this.processBatch();
    });
  }

  private scheduleReset(): void {
    clearTimeout(this.resetTimer);
    this.resetTimer = window.setTimeout(() => {
      this.resetTimer = 0;
      if (this.input) this.reset();
    }, RESET_DELAY_MS);
  }

  private processBatch(): void {
    if (!this.input) return;
    if (!this.isAlive()) {
      this.observer?.disconnect();
      this.input = null;
      return;
    }
    const els: Element[] = [];
    for (const root of this.pendingRoots) {
      if (root.isConnected) els.push(root, ...root.querySelectorAll('*'));
    }
    for (const el of this.pendingAttrs) if (el.isConnected) els.push(el);
    this.pendingRoots.clear();
    this.pendingAttrs.clear();
    const before = this.calendarKeys().size;
    this.tag(els, false);
    // A new calendar color may already be on sidebar checkboxes tagged before we knew it.
    if (this.calendarKeys().size > before) this.scheduleReset();
    this.writeCss();
    this.scheduleSeen();
  }

  // ---- Tagging ---------------------------------------------------------------------------

  private calendarKeys(): Set<string> {
    const keys = new Set<string>(GOOGLE_EVENT_COLORS);
    for (const { key } of this.events.values()) keys.add(key);
    for (const key of Object.keys(this.input?.mapping ?? {})) keys.add(key);
    return keys;
  }

  /** Retags the whole page from Google's own colors. */
  private reset(): void {
    if (!this.input) return;
    clearTimeout(this.resetTimer);
    this.resetTimer = 0;
    this.pendingRoots.clear();
    this.pendingAttrs.clear();
    for (const el of document.querySelectorAll(`[${RC_ATTR}]`)) el.removeAttribute(RC_ATTR);
    this.tokens.clear();
    this.events.clear();
    withOwnStylesOff(() => {
      const main = document.querySelector(SELECTORS.main);
      this.panel = main ? firstOpaqueBackground(main) : null;
      this.frame = firstOpaqueBackground(main?.parentElement ?? document.body);
      this.tag(document.body ? [document.body, ...document.body.querySelectorAll('*')] : [], true);
    });
    this.writeCss();
    this.scheduleSeen();
  }

  /**
   * Tags `els`. Reads every color first, then writes, so the page lays out once.
   * @param full true during a reset (Swatch's styles are off, so surfaces the background made
   *   see-through show their real color); false for incremental updates, which leave those alone.
   */
  private tag(els: Iterable<Element>, full: boolean): void {
    const items: { el: HTMLElement; event: Element | null; s: ColorSample }[] = [];
    const strip: HTMLElement[] = [];
    for (const el of els) {
      if (!(el instanceof HTMLElement) || isOwnNode(el)) continue;
      if (!full && el.hasAttribute(CLEAR_ATTR)) continue;
      if (el.hasAttribute(RC_ATTR)) strip.push(el);
      items.push({ el, event: null, s: null as unknown as ColorSample });
    }
    for (const el of strip) el.removeAttribute(RC_ATTR); // read Google's color, not ours
    for (const item of items) {
      item.event = item.el.closest(SELECTORS.event);
      item.s = sample(item.el);
      // Each event's calendar color: its biggest colored fill.
      if (item.event && item.s.bg && isCalendarCandidate(item.s.bg)) {
        const id = eventIdOf(item.event);
        const area = item.el.offsetWidth * item.el.offsetHeight;
        const prev = this.events.get(id);
        if (!prev || area > prev.area) this.events.set(id, { key: rgbToHex(item.s.bg), area });
      }
    }
    // Events whose only color is a border or a dot still count.
    for (const item of items) {
      if (!item.event || this.events.has(eventIdOf(item.event))) continue;
      const c = item.s.borders.find((b) => b && isCalendarCandidate(b)) ?? null;
      if (c) this.events.set(eventIdOf(item.event), { key: rgbToHex(c), area: 0 });
    }

    const calendarKeys = this.calendarKeys();
    const frameKey = this.frame ? rgbToHex(this.frame) : null;
    for (const { el, event, s } of items) {
      const tokens = tokensFor(s, { inEvent: event !== null, calendarKeys, frameKey });
      for (const t of tokens) this.tokens.set(t.name, t);
      if (tokens.length) el.setAttribute(RC_ATTR, tokens.map((t) => t.name).join(' '));
    }
  }

  // ---- Output ----------------------------------------------------------------------------

  private writeCss(): void {
    const { input, style } = this;
    if (!input || !style) return;
    const css = buildRecolorCss(this.tokens.values(), input.mapping, input.roles, RC_ATTR);
    if (css !== this.lastCss) {
      style.textContent = css;
      this.lastCss = css;
    }
    // For the background layer: the tinted page color and panel color (see background.css).
    const setVar = (name: string, c: RGB | null, kind: 'tint' | 'surface') => {
      const value = c ? cssRgb(rehue(c, input.roles[kind], kind)) : '';
      if (this.html.style.getPropertyValue(name) === value) return;
      if (value) this.html.style.setProperty(name, value);
      else this.html.style.removeProperty(name);
    };
    setVar('--swatch-tint-frame', this.frame, 'tint');
    setVar('--swatch-tint-surface', this.panel, 'surface');
  }

  private scheduleSeen(): void {
    clearTimeout(this.seenTimer);
    this.seenTimer = window.setTimeout(() => {
      this.seenTimer = 0;
      // Forget events Google has removed (another week, a deleted event).
      for (const id of this.events.keys()) {
        if (
          !id.startsWith('anon-') &&
          !document.querySelector(`[data-eventid="${CSS.escape(id)}"]`)
        )
          this.events.delete(id);
      }
      if (this.input) this.onSeen(this.seen);
    }, SEEN_DELAY_MS);
  }
}
