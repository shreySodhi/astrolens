/**
 * Observer location: phone GPS via the glasses runtime, cached in localStorage so a phone
 * left indoors (or airplane mode) still yields last-known coordinates. 50 m of error moves
 * the sky by under 2 arcseconds — anything recent is plenty.
 */

import { DEFAULT_LOCATION, LS_KEY_LOCATION } from './config.js';

export interface ObserverLocation {
  latDeg: number;
  lonDeg: number;
  source: 'gps' | 'cache' | 'default';
}

function readCache(): ObserverLocation | null {
  try {
    const raw = localStorage.getItem(LS_KEY_LOCATION);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { latDeg?: number; lonDeg?: number };
    if (typeof parsed.latDeg !== 'number' || typeof parsed.lonDeg !== 'number') return null;
    return { latDeg: parsed.latDeg, lonDeg: parsed.lonDeg, source: 'cache' };
  } catch {
    return null;
  }
}

export function cachedLocation(): ObserverLocation {
  return readCache() ?? { ...DEFAULT_LOCATION, source: 'default' };
}

/**
 * Resolves quickly with the cache/default, then invokes `onFix` again if GPS delivers.
 */
export function requestLocation(onFix: (loc: ObserverLocation) => void): ObserverLocation {
  const initial = cachedLocation();

  if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const loc: ObserverLocation = {
          latDeg: pos.coords.latitude,
          lonDeg: pos.coords.longitude,
          source: 'gps',
        };
        try {
          localStorage.setItem(
            LS_KEY_LOCATION,
            JSON.stringify({ latDeg: loc.latDeg, lonDeg: loc.lonDeg }),
          );
        } catch {
          // Storage unavailable: live fix still works for this session.
        }
        onFix(loc);
      },
      () => {
        // Denied or unavailable — the initial cache/default already stands.
      },
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 600_000 },
    );
  }

  return initial;
}
