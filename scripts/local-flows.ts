/** Checks the website's one-click flows against a running local copy (run scripts/local.ts first). */
import { Connection, Keypair } from "@solana/web3.js";
import { MINT, ata, loadVault } from "../sdk/client";
import { depositSol, withdrawSol, type Plan } from "../sdk/flows";
const c = new Connection("http://127.0.0.1:8899", "confirmed");
const user = Keypair.fromSecretKey(Uint8Array.from(await Bun.file(".keys/local-user.json").json()));
const shares = async () => BigInt((await c.getTokenAccountBalance(ata(MINT, user.publicKey)).catch(() => null))?.value.amount ?? 0);
async function go(label: string, p: Plan) {
  p.tx.sign([user]); const sim = await c.simulateTransaction(p.tx);
  if (sim.value.err) throw new Error(label + JSON.stringify(sim.value.err) + sim.value.logs?.slice(-10).join("\n"));
  const sig = await c.sendTransaction(p.tx); const r = await c.confirmTransaction({ signature: sig, ...p }); if (r.value.err) throw new Error(label + JSON.stringify(r.value.err));
  console.log(label, "ok,", p.tx.serialize().length, "bytes,", sim.value.unitsConsumed, "compute units");
}
const s0 = await c.getBalance(user.publicKey), h0 = await shares();
await go("5 SOL -> hopSOL", await depositSol(c, (await loadVault(c))!, user.publicKey, 5_000_000_000n));
const got = (await shares()) - h0; console.log("  received", Number(got) / 1e9, "hopSOL");
await go("hopSOL -> SOL", await withdrawSol(c, (await loadVault(c))!, user.publicKey, got));
console.log("  round trip cost", (s0 - (await c.getBalance(user.publicKey))) / 1e9, "SOL on 5 SOL (swap costs both ways, network fees and account rent)");
