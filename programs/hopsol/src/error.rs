use pinocchio::error::ProgramError;

/// Sent to callers as 6000 + position. `ERRORS` in sdk/client.ts lists the same names in the same order.
#[derive(Clone, Copy)]
#[repr(u32)]
pub enum HopError {
    /// Number too large or division by zero
    Math = 6000,
    /// This is not the staking pool or token we expected
    BadPoolState,
    /// The staking pool has not been updated this epoch yet
    StalePool,
    Unauthorized,
    /// Deposits and hops are paused. Withdrawals still work
    Paused,
    BadConfig,
    TooManyPools,
    DuplicatePool,
    NoSuchPool,
    /// Pool is disabled or still in its waiting period
    PoolNotReady,
    WrongAccounts,
    TooSmall,
    /// You would get less than your minimum
    Slippage,
    CapReached,
    HopTooExpensive,
    BudgetSpent,
    /// The swap touched something it must not touch
    UnsafeSwap,
    BadInstruction,
    /// The vault is between pools. Deposits open again once it holds little else than the target
    Rebalancing,
}
impl From<HopError> for ProgramError {
    fn from(e: HopError) -> Self {
        ProgramError::Custom(e as u32)
    }
}
#[macro_export]
macro_rules! ensure {
    ($ok:expr, $err:ident) => {
        if !$ok {
            return Err($crate::error::HopError::$err.into());
        }
    };
}
