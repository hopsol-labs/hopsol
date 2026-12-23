// Runs exchange.root's program in the Solana VM: normal use, then attacks.   bun exchange.ts exchange.so
import { AccountLayout, MintLayout, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey, SYSVAR_CLOCK_PUBKEY, Transaction, TransactionInstruction } from "@solana/web3.js";
import { FailedTransactionMetadata, LiteSVM } from "../../tests/vm";
const SOL = 10n ** 9n, EPOCH = 900, DAY = 172800, id = Keypair.generate().publicKey, key = () => Keypair.generate().publicKey, v = new LiteSVM();
v.addProgramFromFile(id, process.argv[2]!);
const POOLS = new PublicKey("SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy"), [state] = PublicKey.findProgramAddressSync([Buffer.from("vault")], id);
const keeper = Keypair.generate(), user = Keypair.generate(), thief = Keypair.generate(), A = key(), B = key(), S = key(), poolA = key(), poolB = key(), vA = key(), vB = key(), vS = key();
for (const k of [keeper, user, thief]) v.airdrop(k.publicKey, 100n * SOL);
const put = (k: PublicKey, owner: PublicKey, data: Uint8Array) => v.setAccount(k, { lamports: 1e10, owner, data, executable: false });
for (const m of [A, B, S]) { const d = Buffer.alloc(MintLayout.span); MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 10n ** 18n, decimals: 9, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, d); put(m, TOKEN_PROGRAM_ID, d); }
const token = (k: PublicKey, mint: PublicKey, owner: PublicKey, amount: bigint) => { const d = Buffer.alloc(AccountLayout.span); AccountLayout.encode({ mint, owner, amount, delegateOption: 0, delegate: PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default }, d); put(k, TOKEN_PROGRAM_ID, d); return k; };
const bal = (k: PublicKey) => AccountLayout.decode(v.getAccount(k)!.data).amount;
const pool = (k: PublicKey, mint: PublicKey, sol: bigint, tokens: bigint, epoch = EPOCH, owner = POOLS) => { const d = Buffer.alloc(611); d[0] = 1; mint.toBuffer().copy(d, 162); d.writeBigUInt64LE(sol, 258); d.writeBigUInt64LE(tokens, 266); d.writeBigUInt64LE(BigInt(epoch), 274); put(k, owner, d); };
const book = () => { const d = Buffer.from(v.getAccount(state)!.data), u = (i: number) => d.readBigUInt64LE(192 + i * 8); return { a: u(0), b: u(1), supply: u(2), day: u(3), lost: u(4) }; };
const c = v.getClock() as any; c.slot = BigInt(EPOCH * 432000 + 5); c.epoch = BigInt(EPOCH); c.unixTimestamp = BigInt(DAY * 10000 + 5); v.setClock(c);
const T: Record<string, Record<string, PublicKey>> = {};
function reset() {
  const d = Buffer.alloc(232); [keeper.publicKey, poolA, vA, poolB, vB, vS].forEach((k, i) => k.toBuffer().copy(d, i * 32)); d.writeBigUInt64LE(1000n * SOL, 192); d.writeBigUInt64LE(1100n * SOL, 208); put(state, id, d); // 1,000 A backs 1,100 hopSOL
  token(vA, A, state, 1000n * SOL); token(vB, B, state, 0n); token(vS, S, state, 10n ** 17n);
  pool(poolA, A, 1200n * SOL, 1000n * SOL); pool(poolB, B, 1100n * SOL, 1000n * SOL);
  for (const [n, k] of Object.entries({ keeper, user, thief })) T[n] = { a: token(T[n]?.a ?? key(), A, k.publicKey, 500n * SOL), b: token(T[n]?.b ?? key(), B, k.publicKey, 2000n * SOL), s: token(T[n]?.s ?? key(), S, k.publicKey, 0n) };
}
type Over = Partial<Record<"pay" | "receive" | "inbound" | "outbound" | "pa" | "pb" | "clock" | "spl", PublicKey>>;
function go(op: number, who: Keypair, name: string, give: bigint, want: bigint, o: Over = {}) {
  const t = T[name]!, d = [[t.a, t.s, vA, vS], [t.s, t.a, vS, vA], [t.b, t.a, vB, vA]][op] ?? [t.a, t.s, vA, vS], data = Buffer.alloc(24); [BigInt(op), give, want].forEach((x, i) => data.writeBigUInt64LE(x, i * 8));
  const k = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
  const ix = new TransactionInstruction({ programId: id, data, keys: [k(who.publicKey, false, true), k(state, true), k(o.pay ?? d[0]!, true), k(o.receive ?? d[1]!, true), k(o.inbound ?? d[2]!, true), k(o.outbound ?? d[3]!, true), k(o.pa ?? poolA), k(o.pb ?? poolB), k(o.clock ?? SYSVAR_CLOCK_PUBKEY), k(o.spl ?? TOKEN_PROGRAM_ID)] });
  v.expireBlockhash(); const x = new Transaction().add(ix); x.recentBlockhash = v.latestBlockhash(); x.feePayer = who.publicKey; x.sign(who); return v.sendTransaction(x);
}
let bad = 0; const say = (ok: boolean, s: string) => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", s); };
const passes = (s: string, r: any, check = true) => { const e = r instanceof FailedTransactionMetadata; say(!e && check, e ? `${s}: ${r.err()} ${r.meta().logs().slice(-3).join(" | ")}` : `${s} (${r.computeUnitsConsumed()} compute units)`); };
const refused = (s: string, r: any, code?: number) => { const l = r instanceof FailedTransactionMetadata ? r.meta().logs().join(" ") : ""; const got = l.match(/custom program error: 0x([0-9a-f]+)/)?.[1]; say(r instanceof FailedTransactionMetadata && (code === undefined || parseInt(got ?? "-1", 16) === code), `refused: ${s} [error ${got ? parseInt(got, 16) : l.slice(-80) || "none, it went through"}]`); };

