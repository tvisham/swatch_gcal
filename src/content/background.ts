/**
 * Paints the background photo behind Google Calendar.
 *
 * How it works:
 * - A fixed layer sits at z-index -1, under the page. It holds the photo, a backing per page
 *   region over it (color + opacity, see src/lib/backing.ts), and up to two solid "plates" in
 *   the page's own surface color.
 * - Plain page surfaces (white / near-black panels) are marked `data-swatch-clear` and made
 *   transparent; colored things (events, today marker, selections, lines, buttons, pop-ups) are
 *   left alone. The containers between <html> and the cleared area are cleared too.
 * - `planPlacement` (src/lib/placement.ts) decides, per placement, which area is cleared, where
 *   the photo shows, and where the plates go:
 *     Grid  - clear the calendar area, photo clipped to it.
 *     Page  - clear the whole page, photo everywhere.
 *     Peek  - clear the calendar area, plate under it, photo clipped to the time grid.
 *     Frame - clear the whole page, photo everywhere, plate over the time grid.
 * - A MutationObserver keeps up as Google redraws.
 * - Debug mode (localStorage 'swatch:debug' = '1' on calendar.google.com, then reload) outlines
 *   what was found and logs a summary.
 */
import css from './styles/background.css?inline';
import { NEVER_CLEAR, SELECTORS } from './selectors';
import {
  BG_LAYER_ID as LAYER_ID,
  BG_STYLE_ID as STYLE_ID,
  CLEAR_ATTR,
  DEBUG_ID,
  RC_ATTR,
  SURFACE_TOKEN,
  isOwnNode,
  withOwnStylesOff,
} from './shared';
import {
  autoBacking,
  backingBoxes,
  PHOTO_REGIONS,
  regionBoxes,
  shownBacking,
  veilColors,
  type Veil,
} from '../lib/backing';
import { WHITE, parseCssColor, rgbToHex, type RGB } from '../lib/color';
import type { Box } from '../lib/cover';
import type { StoredImage } from '../lib/image';
import {
  intersectBox,
  planPlacement,
  unionBoxes,
  visibleTimeGrid,
  type PageLayout,
  type PlacementPlan,
} from '../lib/placement';
import type { LumGrid } from '../lib/readability';
import type { AutoReadout } from '../lib/storage';
import { isSurfaceColor, schemeOf, type Scheme } from '../lib/surface';
import { backingPlanKey, planningText, textHue } from '../lib/textColors';
import { REGIONS, type Background, type Placement, type Region, type Theme } from '../lib/theme';

const ROOT_ATTR = 'data-swatch-bg';
/** A page surface we made transparent. */
const CLEAR_SURFACE = 's';
/** A container above the cleared area (or the area itself), always transparent. */
const CLEAR_ANCESTOR = 'a';
const CSS_VARS = ['--swatch-blur', '--swatch-surface', '--swatch-frame', '--swatch-pill'];
/** On the page root while frosted pills sit behind labels over the photo. */
export const PILLS_ATTR = 'data-swatch-pills';
/** Elements thinner than this are lines and dividers, not panels. */
const MIN_PANEL_SIZE = 3;
/** Wait for Google to settle before a full rescan. */
const RESET_DELAY_MS = 300;
const LOG = '[Swatch]';

export type PaintInput = {
  bg: Background;
  imageKey: string;
  image: StoredImage;
  lum: LumGrid;
  /** What the veil is planned against: the palette (for its hue) and the label color setting. */
  theme: Pick<Theme, 'roles' | 'palette' | 'text' | 'labelBackdrops'>;
};

/** Sets a CSS property only if it changed, to avoid needless style work and mutation records. */
function setStyle(el: HTMLElement, prop: string, value: string): void {
  if (el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value);
}

const cssRgb = ({ r, g, b }: RGB) => `rgb(${r} ${g} ${b})`;
const px = (v: number) => `${Math.round(v)}px`;

function firstOpaqueBackground(start: Element | null): RGB | null {
  for (let el = start; el; el = el.parentElement) {
    const c = parseCssColor(getComputedStyle(el).backgroundColor);
    if (c && c.a >= 0.95) return c;
  }
  return null;
}

function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

/**
 * The time grid's scrolling area: the biggest element in the calendar area that scrolls up and
 * down. Found by structure rather than a selector, because the day headers and all-day row sit
 * outside it and stay put while it scrolls. Month view has none.
 */
