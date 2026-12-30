//! hopSOL: one token backed by whichever SOL staking token pays best.
//!
//! * Deposit the current target staking token, get hopSOL.
//! * The keeper may swap the vault from one listed staking token to another through Jupiter.
//!   It can never send funds elsewhere, and what a swap may cost is capped per hop and per epoch.
//! * Burn hopSOL any time for your exact share of what the vault holds. This works even when
//!   paused and needs no price, no keeper and no market.
//!
//! An instruction is one byte saying which, then its numbers, little endian. sdk/client.ts builds them.
#![no_std]
pub mod error;
pub mod pools;
pub mod state;
pub mod token;

use error::HopError;
use pinocchio::{
    cpi::{invoke_signed_with_bounds, Seed, Signer},
    instruction::{InstructionAccount, InstructionView},
    error::ProgramError,
    sysvars::{clock::Clock, Sysvar},
    AccountView, Address,
};
use pools::*;
use state::*;
use token::*;

pub type Res<T> = Result<T, ProgramError>;

pub const ID: Address = Address::from_str_const("DcPSicnVHinGjScWvT3dARJcnw5q1pyUtdMSnf2hTGK8");
pub const JUPITER: Address = Address::from_str_const("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
const LOADER: Address = Address::from_str_const("BPFLoaderUpgradeab1e11111111111111111111111");

// Addresses derived from ID, worked out once. The tests derive them again and compare.
pub const VAULT: Address = Address::from_str_const("DR6NmRARr93fTaLKmcxLrP5h1eKdJgMsBqKFrVRChoay");
/// Empty address that owns the vault's staking tokens.
pub const AUTHORITY: Address = Address::from_str_const("bqjS1q7YPsaurf6NSWAErs6YaN6LB2zqkEqEHLPkort");
/// Empty address that can mint hopSOL. Separate, so a swap never gets to sign as it.
pub const MINT_AUTHORITY: Address = Address::from_str_const("FjTVSF7H9TQjQc7fXd5g5PNdRbJaYDiwPknrEKuJKto1");
pub const MINT: Address = Address::from_str_const("GfrCPbGuQBYXBaAQCmc7wuxHrq1EHKtUe3fk5vMxmGa6");
const PROGRAM_DATA: Address = Address::from_str_const("n544Q5Rj96xTtwMdQSwxz4KWPz3SYzTeh3MrjKHtpDK");
const VAULT_BUMP: [u8; 1] = [255];
const AUTHORITY_BUMP: [u8; 1] = [254];
const MINT_AUTHORITY_BUMP: [u8; 1] = [252];
const MINT_BUMP: [u8; 1] = [255];

/// A swap may use at most this many accounts.
const MAX_ROUTE: usize = 64;

#[cfg(target_os = "solana")]
mod entry {
    pinocchio::program_entrypoint!(super::run);
    pinocchio::no_allocator!();
    pinocchio::nostd_panic_handler!();
}

pub fn run(program: &Address, a: &mut [AccountView], data: &[u8]) -> Res<()> {
    ensure!(same(program, &ID), WrongAccounts);
    let (op, rest) = data.split_first().ok_or(HopError::BadInstruction)?;
    let mut d = Args(rest);
    match op {
        0 => initialize(a, d),
        1..=4 | 7 => admin(*op, a, d),
        5 => accept_admin(a, d),
        6 => add_pool(a, d),
        8 => set_target(a, d),
        9 => hop(a, &mut d),
        10 => deposit(a, d),
        11 => withdraw(a, d),
        12 => accrue(a, d),
        _ => Err(HopError::BadInstruction.into()),
    }
}

/// Writes an event to the transaction log.
fn log(parts: &[&[u8]]) {
    // SAFETY: the runtime reads this list of slices and changes nothing.
    #[cfg(target_os = "solana")]
    unsafe {
        pinocchio::syscalls::sol_log_data(parts.as_ptr() as *const u8, parts.len() as u64)
    }
    #[cfg(not(target_os = "solana"))]
    let _ = parts;
}

/// Reads instruction data from the front. `end` refuses leftovers.
struct Args<'a>(&'a [u8]);
impl Args<'_> {
    fn take<const N: usize>(&mut self) -> Res<[u8; N]> {
        ensure!(self.0.len() >= N, BadInstruction);
        let (head, rest) = self.0.split_at(N);
        self.0 = rest;
        head.try_into().map_err(|_| HopError::BadInstruction.into())
    }
    fn address(&mut self) -> Res<Address> {
        Ok(Address::new_from_array(self.take()?))
    }
    fn u8(&mut self) -> Res<u8> {
        Ok(self.take::<1>()?[0])
    }
    fn u16(&mut self) -> Res<u16> {
        Ok(u16::from_le_bytes(self.take()?))
    }
    fn u64(&mut self) -> Res<u64> {
        Ok(u64::from_le_bytes(self.take()?))
    }
    fn bool(&mut self) -> Res<bool> {
        let b = self.u8()?;
        ensure!(b < 2, BadInstruction);
        Ok(b == 1)
    }
    fn config(&mut self) -> Res<Config> {
        Ok(Config { fee_bps: self.u16()?, max_hop_loss_bps: self.u16()?, max_epoch_loss_bps: self.u16()?, cap_lamports: self.u64()? })
    }
    fn end(&self) -> Res<()> {
        ensure!(self.0.is_empty(), BadInstruction);
        Ok(())
    }
}

