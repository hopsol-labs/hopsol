/** Everything the website, the keeper and the tests need to talk to the hopSOL program. */
import {
  AccountMeta, Connection, PublicKey, SystemProgram, TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync,
} from "@solana/spl-token";

export const PROGRAM_ID = new PublicKey("DcPSicnVHinGjScWvT3dARJcnw5q1pyUtdMSnf2hTGK8");
export const JUPITER = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
export const MARINADE = new PublicKey("MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD");
export const METADATA = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

const enc = new TextEncoder();
const pda = (s: string) => PublicKey.findProgramAddressSync([enc.encode(s)], PROGRAM_ID)[0];
export const VAULT = pda("vault");
export const AUTHORITY = pda("authority");
export const MINT_AUTHORITY = pda("mint_authority");
export const MINT = pda("mint");
export const NAME_RECORD = PublicKey.findProgramAddressSync([enc.encode("metadata"), METADATA.toBytes(), MINT.toBytes()], METADATA)[0];
export const PROGRAM_DATA = PublicKey.findProgramAddressSync([PROGRAM_ID.toBytes()], LOADER)[0];
export const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);

export type Config = { feeBps: number; maxHopLossBps: number; maxEpochLossBps: number; capLamports: bigint };
export type Pool = { mint: PublicKey; state: PublicKey; tokens: PublicKey; balance: bigint; activeAt: number; enabled: boolean };
export type Vault = {
  admin: PublicKey; pendingAdmin: PublicKey; keeper: PublicKey; treasury: PublicKey;
  config: Config; paused: boolean; target: number; highWater: bigint; lossEpoch: bigint; epochLoss: bigint;
  hops: bigint; pools: Pool[];
};
export type Rate = { lamports: bigint; tokens: bigint; epoch: bigint | null };

/** Same names, same order as programs/hopsol/src/error.rs. The program answers 6000 + position. */
export const ERRORS = [
  "Math", "BadPoolState", "StalePool", "Unauthorized", "Paused", "BadConfig", "TooManyPools", "DuplicatePool", "NoSuchPool", "PoolNotReady",
  "WrongAccounts", "TooSmall", "Slippage", "CapReached", "HopTooExpensive", "BudgetSpent", "UnsafeSwap", "BadInstruction", "Rebalancing",
];
/** The name of the hopSOL error in a transaction's logs, or null when something else failed. */
export function errorIn(logs: string[] | null | undefined): string | null {
  for (const l of logs ?? []) {
    const m = l.match(/^Program (\w+) failed: custom program error: 0x([0-9a-f]+)$/);
    if (m && m[1] === PROGRAM_ID.toBase58()) return ERRORS[parseInt(m[2]!, 16) - 6000] ?? null;
  }
  return null;
}

/** Mirrors the fixed layout in programs/hopsol/src/state.rs. */
export function decodeVault(data: Uint8Array): Vault {
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength), u64 = (o: number) => d.getBigUint64(o, true), pk = (o: number) => new PublicKey(data.slice(o, o + 32));
  if (new TextDecoder().decode(data.slice(0, 8)) !== "hopSOLv1") throw new Error("Not a hopSOL vault");
  return {
    admin: pk(8), pendingAdmin: pk(40), keeper: pk(72), treasury: pk(104),
    config: { capLamports: u64(136), feeBps: d.getUint16(184, true), maxHopLossBps: d.getUint16(186, true), maxEpochLossBps: d.getUint16(188, true) },
    highWater: u64(144) + (u64(152) << 64n), lossEpoch: u64(160), epochLoss: u64(168), hops: u64(176),
    paused: d.getUint8(190) === 1, target: d.getUint8(191),
    pools: Array.from({ length: Number(u64(192)) }, (_, i) => {
      const o = 200 + i * 120;
      return { mint: pk(o), state: pk(o + 32), tokens: pk(o + 64), balance: u64(o + 96), activeAt: Number(d.getBigInt64(o + 104, true)), enabled: u64(o + 112) === 1n };
    }),
  };
}

