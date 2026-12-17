/**
 * Photo filters and cropping before upload, baked into the picture as the
 * Pixelfed app does, so every app shows the result. Filters are colour
 * matrices built from the same formulas as CSS filters, so the CSS preview in
 * the picker matches what's saved (canvas `filter` isn't in every browser).
 */

export interface Look {
  brightness?: number;
  contrast?: number;
  saturate?: number;
  sepia?: number;
  /** degrees */
  hue?: number;
  /** Shifts reds up and blues down (or the reverse when negative). */
  warmth?: number;
}

export const FILTERS: [string, Look][] = [
  ["Original", {}],
  ["Warm", { warmth: 0.08, saturate: 1.1 }],
  ["Cool", { warmth: -0.08, brightness: 1.03 }],
  ["Vivid", { saturate: 1.45, contrast: 1.1 }],
  ["Fade", { contrast: 0.85, brightness: 1.08, saturate: 0.8 }],
  ["Mono", { saturate: 0, contrast: 1.1 }],
  ["Sepia", { sepia: 0.6, contrast: 1.05 }],
  ["Dusk", { hue: -12, saturate: 1.2, brightness: 0.95, warmth: 0.05 }],
];

/** The CSS filter that previews a look. */
export function cssOf(l: Look): string {
  const parts: string[] = [];
  if (l.brightness !== undefined) parts.push(`brightness(${l.brightness})`);
  if (l.contrast !== undefined) parts.push(`contrast(${l.contrast})`);
  if (l.saturate !== undefined) parts.push(`saturate(${l.saturate})`);
  if (l.sepia !== undefined) parts.push(`sepia(${l.sepia})`);
  if (l.hue !== undefined) parts.push(`hue-rotate(${l.hue}deg)`);
  // Warmth has no CSS filter of its own; sepia and a hue nudge come close in previews.
  if (l.warmth) parts.push(l.warmth > 0 ? `sepia(${l.warmth * 2})` : `hue-rotate(${l.warmth * 120}deg)`);
  return parts.join(" ") || "none";
}

type M = number[]; // 4x5, row-major: r' = m0 r + m1 g + m2 b + m3 a + m4

const ID: M = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

function mul(a: M, b: M): M {
  // a after b
  const out = new Array<number>(20).fill(0);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      let v = c === 4 ? a[r * 5 + 4]! : 0;
      for (let k = 0; k < 4; k++) v += a[r * 5 + k]! * b[k * 5 + c]!;
      out[r * 5 + c] = v;
    }
  }
  return out;
}

const scale = (s: number, o = 0): M => [s, 0, 0, 0, o, 0, s, 0, 0, o, 0, 0, s, 0, o, 0, 0, 0, 1, 0];

function saturate(s: number): M {
  return [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0, 0,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0, 0,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

function sepia(a: number): M {
  const k = 1 - a;
  return [
    0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0, 0,
    0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0, 0,
    0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

function hue(deg: number): M {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0, 0,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0, 0,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

export function matrixOf(l: Look): M {
  let m = ID;
  // Applied in the CSS order above: brightness, contrast, saturate, sepia, hue, then warmth.
  if (l.brightness !== undefined) m = mul(scale(l.brightness), m);
  if (l.contrast !== undefined) m = mul(scale(l.contrast, 0.5 - 0.5 * l.contrast), m);
  if (l.saturate !== undefined) m = mul(saturate(l.saturate), m);
  if (l.sepia !== undefined) m = mul(sepia(l.sepia), m);
  if (l.hue !== undefined) m = mul(hue(l.hue), m);
  if (l.warmth) m = mul([1 + l.warmth, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1 - l.warmth, 0, 0, 0, 0, 0, 1, 0], m);
  return m;
}

export interface Crop {
  /** width / height, or null for the picture's own shape. */
  aspect: number | null;
  /** 1 = the largest crop that fits; more zooms in. */
  zoom: number;
  /** Where the crop sits, -1 to 1 across the room it has to move. */
  x: number;
  y: number;
}

/** The part of the picture a crop keeps, in its pixels. */
export function cropRect(w: number, h: number, c: Crop): { sx: number; sy: number; sw: number; sh: number } {
  const aspect = c.aspect ?? w / h;
  let sw = w;
  let sh = w / aspect;
  if (sh > h) {
    sh = h;
    sw = h * aspect;
  }
  sw /= c.zoom;
  sh /= c.zoom;
  const sx = ((w - sw) / 2) * (1 + c.x);
  const sy = ((h - sh) / 2) * (1 + c.y);
  return { sx, sy, sw, sh };
}

/** Longest side palm keeps; Pixelfed resizes to about this too. */
const MAX_SIDE = 2560;

/** Bakes a look and a crop into a new JPEG. */
export async function bake(file: File, look: Look, crop: Crop): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const { sx, sy, sw, sh } = cropRect(bitmap.width, bitmap.height, crop);
  const k = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(sw * k);
  canvas.height = Math.round(sh * k);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const m = matrixOf(look);
  if (m.some((v, i) => v !== ID[i])) {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i]! / 255;
      const g = d[i + 1]! / 255;
      const b = d[i + 2]! / 255;
      d[i] = (m[0]! * r + m[1]! * g + m[2]! * b + m[4]!) * 255;
      d[i + 1] = (m[5]! * r + m[6]! * g + m[7]! * b + m[9]!) * 255;
      d[i + 2] = (m[10]! * r + m[11]! * g + m[12]! * b + m[14]!) * 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't save the edited photo."))), "image/jpeg", 0.9));
  return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
}
