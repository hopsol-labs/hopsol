import { INF_LLAMA, RATED } from "../../sdk/pools";
import { steadyApy } from "../../keeper/strategy";
import saved from "./yields.json";
import { LITE } from "./site/film";

export type Yields = { asOf: string; apy: Record<string, number | null> };
const KEY = "hopsol-yields", HOURS = LITE ? 168 : 6; // asking DefiLlama means megabytes, too much for a phone

export function savedYields(): Yields {
  try { const c = JSON.parse(localStorage.getItem(KEY)!); if (c.asOf > saved.asOf) return c; } catch { /* nothing saved */ }
  return saved;
}
/** The pools on the site's thread, lowest yield first, so the thread climbs towards the best one. */
export const THREAD = (() => { const y = savedYields().apy; return [...RATED].sort((a, b) => (y[a.symbol] ?? 0) - (y[b.symbol] ?? 0)); })();
/** Newer numbers from DefiLlama, or null when the ones we have are recent or DefiLlama is down. */
export async function freshYields(now: Yields): Promise<Yields | null> {
  if (Date.now() - Date.parse(now.asOf) < HOURS * 36e5) return null;
  try {
    const apy: Yields["apy"] = {};
    for (const p of [...RATED, { symbol: "INF", llama: INF_LLAMA }]) {
      const r = await fetch(`https://yields.llama.fi/chart/${p.llama}`);
      await new Promise((ok) => setTimeout(ok, 1200)); // it turns away fast callers
      if (!r.ok) return null;
      apy[p.symbol] = steadyApy(((await r.json()).data as { apy: number | null }[]).map((d) => d.apy ?? NaN), 30);
    }
    const next = { asOf: new Date().toISOString(), apy };
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  } catch { return null; }
}
