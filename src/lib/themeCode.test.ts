import { describe, expect, it } from 'vitest';
import {
  CODE_PREFIX,
  decodeTheme,
  encodeTheme,
  MAX_CODE_LENGTH,
  packTheme,
  sharedPart,
  themeFromCode,
  unpackTheme,
  type SharedTheme,
} from './themeCode';
import { autoText, DEFAULT_THEME, normalizeTheme, type Theme } from './theme';

const full: SharedTheme = {
  name: 'Soft Matcha',
  palette: ['#2f5d50', '#a7c4a0', '#e9e4d8', '#c8553d', '#1b1f1d', '#f4a261', '#264653', '#e9c46a'],
  harmony: 'triadic',
  mood: 'pastel',
  eventStyle: 'journal',
  roles: { tint: '#e9e4d8', surface: '#a7c4a0', accent: '#c8553d' },
  calendarColors: { '#039be5': '#2f5d50', '#d50000': '#c8553d', '#123456': '#e9c46a' },
  background: {
    placement: 'peek',
    blurAuto: false,
    blur: 7,
    focus: [0.25, 0.8],
    backingSame: false,
    backing: {
      topbar: { color: 'auto', opacity: 0.42, auto: true },
      sidebar: { color: '#2f5d50', opacity: 0, auto: false },
      headers: { color: '#fafafa', opacity: 1, auto: false },
      grid: { color: 'auto', opacity: 0.7, auto: false },
    },
  },
  text: autoText(),
  textStyle: 'tinted',
  labelBackdrops: 'auto',
  eventImageLayout: 'titlebar',
};

