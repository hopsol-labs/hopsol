/** `/app/?net=devnet` is the same app on Solana's test network, where SOL has no value. */
export const TEST = new URLSearchParams(location.search).get("net") === "devnet";
export const RPC = import.meta.env.VITE_RPC_URL || `${location.origin}/rpc${TEST ? "-devnet" : ""}`;
