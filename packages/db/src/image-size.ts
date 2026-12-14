/**
 * An image's width and height from the first bytes of its file, as it shows
 * (a JPEG's EXIF orientation applied). PNG, GIF, WebP and JPEG; null for
 * anything else or a header it can't read. Apps lay out media by these, and
 * Pixelfed's grid needs them.
 */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = (i: number, ...expected: number[]) => expected.every((b, k) => bytes[i + k] === b);
  const sized = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);
  try {
    // PNG: the IHDR chunk comes first.
    if (at(0, 0x89, 0x50, 0x4e, 0x47) && bytes.length >= 24) return sized(view.getUint32(16), view.getUint32(20));
    // GIF: the logical screen size, little-endian.
    if (at(0, 0x47, 0x49, 0x46, 0x38) && bytes.length >= 10) return sized(view.getUint16(6, true), view.getUint16(8, true));
    // WebP: RIFF....WEBP, then a VP8, VP8L or VP8X chunk.
    if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50) && bytes.length >= 30) {
      if (at(12, 0x56, 0x50, 0x38, 0x20)) return sized(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
      if (at(12, 0x56, 0x50, 0x38, 0x4c)) {
        const bits = view.getUint32(21, true);
        return sized((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
      }
      if (at(12, 0x56, 0x50, 0x38, 0x58)) {
        const w = bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16);
        const h = bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16);
        return sized(w + 1, h + 1);
      }
      return null;
    }
    if (at(0, 0xff, 0xd8)) return jpegSize(bytes, view);
  } catch {
    // A header cut short: no size.
  }
  return null;
}

function jpegSize(bytes: Uint8Array, view: DataView): { width: number; height: number } | null {
  let i = 2;
  let rotated = false;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1]!;
    if (marker === 0xff) {
      i++;
      continue;
    }
    const length = view.getUint16(i + 2);
    // APP1 Exif: orientations 5 to 8 turn the picture a quarter.
    if (marker === 0xe1 && bytes[i + 4] === 0x45 && bytes[i + 5] === 0x78) {
      const orientation = exifOrientation(view, i + 10, i + 2 + length);
      rotated = orientation !== null && orientation >= 5 && orientation <= 8;
    }
    // Start of frame (not DHT 0xc4, JPG 0xc8 or DAC 0xcc).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = view.getUint16(i + 5);
      const width = view.getUint16(i + 7);
      if (!width || !height) return null;
      return rotated ? { width: height, height: width } : { width, height };
    }
    i += 2 + length;
  }
  return null;
}

/** The Orientation tag (0x0112) of the TIFF header at `start`, in IFD0. */
function exifOrientation(view: DataView, start: number, end: number): number | null {
  if (start + 8 > end || start + 8 > view.byteLength) return null;
  const little = view.getUint16(start) === 0x4949;
  const ifd = start + view.getUint32(start + 4, little);
  if (ifd + 2 > end) return null;
  const count = view.getUint16(ifd, little);
  for (let k = 0; k < count; k++) {
    const entry = ifd + 2 + k * 12;
    if (entry + 12 > end) return null;
    if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
  }
  return null;
}
