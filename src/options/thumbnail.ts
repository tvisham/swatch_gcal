/** Draws a theme's small preview (a mini week with its colors and background) as a JPEG data URL. */
import { coverBox } from '../lib/cover';
import { effectiveRoles } from '../lib/roles';
import type { Theme } from '../lib/theme';

export const THUMB_W = 240;
export const THUMB_H = 150;

/** Mini page layout, in thumbnail pixels. */
const TOP = 18;
const SIDE = 44;
const MAIN = { x: SIDE, y: TOP + 2, w: THUMB_W - SIDE - 4, h: THUMB_H - TOP - 6 };
const HEAD = 16;
const GRID = { x: MAIN.x + 10, y: MAIN.y + HEAD, w: MAIN.w - 10, h: MAIN.h - HEAD };

/** Made-up events: [day, start (0..1), length (0..1), palette slot]. */
const EVENTS: [number, number, number, number][] = [
  [0, 0.08, 0.28, 0],
  [0, 0.5, 0.18, 1],
  [1, 0.2, 0.22, 2],
  [2, 0.05, 0.16, 0],
  [2, 0.32, 0.4, 3],
  [3, 0.15, 0.3, 1],
  [4, 0.45, 0.25, 2],
];
const DAYS = 5;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/**
 * The preview for `theme`. `photo` is its background photo (data URL), or null to draw the plain
 * page. Calendar pictures are drawn as their calendar's color.
 */
export async function makeThumbnail(theme: Theme, photo: string | null): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const roles = effectiveRoles(theme);
  const bg = theme.background;
  const img = photo && bg ? await loadImage(photo) : null;

  // Page and panels.
  ctx.fillStyle = roles.tint;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);
  if (img && bg) {
    const d = coverBox(
      img.naturalWidth,
      img.naturalHeight,
      { x: 0, y: 0, w: THUMB_W, h: THUMB_H },
      bg.focus,
    );
    const clip =
      bg.placement === 'page' || bg.placement === 'frame'
        ? { x: 0, y: 0, w: THUMB_W, h: THUMB_H }
        : bg.placement === 'grid'
          ? MAIN
          : GRID;
    ctx.save();
    ctx.beginPath();
    ctx.rect(clip.x, clip.y, clip.w, clip.h);
    ctx.clip();
    ctx.filter = bg.blur ? `blur(${Math.min(3, bg.blur / 4)}px)` : 'none';
    ctx.drawImage(img, d.x, d.y, d.w, d.h);
    ctx.filter = 'none';
    // A light wash, like the readability backing.
    ctx.globalAlpha = Math.max(0.15, bg.backing.grid.opacity);
    ctx.fillStyle = roles.surface;
    ctx.fillRect(clip.x, clip.y, clip.w, clip.h);
    ctx.restore();
    if (bg.placement === 'frame') {
      ctx.fillStyle = roles.surface;
      ctx.fillRect(GRID.x, GRID.y, GRID.w, GRID.h);
    }
  } else {
    ctx.fillStyle = roles.surface;
    roundRect(ctx, MAIN.x, MAIN.y, MAIN.w, MAIN.h, 6);
    ctx.fill();
  }

  // Top bar, sidebar dots and day headers.
  ctx.fillStyle = roles.accent;
  roundRect(ctx, 6, 5, 22, 8, 4);
  ctx.fill();
  theme.palette.slice(0, 5).forEach((hex, i) => {
    ctx.fillStyle = hex;
    ctx.fillRect(8, TOP + 10 + i * 9, 6, 6);
  });
  const colW = GRID.w / DAYS;
  for (let d = 0; d < DAYS; d++) {
    ctx.fillStyle = d === 2 ? roles.accent : 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.arc(GRID.x + colW * (d + 0.5), MAIN.y + HEAD / 2, d === 2 ? 4 : 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Events in the palette colors, shaped like the event style.
  const style = theme.eventStyle;
  for (const [day, start, len, slot] of EVENTS) {
    const hex = theme.palette[slot % Math.max(1, theme.palette.length)] ?? '#039be5';
    const x = GRID.x + colW * day + 2;
    const y = GRID.y + GRID.h * start;
    const w = colW - 4;
    const h = GRID.h * len;
    const r = style === 'pill' ? 5 : 2;
    roundRect(ctx, x, y, w, h, r);
    if (style === 'outline') {
      ctx.fillStyle = roles.surface;
      ctx.fill();
      ctx.strokeStyle = hex;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.globalAlpha =
        style === 'frosted' ? 0.6 : style === 'pill' || style === 'journal' ? 0.45 : 1;
      ctx.fillStyle = hex;
      ctx.fill();
      ctx.globalAlpha = 1;
      if (style === 'journal') {
        ctx.fillStyle = hex;
        ctx.fillRect(x, y, w, 2);
      }
    }
  }
  return canvas.toDataURL('image/jpeg', 0.8);
}
