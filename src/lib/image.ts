/** Photo handling in the browser: shrink an upload for storage, and build a small luminance map for auto readability. */
import { srgbToLinear } from './color';
import type { LumGrid } from './readability';

/** A photo as stored in chrome.storage.local. */
export type StoredImage = { dataUrl: string; width: number; height: number };

export const MAX_IMAGE_SIDE = 2560;
export const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;

/** Scales (w, h) down to fit inside (maxW, maxH), keeping aspect ratio. Never scales up. */
export function fitWithin(w: number, h: number, maxW: number, maxH: number) {
  const s = Math.min(1, maxW / w, maxH / h);
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/** A base64 image data URL and nothing else, so it is safe inside CSS url("..."). */
const DATA_URL = /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/]+=*$/i;

export function isStoredImage(v: unknown): v is StoredImage {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.dataUrl === 'string' &&
    DATA_URL.test(o.dataUrl) &&
    typeof o.width === 'number' &&
    typeof o.height === 'number'
  );
}

/** Shrinks an uploaded photo to at most 2560 px on each side and encodes it as JPEG. */
export async function shrinkImageFile(file: Blob, quality = 0.85): Promise<StoredImage> {
  if (file.size > MAX_UPLOAD_BYTES)
    throw new Error('That file is over 40 MB. Try a smaller photo.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('That file could not be read as an image.');
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height, MAX_IMAGE_SIDE, MAX_IMAGE_SIDE);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available.');
  ctx.fillStyle = '#ffffff'; // JPEG has no transparency
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return { dataUrl: canvas.toDataURL('image/jpeg', quality), width, height };
}

const LINEAR = Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255));

/** Decodes a photo and returns its relative luminance on a grid of at most `maxSide` px. */
export async function lumGridFromDataUrl(dataUrl: string, maxSide = 160): Promise<LumGrid> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, maxSide, maxSide);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available.');
  ctx.drawImage(img, 0, 0, width, height);
  const px = ctx.getImageData(0, 0, width, height).data;
  const data = new Float32Array(width * height);
  for (let i = 0; i < data.length; i++) {
    const o = i * 4;
    data[i] = 0.2126 * LINEAR[px[o]] + 0.7152 * LINEAR[px[o + 1]] + 0.0722 * LINEAR[px[o + 2]];
  }
  return { width, height, data };
}
