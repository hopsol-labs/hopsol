import { beforeEach, describe, expect, test } from "bun:test";
import { FailedTransactionMetadata, LiteSVM } from "./vm";
import { Keypair, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { AccountLayout, MintLayout, TOKEN_PROGRAM_ID, createAssociatedTokenAccountInstruction, createTransferInstruction } from "@solana/spl-token";
import { AUTHORITY, JUPITER, MARINADE, MINT, PROGRAM_DATA, PROGRAM_ID, VAULT, ata, decodeVault, errorIn, ixs, type Config } from "../sdk/client";

const SPL = new PublicKey("SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy");
const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const SOL = 1_000_000_000n, DAY = 86_400n, EPOCH = 900n;
const CONFIG: Config = { feeBps: 500, maxHopLossBps: 30, maxEpochLossBps: 40, capLamports: 10_000n * SOL };
const elf = await Bun.file("target/live/hopsol.so").bytes();

let svm: LiteSVM, admin: Keypair, keeper: Keypair, alice: Keypair, bob: Keypair, treasury: Keypair;
const pot = { publicKey: PublicKey.findProgramAddressSync([Buffer.from("pot")], JUPITER)[0] };
let A: PublicKey, B: PublicKey, C: PublicKey, sA: PublicKey, sB: PublicKey, sC: PublicKey;

function send(payer: Keypair, list: TransactionInstruction[], signers: Keypair[] = []) {
  svm.expireBlockhash();
  const tx = new Transaction().add(...list);
  tx.recentBlockhash = svm.latestBlockhash(); tx.feePayer = payer.publicKey;
  tx.sign(payer, ...signers);
  return svm.sendTransaction(tx);
}
function ok(payer: Keypair, ...list: TransactionInstruction[]) {
  const r = send(payer, list);
  if (r instanceof FailedTransactionMetadata) throw new Error(r.err().toString() + "\n" + r.meta().logs().join("\n"));
  return r;
}
function fails(name: string, payer: Keypair, ...list: TransactionInstruction[]) {
  const r = send(payer, list);
  if (!(r instanceof FailedTransactionMetadata)) throw new Error(`expected ${name}, but it went through`);
  expect(errorIn(r.meta().logs()) ?? r.meta().logs().join("\n")).toBe(name);
}
const put = (k: PublicKey, owner: PublicKey, data: Uint8Array) => svm.setAccount(k, { lamports: 10_000_000_000, owner, data, executable: false });
function mint(k: PublicKey, freezable = false, decimals = 9) {
  const d = Buffer.alloc(MintLayout.span);
  MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 10n ** 18n, decimals, isInitialized: true, freezeAuthorityOption: freezable ? 1 : 0, freezeAuthority: PublicKey.default }, d);
  put(k, TOKEN_PROGRAM_ID, d);
}
function tokens(m: PublicKey, owner: PublicKey, amount: bigint, at = ata(m, owner)) {
  const d = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode({ mint: m, owner, amount, delegateOption: 0, delegate: PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default }, d);
  put(at, TOKEN_PROGRAM_ID, d);
  return at;
}
const bal = (m: PublicKey, owner: PublicKey) => { const a = svm.getAccount(ata(m, owner)); return a ? AccountLayout.decode(a.data).amount : 0n; };
function pool(state: PublicKey, m: PublicKey, rate: number, epoch = EPOCH, owner = SPL) {
  const d = Buffer.alloc(611); d[0] = 1; m.toBuffer().copy(d, 162);
  d.writeBigUInt64LE(BigInt(Math.round(rate * 1e15)), 258); d.writeBigUInt64LE(10n ** 15n, 266); d.writeBigUInt64LE(epoch, 274);
  put(state, owner, d);
}
const vault = () => decodeVault(svm.getAccount(VAULT)!.data);
const supply = () => MintLayout.decode(svm.getAccount(MINT)!.data).supply;
function clock(epoch: bigint, addSecs = 0n) { const c = svm.getClock(); c.epoch = epoch; c.unixTimestamp += addSecs; svm.setClock(c); }
const near = (a: bigint, b: bigint, by = 5n) => { const d = a > b ? a - b : b - a; if (d > by) throw new Error(`${a} is not within ${by} of ${b}`); };