reset(); let r = go(0, user, "user", 10n * SOL, 0n); passes("deposit 10 A gives 11 hopSOL", r, bal(T.user!.s!) === 11n * SOL && bal(vA) === 1010n * SOL);
r = go(1, user, "user", 11n * SOL, 0n); passes("withdraw gives the 10 A back", r, bal(T.user!.a!) === 500n * SOL && book().a === 1000n * SOL && book().supply === 1100n * SOL);
const fair = (100n * 12n * SOL) / 11n; // 100 A in B
reset(); r = go(2, keeper, "keeper", fair + 1n, 100n * SOL); passes("hop 100 A into B at a fair price", r, bal(vB) === fair + 1n && bal(vA) === 900n * SOL && book().lost === 0n);
r = go(2, keeper, "keeper", (fair * 998n) / 1000n, 100n * SOL); passes("hop at 0.2% under a fair price is allowed and counted", r, book().lost > 0n);
reset(); refused("hop at 0.4% under a fair price", go(2, keeper, "keeper", (fair * 996n) / 1000n, 100n * SOL), 25);
refused("hop that pays almost nothing", go(2, keeper, "keeper", 1n, 900n * SOL), 25);
// Losses add up across hops. Between hops, put the vault's tokens back so only the loss limit can stop it.
const refill = () => { const d = Buffer.from(v.getAccount(state)!.data); d.writeBigUInt64LE(1000n * SOL, 192); d.writeBigUInt64LE(0n, 200); put(state, id, d); token(vA, A, state, 1000n * SOL); token(T.keeper!.b!, B, keeper.publicKey, 2000n * SOL); };
const lossy = (n: bigint) => go(2, keeper, "keeper", (n * 12n * 9975n) / 110000n, n);
reset(); r = lossy(1000n * SOL); passes("a 0.25% loss on the whole vault", r, book().lost > 299n * SOL / 100n); refill(); refused("a second one in the same period, past 0.4% together", lossy(1000n * SOL), 26);
c.unixTimestamp += BigInt(DAY); v.setClock(c); passes("allowed again in the next period", lossy(1000n * SOL)); c.unixTimestamp -= BigInt(DAY); v.setClock(c);
reset(); refused("a stranger hopping", go(2, thief, "thief", fair + 1n, 100n * SOL), 20);
refused("a fake pool account with a made-up rate", (() => { const f = key(); pool(f, A, 1n, 1000n * SOL); return go(2, keeper, "keeper", 1n, 100n * SOL, { pa: f }); })(), 21);
refused("the pools swapped round", go(2, keeper, "keeper", fair, 100n * SOL, { pa: poolB, pb: poolA }), 21);
refused("an old rate", (() => { pool(poolB, B, 1100n * SOL, 1000n * SOL, EPOCH - 1); return go(2, keeper, "keeper", fair + 1n, 100n * SOL); })(), 22);
reset(); refused("hop paid into the keeper's own account", go(2, keeper, "keeper", fair + 1n, 100n * SOL, { inbound: T.thief!.b! }), 21);
refused("a fake token program", go(2, keeper, "keeper", fair + 1n, 100n * SOL, { spl: key() })); refused("a fake clock", go(2, keeper, "keeper", fair + 1n, 100n * SOL, { clock: key() }));
refused("spending someone else's tokens", go(0, thief, "thief", 10n * SOL, 0n, { pay: T.user!.a! }), 20);
refused("deposit in the wrong token", go(0, user, "user", 10n * SOL, 0n, { pay: T.user!.b! })); refused("withdraw paid with a different token", go(1, thief, "thief", 10n * SOL, 0n, { pay: T.thief!.b! }));
refused("withdraw with no hopSOL", go(1, thief, "thief", 10n * SOL, 0n)); refused("withdraw straight from the hopSOL reserve", go(1, thief, "thief", 10n * SOL, 0n, { outbound: vS, inbound: vA }));
refused("deposit below the asked minimum", go(0, user, "user", 10n * SOL, 12n * SOL), 24); refused("a dust deposit", go(0, user, "user", 10n, 0n), 23);
refused("an unknown instruction", go(7, user, "user", 1n, 0n));
// Random use: nobody ever gets out more than they put in, and the books match the tokens.
reset(); let seed = 5, moves = 0; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647; const start = 500n * SOL;
for (let i = 0; i < 1500; i++) { const q = rnd(), g = BigInt(Math.floor(rnd() * 2e10)) + 1n; const x = q < 0.4 ? go(0, user, "user", g, 0n) : q < 0.8 ? go(1, user, "user", g, 0n) : go(2, keeper, "keeper", (g * 12n) / 11n + 2n, g); if (!(x instanceof FailedTransactionMetadata)) moves++; }
// This small version only pays out of pool A, and the hops drain it, so count what is still held as hopSOL.
const k = book(), nav = (k.a * 12n) / 10n + (k.b * 11n) / 10n, held = bal(T.user!.s!), worth = (bal(T.user!.a!) * 12n) / 10n + (held * nav) / k.supply, put0 = (start * 12n) / 10n;
say(moves > 500 && book().b > 0n, `${moves} random moves went through`); say(worth - put0 < 5000n && put0 - worth < 5000n, `the user is ${worth - put0} lamports from where they started`);
say(k.a === bal(vA) && k.b === bal(vB) && k.supply === 1100n * SOL + held && 10n ** 17n - bal(vS) === held, "the books match the tokens held, to the lamport");
console.log(bad ? `${bad} FAILED` : "all passed"); process.exit(bad ? 1 : 0);
