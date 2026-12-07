/**
 * Theme codes: a theme as a short text like `SW1-…` that a friend pastes in to get the same look.
 * Photos are never included (too big, and private); the code carries colors, style and settings.
 *
 * Layout (bytes, before compression):
 *   palette count n (1–8), n × RGB
 *   modes: harmony (2 bits) | mood (2 bits) << 2 | event style (3 bits) << 4
 *   background: placement (2 bits) | blur auto << 2 | has settings << 3 | same for all << 4,
 *     then blur, focus x, focus y, and per region (top bar, sidebar, headers, grid) a color
 *     (AUTO, palette index, or HEX + RGB) and opacity in percent | auto << 7
 *   roles: tint, surface, accent; each a palette index, AUTO, or HEX + RGB
 *   calendar count, then per calendar: Google color (index into Google's 11, or HEX + RGB) and
 *     palette index
 *   name length (bytes, UTF-8), name
 *   optional text section (left out when everything is at its default; older codes have none):
 *     'T', text style (2 bits) | label backdrops (2 bits) << 2 | picture layout (1 bit) << 4,
 *     bit mask of roles with a color of their own, bit mask of those kept anyway, then each such
 *     color (palette index or HEX + RGB) in role order
 *   CRC-8 of all of the above
 * The bytes are compressed with deflate-raw when that makes them shorter (a flag byte says which)
 * and written as base64url after the `SW1-` prefix.
 *
 * Pasted codes are untrusted: every length, index and value is checked, nothing is evaluated, and
 * anything unexpected rejects the whole code.
 */
import { GOOGLE_EVENT_COLORS } from './roles';
import {
  autoText,
  DEFAULT_BACKGROUND,
  DEFAULT_THEME,
  EVENT_IMAGE_LAYOUTS,
  EVENT_STYLES,
  LABEL_BACKDROPS,
  TEXT_ROLES,
  TEXT_STYLES,
  HARMONY_MODES,
  LIMITS,
  MOODS,
  PLACEMENTS,
  REGIONS,
  type Background,
  type Backing,
  type EventImageLayout,
  type LabelBackdrops,
  type Region,
  type TextStyle,
  type Theme,
} from './theme';

export const CODE_PREFIX = 'SW1-';
/** Longest code accepted (a full theme is about 60–90 characters). */
export const MAX_CODE_LENGTH = 400;
/** Most bytes a code may unpack to. */
const MAX_BYTES = 600;
const MAX_NAME_BYTES = 40;
const MAX_CALENDARS = 40;
const AUTO = 0xff;
const HEX = 0xfe;

/** The parts of a theme a code carries. */
export type SharedTheme = Pick<
  Theme,
  | 'name'
  | 'palette'
  | 'harmony'
  | 'mood'
  | 'eventStyle'
  | 'roles'
  | 'calendarColors'
  | 'text'
  | 'textStyle'
  | 'labelBackdrops'
  | 'eventImageLayout'
> & { background: Omit<Background, 'imageKey'> | null };

const TEXT_MARK = 0x54; // 'T'

export class ThemeCodeError extends Error {}
const fail = (why: string): never => {
  throw new ThemeCodeError(why);
};

// ---- Bytes ---------------------------------------------------------------------------------

function crc8(bytes: Uint8Array): number {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
  }
  return crc;
}

const rgbBytes = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

class Reader {
  private i = 0;
  constructor(private readonly bytes: Uint8Array) {}
  byte(): number {
    if (this.i >= this.bytes.length) fail('The code is cut short.');
    return this.bytes[this.i++];
  }
  take(n: number): Uint8Array {
    if (this.i + n > this.bytes.length) fail('The code is cut short.');
    const out = this.bytes.subarray(this.i, this.i + n);
    this.i += n;
    return out;
  }
  hex(): string {
    return hexOf(this.byte(), this.byte(), this.byte());
  }
  get done(): boolean {
    return this.i === this.bytes.length;
  }
}