describe('theme codes: text and accents', () => {
  const withText: SharedTheme = {
    ...full,
    text: {
      ...autoText(),
      headings: { mode: 'manual', color: '#2f5d50' },
      labels: { mode: 'manual', color: '#5a2b38' },
      accents: { mode: 'manual', color: '#c8553d', keepAnyway: true },
    },
    textStyle: 'soft',
    labelBackdrops: 'on',
    eventImageLayout: 'overlay',
  };
  it('style, backdrops, layout and role colors travel (palette or own colors)', async () => {
    expect(await decodeTheme(await encodeTheme(withText))).toEqual(withText);
  });
  it('every text style, backdrop setting and layout', async () => {
    for (const textStyle of ['tinted', 'classic', 'high', 'soft'] as const)
      for (const labelBackdrops of ['auto', 'on', 'off'] as const)
        for (const eventImageLayout of ['titlebar', 'overlay'] as const) {
          const t = { ...full, textStyle, labelBackdrops, eventImageLayout };
          expect(await decodeTheme(await encodeTheme(t))).toEqual(t);
        }
  });
  it('defaults add nothing, so codes from before text settings still read (as Tinted to match)', () => {
    const plain = packTheme(full);
    const old = unpackTheme(plain);
    expect(old.text).toEqual(autoText());
    expect([old.textStyle, old.labelBackdrops, old.eventImageLayout]).toEqual([
      'tinted',
      'auto',
      'titlebar',
    ]);
    // The text section is added only when something differs.
    expect(packTheme(withText).length).toBeGreaterThan(plain.length);
  });
  it('a bad text section rejects the code', () => {
    const body = Array.from(packTheme(withText)).slice(0, -1);
    const at = body.lastIndexOf(0x54);
    const crc = (b: number[]) => {
      let c = 0;
      for (const x of b) {
        c ^= x;
        for (let i = 0; i < 8; i++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
      }
      return c;
    };
    const bad = [...body];
    bad[at + 3] = 0x7f; // kept-anyway roles that have no color of their own
    expect(() => unpackTheme(Uint8Array.from([...bad, crc(bad)]))).toThrow(/text settings/);
  });
});

describe('theme codes: round trip', () => {
  it('encode → decode returns the same theme', async () => {
    const code = await encodeTheme(full);
    expect(code.startsWith(CODE_PREFIX)).toBe(true);
    expect(await decodeTheme(code)).toEqual(full);
  });
  it('automatic roles, no background, no calendars', async () => {
    const t = { ...full, roles: { ...DEFAULT_THEME.roles }, background: null, calendarColors: {} };
    expect(await decodeTheme(await encodeTheme(t))).toEqual(t);
  });
  it('roles outside the palette travel as colors', async () => {
    const t = { ...full, roles: { tint: '#fafafa', surface: '#a7c4a0', accent: '#0000ff' } };
    expect((await decodeTheme(await encodeTheme(t))).roles).toEqual(t.roles);
  });
  it('every style, mode and mood', async () => {
    for (const eventStyle of ['default', 'pill', 'outline', 'frosted', 'journal'] as const)
      for (const harmony of ['match', 'analogous', 'complementary', 'triadic'] as const)
        for (const mood of ['vivid', 'muted', 'pastel', 'dark'] as const) {
          const t = { ...full, eventStyle, harmony, mood };
          expect(await decodeTheme(await encodeTheme(t))).toEqual(t);
        }
  });
  it('names: unicode survives, long names are cut at a character boundary', async () => {
    const t = { ...full, name: 'Café 🌿 vibes' };
    expect((await decodeTheme(await encodeTheme(t))).name).toBe('Café 🌿 vibes');
    const long = { ...full, name: '🌿'.repeat(30) };
    expect((await decodeTheme(await encodeTheme(long))).name).toBe('🌿'.repeat(10));
  });
  it('an 8-color theme is short', async () => {
    const code = await encodeTheme({ ...full, name: '', calendarColors: {} });
    expect(code.length).toBeLessThanOrEqual(70);
  });
  it('spaces and line breaks from copying are ignored', async () => {
    const code = await encodeTheme(full);
    const messy = ` ${code.slice(0, 20)}\n ${code.slice(20)} `;
    expect(await decodeTheme(messy)).toEqual(full);
  });
});

describe('theme codes: broken codes are rejected', () => {
  const rejects = (code: string) => expect(decodeTheme(code)).rejects.toThrow();
  it('wrong prefix, other version, junk characters', async () => {
    await rejects('hello');
    await expect(decodeTheme('SW2-AAAA')).rejects.toThrow(/newer version/);
    await rejects(`${CODE_PREFIX}abc$%`);
    await rejects(CODE_PREFIX);
  });
  it('a typo anywhere is caught', async () => {
    const code = await encodeTheme(full);
    let caught = 0;
    for (let i = CODE_PREFIX.length; i < code.length; i++) {
      const c = code[i] === 'A' ? 'B' : 'A';
      const typo = code.slice(0, i) + c + code.slice(i + 1);
      try {
        await decodeTheme(typo);
      } catch {
        caught++;
      }
    }
    // The check digit catches almost every single-character typo.
    expect(caught / (code.length - CODE_PREFIX.length)).toBeGreaterThan(0.95);
  });
  it('cut short', async () => {
    const code = await encodeTheme(full);
    await rejects(code.slice(0, code.length - 6));
  });
  it('oversized', async () => {
    await expect(decodeTheme(CODE_PREFIX + 'A'.repeat(MAX_CODE_LENGTH))).rejects.toThrow(
      /too long/,
    );
  });
  it('bad values inside a well-formed code', () => {
    const bytes = packTheme(full);
    const withCrc = (b: number[]) => {
      let crc = 0;
      for (const x of b) {
        crc ^= x;
        for (let i = 0; i < 8; i++)
          crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
      }
      return Uint8Array.from([...b, crc]);
    };
    const body = [...bytes.subarray(0, bytes.length - 1)];
    // 9 colors
    expect(() => unpackTheme(withCrc([9, ...body.slice(1)]))).toThrow(/number of colors/);
    // unknown event style (7)
    const modes = 1 + 3 * 8;
    const badStyle = [...body];
    badStyle[modes] = 7 << 4;
    expect(() => unpackTheme(withCrc(badStyle))).toThrow(/unknown style/);
    // extra byte at the end
    expect(() => unpackTheme(withCrc([...body, 0]))).toThrow(/extra data/);
  });
});

describe('applying a code', () => {
  const current: Theme = normalizeTheme({
    ...DEFAULT_THEME,
    palette: ['#000000'],
    background: {
      imageKey: 'bg:mine',
      placement: 'grid',
      focus: [0.5, 0.5],
      dim: 0.3,
      blur: 2,
      auto: true,
    },
    colorblindCheck: true,
  });
  it('takes the shared look and can keep my photo', () => {
    const t = themeFromCode(full, current, true);
    expect(t).toMatchObject({
      palette: full.palette,
      eventStyle: 'journal',
      colorblindCheck: true,
    });
    expect(t.background).toMatchObject({ imageKey: 'bg:mine', placement: 'peek' });
    expect(t.background?.backing.grid).toEqual({ color: 'auto', opacity: 0.7, auto: false });
    expect(t.extracted.map((e) => e.hex)).toEqual(full.palette);
  });
  it('or drop it', () => {
    expect(themeFromCode(full, current, false).background?.imageKey).toBeUndefined();
  });
  it('the shared part never carries the photo', () => {
    expect(JSON.stringify(sharedPart(current))).not.toContain('bg:mine');
  });
  it('codes never carry calendar pictures', async () => {
    const withImages: Theme = {
      ...current,
      calendarImages: {
        '#039be5': {
          imageKey: 'img:mine',
          focus: [0.5, 0.5],
          overlay: 0.4,
          overlayAuto: true,
          text: 'auto',
        },
      },
    };
    expect(JSON.stringify(sharedPart(withImages))).not.toContain('img:');
    const code = await encodeTheme(sharedPart(withImages));
    expect(JSON.stringify(await decodeTheme(code))).not.toContain('img:');
  });
  it("a friend's code keeps every calendar on Color, with its palette color", () => {
    const mine: Theme = {
      ...current,
      calendarImages: {
        '#039be5': {
          imageKey: 'img:mine',
          focus: [0.5, 0.5],
          overlay: 0.4,
          overlayAuto: true,
          text: 'auto',
        },
      },
    };
    const t = themeFromCode(full, mine, true);
    expect(t.calendarImages).toEqual({});
    expect(t.calendarColors['#039be5']).toBe('#2f5d50');
  });
});
