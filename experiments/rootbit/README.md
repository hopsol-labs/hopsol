# Trying Rootbit

23 December 2026, Rootbit v3.4.0 against Pinocchio 0.9.3. An experiment only: hopSOL does not use it.

`book.root` and `pinocchio/` do the same job: value a deposit, work out its hopSOL and update the books. Both ran on the same 5,003 inputs in LiteSVM 1.6.5 and gave the same answer on every one, refusals included.

| | Size | Average compute | Worst |
|---|---|---|---|
| Rootbit 3.4.0 and 3.5.0 | 2,496 bytes | 380 | 425 |
| Pinocchio, built for speed | 9,216 bytes | 1,529 | 2,055 |
| Pinocchio, built for size | 13,304 bytes | 1,612 | 2,138 |

The Pinocchio version was written plainly, not tuned by hand. This is one small piece of maths, with no token transfers.

## Why today's design does not compile

- `hop.root`: a call to another program must be the last step. hopSOL has to check what arrived after the Jupiter swap, so the compiler refuses it.
- `withdraw.root`: burning hopSOL and then paying out is two calls. Refused for the same reason, in 3.4.0 and in 3.5.0.
- Rootbit calls itself experimental and unaudited, for disposable test accounts only.

## A design that does compile

Rootbit allows one exception: two classic token transfers in a row at the end. `exchange.root` (9,256 bytes, Rootbit 3.5.0) builds everything out of that shape, one token in and one token out:

- **Hop:** the bot swaps on Jupiter itself, then hands hopSOL the new token and gets the old one. The price is checked against the pools' own books before anything moves, so there is nothing to check afterwards. The bot needs its own SOL, or a flash loan, for the moment in between.
- **Deposit and withdraw:** hopSOL is minted once into a reserve and moved in and out of it, instead of minted and burned.

`bun exchange.ts exchange.so` runs it in the Solana VM: 27 checks, including wrong prices, fake pools, stale rates, strangers and 1,500 random moves. All pass. Deposit and withdraw took 3,201 units, a hop 3,268 to 4,244.

It is a sketch, not a replacement. It has two pools instead of 64 and pays withdrawals from one of them. It has no fee, pause, admin, setup or 24 hour wait for new pools, and it reads only the standard stake pool layout, so no Marinade. It has not been tried with a real Jupiter swap or a flash loan.

## Run it again

    git clone --branch v3.4.0 https://github.com/SrMessiSOL/rootbit.git     # needs Python 3.10 or later
    python3 rootbit/rootbit.py book.root -o book.so
    python3 rootbit/rootbit.py hop.root -o hop.so                          # refused
    cd pinocchio && cargo build-sbf --tools-version v1.51.1 --arch v3
    python3 rootbit/rootbit.py exchange.root -o exchange.so               # needs 3.5.0, the main branch on 23 December
    bun exchange.ts exchange.so
    bun compare.ts pinocchio=pinocchio/target/deploy/book.so rootbit=book.so