function findScroller(main: Element): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestArea = 0;
  for (const el of main.querySelectorAll('*')) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.scrollHeight - el.clientHeight <= 1) continue;
    const overflow = getComputedStyle(el).overflowY;
    if (overflow !== 'auto' && overflow !== 'scroll') continue;
    if (el.closest(NEVER_CLEAR)) continue;
    const area = el.clientWidth * el.clientHeight;
    if (area > bestArea) {
      best = el;
      bestArea = area;
    }
  }
  return best;
}

/**
 * The area the fixed layer covers. Uses clientWidth/Height, not innerWidth/Height, because a
 * fixed element with inset 0 stops at the page scrollbar.
 */
function viewportBox(): Box {
  const { clientWidth, clientHeight } = document.documentElement;
  return { x: 0, y: 0, w: clientWidth, h: clientHeight };
}

/** Clip-path that shows only `box` of a viewport-sized element. */
function insetClip(box: Box | null): string {
  if (!box) return '';
  const { w: vw, h: vh } = viewportBox();
  return `inset(${px(box.y)} ${px(vw - box.x - box.w)} ${px(vh - box.y - box.h)} ${px(box.x)})`;
}

function placeBox(el: HTMLElement, box: Box | null, radius = ''): void {
  el.hidden = !box;
  if (!box) return;
  setStyle(el, 'left', px(box.x));
  setStyle(el, 'top', px(box.y));
  setStyle(el, 'width', px(box.w));
  setStyle(el, 'height', px(box.h));
  setStyle(el, 'border-radius', radius);
}

const describe = (el: Element | null) => {
  if (!el) return 'not found';
  const role = el.getAttribute('role');
  const r = el.getBoundingClientRect();
  return `<${el.tagName.toLowerCase()}${role ? ` role="${role}"` : ''}> ${Math.round(r.width)}×${Math.round(r.height)}`;
};

function debugEnabled(): boolean {
  try {
    return localStorage.getItem('swatch:debug') === '1';
  } catch {
    return false;
  }
}

/** Where the cleared area is: the calendar area, or the whole page. */
const clearsPage = (p: Placement) => p === 'page' || p === 'frame';

const inBox = (b: Box, x: number, y: number) =>
  x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;

export class BackgroundPainter {
  private input: PaintInput | null = null;
  /** The calendar area. */
  private main: Element | null = null;
  /** Where surfaces are cleared: the calendar area, or <body>. */
  private scope: Element | null = null;
  /** The time grid's scrolling area, cached between batches. */
  private scroller: HTMLElement | null = null;
  private mainRadius = '';
  private surface: RGB = WHITE;
  private scheme: Scheme = 'light';
  private layer: HTMLDivElement | null = null;
  private photoEl: HTMLDivElement | null = null;
  private imageEl: HTMLDivElement | null = null;
  private backingsEl: HTMLDivElement | null = null;
  private plateUnder: HTMLDivElement | null = null;
  private plateOver: HTMLDivElement | null = null;
  private debugEl: HTMLDivElement | null = null;
  private shownImageKey: string | null = null;
  private observer: MutationObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private pendingRoots = new Set<Element>();
  private pendingAttrs = new Set<Element>();
  private batchFrame = 0;
  private resetTimer = 0;
  private lastAuto = '';
  /** The page layout and photo-backed boxes last drawn, for "Check readability". */
  private lastLayout: PageLayout | null = null;
  private lastVeils: { region: Region; box: Box }[] = [];
  private warnedNoScope = false;
  private warnedNoTimeGrid = false;
  private readonly debug = debugEnabled();

  /**
   * @param onAuto called when auto readability picks new values.
   * @param isAlive false once the extension was reloaded and this script is orphaned.
   */
  constructor(
    private readonly onAuto: (r: AutoReadout) => void,
    private readonly isAlive: () => boolean,
  ) {}

  private get html() {
    return document.documentElement;
  }

  /** Shows (or updates) the background. */
  paint(input: PaintInput): void {
    const prev = this.input;
    this.input = input;
    if (!prev) this.mount();
    this.updateImage();
    if (!prev || prev.bg.placement !== input.bg.placement) {
      this.warnedNoTimeGrid = false;
      this.resetScope();
    } else this.updateLayout();
  }

