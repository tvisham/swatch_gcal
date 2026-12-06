/**
 * Recolor tokens: how the content script marks Google's colors without touching Google's styles.
 *
 * Each colored element gets tokens like `cbg-039be5` (calendar color #039be5 as background) in a
 * data attribute. One generated stylesheet then maps every token to its new color. Reassigning a
 * calendar or changing a role only rewrites that stylesheet; undo is removing tags and sheet.
 *
 * Kinds (first letter = what it is, rest = which property):
 *   c* calendar color   a* Google's interface blue (accent role)
 *   t* page tint        s* panel surface
 *   bg background  bt/br/bb/bl border top/right/bottom/left  tx text
 *   (ctx: readable text on a recolored event fill; ctc: text in the calendar's color, as on
 *   outlined events, which takes the new calendar color)
 */
import type { Mapping } from './assign';
import { hexToRgb, readableText, rgbToHex, type RGB, type RGBA } from './color';
import { eventVars, eventVarsCss } from './eventStyles';
import { isAccentLike, rehue, type Roles } from './roles';
import { isSurfaceColor } from './surface';

export type TokenKind =
  | 'cbg'
  | 'cbt'
  | 'cbr'
  | 'cbb'
  | 'cbl'
  | 'ctx'
  | 'ctc'
  | 'abg'
  | 'abt'
  | 'abr'
  | 'abb'
  | 'abl'
  | 'atx'
  | 'tbg'
  | 'sbg';

export type Token = {
  name: string;
  kind: TokenKind;
  /** Google's color, `#rrggbb`. */
  key: string;
  /** Google's alpha (0–1), kept on the new color. */
  alpha: number;
};

const SIDES = ['t', 'r', 'b', 'l'] as const;
const KINDS = new Set<string>([
  'cbg',
  'cbt',
  'cbr',
  'cbb',
  'cbl',
  'ctx',
  'ctc',
  'abg',
  'abt',
  'abr',
  'abb',
  'abl',
  'atx',
  'tbg',
  'sbg',
]);
const PROPERTY: Record<string, string> = {
  bg: 'background-color',
  bt: 'border-top-color',
  br: 'border-right-color',
  bb: 'border-bottom-color',
  bl: 'border-left-color',
  tx: 'color',
  tc: 'color',
};

export function makeToken(kind: TokenKind, c: RGB & { a?: number }): Token {
  const key = rgbToHex(c);
  const alpha = kind === 'ctx' ? 1 : Math.round((c.a ?? 1) * 100) / 100;
  const name = `${kind}-${key.slice(1)}${alpha < 1 ? `-${Math.round(alpha * 100)}` : ''}`;
  return { name, kind, key, alpha };
}

export function parseToken(name: string): Token | null {
  const m = /^([a-z]{3})-([0-9a-f]{6})(?:-(\d{1,2}))?$/.exec(name);
  if (!m || !KINDS.has(m[1])) return null;
  return { name, kind: m[1] as TokenKind, key: `#${m[2]}`, alpha: m[3] ? Number(m[3]) / 100 : 1 };
}

/** The calendar color a token stands for, if it is a calendar token. */
export function calendarKeyOf(name: string): string | null {
  const t = parseToken(name);
  return t && t.kind.startsWith('c') ? t.key : null;
}

/** A visible, non-surface color: what an event's calendar color looks like. */
export function isCalendarCandidate(c: RGBA): boolean {
  return c.a >= 0.15 && !isSurfaceColor({ ...c, a: 1 });
}

/** Colors read from one element. Borders are null where the element has no visible border. */
export type ColorSample = {
  bg: RGBA | null;
  borders: [RGBA | null, RGBA | null, RGBA | null, RGBA | null];
  text: RGBA | null;
  /** At most about 40 × 40 px: checkboxes and dots, not panels or buttons. */
  small: boolean;
};

export type SampleContext = {
  /** Inside an event chip. */
  inEvent: boolean;
  /** Google colors known to be calendar colors. */
  calendarKeys: ReadonlySet<string>;
  /** The page background color around the calendar (`#rrggbb`), themed with the tint role. */
  frameKey: string | null;
};

