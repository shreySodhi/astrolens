/**
 * Dithered drawing primitives for the additive display.
 *
 * Everything the app draws is made of discrete lit pixels rather than continuous strokes:
 * fewer lit pixels means less waveguide glow and lower power, and the dot texture reads as
 * deliberate design rather than aliasing.
 *
 *   - Wireframes: dots stamped at fixed spacing along each segment, phase-anchored to the
 *     segment's first endpoint so the pattern rides with the line during head motion instead
 *     of crawling ("marching ants").
 *   - Text: rendered once per (text, size, color) to an offscreen canvas, pushed through a
 *     4x4 Bayer ordered dither on the antialiased alpha, and cached as a stamp.
 */

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

/** Stamps square dots along a segment. Spacing/radius in px; radius may be fractional. */
export function stampDottedSegment(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  spacing: number,
  radius: number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return;
  const steps = Math.floor(len / spacing);
  const ux = dx / len;
  const uy = dy / len;
  const size = radius * 2;
  for (let i = 0; i <= steps; i++) {
    const d = i * spacing;
    ctx.fillRect(x0 + ux * d - radius, y0 + uy * d - radius, size, size);
  }
}

export interface TextStamp {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  /** Baseline offset from the top of the stamp. */
  baseline: number;
}

const FONT_STACK = '"Segoe UI", system-ui, sans-serif';

export class TextStamper {
  private readonly cache = new Map<string, TextStamp>();
  private readonly measureCtx: CanvasRenderingContext2D;

  constructor() {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('2d context unavailable');
    this.measureCtx = ctx;
  }

  /** Drops every cached bitmap. Call when the palette changes. */
  clear(): void {
    this.cache.clear();
  }

  get(text: string, px: number, color: string): TextStamp {
    const key = `${px}|${color}|${text}`;
    const hit = this.cache.get(key);
    if (hit) return hit;

    const font = `${px}px ${FONT_STACK}`;
    this.measureCtx.font = font;
    const metrics = this.measureCtx.measureText(text);
    const ascent = Math.ceil(metrics.actualBoundingBoxAscent || px * 0.8);
    const descent = Math.ceil(metrics.actualBoundingBoxDescent || px * 0.25);
    const width = Math.max(1, Math.ceil(metrics.width) + 2);
    const height = ascent + descent + 2;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d context unavailable');
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, 1, ascent + 1);

    // Ordered dither on the antialiased alpha: each pixel goes fully lit or fully dark.
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;
    for (let y = 0; y < height; y++) {
      const row = BAYER4[y & 3]!;
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4 + 3;
        const threshold = ((row[x & 3]! + 0.5) / 16) * 255;
        data[i] = data[i]! > threshold ? 255 : 0;
      }
    }
    ctx.putImageData(img, 0, 0);

    const stamp: TextStamp = { canvas, width, height, baseline: ascent + 1 };
    // Unbounded label vocab is small (star + constellation names), but cap it anyway.
    if (this.cache.size > 400) this.cache.clear();
    this.cache.set(key, stamp);
    return stamp;
  }

  /** Draws with (x, y) at the text baseline start (or center when centered). */
  draw(
    ctx: CanvasRenderingContext2D,
    text: string,
    px: number,
    color: string,
    x: number,
    y: number,
    opts?: { center?: boolean; alpha?: number },
  ): TextStamp {
    const stamp = this.get(text, px, color);
    const left = opts?.center ? x - stamp.width / 2 : x;
    const prev = ctx.globalAlpha;
    if (opts?.alpha !== undefined) ctx.globalAlpha = opts.alpha;
    ctx.drawImage(stamp.canvas, Math.round(left), Math.round(y - stamp.baseline));
    ctx.globalAlpha = prev;
    return stamp;
  }
}
