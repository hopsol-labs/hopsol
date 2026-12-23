/** Everything the website, the keeper and the tests need to talk to the hopSOL program. */
import { BorshCoder, type Idl } from "@coral-xyz/anchor";
import BN from "bn.js";
import {
  AccountMeta, Connection, PublicKey, SystemProgram, TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import idl from "./hopsol.json";

export const PROGRAM_ID = new PublicKey((idl as any).address);
export const JUPITER = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
export const MARINADE = new PublicKey("MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD");
const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

const enc = new TextEncoder();
const pda = (s: string) => PublicKey.findProgramAddressSync([enc.encode(s)], PROGRAM_ID)[0];
export const VAULT = pda("vault");
export const AUTHORITY = pda("authority");
export const MINT_AUTHORITY = pda("mint_authority");
export const MINT = pda("mint");
export const PROGRAM_DATA = PublicKey.findProgramAddressSync([PROGRAM_ID.toBytes()], LOADER)[0];
export const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);

export type Config = { feeBps: number; maxHopLossBps: number; maxEpochLossBps: number; capLamports: bigint };
export type Pool = { mint: PublicKey; state: PublicKey; balance: bigint; activeAt: number; enabled: boolean };
export type Vault = {
  admin: PublicKey; pendingAdmin: PublicKey; keeper: PublicKey; mint: PublicKey; treasury: PublicKey;
  config: Config; paused: boolean; target: number; highWater: bigint; lossEpoch: bigint; epochLoss: bigint;
  hops: bigint; pools: Pool[];
};
export type Rate = { lamports: bigint; tokens: bigint; epoch: bigint | null };

export const coder = new BorshCoder(idl as unknown as Idl);
const big = (x: any) => BigInt(x.toString());

export function decodeVault(data: Uint8Array): Vault {
  const v: any = coder.accounts.decode("Vault", Buffer.from(data));
  return {
    admin: v.admin, pendingAdmin: v.pending_admin, keeper: v.keeper, mint: v.mint, treasury: v.treasury,
    config: {
      feeBps: v.config.fee_bps, maxHopLossBps: v.config.max_hop_loss_bps,
      maxEpochLossBps: v.config.max_epoch_loss_bps, capLamports: big(v.config.cap_lamports),
    },
    paused: v.paused, target: v.target, highWater: big(v.high_water), lossEpoch: big(v.loss_epoch),
    epochLoss: big(v.epoch_loss), hops: big(v.hops),
    pools: v.pools.map((p: any) => ({
      mint: p.mint, state: p.state, balance: big(p.balance), activeAt: Number(p.active_at), enabled: p.enabled,
    })),
  };
}

/** Same reading of the pool's books as programs/hopsol/src/pools.rs. */
export function decodeRate(owner: PublicKey, data: Uint8Array): Rate {
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (owner.equals(MARINADE)) return { lamports: d.getBigUint64(512, true), tokens: 1n << 32n, epoch: null };
  return { lamports: d.getBigUint64(258, true), tokens: d.getBigUint64(266, true), epoch: d.getBigUint64(274, true) };
}
export const valueOf = (r: Rate, amount: bigint) => (amount * r.lamports) / r.tokens;

const key = (pubkey: PublicKey, isWritable = false, isSigner = false): AccountMeta => ({ pubkey, isWritable, isSigner });
const ix = (name: string, args: object, keys: AccountMeta[]) =>
  new TransactionInstruction({ programId: PROGRAM_ID, keys, data: coder.instruction.encode(name, args) });
const bn = (x: bigint) => new BN(x.toString());
const cfg = (c: Config) => ({
  fee_bps: c.feeBps, max_hop_loss_bps: c.maxHopLossBps, max_epoch_loss_bps: c.maxEpochLossBps, cap_lamports: bn(c.capLamports),
});

/** Pool state accounts the program wants to see: every held pool, plus `also`, in list order. */
export const navAccounts = (v: Vault, also?: number) =>
  v.pools.filter((p, i) => p.balance > 0n || i === also).map((p) => key(p.state));

