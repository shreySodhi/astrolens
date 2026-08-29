import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { decodeCatalog3, encodeCatalog3, type CatalogSource } from '../src/catalog3.js';
import { CONSTELLATION_NAMES } from '../tools/data/constellation-names.js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

function sample(): CatalogSource {
  return {
    x: new Float32Array([1, 0]),
    y: new Float32Array([0, 1]),
    z: new Float32Array([0, 0]),
    mag: new Float32Array([-1.46, 2.5]),
    vx: new Float32Array([1, 0, 0]),
    vy: new Float32Array([0, 1, 0]),
    vz: new Float32Array([0, 0, 1]),
    segA: new Uint16Array([0, 1]),
    segB: new Uint16Array([1, 2]),
    constellations: [
      {
        abbr: 'Ori', name: 'Orion', genitive: 'Orionis',
        segStart: 0, segCount: 2, centroid: [0, 0, 1],
      },
    ],
    names: [{ star: 0, name: 'Sirius' }],
  };
}

describe('catalog v3 codec', () => {
  it('round-trips arrays and metadata', () => {
    const src = sample();
    const out = decodeCatalog3(encodeCatalog3(src));

    expect(out.starCount).toBe(2);
    expect(out.vertexCount).toBe(3);
    expect(out.segmentCount).toBe(2);
    // Magnitudes are stored as f32, so compare with tolerance.
    expect(out.mag[0]!).toBeCloseTo(-1.46, 5);
    expect(out.mag[1]!).toBeCloseTo(2.5, 5);
    expect([...out.segB]).toEqual([1, 2]);
    expect(out.constellations[0]!.name).toBe('Orion');
    expect(out.names[0]!.name).toBe('Sirius');
  });

  it('rejects a truncated buffer', () => {
    const buf = encodeCatalog3(sample());
    expect(() => decodeCatalog3(buf.slice(0, buf.byteLength - 4))).toThrow(/length/);
  });

  it('rejects foreign data', () => {
    expect(() => decodeCatalog3(new ArrayBuffer(64))).toThrow(/magic/);
  });
});

describe('generated sky-v3.bin', () => {
  it('carries all 88 constellations with in-bounds segment ranges', async () => {
    const bytes = await readFile(join(PUBLIC, 'sky-v3.bin'));
    const cat = decodeCatalog3(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );

    expect(cat.constellations).toHaveLength(88);
    expect(Object.keys(CONSTELLATION_NAMES)).toHaveLength(88);

    for (const c of cat.constellations) {
      expect(CONSTELLATION_NAMES[c.abbr], `${c.abbr} named`).toBeDefined();
      expect(c.segCount).toBeGreaterThan(0);
      expect(c.segStart + c.segCount).toBeLessThanOrEqual(cat.segmentCount);
      expect(Math.hypot(...c.centroid)).toBeCloseTo(1, 6);
    }

    // Ranges must tile the segment array without gaps or overlap.
    const ordered = [...cat.constellations].sort((a, b) => a.segStart - b.segStart);
    let cursor = 0;
    for (const c of ordered) {
      expect(c.segStart).toBe(cursor);
      cursor += c.segCount;
    }
    expect(cursor).toBe(cat.segmentCount);
  });

  it('holds unit vectors sorted brightest-first, with Sirius named at index 0', async () => {
    const bytes = await readFile(join(PUBLIC, 'sky-v3.bin'));
    const cat = decodeCatalog3(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );

    expect(cat.starCount).toBeGreaterThan(2500);
    expect(cat.mag[0]).toBeCloseTo(-1.46, 1);
    for (let i = 1; i < cat.starCount; i++) {
      expect(cat.mag[i]!).toBeGreaterThanOrEqual(cat.mag[i - 1]!);
    }
    for (const i of [0, 100, cat.starCount - 1]) {
      expect(Math.hypot(cat.x[i]!, cat.y[i]!, cat.z[i]!)).toBeCloseTo(1, 5);
    }

    const byName = new Map(cat.names.map((n) => [n.name, n.star]));
    expect(byName.get('Sirius')).toBe(0);
    for (const n of ['Vega', 'Betelgeuse', 'Rigel', 'Polaris', 'Aldebaran']) {
      expect(byName.has(n), `${n} present`).toBe(true);
    }
  });
});
