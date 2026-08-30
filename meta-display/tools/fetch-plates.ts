/**
 * Downloads the Urania's Mirror plates and writes public/lore.json.
 *
 * Originals are cached in vendor/plates/ (gitignored); the shipped copies are resized to fit
 * the 600px display and re-encoded, which takes each card from several megabytes to tens of
 * kilobytes. They load over WiFi only when the wearer opens a constellation, so size matters
 * less than it would for a startup asset — but not by much on a battery.
 *
 * Constellations with no card (the far-southern ones Sidney Hall never drew) get plate: null,
 * and the detail view renders their own wireframe instead.
 *
 *   npm run fetch:plates
 */

import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

import { CONSTELLATION_NAMES } from './data/constellation-names.js';
import { PLATE_FOR, UNIQUE_PLATES } from './data/urania-plates.js';
import { LORE } from './data/lore-text.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'vendor', 'plates');
const OUT = join(ROOT, 'public', 'plates');

/** Wikimedia asks for a descriptive User-Agent on automated requests. */
const UA = 'AstroLens/0.1 (star chart web app; contact via repository)';
const PLATE_WIDTH = 560;
/** Gap between downloads, to stay under Commons' thumbnail rate limit. */
const THROTTLE_MS = 3000;
/**
 * The colour the engraved lines end up: pure red channel, no green or blue. Rods barely
 * respond to deep red, but any green or blue mixed in undoes that — see src/theme.ts.
 */
const INK = { r: 255, g: 0, b: 0 };

/** Contrast gain and offset applied before inversion; the offset crushes the paper texture. */
const GAIN = 1.25;
const OFFSET = -24;

/**
 * 8x8 ordered (Bayer) dither matrix. Finer than the 4x4 used for on-screen text because the
 * plates carry continuous tone that would band badly at 4x4.
 */
const BAYER8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

/**
 * Thresholds a greyscale buffer to pure on/off in place.
 *
 * On an additive display a partly-lit pixel still costs light, so continuous tone is paid for
 * across the whole image. Halftoning keeps the apparent shading — the eye integrates the dot
 * density — while lighting only the fraction of pixels the tone actually calls for.
 */
function halftone(data: Buffer, width: number, height: number): Buffer {
  for (let y = 0; y < height; y++) {
    const row = BAYER8[y & 7]!;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const threshold = ((row[x & 7]! + 0.5) / 64) * 255;
      data[i] = data[i]! > threshold ? 255 : 0;
    }
  }
  return data;
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Each request asks Commons to render a thumbnail, which is expensive enough that they rate
 * limit it. Space the requests out and back off when asked to; downloads are cached, so an
 * interrupted run resumes where it stopped.
 */
async function fetchOriginal(file: string, dest: string): Promise<Buffer> {
  if (await exists(dest)) {
    console.log(`  cached  ${file}`);
    return readFile(dest);
  }
  const url =
    `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=1200`;

  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt > 0) {
      const retryAfter = Math.min(60_000, 2000 * 2 ** attempt);
      console.log(`  wait    ${(retryAfter / 1000).toFixed(0)}s (attempt ${attempt + 1})`);
      await sleep(retryAfter);
    }
    console.log(`  fetch   ${file}`);
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      await writeFile(dest, buf);
      await sleep(THROTTLE_MS);
      return buf;
    }
    if (res.status !== 429 && res.status !== 503) {
      throw new Error(`download failed (${res.status} ${res.statusText}): ${file}`);
    }
  }
  throw new Error(`gave up after repeated rate limiting: ${file}`);
}

async function main(): Promise<void> {
  await mkdir(CACHE, { recursive: true });
  await mkdir(OUT, { recursive: true });

  console.log(`plates: ${UNIQUE_PLATES.length} cards`);
  /** Slugs that failed to download; their constellations fall back to wireframe art. */
  const failed = new Set<string>();

  for (const plate of UNIQUE_PLATES) {
    const ext = plate.file.toLowerCase().endsWith('.png') ? 'png' : 'jpg';
    try {
      const original = await fetchOriginal(plate.file, join(CACHE, `${plate.slug}.${ext}`));
      const outPath = join(OUT, `${plate.slug}.png`);
      // These are engravings on white paper. Shown as-is on an additive display the paper
      // would blaze at full brightness — ruining dark adaptation and burning power for the
      // part of the image carrying no information. Inverting turns the paper black (i.e.
      // transparent) and the ink bright, which is what the display wants; the red tint keeps
      // it in the app's palette. Baked in here so the runtime does no work.
      // Three passes on purpose. sharp applies operations in a fixed internal order rather
      // than call order, so inverting and colouring in one pipeline puts negate after the
      // channel scaling and yields cyan — the exact opposite of what is wanted. Splitting
      // makes the order explicit:
      //   1. flatten to greyscale, stretch the range, invert  -> ink bright, paper black
      //   2. ordered-dither to 1 bit                           -> every pixel fully on or off
      //   3. multiply a solid red field by that                -> red where the ink was
      const grey = await sharp(original)
        .resize({ width: PLATE_WIDTH, withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .grayscale()
        .normalise()
        .linear(GAIN, OFFSET)
        .negate()
        .raw()
        .toBuffer({ resolveWithObject: true });

      const { width, height } = grey.info;
      const mask = await sharp(halftone(grey.data, width, height), {
        raw: { width, height, channels: 1 },
      })
        .png()
        .toBuffer();

      const info = await sharp({
        create: { width, height, channels: 3, background: INK },
      })
        .composite([{ input: mask, blend: 'multiply' }])
        // PNG, not JPEG: lossy compression would blur the halftone dots back into continuous
        // greys, undoing both the look and the saving. Two colours palettise to a tiny file.
        .png({ palette: true, colours: 2, effort: 9 })
        .toFile(outPath);
      console.log(
        `  wrote   ${plate.slug}.png  ${info.width}x${info.height}  ` +
        `${(info.size / 1024).toFixed(0)} KiB`,
      );
    } catch (err) {
      // One dead title must not discard a long, rate-limited run. The wireframe fallback
      // covers the gap, and rerunning picks up only what is still missing.
      failed.add(plate.slug);
      console.warn(`  FAILED  ${plate.slug}: ${String(err)}`);
    }
  }

  const abbrs = Object.keys(CONSTELLATION_NAMES).sort();
  const missingLore = abbrs.filter((a) => !LORE[a]);
  if (missingLore.length > 0) {
    throw new Error(`no lore written for: ${missingLore.join(', ')}`);
  }

  const entries = abbrs.map((abbr) => {
    const plate = PLATE_FOR[abbr];
    return {
      abbr,
      plate: plate && !failed.has(plate.slug) ? `${plate.slug}.png` : null,
      lore: LORE[abbr]!,
    };
  });
  const withoutPlate = entries.filter((e) => e.plate === null);

  const loreOut = join(ROOT, 'public', 'lore.json');
  await writeFile(loreOut, JSON.stringify(entries));

  console.log('write:');
  console.log(`  ${loreOut}`);
  console.log(`  ${entries.length} constellations, ${entries.length - withoutPlate.length} with art`);
  console.log(
    `  wireframe fallback (${withoutPlate.length}): ` +
    withoutPlate.map((e) => e.abbr).join(', '),
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
