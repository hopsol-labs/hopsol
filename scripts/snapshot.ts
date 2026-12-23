/** Saves today's 30-day yields into the website, used until fresh numbers load or if DefiLlama is down. */
import { INF_LLAMA, RATED } from "../sdk/pools";
import { steadyApy } from "../keeper/strategy";
import { history } from "../keeper/yields";
const apy: Record<string, number | null> = {};
for (const p of [...RATED, { symbol: "INF", llama: INF_LLAMA }]) apy[p.symbol] = steadyApy([...(await history(p.llama)).values()], 30);
await Bun.write("web/src/yields.json", JSON.stringify({ asOf: new Date().toISOString(), apy }, null, 2));
