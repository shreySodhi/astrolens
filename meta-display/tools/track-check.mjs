/**
 * Does the sky actually follow the IMU?
 *
 * The screenshot harness only ever injects a static pose, which proves "given orientation X,
 * draw X" — not that the view tracks while X changes. This sweeps the head through a turn at
 * a realistic rate and samples where the sky ends up, so lag and tracking are measurable
 * rather than assumed.
 *
 * Reads the pointing back out of the app itself (window.__astroPointing, published each frame
 * by the sky renderer) instead of squinting at pixels.
 *
 *   node tools/track-check.mjs
 */

import { chromium } from 'playwright-core';

const URL_BASE = process.env.URL_BASE || 'http://localhost:5173';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const WHEN = Date.UTC(2026, 0, 20, 5, 0, 0);
const SITE = { lat: 37.77, lon: -122.42 };

const browser = await chromium.launch({ executablePath: CHROME });
const ctx = await browser.newContext({
  viewport: { width: 600, height: 600 },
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
    const realFetch = window.fetch;
    window.fetch = (u, o) => String(u).includes('open-meteo')
      ? Promise.resolve(new Response(JSON.stringify({ current: { cloud_cover: 0 } }),
          { headers: { 'Content-Type': 'application/json' } }))
      : realFetch(u, o);
  })();
`);

const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
await page.goto(URL_BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.keyboard.press('Enter');
await page.waitForTimeout(400);

const aim = (alpha, beta) =>
  page.evaluate(([a, b]) => {
    window.dispatchEvent(
      new DeviceOrientationEvent('deviceorientation', {
        alpha: a, beta: b, gamma: 0, absolute: true,
      }),
    );
  }, [alpha, beta]);

const pointing = () => page.evaluate(() => window.__astroPointing ?? null);

// Settle at a starting pose: looking due south, 40 degrees up.
const BETA = 130; // altitude 40
for (let i = 0; i < 20; i++) await aim(180, BETA);
await page.waitForTimeout(600);

const start = await pointing();
if (!start) {
  console.error('FAIL: app did not publish window.__astroPointing');
  await browser.close();
  process.exit(1);
}
console.log(`start:  az ${start.az.toFixed(1)}  alt ${start.alt.toFixed(1)}`);

// Sweep the head 60 degrees over one second, the pace of a deliberate look-across.
// alpha decreases as azimuth increases (azimuth = -alpha).
const STEPS = 60;
const SWEEP_DEG = 60;
const samples = [];
for (let i = 1; i <= STEPS; i++) {
  const azWanted = 180 + (SWEEP_DEG * i) / STEPS;
  await aim((360 - azWanted) % 360, BETA);
  await page.waitForTimeout(1000 / STEPS);
  const p = await pointing();
  if (p) samples.push({ wanted: azWanted, got: p.az });
}

const mid = samples[Math.floor(samples.length / 2)];
console.log(`mid-turn: wanted az ${mid.wanted.toFixed(1)}  showing ${mid.got.toFixed(1)}` +
  `  (lag ${(mid.wanted - mid.got).toFixed(1)} deg)`);

// Let the filter settle after the motion stops.
await page.waitForTimeout(700);
const settled = await pointing();
const target = 180 + SWEEP_DEG;
console.log(`settled: wanted az ${target.toFixed(1)}  showing ${settled.az.toFixed(1)}` +
  `  (error ${(target - settled.az).toFixed(2)} deg)`);

// Also confirm pitch tracks, not just yaw.
for (let i = 0; i < 30; i++) await aim((360 - target) % 360, 100); // altitude 10
await page.waitForTimeout(700);
const pitched = await pointing();
console.log(`pitch:   wanted alt 10.0  showing ${pitched.alt.toFixed(2)}`);

const moved = Math.abs(settled.az - start.az) > 50;
const tracked = Math.abs(target - settled.az) < 0.5;
const pitchOk = Math.abs(pitched.alt - 10) < 0.5;
const lag = mid.wanted - mid.got;
const lagOk = lag > 0.2 && lag < 12; // smoothing must be present but not sluggish

console.log('');
console.log(`view moved with the sensor:      ${moved ? 'YES' : 'NO'}`);
console.log(`settles on the commanded aim:    ${tracked ? 'YES' : 'NO'}`);
console.log(`pitch tracks too:                ${pitchOk ? 'YES' : 'NO'}`);
console.log(`smoothing lag sane during turn:  ${lagOk ? 'YES' : 'NO'} (${lag.toFixed(1)} deg)`);

await browser.close();
process.exit(moved && tracked && pitchOk && lagOk ? 0 : 1);