/** The theme as bytes (without compression). */
export function packTheme(t: SharedTheme): Uint8Array {
  const palette = t.palette.slice(0, 8);
  if (palette.length === 0) fail('A theme needs at least one color to share.');
  const out: number[] = [palette.length];
  for (const hex of palette) out.push(...rgbBytes(hex));

  out.push(
    HARMONY_MODES.indexOf(t.harmony) |
      (MOODS.indexOf(t.mood) << 2) |
      (EVENT_STYLES.indexOf(t.eventStyle) << 4),
  );

  const bg = t.background;
  if (bg) {
    out.push(
      PLACEMENTS.indexOf(bg.placement) | (bg.blurAuto ? 4 : 0) | 8 | (bg.backingSame ? 16 : 0),
    );
    out.push(Math.round(bg.blur), Math.round(bg.focus[0] * 200), Math.round(bg.focus[1] * 200));
    for (const r of REGIONS) {
      const b = bg.backing[r];
      const i = palette.indexOf(b.color);
      if (b.color === 'auto') out.push(AUTO);
      else if (i >= 0) out.push(i);
      else out.push(HEX, ...rgbBytes(b.color));
      out.push(Math.round(b.opacity * 100) | (b.auto ? 0x80 : 0));
    }
  } else {
    out.push(0);
  }

  const auto =
    t.roles.tint === DEFAULT_THEME.roles.tint &&
    t.roles.surface === DEFAULT_THEME.roles.surface &&
    t.roles.accent === DEFAULT_THEME.roles.accent;
  for (const hex of [t.roles.tint, t.roles.surface, t.roles.accent]) {
    const i = palette.indexOf(hex);
    if (auto) out.push(AUTO);
    else if (i >= 0) out.push(i);
    else out.push(HEX, ...rgbBytes(hex));
  }

  // Only calendars on a palette color travel (others would point at nothing).
  const entries = Object.entries(t.calendarColors)
    .filter(([, v]) => palette.includes(v))
    .slice(0, MAX_CALENDARS);
  out.push(entries.length);
  for (const [key, value] of entries) {
    const g = (GOOGLE_EVENT_COLORS as readonly string[]).indexOf(key);
    if (g >= 0) out.push(g);
    else out.push(HEX, ...rgbBytes(key));
    out.push(palette.indexOf(value));
  }

  let name = new TextEncoder().encode(t.name.trim());
  if (name.length > MAX_NAME_BYTES) {
    // Cut at a character boundary.
    const cut = new TextDecoder().decode(name.subarray(0, MAX_NAME_BYTES)).replace(/�+$/, '');
    name = new TextEncoder().encode(cut);
  }
  out.push(name.length, ...name);

  // Text and accents, only when something differs from the defaults.
  const own = TEXT_ROLES.filter((role) => t.text[role].mode === 'manual' && t.text[role].color);
  const modes2 =
    TEXT_STYLES.indexOf(t.textStyle) |
    (LABEL_BACKDROPS.indexOf(t.labelBackdrops) << 2) |
    (EVENT_IMAGE_LAYOUTS.indexOf(t.eventImageLayout) << 4);
  if (own.length || modes2 !== 0) {
    let mask = 0;
    let keep = 0;
    for (const role of own) {
      mask |= 1 << TEXT_ROLES.indexOf(role);
      if (t.text[role].keepAnyway) keep |= 1 << TEXT_ROLES.indexOf(role);
    }
    out.push(TEXT_MARK, modes2, mask, keep);
    for (const role of own) {
      const hex = t.text[role].color!;
      const i = palette.indexOf(hex);
      if (i >= 0) out.push(i);
      else out.push(HEX, ...rgbBytes(hex));
    }
  }

  const bytes = Uint8Array.from(out);
  return Uint8Array.from([...bytes, crc8(bytes)]);
}

