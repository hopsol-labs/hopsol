/** Sets up hopSOL on a running surfpool (a local copy of mainnet) and walks the whole product through. */
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction as mkAta } from "@solana/spl-token";
import { MINT, PROGRAM_DATA, PROGRAM_ID, VAULT, ata, decodeRate, ixs, loadVault, valueOf } from "../sdk/client";
import { POOLS } from "../sdk/pools";
const URL = "http://127.0.0.1:8899", c = new Connection(URL, "confirmed");
const rpc = async (method: string, params: unknown[]) => { const r: any = await (await fetch(URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json(); if (r.error) throw new Error(`${method}: ${JSON.stringify(r.error)}`); return r.result; };
const keyFile = async (n: string) => { const f = Bun.file(`.keys/local-${n}.json`); if (!(await f.exists())) await Bun.write(f, JSON.stringify([...Keypair.generate().secretKey])); return Keypair.fromSecretKey(Uint8Array.from(await f.json())); };
const [admin, keeper, user, treasury] = await Promise.all(["admin", "keeper", "user", "treasury"].map(keyFile)) as [Keypair, Keypair, Keypair, Keypair];
const LOADER = "BPFLoaderUpgradeab1e11111111111111111111111", hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const send = (k: Keypair, ...i: any[]) => sendAndConfirmTransaction(c, new Transaction().add(...i), [k]);
const sol = (x: bigint) => (Number(x) / 1e9).toFixed(6);

for (const k of [admin, keeper, user]) await rpc("surfnet_setAccount", [k.publicKey.toBase58(), { lamports: 100e9, owner: "11111111111111111111111111111111", data: "", executable: false }]);
const elf = await Bun.file(process.env.SO ?? "target/live/hopsol.so").bytes(), pd = Buffer.alloc(45 + elf.length);
pd.writeUInt32LE(3, 0); pd[12] = 1; admin.publicKey.toBuffer().copy(pd, 13); pd.set(elf, 45);
const pr = Buffer.alloc(36); pr.writeUInt32LE(2, 0); PROGRAM_DATA.toBuffer().copy(pr, 4);
await rpc("surfnet_setAccount", [PROGRAM_DATA.toBase58(), { lamports: 10e9, owner: LOADER, data: hex(pd), executable: false }]);
await rpc("surfnet_setAccount", [PROGRAM_ID.toBase58(), { lamports: 1e9, owner: LOADER, data: hex(pr), executable: true }]);

const env = { ...process.env, RATES_FILE: "target/local-rates.json", RPC_URL: URL, ADMIN_KEY: ".keys/local-admin.json", KEEPER_KEY: ".keys/local-keeper.json" };
const sh = async (cmd: string[], extra = {}) => { const p = Bun.spawn(["bun", ...cmd], { env: { ...env, ...extra }, stdout: "inherit", stderr: "inherit" }); if (await p.exited) throw new Error(`${cmd.join(" ")} failed`); };
if (!(await loadVault(c))) {
  await sh(["scripts/admin.ts", "init", keeper.publicKey.toBase58(), treasury.publicKey.toBase58(), "--live"]);
  await sh(["scripts/admin.ts", "add-pools", "--live"]);
  // skip the 24 hour wait, on this local copy only
  const raw = await c.getAccountInfo(VAULT), data = Buffer.from(raw!.data);
  for (const p of (await loadVault(c))!.vault.pools) { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(p.activeAt)); let at = -1; while ((at = data.indexOf(b, at + 1)) >= 0) data.writeBigInt64LE(0n, at); }
  await rpc("surfnet_setAccount", [VAULT.toBase58(), { lamports: raw!.lamports, owner: PROGRAM_ID.toBase58(), data: hex(data), executable: false }]);
}
const show = async (label: string) => { const s = (await loadVault(c))!; console.log(`\n${label}: ${sol(s.nav)} SOL behind ${sol(s.supply)} hopSOL`); s.vault.pools.forEach((p, i) => p.balance && console.log(`   ${POOLS[i]!.symbol} ${sol(p.balance)} = ${sol(valueOf(s.rates[i]!, p.balance))} SOL`)); return s; };
let s = await show("Start");
console.log("pool books:", POOLS.map((p, i) => `${p.symbol} ${(Number(s.rates[i]!.lamports) / Number(s.rates[i]!.tokens)).toFixed(4)} (epoch ${s.rates[i]!.epoch ?? "n/a"})`).join(", "), "| now epoch", s.epoch);

const jito = POOLS.findIndex((p) => p.symbol === "jitoSOL"), mint = new PublicKey(POOLS[jito]!.mint);
await send(keeper, ixs.setTarget(keeper.publicKey, jito));
await rpc("surfnet_setTokenAccount", [user.publicKey.toBase58(), mint.toBase58(), { amount: 20e9 }, "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"]);
s = (await loadVault(c))!;
await send(user, mkAta(user.publicKey, ata(MINT, user.publicKey), user.publicKey, MINT), ixs.deposit(user.publicKey, s.vault, 20_000_000_000n, 1n));
await show("After depositing 20 jitoSOL");
console.log("\nKeeper on its own judgement:"); await sh(["keeper/run.ts", "--live"]);
console.log("\nKeeper told to hop to jupSOL through the real Jupiter:"); await sh(["keeper/run.ts", "--live"], { FORCE_TO: "jupSOL" });
s = await show("After the hop");
if (s.vault.hops === 0n) throw new Error("no hop happened");
const half = s.supply / 2n;
await send(user, ...s.vault.pools.filter((p) => p.balance).map((p) => mkAta(user.publicKey, ata(p.mint, user.publicKey), user.publicKey, p.mint)), ixs.withdraw(user.publicKey, s.vault, half));
await show("After withdrawing half");
