/**
 * One keeper pass. Run it from cron a few times a day.
 *   RPC_URL=... KEEPER_KEY=path bun keeper/run.ts          prints what it would do
 *   RPC_URL=... KEEPER_KEY=path bun keeper/run.ts --live   does it
 */
import { readFileSync } from "node:fs";
import { AddressLookupTableAccount, ComputeBudgetProgram, Connection, Keypair, PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { AUTHORITY, decodeRate, ixs, loadVault, valueOf } from "../sdk/client";
import { POOLS } from "../sdk/pools";
import { RULE, best, decide, steadyApy } from "./strategy";
import { record, recordedApy } from "./rates";
import { history, lastDays } from "./yields";

const JUP = process.env.JUPITER_URL ?? "https://lite-api.jup.ag/swap/v1";
const need = (k: string) => process.env[k] ?? (console.error(`Set ${k}`), process.exit(2));
const live = process.argv.includes("--live");
const c = new Connection(need("RPC_URL"), "confirmed");
const keeper = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(need("KEEPER_KEY"), "utf8"))));

const s = await loadVault(c);
if (!s) {
  // Before launch: keep the daily record going, and say which pool the rule would pick.
  if ((await c.getGenesisHash()) !== "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") { console.error("hopSOL is not launched on this network"); process.exit(1); }
  const [found, { epoch }] = await Promise.all([c.getMultipleAccountsInfo(POOLS.map((p) => new PublicKey(p.state))), c.getEpochInfo()]);
  const now = POOLS.flatMap((p, i) => { const a = found[i], rate = a && decodeRate(a.owner, a.data); return rate && (rate.epoch === null || rate.epoch >= BigInt(epoch)) ? [{ mint: p.mint, rate }] : []; });
  const log = await record(now), apys: Record<string, number | null> = {};
  for (const p of POOLS) apys[p.symbol] = p.llama ? steadyApy(lastDays(await history(p.llama), RULE.lookbackDays, new Date(Date.now() - 864e5)), RULE.lookbackDays) : recordedApy(log[p.mint], RULE.lookbackDays);
  console.log(`Not launched yet. Recorded ${now.length} of ${POOLS.length} pools, ${Object.values(apys).filter((x) => x !== null).length} have enough history. Best today: ${best(apys) ?? "none"}`);
  process.exit(0);
}
const { vault, rates } = s;
if (vault.paused) { console.log("Vault is paused. Nothing to do."); process.exit(0); }
const symbol = (i: number) => POOLS.find((p) => p.mint === vault.pools[i]!.mint.toBase58())?.symbol ?? vault.pools[i]!.mint.toBase58();
const fresh = (i: number) => rates[i]!.epoch === null || rates[i]!.epoch! >= s.epoch;
const now = Date.now() / 1000;
// Stay a small part of any pool we enter, so our own move cannot upset it.
const roomy = (i: number) => rates[i]!.epoch === null || rates[i]!.lamports >= s.nav * 20n;
const log = await record(vault.pools.map((p, i) => ({ mint: p.mint.toBase58(), rate: rates[i]! })).filter((_, i) => fresh(i)));

const apys: Record<string, number | null> = {};
for (const [i, p] of vault.pools.entries()) {
  const info = POOLS.find((x) => x.mint === p.mint.toBase58());
  const ready = p.enabled && p.activeAt <= now && fresh(i);
  if (!info || !(ready || p.balance > 0n)) continue;
  // DefiLlama posts a day's number during the day, so accept a window that ends yesterday
  apys[symbol(i)] = !info.llama ? recordedApy(log[info.mint], RULE.lookbackDays) : steadyApy(lastDays(await history(info.llama), RULE.lookbackDays, new Date(Date.now() - 864e5)), RULE.lookbackDays);
}
const index = (sym: string) => vault.pools.findIndex((_, i) => symbol(i) === sym);
const usable = Object.fromEntries(Object.entries(apys).filter(([k]) => { const p = vault.pools[index(k)]!; return p.enabled && p.activeAt <= now && fresh(index(k)) && roomy(index(k)); }));
const top = process.env.FORCE_TO ?? best(usable); // FORCE_TO is for rehearsals on a local copy
if (!top) { console.log("Not enough yield data. Staying put."); process.exit(0); }
console.log("30-day yields", Object.fromEntries(Object.entries(apys).map(([k, v]) => [k, v?.toFixed(2) ?? "no data"])), "best:", top);
const to = index(top);

