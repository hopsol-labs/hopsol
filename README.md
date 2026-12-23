# hopSOL

Deposit SOL, hold hopSOL. It sits in a strong Solana staking pool and hops to a better one only when the extra yield clearly beats the cost.

**Not audited and not launched. Don't use it with money you can't lose.**

| Folder | What it is |
|---|---|
| `programs/hopsol` | The Solana program, written with Pinocchio |
| `programs/mock-swap` | Fake Jupiter for tests. Never deploy it |
| `sdk` | Shared code: reading the vault, building transactions |
| `keeper` | The hopping rule, its backtest and the bot |
| `web` | The website: a 3D scroll story at `/` (`src/site`) and the deposit app at `/app` |
| `scripts` | Launch commands and local rehearsals |
| `archive/anchor` | The first version, written with Anchor. Kept for reference, not used |
| `brand/final` | Logo |

## What the program guarantees

- Values come from each staking pool's own account. There is no price oracle.
- The bot can only swap between listed pools, through Jupiter. After a swap, the program measures what really moved and undoes it if it lost too much.
- Hard limits: a hop can lose at most 0.5%, all hops in an epoch at most 0.5% of the vault, and the fee is at most 10% of gains.
- New pools wait 24 hours before they can hold funds. Tokens that anyone can freeze are refused.
- At most 6 pools hold funds at once, so a full withdrawal always fits in one or two transactions.
- Withdrawals need no price, bot or market, and cannot be paused.

What you still trust: whoever holds the upgrade key can replace the program. The admin can change settings inside the limits. The listed staking pools must be honest and sound.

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
2. Deploy with `.keys/program.json` as the program address. Back that file up; it is not in git.
3. `bun scripts/admin.ts init <keeper> <treasury>`, then `add-pools`. Commands only rehearse until you add `--live`.
4. Move the admin and upgrade keys to a multisig (`propose-admin`).
5. Turn the bot on. It is already installed on the server as `hopsol-keeper` (files in `keeper/server`), runs every six hours, and until launch only records pool rates; pools without public yields need 30 days of that. `init` needs its address as the keeper. Then add `--live` to `ExecStart`, put a private RPC address in `/etc/hopsol-keeper/env`, and send it a little SOL for fees.
   New version: `bun build keeper/run.ts --target=node --format=esm --outfile keeper.mjs`, copied to `/opt/hopsol-keeper/`. Log: `journalctl -u hopsol-keeper`.
6. Site: `cd web && bunx vite build && wrangler pages deploy --project-name hopsol`. The RPC address is the `RPC_UPSTREAM` secret on Cloudflare, used by `web/functions/rpc.ts`, so visitors never see the key.

It starts with no deposit cap and no fee. `admin.ts cap <SOL>` can set a cap later, `cap none` removes it.

## Devnet

The program is on devnet with two real test stake pools (`sdk/devnet.json`). Jupiter is not on devnet, so `sdk/devnet.ts` stakes straight into the pools and hops cannot be tested there. The app uses it at `/app/?net=devnet`.

    scripts/build.sh    # the one build we test and deploy: target/live/hopsol.so
    SO=target/live/hopsol.so RPC_URL=... ADMIN_KEY=... PROGRAM_KEY=.keys/program.json bun scripts/deploy.ts --live    # first deploy or upgrade
    RPC_URL=... ADMIN_KEY=... bun scripts/devnet-try.ts                                # deposit and withdraw with a throwaway wallet

The older v0 format is refused by devnet, and Solana CLI 3.0.13 cannot read the v3 one, which is why `scripts/deploy.ts` exists.

## Posts and videos

`web/studio` films the site's 3D scene for social posts: `films.ts` holds the videos, `cards.ts` the images, `score.ts` the music. With the dev server on port 5199:

    cd web/studio && node shoot.mjs ~/hopsol-posts/videos trailer-wide     # one film at a time, they need memory
    cd web/studio && node shoot.mjs ~/hopsol-posts/images cards

It needs `puppeteer-core`; set `PUPPETEER_FROM` to a file in a folder that has it. The `app` film also needs a recorded deposit in `.app/`, which is not in the repo.