/** Reads bytes made by `packTheme`, checking everything. */
export function unpackTheme(all: Uint8Array): SharedTheme {
  if (all.length < 2) fail('The code is cut short.');
  const body = all.subarray(0, all.length - 1);
  if (crc8(body) !== all[all.length - 1]) fail('The code has a typo (its check digit is off).');
  const r = new Reader(body);

  const n = r.byte();
  if (n < 1 || n > 8) fail('The code has a bad number of colors.');
  const palette = Array.from({ length: n }, () => r.hex());

  const modes = r.byte();
  const harmony = HARMONY_MODES[modes & 3];
  const mood = MOODS[(modes >> 2) & 3];
  const eventStyle = EVENT_STYLES[(modes >> 4) & 7];
  if (!eventStyle || modes & 0x80) fail('The code names an unknown style.');

  const bgByte = r.byte();
  let background: SharedTheme['background'] = null;
  if (bgByte & ~0x1f) fail('The code has bad background settings.');
  if (bgByte & 8) {
    const blur = r.byte();
    const fx = r.byte() / 200;
    const fy = r.byte() / 200;
    if (blur > LIMITS.blurMax || fx > 1 || fy > 1) fail('The code has bad background settings.');
    const backing = {} as Record<Region, Backing>;
    for (const region of REGIONS) {
      const c = r.byte();
      let color: string;
      if (c === AUTO) color = 'auto';
      else if (c === HEX) color = r.hex();
      else if (c < n) color = palette[c];
      else color = fail('The code points at a color it does not have.');
      const o = r.byte();
      if ((o & 0x7f) > 100) fail('The code has bad background settings.');
      backing[region] = { color, opacity: (o & 0x7f) / 100, auto: Boolean(o & 0x80) };
    }
    background = {
      placement: PLACEMENTS[bgByte & 3],
      blurAuto: Boolean(bgByte & 4),
      backingSame: Boolean(bgByte & 16),
      backing,
      blur,
      focus: [fx, fy],
    };
  } else if (bgByte !== 0) {
    fail('The code has bad background settings.');
  }

  const role = (): string | null => {
    const b = r.byte();
    if (b === AUTO) return null;
    if (b === HEX) return r.hex();
    if (b >= n) fail('The code points at a color it does not have.');
    return palette[b];
  };
  const tint = role();
  const surface = role();
  const accent = role();
  const autos = [tint, surface, accent].filter((x) => x === null).length;
  if (autos !== 0 && autos !== 3) fail('The code has bad roles.');
  const roles =
    autos === 3 ? { ...DEFAULT_THEME.roles } : { tint: tint!, surface: surface!, accent: accent! };

  const m = r.byte();
  if (m > MAX_CALENDARS) fail('The code has too many calendars.');
  const calendarColors: Record<string, string> = {};
  for (let i = 0; i < m; i++) {
    const g = r.byte();
    let key: string;
    if (g === HEX) key = r.hex();
    else if (g < GOOGLE_EVENT_COLORS.length) key = GOOGLE_EVENT_COLORS[g];
    else key = fail('The code names an unknown calendar color.');
    const v = r.byte();
    if (v >= n) fail('The code points at a color it does not have.');
    calendarColors[key] = palette[v];
  }

  const len = r.byte();
  if (len > MAX_NAME_BYTES) fail('The code has a name that is too long.');
  let name: string;
  try {
    name = new TextDecoder('utf-8', { fatal: true }).decode(r.take(len));
  } catch {
    name = fail('The code has a broken name.');
  }
  name = name.replace(/\p{Cc}/gu, '').trim() || 'Shared theme'; // no control characters

  const text = autoText();
  let textStyle: TextStyle = 'tinted';
  let labelBackdrops: LabelBackdrops = 'auto';
  let eventImageLayout: EventImageLayout = 'titlebar';
  if (!r.done) {
    if (r.byte() !== TEXT_MARK) fail('The code has extra data at the end.');
    const m2 = r.byte();
    const style = TEXT_STYLES[m2 & 3];
    const backdrops = LABEL_BACKDROPS[(m2 >> 2) & 3];
    const layout = EVENT_IMAGE_LAYOUTS[(m2 >> 4) & 1];
    if (!style || !backdrops || !layout || m2 & ~0x1f) fail('The code has bad text settings.');
    [textStyle, labelBackdrops, eventImageLayout] = [style, backdrops, layout];
    const mask = r.byte();
    const keep = r.byte();
    const all = (1 << TEXT_ROLES.length) - 1;
    if (mask & ~all || keep & ~mask) fail('The code has bad text settings.');
    TEXT_ROLES.forEach((role, i) => {
      if (!(mask & (1 << i))) return;
      const b = r.byte();
      let color: string;
      if (b === HEX) color = r.hex();
      else if (b < n) color = palette[b];
      else color = fail('The code points at a color it does not have.');
      text[role] = { mode: 'manual', color, ...(keep & (1 << i) ? { keepAnyway: true } : {}) };
    });
  }
  if (!r.done) fail('The code has extra data at the end.');

  return {
    name,
    palette,
    harmony,
    mood,
    eventStyle,
    roles,
    calendarColors,
    background,
    text,
    textStyle,
    labelBackdrops,
    eventImageLayout,
  };
}

