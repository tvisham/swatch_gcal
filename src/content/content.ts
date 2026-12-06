/** Content script for calendar.google.com: reads the active theme and paints it onto the page, live. */
import { BackgroundPainter } from './background';
import { lumGridFromDataUrl, type StoredImage } from '../lib/image';
import type { LumGrid } from '../lib/readability';
import { getActiveTheme, loadImage, onStorageChange, setAutoReadout } from '../lib/storage';

const LOG = '[Swatch]';

/** False once the extension is reloaded or removed and this copy of the script is orphaned. */
const isAlive = () => Boolean(chrome.runtime?.id);

const painter = new BackgroundPainter((readout) => {
  if (isAlive()) setAutoReadout(readout).catch(() => {});
}, isAlive);

/** The decoded photo, kept so slider moves do not reload it. Photo keys never change content. */
let photo: { key: string; image: StoredImage; lum: LumGrid } | null = null;
let generation = 0;

async function loadPhoto(key: string) {
  if (photo?.key === key) return photo;
  const image = await loadImage(key);
  if (!image) return null;
  const lum = await lumGridFromDataUrl(image.dataUrl);
  photo = { key, image, lum };
  return photo;
}

async function apply(): Promise<void> {
  const gen = ++generation;
  try {
    const { background: bg } = await getActiveTheme();
    const loaded = bg?.imageKey ? await loadPhoto(bg.imageKey) : null;
    if (gen !== generation) return; // a newer change arrived while we were loading
    if (!bg || !loaded) {
      painter.clear();
      return;
    }
    painter.paint({ bg, imageKey: loaded.key, image: loaded.image, lum: loaded.lum });
  } catch (err) {
    if (isAlive()) console.warn(LOG, 'could not apply the theme', err);
  }
}

console.info(`${LOG} content script loaded on ${location.hostname}`);
onStorageChange((kind) => {
  if (kind.theme || kind.image) void apply();
});
void apply();
