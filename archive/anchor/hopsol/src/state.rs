use crate::{error::HopError, pools::*};
use anchor_lang::prelude::*;

pub const MAX_POOLS: usize = 12;
pub const PRICE_SCALE: u128 = 1_000_000_000_000;
pub const BPS: u64 = 10_000;

// Hard limits. The admin can never go past these without upgrading the program.
pub const MAX_FEE_BPS: u16 = 1_000; // 10% of gains
pub const MAX_HOP_LOSS_BPS: u16 = 50; // 0.5% per hop
pub const MAX_EPOCH_LOSS_BPS: u16 = 50; // 0.5% of the vault per epoch
pub const POOL_DELAY_SECS: i64 = 24 * 60 * 60;
pub const MIN_DEPOSIT_LAMPORTS: u64 = 1_000_000; // 0.001 SOL
pub const MIN_FIRST_DEPOSIT_LAMPORTS: u64 = 10_000_000; // 0.01 SOL

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace)]
pub struct PoolEntry {
    pub mint: Pubkey,
    pub state: Pubkey,
    /// Tokens the vault counts as its own. Tokens sent to the vault by strangers are ignored.
    pub balance: u64,
    /// New pools cannot receive funds before this time.
    pub active_at: i64,
    pub enabled: bool,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace)]
pub struct Config {
    /// Share of gains, not of deposits.
    pub fee_bps: u16,
    pub max_hop_loss_bps: u16,
    pub max_epoch_loss_bps: u16,
    pub cap_lamports: u64,
}

impl Config {
    pub fn check(&self) -> Result<()> {
        require!(
            self.fee_bps <= MAX_FEE_BPS
                && self.max_hop_loss_bps <= MAX_HOP_LOSS_BPS
                && self.max_epoch_loss_bps <= MAX_EPOCH_LOSS_BPS,
            HopError::BadConfig
        );
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub admin: Pubkey,
    pub pending_admin: Pubkey,
    pub keeper: Pubkey,
    pub mint: Pubkey,
    /// hopSOL token account that receives fees.
    pub treasury: Pubkey,
    pub config: Config,
    pub paused: bool,
    /// Index of the pool that takes new deposits.
    pub target: u8,
    /// Highest price per share (lamports * PRICE_SCALE) on which fees were already taken.
    pub high_water: u128,
    pub loss_epoch: u64,
    pub epoch_loss: u64,
    pub hops: u64,
    pub bump: u8,
    pub authority_bump: u8,
    pub mint_authority_bump: u8,
    #[max_len(MAX_POOLS)]
    pub pools: Vec<PoolEntry>,
}

pub type Rates = [Option<Rate>; MAX_POOLS];

impl Vault {
    pub fn pool(&self, i: u8) -> Result<&PoolEntry> {
        self.pools.get(i as usize).ok_or(HopError::NoSuchPool.into())
    }
    pub fn pool_mut(&mut self, i: u8) -> Result<&mut PoolEntry> {
        self.pools.get_mut(i as usize).ok_or(HopError::NoSuchPool.into())
    }
    pub fn require_ready(&self, i: u8, now: i64) -> Result<()> {
        let p = self.pool(i)?;
        require!(p.enabled && now >= p.active_at, HopError::PoolNotReady);
        Ok(())
    }

    /// Reads the rate of every pool that holds funds, plus `also`.
    /// `accounts` must be exactly those pools' state accounts, in list order.
    pub fn rates(&self, also: Option<u8>, accounts: &[AccountInfo], epoch: u64) -> Result<Rates> {
        let mut out: Rates = [None; MAX_POOLS];
        let mut it = accounts.iter();
        for (i, p) in self.pools.iter().enumerate() {
            if p.balance == 0 && also != Some(i as u8) {
                continue;
            }
            let a = it.next().ok_or(HopError::WrongAccounts)?;
            require_keys_eq!(*a.key, p.state, HopError::WrongAccounts);
            out[i] = Some(read_rate(a, &p.mint, Some(epoch))?);
        }
        require!(it.next().is_none(), HopError::WrongAccounts);
        Ok(out)
    }

    /// Total SOL value of everything the vault holds.
    pub fn nav(&self, rates: &Rates) -> Result<u64> {
        let mut sum = 0u64;
        for (p, r) in self.pools.iter().zip(rates) {
            if p.balance > 0 {
                let v = r.ok_or(HopError::WrongAccounts)?.value(p.balance)?;
                sum = sum.checked_add(v).ok_or(HopError::Math)?;
            }
        }
        Ok(sum)
    }

    /// Fee shares owed for gains above the high-water mark. Updates the mark.
    pub fn take_fee(&mut self, nav: u64, supply: u64) -> Result<u64> {
        if supply == 0 || nav == 0 {
            return Ok(0);
        }
        let price = price(nav, supply)?;
        if price <= self.high_water {
            return Ok(0);
        }
        let gain = mul_div(price - self.high_water, supply as u128, PRICE_SCALE)?;
        let fee = mul_div(gain, self.config.fee_bps as u128, BPS as u128)?;
        let rest = (nav as u128).checked_sub(fee).ok_or(HopError::Math)?;
        let shares = to_u64(mul_div(fee, supply as u128, rest)?)?;
        if shares == 0 && self.config.fee_bps > 0 {
            return Ok(0); // too small to charge yet; let it build up
        }
        let new_supply = supply.checked_add(shares).ok_or(HopError::Math)?;
        self.high_water = self::price(nav, new_supply)?;
        Ok(shares)
    }
}

pub fn price(nav: u64, supply: u64) -> Result<u128> {
    mul_div(nav as u128, PRICE_SCALE, supply as u128)
}
pub fn mul_div(a: u128, b: u128, c: u128) -> Result<u128> {
    a.checked_mul(b).and_then(|x| x.checked_div(c)).ok_or(HopError::Math.into())
}
pub fn to_u64(v: u128) -> Result<u64> {
    u64::try_from(v).map_err(|_| HopError::Math.into())
}
