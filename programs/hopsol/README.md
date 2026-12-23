# The hopSOL program

About 850 lines of Rust on Pinocchio 0.12: no Anchor, no allocator, no price oracle.

| File | What it does |
|---|---|
| `src/lib.rs` | Every instruction |
| `src/state.rs` | The vault account, the hard limits, fees |
| `src/pools.rs` | Reads a staking token's value from its pool's own account |
| `src/token.rs` | The few calls to the token and system programs |
| `src/error.rs` | Errors, 6000 and up |

## Instructions

The first byte says which one, then its numbers, little endian. `sdk/client.ts` builds them all.

| Byte | Name | Who |
|---|---|---|
| 0 | initialize | The upgrade key, once |
| 1 to 4 | set limits, bot, pause, propose a new admin | Admin |
| 5 | accept admin | The proposed admin |
| 6, 7 | add a pool, switch a pool on or off | Admin |
| 8 | choose the pool for new deposits | Bot |
| 9 | hop | Bot |
| 10, 11 | deposit, withdraw | Anyone |
| 12 | book the fee | Anyone |

## Choices worth knowing

- **Shares, not balances.** Tokens sent straight to the vault are ignored, so nobody can move the price with a donation.
- **The bot is not trusted.** The program checks what moved after the swap, that the vault still owns its accounts, and that nobody was left an approval. A swap is never shown the vault's other holdings.
- **Losses are counted as a share of the vault,** so a large short deposit cannot stretch the bot's limit.
- **Deposits need the vault to be in one pool** (all but 0.001 SOL). They count at the pool's own value while withdrawals pay out a bit of everything, so a mixed vault would be a free exchange.
- **The first deposit leaves 0.001 SOL of shares with the treasury.** Anyone can burn hopSOL directly at the token program. Without that base, a first depositor could burn their way to a share price nobody else can afford.
- **Marinade is valued from its books,** not from its `msol_price` field, which is only meant for display.
- **If a held pool stops updating,** deposits and hops wait until it does. Withdrawals go on. Anyone may update a stake pool.
- **Known and accepted:** sums round by a few lamports, a holding worth less than one token unit cannot be redeemed, and fees are booked on deposits or when anyone calls `accrue`, not on withdrawals. Book the fee before changing its rate.
- **At most 6 pools hold funds at once,** so a full withdrawal always fits.

## Build and test

    scripts/build.sh          # writes target/live/hopsol.so
    bun test tests keeper