/// `who` signed this, and is the person the vault names.
fn only(who: &AccountView, named: &Address) -> Res<()> {
    ensure!(who.is_signer() && same(who.address(), named), Unauthorized);
    Ok(())
}
fn later(now: i64) -> Res<i64> {
    now.checked_add(POOL_DELAY_SECS).ok_or(HopError::Math.into())
}
fn mint_shares(mint: &AccountView, to: &AccountView, authority: &AccountView, amount: u64) -> Res<()> {
    if amount == 0 {
        return Ok(());
    }
    let seeds = [Seed::from(b"mint_authority"), Seed::from(&MINT_AUTHORITY_BUMP)];
    mint_to(mint, to, authority, amount, &[Signer::from(&seeds)])
}

/// Only the program's upgrade authority can call this, so nobody can set it up before us.
/// Accounts: admin, vault, mint authority, mint, treasury owner, treasury, program data, token, associated token, system.
fn initialize(a: &mut [AccountView], mut d: Args) -> Res<()> {
    let [admin, vault, mint_authority, mint, treasury_owner, treasury, program_data, token, _ata, system] = a else {
        return Err(HopError::WrongAccounts.into());
    };
    let (keeper, config) = (d.address()?, d.config()?);
    d.end()?;
    ensure!(same(vault.address(), &VAULT) && same(mint.address(), &MINT) && same(mint_authority.address(), &MINT_AUTHORITY), WrongAccounts);
    ensure!(same(program_data.address(), &PROGRAM_DATA) && owned(program_data, &LOADER), Unauthorized);
    {
        // Loader layout: kind (3 = program data), slot, then the optional upgrade authority.
        let p = program_data.try_borrow()?;
        ensure!(p.len() >= 45 && p[..4] == [3, 0, 0, 0] && p[12] == 1 && p[13..45] == admin.address().as_array()[..] && admin.is_signer(), Unauthorized);
    }
    let seeds = [Seed::from(b"vault"), Seed::from(&VAULT_BUMP)];
    create(admin, vault, VAULT_LEN, &ID, &[Signer::from(&seeds)])?;
    let seeds = [Seed::from(b"mint"), Seed::from(&MINT_BUMP)];
    create(admin, mint, 82, &TOKEN, &[Signer::from(&seeds)])?;
    init_mint(mint, &MINT_AUTHORITY)?;
    open_tokens(admin, treasury, treasury_owner, mint, system, token)?;

    vault.try_borrow_mut()?[..8].copy_from_slice(&TAG); // the rest of a new account is zeros
    let mut v = load(vault)?;
    v.admin = *admin.address();
    v.keeper = keeper;
    v.treasury = *treasury.address();
    v.high_water = (PRICE_SCALE as u128).to_le_bytes();
    v.configure(config)
}

// ---- admin ----

/// Small settings. Accounts: admin, vault.
fn admin(op: u8, a: &mut [AccountView], mut d: Args) -> Res<()> {
    let [admin, vault] = a else { return Err(HopError::WrongAccounts.into()) };
    let mut v = load(vault)?;
    only(admin, &v.admin)?;
    match op {
        1 => v.configure(d.config()?)?,
        2 => v.keeper = d.address()?,
        3 => v.paused = d.bool()? as u8,
        4 => v.pending_admin = d.address()?,
        // Turning a pool off is instant. Turning it back on restarts the 24 hour wait.
        _ => {
            let (i, on) = (d.u8()?, d.bool()?);
            let p = v.pool(i)?;
            if on && p.enabled == 0 {
                p.active_at = later(Clock::get()?.unix_timestamp)?;
            }
            p.enabled = on as u64;
        }
    }
    d.end()
}

