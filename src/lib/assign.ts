/**
 * Which palette color each Google calendar color becomes (`theme.calendarColors`).
 * Keys and values are lowercase `#rrggbb`.
 */
import { seededRandom } from './extract';

export type Mapping = Record<string, string>;
/** A Google calendar color seen on the page, and how many events use it. */
export type SeenColor = { key: string; count: number };

/** Busiest first; ties broken by color so every tab orders them the same way. */
export function byBusiest(seen: SeenColor[]): SeenColor[] {
  return [...seen].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/**
 * Keeps assignments that still point at a palette color, then gives each new Google color the
 * least-used palette color (ties: earlier in the palette), busiest calendars first.
 * The same inputs always give the same mapping, so two open tabs agree.
 */
export function assignColors(seen: SeenColor[], palette: string[], existing: Mapping): Mapping {
  const out: Mapping = {};
  for (const [k, v] of Object.entries(existing)) if (palette.includes(v)) out[k] = v;
  if (palette.length === 0) return out;
  const uses = new Map(palette.map((p) => [p, 0]));
  for (const v of Object.values(out)) uses.set(v, (uses.get(v) ?? 0) + 1);
  for (const { key } of byBusiest(seen)) {
    if (out[key]) continue;
    let pick = palette[0];
    for (const p of palette) if (uses.get(p)! < uses.get(pick)!) pick = p;
    out[key] = pick;
    uses.set(pick, uses.get(pick)! + 1);
  }
  return out;
}

/** True when both map the same Google colors to the same palette colors. */
export const sameMapping = (a: Mapping, b: Mapping) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

/**
 * A fresh random assignment for `keys` (busiest first): a shuffled palette, used in turn, so
 * calendars get different colors while there are enough. Tries to differ from `current`.
 */
export function shuffleColors(
  keys: string[],
  palette: string[],
  current: Mapping,
  seed = Date.now(),
): Mapping {
  if (palette.length === 0 || keys.length === 0) return { ...current };
  const rand = seededRandom(seed);
  let out: Mapping = {};
  for (let attempt = 0; attempt < 10; attempt++) {
    const order = [...palette];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    out = { ...current };
    keys.forEach((k, i) => (out[k] = order[i % order.length]));
    if (!sameMapping(out, current)) break;
  }
  return out;
}

/**
 * Carries a mapping over to a new palette by position: a calendar that had palette color #2
 * gets the new palette's color #2. Calendars whose slot no longer exists are dropped (and get
 * reassigned when next seen).
 */
export function remapToPalette(
  mapping: Mapping,
  oldPalette: string[],
  newPalette: string[],
): Mapping {
  const out: Mapping = {};
  for (const [k, v] of Object.entries(mapping)) {
    const i = oldPalette.indexOf(v);
    if (i >= 0 && i < newPalette.length) out[k] = newPalette[i];
  }
  return out;
}
