# sdk

Everything the website, the bot and the scripts share.

| File | What it does |
|---|---|
| `client.ts` | Addresses, reading the vault, one function per program instruction, error names |
| `flows.ts` | SOL to hopSOL and back, each in one transaction through Jupiter |
| `pools.json` | The staking pools that pass our checks, found by `scripts/find-pools.ts` |
| `devnet.ts` | The same flows on devnet, where Jupiter does not exist |

```ts
import { loadVault } from "./client";
import { depositSol } from "./flows";

const snapshot = await loadVault(connection);
const plan = await depositSol(connection, snapshot!, wallet.publicKey, 1_000_000_000n); // 1 SOL
// plan.tx is ready to sign, plan.minOut is the least hopSOL you get
```
