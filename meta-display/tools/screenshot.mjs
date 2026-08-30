/**
 * Drives the running app in a real browser and captures the screens.
 *
 * This exists because the display is the product: geometry unit tests pass happily while the
 * thing on the glass is wrong. It caught exactly that — the smoothing filter was pushing a
 * left-handed view basis through a quaternion, which unit tests did not notice but a
 * screenshot did, because Lepus was drawn where Orion should have been.
 *
 * The clock and location are frozen and orientation is injected, so runs are reproducible.
 *
 *   node tools/screenshot.mjs                    # Orion over San Francisco
 *   TARGET=Cru LAT=-33.9 LON=151.2 node tools/screenshot.mjs
 *
 * Requires a dev server (npm run dev) and a local Chrome.
 */

import { chromium } from 'playwright-core';
import { readFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const URL_BASE = process.env.URL_BASE || 'http://localhost:5173';
const OUT = process.env.OUT_DIR || join(ROOT, 'shots');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const TARGET = process.env.TARGET || 'Ori';

const SITE = {
  lat: Number(process.env.LAT ?? 37.77),
  lon: Number(process.env.LON ?? -122.42),
};
// Default: 2026-01-26 21:00 local California — Orion high in the south, and a half Moon
// well up in the west so the calibration screen exercises its main path rather than the
// "Moon is not available" fallback.
const WHEN = Number(process.env.WHEN ?? Date.UTC(2026, 0, 26, 5, 0, 0));
const DEG = Math.PI / 180;

// --- where is the target right now? (same formulas the engine uses) ---
const jdOf = (ms) => ms / 86400000 + 2440587.5;

function gmst(jd) {
  const d = jd - 2451545.0;
  const t = d / 36525;
  const deg = 280.46061837 + 360.98564736629 * d + 0.000387933 * t * t - t ** 3 / 38710000;
  return (((deg * DEG) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
}

function altAz(ra, dec, lst, lat) {
  const H = lst - ra;
  const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(H);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const east = -Math.cos(dec) * Math.sin(H);
  const north = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(H);
  let az = Math.atan2(east, north);
  if (az < 0) az += 2 * Math.PI;
  return { alt, az };
}

// Read the constellation centroid straight out of the generated catalog.
const bytes = await readFile(join(ROOT, 'public', 'sky-v3.bin'));
const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const dv = new DataView(ab);
const [n, v, s, jsonBytes] = [8, 12, 16, 20].map((o) => dv.getUint32(o, true));
const meta = JSON.parse(
  new TextDecoder().decode(new Uint8Array(ab, 32 + n * 16 + v * 12 + s * 4, jsonBytes)),
);

const con = meta.constellations.find((c) => c.abbr === TARGET);
if (!con) throw new Error(`unknown constellation ${TARGET}`);

const jd = jdOf(WHEN);
const lst = (gmst(jd) + SITE.lon * DEG + 2 * Math.PI) % (2 * Math.PI);
const [cx, cy, cz] = con.centroid;
const { alt, az } = altAz(Math.atan2(cy, cx), Math.asin(cz), lst, SITE.lat * DEG);
if (alt < 0) {
  console.warn(`WARNING: ${con.name} is ${(-alt / DEG).toFixed(0)} deg below the horizon here.`);
}

// Invert the adapter: azimuth is -alpha, altitude is beta - 90.
const alphaDeg = (((360 - az / DEG) % 360) + 360) % 360;
const betaDeg = alt / DEG + 90;
console.log(
  `${con.name}: az ${(az / DEG).toFixed(1)} alt ${(alt / DEG).toFixed(1)} ` +
  `-> alpha ${alphaDeg.toFixed(1)} beta ${betaDeg.toFixed(1)}`,
);

await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME });
const ctx = await browser.newContext({
  viewport: { width: 600, height: 600 },
  deviceScaleFactor: 2,
  permissions: ['geolocation'],
  geolocation: { latitude: SITE.lat, longitude: SITE.lon },
});

await ctx.addInitScript(`
  (() => {
    const FIXED = ${WHEN};
    const R = Date;
    class D extends R {
      constructor(...a) { if (a.length === 0) super(FIXED); else super(...a); }
      static now() { return FIXED; }
    }
    window.Date = D;
    // Keep the weather call out of a reproducible run; report a clear sky.
    const realFetch = window.fetch;
    window.fetch = (u, o) => String(u).includes('open-meteo')
      ? Promise.resolve(new Response(JSON.stringify({ current: { cloud_cover: 0 } }),
          { headers: { 'Content-Type': 'application/json' } }))
      : realFetch(u, o);
  })();
`);

const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));

const aim = (a, b) =>
  page.evaluate(([alpha, beta]) => {
    for (let i = 0; i < 40; i++) {
      window.dispatchEvent(
        new DeviceOrientationEvent('deviceorientation', {
          alpha, beta, gamma: 0, absolute: true,
        }),
      );
    }
  }, [a, b]);

await page.goto(URL_BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.screenshot({ path: join(OUT, '1-welcome.png') });
console.log('shot: welcome');

// Welcome -> Moon calibration.
await page.keyboard.press('Enter');
await page.waitForTimeout(400);
await aim(alphaDeg, betaDeg);
await page.waitForTimeout(700);
await page.screenshot({ path: join(OUT, '2-calibrate.png') });
console.log('shot: calibrate');

// Accept the calibration (or skip it if the Moon is not up) and land in the sky.
await page.keyboard.press('Enter');
await page.waitForTimeout(300);
await aim(alphaDeg, betaDeg);
await page.waitForTimeout(900);

// Optionally step brightness up (arrows are the brightness control once the sensor is live).
const bright = Number(process.env.BRIGHT ?? 0);
for (let i = 0; i < bright; i++) {
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(120);
}
if (bright > 0) await page.waitForTimeout(300);

await page.screenshot({ path: join(OUT, `3-sky-${TARGET}.png`) });
console.log(`shot: sky (${con.name})${bright ? ` brightness +${bright}` : ''}`);

await page.keyboard.press('Enter');
await page.waitForTimeout(1500);
await page.screenshot({ path: join(OUT, `4-lore-${TARGET}.png`) });
console.log('shot: lore');

await page.keyboard.press('ArrowDown');
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(400);
await page.screenshot({ path: join(OUT, `5-lore-scrolled-${TARGET}.png`) });
console.log('shot: lore scrolled');

await browser.close();
console.log('done ->', OUT);
