import { describe, expect, it } from 'vitest';
import { fitWithin, isStoredImage } from './image';

describe('fitWithin', () => {
  it('shrinks wide photos to 2560 wide', () => {
    expect(fitWithin(6000, 4000, 2560, 2560)).toEqual({ width: 2560, height: 1707 });
  });
  it('shrinks tall photos by height', () => {
    expect(fitWithin(3000, 4000, 2560, 2560)).toEqual({ width: 1920, height: 2560 });
  });
  it('never scales up', () => {
    expect(fitWithin(800, 600, 2560, 2560)).toEqual({ width: 800, height: 600 });
  });
});

describe('isStoredImage', () => {
  it('accepts a stored photo and rejects junk', () => {
    expect(isStoredImage({ dataUrl: 'data:image/jpeg;base64,xx', width: 1, height: 1 })).toBe(true);
    expect(isStoredImage({ dataUrl: 'javascript:alert(1)', width: 1, height: 1 })).toBe(false);
    expect(isStoredImage(null)).toBe(false);
  });
  it('rejects data URLs that could break out of CSS url("...")', () => {
    const evil = 'data:image/png;base64,AAAA"),url("https://evil.example/x';
    expect(isStoredImage({ dataUrl: evil, width: 1, height: 1 })).toBe(false);
  });
});
