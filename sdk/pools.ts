import list from "./pools.json";
/** Staking pools hopSOL lists, chosen by scripts/find-pools.ts. `llama` is the DefiLlama yield id, or null when there is no public history yet. */
export type PoolInfo = { symbol: string; name: string; mint: string; state: string; llama: string | null };
export const POOLS: PoolInfo[] = list.pools;
/** The ones with enough yield history to judge. The rest wait until the bot has recorded 30 days itself. */
export const RATED = POOLS.filter((p): p is PoolInfo & { llama: string } => p.llama !== null);
/** Every SOL staking pool on mainnet when the list was made. */
export const FOUND = { total: list.found, active: list.active };
/** INF is only a yardstick: we do not hold it. */
export const INF_LLAMA = "3075a746-bdd1-4aac-bcd5-b035abee2622";
