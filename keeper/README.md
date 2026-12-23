# keeper

The bot, and the rule it follows.

**The rule** (`strategy.ts`): judge each pool on its 30-day average yield. Hop only when 90 days of extra yield is worth at least 1.5 times what the move costs. Most days it stays where it is.

| File | What it does |
|---|---|
| `strategy.ts` | The rule itself, with tests next to it |
| `run.ts` | One pass: read yields, ask Jupiter for a price, hop or stay |
| `backtest.ts` | Replays the rule on past yields |
| `yields.ts`, `rates.ts` | Public yields from DefiLlama, and our own daily record for pools without them |
| `server` | systemd files to run it every six hours, shut off from the rest of the machine |

    bun keeper/backtest.ts
    RPC_URL=... KEEPER_KEY=path bun keeper/run.ts          # says what it would do
    RPC_URL=... KEEPER_KEY=path bun keeper/run.ts --live   # does it

The bot's key can only hop and choose the deposit pool. The program limits what a hop can lose, even if that key is stolen.
