/**
 * Star catalog: structure-of-arrays, precomputed J2000 unit vectors.
 *
 * Stored as a flat binary rather than JSON because it reads straight into typed arrays with no
 * parse step and is several times smaller. Generated offline by tools/build-catalog.ts.
 *
 * Constellation wireframes carry their **own** vertex array rather than indexing into the star
 * list. Line vertices and catalogued stars come from independent upstream datasets, so binding
 * them would need a fuzzy cross-match that breaks whenever the magnitude cut changes. Keeping
 * them separate costs ~10 KB and removes that whole class of failure.
 *
 * Wire layout (little-endian):
 *   u32  magic 'ASTL'
 *   u16  version
 *   u16  reserved
 *   u32  starCount
 *   u32  vertexCount
 *   u32  segmentCount
 *   u32  reserved
 *   f32  starX[starCount]     unit vector, equatorial J2000
 *   f32  starY[starCount]
 *   f32  starZ[starCount]
 *   f32  mag[starCount]       visual magnitude
 *   f32  vertX[vertexCount]   constellation line vertices, same frame
 *   f32  vertY[vertexCount]
 *   f32  vertZ[vertexCount]
 *   u16  segA[segmentCount]   indices into the vertex arrays
 *   u16  segB[segmentCount]
 */

export const CATALOG_MAGIC = 0x4c545341; // 'ASTL' little-endian
export const CATALOG_VERSION = 2;

const HEADER_BYTES = 24;

export interface StarCatalog {
  /** Number of stars, sorted brightest-first. */
  count: number;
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

export type CatalogSource = Omit<StarCatalog, 'count' | 'vertexCount' | 'segmentCount'>;

export function encodeCatalog(src: CatalogSource): ArrayBuffer {
  const n = src.mag.length;
  const v = src.vx.length;
  const s = src.segA.length;

  if (src.x.length !== n || src.y.length !== n || src.z.length !== n) {
    throw new Error('star arrays have inconsistent lengths');
  }
  if (src.vy.length !== v || src.vz.length !== v) {
    throw new Error('vertex arrays have inconsistent lengths');
  }
  if (src.segB.length !== s) {
    throw new Error(`segment arrays differ in length: ${s} vs ${src.segB.length}`);
  }
  if (v > 0xffff) {
    throw new Error(`vertex count ${v} exceeds the u16 segment index range`);
  }

  const buf = new ArrayBuffer(HEADER_BYTES + n * 16 + v * 12 + s * 4);
  const view = new DataView(buf);
  view.setUint32(0, CATALOG_MAGIC, true);
  view.setUint16(4, CATALOG_VERSION, true);
  view.setUint16(6, 0, true);
  view.setUint32(8, n, true);
  view.setUint32(12, v, true);
  view.setUint32(16, s, true);
  view.setUint32(20, 0, true);

  let off = HEADER_BYTES;
  const putF32 = (arr: Float32Array): void => {
    new Float32Array(buf, off, arr.length).set(arr);
    off += arr.length * 4;
  };
  putF32(src.x);
  putF32(src.y);
  putF32(src.z);
  putF32(src.mag);
  putF32(src.vx);
  putF32(src.vy);
  putF32(src.vz);

  new Uint16Array(buf, off, s).set(src.segA);
  off += s * 2;
  new Uint16Array(buf, off, s).set(src.segB);

  return buf;
}

export function decodeCatalog(buf: ArrayBuffer): StarCatalog {
  if (buf.byteLength < HEADER_BYTES) {
    throw new Error('catalog too short to contain a header');
  }
  const view = new DataView(buf);

  const magic = view.getUint32(0, true);
  if (magic !== CATALOG_MAGIC) {
    throw new Error(`bad catalog magic 0x${magic.toString(16)}`);
  }
  const version = view.getUint16(4, true);
  if (version !== CATALOG_VERSION) {
    throw new Error(`catalog version ${version}, expected ${CATALOG_VERSION} — rebuild it`);
  }

  const count = view.getUint32(8, true);
  const vertexCount = view.getUint32(12, true);
  const segmentCount = view.getUint32(16, true);

  const expected = HEADER_BYTES + count * 16 + vertexCount * 12 + segmentCount * 4;
  if (buf.byteLength !== expected) {
    throw new Error(`catalog is ${buf.byteLength} bytes, expected ${expected}`);
  }

  let off = HEADER_BYTES;
  const takeF32 = (len: number): Float32Array => {
    const a = new Float32Array(buf, off, len);
    off += len * 4;
    return a;
  };

  const x = takeF32(count);
  const y = takeF32(count);
  const z = takeF32(count);
  const mag = takeF32(count);
  const vx = takeF32(vertexCount);
  const vy = takeF32(vertexCount);
  const vz = takeF32(vertexCount);

  const segA = new Uint16Array(buf, off, segmentCount);
  off += segmentCount * 2;
  const segB = new Uint16Array(buf, off, segmentCount);

  return { count, x, y, z, mag, vertexCount, vx, vy, vz, segmentCount, segA, segB };
}

/** Fetches and decodes the catalog in a browser/WebView context. */
export async function loadCatalog(url: string): Promise<StarCatalog> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`catalog fetch failed: ${res.status} ${res.statusText}`);
  return decodeCatalog(await res.arrayBuffer());
}
