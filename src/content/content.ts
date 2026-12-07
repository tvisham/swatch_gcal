/**
 * Content script for calendar.google.com: reads the active theme and paints it onto the page,
 * live. The background painter draws the photo; the recolorer applies the palette and roles;
 * the event styler gives chips their shape; the event imager puts calendar pictures in them; the panel offers drag-to-reassign, Shuffle and the
 * on/off switch.
 */
import { BackgroundPainter } from './background';
import { EventImager } from './eventImages';
import { EventStyler } from './eventStyle';
import { Panel } from './panel';
import { Recolorer } from './recolor';
import { assignColors, byBusiest, sameMapping, shuffleColors, type SeenColor } from '../lib/assign';
import {
  calAttrValue,
  imageLook,
  overlayFor,
  patchRange,
  type EventImageRule,
  type StoredEventImage,
} from '../lib/eventImage';
import { PHOTO_REGIONS, REGION_LABEL, veiledBackdrop } from '../lib/backing';
import { hexToRgb, parseCssColor } from '../lib/color';
import { darkEventFill } from '../lib/textColors';
import { lumGridFromDataUrl, type StoredImage } from '../lib/image';
import type { LumGrid } from '../lib/readability';
import { effectiveRoles } from '../lib/roles';
import {
  getActiveTheme,
  getEnabled,
  loadEventImage,
  loadImage,
  onStorageChange,
  patchActiveTheme,
  setAutoReadout,
  setCalendarNames,
  setEnabled,
  getCheckRequest,
  setCheckResult,
  setTextReadout,
  type AutoReadout,
} from '../lib/storage';
import type { Region } from '../lib/theme';
import { scanReadability } from './readabilityCheck';
import type { Backdrop } from '../lib/textColors';
import type { Theme } from '../lib/theme';

const LOG = '[Swatch]';

/** False once the extension is reloaded or removed and this copy of the script is orphaned. */
const isAlive = () => Boolean(chrome.runtime?.id);

const warn = (what: string) => (err: unknown) => {
  if (isAlive()) console.warn(LOG, what, err);
};

let theme: Theme | null = null;
let enabled = true;
/** Calendar colors on the page, as last reported by the recolorer. */
let seen: SeenColor[] = [];

/** The last auto readout, for Check readability. */
let lastReadout: AutoReadout | null = null;

const painter = new BackgroundPainter((readout) => {
  lastReadout = readout;
  // Text colors are worked out against what is really behind them: the veiled photo (or the
  // frosted pill over it, when label backdrops are on).
  recolor.setPhotoBackdrops(
    PHOTO_REGIONS[readout.placement].map((r) => regionBackdrop(readout, r, readout.backdropsOn)),
  );
  if (isAlive()) setAutoReadout(readout).catch(() => {});
}, isAlive);

/** The range of colors behind text in a photo region: the veiled photo, and the pill if asked. */
function regionBackdrop(readout: AutoReadout, r: Region, withPill: boolean): Backdrop {
  const veil = hexToRgb(readout.veil[r]) ?? { r: 255, g: 255, b: 255 };
  const shown = readout.shown[r];
  // A pill in the veil's color on top of the veil is one thicker veil.
  const opacity = withPill ? 1 - (1 - shown) * (1 - readout.pill) : shown;
  return veiledBackdrop(readout.range[r], veil, opacity);
}

/** Title contrast on each picture calendar's chips, by `data-swatch-cal` value. */
const imageContrast = new Map<string, number>();

/** Runs a readability check on this tab if it is the one in view, and stores the result. */
async function runCheck(): Promise<void> {
  const id = await getCheckRequest();
  // Only fresh requests: an old one left in storage is not answered when a tab comes into view.
  if (id === null || id <= lastCheckId || Date.now() - id > 60_000) return;
  if (document.visibilityState !== 'visible') return;
  lastCheckId = id;
  const names = recolor.calendarNames();
  const bodyBg = parseCssColor(getComputedStyle(document.body).backgroundColor);
  const page =
    bodyBg && bodyBg.a > 0.5
      ? bodyBg
      : recolor.scheme === 'dark'
        ? { r: 32, g: 33, b: 36 }
        : { r: 255, g: 255, b: 255 };
  const result = scanReadability(id, {
    scheme: recolor.scheme,
    page,
    whereAt: (x, y) => {
      const r = painter.regionAt(x, y);
      return r ? REGION_LABEL[r] : 'Page';
    },
    photoAt: (x, y) => {
      const r = painter.photoAt(x, y);
      return r && lastReadout ? regionBackdrop(lastReadout, r, false) : null;
    },
    imageContrast: (cal) => imageContrast.get(cal) ?? null,
    calendarName: (key) => names.find((n) => n.key === key)?.name ?? null,
  });
  if (isAlive()) await setCheckResult(result);
}
let lastCheckId = 0;

/** Last calendar names written, so storage is written only when they change. */
let namesWritten = '';

/** New calendar colors on the page get a palette color, and that choice is saved. */
const recolor = new Recolorer((now) => {
  seen = now;
  const names = JSON.stringify(recolor.calendarNames());
  if (names !== namesWritten && isAlive()) {
    namesWritten = names;
    setCalendarNames(JSON.parse(names)).catch(() => {});
  }
  if (!enabled || !theme?.palette.length) return;
  const next = assignColors(seen, theme.palette, theme.calendarColors);
  if (sameMapping(next, theme.calendarColors)) return;
  patchActiveTheme((t) => ({
    ...t,
    calendarColors: assignColors(seen, t.palette, t.calendarColors),
  })).catch(warn('could not save color assignments'));
}, isAlive);

