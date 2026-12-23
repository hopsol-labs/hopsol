import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { RATED } from "../sdk/pools";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export type Series = Map<string, number>; // day -> APY %
const CACHE = process.env.YIELDS_FILE ?? "keeper/.yields-cache.json", today = () => new Date().toISOString().slice(0, 10);
let cache: { day: string; data: Record<string, [string, number][]> } | null = null, last = 0;
/** One pool's daily yields. DefiLlama turns away fast callers, so ask slowly and keep the answers for the day. */
export async function history(llama: string): Promise<Series> {
  if (!cache) cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : null;
  if (cache?.day !== today()) cache = { day: today(), data: {} };
  if (cache.data[llama]) return new Map(cache.data[llama]);
  for (let i = 0; ; i++) {
    await sleep(Math.max(0, last + 1200 - Date.now())); last = Date.now();
    const r = await fetch(`https://yields.llama.fi/chart/${llama}`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (r?.ok) {
      const { data } = (await r.json()) as { data: { timestamp: string; apy: number | null }[] };
      const days = data.filter((d) => d.apy !== null).map((d) => [d.timestamp.slice(0, 10), d.apy!] as [string, number]);
      cache.data[llama] = days; writeFileSync(CACHE, JSON.stringify(cache));
      return new Map(days);
    }
    if (i === 4) throw new Error(`DefiLlama did not answer for ${llama} (${r?.status ?? "no response"})`);
    await sleep(4000 * 2 ** i);
  }
}
export async function allHistories() {
  const out: Record<string, Series> = {};
  for (const p of RATED) out[p.symbol] = await history(p.llama);
  return out;
}
/** Latest `days` calendar days as an array. Missing days become NaN; stale feeds therefore fail the data check. */
export function lastDays(s: Series, days: number, end = new Date()): number[] {
  return Array.from({ length: days }, (_, i) => s.get(new Date(end.getTime() - (days - 1 - i) * 864e5).toISOString().slice(0, 10)) ?? NaN);
}
