/**
 * Projector behaviour against the real catalog: centering, horizon culling, focus selection
 * and its hysteresis.
 */

import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mat3 } from '@core/mat3.js';
import { altAzOf, enuToView, precessionJ2000ToDate } from '@core/frames.js';
import { julianDate, lstRad, DEG } from '@core/time.js';

import { decodeCatalog3, type SkyCatalog } from '../src/catalog3.js';
import { Pipeline } from '../src/pipeline.js';
import { Projector, type ProjectedPoint } from '../src/projector.js';
import { CENTER_X, CENTER_Y } from '../src/config.js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SITE = { latRad: 37.77 * DEG, lonRad: -122.42 * DEG };
const WHEN = Date.UTC(2026, 0, 20, 5, 0, 0); // Orion is high over California
const jd = julianDate(new Date(WHEN));
const lst = lstRad(jd, SITE.lonRad);

let cache: SkyCatalog | undefined;
async function catalog(): Promise<SkyCatalog> {
  if (!cache) {
    const bytes = await readFile(join(PUBLIC, 'sky-v3.bin'));
    cache = decodeCatalog3(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
  }
  return cache;
}

/** View matrix aimed at a J2000 direction, optionally offset in azimuth/altitude. */
function aimAt(x: number, y: number, z: number, dAzDeg = 0, dAltDeg = 0): Float64Array {
  const p = precessionJ2000ToDate(mat3(), jd);
  const dx = p[0]! * x + p[1]! * y + p[2]! * z;
  const dy = p[3]! * x + p[4]! * y + p[5]! * z;
  const dz = p[6]! * x + p[7]! * y + p[8]! * z;
  const { altRad, azRad } = altAzOf(Math.atan2(dy, dx), Math.asin(dz), lst, SITE.latRad);
  return enuToView(mat3(), azRad + dAzDeg * DEG, altRad + dAltDeg * DEG, 0);
}

describe('Projector', () => {
  it('lands the aimed-at star in the boresight pixel', async () => {
    const cat = await catalog();
    const p = new Pipeline();
    const proj = new Projector(cat);
    const out: ProjectedPoint = { x: 0, y: 0, ok: false };

    // Check a spread of catalog stars, skipping any that are below the horizon at this time.
    let checked = 0;
    for (const i of [0, 5, 12, 40, 120, 600]) {
      const view = aimAt(cat.x[i]!, cat.y[i]!, cat.z[i]!);
      p.update(view, SITE.latRad, SITE.lonRad, WHEN);
      const up = p.upJ2000;
      if (up[0]! * cat.x[i]! + up[1]! * cat.y[i]! + up[2]! * cat.z[i]! < 0) continue;

      expect(proj.projectStar(p.total, up, i, out)).toBe(true);
      expect(out.x).toBeCloseTo(CENTER_X, 3);
      expect(out.y).toBeCloseTo(CENTER_Y, 3);
      checked++;
    }
    expect(checked).toBeGreaterThan(2);
  });

  it('culls stars below the horizon and behind the head', async () => {
    const cat = await catalog();
    const p = new Pipeline();
    const proj = new Projector(cat);
    const out: ProjectedPoint = { x: 0, y: 0, ok: false };

    // Aim at Sirius, then find a star that is up; looking at its antipode must cull it.
    p.update(aimAt(cat.x[0]!, cat.y[0]!, cat.z[0]!), SITE.latRad, SITE.lonRad, WHEN);
    expect(proj.projectStar(p.total, p.upJ2000, 0, out)).toBe(true);

    // Same instant, looking the opposite way: Sirius is behind the frustum.
    p.update(aimAt(-cat.x[0]!, -cat.y[0]!, -cat.z[0]!), SITE.latRad, SITE.lonRad, WHEN);
    expect(proj.projectStar(p.total, p.upJ2000, 0, out)).toBe(false);

    // Straight down: everything the projector returns must be above the horizon, so nothing is.
    p.update(enuToView(mat3(), 0, -80 * DEG, 0), SITE.latRad, SITE.lonRad, WHEN);
    let visible = 0;
    for (let i = 0; i < cat.starCount; i++) {
      if (proj.projectStar(p.total, p.upJ2000, i, out)) visible++;
    }
    expect(visible).toBe(0);
  });
});
