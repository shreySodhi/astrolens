/** Lore + artwork manifest, loaded from public/lore.json at boot. */

export interface LoreEntry {
  abbr: string;
  /** Plate image filename under plates/, or null when Urania's Mirror has no card for it. */
  plate: string | null;
  lore: string;
}

export type LoreIndex = Map<string, LoreEntry>;

export async function loadLore(url: string): Promise<LoreIndex> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`lore fetch failed: ${res.status} ${res.statusText}`);
  const entries = (await res.json()) as LoreEntry[];
  return new Map(entries.map((e) => [e.abbr, e]));
}