  /**
   * Removes every trace of the background from the page, including anything left behind by a
   * previous copy of this script (before an extension reload).
   */
  clear(): void {
    this.detach();
    this.unmarkAll();
    this.html.removeAttribute(ROOT_ATTR);
    this.html.removeAttribute(PILLS_ATTR);
    for (const v of CSS_VARS) this.html.style.removeProperty(v);
    if (this.html.getAttribute('style') === '') this.html.removeAttribute('style');
    for (const id of [LAYER_ID, STYLE_ID, DEBUG_ID]) document.getElementById(id)?.remove();
    this.layer = this.photoEl = this.imageEl = this.plateUnder = this.plateOver = null;
    this.backingsEl = null;
    this.debugEl = null;
    this.lastLayout = null;
    this.lastVeils = [];
  }

  /** The page region at a point (viewport px), or null before the layout is known. */
  regionAt(x: number, y: number): Region | null {
    if (!this.lastLayout) return null;
    const boxes = regionBoxes(this.lastLayout);
    return REGIONS.find((r) => boxes[r].some((b) => inBox(b, x, y))) ?? null;
  }

  /** The region whose photo shows at a point, or null where the page is solid. */
  photoAt(x: number, y: number): Region | null {
    return this.lastVeils.find((v) => inBox(v.box, x, y))?.region ?? null;
  }

  /** Stops watching the page but leaves the DOM as it is (used when this script is orphaned). */
  private detach(): void {
    this.input = null;
    this.main = this.scope = this.scroller = null;
    this.observer?.disconnect();
    this.resizeObserver?.disconnect();
    this.observer = this.resizeObserver = null;
    window.removeEventListener('resize', this.scheduleBatch);
    cancelAnimationFrame(this.batchFrame);
    clearTimeout(this.resetTimer);
    this.batchFrame = this.resetTimer = 0;
    this.pendingRoots.clear();
    this.pendingAttrs.clear();
    this.shownImageKey = null;
    this.lastAuto = '';
  }

