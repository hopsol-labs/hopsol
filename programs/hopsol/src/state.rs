//! The vault account: a fixed layout, read and written in place. `decodeVault` in sdk/client.ts mirrors it.
use crate::{ensure, error::HopError, pools::*, token::{owned, same}, Res, ID, VAULT};
use core::mem::size_of;
use pinocchio::{account::RefMut, AccountView, Address};

pub const MAX_POOLS: usize = 64;
/// How many pools may hold funds at once. Keeps every withdrawal small enough for one transaction,
/// so nobody can trap funds by spreading them thin.
pub const MAX_HELD: usize = 6;
pub const PRICE_SCALE: u64 = 1_000_000_000_000;
pub const BPS: u64 = 10_000;
/// `epoch_loss` is counted in parts of this.
pub const PARTS: u64 = 1_000_000_000;
pub const TAG: [u8; 8] = *b"hopSOLv1";

// Hard limits. The admin can never go past these without upgrading the program.
pub const MAX_FEE_BPS: u16 = 1_000; // 10% of gains
pub const MAX_HOP_LOSS_BPS: u16 = 50; // 0.5% per hop
pub const MAX_EPOCH_LOSS_BPS: u16 = 50; // 0.5% of the vault per epoch
pub const POOL_DELAY_SECS: i64 = 24 * 60 * 60;
pub const MIN_DEPOSIT_LAMPORTS: u64 = 1_000_000; // 0.001 SOL
pub const MIN_SHARES: u64 = 1_000;
pub const MIN_FIRST_DEPOSIT_LAMPORTS: u64 = 10_000_000; // 0.01 SOL
/// The first deposit leaves this many shares (0.001 SOL) with the treasury. Anyone can burn hopSOL directly at the
/// token program; without a base of shares that isn't theirs, a first depositor could burn all but one of their own
/// and make each share cost so much that nobody else can meet MIN_SHARES.
pub const BASE_SHARES: u64 = 1_000_000;

// Every field is a plain number or bytes, so any bit pattern is valid, and there is no hidden padding.
#[derive(Clone, Copy)]
#[repr(C)]
pub struct Pool {
    pub mint: Address,
    pub state: Address,
    /// The vault's own token account for this mint.
    pub tokens: Address,
    /// Tokens the vault counts as its own. Tokens sent to the vault by strangers are ignored.
    pub balance: u64,
    /// New pools cannot receive funds before this time.
    pub active_at: i64,
    /// 0 or 1
    pub enabled: u64,
}
#[repr(C)]
pub struct Vault {
    pub tag: [u8; 8],
    pub admin: Address,
    pub pending_admin: Address,
    pub keeper: Address,
    /// hopSOL token account that receives fees.
    pub treasury: Address,
    pub cap_lamports: u64,
    /// Highest price per share (lamports * PRICE_SCALE) on which fees were already taken. A u128.
    pub high_water: [u8; 16],
    pub loss_epoch: u64,
    /// Share of the vault lost to hops in `loss_epoch`, in parts per billion.
    pub epoch_loss: u64,
    pub hops: u64,
    /// Share of gains, not of deposits.
    pub fee_bps: u16,
    pub max_hop_loss_bps: u16,
    pub max_epoch_loss_bps: u16,
    pub paused: u8,
    /// Index of the pool that takes new deposits.
    pub target: u8,
    pub pool_count: u64,
    pub pools: [Pool; MAX_POOLS],
}
pub const VAULT_LEN: usize = size_of::<Vault>();
const _: () = assert!(size_of::<Pool>() == 120 && VAULT_LEN == 200 + 120 * MAX_POOLS);

/// The one vault. Nothing else can sit at this address, and only this program can write to it.
pub fn load(a: &mut AccountView) -> Res<RefMut<'_, Vault>> {
    ensure!(same(a.address(), &VAULT) && owned(a, &ID), WrongAccounts);
    let d = a.try_borrow_mut()?;
    ensure!(d.len() == VAULT_LEN && d[..8] == TAG, WrongAccounts);
    // SAFETY: the length is checked, the runtime aligns account data to 8 bytes, and every bit pattern is valid.
    Ok(RefMut::map(d, |d| unsafe { &mut *(d.as_mut_ptr() as *mut Vault) }))
}

