/** Replays the live rule over past yields. Yesterday's data decides, today's yield is earned. */
import { INF_LLAMA } from "../sdk/pools";
import { RULE, best, decide, steadyApy, type Rule } from "./strategy";
import { allHistories, history } from "./yields";
const H = await allHistories(), INF = await history(INF_LLAMA);
const days = [...new Set(Object.values(H).flatMap((s) => [...s.keys()]))].sort();
const start = days.findIndex((d) => Object.values(H).filter((s) => s.has(d)).length === Object.keys(H).length) + 30;
const filled = (s: Map<string, number>) => { let l = NaN; return days.map((d) => (l = s.get(d) ?? l)); };
const F = Object.fromEntries(Object.entries(H).map(([k, s]) => [k, filled(s)])), N = days.length - start;
const year = (g: number) => (g ** (365 / N) - 1) * 100;
const hold = (a: number[]) => year(a.slice(start).reduce((g, x) => g * (1 + x / 100) ** (1 / 365), 1));
function run(cost: number, rule: Rule, fee = 0) {
  const seen = (i: number) => Object.fromEntries(Object.entries(F).map(([k, a]) => [k, steadyApy(a.slice(0, i), rule.lookbackDays)]));
  let cur = best(seen(start))!, g = 1, hops = 0;
  for (let i = start; i < days.length; i++) {
    const d = decide(cur, seen(i), cost, rule);
    if (d.hop) { cur = d.to; hops++; g *= 1 - cost / 1e4; }
    g *= 1 + ((1 + F[cur]![i]! / 100) ** (1 / 365) - 1) * (1 - fee);
  }
  return { apy: year(g).toFixed(2), hops, end: cur };
}
console.log(`${days[start]} to ${days.at(-1)} (${N} days)\n`);
console.log("Just holding"); console.table(Object.fromEntries([...Object.entries(F).map(([k, a]) => [k, hold(a)] as const), ["INF (yardstick)", hold(filled(INF))] as const].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, { apy: v.toFixed(2) }])));
console.log("hopSOL, live rule"); console.table({ "0.05% per hop": run(5, RULE), "0.11% per hop": run(11, RULE), "0.11% and 5% fee": run(11, RULE, 0.05), "0.20% per hop": run(20, RULE) });
console.log("Same, other settings at 0.11% (is the result luck?)");
console.table(Object.fromEntries([7, 14, 30].flatMap((l) => [60, 90, 180].map((h) => [`look ${l}d, horizon ${h}d`, run(11, { ...RULE, lookbackDays: l, horizonDays: h })]))));
