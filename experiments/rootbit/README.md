# Trying Rootbit

23 December 2026, Rootbit v3.4.0 against Pinocchio 0.9.3. An experiment only: hopSOL does not use it.

`book.root` and `pinocchio/` do the same job: value a deposit, work out its hopSOL and update the books. Both ran on the same 5,003 inputs in LiteSVM 1.6.5 and gave the same answer on every one, refusals included.

| | Size | Average compute | Worst |
|---|---|---|---|
| Rootbit | 2,496 bytes | 380 | 425 |
| Pinocchio | 13,304 bytes | 1,612 | 2,138 |

The Pinocchio version was written plainly, not tuned. This is one small piece of maths, with no token transfers.

## Why hopSOL cannot be written in it today

- `hop.root`: a call to another program must be the last step. hopSOL has to check what arrived after the Jupiter swap, so the compiler refuses it.
- `withdraw.root`: burning hopSOL and then paying out is two calls. Refused for the same reason.
- Rootbit calls itself experimental and unaudited, for disposable test accounts only.

## Run it again

    git clone --branch v3.4.0 https://github.com/SrMessiSOL/rootbit.git     # needs Python 3.10 or later
    python3 rootbit/rootbit.py book.root -o book.so
    python3 rootbit/rootbit.py hop.root -o hop.so                          # refused
    cd pinocchio && cargo build-sbf --tools-version v1.51.1 --arch v3
