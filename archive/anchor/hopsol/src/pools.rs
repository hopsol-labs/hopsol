//! Reads how much SOL one staking token is worth straight from the staking pool's own account.
//! No oracle is involved: the number is the pool's own books.
use crate::error::HopError;
use anchor_lang::prelude::*;

pub const SPL_STAKE_POOL: Pubkey = pubkey!("SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy");
pub const SANCTUM_SPL: Pubkey = pubkey!("SP12tWFxD9oJsVWNavTTBZvMbA6gkAmxtVgxdqvyvhY");
pub const SANCTUM_SPL_MULTI: Pubkey = pubkey!("SPMBzsVUuoHA4Jm6KunbsotaahvVikZs1JyTW6iJvbn");
pub const MARINADE: Pubkey = pubkey!("MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD");
pub const MARINADE_STATE: Pubkey = pubkey!("8szGkuLTAux9XMgZ2vtY39jVSowEcpBfFfD8hXSEqdGC");
pub const MSOL_MINT: Pubkey = pubkey!("mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So");

const STAKE_POOL_LEN: usize = 282;
const MSOL_PRICE_OFFSET: usize = 512;

/// `lamports / tokens`, kept as a fraction so nothing is rounded early.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rate {
    pub lamports: u64,
    pub tokens: u64,
}

impl Rate {
    pub fn value(&self, amount: u64) -> Result<u64> {
        let v = (amount as u128)
            .checked_mul(self.lamports as u128)
            .and_then(|x| x.checked_div(self.tokens as u128))
            .ok_or(HopError::Math)?;
        u64::try_from(v).map_err(|_| HopError::Math.into())
    }
}

fn u64_at(d: &[u8], at: usize) -> Result<u64> {
    let b = d.get(at..at + 8).ok_or(HopError::BadPoolState)?;
    Ok(u64::from_le_bytes(b.try_into().map_err(|_| HopError::BadPoolState)?))
}

/// Checks that `state` is a real pool account for `mint` and returns its rate.
/// `epoch` is the current epoch; a stake pool that has not been updated this epoch is refused.
pub fn read_rate(state: &AccountInfo, mint: &Pubkey, epoch: Option<u64>) -> Result<Rate> {
    let d = state.try_borrow_data()?;
    let rate = if *state.owner == MARINADE {
        require_keys_eq!(*state.key, MARINADE_STATE, HopError::BadPoolState);
        require_keys_eq!(*mint, MSOL_MINT, HopError::BadPoolState);
        Rate { lamports: u64_at(&d, MSOL_PRICE_OFFSET)?, tokens: 1 << 32 }
    } else {
        require!(
            [SPL_STAKE_POOL, SANCTUM_SPL, SANCTUM_SPL_MULTI].contains(state.owner),
            HopError::BadPoolState
        );
        require!(d.len() >= STAKE_POOL_LEN && d[0] == 1, HopError::BadPoolState);
        require!(d[162..194] == mint.to_bytes(), HopError::BadPoolState);
        if let Some(e) = epoch {
            require!(u64_at(&d, 274)? >= e, HopError::StalePool);
        }
        Rate { lamports: u64_at(&d, 258)?, tokens: u64_at(&d, 266)? }
    };
    // A staking token starts at 1 SOL and only grows. Anything outside this range is broken data.
    require!(rate.tokens > 0, HopError::BadPoolState);
    let milli = (rate.lamports as u128 * 1000) / rate.tokens as u128;
    require!((900..10_000).contains(&milli), HopError::BadPoolState);
    Ok(rate)
}