const swapMetas = (from: PublicKey, to: PublicKey) => [
  { pubkey: AUTHORITY, isSigner: false, isWritable: false }, { pubkey: ata(from, AUTHORITY), isSigner: false, isWritable: true },
  { pubkey: ata(to, AUTHORITY), isSigner: false, isWritable: true }, { pubkey: ata(from, pot.publicKey), isSigner: false, isWritable: true },
  { pubkey: ata(to, pot.publicKey), isSigner: false, isWritable: true }, { pubkey: pot.publicKey, isSigner: false, isWritable: false },
  { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
];
const swapData = (inn: bigint, out: bigint, mode = 0) => { const d = Buffer.alloc(17); d[0] = mode; d.writeBigUInt64LE(inn, 1); d.writeBigUInt64LE(out, 9); return d; };

beforeEach(() => {
  svm = new LiteSVM();
  [admin, keeper, alice, bob, treasury] = Array.from({ length: 5 }, () => Keypair.generate()) as any;
  for (const k of [admin, keeper, alice, bob]) svm.airdrop(k.publicKey, 100n * SOL);
  svm.addProgramFromFile(JUPITER, "target/live/mock_swap.so");
  // load hopsol the way mainnet does, with an upgrade authority
  const pd = Buffer.alloc(45 + elf.length); pd.writeUInt32LE(3, 0); pd[12] = 1; admin.publicKey.toBuffer().copy(pd, 13); pd.set(elf, 45);
  put(PROGRAM_DATA, LOADER, pd);
  const pr = Buffer.alloc(36); pr.writeUInt32LE(2, 0); PROGRAM_DATA.toBuffer().copy(pr, 4);
  svm.setAccount(PROGRAM_ID, { lamports: 1e9, owner: LOADER, data: pr, executable: true });
  clock(EPOCH, 1_800_000_000n);

  [A, B, C, sA, sB, sC] = Array.from({ length: 6 }, () => Keypair.generate().publicKey) as any;
  for (const m of [A, B, C]) { mint(m); tokens(m, pot.publicKey, 10n ** 15n); for (const u of [alice, bob]) tokens(m, u.publicKey, 1000n * SOL); }
  pool(sA, A, 1.25); pool(sB, B, 1.1); pool(sC, C, 1.4);
  ok(admin, ixs.initialize(admin.publicKey, keeper.publicKey, treasury.publicKey, CONFIG));
  ok(admin, ixs.addPool(admin.publicKey, A, sA), ixs.addPool(admin.publicKey, B, sB), ixs.addPool(admin.publicKey, C, sC));
  for (const u of [alice, bob]) ok(u, createAssociatedTokenAccountInstruction(u.publicKey, ata(MINT, u.publicKey), u.publicKey, MINT));
});
const deposit = (u: Keypair, n: bigint, min = 0n) => ixs.deposit(u.publicKey, vault(), n, min);
const hop = (from: number, to: number, inn: bigint, out: bigint, mode = 0, max = inn) => {
  const v = vault(); return ixs.hop(keeper.publicKey, v, from, to, max, swapMetas(v.pools[from]!.mint, v.pools[to]!.mint), swapData(inn, out, mode));
};
const wait = () => clock(EPOCH, DAY + 1n);

describe("setup", () => {
  test("only the upgrade authority can initialize", () => {
    svm.setAccount(VAULT, { lamports: 0, owner: PublicKey.default, data: new Uint8Array(), executable: false });
    svm.setAccount(MINT, { lamports: 0, owner: PublicKey.default, data: new Uint8Array(), executable: false });
    fails("Unauthorized", alice, ixs.initialize(alice.publicKey, alice.publicKey, Keypair.generate().publicKey, CONFIG));
  });
  test("fees and loss limits have hard ceilings", () => {
    for (const bad of [{ feeBps: 1001 }, { maxHopLossBps: 51 }, { maxEpochLossBps: 51 }])
      fails("BadConfig", admin, ixs.setConfig(admin.publicKey, { ...CONFIG, ...bad }));
  });
  test("strangers cannot use admin or keeper powers", () => {
    const a = alice.publicKey;
    for (const i of [ixs.setConfig(a, CONFIG), ixs.setKeeper(a, a), ixs.setPaused(a, true), ixs.proposeAdmin(a, a), ixs.setPoolEnabled(a, 0, false), ixs.setTarget(a, 0)])
      fails("Unauthorized", alice, i);
    fails("Unauthorized", alice, ixs.acceptAdmin(a));
  });
  test("admin hand-over takes two steps", () => {
    ok(admin, ixs.proposeAdmin(admin.publicKey, bob.publicKey));
    expect(vault().admin.equals(admin.publicKey)).toBe(true);
    ok(bob, ixs.acceptAdmin(bob.publicKey));
    fails("Unauthorized", admin, ixs.setPaused(admin.publicKey, true));
  });
  test("fake pools are refused", () => {
    const m = Keypair.generate().publicKey, s = Keypair.generate().publicKey; mint(m);
    pool(s, m, 1.2, EPOCH, alice.publicKey); fails("BadPoolState", admin, ixs.addPool(admin.publicKey, m, s));
    pool(s, A, 1.2); fails("BadPoolState", admin, ixs.addPool(admin.publicKey, m, s));
    pool(s, m, 50); fails("BadPoolState", admin, ixs.addPool(admin.publicKey, m, s));
    pool(s, m, 1.2, EPOCH, MARINADE); fails("BadPoolState", admin, ixs.addPool(admin.publicKey, m, s));
    fails("DuplicatePool", admin, ixs.addPool(admin.publicKey, A, sA));
  });
  test("a new pool must wait 24 hours, and again after being switched off", () => {
    fails("PoolNotReady", keeper, ixs.setTarget(keeper.publicKey, 1));
    wait(); ok(keeper, ixs.setTarget(keeper.publicKey, 1));
    ok(admin, ixs.setPoolEnabled(admin.publicKey, 1, false)); fails("PoolNotReady", alice, deposit(alice, SOL));
    ok(admin, ixs.setPoolEnabled(admin.publicKey, 1, true)); fails("PoolNotReady", alice, deposit(alice, SOL));
    wait(); ok(alice, deposit(alice, SOL));
  });
});

describe("deposit and withdraw", () => {
  test("first deposit is priced 1:1 in SOL, and a round trip gives everything back", () => {
    ok(alice, deposit(alice, 100n * SOL));
    expect(bal(MINT, alice.publicKey)).toBe(125n * SOL);
    ok(alice, ixs.withdraw(alice.publicKey, vault(), 125n * SOL));
    expect(bal(A, alice.publicKey)).toBe(1000n * SOL);
    expect(vault().pools[0]!.balance).toBe(0n); expect(supply()).toBe(0n);
  });
  test("a later depositor does not dilute the first or gain from their profit", () => {
    ok(alice, deposit(alice, 100n * SOL)); pool(sA, A, 1.375); // +10%
    ok(bob, deposit(bob, 100n * SOL));
    const b = bal(MINT, bob.publicKey); ok(bob, ixs.withdraw(bob.publicKey, vault(), b));
    near(bal(A, bob.publicKey), 1000n * SOL); expect(bal(A, bob.publicKey) <= 1000n * SOL).toBe(true);
  });
  test("tokens sent straight to the vault do not move the price", () => {
    ok(alice, deposit(alice, SOL));
    ok(bob, createTransferInstruction(ata(A, bob.publicKey), ata(A, AUTHORITY), bob.publicKey, 900n * SOL));
    ok(bob, deposit(bob, SOL)); expect(bal(MINT, bob.publicKey)).toBe(bal(MINT, alice.publicKey));
  });
  test("limits: minimum, cap and slippage", () => {
    fails("TooSmall", alice, deposit(alice, 1000n));
    fails("Slippage", alice, deposit(alice, SOL, 2n * SOL));
    ok(admin, ixs.setConfig(admin.publicKey, { ...CONFIG, capLamports: SOL })); fails("CapReached", alice, deposit(alice, SOL));
    ok(admin, ixs.setConfig(admin.publicKey, { ...CONFIG, capLamports: 2n ** 64n - 1n })); ok(alice, deposit(alice, SOL)); // no cap, as at launch
  });
  test("a deposit that would round to a handful of shares is refused", () => {
    ok(alice, deposit(alice, SOL)); const a = svm.getAccount(MINT)!, d = Buffer.from(a.data); d.writeBigUInt64LE(100n, 36); svm.setAccount(MINT, { ...a, data: d });
    fails("Slippage", bob, deposit(bob, SOL)); // each share is now worth 0.0125 SOL, so 100 shares could lose 1% to rounding
  });
  test("stale pool books are refused for deposits, but you can still leave", () => {
    ok(alice, deposit(alice, SOL)); clock(EPOCH + 1n);
    fails("StalePool", alice, deposit(alice, SOL)); ok(alice, ixs.withdraw(alice.publicKey, vault(), SOL));
  });
  test("pausing stops deposits and hops, never withdrawals", () => {
    ok(alice, deposit(alice, 100n * SOL)); wait(); ok(admin, ixs.setPaused(admin.publicKey, true));
    fails("Paused", alice, deposit(alice, SOL)); fails("Paused", keeper, hop(0, 1, SOL, SOL)); ok(alice, ixs.withdraw(alice.publicKey, vault(), SOL));
  });
  test("nobody can withdraw with someone else's shares or swap in wrong accounts", () => {
    ok(alice, deposit(alice, 10n * SOL));
    const i = ixs.withdraw(bob.publicKey, vault(), SOL); i.keys[4]!.pubkey = ata(MINT, alice.publicKey);
    const r = send(bob, [i]); expect(r instanceof FailedTransactionMetadata).toBe(true);
    const j = ixs.withdraw(alice.publicKey, vault(), SOL); j.keys.splice(6, 2); fails("WrongAccounts", alice, j);
    const k = deposit(alice, SOL); k.keys.pop(); fails("WrongAccounts", alice, k);
  });
});

describe("fees", () => {
  test("5% of gains, once, and never on deposits", () => {
    ok(alice, deposit(alice, 100n * SOL)); ok(bob, ixs.accrue(vault())); expect(bal(MINT, treasury.publicKey)).toBe(0n);
    pool(sA, A, 1.375); ok(bob, ixs.accrue(vault()));
    const fee = bal(MINT, treasury.publicKey); // gain 12.5 SOL, so the fee is worth 0.625
    near((fee * 1375n * SOL) / 10n / supply(), 625_000_000n);
    ok(bob, ixs.accrue(vault())); expect(bal(MINT, treasury.publicKey)).toBe(fee);
  });
  test("no fee while recovering from a loss", () => {
    ok(alice, deposit(alice, 100n * SOL)); pool(sA, A, 1.2); ok(bob, ixs.accrue(vault()));
    pool(sA, A, 1.25); ok(bob, ixs.accrue(vault())); expect(bal(MINT, treasury.publicKey)).toBe(0n);
  });
});

describe("hopping", () => {
  beforeEach(() => { ok(alice, deposit(alice, 88n * SOL)); wait(); }); // worth 110 SOL = 100 B
  test("moves the vault and keeps everyone's share", () => {
    ok(keeper, hop(0, 1, 88n * SOL, 99_900_000_000n)); const v = vault();
    expect(v.pools[0]!.balance).toBe(0n); expect(v.pools[1]!.balance).toBe(99_900_000_000n); expect(v.hops).toBe(1n);
    ok(alice, ixs.withdraw(alice.publicKey, v, supply())); expect(bal(B, alice.publicKey)).toBe(1099_900_000_000n);
  });
  test("a part hop pays withdrawals from both pools", () => {
    ok(keeper, hop(0, 1, 44n * SOL, 50n * SOL)); ok(alice, ixs.withdraw(alice.publicKey, vault(), supply() / 2n));
    expect(bal(A, alice.publicKey)).toBe(934n * SOL); expect(bal(B, alice.publicKey)).toBe(1025n * SOL);
  });
  test("an expensive hop is refused", () => { fails("HopTooExpensive", keeper, hop(0, 1, 88n * SOL, 99_600_000_000n)); fails("HopTooExpensive", keeper, hop(0, 1, 88n * SOL, 0n)); });
  test("many small losses hit the epoch budget, which resets next epoch", () => {
    ok(keeper, hop(0, 1, 88n * SOL, 99_750_000_000n)); const back = (99_750_000_000n * 11n * 9975n) / (125_000n * 1n) ;
    fails("BudgetSpent", keeper, hop(1, 0, 99_750_000_000n, back));
    clock(EPOCH + 1n); pool(sA, A, 1.25, EPOCH + 1n); pool(sB, B, 1.1, EPOCH + 1n); ok(keeper, hop(1, 0, 99_750_000_000n, back));
  });
  test("a big short deposit cannot stretch the epoch budget", () => {
    ok(keeper, hop(0, 1, 88n * SOL, 99_750_000_000n)); // 0.25% of the 0.40% is gone
    ok(bob, deposit(bob, 900n * SOL)); // the vault now looks ten times bigger
    fails("BudgetSpent", keeper, hop(0, 1, 900n * SOL, (900n * SOL * 125n * 9975n) / 1_100_000n));
  });
  test("the swap cannot take more than the keeper allowed", () => fails("UnsafeSwap", keeper, hop(0, 1, 44n * SOL, 60n * SOL, 0, 40n * SOL)));
  test("the swap cannot leave an approval behind", () => fails("UnsafeSwap", keeper, hop(0, 1, 88n * SOL, 100n * SOL, 1)));
  test("the swap cannot be shown the vault's other holdings", () => {
    const v = vault(); const metas = [...swapMetas(A, B), { pubkey: ata(C, AUTHORITY), isSigner: false, isWritable: true }];
    fails("UnsafeSwap", keeper, ixs.hop(keeper.publicKey, v, 0, 1, SOL, metas, swapData(SOL, 2n * SOL)));
  });
  test("the output must land in the vault, not with the keeper", () => {
    tokens(B, keeper.publicKey, 0n); const v = vault(), i = ixs.hop(keeper.publicKey, v, 0, 1, SOL, swapMetas(A, B), swapData(SOL, 2n * SOL));
    i.keys[4]!.pubkey = ata(B, keeper.publicKey); const r = send(keeper, [i]); expect(r instanceof FailedTransactionMetadata).toBe(true);
    const m = swapMetas(A, B); m[2]!.pubkey = ata(B, keeper.publicKey); fails("HopTooExpensive", keeper, ixs.hop(keeper.publicKey, v, 0, 1, SOL, m, swapData(SOL, 2n * SOL)));
  });
  test("only the keeper hops, and only through Jupiter", () => {
    const i = hop(0, 1, SOL, 2n * SOL); i.keys[0]!.pubkey = alice.publicKey; fails("Unauthorized", alice, i);
    const j = hop(0, 1, SOL, 2n * SOL); j.keys[5]!.pubkey = TOKEN_PROGRAM_ID; fails("WrongAccounts", keeper, j);
  });
});

test("random deposits, gains, hops and exits never pay out more than the vault holds", () => {
  let seed = 7; const rnd = (n: number) => (seed = Number((BigInt(seed) * 1103515245n + 12345n) % 2147483648n), (seed >>> 12) % n);
  wait(); let ra = 1.25, rb = 1.1, held = 0, n = 0;
  for (let i = 0; i < 150; i++) {
    const u = rnd(2) ? alice : bob, k = rnd(4);
    if (k === 0) { const v = vault(); if (v.pools[v.target]!.balance < 500n * SOL && bal(v.pools[v.target]!.mint, u.publicKey) > 20n * SOL) { ok(u, deposit(u, BigInt(1e8 + rnd(1000) * 1e7 + rnd(9999)))); n++; } }
    if (k === 1) { const s = bal(MINT, u.publicKey); if (s > 1000n) { ok(u, ixs.withdraw(u.publicKey, vault(), rnd(5) ? s / 3n : s)); n++; } }
    if (k === 2) { ra *= 1 + rnd(100) / 1e5; rb *= 1 + rnd(100) / 1e5; pool(sA, A, ra); pool(sB, B, rb); }
    if (k === 3) { const x = vault().pools[held]!.balance; if (x > SOL) { const r = held ? rb / ra : ra / rb; ok(keeper, hop(held, 1 - held, x, BigInt(Math.floor(Number(x) * r)))); held = 1 - held; ok(keeper, ixs.setTarget(keeper.publicKey, held)); n++; } }
    const v = vault(); expect(bal(A, AUTHORITY)).toBe(v.pools[0]!.balance); expect(bal(B, AUTHORITY)).toBe(v.pools[1]!.balance);
  }
  expect(n).toBeGreaterThan(40); expect(vault().hops > 10n).toBe(true);
  for (const u of [alice, bob, treasury]) { const s = bal(MINT, u.publicKey); if (!s) continue; if (u === treasury) { svm.airdrop(u.publicKey, SOL); tokens(A, u.publicKey, 0n); tokens(B, u.publicKey, 0n); } ok(u, ixs.withdraw(u.publicKey, vault(), s)); }
  expect(supply()).toBe(0n); expect(vault().pools.every((p) => p.balance === 0n)).toBe(true);
});

/** Anchor used to check accounts for us. Now we do it by hand, so attack every account of every instruction. */
describe("hand-written checks", () => {
  const clone = (k: PublicKey, change: (d: Buffer) => void = () => {}, owner?: PublicKey) => {
    const a = svm.getAccount(k), to = Keypair.generate().publicKey; if (!a) return to;
    const d = Buffer.from(a.data); change(d); svm.setAccount(to, { ...a, data: d, owner: owner ?? a.owner }); return to;
  };
  const programs = new Set([TOKEN_PROGRAM_ID.toBase58(), "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", PublicKey.default.toBase58()]);
  /** `free` lists accounts the caller may choose: replacing those is allowed to work. */
  function attack(name: string, signer: Keypair, make: () => TransactionInstruction, free: number[] = []) {
    const n = make().keys.length;
    for (let i = 0; i < n; i++) {
      const k = make().keys[i]!; if (free.includes(i) || programs.has(k.pubkey.toBase58())) continue;
      const program = svm.getAccount(k.pubkey)?.executable;
      const fakes = [Keypair.generate().publicKey, ...(program ? [] : [clone(k.pubkey), clone(k.pubkey, () => {}, alice.publicKey)]), ...make().keys.map((x) => x.pubkey).filter((x) => !x.equals(k.pubkey))];
      for (const f of fakes) {
        const t = make(); t.keys[i]!.pubkey = f; t.keys[i]!.isSigner = f.equals(signer.publicKey);
        const before = Buffer.from(svm.getAccount(VAULT)?.data ?? []), r = send(signer, [t]);
        if (!(r instanceof FailedTransactionMetadata)) throw new Error(`${name}: account ${i} accepted a fake`);
        expect(before.equals(Buffer.from(svm.getAccount(VAULT)?.data ?? []))).toBe(true);
      }
      if (k.isSigner && !signer.publicKey.equals(bob.publicKey)) { const t = make(); t.keys[i]!.isSigner = false; expect(send(bob, [t]) instanceof FailedTransactionMetadata).toBe(true); }
    }
    for (let i = 0; i < n; i++) { const t = make(); t.keys.splice(i, 1); if (!free.includes(i)) expect(send(signer, [t]) instanceof FailedTransactionMetadata).toBe(true); }
    const real = make(); if (real.data[0] !== 9) for (const data of [real.data.subarray(0, -1), Buffer.concat([real.data, Buffer.from([0])])]) { const t = make(); t.data = data; expect(send(signer, [t]) instanceof FailedTransactionMetadata).toBe(true); }
    ok(signer, make()); // and the honest version works
  }
  test("initialize", () => {
    for (const k of [VAULT, MINT]) svm.setAccount(k, { lamports: 0, owner: PublicKey.default, data: new Uint8Array(), executable: false });
    const t = Keypair.generate().publicKey; svm.airdrop(MINT, 5_000_000n); svm.airdrop(VAULT, SOL); // strangers may send SOL there first
    attack("initialize", admin, () => ixs.initialize(admin.publicKey, keeper.publicKey, t, CONFIG));
    expect(send(admin, [ixs.initialize(admin.publicKey, alice.publicKey, t, CONFIG)]) instanceof FailedTransactionMetadata).toBe(true);
    const v = vault(); expect(v.keeper.equals(keeper.publicKey) && v.treasury.equals(ata(MINT, t)) && v.config.capLamports === CONFIG.capLamports && v.config.feeBps === 500).toBe(true);
  });
  test("add a pool", () => { const m = Keypair.generate().publicKey, s = Keypair.generate().publicKey; mint(m); pool(s, m, 1.2); attack("addPool", admin, () => ixs.addPool(admin.publicKey, m, s), [5]); /* 5: a byte-for-byte twin of a real pool, owned by the stake pool program, cannot exist on mainnet; fakes are tested above */ expect(vault().pools[3]!.tokens.equals(ata(m, AUTHORITY))).toBe(true); });
  test("settings", () => {
    attack("setKeeper", admin, () => ixs.setKeeper(admin.publicKey, keeper.publicKey)); attack("setPaused", admin, () => ixs.setPaused(admin.publicKey, false));
    attack("setConfig", admin, () => ixs.setConfig(admin.publicKey, CONFIG)); attack("setPoolEnabled", admin, () => ixs.setPoolEnabled(admin.publicKey, 1, true));
    attack("setTarget", keeper, () => ixs.setTarget(keeper.publicKey, 0)); attack("proposeAdmin", admin, () => ixs.proposeAdmin(admin.publicKey, alice.publicKey)); attack("acceptAdmin", alice, () => ixs.acceptAdmin(alice.publicKey));
  });
  test("deposit, accrue and withdraw", () => {
    ok(bob, deposit(bob, 10n * SOL)); wait();
    attack("deposit", alice, () => deposit(alice, SOL), [5, 7]); // 5 and 7: which of your own accounts pays, and who gets the hopSOL, is your choice
    pool(sA, A, 1.3); attack("accrue", bob, () => ixs.accrue(vault()));
    attack("withdraw", alice, () => ixs.withdraw(alice.publicKey, vault(), SOL), [4, 7]); // 4 and 7: so is which of your accounts burns hopSOL and where the payout goes
  });
  test("hop", () => { ok(alice, deposit(alice, 88n * SOL)); wait(); attack("hop", keeper, () => hop(0, 1, 88n * SOL, 100n * SOL), [11, 12]); }); // 11 and 12: the exchange's own side of the swap
  test("junk instructions are refused", () => {
    for (const data of [[], [13], [255, 1, 2], [3, 2]]) expect(send(admin, [new TransactionInstruction({ programId: PROGRAM_ID, keys: ixs.setPaused(admin.publicKey, true).keys, data: Buffer.from(data) })]) instanceof FailedTransactionMetadata).toBe(true);
    expect(vault().paused).toBe(false);
  });
  test("tokens that can be frozen, or have other decimals, are refused", () => {
    for (const [f, d] of [[true, 9], [false, 6]] as const) { const m = Keypair.generate().publicKey, s = Keypair.generate().publicKey; mint(m, f, d); pool(s, m, 1.2); fails("BadPoolState", admin, ixs.addPool(admin.publicKey, m, s)); }
  });
  test("64 pools fit, but only 6 may hold funds, and a full exit from 6 fits in one transaction", () => {
    for (let i = 3; i < 64; i++) { const m = Keypair.generate().publicKey, s = Keypair.generate().publicKey; mint(m); pool(s, m, 1.25); tokens(m, pot.publicKey, 10n ** 15n); ok(admin, ixs.addPool(admin.publicKey, m, s)); }
    const m = Keypair.generate().publicKey, s = Keypair.generate().publicKey; mint(m); pool(s, m, 1.2); fails("TooManyPools", admin, ixs.addPool(admin.publicKey, m, s));
    ok(alice, deposit(alice, 80n * SOL)); wait();
    for (const to of [63, 62, 61, 60, 59]) ok(keeper, hop(0, to, 10n * SOL, 10n * SOL));
    fails("TooManyPools", keeper, hop(0, 58, 10n * SOL, 10n * SOL));
    const v = vault(), held = v.pools.filter((p) => p.balance > 0n); expect(held.length).toBe(6);
    ok(alice, ...held.slice(1).map((p) => createAssociatedTokenAccountInstruction(alice.publicKey, ata(p.mint, alice.publicKey), alice.publicKey, p.mint)), ixs.withdraw(alice.publicKey, v, supply()));
    expect(vault().pools.every((p) => p.balance === 0n)).toBe(true); expect(supply()).toBe(0n);
  });
});
test("the cost of each step is printed", () => {
  const cu = (l: string, p: Keypair, i: TransactionInstruction) => console.log(`  ${l}: ${ok(p, i).computeUnitsConsumed()} compute units`);
  cu("deposit", alice, deposit(alice, 88n * SOL)); wait(); cu("hop (without Jupiter's own work)", keeper, hop(0, 1, 88n * SOL, 100n * SOL)); tokens(B, alice.publicKey, 0n); cu("withdraw", alice, ixs.withdraw(alice.publicKey, vault(), SOL));
});