export const ixs = {
  initialize: (admin: PublicKey, keeper: PublicKey, treasuryOwner: PublicKey, config: Config) =>
    ix("initialize", { keeper, config: cfg(config) }, [
      key(admin, true, true), key(VAULT, true), key(AUTHORITY), key(MINT_AUTHORITY), key(MINT, true),
      key(treasuryOwner), key(ata(MINT, treasuryOwner), true), key(PROGRAM_ID), key(PROGRAM_DATA),
      key(TOKEN_PROGRAM_ID), key(ASSOCIATED_TOKEN_PROGRAM_ID), key(SystemProgram.programId),
    ]),
  setConfig: (admin: PublicKey, config: Config) => ix("set_config", { config: cfg(config) }, [key(admin, false, true), key(VAULT, true)]),
  setKeeper: (admin: PublicKey, keeper: PublicKey) => ix("set_keeper", { keeper }, [key(admin, false, true), key(VAULT, true)]),
  setPaused: (admin: PublicKey, paused: boolean) => ix("set_paused", { paused }, [key(admin, false, true), key(VAULT, true)]),
  proposeAdmin: (admin: PublicKey, next: PublicKey) => ix("propose_admin", { admin: next }, [key(admin, false, true), key(VAULT, true)]),
  acceptAdmin: (next: PublicKey) => ix("accept_admin", {}, [key(next, false, true), key(VAULT, true)]),
  setPoolEnabled: (admin: PublicKey, index: number, enabled: boolean) =>
    ix("set_pool_enabled", { index, enabled }, [key(admin, false, true), key(VAULT, true)]),
  addPool: (admin: PublicKey, lstMint: PublicKey, state: PublicKey) =>
    ix("add_pool", {}, [
      key(admin, true, true), key(VAULT, true), key(MINT), key(AUTHORITY), key(lstMint), key(state),
      key(ata(lstMint, AUTHORITY), true), key(TOKEN_PROGRAM_ID), key(ASSOCIATED_TOKEN_PROGRAM_ID), key(SystemProgram.programId),
    ]),
  setTarget: (keeper: PublicKey, index: number) => ix("set_target", { index }, [key(keeper, false, true), key(VAULT, true)]),
  hop: (keeper: PublicKey, v: Vault, from: number, to: number, maxIn: bigint, route: AccountMeta[], data: Uint8Array) => {
    const nav = navAccounts(v, to);
    return ix("hop", { from, to, max_in: bn(maxIn), nav_accounts: nav.length, data: Buffer.from(data) }, [
      key(keeper, false, true), key(VAULT, true), key(AUTHORITY),
      key(ata(v.pools[from]!.mint, AUTHORITY), true), key(ata(v.pools[to]!.mint, AUTHORITY), true), key(JUPITER),
      ...nav,
      // the vault authority signs inside the program, not on the outer transaction
      ...route.map((m) => ({ ...m, isSigner: false })),
    ]);
  },
  deposit: (user: PublicKey, v: Vault, amount: bigint, minShares: bigint) => {
    const lst = v.pools[v.target]!.mint;
    return ix("deposit", { amount: bn(amount), min_shares: bn(minShares) }, [
      key(user, false, true), key(VAULT, true), key(AUTHORITY), key(MINT_AUTHORITY), key(MINT, true), key(v.treasury, true),
      key(ata(lst, user), true), key(ata(lst, AUTHORITY), true), key(ata(MINT, user), true), key(TOKEN_PROGRAM_ID),
      ...navAccounts(v, v.target),
    ]);
  },
  withdraw: (user: PublicKey, v: Vault, shares: bigint) =>
    ix("withdraw", { shares: bn(shares) }, [
      key(user, false, true), key(VAULT, true), key(AUTHORITY), key(MINT, true), key(ata(MINT, user), true), key(TOKEN_PROGRAM_ID),
      ...v.pools.filter((p) => p.balance > 0n).flatMap((p) => [key(ata(p.mint, AUTHORITY), true), key(ata(p.mint, user), true)]),
    ]),
  accrue: (v: Vault) =>
    ix("accrue", {}, [key(VAULT, true), key(MINT_AUTHORITY), key(MINT, true), key(v.treasury, true), key(TOKEN_PROGRAM_ID), ...navAccounts(v)]),
};

export type Snapshot = { vault: Vault; rates: Rate[]; supply: bigint; nav: bigint; epoch: bigint };

/** Reads the whole vault in two calls. Returns null when it is not launched on this network. */
export async function loadVault(c: Connection): Promise<Snapshot | null> {
  const [va, ma] = await c.getMultipleAccountsInfo([VAULT, MINT]);
  if (!va || !ma) return null;
  const vault = decodeVault(va.data);
  const [states, info] = await Promise.all([c.getMultipleAccountsInfo(vault.pools.map((p) => p.state)), c.getEpochInfo()]);
  const rates = states.map((s, i) => {
    if (!s) throw new Error(`Pool account ${vault.pools[i]!.state.toBase58()} is missing`);
    return decodeRate(s.owner, s.data);
  });
  const nav = vault.pools.reduce((n, p, i) => n + valueOf(rates[i]!, p.balance), 0n);
  const supply = new DataView(ma.data.buffer, ma.data.byteOffset).getBigUint64(36, true);
  return { vault, rates, supply, nav, epoch: BigInt(info.epoch) };
}
