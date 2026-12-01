import { afterEach, describe, expect, it, vi } from 'vitest';
import { PHOTO_MAX_BYTES } from '@circle/shared';
import { PhotoError, shrinkPhoto } from './shrinkPhoto';

const file = (type = 'image/png') => new File(['x'], 'pic', { type });

/** jsdom has no canvas or createImageBitmap: stand-ins that record what was drawn and encoded. */
function stubCanvas(width: number, height: number, sizes: number[]) {
  const close = vi.fn();
  const decode = vi.fn(async () => ({ width, height, close }));
  vi.stubGlobal('createImageBitmap', decode);
  const drawn: Array<[number, number]> = [];
  const qualities: number[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return { drawImage: () => drawn.push([this.width, this.height]) } as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb, type, quality) => {
    qualities.push(quality as number);
    cb(new Blob([new Uint8Array(sizes.shift() ?? 1)], { type }));
  });
  return { decode, close, drawn, qualities };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('shrinkPhoto', () => {
  it('decodes upright, fits the longest edge in 1600 px and encodes a JPEG', async () => {
    const { decode, close, drawn, qualities } = stubCanvas(4000, 3000, [500_000]);
    const out = await shrinkPhoto(file('image/heic'));
    expect(decode).toHaveBeenCalledWith(expect.any(File), { imageOrientation: 'from-image' });
    expect(drawn).toEqual([[1600, 1200]]);
    expect(qualities).toEqual([0.85]);
    expect(out.type).toBe('image/jpeg');
    expect(close).toHaveBeenCalled();
  });

  it('never enlarges, and tries a lower quality once when still too big', async () => {
    const { drawn, qualities } = stubCanvas(800, 1000, [PHOTO_MAX_BYTES + 1, 900_000]);
    expect((await shrinkPhoto(file())).size).toBe(900_000);
    expect(drawn).toEqual([[800, 1000], [800, 1000]]);
    expect(qualities).toEqual([0.85, 0.7]);
  });

  it('gives a friendly error when it is still too big, is not an image, or cannot be opened', async () => {
    stubCanvas(2000, 2000, [PHOTO_MAX_BYTES + 1, PHOTO_MAX_BYTES + 1]);
    await expect(shrinkPhoto(file())).rejects.toThrow('That photo is too large. Try another one.');
    await expect(shrinkPhoto(file('application/pdf'))).rejects.toBeInstanceOf(PhotoError);
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('bad'); }));
    // Falls back to an <img>, which can't decode it either.
    vi.stubGlobal('URL', class extends URL {
      static override createObjectURL = () => 'blob:x';
      static override revokeObjectURL = () => undefined;
    });
    await expect(shrinkPhoto(file())).rejects.toThrow("Couldn't open that photo. Try another one.");
  });
});
