/**
 * The limiting-magnitude model decides which star names appear, so it is the difference
 * between a display that matches the sky and one that lists stars the wearer cannot see.
 */

import { describe, expect, it } from 'vitest';
import { julianDate, lstRad, DEG } from '@core/time.js';
import { moonPhase } from '@core/moon.js';

import {
  computeConditions, describeConditions, nelmOf, sunAltRad, SKY_QUALITIES,
  type SkyConditions, type SkyQuality,
} from '../src/visibility.js';
import { MAG_LIMIT } from '../src/config.js';

const SITE = { latRad: 37.77 * DEG, lonRad: -122.42 * DEG };

function at(ms: number): { jd: number; lst: number } {
  const jd = julianDate(new Date(ms));
  return { jd, lst: lstRad(jd, SITE.lonRad) };
}

/** Local midnight in California is 08:00 UTC. */
const MIDNIGHT = Date.UTC(2026, 0, 20, 8, 0, 0);
const NOON = Date.UTC(2026, 0, 20, 20, 0, 0);

function conditionsAt(
  ms: number,
  quality: SkyQuality = 'rural',
  cloud: number | null = null,
): SkyConditions {
  const { jd, lst } = at(ms);
  return computeConditions(jd, lst, SITE.latRad, SITE.lonRad, quality, cloud);
}

describe('sunAltRad', () => {
  it('is far below the horizon at local midnight and high at local noon', () => {
    const midnight = at(MIDNIGHT);
    const noon = at(NOON);
    expect(sunAltRad(midnight.jd, SITE.latRad, midnight.lst) / DEG).toBeLessThan(-25);

    const noonAlt = sunAltRad(noon.jd, SITE.latRad, noon.lst) / DEG;
    // Winter solstice-ish sun at 37.8N culminates near 30 degrees.
    expect(noonAlt).toBeGreaterThan(25);
    expect(noonAlt).toBeLessThan(38);
  });
});

describe('computeConditions', () => {
  it('never promises more than the catalog holds', () => {
    for (const q of SKY_QUALITIES) {
      const c = conditionsAt(MIDNIGHT, q.id);
      expect(c.limitingMag).toBeLessThanOrEqual(MAG_LIMIT);
    }
  });

  it('shows fewer stars in the city than at a dark site', () => {
    const city = conditionsAt(MIDNIGHT, 'city');
    const dark = conditionsAt(MIDNIGHT, 'dark');
    expect(city.limitingMag).toBeLessThan(dark.limitingMag);
    expect(city.limitingMag).toBeLessThanOrEqual(nelmOf('city'));
  });

  it('hides essentially everything in daylight', () => {
    const day = conditionsAt(NOON, 'dark');
    expect(day.sunAltRad).toBeGreaterThan(0);
    expect(day.limitingMag).toBeLessThan(0);
  });

  it('penalises cloud cover and flags overcast', () => {
    const clear = conditionsAt(MIDNIGHT, 'rural', 0);
    const half = conditionsAt(MIDNIGHT, 'rural', 0.5);
    const socked = conditionsAt(MIDNIGHT, 'rural', 1);

    expect(half.limitingMag).toBeLessThan(clear.limitingMag);
    expect(socked.limitingMag).toBeLessThan(half.limitingMag);
    expect(clear.overcast).toBe(false);
    expect(half.overcast).toBe(false);
    expect(socked.overcast).toBe(true);

    // Unknown weather must not penalise anything.
    expect(conditionsAt(MIDNIGHT, 'rural', null).limitingMag).toBe(clear.limitingMag);
  });

  it('washes out faint stars when a bright moon is up', () => {
    // Near new moon the Moon sits near the Sun, so it is never up at local midnight — the
    // meaningful comparison is a full moon overhead against a night with no moon at all.
    let bright = -1;
    let moonless = -1;
    for (let d = 0; d < 60 && (bright < 0 || moonless < 0); d++) {
      const ms = MIDNIGHT + d * 86_400_000;
      const c = conditionsAt(ms);
      if (c.moonAltRad > 0 && c.moonIlluminated > 0.97 && bright < 0) bright = ms;
      if (c.moonAltRad < -10 * DEG && moonless < 0) moonless = ms;
    }
    expect(bright, 'found a full-moon night').toBeGreaterThan(0);
    expect(moonless, 'found a moonless night').toBeGreaterThan(0);

    const full = conditionsAt(bright);
    const dark = conditionsAt(moonless);
    expect(full.limitingMag).toBeLessThan(dark.limitingMag - 1);
    expect(moonPhase(at(bright).jd).illuminated).toBeGreaterThan(0.97);

    // A moon below the horizon contributes nothing at all: a clear rural night is capped
    // only by how deep the catalog goes.
    expect(dark.limitingMag).toBe(Math.min(nelmOf('rural'), MAG_LIMIT));
  });

  it('reports the inputs it used, so the UI can explain itself', () => {
    const c = conditionsAt(MIDNIGHT, 'rural', 0.25);
    expect(c.cloudFrac).toBe(0.25);
    expect(Number.isFinite(c.moonAltRad)).toBe(true);
    expect(c.moonIlluminated).toBeGreaterThanOrEqual(0);
    expect(c.moonIlluminated).toBeLessThanOrEqual(1);
  });
});

describe('cloud cover', () => {
  it('barely penalises scattered cloud but shuts the sky at overcast', () => {
    const clear = conditionsAt(MIDNIGHT, 'rural', 0);
    const scattered = conditionsAt(MIDNIGHT, 'rural', 0.25);
    const broken = conditionsAt(MIDNIGHT, 'rural', 0.6);
    const solid = conditionsAt(MIDNIGHT, 'rural', 1);

    // You see between the gaps: a quarter cloud should cost almost nothing.
    expect(clear.limitingMag - scattered.limitingMag).toBeLessThan(0.3);
    // Broken cloud takes a real bite.
    expect(clear.limitingMag - broken.limitingMag).toBeGreaterThan(0.7);
    // Solid overcast must leave nothing nameable — the flat penalty this replaced still
    // reported magnitude 4.3 here, naming dozens of stars that were not visible.
    expect(solid.limitingMag).toBeLessThan(0);
    expect(solid.starsVisible).toBe(0);
    expect(solid.overcast).toBe(true);
  });

  it('describes the night in a line a person can act on', () => {
    expect(describeConditions(conditionsAt(NOON, 'rural', 0))).toMatch(/daylight/);
    expect(describeConditions(conditionsAt(MIDNIGHT, 'rural', 1))).toMatch(/overcast/);

    const clear = describeConditions(conditionsAt(MIDNIGHT, 'rural', 0));
    expect(clear).toMatch(/clear/);
    expect(clear).toMatch(/mag \d/);
    expect(clear).toMatch(/stars/);

    expect(describeConditions(conditionsAt(MIDNIGHT, 'rural', 0.5))).toMatch(/50% cloud/);
    expect(describeConditions(conditionsAt(MIDNIGHT, 'rural', null))).toMatch(/cloud unknown/);
  });

  it('counts fewer stars as the sky degrades', () => {
    const dark = conditionsAt(MIDNIGHT, 'dark', 0);
    const city = conditionsAt(MIDNIGHT, 'city', 0);
    expect(dark.starsVisible).toBeGreaterThan(city.starsVisible);
    expect(city.starsVisible).toBeGreaterThan(0);
  });
});