/// Accounts: new admin, vault.
fn accept_admin(a: &mut [AccountView], d: Args) -> Res<()> {
    let [new_admin, vault] = a else { return Err(HopError::WrongAccounts.into()) };
    d.end()?;
    let mut v = load(vault)?;
    only(new_admin, &v.pending_admin)?;
    v.admin = v.pending_admin;
    v.pending_admin = SYSTEM;
    Ok(())
}

/// Lists a staking pool. It can receive funds only after a 24 hour wait, so holders can
/// see it coming and leave. The very first pool is ready at once: there are no holders yet.
/// Accounts: admin, vault, mint, authority, staking token mint, pool state, vault's token account, token, associated token, system.
fn add_pool(a: &mut [AccountView], d: Args) -> Res<()> {
    let [admin, vault, mint, authority, lst, state, tokens, token, _ata, system] = a else {
        return Err(HopError::WrongAccounts.into());
    };
    d.end()?;
    let mut v = load(vault)?;
    only(admin, &v.admin)?;
    ensure!(same(mint.address(), &MINT) && same(authority.address(), &AUTHORITY), WrongAccounts);
    read_rate(state, lst.address(), None)?;
    // One frozen token would block every withdrawal, so refuse tokens that anyone can freeze.
    let m = read_mint(lst)?;
    ensure!(m.decimals == 9 && !m.can_freeze, BadPoolState);
    ensure!(v.listed().iter().all(|p| !same(&p.mint, lst.address())), DuplicatePool);
    let n = v.pool_count as usize;
    ensure!(n < MAX_POOLS, TooManyPools);

    open_tokens(admin, tokens, authority, lst, system, token)?;
    ensure!(read_tokens(tokens)?.safe && tokens.try_borrow()?[..32] == lst.address().as_array()[..], WrongAccounts);

    let now = Clock::get()?.unix_timestamp;
    // The wait protects holders. While nobody holds a share there is nobody to protect, so launch pools open at once.
    let active_at = if read_mint(mint)?.supply == 0 { now } else { later(now)? };
    v.pools[n] = Pool { mint: *lst.address(), state: *state.address(), tokens: *tokens.address(), balance: 0, active_at, enabled: 1 };
    v.pool_count += 1;
    log(&[b"pool", lst.address().as_array(), &active_at.to_le_bytes()]);
    Ok(())
}

// ---- keeper ----

/// Picks which pool takes new deposits. Accounts: keeper, vault.
fn set_target(a: &mut [AccountView], mut d: Args) -> Res<()> {
    let [keeper, vault] = a else { return Err(HopError::WrongAccounts.into()) };
    let i = d.u8()?;
    d.end()?;
    let mut v = load(vault)?;
    only(keeper, &v.keeper)?;
    v.ready(i, Clock::get()?.unix_timestamp)?;
    v.target = i;
    Ok(())
}

