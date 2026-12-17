import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { processImage, UnsupportedImageError } from './images.js';

const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#c0ffee' } })
    .png()
    .toBuffer();

describe('processImage', () => {
  it('re-encodes to WebP, strips metadata and scales large images down', async () => {
    const input = await sharp(await png(3000, 1500))
      .jpeg()
      .withExif({ IFD0: { Copyright: 'secret-gps' } })
      .toBuffer();
    const out = await processImage(input);
    expect(out).toMatchObject({ width: 2048, height: 1024 });
    const meta = await sharp(out.main).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.exif).toBeUndefined();
    expect(out.main.includes('secret-gps')).toBe(false);
    expect((await sharp(out.thumb).metadata()).width).toBe(320);
  });

  it('keeps small images at their size', async () => {
    expect(await processImage(await png(40, 30))).toMatchObject({ width: 40, height: 30 });
  });

  it('refuses files that are not supported images, whatever they claim', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>');
    const tiff = await sharp(await png(4, 4))
      .tiff()
      .toBuffer();
    for (const input of [Buffer.from('not an image'), svg, tiff])
      await expect(processImage(input)).rejects.toBeInstanceOf(UnsupportedImageError);
  });
});
