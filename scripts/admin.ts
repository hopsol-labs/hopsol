/**
 * Launch and admin commands. Prints what it will do; add --live to send.
 *   RPC_URL=... ADMIN_KEY=path bun scripts/admin.ts init <keeper pubkey> <treasury wallet>
 *   ... add-pools | pause | unpause | cap <SOL or none> | propose-admin <pubkey> | show
 */
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction, type TransactionInstruction } from "@solana/web3.js";
import { ixs, loadVault, type Config } from "../sdk/client";
import { POOLS as MAINNET } from "../sdk/pools";
import devnet from "../sdk/devnet.json";
const [cmd, ...args] = process.argv.slice(2).filter((a) => a !== "--live");
const live = process.argv.includes("--live");
const c = new Connection(process.env.RPC_URL!, "confirmed");
const POOLS: { mint: string; state: string }[] = (await c.getGenesisHash()) === "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG" ? devnet.pools : MAINNET;
const s = await loadVault(c);
if (cmd === "show" || !cmd) { console.dir(s, { depth: 5 }); process.exit(0); }
const admin = Keypair.fromSecretKey(Uint8Array.from(await Bun.file(process.env.ADMIN_KEY!).json())), me = admin.publicKey;
/** The largest number the program can hold, so deposits are never refused for size. */
const NO_CAP = 2n ** 64n - 1n;
// Launch settings: no fee, 0.30% max cost per hop, 0.40% per epoch, no deposit cap.
export const LAUNCH: Config = { feeBps: 0, maxHopLossBps: 30, maxEpochLossBps: 40, capLamports: NO_CAP };
const list: Record<string, () => TransactionInstruction[]> = {
  init: () => [ixs.initialize(me, new PublicKey(args[0]!), new PublicKey(args[1]!), LAUNCH)],
  "add-pools": () => POOLS.filter((p) => !s!.vault.pools.some((x) => x.mint.toBase58() === p.mint)).map((p) => ixs.addPool(me, new PublicKey(p.mint), new PublicKey(p.state))),
  pause: () => [ixs.setPaused(me, true)],
  unpause: () => [ixs.setPaused(me, false)],
  cap: () => [ixs.setConfig(me, { ...s!.vault.config, capLamports: args[0] === "none" ? NO_CAP : BigInt(Math.round(Number(args[0]) * 1e9)) })],
  "propose-admin": () => [ixs.proposeAdmin(me, new PublicKey(args[0]!))],
};
if (!list[cmd]) { console.error("Unknown command", cmd); process.exit(2); }
if (cmd !== "init" && !s) { console.error("hopSOL is not launched on this network"); process.exit(1); }
const todo = list[cmd]!();
for (let i = 0; i < todo.length; i += 3) {
  const tx = new Transaction().add(...todo.slice(i, i + 3));
  if (live) console.log(cmd, await sendAndConfirmTransaction(c, tx, [admin]));
  else { const r = await c.simulateTransaction(tx, [admin]); console.log(cmd, "rehearsal:", r.value.err ? JSON.stringify(r.value.err) : "ok"); }
}