/// Swaps part or all of one holding into another through Jupiter.
/// Accounts: keeper, vault, authority, from tokens, to tokens, Jupiter, then `n` pool states, then Jupiter's own accounts.
fn hop(a: &mut [AccountView], d: &mut Args) -> Res<()> {
    let [keeper, vault, authority, from_tokens, to_tokens, jupiter, rest @ ..] = a else {
        return Err(HopError::WrongAccounts.into());
    };
    let (from, to, max_in, n) = (d.u8()?, d.u8()?, d.u64()?, d.u8()? as usize);
    let clock = Clock::get()?;
    let mut v = load(vault)?;
    only(keeper, &v.keeper)?;
    ensure!(v.paused == 0, Paused);
    ensure!(from != to, NoSuchPool);
    let (pin, pout) = (*v.pool(from)?, v.ready(to, clock.unix_timestamp)?);
    ensure!(same(authority.address(), &AUTHORITY) && same(jupiter.address(), &JUPITER), WrongAccounts);
    ensure!(same(from_tokens.address(), &pin.tokens) && same(to_tokens.address(), &pout.tokens), WrongAccounts);
    ensure!(max_in > 0 && max_in <= pin.balance, TooSmall);
    ensure!(n <= rest.len(), WrongAccounts);
    let (states, route) = rest.split_at(n);
    let (nav, [Some((rate_in, _)), Some((rate_out, _))]) = v.value(states, clock.epoch, Some(from), Some(to))? else {
        return Err(HopError::NoSuchPool.into());
    };

    // The swap may see only the two token accounts of this hop, never the vault's others.
    for x in route.iter().filter(|x| is_tokens(x) && !same(x.address(), from_tokens.address()) && !same(x.address(), to_tokens.address())) {
        let t = x.try_borrow()?;
        ensure!(t[32..64] != AUTHORITY.as_array()[..] || v.listed().iter().all(|p| p.mint.as_array()[..] != t[..32]), UnsafeSwap);
    }

    let (in_before, out_before) = (read_tokens(from_tokens)?, read_tokens(to_tokens)?);
    swap(route, d.0)?;

    // Trust nothing the swap says. Look at what actually moved.
    let (in_after, out_after) = (read_tokens(from_tokens)?, read_tokens(to_tokens)?);
    ensure!(in_after.safe && out_after.safe, UnsafeSwap);
    let spent = in_before.amount.checked_sub(in_after.amount).ok_or(HopError::UnsafeSwap)?;
    let got = out_after.amount.checked_sub(out_before.amount).ok_or(HopError::UnsafeSwap)?;
    ensure!(spent > 0 && spent <= max_in, UnsafeSwap);

    let (value_in, value_out) = (rate_in.value(spent)?, rate_out.value(got)?);
    let loss = value_in.saturating_sub(value_out);
    let over = |loss: u64, base: u64, bps: u16| loss as u128 * BPS as u128 > base as u128 * bps as u128;
    ensure!(!over(loss, value_in, v.max_hop_loss_bps), HopTooExpensive);
    if v.loss_epoch != clock.epoch {
        v.loss_epoch = clock.epoch;
        v.epoch_loss = 0;
    }
    // Each loss counts as a share of the vault at that moment, rounded up. Counting plain SOL would let
    // someone with the keeper key stretch the limit by making the vault look big with a short deposit.
    let part = mul_div(loss, PARTS, nav)? + (loss > 0) as u128;
    v.epoch_loss = add(v.epoch_loss, to_u64(part)?)?;
    ensure!(v.epoch_loss <= v.max_epoch_loss_bps as u64 * (PARTS / BPS), BudgetSpent);

    let p = v.pool(from)?;
    p.balance = sub(p.balance, spent)?;
    v.credit(to, got)?;
    v.hops = v.hops.saturating_add(1);
    log(&[b"hop", pin.mint.as_array(), pout.mint.as_array(), &spent.to_le_bytes(), &got.to_le_bytes(), &value_in.to_le_bytes(), &value_out.to_le_bytes()]);
    Ok(())
}

/// Calls Jupiter with the route's accounts. Only the vault's authority signs.
#[inline(never)]
fn swap(route: &[AccountView], data: &[u8]) -> Res<()> {
    let first = route.first().ok_or(HopError::WrongAccounts)?;
    ensure!(route.len() <= MAX_ROUTE, WrongAccounts);
    let mut infos = [first; MAX_ROUTE];
    let mut metas = [const { InstructionAccount::readonly(&SYSTEM) }; MAX_ROUTE];
    for (i, x) in route.iter().enumerate() {
        infos[i] = x;
        metas[i] = InstructionAccount::new(x.address(), x.is_writable(), same(x.address(), &AUTHORITY));
    }
    let (Some(accounts), Some(infos)) = (metas.get(..route.len()), infos.get(..route.len())) else {
        return Err(HopError::WrongAccounts.into());
    };
    call(&InstructionView { program_id: &JUPITER, accounts, data }, infos)
}
/// On its own because it needs almost a whole stack frame.
#[inline(never)]
fn call(i: &InstructionView, infos: &[&AccountView]) -> Res<()> {
    let seeds = [Seed::from(b"authority"), Seed::from(&AUTHORITY_BUMP)];
    invoke_signed_with_bounds::<MAX_ROUTE, _>(i, infos, &[Signer::from(&seeds)])
}

// ---- anyone ----

