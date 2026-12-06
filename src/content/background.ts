/**
 * Paints the background photo behind Google Calendar.
 *
 * How it works:
 * - A fixed layer (photo + a veil in the page's own surface color) sits at z-index -1, under the page.
 * - Plain page surfaces (white / near-black panels) inside the themed area are marked
 *   `data-swatch-clear` and made transparent; colored things (events, today marker, selections,
 *   lines, pop-ups) are left alone. The containers between <html> and that area are cleared too.
 * - "grid" and "peek" clip the layer to the main area or the time grid; "page" shows it everywhere.
 * - A MutationObserver keeps up as Google redraws.
 */
import css from './styles/background.css?inline';
import { NEVER_CLEAR, SELECTORS } from './selectors';
import { WHITE, parseCssColor, relativeLuminance, type RGB } from '../lib/color';
import { coverBox, regionInImage, type Box } from '../lib/cover';
import type { StoredImage } from '../lib/image';
import { autoReadability, regionStats, type LumGrid, type Readability } from '../lib/readability';
import type { AutoReadout } from '../lib/storage';
import { isSurfaceColor, schemeOf, type Scheme } from '../lib/surface';
import type { Background } from '../lib/theme';

const ROOT_ATTR = 'data-swatch-bg';
const CLEAR_ATTR = 'data-swatch-clear';
/** A page surface we made transparent. */
const CLEAR_SURFACE = 's';
/** A container above the themed area (or the area itself), always transparent. */
const CLEAR_ANCESTOR = 'a';
const LAYER_ID = 'swatch-bg-layer';
const STYLE_ID = 'swatch-bg-style';
const CSS_VARS = ['--swatch-dim', '--swatch-blur', '--swatch-surface', '--swatch-frame'];
/** Elements thinner than this are lines and dividers, not panels. */
const MIN_PANEL_SIZE = 3;
/** Wait for Google to settle before a full rescan. */
const RESET_DELAY_MS = 300;
const LOG = '[Swatch]';

export type PaintInput = { bg: Background; imageKey: string; image: StoredImage; lum: LumGrid };

/** Sets a CSS property only if it changed, to avoid needless style work and mutation records. */
function setStyle(el: HTMLElement, prop: string, value: string): void {
  if (el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value);
}

const cssRgb = ({ r, g, b }: RGB) => `rgb(${r} ${g} ${b})`;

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

function unionBox(els: Iterable<Element>): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    x0 = Math.min(x0, r.left);
    y0 = Math.min(y0, r.top);
    x1 = Math.max(x1, r.right);
    y1 = Math.max(y1, r.bottom);
  }
  return x0 < x1 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

