/**
 * Frame conventions for the device-orientation adapter. These pin the mapping from W3C
 * alpha/beta/gamma to the engine's ENU view basis — if the on-glasses sensor frame turns out
 * to differ, this is the file that documents what "correct" meant.
 */

import { describe, expect, it } from 'vitest';
import { mat3 } from '@core/mat3.js';
import { enuToView } from '@core/frames.js';
import { anglesToView, OrientationSource } from '../src/orientation.js';

const RAD = 180 / Math.PI;

/** Boresight (row 2) as azimuth/altitude in degrees. */
function pointing(alpha: number, beta: number, gamma: number): { az: number; alt: number } {
  const m = anglesToView(alpha, beta, gamma, mat3());
  const east = m[6]!, north = m[7]!, up = m[8]!;
  let az = Math.atan2(east, north) * RAD;
  if (az < 0) az += 360;
  return { az, alt: Math.asin(Math.max(-1, Math.min(1, up))) * RAD };
}

describe('anglesToView', () => {
  it('held upright facing north looks north along the horizon', () => {
    const m = anglesToView(0, 90, 0, mat3());
    // Rows: right = East, up = Up, boresight = North. (+0 normalises signed zeros.)
    expect([...m].map((v) => Math.round(v) + 0)).toEqual([1, 0, 0, 0, 0, 1, 0, 1, 0]);

    const { az, alt } = pointing(0, 90, 0);
    expect(az).toBeCloseTo(0, 6);
    expect(alt).toBeCloseTo(0, 6);
  });

  it('treats alpha as counter-clockwise from north', () => {
    // Alpha rotates the device counter-clockwise seen from above, so +90 faces west.
    expect(pointing(90, 90, 0).az).toBeCloseTo(270, 6);
    expect(pointing(180, 90, 0).az).toBeCloseTo(180, 6);
    expect(pointing(270, 90, 0).az).toBeCloseTo(90, 6);
  });

  it('maps beta to pitch: flat screen-up looks straight down, tipped back looks up', () => {
    expect(pointing(0, 0, 0).alt).toBeCloseTo(-90, 6);
    expect(pointing(0, 180, 0).alt).toBeCloseTo(90, 6);
    expect(pointing(0, 45, 0).alt).toBeCloseTo(-45, 6);
  });

  it('keeps the basis orthonormal under roll', () => {
    const m = anglesToView(37, 62, 23, mat3());
    const row = (i: number): number[] => [m[i * 3]!, m[i * 3 + 1]!, m[i * 3 + 2]!];
    const dot = (a: number[], b: number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

    for (let i = 0; i < 3; i++) expect(dot(row(i), row(i))).toBeCloseTo(1, 12);
    expect(dot(row(0), row(1))).toBeCloseTo(0, 12);
    expect(dot(row(0), row(2))).toBeCloseTo(0, 12);
    expect(dot(row(1), row(2))).toBeCloseTo(0, 12);

    // The engine's view basis looks along +z with y up, so (right, up, boresight) is
    // left-handed — same convention as enuToView. right x up = -boresight.
    const [r, u, f] = [row(0), row(1), row(2)];
    const cross = [
      r[1]! * u[2]! - r[2]! * u[1]!,
      r[2]! * u[0]! - r[0]! * u[2]!,
      r[0]! * u[1]! - r[1]! * u[0]!,
    ];
    expect(dot(cross, f)).toBeCloseTo(-1, 12);
  });

  it('agrees with enuToView, so mock and sensor paths share one convention', () => {
    // Looking north along the horizon, no roll.
    const sensor = anglesToView(0, 90, 0, mat3());
    const mock = enuToView(mat3(), 0, 0, 0);
    for (let i = 0; i < 9; i++) expect(sensor[i]!).toBeCloseTo(mock[i]!, 12);

    // Looking west, 30 degrees up. Pitch is beta - 90, so beta = 120.
    const sensorW = anglesToView(90, 120, 0, mat3());
    const mockW = enuToView(mat3(), 270 * (Math.PI / 180), 30 * (Math.PI / 180), 0);
    for (let i = 0; i < 9; i++) expect(sensorW[i]!).toBeCloseTo(mockW[i]!, 12);
  });

  it('smooths without distorting the orientation', () => {
    // The view basis is left-handed, so it is not a proper rotation and cannot go through a
    // quaternion as-is. If the filter ever does that again, the settled matrix will not match
    // the matrix it was aiming at — which is exactly what this asserts.
    const src = new OrientationSource();
    const azDeg = 162.3;
    const altDeg = 58.1;
    src.pan(azDeg * (Math.PI / 180), (altDeg - 25) * (Math.PI / 180));

    for (let i = 0; i < 200; i++) src.update(16);

    const want = enuToView(mat3(), azDeg * (Math.PI / 180), altDeg * (Math.PI / 180), 0);
    for (let i = 0; i < 9; i++) expect(src.view[i]!).toBeCloseTo(want[i]!, 9);

    // And the pointing the HUD would report must be the pointing that was requested.
    let az = Math.atan2(src.view[6]!, src.view[7]!) * RAD;
    if (az < 0) az += 360;
    expect(az).toBeCloseTo(azDeg, 6);
    expect(Math.asin(src.view[8]!) * RAD).toBeCloseTo(altDeg, 6);
  });

  it('is gimbal-degenerate in gamma when the head is level — expect it on hardware', () => {
    // At beta = 90 the device y-axis is vertical, so gamma and alpha both yaw. The matrix is
    // still correct for whatever triple the runtime reports; only the angles are ambiguous.
    const viaGamma = anglesToView(0, 90, 30, mat3());
    const viaAlpha = anglesToView(30, 90, 0, mat3());
    for (let i = 0; i < 9; i++) expect(viaGamma[i]!).toBeCloseTo(viaAlpha[i]!, 12);

    expect(pointing(0, 90, 30).az).toBeCloseTo(330, 6);
  });
});