const get = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`Jupiter ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json() as any;
};
const toIx = (i: any) => new TransactionInstruction({ programId: new PublicKey(i.programId), keys: i.accounts.map((a: any) => ({ ...a, pubkey: new PublicKey(a.pubkey) })), data: Buffer.from(i.data, "base64") });
async function send(list: TransactionInstruction[], alts: AddressLookupTableAccount[] = []) {
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash();
  const fee = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: Number(process.env.PRIORITY_FEE ?? 20_000) });
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: keeper.publicKey, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_200_000 }), fee, ...list] }).compileToV0Message(alts));
  tx.sign([keeper]);
  const sim = await c.simulateTransaction(tx);
  if (sim.value.err) throw new Error(`Would fail: ${JSON.stringify(sim.value.err)}\n${sim.value.logs?.slice(-8).join("\n")}`);
  if (!live) return console.log("  rehearsal passed, not sent (add --live)");
  const sig = await c.sendTransaction(tx);
  const r = await c.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  if (r.value.err) throw new Error(`Failed on chain: ${JSON.stringify(r.value.err)} ${sig}`);
  console.log("  sent", sig);
}

let moved = false;
for (const [from, p] of vault.pools.entries()) {
  if (from === to || p.balance === 0n) continue;
  // Ask for the real price of the whole move. Too expensive? Try half, down to an eighth.
  for (let amount = p.balance, tries = 0; tries < 4; amount /= 2n, tries++) {
    if (amount === 0n) break;
    const q = await get(`${JUP}/quote?inputMint=${p.mint}&outputMint=${vault.pools[to]!.mint}&amount=${amount}&slippageBps=5&maxAccounts=26`);
    const vin = valueOf(rates[from]!, amount), vout = valueOf(rates[to]!, BigInt(q.otherAmountThreshold));
    const cost = Math.max(0, Number(((vin - vout) * 1_000_000n) / vin) / 100);
    const d = decide(symbol(from), { ...usable, [symbol(from)]: apys[symbol(from)] ?? null }, cost);
    const go = process.env.FORCE_TO ? cost <= vault.config.maxHopLossBps : d.hop && cost <= vault.config.maxHopLossBps;
    console.log(`${symbol(from)} -> ${top}: ${Number(vin) / 1e9} SOL, expected gain ${d.gainBps.toFixed(1)} bps, worst cost ${cost.toFixed(1)} bps: ${go ? "hop" : d.why}`);
    if (!go) continue;
    const w = await get(`${JUP}/swap-instructions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ quoteResponse: q, userPublicKey: AUTHORITY.toBase58(), wrapAndUnwrapSol: false, useSharedAccounts: true }) });
    const alts = (await Promise.all((w.addressLookupTableAddresses as string[]).map((a) => c.getAddressLookupTable(new PublicKey(a))))).flatMap((x) => (x.value ? [x.value] : []));
    const swap = toIx(w.swapInstruction);
    await send([ixs.hop(keeper.publicKey, vault, from, to, amount, swap.keys, swap.data)], alts);
    moved = true;
    break;
  }
  if (moved) break; // one hop per pass; the next pass starts from fresh numbers
}
// New deposits always go to the best pool. This costs holders nothing.
if (vault.target !== to) { console.log(`New deposits now go to ${top}`); await send([ixs.setTarget(keeper.publicKey, to)]); }
if (!moved) console.log("No hop needed.");
