/**
 * One keeper pass. Run it from cron a few times a day.
 *   RPC_URL=... KEEPER_KEY=path bun keeper/run.ts          prints what it would do
 *   RPC_URL=... KEEPER_KEY=path bun keeper/run.ts --live   does it
 */
import { readFileSync } from "node:fs";
import { AddressLookupTableAccount, ComputeBudgetProgram, Connection, Keypair, PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { AUTHORITY, decodeRate, ixs, loadVault, settledIn, valueOf } from "../sdk/client";
import { POOLS } from "../sdk/pools";
import { RULE, best, decide, fitsBudget, heading, steadyApy, type Place } from "./strategy";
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

const get = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`Jupiter ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json() as any;
};
const toIx = (i: any) => new TransactionInstruction({ programId: new PublicKey(i.programId), keys: i.accounts.map((a: any) => ({ ...a, pubkey: new PublicKey(a.pubkey) })), data: Buffer.from(i.data, "base64") });
/** Refused before it was sent, so nothing can have happened. */
class NotSent extends Error {}
async function send(list: TransactionInstruction[], alts: AddressLookupTableAccount[] = []) {
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash();
  const fee = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: Number(process.env.PRIORITY_FEE ?? 20_000) });
  let tx: VersionedTransaction, sim;
  try {
    tx = new VersionedTransaction(new TransactionMessage({ payerKey: keeper.publicKey, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_200_000 }), fee, ...list] }).compileToV0Message(alts));
    tx.sign([keeper]);
    if (tx.serialize().length > 1232) throw new Error("too large for one transaction");
    sim = await c.simulateTransaction(tx);
  } catch (e: any) { throw new NotSent(String(e.message ?? e)); }
  if (sim.value.err) throw new NotSent(`Would fail: ${JSON.stringify(sim.value.err)}\n${sim.value.logs?.slice(-8).join("\n")}`);
  if (!live) return console.log("  rehearsal passed, not sent (add --live)");
  const sig = await c.sendTransaction(tx);
  const r = await c.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  if (r.value.err) throw new Error(`Failed on chain: ${JSON.stringify(r.value.err)} ${sig}`);
  console.log("  sent", sig);
}

const place: Place = s.nav === 0n ? "empty" : (() => { const i = vault.pools.findIndex((p, i) => p.balance > 0n && settledIn(s, i)); return i < 0 ? "split" : i; })();
const canEnter = (i: number) => vault.pools[i]!.enabled && vault.pools[i]!.activeAt <= now && fresh(i) && roomy(i);

// First of all, and before anything that can fail: deposits must point at the pool the vault is in, or the program refuses them.
let target = vault.target;
const { reopen } = heading(place, target, true, null);
if (reopen !== null) {
  console.log(`Deposits point at ${symbol(target)} but the vault is in ${symbol(reopen)}. Pointing them back.`);
  await send([ixs.setTarget(keeper.publicKey, reopen)]).then(() => { target = reopen; }, (e) => console.log("  not possible now:", String(e.message ?? e).split("\n")[0]));
}

const log = await record(vault.pools.map((p, i) => ({ mint: p.mint.toBase58(), rate: rates[i]! })).filter((_, i) => fresh(i)))
  .catch((e): Awaited<ReturnType<typeof record>> => { console.log("Could not keep the rate record:", String(e.message ?? e)); process.exitCode = 3; return {}; });
const apys: Record<string, number | null> = {};
for (const [i, p] of vault.pools.entries()) {
  const info = POOLS.find((x) => x.mint === p.mint.toBase58());
  if (!info || !(canEnter(i) || p.balance > 0n)) continue;
  // DefiLlama posts a day's number during the day, so accept a window that ends yesterday
  const daily = info.llama ? await history(info.llama).catch(() => null) : null; // no answer today: no opinion on this pool today
  apys[symbol(i)] = !info.llama ? recordedApy(log[info.mint], RULE.lookbackDays) : daily && steadyApy(lastDays(daily, RULE.lookbackDays, new Date(Date.now() - 864e5)), RULE.lookbackDays);
}
const index = (sym: string) => vault.pools.findIndex((_, i) => symbol(i) === sym);
const usable = Object.fromEntries(Object.entries(apys).filter(([k]) => canEnter(index(k))));
const top = process.env.FORCE_TO ?? best(usable); // FORCE_TO is for rehearsals on a local copy
const { to, finishing } = heading(place, target, canEnter(target), top ? index(top) : null);
if (to === null) { console.log(finishing ? "Between pools, and no pool can be entered now. Trying again next time." : "Not enough yield data. Staying put."); process.exit(0); }
console.log("30-day yields", Object.fromEntries(Object.entries(apys).map(([k, v]) => [k, v?.toFixed(2) ?? "no data"])), finishing ? "finishing the move to:" : "best:", symbol(to));

let moved = false;
const used = vault.lossEpoch === s.epoch ? vault.epochLoss : 0n;
for (const [from, p] of vault.pools.entries()) {
  if (from === to || p.balance === 0n || moved) continue; // one hop per pass; the next pass starts from fresh numbers
  // A switched off pool has to be left, and a started move finished, whatever the yields say. The loss limits still hold.
  const must = finishing || !p.enabled;
  // Ask for the real price of the whole move. Too expensive, or no route? Try half, down to an eighth, or as small as it takes when we must.
  for (let amount = p.balance, tries = 0, accounts = 46, shrink = false; tries < (must ? 12 : 4) && amount > 0n; shrink ? (amount /= 2n, tries++) : 0) {
    shrink = true;
    const vin = valueOf(rates[from]!, amount), line = `${symbol(from)} -> ${symbol(to)}: ${Number(vin) / 1e9} SOL`;
    if (vin === 0n) break;
    let list: TransactionInstruction[], alts: AddressLookupTableAccount[];
    try {
      const q = await get(`${JUP}/quote?inputMint=${p.mint}&outputMint=${vault.pools[to]!.mint}&amount=${amount}&slippageBps=5&maxAccounts=${accounts}`);
      const vout = valueOf(rates[to]!, BigInt(q.otherAmountThreshold)), loss = vin > vout ? vin - vout : 0n, cost = Number((loss * 1_000_000n) / vin) / 100;
      const d = decide(symbol(from), { ...usable, [symbol(from)]: apys[symbol(from)] ?? null }, cost);
      const why = cost > vault.config.maxHopLossBps ? "more than a hop may lose" : !fitsBudget(loss, s.nav, used, vault.config.maxEpochLossBps) ? "more than is left of this epoch's budget" : process.env.FORCE_TO || must || d.hop ? null : d.why;
      console.log(`${line}, expected gain ${d.gainBps.toFixed(1)} bps, worst cost ${cost.toFixed(1)} bps: ${why ?? "hop"}`);
      if (why) continue;
      const w = await get(`${JUP}/swap-instructions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ quoteResponse: q, userPublicKey: AUTHORITY.toBase58(), wrapAndUnwrapSol: false, useSharedAccounts: true }) });
      alts = (await Promise.all((w.addressLookupTableAddresses as string[]).map((a) => c.getAddressLookupTable(new PublicKey(a))))).flatMap((x) => (x.value ? [x.value] : []));
      const swap = toIx(w.swapInstruction);
      // Both in one transaction, so deposits can never be left pointing at the pool we just left.
      list = [...(target === to ? [] : [ixs.setTarget(keeper.publicKey, to)]), ixs.hop(keeper.publicKey, vault, from, to, amount, swap.keys, swap.data)];
    } catch (e: any) { console.log(`${line}: no route (${String(e.message ?? e).slice(0, 120)})`); continue; }
    try { await send(list, alts); moved = true; break; } catch (e) { if (!(e instanceof NotSent)) throw e; console.log(`  ${e.message.slice(0, 400)}`); if (/too large|encoding overruns/.test(e.message) && accounts > 14) { accounts -= 4; shrink = false; } } // once sent, never guess: stop and look again next time
  }
}
if (!moved && place === "empty" && target !== to) { console.log(`New deposits go to ${symbol(to)}`); await send([ixs.setTarget(keeper.publicKey, to)]); }
if (!moved) console.log(finishing ? "Still between pools. Deposits stay closed until a swap is cheap enough. Trying again next time." : "No hop needed.");
if (!moved && finishing) process.exitCode = 3; // so the server marks this run and someone looks