pub struct Config {
    pub fee_bps: u16,
    pub max_hop_loss_bps: u16,
    pub max_epoch_loss_bps: u16,
    pub cap_lamports: u64,
}

impl Vault {
    pub fn configure(&mut self, c: Config) -> Res<()> {
        ensure!(
            c.fee_bps <= MAX_FEE_BPS && c.max_hop_loss_bps <= MAX_HOP_LOSS_BPS && c.max_epoch_loss_bps <= MAX_EPOCH_LOSS_BPS,
            BadConfig
        );
        self.fee_bps = c.fee_bps;
        self.max_hop_loss_bps = c.max_hop_loss_bps;
        self.max_epoch_loss_bps = c.max_epoch_loss_bps;
        self.cap_lamports = c.cap_lamports;
        Ok(())
    }
    pub fn listed(&self) -> &[Pool] {
        self.pools.get(..self.pool_count as usize).unwrap_or(&self.pools)
    }
    pub fn pool(&mut self, i: u8) -> Res<&mut Pool> {
        ensure!((i as u64) < self.pool_count, NoSuchPool);
        self.pools.get_mut(i as usize).ok_or(HopError::NoSuchPool.into())
    }
    pub fn ready(&mut self, i: u8, now: i64) -> Res<Pool> {
        let p = *self.pool(i)?;
        ensure!(p.enabled == 1 && now >= p.active_at, PoolNotReady);
        Ok(p)
    }

    /// Counts `amount` more tokens as the vault's own.
    pub fn credit(&mut self, i: u8, amount: u64) -> Res<()> {
        let p = self.pool(i)?;
        let new = p.balance == 0;
        p.balance = add(p.balance, amount)?;
        ensure!(!new || self.listed().iter().filter(|p| p.balance > 0).count() <= MAX_HELD, TooManyPools);
        Ok(())
    }

    /// Total SOL value of everything the vault holds, plus the rates of pools `from` and `to` and what the vault holds in each.
    /// `accounts` must be exactly the state accounts of every held pool and of `to`, in list order.
    pub fn value(&self, accounts: &[AccountView], epoch: u64, from: Option<u8>, to: Option<u8>) -> Res<(u64, [Option<(Rate, u64)>; 2])> {
        let (mut nav, mut wanted, mut it) = (0u64, [None; 2], accounts.iter());
        for (i, p) in self.listed().iter().enumerate() {
            let i = Some(i as u8);
            if p.balance == 0 && to != i {
                continue;
            }
            let a = it.next().ok_or(HopError::WrongAccounts)?;
            ensure!(same(a.address(), &p.state), WrongAccounts);
            let r = read_rate(a, &p.mint, Some(epoch))?;
            let held = r.value(p.balance)?;
            nav = add(nav, held)?;
            if from == i {
                wanted[0] = Some((r, held));
            }
            if to == i {
                wanted[1] = Some((r, held));
            }
        }
        ensure!(it.next().is_none(), WrongAccounts);
        Ok((nav, wanted))
    }

    /// Fee shares owed for gains above the high-water mark. Updates the mark.
    pub fn take_fee(&mut self, nav: u64, supply: u64) -> Res<u64> {
        if supply == 0 || nav == 0 {
            return Ok(0);
        }
        let (now, mark) = (price(nav, supply)?, u128::from_le_bytes(self.high_water));
        if now <= mark {
            return Ok(0);
        }
        let gain = (now - mark).checked_mul(supply as u128).ok_or(HopError::Math)? / PRICE_SCALE as u128;
        let fee = to_u64(mul_div(to_u64(gain)?, self.fee_bps as u64, BPS)?)?;
        let shares = to_u64(mul_div(fee, supply, sub(nav, fee)?)?)?;
        if shares == 0 && self.fee_bps > 0 {
            return Ok(0); // too small to charge yet; let it build up
        }
        self.high_water = price(nav, add(supply, shares)?)?.to_le_bytes();
        Ok(shares)
    }
}
fn price(nav: u64, supply: u64) -> Res<u128> {
    mul_div(nav, PRICE_SCALE, supply)
}