export class BackgroundPainter {
  private input: PaintInput | null = null;
  private scope: Element | null = null;
  private surface: RGB = WHITE;
  private scheme: Scheme = 'light';
  private style: HTMLStyleElement | null = null;
  private layer: HTMLDivElement | null = null;
  private imageEl: HTMLDivElement | null = null;
  private shownImageKey: string | null = null;
  private observer: MutationObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private pendingRoots = new Set<Element>();
  private pendingAttrs = new Set<Element>();
  private batchFrame = 0;
  private resetTimer = 0;
  private lastAuto = '';
  private warnedNoScope = false;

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
    if (!prev || prev.bg.placement !== input.bg.placement) this.resetScope();
    else this.updateLayout();
  }

  /**
   * Removes every trace of the background from the page, including anything left behind by a
   * previous copy of this script (before an extension reload).
   */
  clear(): void {
    this.detach();
    this.unmarkAll();
    this.html.removeAttribute(ROOT_ATTR);
    for (const v of CSS_VARS) this.html.style.removeProperty(v);
    if (this.html.getAttribute('style') === '') this.html.removeAttribute('style');
    document.getElementById(LAYER_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
    this.layer = this.imageEl = this.style = null;
  }

  /** Stops watching the page but leaves the DOM as it is (used when this script is orphaned). */
  private detach(): void {
    this.input = null;
    this.scope = null;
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
    document.getElementById(LAYER_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    (document.head ?? this.html).append(style);
    this.style = style;

    const layer = document.createElement('div');
    layer.id = LAYER_ID;
    layer.setAttribute('aria-hidden', 'true');
    const image = document.createElement('div');
    image.className = 'swatch-bg-image';
    const veil = document.createElement('div');
    veil.className = 'swatch-bg-veil';
    layer.append(image, veil);
    this.html.append(layer);
    this.layer = layer;
    this.imageEl = image;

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

  private findScope(): Element | null {
    if (!this.input) return null;
    return this.input.bg.placement === 'page'
      ? document.body
      : document.querySelector(SELECTORS.main);
  }

  // ---- Change tracking -------------------------------------------------------------------

  private onMutations = (records: MutationRecord[]): void => {
    const { layer, html } = this;
    // Our own writes (layer styles, CSS variables on <html>) also land here; they must not
    // schedule another batch, or every batch would trigger the next one.
    let relevant = false;
    for (const r of records) {
      const t = r.target;
      if (layer && (t === layer || layer.contains(t))) continue;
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
          if (n === layer || n === this.style) continue;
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
    const scope = this.findScope();
    if (scope !== this.scope) {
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
    this.updateLayout();
  }

  // ---- Making surfaces see-through -------------------------------------------------------

  private unmarkAll(): void {
    for (const el of document.querySelectorAll(`[${CLEAR_ATTR}]`)) el.removeAttribute(CLEAR_ATTR);
  }

  /** Finds the themed area, reads the page's own colors, and marks every surface from scratch. */
  private resetScope(): void {
    if (!this.input || !this.layer) return;
    clearTimeout(this.resetTimer);
    this.resetTimer = 0;
    this.pendingRoots.clear();
    this.pendingAttrs.clear();
    this.resizeObserver?.disconnect();
    this.unmarkAll();
    this.html.removeAttribute(ROOT_ATTR);

    const scope = this.findScope();
    this.scope = scope;
    if (!scope) {
      // Calendar has not drawn its main area yet (or Google changed the page): leave it untouched.
      this.layer.hidden = true;
      if (!this.warnedNoScope) console.info(LOG, 'waiting for the calendar area to appear');
      this.warnedNoScope = true;
      return;
    }
    this.warnedNoScope = false;

    // Read Google's real colors while none of our styling is applied.
    this.surface = firstOpaqueBackground(scope) ?? WHITE;
    const frame = firstOpaqueBackground(scope.parentElement) ?? this.surface;
    this.scheme = schemeOf(this.surface);
    setStyle(this.html, '--swatch-surface', cssRgb(this.surface));
    setStyle(this.html, '--swatch-frame', cssRgb(frame));
    this.html.setAttribute(ROOT_ATTR, this.input.bg.placement);

    for (let el: Element | null = scope; el && el !== this.html; el = el.parentElement) {
      el.setAttribute(CLEAR_ATTR, CLEAR_ANCESTOR);
    }
    this.classify(scope.querySelectorAll('*'));
    this.resizeObserver?.observe(scope);
    this.updateLayout();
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
      const c = parseCssColor(getComputedStyle(el).backgroundColor);
      return c !== null && isSurfaceColor(c);
    });
    for (const el of surfaces) el.setAttribute(CLEAR_ATTR, CLEAR_SURFACE);
  }

  // ---- Layout and readability ------------------------------------------------------------

  private updateLayout(): void {
    const { input, layer, scope } = this;
    if (!input || !layer) return;
    if (!scope) {
      layer.hidden = true;
      return;
    }
    layer.hidden = false;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const { placement } = input.bg;
    let region: Box = { x: 0, y: 0, w: vw, h: vh };
    if (placement === 'grid') region = boxOf(scope);
    if (placement === 'peek')
      region = unionBox(scope.querySelectorAll(SELECTORS.grid)) ?? boxOf(scope);

    const px = (v: number) => `${Math.round(v)}px`;
    setStyle(
      layer,
      'clip-path',
      placement === 'page'
        ? ''
        : `inset(${px(region.y)} ${px(vw - region.x - region.w)} ${px(vh - region.y - region.h)} ${px(region.x)})`,
    );

    let r: Readability = { dim: input.bg.dim, blur: input.bg.blur };
    if (input.bg.auto) {
      const display = coverBox(
        input.image.width,
        input.image.height,
        { x: 0, y: 0, w: vw, h: vh },
        input.bg.focus,
      );
      const stats = regionStats(input.lum, regionInImage(display, region));
      r = autoReadability(stats, relativeLuminance(this.surface), this.scheme);
      const readout: AutoReadout = {
        imageKey: input.imageKey,
        placement,
        focus: input.bg.focus,
        dim: r.dim,
        blur: r.blur,
        scheme: this.scheme,
      };
      const key = JSON.stringify(readout);
      if (key !== this.lastAuto) {
        this.lastAuto = key;
        this.onAuto(readout);
      }
    }
    setStyle(this.html, '--swatch-dim', String(r.dim));
    setStyle(this.html, '--swatch-blur', `${r.blur}px`);
  }
}
