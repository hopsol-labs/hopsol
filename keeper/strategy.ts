/** The whole hopping rule. Pure, so the live bot and the backtest run exactly the same code. */
export type Rule = {
  lookbackDays: number; // judge a pool on its average over this long, not on one lucky day
  horizonDays: number; //  how long we expect a pool's lead to last
  safety: number; //       expected gain must be this many times the cost
};
export const RULE: Rule = { lookbackDays: 30, horizonDays: 90, safety: 1.5 };
export type Decision = { to: string; gainBps: number; costBps: number; hop: boolean; why: string };

/** Average with the best and worst tenth cut off, so one odd day cannot trigger a hop. */
export function steadyApy(daily: number[], days: number): number | null {
  const xs = daily.slice(-days).filter(Number.isFinite);
  if (xs.length < Math.ceil(days * 0.8)) return null;
  xs.sort((a, b) => a - b);
  const cut = Math.floor(xs.length / 10), mid = xs.slice(cut, xs.length - cut);
  return mid.reduce((s, x) => s + x, 0) / mid.length;
}

export function best(apys: Record<string, number | null>): string | null {
  let b: string | null = null;
  for (const [k, v] of Object.entries(apys)) if (v !== null && (b === null || v > apys[b]!)) b = k;
  return b;
}

export function decide(current: string, apys: Record<string, number | null>, costBps: number, rule = RULE): Decision {
  const to = best(apys), now = apys[current];
  if (to === null || now == null || to === current)
    return { to: current, gainBps: 0, costBps, hop: false, why: to === current ? "already in the best pool" : "not enough data" };
  const gainBps = ((apys[to]! - now) * 100 * rule.horizonDays) / 365;
  const hop = gainBps > costBps * rule.safety;
  return { to, gainBps, costBps, hop, why: hop ? "gain clearly beats the cost" : "gain does not cover the cost" };
}

/** Where the vault is: in one pool, empty, or between pools with deposits closed. */
export type Place = number | "empty" | "split";
/**
 * What this pass should work towards. `reopen`: deposits point at a pool the vault is not in, so point them back first.
 * A move that is half done goes on to the same place, whatever the yields say today: `target` remembers it on chain.
 */
export function heading(place: Place, target: number, targetUsable: boolean, top: number | null): { reopen: number | null; to: number | null; finishing: boolean } {
  if (place === "split") return { reopen: null, to: targetUsable ? target : top, finishing: true };
  return { reopen: place !== "empty" && place !== target ? place : null, to: top, finishing: false };
}
/** Whether a loss (in lamports) still fits in this epoch's budget. The same sum as the program does. */
export const fitsBudget = (loss: bigint, nav: bigint, used: bigint, maxBps: number) => nav > 0n && used + (loss * 1_000_000_000n) / nav + (loss > 0n ? 1n : 0n) <= BigInt(maxBps) * 100_000n;