  private mount(): void {
    // A previous copy of this script (before an extension reload) may have left its nodes behind.
    for (const id of [LAYER_ID, STYLE_ID, DEBUG_ID]) document.getElementById(id)?.remove();

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    (document.head ?? this.html).append(style);

    const div = (className: string) => {
      const d = document.createElement('div');
      d.className = className;
      return d;
    };
    const layer = document.createElement('div');
    layer.id = LAYER_ID;
    layer.setAttribute('aria-hidden', 'true');
    this.plateUnder = div('swatch-bg-plate swatch-bg-plate-under');
    this.photoEl = div('swatch-bg-photo');
    this.imageEl = div('swatch-bg-image');
    this.backingsEl = div('swatch-bg-backings');
    this.photoEl.append(this.imageEl, this.backingsEl);
    this.plateOver = div('swatch-bg-plate swatch-bg-plate-over');
    layer.append(this.plateUnder, this.photoEl, this.plateOver);
    this.html.append(layer);
    this.layer = layer;

    if (this.debug) {
      this.debugEl = document.createElement('div');
      this.debugEl.id = DEBUG_ID;
      this.html.append(this.debugEl);
    }

    this.observer = new MutationObserver(this.onMutations);
    this.observer.observe(this.html, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
    this.resizeObserver = new ResizeObserver(this.scheduleBatch);
    window.addEventListener('resize', this.scheduleBatch);
  }

  private updateImage(): void {
    const { input, imageEl } = this;
    if (!input || !imageEl) return;
    if (this.shownImageKey !== input.imageKey) {
      // isStoredImage already checked this is a plain base64 data URL, so it is safe in url("").
      imageEl.style.backgroundImage = `url("${input.image.dataUrl}")`;
      this.shownImageKey = input.imageKey;
    }
    const [fx, fy] = input.bg.focus;
    imageEl.style.backgroundPosition = `${fx * 100}% ${fy * 100}%`;
  }

  private findMain(): Element | null {
    return document.querySelector(SELECTORS.main);
  }

  private findScope(main: Element | null): Element | null {
    if (!this.input) return null;
    return clearsPage(this.input.bg.placement) ? document.body : main;
  }

  /** Swatch's own nodes (this layer, the recolor sheet, the panel); their mutations are ignored. */
  private isOurs(n: Node): boolean {
    return isOwnNode(n);
  }

  // ---- Change tracking -------------------------------------------------------------------

  private onMutations = (records: MutationRecord[]): void => {
    const { html } = this;
    // Our own writes (layer styles, CSS variables on <html>) also land here; they must not
    // schedule another batch, or every batch would trigger the next one.
    let relevant = false;
    for (const r of records) {
      const t = r.target;
      if (this.isOurs(t)) continue;
      if (r.type === 'attributes' && t === html && r.attributeName === 'style') continue;
      relevant = true;
      if (r.type === 'attributes') {
        if (t === html) {
          this.scheduleReset(); // a class change on <html> may be a light/dark switch
          continue;
        }
        if (!(t instanceof Element)) continue;
        if (t.getAttribute(CLEAR_ATTR) === CLEAR_ANCESTOR) this.scheduleReset();
        else if (this.scope?.contains(t)) this.pendingAttrs.add(t);
      } else {
        for (const n of r.addedNodes) {
          if (this.isOurs(n)) continue;
          if (
            n instanceof HTMLStyleElement ||
            (n instanceof HTMLLinkElement && n.rel === 'stylesheet')
          ) {
            this.scheduleReset(); // new page styles can change colors anywhere
          } else if (n instanceof Element && this.scope?.contains(n)) {
            this.pendingRoots.add(n);
          }
        }
      }
    }
    if (relevant) this.scheduleBatch();
  };

  private scheduleBatch = (): void => {
    if (this.batchFrame || !this.input) return;
    this.batchFrame = requestAnimationFrame(() => {
      this.batchFrame = 0;
      this.processBatch();
    });
  };

  private scheduleReset(): void {
    clearTimeout(this.resetTimer);
    this.resetTimer = window.setTimeout(() => {
      this.resetTimer = 0;
      if (this.input) this.resetScope();
    }, RESET_DELAY_MS);
  }

  private processBatch(): void {
    if (!this.input) return;
    if (!this.isAlive()) {
      this.detach();
      return;
    }
    const main = this.findMain();
    const scope = this.findScope(main);
    if (main !== this.main || scope !== this.scope) {
      this.resetScope();
      return;
    }
    if (!this.html.hasAttribute(ROOT_ATTR)) {
      this.resetScope();
      return;
    }
    if (scope) {
      const els: Element[] = [];
      for (const root of this.pendingRoots) {
        if (!root.isConnected || !scope.contains(root)) continue;
        els.push(root, ...root.querySelectorAll('*'));
      }
      for (const el of this.pendingAttrs) if (el.isConnected) els.push(el);
      this.classify(els);
    }
    this.pendingRoots.clear();
    this.pendingAttrs.clear();
    if (main && this.scroller && !(this.scroller.isConnected && main.contains(this.scroller))) {
      this.scroller = findScroller(main); // Google swapped the view
      if (this.scroller) this.resizeObserver?.observe(this.scroller);
    }
    this.updateLayout();
  }

  // ---- Making surfaces see-through -------------------------------------------------------

  private unmarkAll(): void {
    for (const el of document.querySelectorAll(`[${CLEAR_ATTR}]`)) el.removeAttribute(CLEAR_ATTR);
  }

  /** Finds the calendar area, reads the page's own colors, and marks every surface from scratch. */
  private resetScope(): void {
    if (!this.input || !this.layer) return;
    clearTimeout(this.resetTimer);
    this.resetTimer = 0;
    this.pendingRoots.clear();
    this.pendingAttrs.clear();
    this.resizeObserver?.disconnect();
    this.unmarkAll();
    this.html.removeAttribute(ROOT_ATTR);

    const main = this.findMain();
    const scope = this.findScope(main);
    this.main = main;
    this.scope = scope;
    this.scroller = null;
    if (!scope) {
      // Calendar has not drawn its main area yet (or Google changed the page): leave it untouched.
      this.layer.hidden = true;
      if (!this.warnedNoScope) console.info(LOG, 'waiting for the calendar area to appear');
      this.warnedNoScope = true;
      return;
    }
    this.warnedNoScope = false;
    this.scroller = main ? findScroller(main) : null;
    const layout = this.measureLayout();
    if (!planPlacement(this.input.bg.placement, layout)) {
      this.pauseForMissingTimeGrid();
      if (this.debug) {
        this.drawDebug(layout);
        this.logDebug(null);
      }
      return;
    }
    this.warnedNoTimeGrid = false;

    // Read Google's real colors with all of Swatch's styling off (including the palette
    // recoloring). The calendar area's surface is the veil and plate color in every placement.
    const colorSource = main ?? scope;
    const frame = withOwnStylesOff(() => {
      this.surface = firstOpaqueBackground(colorSource) ?? WHITE;
      this.mainRadius = main ? getComputedStyle(main).borderRadius : '';
      return firstOpaqueBackground(colorSource.parentElement) ?? this.surface;
    });
    this.scheme = schemeOf(this.surface);
    setStyle(this.html, '--swatch-surface', cssRgb(this.surface));
    setStyle(this.html, '--swatch-frame', cssRgb(frame));
    this.html.setAttribute(ROOT_ATTR, this.input.bg.placement);

    for (let el: Element | null = scope; el && el !== this.html; el = el.parentElement) {
      el.setAttribute(CLEAR_ATTR, CLEAR_ANCESTOR);
    }
    withOwnStylesOff(() => this.classify(scope.querySelectorAll('*')));

    this.resizeObserver?.observe(scope);
    if (main) {
      if (main !== scope) this.resizeObserver?.observe(main);
      if (this.scroller) this.resizeObserver?.observe(this.scroller);
    }
    const plan = this.updateLayout();
    if (this.debug) this.logDebug(plan);
  }

  private pauseForMissingTimeGrid(): void {
    if (this.layer) this.layer.hidden = true;
    this.unmarkAll();
    this.html.removeAttribute(ROOT_ATTR);
    if (!this.warnedNoTimeGrid) {
      console.warn(
        LOG,
        `background paused: "${this.input?.bg.placement}" needs a time-grid region, but none was found; check the day-cell selector in selectors.ts`,
      );
      this.warnedNoTimeGrid = true;
    }
  }

  /** Marks the plain page surfaces among `els`. Reads first, then writes, to avoid layout thrash. */
  private classify(els: Iterable<Element>): void {
    const candidates: HTMLElement[] = [];
    for (const el of els) {
      if (!(el instanceof HTMLElement)) continue;
      const mark = el.getAttribute(CLEAR_ATTR);
      if (mark === CLEAR_ANCESTOR) continue;
      if (mark) el.removeAttribute(CLEAR_ATTR); // re-read its real color
      candidates.push(el);
    }
    const surfaces = candidates.filter((el) => {
      if (el.closest(NEVER_CLEAR)) return false;
      if (el.offsetWidth < MIN_PANEL_SIZE || el.offsetHeight < MIN_PANEL_SIZE) return false;
      // The palette recolorer tags page backgrounds and panels; tinted, they may no longer
      // look like Google's plain surfaces, but they still are.
      if (SURFACE_TOKEN.test(el.getAttribute(RC_ATTR) ?? '')) return true;
      const c = parseCssColor(getComputedStyle(el).backgroundColor);
      return c !== null && isSurfaceColor(c);
    });
    for (const el of surfaces) el.setAttribute(CLEAR_ATTR, CLEAR_SURFACE);
  }

  // ---- Layout and readability ------------------------------------------------------------

  /** Boxes of the calendar area and its visible time grid, in viewport pixels. */
  private measureLayout() {
    const viewport = viewportBox();
    const { main, scroller } = this;
    if (!main) return { viewport, main: null, timeGrid: null, cells: null, scrollerBox: null };
    const mainBox = boxOf(main);
    const cells = unionBoxes([...main.querySelectorAll(SELECTORS.dayCell)].map(boxOf));
    const scrollerBox = scroller ? boxOf(scroller) : null;
    const grid = visibleTimeGrid(cells, scrollerBox);
    const timeGrid = grid && intersectBox(grid, mainBox);
    return { viewport, main: mainBox, timeGrid, cells, scrollerBox };
  }

  private updateLayout(): PlacementPlan | null {
    const { input, layer, photoEl, plateUnder, plateOver } = this;
    if (!input || !layer || !photoEl || !plateUnder || !plateOver) return null;
    const layout = this.measureLayout();
    const plan = this.scope ? planPlacement(input.bg.placement, layout) : null;
    if (this.debug) this.drawDebug(layout);
    if (!plan) {
      this.pauseForMissingTimeGrid();
      return null;
    }
    layer.hidden = false;

    setStyle(photoEl, 'clip-path', insetClip(plan.photo));
    placeBox(plateUnder, plan.plateUnder, this.mainRadius);
    placeBox(plateOver, plan.plateOver);

    const { bg } = input;
    const veils = backingBoxes(plan, layout);
    this.lastLayout = layout;
    this.lastVeils = veils;
    // The veil is planned against the label color actually used, on the far side from it.
    const text = planningText(input.theme, this.scheme);
    const veil = veilColors(bg, textHue(input.theme), text);
    const auto = autoBacking(
      input.lum,
      input.image,
      bg.focus,
      plan,
      layout,
      veil,
      text,
      input.theme.labelBackdrops,
    );
    const shown = shownBacking(bg, auto);
    const hex = (c: RGB) => rgbToHex(c);
    const readout: AutoReadout = {
      imageKey: input.imageKey,
      placement: bg.placement,
      focus: bg.focus,
      colors: Object.fromEntries(REGIONS.map((r) => [r, bg.backing[r].color])) as Record<
        Region,
        string
      >,
      blur: auto.blur,
      opacity: auto.opacity,
      scheme: this.scheme,
      busy: auto.busy,
      range: auto.range,
      pill: auto.pill,
      backdropsOn: auto.backdropsOn,
      veil: Object.fromEntries(REGIONS.map((r) => [r, hex(veil[r])])) as Record<Region, string>,
      shown: shown.opacity,
      text: hex(text),
      plan: backingPlanKey(input.theme),
    };
    const key = JSON.stringify(readout);
    if (key !== this.lastAuto) {
      this.lastAuto = key;
      this.onAuto(readout);
    }
    this.drawBackings(veils, veil, shown.opacity);
    setStyle(this.html, '--swatch-blur', `${shown.blur}px`);
    // Label backdrops: frosted pills in the veil color of the photo regions.
    const pillRegion = PHOTO_REGIONS[bg.placement][0];
    if (auto.backdropsOn && pillRegion) {
      const c = veil[pillRegion];
      setStyle(this.html, '--swatch-pill', `rgb(${c.r} ${c.g} ${c.b} / ${auto.pill})`);
      if (!this.html.hasAttribute(PILLS_ATTR)) this.html.setAttribute(PILLS_ATTR, '');
    } else {
      this.html.removeAttribute(PILLS_ATTR);
      this.html.style.removeProperty('--swatch-pill');
    }
    return plan;
  }

  /** One absolutely placed box per backing piece, reusing the boxes from last time. */
  private drawBackings(
    veils: Veil[],
    colors: Record<Region, RGB>,
    opacity: Record<Region, number>,
  ): void {
    const host = this.backingsEl;
    if (!host) return;
    while (host.children.length < veils.length) host.append(document.createElement('div'));
    [...host.children].forEach((child, i) => {
      const el = child as HTMLDivElement;
      const v = veils[i];
      placeBox(el, v?.box ?? null);
      if (!v) return;
      setStyle(el, 'background', cssRgb(colors[v.region]));
      setStyle(el, 'opacity', String(opacity[v.region]));
    });
  }

  // ---- Debug mode ------------------------------------------------------------------------

  private drawDebug(layout: ReturnType<BackgroundPainter['measureLayout']>): void {
    const el = this.debugEl;
    if (!el) return;
    const boxes: [string, string, Box | null][] = [
      ['calendar area (main)', '#1a73e8', layout.main],
      ['scrolling area', '#f29900', layout.scrollerBox],
      ['day cells', '#188038', layout.cells],
      ['time grid', '#d01884', layout.timeGrid],
    ];
    el.replaceChildren(
      ...boxes
        .filter(([, , b]) => b)
        .map(([label, color, b], i) => {
          const d = document.createElement('div');
          placeBox(d, b);
          d.style.setProperty('--c', color);
          d.style.margin = `${i * 3}px`; // keep coincident outlines visible
          const tag = document.createElement('span');
          tag.textContent = label;
          tag.style.top = `${i * 14}px`;
          d.append(tag);
          return d;
        }),
    );
  }

  private logDebug(plan: PlacementPlan | null): void {
    const { main } = this;
    console.info(LOG, 'debug', {
      placement: this.input?.bg.placement,
      drawnAs: plan?.placement ?? 'paused (required page region not found)',
      calendarArea: describe(main),
      scrollingArea: describe(this.scroller),
      dayCells: main ? main.querySelectorAll(SELECTORS.dayCell).length : 0,
      timeGrid: this.measureLayout().timeGrid,
      clearedSurfaces: document.querySelectorAll(`[${CLEAR_ATTR}="${CLEAR_SURFACE}"]`).length,
      clearedContainers: document.querySelectorAll(`[${CLEAR_ATTR}="${CLEAR_ANCESTOR}"]`).length,
      surface: cssRgb(this.surface),
      scheme: this.scheme,
    });
  }
}
