/**
 * Builds public/sky-v3.bin: stars + per-constellation wireframes + names.
 *
 * Sources (all J2000):
 *   - Yale Bright Star Catalogue (BSC5): star positions + visual magnitudes.
 *   - d3-celestial constellations.lines.json: IAU wireframes, 88 features keyed by IAU abbr
 *     (Serpens appears as two adjacent features with the same id and is merged here).
 *   - IAU-CSN (WGSN): official proper names, matched to BSC5 stars by position — no
 *     HD/HR cross-walk needed, and a position match cannot drift with catalogue editions.
 *
 * Downloads are cached: the old project's vendor/ is reused read-only when present;
 * anything missing is fetched into meta-display/vendor/ (gitignored).
 *
 *   npm run build:catalog
 */

import { createWriteStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

import { MAG_LIMIT } from '../src/config.js';
import {
  encodeCatalog3,
  type ConstellationInfo,
  type NamedStar,
} from '../src/catalog3.js';
import { CONSTELLATION_NAMES } from './data/constellation-names.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const OLD_VENDOR = join(ROOT, '..', 'vendor');
const VENDOR = join(ROOT, 'vendor');
const PUBLIC = join(ROOT, 'public');

const BSC5_URL = 'http://tdc-www.harvard.edu/catalogs/bsc5.dat.gz';
const LINES_URL =
  'https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/constellations.lines.json';
const CSN_URL = 'https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt';

const DEG = Math.PI / 180;

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/** Returns a local path for `name`, preferring the old repo's cache, downloading if absent. */
async function sourceFile(name: string, url: string, gunzip = false): Promise<string> {
  const shared = join(OLD_VENDOR, name);
  if (await exists(shared)) {
    console.log(`  cached  ${shared}`);
    return shared;
  }
  const own = join(VENDOR, name);
  if (await exists(own)) {
    console.log(`  cached  ${own}`);
    return own;
  }
  console.log(`  fetch   ${url}`);
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error(`download failed (${res.status} ${res.statusText}): ${url}`);
  }
  const body = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]);
  const out = createWriteStream(own);
  await (gunzip ? pipeline(body, createGunzip(), out) : pipeline(body, out));
  return own;
}

interface Star {
  ra: number; // radians
  dec: number; // radians
  mag: number;
}

/**
 * BSC5 fixed-width parse — same column offsets and blank-field guard as the Even build
 * (Number("   ") is 0, not NaN, so blank positions must be rejected explicitly).
 */
function parseBsc5(text: string): Star[] {
  const stars: Star[] = [];
  let skipped = 0;

  const field = (line: string, from: number, to: number): number => {
    const raw = line.slice(from, to).trim();
    return raw.length === 0 ? Number.NaN : Number(raw);
  };

  for (const line of text.split('\n')) {
    if (line.length < 107) {
      if (line.trim().length > 0) skipped++;
      continue;
    }
    const raH = field(line, 75, 77);
    const raM = field(line, 77, 79);
    const raS = field(line, 79, 83);
    const sign = line[83] === '-' ? -1 : 1;
    const deD = field(line, 84, 86);
    const deM = field(line, 86, 88);
    const deS = field(line, 88, 90);
    const mag = field(line, 102, 107);

    if (
      !Number.isFinite(raH) || !Number.isFinite(raM) || !Number.isFinite(raS) ||
      !Number.isFinite(deD) || !Number.isFinite(deM) || !Number.isFinite(deS) ||
      !Number.isFinite(mag)
    ) {
      skipped++;
      continue;
    }
    if (mag > MAG_LIMIT) continue;

    stars.push({
      ra: (raH + raM / 60 + raS / 3600) * 15 * DEG,
      dec: sign * (deD + deM / 60 + deS / 3600) * DEG,
      mag,
    });
  }

  if (skipped > 100) {
    throw new Error(`parsed BSC5 but skipped ${skipped} rows — column offsets are probably wrong`);
  }
  console.log(`  parsed  ${stars.length} stars at mag <= ${MAG_LIMIT} (${skipped} rows skipped)`);
  return stars;
}

interface LineGeoJson {
  features: Array<{
    id: string;
    geometry: { type: string; coordinates: number[][][] };
  }>;
}

interface Lines {
  vx: number[];
  vy: number[];
  vz: number[];
  segA: number[];
  segB: number[];
  constellations: ConstellationInfo[];
}

