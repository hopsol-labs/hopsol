/** One-click money in and out: SOL -> hopSOL and hopSOL -> SOL, each in a single transaction. */
import { AddressLookupTableAccount, ComputeBudgetProgram, Connection, PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction as mkAta } from "@solana/spl-token";
import { MINT, ata, ixs, valueOf, type Snapshot } from "./client";

const JUP = "https://lite-api.jup.ag/swap/v1", SOL = "So11111111111111111111111111111111111111112";
export type Plan = { tx: VersionedTransaction; blockhash: string; lastValidBlockHeight: number; minOut: bigint; outIsSol: boolean };

async function jup(path: string, body?: unknown): Promise<any> {
  const r = await fetch(JUP + path, { signal: AbortSignal.timeout(15_000), ...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
  if (!r.ok) throw new Error("Jupiter could not find a route right now. Try again in a minute.");
  return r.json();
}
const toIx = (i: any) => new TransactionInstruction({ programId: new PublicKey(i.programId), keys: i.accounts.map((a: any) => ({ ...a, pubkey: new PublicKey(a.pubkey) })), data: Buffer.from(i.data, "base64") });

async function swap(c: Connection, user: PublicKey, from: string, to: string, amount: bigint, maxAccounts: number) {
  const quoteResponse = await jup(`/quote?inputMint=${from}&outputMint=${to}&amount=${amount}&slippageBps=10&maxAccounts=${maxAccounts}`);
  const w = await jup("/swap-instructions", { quoteResponse, userPublicKey: user.toBase58(), wrapAndUnwrapSol: true });
  const alts = (await Promise.all((w.addressLookupTableAddresses as string[]).map((a) => c.getAddressLookupTable(new PublicKey(a))))).flatMap((x) => (x.value ? [x.value] : []));
  return { min: BigInt(quoteResponse.otherAmountThreshold), alts, before: w.setupInstructions.map(toIx), main: toIx(w.swapInstruction), after: w.cleanupInstruction ? [toIx(w.cleanupInstruction)] : [] };
}

async function pack(c: Connection, payerKey: PublicKey, list: TransactionInstruction[], alts: AddressLookupTableAccount[]) {
  const bh = await c.getLatestBlockhash();
  const make = (units: number) => new VersionedTransaction(new TransactionMessage({ payerKey, recentBlockhash: bh.blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20_000 }), ...list] }).compileToV0Message(alts));
  let tx = make(1_400_000);
  if (tx.serialize().length > 1232) throw new RangeError("too large");
  // The fee is charged on what is reserved, so measure first and reserve that plus a quarter.
  const used = await c.simulateTransaction(tx, { sigVerify: false }).then((r) => (r.value.err ? 0 : r.value.unitsConsumed ?? 0), () => 0);
  tx = make(used ? Math.min(1_400_000, Math.ceil(used * 1.25) + 5_000) : 900_000);
  return { tx, ...bh };
}
/** Tries simpler routes until everything fits in one transaction. */
async function fitting<T>(build: (maxAccounts: number) => Promise<T>): Promise<T> {
  for (const n of [32, 24, 18]) {
    try { return await build(n); } catch (e) { if (!(e instanceof RangeError)) throw e; }
  }
  throw new Error("No route is small enough right now. Try again in a minute.");
}

export const sharesFor = (s: Snapshot, value: bigint) => (s.supply === 0n || s.nav === 0n ? value - 1_000_000n : /* the first deposit leaves 0.001 SOL of shares with the treasury */ (value * s.supply) / s.nav);
export const solFor = (s: Snapshot, shares: bigint) => (s.supply === 0n ? 0n : (shares * s.nav) / s.supply);

export const depositSol = (c: Connection, s: Snapshot, user: PublicKey, lamports: bigint): Promise<Plan> =>
  fitting(async (n) => {
    const t = s.vault.target, lst = s.vault.pools[t]!.mint;
    const j = await swap(c, user, SOL, lst.toBase58(), lamports, n);
    const min = (sharesFor(s, valueOf(s.rates[t]!, j.min)) * 999n) / 1000n;
    const p = await pack(c, user, [...j.before, j.main, ...j.after, mkAta(user, ata(MINT, user), user, MINT), ixs.deposit(user, s.vault, j.min, min)], j.alts);
    return { ...p, minOut: min, outIsSol: false };
  });

export const withdrawSol = (c: Connection, s: Snapshot, user: PublicKey, shares: bigint): Promise<Plan> => {
  const held = s.vault.pools.filter((p) => p.balance > 0n);
  const open = held.map((p) => mkAta(user, ata(p.mint, user), user, p.mint));
  const exit = ixs.withdraw(user, s.vault, shares);
  if (held.length !== 1) // mid-hop: hand over the staking tokens themselves
    return pack(c, user, [...open, exit], []).then((p) => ({ ...p, minOut: solFor(s, shares), outIsSol: false }));
  const got = (held[0]!.balance * shares) / s.supply;
  return fitting(async (n) => {
    const j = await swap(c, user, held[0]!.mint.toBase58(), SOL, got, n);
    return { ...(await pack(c, user, [...open, exit, ...j.before, j.main, ...j.after], j.alts)), minOut: j.min, outIsSol: true };
  });
};
/** Hands over the staking tokens. Needs neither Jupiter nor the keeper. */
export const withdrawTokens = async (c: Connection, s: Snapshot, user: PublicKey, shares: bigint): Promise<Plan> => {
  const open = s.vault.pools.filter((p) => p.balance > 0n).map((p) => mkAta(user, ata(p.mint, user), user, p.mint));
  return { ...(await pack(c, user, [...open, ixs.withdraw(user, s.vault, shares)], [])), minOut: 0n, outIsSol: false };
};

/** Waits by asking, so it works through a plain HTTP address with no live connection. */
export async function confirmed(c: Connection, sig: string, lastValidBlockHeight: number): Promise<void> {
  for (let i = 1; ; i++) {
    const s = await c.getSignatureStatuses([sig]).then((r) => r.value[0], () => null);
    if (s?.err) throw new Error(JSON.stringify(s.err));
    if (s && s.confirmationStatus !== "processed" && s.confirmationStatus) return;
    if (!s && i % 5 === 0 && (await c.getBlockHeight("confirmed").catch(() => 0)) > lastValidBlockHeight) throw new Error("It took too long and expired. Nothing moved. Try again.");
    await new Promise((ok) => setTimeout(ok, 1500));
  }
}
