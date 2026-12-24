export interface PosterPalette {
  primary: string;
  secondary: string;
}

const MAX_COLOR_CACHE_ENTRIES = 500;
const colorCache = new Map<string, PosterPalette | null>();

function cacheColor(posterUrl: string, palette: PosterPalette | null) {
  if (!colorCache.has(posterUrl) && colorCache.size >= MAX_COLOR_CACHE_ENTRIES) {
    const oldest = colorCache.keys().next().value;
    if (oldest !== undefined) colorCache.delete(oldest);
  }
  colorCache.set(posterUrl, palette);
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let rn = 0;
  let gn = 0;
  let bn = 0;

  if (hue < 60) { rn = c; gn = x; }
  else if (hue < 120) { rn = x; gn = c; }
  else if (hue < 180) { gn = c; bn = x; }
  else if (hue < 240) { gn = x; bn = c; }
  else if (hue < 300) { rn = x; bn = c; }
  else { rn = c; bn = x; }

  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(rn)}${toHex(gn)}${toHex(bn)}`;
}

/** Tune an extracted RGB color into a warm, vibrant, dark-surface-compatible accent. */
function toDarkAccentHex({ r, g, b }: Rgb, shiftHue = 0): string {
  const { h, s, l } = rgbToHsl(r, g, b);
  const tunedS = Math.min(0.78, Math.max(0.42, s < 0.2 ? 0.45 : s));
  const tunedL = Math.min(0.56, Math.max(0.4, l));
  return hslToHex(h + shiftHue, tunedS, tunedL);
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

function samplePaletteFromImage(img: HTMLImageElement): PosterPalette | null {
  const width = 32;
  const height = 48;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, width, height);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, width, height).data;
  } catch (error) {
    // Canvas tainted by CORS
    console.debug('Poster color extraction blocked:', error);
    return null;
  }

  interface Bucket {
    rSum: number;
    gSum: number;
    bSum: number;
    weight: number;
    hueSum: number;
    count: number;
  }

  const buckets = new Map<number, Bucket>();
  let fallbackR = 0;
  let fallbackG = 0;
  let fallbackB = 0;
  let fallbackCount = 0;

  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] ?? 0;
    if (alpha < 128) continue;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const { h, s, l } = rgbToHsl(r, g, b);

    if (l >= 0.14 && l <= 0.86) {
      fallbackR += r;
      fallbackG += g;
      fallbackB += b;
      fallbackCount += 1;
    }

    // Skip near-black, near-white, and desaturated pixels for vibrant accent buckets
    if (l < 0.12 || l > 0.88 || s < 0.18) continue;

    const bucketIdx = Math.floor(h / 30) % 12;
    const weight = 0.35 + s * 1.4 - Math.abs(l - 0.5) * 0.5;
    const existing = buckets.get(bucketIdx) ?? { rSum: 0, gSum: 0, bSum: 0, weight: 0, hueSum: 0, count: 0 };
    existing.rSum += r * weight;
    existing.gSum += g * weight;
    existing.bSum += b * weight;
    existing.hueSum += h * weight;
    existing.weight += weight;
    existing.count += 1;
    buckets.set(bucketIdx, existing);
  }

  const ranked = [...buckets.values()]
    .filter((b) => b.weight > 0)
    .sort((a, b) => b.weight - a.weight);

  if (ranked.length === 0) {
    if (fallbackCount === 0) return null;
    const avg: Rgb = {
      r: fallbackR / fallbackCount,
      g: fallbackG / fallbackCount,
      b: fallbackB / fallbackCount,
    };
    return {
      primary: toDarkAccentHex(avg),
      secondary: toDarkAccentHex(avg, 28),
    };
  }

  const top = ranked[0];
  if (!top) return null;
  const topHue = top.hueSum / top.weight;
  const primaryRgb: Rgb = {
    r: top.rSum / top.weight,
    g: top.gSum / top.weight,
    b: top.bSum / top.weight,
  };

  const secondaryBucket = ranked.find(
    (b) => b !== top && hueDistance(topHue, b.hueSum / b.weight) >= 42 && b.weight >= top.weight * 0.22
  );

  const secondary = secondaryBucket
    ? toDarkAccentHex({
        r: secondaryBucket.rSum / secondaryBucket.weight,
        g: secondaryBucket.gSum / secondaryBucket.weight,
        b: secondaryBucket.bSum / secondaryBucket.weight,
      })
    : toDarkAccentHex(primaryRgb, 32);

  return {
    primary: toDarkAccentHex(primaryRgb),
    secondary,
  };
}

/**
 * Extracts a pair of warm/vibrant dark-compatible accent colors from a poster image URL.
 * Returns `null` gracefully if the image fails to load or is blocked by CORS.
 */
export function extractPosterColors(posterUrl: string): Promise<PosterPalette | null> {
  if (!posterUrl || typeof document === 'undefined') return Promise.resolve(null);
  const cached = colorCache.get(posterUrl);
  if (cached !== undefined) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    let settled = false;
    const finish = (result: PosterPalette | null) => {
      if (settled) return;
      settled = true;
      cacheColor(posterUrl, result);
      resolve(result);
    };

    img.onload = () => {
      try {
        finish(samplePaletteFromImage(img));
      } catch {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = posterUrl;
  });
}
