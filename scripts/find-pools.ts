/**
 * Finds every SOL staking pool on mainnet and applies hopSOL's listing rules. Read only.
 *   RPC_URL=... bun scripts/find-pools.ts          prints the result
 *   RPC_URL=... bun scripts/find-pools.ts --save   also writes scripts/found.json, to check by eye before it goes into sdk/pools.json
 * Rules: active this epoch, 10,000 SOL or more, verified on Jupiter, an ordinary token nobody can freeze,
 * pays at least 90% of rewards to holders, and swapping 1,000 SOL in and out costs 0.25% or less.
 */
import { Connection, PublicKey } from "@solana/web3.js";
const MIN_SOL = 10_000, MAX_FEE = 0.1, MAX_TRIP_BPS = 25, SOL = "So11111111111111111111111111111111111111112";
const c = new Connection(process.env.RPC_URL!, "confirmed"), epoch = (await c.getEpochInfo()).epoch;
type Old = { symbol: string; name: string; llama: string | null };
const file = Bun.file("sdk/pools.json"), old = new Map<string, Old>((await file.exists()) ? (await file.json()).pools.map((p: any) => [p.mint, p]) : []);
const get = async (u: string) => { for (let i = 0; ; i++) { const r = await fetch(u, { signal: AbortSignal.timeout(15_000) }).catch(() => null); if (r?.ok) return r.json() as any; if (r?.status === 400 || i === 5) return null; await Bun.sleep(1200 * (i + 1)); } };
const tokens = new Map<string, any>(((await get("https://lite-api.jup.ag/tokens/v2/tag?query=lst")) as any[]).map((t) => [t.id, t]));

/** Rewards the pool keeps. Sits after two fixed-size blocks in the stake pool account. */
const feeOf = (d: Buffer) => { const den = Number(d.readBigUInt64LE(330)), num = Number(d.readBigUInt64LE(338)); return den ? num / den : 0; };
let total = 0, active = 0;
const found: { mint: string; state: string; sol: number; fee: number }[] = [];
for (const id of ["SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy", "SP12tWFxD9oJsVWNavTTBZvMbA6gkAmxtVgxdqvyvhY", "SPMBzsVUuoHA4Jm6KunbsotaahvVikZs1JyTW6iJvbn"])
  for (const { pubkey, account: { data: d } } of await c.getProgramAccounts(new PublicKey(id), { filters: [{ memcmp: { offset: 0, bytes: "2" } }], dataSlice: { offset: 0, length: 611 } })) {
    total++; if (d.length < 346) continue;
    const sol = Number(d.readBigUInt64LE(258)) / 1e9; if (Number(d.readBigUInt64LE(274)) < epoch - 1 || !sol) continue;
    active++; found.push({ mint: new PublicKey(d.subarray(162, 194)).toBase58(), state: pubkey.toBase58(), sol, fee: feeOf(d) });
  }
// Marinade runs its own program
const M = { mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", state: "8szGkuLTAux9XMgZ2vtY39jVSowEcpBfFfD8hXSEqdGC" };
found.push({ ...M, sol: ((await c.getTokenSupply(new PublicKey(M.mint))).value.uiAmount ?? 0) * Number((await c.getAccountInfo(new PublicKey(M.state)))!.data.readBigUInt64LE(512)) / 2 ** 32, fee: 0 }); total++; active++;
console.log(`epoch ${epoch}: ${total} pools, ${active} active, ${found.filter((p) => p.sol >= MIN_SOL).length} with ${MIN_SOL.toLocaleString()} SOL or more`);

const big = found.filter((p) => p.sol >= MIN_SOL && tokens.get(p.mint)?.isVerified).sort((a, b) => b.sol - a.sol), mints = await c.getMultipleAccountsInfo(big.map((p) => new PublicKey(p.mint)));
const quote = async (a: string, b: string, n: bigint) => { const q = await get(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${a}&outputMint=${b}&amount=${n}&slippageBps=5&maxAccounts=26`); await Bun.sleep(350); return q ? BigInt(q.outAmount) : null; };
const pass: any[] = [];
for (const [i, p] of big.entries()) {
  const t = tokens.get(p.mint), m = mints[i]!, say = (why: string) => console.log(`  ${t.symbol.padEnd(11)} ${Math.round(p.sol).toLocaleString().padStart(10)} SOL  ${why}`);
  if (!m.owner.equals(new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")) || m.data[44] !== 9 || m.data.readUInt32LE(46)) { say("no: unusual token, or can be frozen"); continue; }
  if (p.fee > MAX_FEE) { say(`no: keeps ${p.fee * 100}% of rewards`); continue; }
  const n = 1000n * 10n ** 9n, out = await quote(SOL, p.mint, n), back = out && (await quote(p.mint, SOL, out)), trip = back ? (1 - Number(back) / Number(n)) * 1e4 : null;
  if (trip === null || trip > MAX_TRIP_BPS) { say(`no: ${trip === null ? "no swap route" : `${(trip / 100).toFixed(2)}% to swap in and out`}`); continue; }
  say(`yes  (${(trip / 100).toFixed(2)}% in and out)`);
  const o = old.get(p.mint);
  pass.push({ symbol: o?.symbol ?? t.symbol, name: o?.name ?? t.name, mint: p.mint, state: p.state, llama: o?.llama ?? null, icon: t.icon });
}
console.log(`${pass.length} pass`);
if (process.argv.includes("--save")) await Bun.write("scripts/found.json", JSON.stringify({ epoch, total, active, pools: pass }, null, 1));
