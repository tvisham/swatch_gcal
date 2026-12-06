/**
 * Built-in presets: named looks to start from. Each is built from a few seed colors by the harmony
 * engine, so it follows the same rules as a palette made from a picture. Presets carry no photo
 * yet (sample backgrounds are a separate Phase 6 item); they can be applied or duplicated into
 * My themes, never renamed or deleted.
 */
import { fromPicture } from './palette';
import { DEFAULT_THEME, type EventStyle, type HarmonyMode, type Mood, type Theme } from './theme';

type PresetSpec = {
  id: string;
  name: string;
  seeds: string[];
  harmony: HarmonyMode;
  mood: Mood;
  eventStyle: EventStyle;
};

const SPECS: PresetSpec[] = [
  {
    id: 'soft-matcha',
    name: 'Soft Matcha',
    seeds: ['#7a9a6b', '#c9d8b6', '#e9e4d8', '#4f6b4a'],
    harmony: 'analogous',
    mood: 'pastel',
    eventStyle: 'pill',
  },
  {
    id: 'dark-academia',
    name: 'Dark Academia',
    seeds: ['#5b3a29', '#8c6d46', '#2f3b2f', '#a4805a'],
    harmony: 'match',
    mood: 'dark',
    eventStyle: 'journal',
  },
  {
    id: 'coastal',
    name: 'Coastal',
    seeds: ['#2a7f9e', '#8fc7d4', '#e8dcc2', '#3b5c75'],
    harmony: 'analogous',
    mood: 'muted',
    eventStyle: 'outline',
  },
  {
    id: 'sunset-film',
    name: 'Sunset Film',
    seeds: ['#e07a4f', '#f2b880', '#b54a5e', '#6b3f69'],
    harmony: 'analogous',
    mood: 'vivid',
    eventStyle: 'frosted',
  },
  {
    id: 'lavender-haze',
    name: 'Lavender Haze',
    seeds: ['#9b8fd6', '#d4c8f0', '#f1c6d8', '#6f63a8'],
    harmony: 'complementary',
    mood: 'pastel',
    eventStyle: 'pill',
  },
  {
    id: 'monochrome',
    name: 'Monochrome',
    seeds: ['#3c4a5a', '#8796a6', '#d8dde3', '#1f262e'],
    harmony: 'match',
    mood: 'muted',
    eventStyle: 'default',
  },
];

export type Preset = { id: string; name: string; theme: Theme };

function build(spec: PresetSpec): Preset {
  const base: Theme = {
    ...structuredClone(DEFAULT_THEME),
    name: spec.name,
    harmony: spec.harmony,
    mood: spec.mood,
    eventStyle: spec.eventStyle,
  };
  const extracted = spec.seeds.map((hex, i) => ({ hex, share: [0.4, 0.3, 0.2, 0.1][i] ?? 0.1 }));
  return { id: spec.id, name: spec.name, theme: fromPicture(base, extracted) };
}

export const PRESETS: Preset[] = SPECS.map(build);

/**
 * A preset as the theme to apply, on top of the current one: its colors, harmony, mood and event
 * style. The current photo, readability settings and calendar pictures stay (presets have no
 * photo), and calendars keep their slots (calendar color #2 stays color #2).
 */
export function themeFromPreset(preset: Preset, current: Theme): Theme {
  const t = structuredClone(preset.theme);
  const calendarColors: Record<string, string> = {};
  for (const [key, hex] of Object.entries(current.calendarColors)) {
    const slot = current.palette.indexOf(hex);
    calendarColors[key] = t.palette[slot >= 0 ? slot % t.palette.length : 0];
  }
  return {
    ...t,
    background: structuredClone(current.background),
    calendarImages: structuredClone(current.calendarImages),
    calendarColors,
  };
}