/**
 * Emits each constellation's segments contiguously, deduplicating vertices per constellation
 * so every range is self-contained. Consecutive features sharing an id (Serpens Caput/Cauda)
 * are merged into one entry.
 */
function parseLines(json: LineGeoJson): Lines {
  const vx: number[] = [];
  const vy: number[] = [];
  const vz: number[] = [];
  const segA: number[] = [];
  const segB: number[] = [];
  const constellations: ConstellationInfo[] = [];

  // Group features by abbr, preserving first-seen order.
  const groups = new Map<string, LineGeoJson['features']>();
  for (const feature of json.features) {
    const list = groups.get(feature.id);
    if (list) list.push(feature);
    else groups.set(feature.id, [feature]);
  }

  for (const [abbr, features] of groups) {
    const names = CONSTELLATION_NAMES[abbr];
    if (!names) throw new Error(`geometry has unknown constellation id "${abbr}"`);

    const segStart = segA.length;
    const seen = new Map<string, number>();
    let cx = 0, cy = 0, cz = 0, cn = 0;

    const vertexId = (lonDeg: number, latDeg: number): number => {
      const key = `${lonDeg.toFixed(4)},${latDeg.toFixed(4)}`;
      const hit = seen.get(key);
      if (hit !== undefined) return hit;

      const ra = (lonDeg < 0 ? lonDeg + 360 : lonDeg) * DEG;
      const dec = latDeg * DEG;
      const cd = Math.cos(dec);
      const id = vx.length;
      const x = cd * Math.cos(ra);
      const y = cd * Math.sin(ra);
      const z = Math.sin(dec);
      vx.push(x);
      vy.push(y);
      vz.push(z);
      cx += x; cy += y; cz += z; cn++;
      seen.set(key, id);
      return id;
    };

    for (const feature of features) {
      for (const polyline of feature.geometry.coordinates) {
        for (let i = 1; i < polyline.length; i++) {
          const p = polyline[i - 1];
          const q = polyline[i];
          if (!p || !q || p.length < 2 || q.length < 2) continue;
          const a = vertexId(p[0]!, p[1]!);
          const b = vertexId(q[0]!, q[1]!);
          if (a !== b) {
            segA.push(a);
            segB.push(b);
          }
        }
      }
    }

    const norm = Math.hypot(cx, cy, cz);
    if (cn === 0 || norm < 1e-9) throw new Error(`constellation ${abbr} has no usable vertices`);
    constellations.push({
      abbr,
      name: names.name,
      genitive: names.genitive,
      segStart,
      segCount: segA.length - segStart,
      centroid: [cx / norm, cy / norm, cz / norm],
    });
  }

  console.log(
    `  parsed  ${segA.length} segments over ${vx.length} vertices ` +
    `(${constellations.length} constellations from ${json.features.length} features)`,
  );
  return { vx, vy, vz, segA, segB, constellations };
}

interface CsnEntry {
  name: string;
  x: number;
  y: number;
  z: number;
}

/**
 * IAU-CSN: name is an 18-char fixed field; RA/Dec (degrees, ICRS) sit immediately before the
 * approval date, which is the only YYYY-MM-DD token — so the numerics are parsed relative to
 * it and survive column drift between editions.
 */
function parseCsn(text: string): CsnEntry[] {
  const entries: CsnEntry[] = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('#') || line.trim().length === 0) continue;

    const tokens = line.trim().split(/\s+/);
    let dateIdx = -1;
    for (let i = tokens.length - 1; i >= 0; i--) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(tokens[i]!)) {
        dateIdx = i;
        break;
      }
    }
    if (dateIdx < 2) continue;

    const ra = Number(tokens[dateIdx - 2]);
    const dec = Number(tokens[dateIdx - 1]);
    if (!Number.isFinite(ra) || !Number.isFinite(dec)) continue;
    if (ra < 0 || ra >= 360 || dec < -90 || dec > 90) continue;

    // Column 1 is 18 chars wide; extend if a long name overflows into the separator.
    let end = 18;
    while (end < line.length && line[end - 1] !== ' ' && line[end] !== ' ') end++;
    const name = line.slice(0, end).trim();
    if (name.length === 0) continue;

    const raRad = ra * DEG;
    const decRad = dec * DEG;
    const cd = Math.cos(decRad);
    entries.push({
      name,
      x: cd * Math.cos(raRad),
      y: cd * Math.sin(raRad),
      z: Math.sin(decRad),
    });
  }
  console.log(`  parsed  ${entries.length} IAU proper names`);
  return entries;
}

