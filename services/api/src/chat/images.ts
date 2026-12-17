import sharp, { type Metadata } from 'sharp';

/** Largest upload accepted (docs/09: attachments are size-limited; images only in v1). */
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const MAX_SIDE = 2048;
const THUMB_SIDE = 320;
const FORMATS = new Set(['jpeg', 'png', 'webp', 'gif']);

export class UnsupportedImageError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'UnsupportedImageError';
  }
}

export interface ProcessedImage {
  main: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
}

/**
 * Re-encodes an upload to WebP. The format is read from the bytes (never from
 * the client's content type), EXIF/GPS metadata is dropped, orientation is
 * applied, huge images are scaled down and decompression bombs are refused.
 */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: 40_000_000 }).metadata();
  } catch {
    throw new UnsupportedImageError('That file is not an image we can read.');
  }
  if (!FORMATS.has(meta.format))
    throw new UnsupportedImageError('Send a JPEG, PNG, WebP or GIF image.');
  const animated = (meta.pages ?? 1) > 1;

  try {
    const main = await sharp(input, { animated, limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();
    const thumb = await sharp(input, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: THUMB_SIDE, height: THUMB_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 70 })
      .toBuffer();
    const out = await sharp(main, { animated }).metadata();
    return {
      main,
      thumb,
      width: out.width,
      height: out.pageHeight ?? out.height,
    };
  } catch {
    throw new UnsupportedImageError('That image could not be processed.');
  }
}
