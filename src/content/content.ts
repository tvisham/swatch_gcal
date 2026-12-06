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
import { imageLook, type EventImageRule, type StoredEventImage } from '../lib/eventImage';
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
} from '../lib/storage';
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

const painter = new BackgroundPainter((readout) => {
  if (isAlive()) setAutoReadout(readout).catch(() => {});
}, isAlive);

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
  for (const [key, ci] of Object.entries(t.calendarImages)) {
    let img = eventImages.get(ci.imageKey);
    if (!img) {
      const loaded = await loadEventImage(ci.imageKey);
      if (!loaded) continue;
      eventImages.set(ci.imageKey, (img = loaded));
    }
    const tint = t.calendarColors[key] ?? key;
    rules.push({
      key,
      dataUrl: img.dataUrl,
      focus: ci.focus,
      tint,
      overlay: ci.overlay,
      look: imageLook(img.lum, tint, ci.overlay, ci.text),
    });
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
      recolor.apply({
        palette: t.palette,
        mapping: t.calendarColors,
        roles: effectiveRoles(t),
        imageCalendars: Object.keys(t.calendarImages),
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
      painter.paint({ bg, imageKey: loaded.key, image: loaded.image, lum: loaded.lum });
    else painter.clear();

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
});
void apply();