/** Same reading of the pool's books as programs/hopsol/src/pools.rs. */
export function decodeRate(owner: PublicKey, data: Uint8Array): Rate {
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (owner.equals(MARINADE)) { const u = (o: number) => d.getBigUint64(o, true); return { lamports: u(376) + u(226) + u(568) + u(496) - u(528), tokens: u(504), epoch: null }; }
  return { lamports: d.getBigUint64(258, true), tokens: d.getBigUint64(266, true), epoch: d.getBigUint64(274, true) };
}
export const valueOf = (r: Rate, amount: bigint) => (amount * r.lamports) / r.tokens;

const key = (pubkey: PublicKey, isWritable = false, isSigner = false): AccountMeta => ({ pubkey, isWritable, isSigner });
type Part = PublicKey | Uint8Array | [bits: 8 | 16 | 64, value: number | bigint];
/** One byte for the instruction, then its values, little endian. */
function ix(op: number, parts: Part[], keys: AccountMeta[]) {
  const bytes = [op];
  for (const p of parts) {
    if (p instanceof PublicKey) bytes.push(...p.toBytes());
    else if (p instanceof Uint8Array) bytes.push(...p);
    else {
      const [bits, v] = p as [number, number | bigint], n = BigInt(v);
      if (n < 0n || n >> BigInt(bits)) throw new RangeError(`${v} does not fit in ${bits} bits`);
      for (let i = 0; i < bits; i += 8) bytes.push(Number((n >> BigInt(i)) & 255n));
    }
  }
  return new TransactionInstruction({ programId: PROGRAM_ID, keys, data: Buffer.from(bytes) });
}
const cfg = (c: Config): Part[] => [[16, c.feeBps], [16, c.maxHopLossBps], [16, c.maxEpochLossBps], [64, c.capLamports]];

/** Pool state accounts the program wants to see: every held pool, plus `also`, in list order. */
export const navAccounts = (v: Vault, also?: number) =>
  v.pools.filter((p, i) => p.balance > 0n || i === also).map((p) => key(p.state));

/** The program takes deposits only while the whole vault, but for 0.001 SOL, is in pool `i`, so nobody can trade between pools at book value. */
export const settledIn = (s: Pick<Snapshot, "vault" | "rates" | "nav">, i: number) => s.nav - valueOf(s.rates[i]!, s.vault.pools[i]!.balance) <= 1_000_000n;

