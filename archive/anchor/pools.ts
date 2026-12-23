/** Staking pools hopSOL knows about. `llama` is the DefiLlama yield id. INF is only a yardstick: we do not hold it. */
export type PoolInfo = { symbol: string; name: string; mint: string; state: string; llama: string };
export const POOLS: PoolInfo[] = [
  { symbol: "jupSOL", name: "Jupiter", mint: "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v", state: "8VpRhuxa7sUUepdY3kQiTmX9rS5vx4WgaXiAnXq4KCtr", llama: "52bd72a7-9e81-4112-abb4-71673e8de9bf" },
  { symbol: "hSOL", name: "Helius", mint: "he1iusmfkpAdwvxLNGV8Y1iSbj4rUy6yMhEA3fotn9A", state: "3wK2g8ZdzAH8FJ7PKr2RcvGh7V9VYson5hrVsJM5Lmws", llama: "d7e101d6-8e6c-4348-9c5f-62398872a301" },
  { symbol: "jitoSOL", name: "Jito", mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", state: "Jito4APyf642JPZPx3hGc6WWJ8zPKtRbRs4P815Awbb", llama: "0e7d0722-9054-4907-8593-567b353c0900" },
  { symbol: "mSOL", name: "Marinade", mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", state: "8szGkuLTAux9XMgZ2vtY39jVSowEcpBfFfD8hXSEqdGC", llama: "b3f93865-5ec8-4662-90a0-11808e0aa2bd" },
  { symbol: "pSOL", name: "Phantom", mint: "pSo1f9nQXWgXibFtKf7NWYxb5enAM4qfP6UJSiXRQfL", state: "pSPcvR8GmG9aKDUbn9nbKYjkxt9hxMS7kF1qqKJaPqJ", llama: "7f5c2e8b-0428-431b-ba6e-571c38a57010" },
  { symbol: "dSOL", name: "Drift", mint: "Dso1bDeDjCQxTrWHqUUi63oBvV7Mdm6WaobLbQ7gnPQ", state: "9mhGNSPArRMHpLDMSmxAvuoizBqtBGqYdT8WGuqgxNdn", llama: "296651fc-25f6-4434-b8ec-17c2af9808da" },
  { symbol: "bSOL", name: "BlazeStake", mint: "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", state: "stk9ApL5HeVAwPLr3TLhDXdZS8ptVu7zp6ov8HFDuMi", llama: "387d6732-59f0-4ae0-8a88-aba75a5cbe4a" },
  { symbol: "vSOL", name: "The Vault", mint: "vSoLxydx6akxyMD9XEcPvGYNGq6Nn66oqVb3UkGkei7", state: "Fu9BYC6tWBo1KMKaP3CFoKfRhqv9akmy3DuYwnCyWiyC", llama: "8b46fdde-a5e4-4574-9926-6ba8047f4fca" },
];
export const INF_LLAMA = "3075a746-bdd1-4aac-bcd5-b035abee2622";
