/**
 * "Check readability" on the open calendar: looks at every piece of text on screen, works out what
 * is really behind it (stacked backgrounds, the veiled photo, a calendar picture) and lists the
 * ones under their contrast target. Uses no selectors: only Swatch's own marks.
 */
import { isOwnNode, RC_ATTR } from './shared';
import { parseCssColor, rgbToHex, type RGB, type RGBA } from '../lib/color';
import { CAL_ATTR } from '../lib/eventImage';
import { EVENT_ATTR } from '../lib/eventStyles';
import {
  OPAQUE,
  roleFromTokens,
  snippet,
  stackBackdrop,
  summarize,
  textContrast,
  textTarget,
  type CheckItem,
  type CheckResult,
} from '../lib/readabilityScan';
import type { Scheme } from '../lib/surface';
import { solidBackdrop, type Backdrop } from '../lib/textColors';

export type ScanContext = {
  scheme: Scheme;
  /** Name of the page region at a point (viewport px). */
  whereAt: (x: number, y: number) => string;
  /** The veiled photo behind a point, or null where the page is solid. */
  photoAt: (x: number, y: number) => Backdrop | null;
  /** The page's own color, behind everything. */
  page: RGB;
  /** Title contrast on a calendar's picture chips, by its `data-swatch-cal` value. */
  imageContrast: (cal: string) => number | null;
  /** A calendar's name, by its Google color key. */
  calendarName: (key: string) => string | null;
};

/** At most this many elements are looked at (a busy month view has a few hundred). */
const MAX_ELEMENTS = 3000;

const onScreen = (r: DOMRect) =>
  r.width > 0 &&
  r.height > 0 &&
  r.bottom > 0 &&
  r.right > 0 &&
  r.top < innerHeight &&
  r.left < innerWidth;

/** The role Swatch gave the text: from the element's own marks or a close ancestor's. */
function roleOf(el: Element, inEvent: boolean) {
  let n: Element | null = el;
  for (let i = 0; n && i < 4; i++, n = n.parentElement) {
    const role = roleFromTokens(n.getAttribute(RC_ATTR), inEvent);
    if (role) return role;
  }
  return roleFromTokens(null, inEvent);
}

type Behind =
  | { kind: 'backdrop'; backdrop: Backdrop; photo: boolean }
  | { kind: 'image'; cal: string }
  | { kind: 'unknown' };

/** What is behind an element: its backgrounds stacked down to the photo or the page. */
function behind(el: Element, x: number, y: number, ctx: ScanContext): Behind {
  const layers: RGBA[] = [];
  for (let n: Element | null = el; n; n = n.parentElement) {
    const cs = getComputedStyle(n);
    const cal = n.getAttribute(CAL_ATTR);
    if (cal && n.hasAttribute(EVENT_ATTR) && cs.backgroundImage.includes('url('))
      return { kind: 'image', cal };
    // Someone else's picture (an avatar, a Google image): can't tell what is under the text.
    if (
      cs.backgroundImage.includes('url(') &&
      n !== document.documentElement &&
      n !== document.body
    )
      return { kind: 'unknown' };
    const bg = parseCssColor(cs.backgroundColor);
    if (bg && bg.a > 0) {
      layers.push(bg);
      if (bg.a >= OPAQUE)
        return {
          kind: 'backdrop',
          backdrop: stackBackdrop(solidBackdrop(bg), layers.slice(0, -1)),
          photo: false,
        };
    }
  }
  const photo = ctx.photoAt(x, y);
  return {
    kind: 'backdrop',
    backdrop: stackBackdrop(photo ?? solidBackdrop(ctx.page), layers),
    photo: Boolean(photo),
  };
}

/** Scans the visible page; answers request `id`. */
export function scanReadability(id: number, ctx: ScanContext): CheckResult {
  const seen = new Set<Element>();
  const failing: CheckItem[] = [];
  let scanned = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node && seen.size < MAX_ELEMENTS; node = walker.nextNode()) {
    const text = node.textContent?.trim() ?? '';
    const el = node.parentElement;
    if (text.length < 2 || !el || seen.has(el) || isOwnNode(el)) continue;
    seen.add(el);
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    const rect = el.getBoundingClientRect();
    if (!onScreen(rect)) continue;
    const color = parseCssColor(cs.color);
    if (!color || color.a === 0) continue;
    const x = rect.left + Math.min(rect.width, 8);
    const y = rect.top + rect.height / 2;
    const chip = el.closest(`[${EVENT_ATTR}]`);
    const role = roleOf(el, Boolean(chip));
    const target = textTarget(role, parseFloat(cs.fontSize) || 14);
    const b = behind(el, x, y, ctx);
    if (b.kind === 'unknown') continue;
    scanned++;
    let contrast: number;
    let bgHex: string;
    let photo = false;
    let image = false;
    let calendar: string | undefined;
    if (b.kind === 'image') {
      const c = ctx.imageContrast(b.cal);
      if (c === null) continue;
      contrast = c;
      bgHex = 'picture';
      image = true;
      calendar = `#${b.cal}`;
    } else {
      contrast = textContrast(color, b.backdrop);
      photo = b.photo;
      // The worse end of the backdrop, to show.
      const lo = textContrast(color, solidBackdrop(b.backdrop.lo));
      const hi = textContrast(color, solidBackdrop(b.backdrop.hi));
      bgHex = rgbToHex(lo <= hi ? b.backdrop.lo : b.backdrop.hi);
    }
    if (contrast >= target) continue;
    const name = calendar ? ctx.calendarName(calendar) : null;
    failing.push({
      text: snippet(text),
      role,
      where: [ctx.whereAt(x, y), chip ? 'event' : null, name].filter(Boolean).join(' · '),
      contrast: Math.round(contrast * 100) / 100,
      target,
      color: rgbToHex(color),
      bg: bgHex,
      photo,
      ...(calendar ? { calendar, image } : {}),
    });
  }
  return { id, at: Date.now(), scheme: ctx.scheme, scanned, ...summarize(failing) };
}
