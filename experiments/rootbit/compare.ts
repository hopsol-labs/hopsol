// Runs every build of book on the same inputs: bun experiments/rootbit/compare.ts name=path.so ...   (the first is the reference)
import { Keypair, Transaction, TransactionInstruction } from "@solana/web3.js";
import { FailedTransactionMetadata, LiteSVM } from "../../tests/vm";
const builds = process.argv.slice(2).map((a) => a.split("=") as [string, string]);
let seed = 11; const r = () => (seed = (seed * 48271) % 2147483647) / 2147483647, big = (lo: number, hi: number) => BigInt(Math.floor(Math.exp(Math.log(lo) + r() * (Math.log(hi) - Math.log(lo)))));
const cases = Array.from({ length: 5000 }, () => {
  const b = big(1e7, 1e15), tok = big(1e13, 1e16);
  return { st: [b, b + big(1, 1e13), tok + (tok * BigInt(Math.floor(r() * 90))) / 100n, tok, r() < 0.2 ? big(1e7, 1e15) : 10n ** 16n], am: [r() < 0.1 ? big(1, 1e6) : big(1e6, 1e13), r() < 0.1 ? big(1e6, 1e13) : 0n] };
});
const top = 2n ** 64n - 1n;
for (const st of [[0n, 5n, 3n, 2n, 9n], [9n, 5n, 3n, 0n, 9n], [top, top, top, 1n, top]]) cases.push({ st, am: [10n ** 9n, 0n] });
const pack = (x: bigint[]) => { const b = Buffer.alloc(x.length * 8); x.forEach((v, i) => b.writeBigUInt64LE(v, i * 8)); return b; };
const seen: string[][] = [];
for (const [name, file] of builds) {
  const v = new LiteSVM(), id = Keypair.generate().publicKey, u = Keypair.generate(), s = Keypair.generate().publicKey, cu: number[] = [], out: string[] = [];
  v.addProgramFromFile(id, file); v.airdrop(u.publicKey, 10n ** 12n);
  for (const c of cases) {
    v.setAccount(s, { lamports: 1e9, owner: id, data: pack(c.st), executable: false }); v.expireBlockhash();
    const t = new Transaction().add(new TransactionInstruction({ programId: id, keys: [{ pubkey: u.publicKey, isSigner: true, isWritable: false }, { pubkey: s, isSigner: false, isWritable: true }], data: pack(c.am) }));
    t.recentBlockhash = v.latestBlockhash(); t.feePayer = u.publicKey; t.sign(u); const x = v.sendTransaction(t);
    if (x instanceof FailedTransactionMetadata) out.push("refused"); else { cu.push(Number(x.computeUnitsConsumed())); out.push(Buffer.from(v.getAccount(s)!.data).toString("hex")); }
  }
  seen.push(out); console.log(name.padEnd(18), Bun.file(file).size, "bytes | average", Math.round(cu.reduce((a, b) => a + b, 0) / cu.length), "| worst", Math.max(...cu), "|", cu.length, "accepted | differs from the first on", out.filter((x, i) => x !== seen[0]![i]).length);
}