/// Deposits the target staking token.
/// Accounts: user, vault, mint authority, mint, treasury, user's tokens, vault's tokens, user's hopSOL, token,
/// then the states of held pools and the target.
fn deposit(a: &mut [AccountView], mut d: Args) -> Res<()> {
    let [user, vault, mint_authority, mint, treasury, user_tokens, vault_tokens, user_shares, _token, states @ ..] = a else {
        return Err(HopError::WrongAccounts.into());
    };
    let (amount, min_shares) = (d.u64()?, d.u64()?);
    d.end()?;
    let clock = Clock::get()?;
    let mut v = load(vault)?;
    ensure!(user.is_signer(), Unauthorized);
    ensure!(v.paused == 0, Paused);
    let i = v.target;
    let target = v.ready(i, clock.unix_timestamp)?;
    ensure!(same(mint.address(), &MINT) && same(mint_authority.address(), &MINT_AUTHORITY), WrongAccounts);
    ensure!(same(treasury.address(), &v.treasury) && same(vault_tokens.address(), &target.tokens), WrongAccounts);

    let (nav, [_, Some((rate, held))]) = v.value(states, clock.epoch, None, Some(i))? else {
        return Err(HopError::NoSuchPool.into());
    };
    // Deposits count at book value and withdrawals pay out a bit of everything. While the vault holds other tokens
    // too, that would let anyone trade a token bought below book value for them. So everything but dust must be in the target.
    ensure!(sub(nav, held)? <= MIN_DEPOSIT_LAMPORTS, Rebalancing);

    let supply = read_mint(mint)?.supply;
    let fee = v.take_fee(nav, supply)?;
    let first = supply == 0 || nav == 0; // then there is no fee either
    mint_shares(mint, treasury, mint_authority, if first { BASE_SHARES } else { fee })?;
    let supply = add(supply, fee)?;

    let value = rate.value(amount)?;
    ensure!(value >= if first { MIN_FIRST_DEPOSIT_LAMPORTS } else { MIN_DEPOSIT_LAMPORTS }, TooSmall);
    ensure!(add(nav, value)? <= v.cap_lamports, CapReached);
    let shares = if first { sub(value, BASE_SHARES)? } else { to_u64(mul_div(value, supply, nav)?)? };
    // With this many shares, rounding down can cost the depositor at most 0.1%, whatever the share price.
    ensure!(shares >= MIN_SHARES && shares >= min_shares, Slippage);
    if first {
        v.high_water = (PRICE_SCALE as u128).to_le_bytes();
    }

    transfer(user_tokens, vault_tokens, user, amount, &[])?;
    mint_shares(mint, user_shares, mint_authority, shares)?;
    v.credit(i, amount)?;
    log(&[b"deposit", user.address().as_array(), target.mint.as_array(), &amount.to_le_bytes(), &value.to_le_bytes(), &shares.to_le_bytes()]);
    Ok(())
}

/// Burns hopSOL and pays out the same share of every holding. Never paused, needs no price.
/// Accounts: user, vault, authority, mint, user's hopSOL, token,
/// then for each held pool in list order the vault's token account and yours.
fn withdraw(a: &mut [AccountView], mut d: Args) -> Res<()> {
    let [user, vault, authority, mint, user_shares, _token, pairs @ ..] = a else {
        return Err(HopError::WrongAccounts.into());
    };
    let shares = d.u64()?;
    d.end()?;
    let mut v = load(vault)?;
    ensure!(user.is_signer(), Unauthorized);
    ensure!(same(mint.address(), &MINT) && same(authority.address(), &AUTHORITY), WrongAccounts);
    ensure!(shares > 0, TooSmall);
    let supply = read_mint(mint)?.supply;
    burn(user_shares, mint, user, shares)?;

    let seeds = [Seed::from(b"authority"), Seed::from(&AUTHORITY_BUMP)];
    let by = [Signer::from(&seeds)];
    let (mut it, mut paid, n) = (pairs.iter(), false, v.listed().len());
    for p in v.pools.iter_mut().take(n).filter(|p| p.balance > 0) {
        let (Some(from), Some(to)) = (it.next(), it.next()) else { return Err(HopError::WrongAccounts.into()) };
        ensure!(same(from.address(), &p.tokens) && !same(from.address(), to.address()), WrongAccounts);
        let out = to_u64(mul_div(p.balance, shares, supply)?)?;
        p.balance = sub(p.balance, out)?;
        if out > 0 {
            paid = true;
            transfer(from, to, authority, out, &by)?;
        }
    }
    ensure!(it.next().is_none(), WrongAccounts);
    ensure!(paid, TooSmall);
    log(&[b"withdraw", user.address().as_array(), &shares.to_le_bytes()]);
    Ok(())
}

/// Books the fee on gains so far. Anyone can call it.
/// Accounts: vault, mint authority, mint, treasury, token, then the states of held pools.
fn accrue(a: &mut [AccountView], d: Args) -> Res<()> {
    let [vault, mint_authority, mint, treasury, _token, states @ ..] = a else {
        return Err(HopError::WrongAccounts.into());
    };
    d.end()?;
    let mut v = load(vault)?;
    ensure!(same(mint.address(), &MINT) && same(mint_authority.address(), &MINT_AUTHORITY) && same(treasury.address(), &v.treasury), WrongAccounts);
    let (nav, _) = v.value(states, Clock::get()?.epoch, None, None)?;
    let fee = v.take_fee(nav, read_mint(mint)?.supply)?;
    mint_shares(mint, treasury, mint_authority, fee)
}
