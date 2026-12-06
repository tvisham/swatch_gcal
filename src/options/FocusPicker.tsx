/** Shows the whole photo with a draggable dot: the point that stays in view as the window changes shape. */
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { Focus } from '../lib/cover';

type Props = { src: string; focus: Focus; onChange: (focus: Focus) => void; alt?: string };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const STEP = 0.02;

export function FocusPicker({ src, focus, onChange, alt = 'Your background photo' }: Props) {
  const box = useRef<HTMLDivElement>(null);

  const moveTo = (e: PointerEvent<HTMLDivElement>) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    onChange([clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height)]);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const d: Record<string, Focus> = {
      ArrowLeft: [-STEP, 0],
      ArrowRight: [STEP, 0],
      ArrowUp: [0, -STEP],
      ArrowDown: [0, STEP],
    };
    const delta = d[e.key];
    if (!delta) return;
    e.preventDefault();
    onChange([clamp01(focus[0] + delta[0]), clamp01(focus[1] + delta[1])]);
  };

  return (
    <div
      ref={box}
      className="focus-picker"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        moveTo(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) moveTo(e);
      }}
    >
      <img src={src} alt={alt} draggable={false} />
      <div
        className="focus-dot"
        style={{ left: `${focus[0] * 100}%`, top: `${focus[1] * 100}%` }}
        role="slider"
        tabIndex={0}
        aria-label="Focal point (use arrow keys to move)"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(focus[0] * 100)}
        aria-valuetext={`${Math.round(focus[0] * 100)}% across, ${Math.round(focus[1] * 100)}% down`}
        onKeyDown={onKey}
      />
    </div>
  );
}
