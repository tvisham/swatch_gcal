/**
 * "Fix all" after Check readability: the smallest theme changes that bring failing text back to
 * its target. Only choices the user made by hand are touched (automatic ones already aim for the
 * target): manual or kept role colors get the nearest readable shade, manual veils that fail go
 * back to Auto, calendar pictures get an automatic overlay and title color, and if text over the
 * photo still fails, label backdrops are switched on.
 */
import { hexToRgb } from './color';
import { REGION_LABEL } from './backing';
import type { CheckResult } from './readabilityScan';
import { makeReadable, resolveTextColors, ROLE_INFO, type Backdrop } from './textColors';
import { TEXT_ROLES, type Region, type TextRole, type Theme } from './theme';

export type FixOutcome = {
  theme: Theme;
  /** What changed, in words, for the list under the button. */
  changes: string[];
  /** Failing text Swatch doesn't theme (Google's own colors), which no setting can fix. */
  unthemed: number;
};

/**
 * @param backdrop what the page's text sits on (from the open tab), for "Make readable"; without
 *   it, failing manual colors go back to automatic.
 * @param hardRegions regions whose manual veil leaves text under 4.5:1.
 */
export function fixAll(
  theme: Theme,
  result: CheckResult | null,
  backdrop: Backdrop | null,
  hardRegions: Region[],
): FixOutcome {
  const changes: string[] = [];
  const failing = result?.failing ?? [];
  let t: Theme = { ...theme, text: { ...theme.text } };

  // Role colors chosen by hand (or kept anyway) that fail.
  const failingRoles = new Set<TextRole>(
    failing.map((i) => i.role).filter((r): r is TextRole => r !== null),
  );
  if (backdrop) {
    const resolved = resolveTextColors(t, backdrop);
    for (const r of TEXT_ROLES) if (resolved[r].blocked || resolved[r].kept) failingRoles.add(r);
  }
  /** Roles whose own color was changed here (their failures are dealt with). */
  const fixedRoles = new Set<TextRole>();
  for (const role of failingRoles) {
    const s = t.text[role];
    if (s.mode !== 'manual' || !s.color) continue;
    fixedRoles.add(role);
    const fixed =
      backdrop && role !== 'eventTitles'
        ? makeReadable(s.color, backdrop, ROLE_INFO[role].target)
        : null;
    if (fixed && fixed.color !== s.color) {
      t.text[role] = { mode: 'manual', color: fixed.color };
      changes.push(
        `${ROLE_INFO[role].label}: ${s.color} → ${fixed.color} (${fixed.contrast.toFixed(1)}:1)`,
      );
    } else {
      t.text[role] = { mode: 'auto' };
      changes.push(`${ROLE_INFO[role].label}: back to automatic`);
    }
  }

  // Veils set by hand that leave labels under 4.5:1.
  if (t.background && hardRegions.length) {
    const backing = { ...t.background.backing };
    for (const r of hardRegions) backing[r] = { ...backing[r], auto: true, color: 'auto' };
    t = { ...t, background: { ...t.background, backing } };
    changes.push(`Backing back to Auto: ${hardRegions.map((r) => REGION_LABEL[r]).join(', ')}`);
  }

  // Calendar pictures whose titles fail: automatic overlay, and the theme's title color.
  const pictureCals = new Set(
    failing
      .filter((i) => i.image && i.calendar && t.calendarImages[i.calendar])
      .map((i) => i.calendar!),
  );
  if (pictureCals.size) {
    const calendarImages = { ...t.calendarImages };
    for (const k of pictureCals)
      calendarImages[k] = { ...calendarImages[k], overlayAuto: true, text: 'auto' };
    t = { ...t, calendarImages };
    changes.push(
      `Picture overlay back to Auto for ${pictureCals.size} calendar${pictureCals.size > 1 ? 's' : ''}`,
    );
  }

  // Text over the photo that no setting above explains: frosted pills behind labels.
  const photoLeft = failing.some(
    (i) => i.photo && i.role && i.role !== 'eventTitles' && !fixedRoles.has(i.role),
  );
  if (photoLeft && t.labelBackdrops !== 'on' && t.background) {
    t = { ...t, labelBackdrops: 'on' };
    changes.push('Label backdrops: on');
  }

  return { theme: t, changes, unthemed: failing.filter((i) => i.role === null).length };
}

/** A backdrop sent as hex (from the open tab) back to colors. */
export function backdropFromHex(b: { lo: string; hi: string } | null | undefined): Backdrop | null {
  const lo = b && hexToRgb(b.lo);
  const hi = b && hexToRgb(b.hi);
  return lo && hi ? { lo, hi } : null;
}
