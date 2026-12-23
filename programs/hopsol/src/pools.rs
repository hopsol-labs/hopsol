//! Reads how much SOL one staking token is worth straight from the staking pool's own account.
//! No oracle is involved: the number is the pool's own books.
use crate::{ensure, error::HopError, token::{owned, same}, Res};
use pinocchio::{AccountView, Address};

pub const SPL_STAKE_POOL: Address = Address::from_str_const("SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy");
pub const SANCTUM_SPL: Address = Address::from_str_const("SP12tWFxD9oJsVWNavTTBZvMbA6gkAmxtVgxdqvyvhY");
pub const SANCTUM_SPL_MULTI: Address = Address::from_str_const("SPMBzsVUuoHA4Jm6KunbsotaahvVikZs1JyTW6iJvbn");
pub const MARINADE: Address = Address::from_str_const("MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD");
pub const MARINADE_STATE: Address = Address::from_str_const("8szGkuLTAux9XMgZ2vtY39jVSowEcpBfFfD8hXSEqdGC");
pub const MSOL_MINT: Address = Address::from_str_const("mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So");

const STAKE_POOL_LEN: usize = 282;

/// `lamports / tokens`, kept as a fraction so nothing is rounded early.
#[derive(Clone, Copy)]
pub struct Rate {
    pub lamports: u64,
    pub tokens: u64,
}
impl Rate {
    pub fn value(&self, amount: u64) -> Res<u64> {
        to_u64(mul_div(amount, self.lamports, self.tokens)?)
    }
}

/// `a * b / c`, rounded down. Two u64s always fit in a u128 when multiplied.
pub fn mul_div(a: u64, b: u64, c: u64) -> Res<u128> {
    (a as u128 * b as u128).checked_div(c as u128).ok_or(HopError::Math.into())
}
pub fn to_u64(v: u128) -> Res<u64> {
    u64::try_from(v).map_err(|_| HopError::Math.into())
}
pub fn add(a: u64, b: u64) -> Res<u64> {
    a.checked_add(b).ok_or(HopError::Math.into())
}
pub fn sub(a: u64, b: u64) -> Res<u64> {
    a.checked_sub(b).ok_or(HopError::Math.into())
}
fn u64_at(d: &[u8], at: usize) -> Res<u64> {
    match d.get(at..at + 8).and_then(|b| b.try_into().ok()) {
        Some(b) => Ok(u64::from_le_bytes(b)),
        None => Err(HopError::BadPoolState.into()),
    }
}

/// Checks that `state` is a real pool account for `mint` and returns its rate.
/// `epoch` is the current epoch; a stake pool that has not been updated this epoch is refused.
pub fn read_rate(state: &AccountView, mint: &Address, epoch: Option<u64>) -> Res<Rate> {
    let d = state.try_borrow()?;
    let rate = if owned(state, &MARINADE) {
        ensure!(same(state.address(), &MARINADE_STATE) && same(mint, &MSOL_MINT), BadPoolState);
        // Marinade's own sum: active stake + cooling down (two kinds) + reserve - tickets waiting to be paid.
        // Its `msol_price` field is only meant for display.
        let have = add(add(u64_at(&d, 376)?, u64_at(&d, 226)?)?, add(u64_at(&d, 568)?, u64_at(&d, 496)?)?)?;
        Rate { lamports: sub(have, u64_at(&d, 528)?)?, tokens: u64_at(&d, 504)? }
    } else {
        ensure!(
            owned(state, &SPL_STAKE_POOL) || owned(state, &SANCTUM_SPL) || owned(state, &SANCTUM_SPL_MULTI),
            BadPoolState
        );
        ensure!(d.len() >= STAKE_POOL_LEN && d[0] == 1 && d[162..194] == mint.as_array()[..], BadPoolState);
        if let Some(e) = epoch {
            ensure!(u64_at(&d, 274)? >= e, StalePool);
        }
        Rate { lamports: u64_at(&d, 258)?, tokens: u64_at(&d, 266)? }
    };
    // A staking token starts at 1 SOL and only grows. Anything outside this range is broken data.
    ensure!(rate.tokens > 0, BadPoolState);
    let (value, one) = (rate.lamports as u128 * 1000, rate.tokens as u128);
    ensure!(value >= one * 900 && value < one * 10_000, BadPoolState);
    Ok(rate)
}
