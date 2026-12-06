/** Geometry of a `background-size: cover` image: where it lands on screen and which part shows. */

/** A rectangle in pixels. */
export type Box = { x: number; y: number; w: number; h: number };
/** A rectangle as fractions (0–1) of an image's width and height. */
export type NormRect = { x: number; y: number; w: number; h: number };
/** Focal point as fractions of the image, [x, y]. */
export type Focus = [number, number];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Where an image drawn with `background-size: cover; background-position: fx% fy%` lands inside
 * `frame`. CSS percentages line up point fx% of the image with point fx% of the frame, which is
 * what keeps the focal point in view as the window changes shape.
 */
export function coverBox(imgW: number, imgH: number, frame: Box, focus: Focus): Box {
  const s = Math.max(frame.w / imgW, frame.h / imgH);
  const w = imgW * s;
  const h = imgH * s;
  return {
    x: frame.x + (frame.w - w) * clamp01(focus[0]),
    y: frame.y + (frame.h - h) * clamp01(focus[1]),
    w,
    h,
  };
}

/** The part of the image (as fractions) that sits under `region`, given where the image is drawn. */
export function regionInImage(display: Box, region: Box): NormRect {
  const x0 = clamp01((region.x - display.x) / display.w);
  const y0 = clamp01((region.y - display.y) / display.h);
  const x1 = clamp01((region.x + region.w - display.x) / display.w);
  const y1 = clamp01((region.y + region.h - display.y) / display.h);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}
