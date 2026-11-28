import { decode } from 'jpeg-js';
import { PNG } from 'pngjs';

const maxPixels = 6_000_000;
const formats = {
  jpg: { extension: 'jpg', contentType: 'image/jpeg' },
  png: { extension: 'png', contentType: 'image/png' },
} as const;

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpegSignature = Buffer.from([255, 216, 255]);

export function detectPosterFormat(body: Buffer, contentType?: string) {
  try {
    if (body.subarray(0, 3).equals(jpegSignature)) {
      decode(body, {
        tolerantDecoding: false,
        maxResolutionInMP: maxPixels / 1_000_000,
        maxMemoryUsageInMB: 64,
      });
      return formats.jpg;
    }
    if (
      body.length >= 33 &&
      body.subarray(0, 8).equals(pngSignature) &&
      body.toString('ascii', 12, 16) === 'IHDR'
    ) {
      const width = body.readUInt32BE(16);
      const height = body.readUInt32BE(20);
      if (!width || !height) return null;
      // pngjs's synchronous interlaced path does not cap inflated bytes.
      if (width * height > maxPixels || body[28] !== 0) return 'unverified';
      PNG.sync.read(body, { checkCRC: true });
      return formats.png;
    }
  } catch (error) {
    if (
      error instanceof Error &&
      /max(?:ResolutionInMP|MemoryUsageInMB) limit exceeded/.test(error.message)
    ) {
      return 'unverified';
    }
    return null;
  }
  return isUnsupportedPoster(body, contentType) ? 'unverified' : null;
}

function isUnsupportedPoster(body: Buffer, contentType?: string) {
  const type = contentType?.split(';')[0].trim().toLowerCase();
  return (
    Boolean(
      type?.startsWith('image/') &&
        type !== 'image/jpeg' &&
        type !== 'image/png',
    ) ||
    body.toString('ascii', 8, 12) === 'WEBP' ||
    body.toString('ascii', 4, 8) === 'ftyp' ||
    ['GIF87a', 'GIF89a'].includes(body.toString('ascii', 0, 6))
  );
}