export const ixs = {
  initialize: (admin: PublicKey, keeper: PublicKey, treasuryOwner: PublicKey, config: Config) =>
    ix(0, [keeper, ...cfg(config)], [
      key(admin, true, true), key(VAULT, true), key(MINT_AUTHORITY), key(MINT, true),
      key(treasuryOwner), key(ata(MINT, treasuryOwner), true), key(PROGRAM_DATA),
      key(TOKEN_PROGRAM_ID), key(ASSOCIATED_TOKEN_PROGRAM_ID), key(SystemProgram.programId),
    ]),
  setConfig: (admin: PublicKey, config: Config) => ix(1, cfg(config), [key(admin, false, true), key(VAULT, true)]),
  setKeeper: (admin: PublicKey, keeper: PublicKey) => ix(2, [keeper], [key(admin, false, true), key(VAULT, true)]),
  setPaused: (admin: PublicKey, paused: boolean) => ix(3, [[8, +paused]], [key(admin, false, true), key(VAULT, true)]),
  proposeAdmin: (admin: PublicKey, next: PublicKey) => ix(4, [next], [key(admin, false, true), key(VAULT, true)]),
  acceptAdmin: (next: PublicKey) => ix(5, [], [key(next, false, true), key(VAULT, true)]),
  setPoolEnabled: (admin: PublicKey, index: number, enabled: boolean) =>
    ix(7, [[8, index], [8, +enabled]], [key(admin, false, true), key(VAULT, true)]),
  addPool: (admin: PublicKey, lstMint: PublicKey, state: PublicKey) =>
    ix(6, [], [
      key(admin, true, true), key(VAULT, true), key(MINT), key(AUTHORITY), key(lstMint), key(state),
      key(ata(lstMint, AUTHORITY), true), key(TOKEN_PROGRAM_ID), key(ASSOCIATED_TOKEN_PROGRAM_ID), key(SystemProgram.programId),
    ]),
  /** Creates the token's name record in Metaplex. Once only; later edits go to Metaplex directly, signed by the admin. */
  nameToken: (admin: PublicKey, name: string, symbol: string, uri: string) => {
    const s = (x: string) => { const b = Buffer.from(x), n = Buffer.alloc(4); n.writeUInt32LE(b.length); return Buffer.concat([n, b]); };
    // no royalty, creators, collection or uses; may be edited later; no collection size
    const data = Buffer.concat([Buffer.from([33]), s(name), s(symbol), s(uri), Buffer.from([0, 0, 0, 0, 0, 1, 0])]);
    return ix(13, [data], [key(admin, true, true), key(VAULT), key(MINT), key(MINT_AUTHORITY), key(NAME_RECORD, true), key(SystemProgram.programId), key(METADATA)]);
  },
  setTarget: (keeper: PublicKey, index: number) => ix(8, [[8, index]], [key(keeper, false, true), key(VAULT, true)]),
  hop: (keeper: PublicKey, v: Vault, from: number, to: number, maxIn: bigint, route: AccountMeta[], data: Uint8Array) => {
    const nav = navAccounts(v, to);
    return ix(9, [[8, from], [8, to], [64, maxIn], [8, nav.length], data], [
      key(keeper, false, true), key(VAULT, true), key(AUTHORITY),
      key(ata(v.pools[from]!.mint, AUTHORITY), true), key(ata(v.pools[to]!.mint, AUTHORITY), true), key(JUPITER),
      ...nav,
      // the vault authority signs inside the program, not on the outer transaction
      ...route.map((m) => ({ ...m, isSigner: false })),
    ]);
  },
  deposit: (user: PublicKey, v: Vault, amount: bigint, minShares: bigint) => {
    const lst = v.pools[v.target]!.mint;
    return ix(10, [[64, amount], [64, minShares]], [
      key(user, false, true), key(VAULT, true), key(MINT_AUTHORITY), key(MINT, true), key(v.treasury, true),
      key(ata(lst, user), true), key(ata(lst, AUTHORITY), true), key(ata(MINT, user), true), key(TOKEN_PROGRAM_ID),
      ...navAccounts(v, v.target),
    ]);
  },
  withdraw: (user: PublicKey, v: Vault, shares: bigint) =>
    ix(11, [[64, shares]], [
      key(user, false, true), key(VAULT, true), key(AUTHORITY), key(MINT, true), key(ata(MINT, user), true), key(TOKEN_PROGRAM_ID),
      ...v.pools.filter((p) => p.balance > 0n).flatMap((p) => [key(ata(p.mint, AUTHORITY), true), key(ata(p.mint, user), true)]),
    ]),
  accrue: (v: Vault) =>
    ix(12, [], [key(VAULT, true), key(MINT_AUTHORITY), key(MINT, true), key(v.treasury, true), key(TOKEN_PROGRAM_ID), ...navAccounts(v)]),
};

export type Snapshot = { vault: Vault; rates: Rate[]; supply: bigint; nav: bigint; epoch: bigint };

/** Reads the whole vault in two calls. Returns null when it is not launched on this network. */
export async function loadVault(c: Connection): Promise<Snapshot | null> {
  const [va, ma] = await c.getMultipleAccountsInfo([VAULT, MINT]);
  if (!va || !ma) return null;
  const vault = decodeVault(va.data);
  const [states, info] = await Promise.all([c.getMultipleAccountsInfo(vault.pools.map((p) => p.state)), c.getEpochInfo()]);
  // A broken pool counts as worthless and out of date. It must not stop anyone from reading the vault and leaving.
  const none: Rate = { lamports: 0n, tokens: 1n, epoch: 0n };
  const rates = states.map((s) => { try { const r = s && decodeRate(s.owner, s.data); return r && r.tokens > 0n ? r : none; } catch { return none; } });
  const nav = vault.pools.reduce((n, p, i) => n + valueOf(rates[i]!, p.balance), 0n);
  const supply = new DataView(ma.data.buffer, ma.data.byteOffset).getBigUint64(36, true);
  return { vault, rates, supply, nav, epoch: BigInt(info.epoch) };
}