// ---- Text ----------------------------------------------------------------------------------

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

function fromBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) fail('The code has characters that do not belong in it.');
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  let bin: string;
  try {
    bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  } catch {
    bin = fail('The code is not complete.');
  }
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function runStream(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
  limit: number,
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  void writer.write(bytes as Uint8Array<ArrayBuffer>).catch(() => {});
  void writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      void reader.cancel().catch(() => {});
      fail('The code is too big.');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** The theme as a code like `SW1-…`. */
export async function encodeTheme(t: SharedTheme): Promise<string> {
  const raw = packTheme(t);
  const packed = await runStream(raw, new CompressionStream('deflate-raw'), MAX_BYTES * 2);
  const body = packed.length < raw.length ? [1, ...packed] : [0, ...raw];
  return CODE_PREFIX + toBase64Url(Uint8Array.from(body));
}

/** Reads a pasted code. Throws ThemeCodeError with a plain-language reason if it is not valid. */
export async function decodeTheme(input: string): Promise<SharedTheme> {
  const code = input.trim().replace(/\s+/g, '');
  if (code.length > MAX_CODE_LENGTH) fail('That is too long to be a Swatch code.');
  if (!code.startsWith(CODE_PREFIX)) {
    fail(
      /^SW\d+-/.test(code)
        ? 'This code is from a newer version of Swatch. Update the extension and try again.'
        : 'Swatch codes start with SW1-.',
    );
  }
  const bytes = fromBase64Url(code.slice(CODE_PREFIX.length));
  if (bytes.length < 2) fail('The code is cut short.');
  let raw: Uint8Array;
  if (bytes[0] === 0) raw = bytes.subarray(1);
  else if (bytes[0] === 1) {
    try {
      raw = await runStream(bytes.subarray(1), new DecompressionStream('deflate-raw'), MAX_BYTES);
    } catch (e) {
      if (e instanceof ThemeCodeError) throw e;
      raw = fail('The code is damaged.');
    }
  } else raw = fail('The code is damaged.');
  return unpackTheme(raw);
}

/** The shareable part of a theme. */
export function sharedPart(t: Theme): SharedTheme {
  const bg = t.background ? { ...t.background } : null;
  if (bg) delete bg.imageKey;
  return {
    name: t.name,
    palette: t.palette,
    harmony: t.harmony,
    mood: t.mood,
    eventStyle: t.eventStyle,
    roles: t.roles,
    calendarColors: t.calendarColors,
    background: bg,
    text: t.text,
    textStyle: t.textStyle,
    labelBackdrops: t.labelBackdrops,
    eventImageLayout: t.eventImageLayout,
  };
}

/**
 * A theme from a code, on top of `current`. The palette becomes the starting colors (so the
 * mode and mood controls keep working); `keepPhoto` keeps the current background photo.
 */
export function themeFromCode(shared: SharedTheme, current: Theme, keepPhoto: boolean): Theme {
  const imageKey = keepPhoto ? current.background?.imageKey : undefined;
  const settings = shared.background ?? (imageKey ? { ...DEFAULT_BACKGROUND } : null);
  return {
    ...structuredClone(DEFAULT_THEME),
    ...shared,
    extracted: shared.palette.map((hex) => ({ hex, share: 1 / shared.palette.length })),
    locked: [],
    variant: 0,
    colorblindCheck: current.colorblindCheck,
    background: settings ? { ...settings, ...(imageKey ? { imageKey } : {}) } : null,
  };
}
