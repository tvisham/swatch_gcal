/**
 * Applying the harmony engine to a theme: builds the palette from the picture's colors and the
 * theme's mode, mood, locks and reshuffle number, then carries calendar assignments and roles
 * over by palette slot (a calendar on color #2 stays on color #2).
 */
import { remapToPalette } from './assign';
import { harmonize, type Seed } from './harmony';
import { deriveRoles, type Roles } from './roles';
import { DEFAULT_THEME, type Theme } from './theme';

/** The colors the engine starts from. Themes from before Phase 4 only have a palette. */
export function seedsOf(theme: Pick<Theme, 'extracted' | 'palette'>): Seed[] {
  if (theme.extracted.length) return theme.extracted;
  return theme.palette.map((hex) => ({ hex, share: 1 / theme.palette.length }));
}

const isDefaultRoles = (r: Roles) =>
  r.tint === DEFAULT_THEME.roles.tint &&
  r.surface === DEFAULT_THEME.roles.surface &&
  r.accent === DEFAULT_THEME.roles.accent;

/** Roles moved to the same slots of the new palette; a role not taken from the palette is re-picked. */
export function remapRoles(roles: Roles, oldPalette: string[], newPalette: string[]): Roles {
  if (isDefaultRoles(roles)) return roles; // still automatic (see effectiveRoles)
  const fresh = deriveRoles(newPalette);
  const move = (hex: string, kind: keyof Roles) => {
    const i = oldPalette.indexOf(hex);
    return i >= 0 && i < newPalette.length ? newPalette[i] : fresh[kind];
  };
  return {
    tint: move(roles.tint, 'tint'),
    surface: move(roles.surface, 'surface'),
    accent: move(roles.accent, 'accent'),
  };
}

/** Swaps in a new palette, keeping calendar assignments and roles on their slots. */
export function withPalette(theme: Theme, palette: string[]): Theme {
  return {
    ...theme,
    palette,
    locked: theme.locked.filter((i) => i < palette.length),
    calendarColors: remapToPalette(theme.calendarColors, theme.palette, palette),
    roles: remapRoles(theme.roles, theme.palette, palette),
  };
}

/** The theme with its palette rebuilt from its own settings (mode, mood, locks, reshuffle). */
export function rebuildPalette(theme: Theme): Theme {
  const locked = new Map<number, string>();
  for (const i of theme.locked) if (theme.palette[i]) locked.set(i, theme.palette[i]);
  const palette = harmonize({
    seeds: seedsOf(theme),
    mode: theme.harmony,
    mood: theme.mood,
    variant: theme.variant,
    locked,
  });
  return palette.length ? withPalette(theme, palette) : theme;
}

/** A new picture: its colors replace the old ones; locks and reshuffles start over, roles are re-picked. */
export function fromPicture(theme: Theme, extracted: Seed[]): Theme {
  const next = rebuildPalette({ ...theme, extracted, locked: [], variant: 0 });
  return { ...next, roles: { ...DEFAULT_THEME.roles } };
}
