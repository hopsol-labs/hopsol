/** Test network version of getting in and out. Jupiter is not there, so SOL goes straight into and out of a real stake pool. */
import { ComputeBudgetProgram, Connection, PublicKey, SYSVAR_CLOCK_PUBKEY, SYSVAR_STAKE_HISTORY_PUBKEY, StakeProgram, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction as mkAta } from "@solana/spl-token";
import { MINT, ata, ixs, type Snapshot } from "./client";
import { sharesFor, type Plan } from "./flows";
import list from "./devnet.json";

export const STAKE_POOL = new PublicKey("SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy");
export type DevPool = { mint: string; state: string; validators: string; reserve: string; fees: string };
export const withdrawAuthority = (state: PublicKey) => PublicKey.findProgramAddressSync([state.toBytes(), new TextEncoder().encode("withdraw")], STAKE_POOL)[0];
const w = (k: PublicKey | string, s = false) => ({ pubkey: new PublicKey(k), isWritable: true, isSigner: s }), r = (k: PublicKey, s = false) => ({ pubkey: k, isWritable: false, isSigner: s });
const data = (op: number, n?: bigint) => { const b = Buffer.alloc(n === undefined ? 1 : 9); b[0] = op; if (n !== undefined) new DataView(b.buffer, b.byteOffset).setBigUint64(1, n, true); return b; };
const call = (d: Buffer, keys: ReturnType<typeof w>[]) => new TransactionInstruction({ programId: STAKE_POOL, keys, data: d });
const auth = (p: DevPool) => r(withdrawAuthority(new PublicKey(p.state)));
/** Pools must be brought up to date once per epoch. Anyone may do it, so every visitor does. */
export const refresh = (p: DevPool) => call(data(7), [w(p.state), auth(p), w(p.validators), w(p.reserve), w(p.fees), w(p.mint), r(TOKEN_PROGRAM_ID)]);
export const stake = (p: DevPool, user: PublicKey, n: bigint) => call(data(14, n), [w(p.state), auth(p), w(p.reserve), w(user, true), w(ata(new PublicKey(p.mint), user)), w(p.fees), w(p.fees), w(p.mint), r(SystemProgram.programId), r(TOKEN_PROGRAM_ID)]);
const unstake = (p: DevPool, user: PublicKey, n: bigint) => call(data(16, n), [w(p.state), auth(p), r(user, true), w(ata(new PublicKey(p.mint), user)), w(p.reserve), w(user), w(p.fees), w(p.mint), r(SYSVAR_CLOCK_PUBKEY), r(SYSVAR_STAKE_HISTORY_PUBKEY), r(StakeProgram.programId), r(TOKEN_PROGRAM_ID)]);
const poolOf = (mint: PublicKey): DevPool => { const p = (list.pools as DevPool[]).find((x) => x.mint === mint.toBase58()); if (!p) throw new Error("This test pool is unknown."); return p; };

async function pack(c: Connection, user: PublicKey, list: TransactionInstruction[], minOut: bigint, outIsSol: boolean): Promise<Plan> {
  const bh = await c.getLatestBlockhash(), instructions = [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ...list];
  return { tx: new VersionedTransaction(new TransactionMessage({ payerKey: user, recentBlockhash: bh.blockhash, instructions }).compileToV0Message()), ...bh, minOut, outIsSol };
}
export function depositTest(c: Connection, s: Snapshot, user: PublicKey, lamports: bigint): Promise<Plan> {
  const mint = s.vault.pools[s.vault.target]!.mint, p = poolOf(mint), rate = s.rates[s.vault.target]!;
  const tokens = (lamports * rate.tokens) / rate.lamports - 1n, min = (sharesFor(s, lamports) * 999n) / 1000n; // one unit less, in case of rounding
  return pack(c, user, [refresh(p), mkAta(user, ata(mint, user), user, mint), stake(p, user, lamports), mkAta(user, ata(MINT, user), user, MINT), ixs.deposit(user, s.vault, tokens, min)], min, false);
}
export function withdrawTest(c: Connection, s: Snapshot, user: PublicKey, shares: bigint): Promise<Plan> {
  const held = s.vault.pools.map((p, i) => ({ ...p, rate: s.rates[i]! })).filter((p) => p.balance > 0n), out = held.map((p) => (p.balance * shares) / s.supply);
  const back = held.reduce((n, p, i) => n + (out[i]! * p.rate.lamports) / p.rate.tokens, 0n);
  return pack(c, user, [...held.map((p) => refresh(poolOf(p.mint))), ...held.map((p) => mkAta(user, ata(p.mint, user), user, p.mint)), ixs.withdraw(user, s.vault, shares), ...held.map((p, i) => unstake(poolOf(p.mint), user, out[i]!))], (back * 999n) / 1000n, true);
}
