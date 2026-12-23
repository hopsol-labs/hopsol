import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { MINT, ata, loadVault, type Snapshot } from "../../sdk/client";
import { freshYields, savedYields, type Yields } from "./yields";

export function useYields(): Yields {
  const [y, set] = useState<Yields>(savedYields);
  useEffect(() => { let off = false; freshYields(y).then((n) => { if (n && !off) set(n); }); return () => { off = true; }; }, []);
  return y;
}

export type Live = { state: "loading" } | { state: "offline" } | { state: "unlaunched" } | { state: "live"; snap: Snapshot };
export function useVault() {
  const { connection } = useConnection(), { publicKey } = useWallet();
  const [live, setLive] = useState<Live>({ state: "loading" });
  const [sol, setSol] = useState<bigint | null>(null), [shares, setShares] = useState<bigint | null>(null);
  const refresh = useCallback(async () => {
    try {
      const snap = await loadVault(connection);
      setLive(snap ? { state: "live", snap } : { state: "unlaunched" });
    } catch { setLive((l) => (l.state === "live" ? l : { state: "offline" })); }
    if (!publicKey) { setSol(null); setShares(null); return; }
    try {
      const [bal, acc] = await Promise.all([connection.getBalance(publicKey), connection.getAccountInfo(ata(MINT, publicKey))]);
      setSol(BigInt(bal));
      setShares(acc ? new DataView(acc.data.buffer, acc.data.byteOffset).getBigUint64(64, true) : 0n);
    } catch { /* keep the last known balances */ }
  }, [connection, publicKey]);
  useEffect(() => { refresh(); const t = setInterval(refresh, 30_000); return () => clearInterval(t); }, [refresh]);
  return { live, sol, shares, refresh };
}

export function parseAmount(text: string): bigint | null {
  const m = text.trim().replace(",", ".").match(/^(\d*)(?:\.(\d{0,9})\d*)?$/);
  if (!m || (!m[1] && !m[2])) return null;
  return BigInt(m[1] || "0") * 1_000_000_000n + BigInt((m[2] ?? "").padEnd(9, "0"));
}
export const fmt = (x: bigint, d = 4) => (Number(x) / 1e9).toLocaleString("en-US", { maximumFractionDigits: d });
export const exact = (x: bigint) => `${x / 1_000_000_000n}.${(x % 1_000_000_000n).toString().padStart(9, "0")}`.replace(/\.?0+$/, "");
