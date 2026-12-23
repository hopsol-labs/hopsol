/** Deposits and withdraws on devnet with a throwaway wallet, the same way the app does. RPC_URL=... ADMIN_KEY=... bun scripts/devnet-try.ts */
import { Connection, Keypair, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { getAccount } from "@solana/spl-token";
import { MINT, ata, loadVault } from "../sdk/client";
import { depositTest, withdrawTest } from "../sdk/devnet";
import { confirmed, type Plan } from "../sdk/flows";
const c = new Connection(process.env.RPC_URL!, "confirmed"), me = Keypair.fromSecretKey(Uint8Array.from(await Bun.file(process.env.ADMIN_KEY!).json())), u = Keypair.generate(), sol = async () => (await c.getBalance(u.publicKey)) / 1e9;
await sendAndConfirmTransaction(c, new Transaction().add(SystemProgram.transfer({ fromPubkey: me.publicKey, toPubkey: u.publicKey, lamports: 120_000_000 })), [me]);
const send = async (what: string, p: Plan) => { p.tx.sign([u]); const s = await c.sendTransaction(p.tx); await confirmed(c, s, p.lastValidBlockHeight); console.log(what, s); };
console.log("wallet", await sol(), "SOL"); await send("deposit 0.1", await depositTest(c, (await loadVault(c))!, u.publicKey, 100_000_000n));
const n = (await getAccount(c, ata(MINT, u.publicKey), "confirmed")).amount, v = (await loadVault(c))!; console.log("hopSOL", Number(n) / 1e9, "| vault holds", Number(v.nav) / 1e9, "SOL | wallet", await sol());
await send("withdraw all", await withdrawTest(c, v, u.publicKey, n)); const w = (await loadVault(c))!; console.log("wallet", await sol(), "| vault holds", Number(w.nav) / 1e9, "| hopSOL supply", Number(w.supply) / 1e9);
const { blockhash } = await c.getLatestBlockhash(), back = new Transaction({ feePayer: u.publicKey, recentBlockhash: blockhash }).add(SystemProgram.transfer({ fromPubkey: u.publicKey, toPubkey: me.publicKey, lamports: (await c.getBalance(u.publicKey)) - 5000 })); await sendAndConfirmTransaction(c, back, [u]);