// The editor's Text and accents badges use what text really sits on here.
recolor.onText = (r) => {
  if (!isAlive() || !theme) return;
  const fills = [...new Set(Object.values(theme.calendarColors))].map((hex) =>
    r.scheme === 'dark' ? darkEventFill(hex) : hex,
  );
  setTextReadout({ scheme: r.scheme, backdrop: r.backdrop, fills }).catch(() => {});
};

const styler = new EventStyler();
const imager = new EventImager();

const panel = new Panel({
  onAssign: (key, hex) => {
    patchActiveTheme((t) => ({ ...t, calendarColors: { ...t.calendarColors, [key]: hex } })).catch(
      warn('could not save the new color'),
    );
  },
  onShuffle: () => {
    patchActiveTheme((t) => {
      // Calendars on screen (busiest first), then any others already assigned.
      const keys = [
        ...new Set([...byBusiest(seen).map((s) => s.key), ...Object.keys(t.calendarColors)]),
      ];
      return { ...t, calendarColors: shuffleColors(keys, t.palette, t.calendarColors) };
    }).catch(warn('could not shuffle'));
  },
  onToggle: () => {
    setEnabled(!enabled).catch(warn('could not switch the theme'));
  },
});

/** The decoded photo, kept so slider moves do not reload it. Photo keys never change content. */
let photo: { key: string; image: StoredImage; lum: LumGrid } | null = null;
/** What the background looked like last time, to know when the recolorer must rescan. */
let paintedAs = '';
let generation = 0;
/** Event pictures, by key (keys never change content). */
const eventImages = new Map<string, StoredEventImage>();

/** The stylesheet rules for every calendar that shows a picture (pictures missing from storage are skipped). */
async function imageRules(t: Theme): Promise<EventImageRule[]> {
  const rules: EventImageRule[] = [];
  imageContrast.clear();
  for (const [key, ci] of Object.entries(t.calendarImages)) {
    let img = eventImages.get(ci.imageKey);
    if (!img) {
      const loaded = await loadEventImage(ci.imageKey);
      if (!loaded) continue;
      eventImages.set(ci.imageKey, (img = loaded));
    }
    // In dark mode the chips are the deep, muted fill, so the picture is tinted with that.
    const color = t.calendarColors[key] ?? key;
    const tint = recolor.scheme === 'dark' ? darkEventFill(color) : color;
    const range = patchRange(img, ci.focus);
    const o = {
      text: ci.text,
      layout: t.eventImageLayout,
      titles: t.text.eventTitles,
      style: t.textStyle,
    };
    const overlay = overlayFor(ci, range, tint, o);
    rules.push({
      key,
      dataUrl: img.dataUrl,
      focus: ci.focus,
      tint,
      overlay,
      layout: t.eventImageLayout,
      look: imageLook(range, tint, overlay, o),
    });
    imageContrast.set(calAttrValue(key), rules.at(-1)!.look.contrast);
  }
  return rules;
}

async function loadPhoto(key: string) {
  if (photo?.key === key) return photo;
  const image = await loadImage(key);
  if (!image) return null;
  const lum = await lumGridFromDataUrl(image.dataUrl);
  photo = { key, image, lum };
  return photo;
}

async function apply(): Promise<void> {
  const gen = ++generation;
  try {
    const [t, on] = await Promise.all([getActiveTheme(), getEnabled()]);
    if (gen !== generation) return; // a newer change arrived while we were loading
    theme = t;
    enabled = on;
    panel.update({ palette: t.palette, enabled: on });

    if (!on) {
      // "Back to Google default": remove everything from the page; the theme stays saved.
      painter.clear();
      recolor.clear();
      styler.clear();
      imager.clear();
      paintedAs = '';
      return;
    }

    // Colors first: they need nothing loaded, so they never wait for the photo to decode.
    if (t.palette.length) {
      const roles = effectiveRoles(t);
      const ownAccent = t.text.accents.mode === 'manual' ? t.text.accents.color : undefined;
      recolor.apply({
        palette: t.palette,
        mapping: t.calendarColors,
        roles: ownAccent ? { ...roles, accent: ownAccent } : roles,
        imageCalendars: Object.keys(t.calendarImages),
        text: t.text,
        textStyle: t.textStyle,
      });
      styler.apply(t.eventStyle);
      const rules = await imageRules(t);
      if (gen !== generation) return;
      imager.apply(rules);
    } else {
      // Styles and pictures need the chips the recolorer marks, so they need a palette too.
      recolor.clear();
      styler.clear();
      imager.clear();
    }

    const bg = t.background;
    const loaded = bg?.imageKey ? await loadPhoto(bg.imageKey) : null;
    if (gen !== generation) return;
    if (bg && loaded)
      painter.paint({ bg, imageKey: loaded.key, image: loaded.image, lum: loaded.lum, theme: t });
    else {
      painter.clear();
      lastReadout = null;
      recolor.setPhotoBackdrops(null);
    }

    // Showing, hiding or moving the background changes which panels are see-through.
    const now = bg && loaded ? `${loaded.key}|${bg.placement}` : 'none';
    if (t.palette.length && paintedAs && now !== paintedAs) recolor.rescan();
    paintedAs = now;
  } catch (err) {
    warn('could not apply the theme')(err);
  }
}

console.info(`${LOG} content script loaded on ${location.hostname}`);
onStorageChange((kind) => {
  if (kind.theme || kind.enabled || kind.image) void apply();
  if (kind.checkRequest) runCheck().catch(warn('could not check readability'));
});
void apply();
// A check asked for before this tab loaded (the options page asks, then the user switches tabs).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') runCheck().catch(() => {});
});
