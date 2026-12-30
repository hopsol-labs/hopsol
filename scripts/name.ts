/** Used by name.sh: upgrade if needed, then create the token's name record. */
import { Connection, Keypair, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { NAME_RECORD, PROGRAM_DATA, ixs, loadVault } from "../sdk/client";
const live = process.argv.includes("--live"), c = new Connection(process.env.RPC_URL!, "confirmed"), me = Keypair.fromSecretKey(Uint8Array.from(await Bun.file(process.env.ADMIN_KEY!).json())), so = Buffer.from(await Bun.file(process.env.SO!).bytes());
const same = async () => (await c.getAccountInfo(PROGRAM_DATA))!.data.subarray(45, 45 + so.length).equals(so), sol = (await c.getBalance(me.publicKey)) / 1e9, before = (await loadVault(c))!;
let done = await same(); const named = async () => !!(await c.getAccountInfo(NAME_RECORD));
console.log(`wallet ${me.publicKey.toBase58()} holds ${sol} SOL | updated: ${done} | named: ${await named()} | vault holds ${Number(before.nav) / 1e9} SOL`);
if (!live) { console.log("Nothing was sent. Add --live to do it."); process.exit(0); }
if (!done) {
  if (sol < 0.14) { console.log(`Send 0.05 SOL to ${me.publicKey.toBase58()} first. Most of it comes back to that wallet after the update.`); process.exit(1); }
  const p = Bun.spawn(["bun", "scripts/deploy.ts", "--live"], { stdout: "inherit", stderr: "inherit" }); if (await p.exited) process.exit(1);
  for (let i = 0; i < 20 && !(done = await same()); i++) await Bun.sleep(1500);
  if (!done) { console.log("The program on chain is not the tested file. Stopping."); process.exit(1); } await Bun.sleep(3000);
}
if (!(await named())) console.log("named", await sendAndConfirmTransaction(c, new Transaction().add(ixs.nameToken(me.publicKey, "hopSOL", "hopSOL", "https://hopsol.app/token.json")), [me]));
const after = (await loadVault(c))!; console.log(`Done. Wallet ${(await c.getBalance(me.publicKey)) / 1e9} SOL | vault ${Number(after.nav) / 1e9} SOL, ${Number(after.supply) / 1e9} hopSOL`);
