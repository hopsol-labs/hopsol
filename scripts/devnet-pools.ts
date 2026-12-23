/** Creates two real, empty stake pools on devnet for testing. RPC_URL=... ADMIN_KEY=... bun scripts/devnet-pools.ts */
import { Authorized, Connection, Keypair, Lockup, PublicKey, StakeProgram, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction as mkAta, createInitializeMint2Instruction } from "@solana/spl-token";
import { ata } from "../sdk/client";
import { STAKE_POOL, refresh, stake, withdrawAuthority, type DevPool } from "../sdk/devnet";
const c = new Connection(process.env.RPC_URL!, "confirmed"), me = Keypair.fromSecretKey(Uint8Array.from(await Bun.file(process.env.ADMIN_KEY!).json()));
if ((await c.getGenesisHash()) !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("This is not devnet");
const file = "sdk/devnet.json", pools: DevPool[] = (await Bun.file(file).json()).pools, MAX = 2;
while (pools.length < 2) {
  const [state, mint, validators, reserve] = Array.from({ length: 4 }, () => Keypair.generate()) as [Keypair, Keypair, Keypair, Keypair], auth = withdrawAuthority(state.publicKey), fees = ata(mint.publicKey, me.publicKey);
  const make = async (k: Keypair, space: number, programId: PublicKey, extra = 0) => SystemProgram.createAccount({ fromPubkey: me.publicKey, newAccountPubkey: k.publicKey, space, programId, lamports: (await c.getMinimumBalanceForRentExemption(space)) + extra });
  await sendAndConfirmTransaction(c, new Transaction().add(await make(mint, 82, TOKEN_PROGRAM_ID), createInitializeMint2Instruction(mint.publicKey, 9, auth, null), mkAta(me.publicKey, fees, me.publicKey, mint.publicKey), await make(reserve, StakeProgram.space, StakeProgram.programId, 10_000_000), StakeProgram.initialize({ stakePubkey: reserve.publicKey, authorized: new Authorized(auth, auth), lockup: new Lockup(0, 0, PublicKey.default) })), [me, mint, reserve]);
  const d = Buffer.alloc(1 + 48 + 1 + 4); for (const o of [1, 17, 33]) d.writeBigUInt64LE(1000n, o); d.writeUInt32LE(MAX, 50); // no fees at all
  const k = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
  await sendAndConfirmTransaction(c, new Transaction().add(await make(state, 611, STAKE_POOL), await make(validators, 9 + 73 * MAX, STAKE_POOL), new TransactionInstruction({ programId: STAKE_POOL, data: d, keys: [k(state.publicKey, true), k(me.publicKey, false, true), k(me.publicKey), k(auth), k(validators.publicKey, true), k(reserve.publicKey), k(mint.publicKey, true), k(fees, true), k(TOKEN_PROGRAM_ID)] })), [me, state, validators]);
  pools.push({ mint: mint.publicKey.toBase58(), state: state.publicKey.toBase58(), validators: validators.publicKey.toBase58(), reserve: reserve.publicKey.toBase58(), fees: fees.toBase58() });
  await Bun.write(file, JSON.stringify({ pools }, null, 1)); console.log("pool", pools.length, state.publicKey.toBase58());
}
// hopSOL refuses empty pools, so each one gets a little stake
for (const p of pools) { const d = (await c.getAccountInfo(new PublicKey(p.state)))!.data; if (d.readBigUInt64LE(266) > 0n) continue; console.log("seeded", await sendAndConfirmTransaction(c, new Transaction().add(refresh(p), stake(p, me.publicKey, 50_000_000n)), [me])); }