/** Nearest-star match within 2 arcmin; on collision the closer match keeps the star. */
function matchNames(
  entries: CsnEntry[],
  x: Float32Array,
  y: Float32Array,
  z: Float32Array,
): NamedStar[] {
  const COS_LIMIT = Math.cos((2 / 60) * DEG);
  const byStar = new Map<number, { name: string; dot: number }>();

  for (const e of entries) {
    let best = -1;
    let bestDot = COS_LIMIT;
    for (let i = 0; i < x.length; i++) {
      const dot = e.x * x[i]! + e.y * y[i]! + e.z * z[i]!;
      if (dot > bestDot) {
        bestDot = dot;
        best = i;
      }
    }
    if (best < 0) continue;
    const prev = byStar.get(best);
    if (!prev || bestDot > prev.dot) byStar.set(best, { name: e.name, dot: bestDot });
  }

  const names: NamedStar[] = [...byStar.entries()]
    .map(([star, v]) => ({ star, name: v.name }))
    .sort((a, b) => a.star - b.star);
  console.log(`  matched ${names.length} names to catalog stars`);
  return names;
}

async function main(): Promise<void> {
  await mkdir(VENDOR, { recursive: true });
  await mkdir(PUBLIC, { recursive: true });

  console.log('sources:');
  const bsc5Path = await sourceFile('bsc5.dat', BSC5_URL, true);
  const linesPath = await sourceFile('constellations.lines.json', LINES_URL);
  const csnPath = await sourceFile('iau-csn.txt', CSN_URL);

  console.log('parse:');
  const stars = parseBsc5(await readFile(bsc5Path, 'latin1'));
  const lines = parseLines(JSON.parse(await readFile(linesPath, 'utf8')) as LineGeoJson);
  const csn = parseCsn(await readFile(csnPath, 'utf8'));

  if (stars.length < 2000) {
    throw new Error(`only ${stars.length} stars survived parsing; expected ~2900 at mag <= 5.5`);
  }
  const brightest = Math.min(...stars.map((s) => s.mag));
  if (!(brightest > -1.6 && brightest < -1.3)) {
    throw new Error(`brightest magnitude is ${brightest}, expected Sirius at ~-1.46`);
  }
  if (lines.constellations.length !== 88) {
    throw new Error(`expected 88 constellations, got ${lines.constellations.length}`);
  }
  const covered = new Set(lines.constellations.map((c) => c.abbr));
  for (const abbr of Object.keys(CONSTELLATION_NAMES)) {
    if (!covered.has(abbr)) throw new Error(`geometry is missing constellation ${abbr}`);
  }

  stars.sort((a, b) => a.mag - b.mag);

  const n = stars.length;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const z = new Float32Array(n);
  const mag = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = stars[i]!;
    const cd = Math.cos(s.dec);
    x[i] = cd * Math.cos(s.ra);
    y[i] = cd * Math.sin(s.ra);
    z[i] = Math.sin(s.dec);
    mag[i] = s.mag;
  }

  const names = matchNames(csn, x, y, z);

  // Sanity anchors: if these fail, the position match or the parse has drifted.
  const nameOf = (i: number): string | undefined => names.find((nm) => nm.star === i)?.name;
  if (nameOf(0) !== 'Sirius') {
    throw new Error(`star 0 should be Sirius, matched "${nameOf(0) ?? 'nothing'}"`);
  }
  for (const want of ['Vega', 'Betelgeuse', 'Polaris', 'Rigel']) {
    if (!names.some((nm) => nm.name === want)) throw new Error(`expected to match ${want}`);
  }
  if (names.length < 150) {
    throw new Error(`only ${names.length} names matched; expected ~200`);
  }

  const buf = encodeCatalog3({
    x, y, z, mag,
    vx: new Float32Array(lines.vx),
    vy: new Float32Array(lines.vy),
    vz: new Float32Array(lines.vz),
    segA: new Uint16Array(lines.segA),
    segB: new Uint16Array(lines.segB),
    constellations: lines.constellations,
    names,
  });

  const outPath = join(PUBLIC, 'sky-v3.bin');
  await writeFile(outPath, new Uint8Array(buf));

  console.log('write:');
  console.log(`  ${outPath}`);
  console.log(
    `  ${n} stars (${names.length} named), ${lines.vx.length} vertices, ` +
    `${lines.segA.length} segments, 88 constellations, ${(buf.byteLength / 1024).toFixed(1)} KiB`,
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
