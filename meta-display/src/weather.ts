/**
 * Current cloud cover from Open-Meteo (keyless, HTTPS, CORS-enabled).
 * Failures degrade to null — the visibility model then simply skips the cloud penalty.
 */

interface OpenMeteoCurrent {
  current?: { cloud_cover?: number };
}

export async function fetchCloudCover(latDeg: number, lonDeg: number): Promise<number | null> {
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${latDeg.toFixed(3)}&longitude=${lonDeg.toFixed(3)}&current=cloud_cover`;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as OpenMeteoCurrent;
    const pct = json.current?.cloud_cover;
    if (typeof pct !== 'number' || !Number.isFinite(pct)) return null;
    return Math.max(0, Math.min(100, pct)) / 100;
  } catch {
    return null;
  }
}
