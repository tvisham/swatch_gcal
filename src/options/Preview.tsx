/** A miniature, made-up week view showing how the background, placement, backing and blur will look. */
import { backingBoxes, regionBoxes } from '../lib/backing';
import type { Box } from '../lib/cover';
import type { StoredImage } from '../lib/image';
import type { Scheme } from '../lib/surface';
import type { Background, Region } from '../lib/theme';
import { BOXES, PAGE_COLORS, PREVIEW_LAYOUT, VIEW, pct, previewPlan } from './previewLayout';

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const DATES = [6, 7, 8, 9, 10, 11, 12];
const TODAY = 2;
const FIRST_HOUR = 8;
const HOURS = 10;
/** Google's own default event colors, so the preview shows the page before Phase 3 recolors it. */
const EVENTS = [
  { day: 1, start: 9, len: 1, color: '#039be5', title: 'Standup' },
  { day: 1, start: 13, len: 2, color: '#33b679', title: 'Design review' },
  { day: 2, start: 10, len: 1.5, color: '#8e24aa', title: 'Lecture' },
  { day: 3, start: 8.5, len: 1, color: '#f4511e', title: 'Gym' },
  { day: 3, start: 15, len: 1, color: '#039be5', title: '1:1' },
  { day: 4, start: 11, len: 2, color: '#e67c73', title: 'Lunch with Sam' },
  { day: 5, start: 9, len: 3, color: '#33b679', title: 'Focus time' },
];

/** Clip-path that shows only `box` of the frame. */
const clipTo = (b: Box | null) =>
  b
    ? `inset(${(b.y / VIEW.h) * 100}% ${((VIEW.w - b.x - b.w) / VIEW.w) * 100}% ${((VIEW.h - b.y - b.h) / VIEW.h) * 100}% ${(b.x / VIEW.w) * 100}%)`
    : undefined;

/** CSS length scaled from preview pixels (out of 1440) to the frame's width. */
const cq = (px: number) => `${(px / VIEW.w) * 100}cqw`;

type Props = {
  bg: Background;
  image: StoredImage;
  shown: { blur: number; opacity: Record<Region, number> };
  /** Veil color per region as drawn. */
  veil: Record<Region, string>;
  /** Page colors as themed (panels, text, lines); Google's own when not given. */
  page?: { surface: string; frame: string; text: string; muted: string; line: string };
  scheme: Scheme;
  /** Region to outline (the one being edited). */
  highlight?: Region | null;
};

export function Preview({ bg, image, shown, veil, page, scheme, highlight }: Props) {
  const colors = page ?? PAGE_COLORS[scheme];
  // Same plan as the real page: where the photo shows, and the solid plates under / over it.
  const plan = previewPlan(bg.placement);
  const main = BOXES.main;
  const grid = BOXES.grid;
  const dayW = grid.w / 7;
  const hourH = grid.h / HOURS;

  return (
    <div
      className="preview"
      style={{ background: colors.frame, color: colors.text, aspectRatio: `${VIEW.w} / ${VIEW.h}` }}
      aria-label="Preview of your calendar with this background"
      role="img"
    >
      <div className="pv-layer">
        {plan.plateUnder && (
          <div
            className="pv-plate"
            style={{ ...pct(plan.plateUnder), background: colors.surface, borderRadius: cq(16) }}
          />
        )}
        <div className="pv-photo" style={{ clipPath: clipTo(plan.photo) }}>
          <div
            className="pv-image"
            style={{
              backgroundImage: `url("${image.dataUrl}")`,
              backgroundPosition: `${bg.focus[0] * 100}% ${bg.focus[1] * 100}%`,
              filter: `blur(${cq(shown.blur)})`,
              inset: `calc(${cq(shown.blur)} * -2)`,
            }}
          />
          {backingBoxes(plan, PREVIEW_LAYOUT).map((v, i) => (
            <div
              key={i}
              className="pv-veil"
              style={{
                ...pct(v.box),
                background: veil[v.region],
                opacity: shown.opacity[v.region],
              }}
            />
          ))}
        </div>
        {plan.plateOver && (
          <div
            className="pv-plate"
            style={{ ...pct(plan.plateOver), background: colors.surface }}
          />
        )}
      </div>

      {highlight &&
        regionBoxes(PREVIEW_LAYOUT)[highlight].map((b, i) => (
          <div key={`hl-${i}`} className="pv-highlight" style={pct(b)} aria-hidden="true" />
        ))}

      <div className="pv-header" style={pct({ x: 0, y: 0, w: VIEW.w, h: main.y })}>
        <span className="pv-logo" />
        <span>Calendar</span>
        <span className="pv-muted">December 2026</span>
      </div>

      <div className="pv-sidebar" style={pct({ x: 0, y: main.y, w: main.x, h: VIEW.h - main.y })}>
        <span className="pv-create" style={{ background: colors.surface }}>
          + Create
        </span>
        <span className="pv-muted">My calendars</span>
        {['#039be5', '#33b679', '#8e24aa', '#f4511e'].map((c, i) => (
          <span key={c} className="pv-cal">
            <i style={{ background: c }} />
            {['Personal', 'Work', 'Classes', 'Fitness'][i]}
          </span>
        ))}
      </div>

      <div
        className="pv-dayheader"
        style={{ ...pct({ x: main.x, y: main.y, w: main.w, h: grid.y - main.y }) }}
      >
        {DAYS.map((d, i) => (
          <div
            key={d}
            className="pv-day"
            style={{ left: cq(grid.x - main.x + i * dayW), width: cq(dayW) }}
          >
            <span className="pv-muted">{d}</span>
            <b className={i === TODAY ? 'pv-today' : undefined}>{DATES[i]}</b>
          </div>
        ))}
      </div>

      <div
        className="pv-timecol"
        style={{ ...pct({ x: main.x, y: grid.y, w: grid.x - main.x, h: grid.h }) }}
      >
        {Array.from({ length: HOURS }, (_, h) => (
          <span key={h} className="pv-muted" style={{ top: cq(h * hourH) }}>
            {((FIRST_HOUR + h - 1) % 12) + 1} {FIRST_HOUR + h < 12 ? 'AM' : 'PM'}
          </span>
        ))}
      </div>

      <div
        className="pv-grid"
        style={{
          ...pct(grid),
          backgroundImage: `repeating-linear-gradient(to bottom, ${colors.line} 0 1px, transparent 1px ${cq(hourH)}), repeating-linear-gradient(to right, ${colors.line} 0 1px, transparent 1px ${cq(dayW)})`,
        }}
      >
        {EVENTS.map((e) => (
          <div
            key={`${e.day}-${e.start}`}
            className="pv-event"
            style={{
              left: cq(e.day * dayW + 2),
              top: cq((e.start - FIRST_HOUR) * hourH + 1),
              width: cq(dayW - 8),
              height: cq(e.len * hourH - 3),
              background: e.color,
            }}
          >
            {e.title}
          </div>
        ))}
      </div>
    </div>
  );
}
