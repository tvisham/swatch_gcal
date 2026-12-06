/**
 * Names shared by the content-script modules (background painter, recolorer, panel), so each can
 * recognise the others' marks and nodes.
 */

/** Background painter: page surfaces made see-through. */
export const CLEAR_ATTR = 'data-swatch-clear';
export const BG_STYLE_ID = 'swatch-bg-style';
export const BG_LAYER_ID = 'swatch-bg-layer';
export const DEBUG_ID = 'swatch-debug';

/** Recolorer: space-separated color tokens, like `cbg-039be5` (see recolor.ts). */
export const RC_ATTR = 'data-swatch-rc';
export const RC_STYLE_ID = 'swatch-rc-style';

/** Event styles (pill, outline, ...): one stylesheet, switched by an attribute on the page root. */
export const EV_STYLE_ID = 'swatch-ev-style';

/** Event pictures: one rule per calendar that shows a picture. */
export const IMG_STYLE_ID = 'swatch-img-style';

/** The in-page Swatch panel (palette, Shuffle, on/off). */
export const PANEL_HOST_ID = 'swatch-panel-host';

/** IDs of every node Swatch adds to the page. */
export const OWN_NODE_IDS = [
  BG_STYLE_ID,
  BG_LAYER_ID,
  DEBUG_ID,
  RC_STYLE_ID,
  EV_STYLE_ID,
  IMG_STYLE_ID,
  PANEL_HOST_ID,
];

/** True for Swatch's own nodes and anything inside them. */
export function isOwnNode(n: Node): boolean {
  for (const id of OWN_NODE_IDS) {
    const own = document.getElementById(id);
    if (own && (n === own || own.contains(n))) return true;
  }
  return false;
}

/**
 * Runs `read` with Swatch's stylesheets switched off, so computed styles show Google's own
 * colors. Synchronous: the page never paints in between.
 */
export function withOwnStylesOff<T>(read: () => T): T {
  const sheets = [BG_STYLE_ID, RC_STYLE_ID, EV_STYLE_ID, IMG_STYLE_ID]
    .map((id) => (document.getElementById(id) as HTMLStyleElement | null)?.sheet)
    .filter((s): s is CSSStyleSheet => Boolean(s) && !s!.disabled);
  for (const s of sheets) s.disabled = true;
  try {
    return read();
  } finally {
    for (const s of sheets) s.disabled = false;
  }
}

/** Recolor tokens that mean "this is a plain page surface" (tint or panel). */
export const SURFACE_TOKEN = /(^|\s)(tbg|sbg)-/;
