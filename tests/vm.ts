/** The real Solana VM in memory. A thin layer over litesvm so the tests can use @solana/web3.js types. */
import * as vm from "litesvm/dist/internal.js";
import { PublicKey, Transaction } from "@solana/web3.js";
export const FailedTransactionMetadata = vm.FailedTransactionMetadata;
export type AccountInfo = { lamports: number; owner: PublicKey; data: Uint8Array; executable: boolean };
export class LiteSVM {
  private v = new (vm as any).LiteSvm();
  constructor() { this.v.setSysvars?.(); }
  airdrop(k: PublicKey, n: bigint) { return this.v.airdrop(k.toBytes(), n); }
  addProgramFromFile(k: PublicKey, path: string) { this.v.addProgramFromFile(k.toBytes(), path); }
  setAccount(k: PublicKey, a: AccountInfo) { this.v.setAccount(k.toBytes(), new vm.Account(BigInt(a.lamports), a.data, a.owner.toBytes(), a.executable, 0n)); }
  getAccount(k: PublicKey): AccountInfo | null { const a = this.v.getAccount(k.toBytes()); return a && { lamports: Number(a.lamports()), owner: new PublicKey(a.owner()), data: a.data(), executable: a.executable() }; }
  latestBlockhash(): string { return this.v.latestBlockhash(); }
  expireBlockhash() { this.v.expireBlockhash(); }
  getClock() { return this.v.getClock(); }
  setClock(c: unknown) { this.v.setClock(c); }
  sendTransaction(t: Transaction): vm.TransactionMetadata | vm.FailedTransactionMetadata { return this.v.sendLegacyTransaction(t.serialize({ requireAllSignatures: false, verifySignatures: false })); }
}
