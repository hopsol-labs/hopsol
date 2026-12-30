/** Deploys the program, or upgrades it if it is already there, talking to Solana directly. RPC_URL=... ADMIN_KEY=... PROGRAM_KEY=... SO=path bun scripts/deploy.ts [--live] */
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY, SystemProgram, Transaction, TransactionInstruction as Ix, sendAndConfirmTransaction } from "@solana/web3.js";
const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"), key = async (p: string) => Keypair.fromSecretKey(Uint8Array.from(await Bun.file(p).json()));
const c = new Connection(process.env.RPC_URL!, "confirmed"), me = await key(process.env.ADMIN_KEY!), program = await key(process.env.PROGRAM_KEY!), so = Buffer.from(await Bun.file(process.env.SO!).bytes());
const upgrade = !!(await c.getAccountInfo(program.publicKey));
const k = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
const EXTEND = 6, extendKeys = (place: PublicKey) => [k(place, true), k(program.publicKey, true), k(SystemProgram.programId), k(me.publicKey, true, true)];
const rent = (n: number) => c.getMinimumBalanceForRentExemption(n), max = so.length, cost = (await rent(45 + max)) + (await rent(36));
console.log("program", program.publicKey.toBase58(), so.length, "bytes,", upgrade ? "upgrade, only network fees (the rest is returned)" : `costs about ${cost / 1e9} SOL`);
if (!process.argv.includes("--live")) process.exit(0);
// Solana keeps exactly the space the first deploy asked for. A bigger file needs more room first, with some to spare for next time.
const place = PublicKey.findProgramAddressSync([program.publicKey.toBytes()], LOADER)[0], room = upgrade ? (await c.getAccountInfo(place))!.data.length - 45 : max;
if (room < max) {
  const x = Buffer.alloc(8); x.writeUInt32LE(EXTEND, 0); x.writeUInt32LE(Math.max(10_240, max - room), 4);
  console.log("more room", await sendAndConfirmTransaction(c, new Transaction().add(new Ix({ programId: LOADER, data: x, keys: extendKeys(place) })), [me])); await Bun.sleep(3000);
}
const file = `.keys/buffer-${Bun.hash(so).toString(16)}.json`; if (!(await Bun.file(file).exists())) await Bun.write(file, JSON.stringify([...Keypair.generate().secretKey]));
const buffer = await key(file), fast = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000 }); // kept, so a failed run can carry on or be refunded
if (!(await c.getAccountInfo(buffer.publicKey))) await sendAndConfirmTransaction(c, new Transaction().add(SystemProgram.createAccount({ fromPubkey: me.publicKey, newAccountPubkey: buffer.publicKey, space: 37 + so.length, lamports: await rent(45 + max), programId: LOADER }), new Ix({ programId: LOADER, keys: [k(buffer.publicKey, true), k(me.publicKey)], data: Buffer.from([0, 0, 0, 0]) })), [me, buffer]);
const N = 900, missing = async () => { const now = (await c.getAccountInfo(buffer.publicKey))!.data.subarray(37); return Array.from({ length: Math.ceil(so.length / N) }, (_, i) => i * N).filter((o) => !now.subarray(o, o + N).equals(so.subarray(o, o + N))); };
for (let round = 0, left = await missing(); left.length; left = await missing()) {
  if (++round > 8) throw new Error("Uploading keeps failing. Run again to carry on."); console.log("pieces to upload", left.length);
  const { blockhash } = await c.getLatestBlockhash();
  for (const o of left) { const bytes = so.subarray(o, o + N), d = Buffer.alloc(16 + bytes.length); d.writeUInt32LE(1, 0); d.writeUInt32LE(o, 4); d.writeBigUInt64LE(BigInt(bytes.length), 8); bytes.copy(d, 16);
    const tx = new Transaction({ feePayer: me.publicKey, recentBlockhash: blockhash }).add(new Ix({ programId: LOADER, keys: [k(buffer.publicKey, true), k(me.publicKey, false, true)], data: d })); tx.sign(me); await c.sendRawTransaction(tx.serialize(), { skipPreflight: true }).catch(() => {}); await Bun.sleep(60); }
  await Bun.sleep(3000);
}
const d = Buffer.alloc(12); d.writeUInt32LE(2, 0); d.writeBigUInt64LE(BigInt(max), 4);
const data = PublicKey.findProgramAddressSync([program.publicKey.toBytes()], LOADER)[0];
if (upgrade) console.log("upgraded", await sendAndConfirmTransaction(c, new Transaction().add(fast, new Ix({ programId: LOADER, data: Buffer.from([3, 0, 0, 0]), keys: [k(data, true), k(program.publicKey, true), k(buffer.publicKey, true), k(me.publicKey, true), k(SYSVAR_RENT_PUBKEY), k(SYSVAR_CLOCK_PUBKEY), k(me.publicKey, false, true)] })), [me]));
else console.log("deployed", await sendAndConfirmTransaction(c, new Transaction().add(fast, SystemProgram.createAccount({ fromPubkey: me.publicKey, newAccountPubkey: program.publicKey, space: 36, lamports: await rent(36), programId: LOADER }), new Ix({ programId: LOADER, data: d, keys: [k(me.publicKey, true, true), k(data, true), k(program.publicKey, true), k(buffer.publicKey, true), k(SYSVAR_RENT_PUBKEY), k(SYSVAR_CLOCK_PUBKEY), k(SystemProgram.programId), k(me.publicKey, false, true)] })), [me, program]));
await Bun.file(file).delete();