/**
 * Tokens for one element.
 * - Inside events, every visible non-surface fill or border is the calendar's color.
 * - Elsewhere, small marks in a known calendar color (sidebar checkboxes) are calendar colors;
 *   Google's blues are the accent; plain surfaces are tint (page background) or surface (panels).
 */
export function tokensFor(s: ColorSample, ctx: SampleContext): Token[] {
  const out: Token[] = [];
  const isCal = (c: RGBA) => ctx.calendarKeys.has(rgbToHex(c));
  const accent = (c: RGBA) => c.a >= 0.15 && isAccentLike(c);

  if (ctx.inEvent) {
    if (s.bg && isCalendarCandidate(s.bg)) out.push(makeToken('cbg', s.bg), makeToken('ctx', s.bg));
    s.borders.forEach((b, i) => {
      if (b && isCalendarCandidate(b)) out.push(makeToken(`cb${SIDES[i]}` as TokenKind, b));
    });
    // Outlined events (tentative, declined) write their title in the calendar color.
    if (s.text && s.text.a >= 0.15 && isCal(s.text) && !(s.bg && isCalendarCandidate(s.bg)))
      out.push(makeToken('ctc', s.text));
    return out;
  }

  if (s.bg) {
    if (s.small && isCal(s.bg)) out.push(makeToken('cbg', s.bg));
    else if (accent(s.bg)) out.push(makeToken('abg', s.bg));
    else if (isSurfaceColor(s.bg))
      out.push(makeToken(rgbToHex(s.bg) === ctx.frameKey ? 'tbg' : 'sbg', s.bg));
  }
  s.borders.forEach((b, i) => {
    if (!b) return;
    if (s.small && isCal(b)) out.push(makeToken(`cb${SIDES[i]}` as TokenKind, b));
    else if (accent(b)) out.push(makeToken(`ab${SIDES[i]}` as TokenKind, b));
  });
  if (s.text && accent(s.text)) out.push(makeToken('atx', s.text));
  return out;
}

const cssColor = ({ r, g, b }: RGB, alpha: number) =>
  alpha < 1
    ? `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)} / ${alpha})`
    : rgbToHex({ r, g, b });

/** The new color for a token, or null to leave Google's color (an unassigned calendar). */
export function tokenColor(t: Token, mapping: Mapping, roles: Roles): string | null {
  const google = hexToRgb(t.key)!;
  switch (t.kind[0]) {
    case 'c': {
      const mapped = mapping[t.key] ? hexToRgb(mapping[t.key]) : null;
      if (!mapped) return null;
      return t.kind === 'ctx' ? readableText(mapped) : cssColor(mapped, t.alpha);
    }
    case 'a':
      return cssColor(rehue(google, roles.accent, 'accent'), t.alpha);
    case 't':
      return cssColor(rehue(google, roles.tint, 'tint'), t.alpha);
    default:
      return cssColor(rehue(google, roles.surface, 'surface'), t.alpha);
  }
}

/**
 * The stylesheet for a set of tokens. `attr` is the data attribute holding the tokens.
 * Calendar fills also get the event-style variables (see eventStyles.ts), computed for a page
 * whose panels are `paper`; calendars without a palette color use Google's own color.
 */
export function buildRecolorCss(
  tokens: Iterable<Token>,
  mapping: Mapping,
  roles: Roles,
  attr: string,
  paper: RGB = { r: 255, g: 255, b: 255 },
): string {
  const rules: string[] = [];
  const varsDone = new Set<string>();
  for (const t of tokens) {
    const sel = `[${attr}~="${t.name}"]`;
    if (t.kind === 'cbg' && !varsDone.has(t.name)) {
      varsDone.add(t.name);
      rules.push(`${sel} { ${eventVarsCss(eventVars(mapping[t.key] ?? t.key, paper))}; }`);
    }
    const color = tokenColor(t, mapping, roles);
    if (!color) continue;
    if (t.kind === 'ctx') {
      // Text on a recolored event: the chip and everything in it (titles, times, icons).
      rules.push(`${sel}, ${sel} * { color: ${color} !important; }`);
    } else {
      rules.push(`${sel} { ${PROPERTY[t.kind.slice(1)]}: ${color} !important; }`);
    }
  }
  return rules.join('\n');
}
