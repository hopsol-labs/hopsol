import "./buffer";
import "@fontsource/marcellus";
import "@fontsource-variable/figtree";
import "./style.css";
import "./scene";
import { StrictMode, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import type { Adapter } from "@solana/wallet-adapter-base";
import { UnsafeBurnerWalletAdapter } from "@solana/wallet-adapter-unsafe-burner";
import { App } from "./App";
import { RPC, TEST } from "./net";

function Root() {
  // Phantom, Solflare, Backpack and others announce themselves. The throwaway wallet exists only in local development.
  const wallets = useMemo<Adapter[]>(() => (import.meta.env.DEV && (TEST || RPC.includes("127.0.0.1")) ? [new UnsafeBurnerWalletAdapter()] : []), []);
  return <ConnectionProvider endpoint={RPC}><WalletProvider wallets={wallets} autoConnect><App /></WalletProvider></ConnectionProvider>;
}
createRoot(document.getElementById("root")!).render(<StrictMode><Root /></StrictMode>);
