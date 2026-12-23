use anchor_lang::prelude::*;

#[error_code]
pub enum HopError {
    #[msg("Number too large or division by zero")]
    Math,
    #[msg("This is not the staking pool account we expected")]
    BadPoolState,
    #[msg("The staking pool has not been updated this epoch yet. Update it and try again")]
    StalePool,
    #[msg("You are not allowed to do this")]
    Unauthorized,
    #[msg("Deposits and hops are paused. Withdrawals still work")]
    Paused,
    #[msg("Setting is outside the allowed range")]
    BadConfig,
    #[msg("No room for more pools")]
    TooManyPools,
    #[msg("Pool is already listed")]
    DuplicatePool,
    #[msg("No such pool")]
    NoSuchPool,
    #[msg("Pool is disabled or still in its waiting period")]
    PoolNotReady,
    #[msg("Pool still holds funds")]
    PoolNotEmpty,
    #[msg("Wrong accounts passed for the pools the vault holds")]
    WrongAccounts,
    #[msg("Amount is too small")]
    TooSmall,
    #[msg("You would get less than your minimum")]
    Slippage,
    #[msg("The vault is full")]
    CapReached,
    #[msg("This hop loses more than allowed")]
    HopTooExpensive,
    #[msg("Hops have used up this epoch's cost budget")]
    BudgetSpent,
    #[msg("The swap touched something it must not touch")]
    UnsafeSwap,
}
