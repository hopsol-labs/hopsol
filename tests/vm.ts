/** The real Solana VM in memory. A thin layer over litesvm so the tests can use @solana/web3.js types. */
import * as vm from "litesvm/dist/internal.js";
import { PublicKey, Transaction } from "@solana/web3.js";
import { afterAll } from "bun:test";
export const FailedTransactionMetadata = vm.FailedTransactionMetadata;
export type AccountInfo = { lamports: number; owner: PublicKey; data: Uint8Array; executable: boolean };
/** With TWIN=other.so, a second VM gets everything the first one does, but runs that program instead. After each
 * transaction both must agree: the same error, or every account the same to the byte. */
const twin = process.env.TWIN ? await Bun.file(process.env.TWIN).bytes() : null;
const LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";
export const compared = { ok: 0, refused: 0, other: new Map<string, number>() };
class Both {
  a = new (vm as any).LiteSvm(); b = new (vm as any).LiteSvm();
  setSysvars() { this.a.setSysvars?.(); this.b.setSysvars?.(); }
  airdrop(k: any, n: any) { this.b.airdrop(k, n); return this.a.airdrop(k, n); }
  addProgramFromFile(k: any, p: string) { this.b.addProgramFromFile(k, p); this.a.addProgramFromFile(k, p); }
  setAccount(k: any, x: vm.Account) {
    let y = x; const d = x.data();
    if (new PublicKey(x.owner()).toBase58() === LOADER && d[0] === 3) { const e = Buffer.alloc(45 + twin!.length); e.set(d.subarray(0, 45)); e.set(twin!, 45); y = new vm.Account(x.lamports(), e, x.owner(), x.executable(), 0n); }
    this.a.setAccount(k, x); this.b.setAccount(k, y);
  }
  getAccount(k: any) { return this.a.getAccount(k); }
  latestBlockhash() { return this.a.latestBlockhash(); }
  expireBlockhash() { this.a.expireBlockhash(); this.b.expireBlockhash(); }
  getClock() { return this.a.getClock(); }
  setClock(c: any) { this.a.setClock(c); this.b.setClock(c); }
  sendLegacyTransaction(t: Uint8Array) {
    const x = this.a.sendLegacyTransaction(t), y = this.b.sendLegacyTransaction(t), bad = (r: any) => r instanceof vm.FailedTransactionMetadata;
    if (bad(x) !== bad(y)) throw new Error(`the two programs disagree: ${x} | ${y}\n${(bad(x) ? x : y).meta().logs().join("\n")}`);
    if (bad(x)) {
      const code = (r: any) => /custom program error: (\S+)|failed: (.*)/.exec(r.meta().logs().reverse().join("\n"))?.slice(1).find(Boolean) ?? r.err().toString();
      compared.refused++; const [m, n] = [code(x), code(y)]; if (m !== n) compared.other.set(`${m} | ${n}`, (compared.other.get(`${m} | ${n}`) ?? 0) + 1);
    } else compared.ok++;
    const show = (a: any) => a && [a.lamports(), new PublicKey(a.owner()).toBase58(), Buffer.from(a.data()).toString("hex")].join(" ");
    for (const { pubkey } of Transaction.from(t).compileMessage().accountKeys.map((pubkey) => ({ pubkey }))) {
      const [m, n] = [show(this.a.getAccount(pubkey.toBytes())), show(this.b.getAccount(pubkey.toBytes()))];
      if (m !== n && !m?.includes(LOADER)) throw new Error(`the two programs left ${pubkey} different`);
    }
    return x;
  }
}
if (twin) afterAll(() => console.log("both programs agree on", compared.ok, "accepted and", compared.refused, "refused transactions; different error for the same refusal:", [...compared.other]));
export class LiteSVM {
  private v: any = twin ? new Both() : new (vm as any).LiteSvm();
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
