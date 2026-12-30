<p align="center"><img src="web/public/og.jpg" alt="The hopSOL grasshopper on a glowing red thread in space" width="100%"></p>

<h1 align="center">hopSOL</h1>
<p align="center">Your SOL, hopping to better yield.<br><a href="https://hopsol.app">Website</a> · <a href="https://x.com/hopSOL_">X</a> · <a href="programs/hopsol">Program</a> · <a href="SECURITY.md">Security</a></p>

Solana has many staking pools, and the best paying one keeps changing. hopSOL is one token that sits in a strong pool and hops to a better one only when the extra yield clearly beats the cost of moving.

> **Status:** live on Solana mainnet since 31 December 2026, at [`DcPSicnVHinGjScWvT3dARJcnw5q1pyUtdMSnf2hTGK8`](https://solscan.io/account/DcPSicnVHinGjScWvT3dARJcnw5q1pyUtdMSnf2hTGK8). It has not had an outside audit, so only use what you can afford to lose.

## How it works

1. **Deposit.** Your SOL becomes the staking token the vault holds today, and you get hopSOL for its value.
2. **Hop.** A bot compares 30-day average yields. It moves only when 90 days of extra yield is worth at least 1.5 times the cost.
3. **Leave.** Burn hopSOL for your exact share of the vault, whenever you like.

## What the program guarantees

- **No price oracle.** Values come from each staking pool's own account.
- **The bot cannot take the money.** It can only swap between listed pools, through Jupiter. After each swap the program measures what really moved and undoes it if too much was lost.
- **Hard limits.** One hop can lose at most 0.5%, all hops in an epoch at most 0.5% of the vault, and the fee is at most 10% of gains. Nobody can raise these without upgrading the program.
- **No free trades.** Deposits close while the vault is between two pools, so nobody can swap one staking token for another at the holders' expense.
- **No surprises.** A pool added after the first deposit waits 24 hours before it can hold funds. Tokens that anyone can freeze are refused.
- **You can always leave.** Withdrawals need no price, bot or market, and cannot be paused.

**What you still trust:** whoever holds the upgrade key can replace the program. The admin can change settings inside the limits. The listed staking pools must be honest and sound.

## By the numbers

| | |
|---|---|
| Program size | 40,568 bytes, down from 455,920 in the first Anchor version |
| Deposit | about 5,900 compute units |
| Withdraw | 3,700 from one pool, 5,200 from two |
| Hop | about 22,500, plus Jupiter's own work |
| Tests | 54, including random attacks: thousands of hostile moves, broken instructions and a stolen bot key |

Both versions of the program get the same 9,227 test transactions and must agree on every one, down to each byte they store:

    TWIN=programs/hopsol-rat/target/deploy/hopsol_rat.so bun test tests/hopsol.test.ts

## What is where

| Folder | What it is |
|---|---|
| [`programs/hopsol-rat`](programs/hopsol-rat) | The Solana program, in Rattle with [rat-sdk](https://github.com/fwmu/rat-sdk). This is the one on mainnet |
| [`programs/hopsol`](programs/hopsol) | The same program in Rust and [Pinocchio](https://github.com/anza-xyz/pinocchio), kept to check the first against |
| [`sdk`](sdk) | Reads the vault and builds transactions (TypeScript) |
| [`keeper`](keeper) | The hopping rule, its backtest and the bot |
| [`web`](web) | The 3D website and the deposit app |
| [`tests`](tests) | Program tests on the real Solana VM, in memory |
| [`experiments/rootbit`](experiments/rootbit) | The same ideas tried in Rootbit |
| `scripts` | Build, launch and local rehearsals |
| `programs/mock-swap` | Fake Jupiter for tests. Never deploy it |
| `archive/anchor` | The first version, for reference only |

## Commands

    bun install
    scripts/build.sh && bun test tests keeper    # program and rule tests
    RPC_URL=... bun scripts/find-pools.ts        # search mainnet for pools that pass our rules
    bun keeper/backtest.ts                       # replay the rule on past yields
    bun run web                                  # website

Full rehearsal on a local copy of mainnet (needs surfpool 1.11 or newer, older ones cannot run Jupiter):

    surfpool start --no-tui --no-deploy -y --network mainnet
    bun scripts/local.ts && bun scripts/local-flows.ts
    VITE_RPC_URL=http://127.0.0.1:8899 bun run web

## Launch

1. Get the program audited.
2. Deploy with your program key. Keep keys in `.keys/`, which git ignores, and back them up.
3. `bun scripts/admin.ts init <keeper> <treasury>`, then `add-pools`. Commands only rehearse until you add `--live`.
4. Make the first deposit yourself. It leaves 0.001 SOL of shares with the treasury; never withdraw them.
5. Move the admin and upgrade keys to a multisig (`propose-admin`).
6. Turn the bot on (files in `keeper/server`): give it a private RPC address, a little SOL for fees and `--live`. Start its recording 30 days early, for pools without public yields.
7. Site: `cd web && bunx vite build && wrangler pages deploy --project-name hopsol`. The RPC address is the `RPC_UPSTREAM` secret on Cloudflare, used by `web/functions/rpc.ts`, so visitors never see the key.

It starts with no deposit cap and no fee. `admin.ts cap <SOL>` can set a cap later, `cap none` removes it.

## Devnet

The program is on devnet with two real test stake pools (`sdk/devnet.json`). Jupiter is not on devnet, so `sdk/devnet.ts` stakes straight into the pools and hops cannot be tested there. The app uses it at `/app/?net=devnet`.

    scripts/build.sh    # builds both versions: Rattle in target/launch/named.so, Pinocchio in target/live/hopsol.so
    SO=target/launch/named.so RPC_URL=... ADMIN_KEY=... PROGRAM_KEY=.keys/program.json bun scripts/deploy.ts --live    # first deploy or upgrade
    RPC_URL=... ADMIN_KEY=... bun scripts/devnet-try.ts                                # deposit and withdraw with a throwaway wallet

The older v0 format is refused by devnet, and Solana CLI 3.0.13 cannot read the v3 one, which is why `scripts/deploy.ts` exists.

## Licence

[MIT](LICENSE). The pool logos in `web/public/pools` belong to their projects.
