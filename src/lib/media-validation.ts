import sharp from 'sharp';
export const MAX_IMAGE_SIZE = 50 * 1024 * 1024; // 50MB
export const MAX_VIDEO_SIZE = 1024 * 1024 * 1024; // 1GB
export const MAX_MEDIA_SIZE = MAX_VIDEO_SIZE;
export const MAX_IMAGE_PIXELS = 16_000_000; // 16 MP cap (F-06)
export const MAX_SVG_DIMENSION = 2048;
export const MAX_SVG_PIXELS = 4_000_000;
const DECODE_TIMEOUT_MS = 15_000;

/** Markup text whatever its encoding: UTF-8/UTF-16 with or without BOM, after leading whitespace. */
export function markupText(buffer: Buffer): string | null {
  // UTF-16 code units for ASCII carry a NUL byte; dropping NULs exposes the markup.
  const text = (buffer.includes(0) ? Buffer.from(buffer.filter(byte => byte !== 0)) : buffer).toString('latin1')
    .replace(/^(?:\xef\xbb\xbf|\xff\xfe|\xfe\xff)/, '').trimStart();
  return text.startsWith('<') ? text : null;
}

function assertSafeSvgDimensions(markup: string): void {
  if (/(?:<!ENTITY|<!DOCTYPE|<script\b|<foreignObject\b|<use\b|\bon[a-z]+\s*=|(?:href|url)\s*[=(])/i.test(markup)) {
    throw new Error('SVG references or active content are not supported');
  }
  const tag = /<svg\b([^>]*)>/i.exec(markup)?.[1] || '';
  const parseDim = (attr: string): number | null => {
    const match = new RegExp(`\\b${attr}\\s*=\\s*["']?\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(px|pt|cm|mm|in|em|rem|%)?`, 'i').exec(tag);
    if (!match) return null;
    const val = Number(match[1]);
    const unit = (match[2] || 'px').toLowerCase();
    if (!Number.isFinite(val) || val <= 0 || unit === '%') return MAX_SVG_DIMENSION + 1;
    const scale = unit === 'in' ? 96 : unit === 'cm' ? 37.8 : unit === 'mm' ? 3.78 : unit === 'pt' ? 1.334 : unit === 'em' || unit === 'rem' ? 16 : 1;
    return val * scale;
  };
  let width = parseDim('width');
  let height = parseDim('height');
  const vb = /\bviewBox\s*=\s*["']?\s*[+-]?[0-9.]+\s+[+-]?[0-9.]+\s+([0-9.]+)\s+([0-9.]+)/i.exec(tag);
  if (vb) {
    const vbW = Number(vb[1]), vbH = Number(vb[2]);
    if (!Number.isFinite(vbW) || !Number.isFinite(vbH) || vbW <= 0 || vbH <= 0 || vbW > MAX_SVG_DIMENSION || vbH > MAX_SVG_DIMENSION) {
      throw new Error('SVG dimensions exceed maximum allowed size');
    }
    width = width ?? vbW;
    height = height ?? vbH;
  }
  if ((width !== null && width > MAX_SVG_DIMENSION) || (height !== null && height > MAX_SVG_DIMENSION)) {
    throw new Error('SVG dimensions exceed maximum allowed size');
  }
  if (width !== null && height !== null && width * height > MAX_SVG_PIXELS) {
    throw new Error('SVG pixel area exceeds maximum allowed size');
  }
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Image decode timed out')), ms); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function validateMedia(buffer: Buffer): Promise<{ buffer: Buffer; type: 'image' | 'video'; contentType: string; extension: string }> {
  if (!buffer.length || buffer.length > MAX_VIDEO_SIZE) throw new Error('File must be between 1 byte and 1GB');
  const ascii = buffer.subarray(0, 4096).toString('utf8');
  if (buffer.subarray(4,8).toString() === 'ftyp' && buffer.length >= 24 && /^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash)$/.test(buffer.subarray(8,12).toString()) && buffer.includes(Buffer.from('moov')) && buffer.includes(Buffer.from('mdat'))) return { buffer, type: 'video', contentType: 'video/mp4', extension: 'mp4' };
  if (buffer.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])) && ascii.includes('webm')) return { buffer, type: 'video', contentType: 'video/webm', extension: 'webm' };
  if (ascii.startsWith('OggS') && ascii.includes('theora')) return { buffer, type: 'video', contentType: 'video/ogg', extension: 'ogg' };

  if (buffer.length > MAX_IMAGE_SIZE) throw new Error('Dung lượng hình ảnh vượt quá 50MB');

  try {
    // Re-encode all images to remove embedded active content and enforce a strict 16 MP decoded pixel cap (F-06).
    const markup = markupText(buffer);
    const isSvgMarkup = Boolean(markup && (/<svg[\s>]/i.test(markup) || /<\?xml/i.test(markup)));
    if (isSvgMarkup && markup) {
      if (buffer.length > 512 * 1024) throw new Error('SVG file too large');
      assertSafeSvgDimensions(markup);
    }
    const image = sharp(buffer, { limitInputPixels: MAX_IMAGE_PIXELS, animated: true, sequentialRead: true });
    const metadata = await withTimeout(image.metadata(), DECODE_TIMEOUT_MS);
    if (!['jpeg','png','gif','webp','avif','svg'].includes(metadata.format || '')) throw new Error('Unsupported image');
    const w = metadata.width || 0, h = metadata.height || 0;
    if (w <= 0 || h <= 0 || w * h > MAX_IMAGE_PIXELS) throw new Error('Image dimensions exceed limit');
    if (metadata.format === 'svg' && (w > MAX_SVG_DIMENSION || h > MAX_SVG_DIMENSION || w * h > MAX_SVG_PIXELS)) {
      throw new Error('SVG dimensions exceed limit');
    }
    const animated = (metadata.pages || 1) > 1;
    const clean = await withTimeout(animated ? image.webp().toBuffer() : image.rotate().png().toBuffer(), DECODE_TIMEOUT_MS);
    if (clean.length > MAX_IMAGE_SIZE) throw new Error('Decoded image too large');
    return { buffer: clean, type: 'image', contentType: animated ? 'image/webp' : 'image/png', extension: animated ? 'webp' : 'png' };
  } catch { throw new Error('Unsupported or invalid image/video content'); }
}
