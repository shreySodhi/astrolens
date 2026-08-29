/**
 * Star catalog v3: the v2 structure-of-arrays layout plus a JSON metadata trailer.
 *
 * v2 (the Even Realities build) deliberately dropped star identity and flattened all
 * constellations into one segment soup. This display has room for names and a lore view,
 * so v3 adds — without touching the old codec:
 *   - per-constellation contiguous segment ranges (vertices deduped per constellation)
 *   - constellation names (IAU abbr, English name, Latin genitive) and unit-vector centroids
 *   - IAU proper names for the stars that have them, as indices into the star arrays
 *
 * Wire layout (little-endian):
 *   u32  magic 'ASTL'
 *   u16  version = 3
 *   u16  reserved
 *   u32  starCount
 *   u32  vertexCount
 *   u32  segmentCount
 *   u32  jsonBytes            UTF-8 length of the JSON trailer
 *   u32  reserved
 *   f32  starX/Y/Z[starCount]   unit vectors, equatorial J2000, brightest-first
 *   f32  mag[starCount]
 *   f32  vertX/Y/Z[vertexCount]
 *   u16  segA/segB[segmentCount]
 *   u8   json[jsonBytes]        { constellations: [...], names: [...] }
 */

export const CATALOG3_MAGIC = 0x4c545341; // 'ASTL' little-endian
export const CATALOG3_VERSION = 3;

const HEADER_BYTES = 32;

export interface ConstellationInfo {
  /** IAU 3-letter abbreviation, e.g. "Ori". */
  abbr: string;
  /** English/common name, e.g. "Orion". */
  name: string;
  /** Latin genitive, e.g. "Orionis". */
  genitive: string;
  /** First segment index in segA/segB. */
  segStart: number;
  /** Number of contiguous segments. */
  segCount: number;
  /** Unit vector, J2000: normalized mean of this constellation's line vertices. */
  centroid: [number, number, number];
}

export interface NamedStar {
  /** Index into the star arrays. */
  star: number;
  /** IAU proper name, e.g. "Betelgeuse". */
  name: string;
}

interface CatalogMeta {
  constellations: ConstellationInfo[];
  names: NamedStar[];
}

export interface SkyCatalog extends CatalogMeta {
  starCount: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  mag: Float32Array;

  vertexCount: number;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;

  segmentCount: number;
  segA: Uint16Array;
  segB: Uint16Array;
}

export type CatalogSource = Omit<SkyCatalog, 'starCount' | 'vertexCount' | 'segmentCount'>;

export function encodeCatalog3(src: CatalogSource): ArrayBuffer {
  const n = src.mag.length;
  const v = src.vx.length;
  const s = src.segA.length;
  if (src.x.length !== n || src.y.length !== n || src.z.length !== n) {
    throw new Error('star arrays disagree on length');
  }
  if (src.vy.length !== v || src.vz.length !== v || src.segB.length !== s) {
    throw new Error('line arrays disagree on length');
  }

  const meta: CatalogMeta = { constellations: src.constellations, names: src.names };
  const json = new TextEncoder().encode(JSON.stringify(meta));

  const bytes = HEADER_BYTES + n * 16 + v * 12 + s * 4 + json.byteLength;
  const buf = new ArrayBuffer(bytes);
  const dv = new DataView(buf);

  dv.setUint32(0, CATALOG3_MAGIC, true);
  dv.setUint16(4, CATALOG3_VERSION, true);
  dv.setUint16(6, 0, true);
  dv.setUint32(8, n, true);
  dv.setUint32(12, v, true);
  dv.setUint32(16, s, true);
  dv.setUint32(20, json.byteLength, true);
  dv.setUint32(24, 0, true);

  let off = HEADER_BYTES;
  const putF32 = (arr: Float32Array): void => {
    new Float32Array(buf, off, arr.length).set(arr);
    off += arr.length * 4;
  };
  const putU16 = (arr: Uint16Array): void => {
    new Uint16Array(buf, off, arr.length).set(arr);
    off += arr.length * 2;
  };

  putF32(src.x);
  putF32(src.y);
  putF32(src.z);
  putF32(src.mag);
  putF32(src.vx);
  putF32(src.vy);
  putF32(src.vz);
  putU16(src.segA);
  putU16(src.segB);
  new Uint8Array(buf, off, json.byteLength).set(json);

  return buf;
}

export function decodeCatalog3(buf: ArrayBuffer): SkyCatalog {
  if (buf.byteLength < HEADER_BYTES) {
    throw new Error(`catalog too small: ${buf.byteLength} bytes`);
  }
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== CATALOG3_MAGIC) {
    throw new Error('bad catalog magic');
  }
  const version = dv.getUint16(4, true);
  if (version !== CATALOG3_VERSION) {
    throw new Error(`unsupported catalog version ${version} (want ${CATALOG3_VERSION})`);
  }
  const n = dv.getUint32(8, true);
  const v = dv.getUint32(12, true);
  const s = dv.getUint32(16, true);
  const jsonBytes = dv.getUint32(20, true);

  const expected = HEADER_BYTES + n * 16 + v * 12 + s * 4 + jsonBytes;
  if (buf.byteLength !== expected) {
    throw new Error(`catalog length ${buf.byteLength} != expected ${expected}`);
  }

  let off = HEADER_BYTES;
  const takeF32 = (len: number): Float32Array => {
    const arr = new Float32Array(buf, off, len);
    off += len * 4;
    return arr;
  };
  const takeU16 = (len: number): Uint16Array => {
    const arr = new Uint16Array(buf, off, len);
    off += len * 2;
    return arr;
  };

  const x = takeF32(n);
  const y = takeF32(n);
  const z = takeF32(n);
  const mag = takeF32(n);
  const vx = takeF32(v);
  const vy = takeF32(v);
  const vz = takeF32(v);
  const segA = takeU16(s);
  const segB = takeU16(s);
  const meta = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buf, off, jsonBytes)),
  ) as CatalogMeta;

  for (const c of meta.constellations) {
    if (c.segStart + c.segCount > s) {
      throw new Error(`constellation ${c.abbr} segment range out of bounds`);
    }
  }
  for (const nm of meta.names) {
    if (nm.star >= n) throw new Error(`named star index ${nm.star} out of bounds`);
  }

  return {
    starCount: n, x, y, z, mag,
    vertexCount: v, vx, vy, vz,
    segmentCount: s, segA, segB,
    constellations: meta.constellations,
    names: meta.names,
  };
}

export async function loadCatalog3(url: string): Promise<SkyCatalog> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`catalog fetch failed: ${res.status} ${res.statusText}`);
  return decodeCatalog3(await res.arrayBuffer());
}
