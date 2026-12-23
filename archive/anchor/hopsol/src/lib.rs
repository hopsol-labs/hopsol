//! hopSOL: one token backed by whichever SOL staking token pays best.
//!
//! * Deposit the current target staking token, get hopSOL.
//! * The keeper may swap the vault from one listed staking token to another through Jupiter.
//!   It can never send funds elsewhere, and what a swap may cost is capped per hop and per epoch.
//! * Burn hopSOL any time for your exact share of what the vault holds. This works even when
//!   paused and needs no price, no keeper and no market.
use anchor_lang::prelude::*;
use anchor_lang::solana_program::{instruction::{AccountMeta, Instruction}, program::invoke_signed, program_option::COption};
use anchor_spl::associated_token::{get_associated_token_address, AssociatedToken};
use anchor_spl::token::{self, spl_token, Burn, Mint, MintTo, Token, TokenAccount, Transfer};

pub mod error;
pub mod pools;
pub mod state;
use error::HopError;
use state::*;

declare_id!("DcPSicnVHinGjScWvT3dARJcnw5q1pyUtdMSnf2hTGK8");

pub const JUPITER: Pubkey = pubkey!("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");

#[program]
pub mod hopsol {
    use super::*;

    /// Only the program's upgrade authority can call this, so nobody can set it up before us.
    pub fn initialize(ctx: Context<Initialize>, keeper: Pubkey, config: Config) -> Result<()> {
        config.check()?;
        let v = &mut ctx.accounts.vault;
        v.admin = ctx.accounts.admin.key();
        v.keeper = keeper;
        v.mint = ctx.accounts.mint.key();
        v.treasury = ctx.accounts.treasury.key();
        v.config = config;
        v.high_water = PRICE_SCALE;
        v.bump = ctx.bumps.vault;
        v.authority_bump = ctx.bumps.authority;
        v.mint_authority_bump = ctx.bumps.mint_authority;
        Ok(())
    }

    // ---- admin ----

    pub fn set_config(ctx: Context<Admin>, config: Config) -> Result<()> {
        config.check()?;
        ctx.accounts.vault.config = config;
        Ok(())
    }
    pub fn set_keeper(ctx: Context<Admin>, keeper: Pubkey) -> Result<()> {
        ctx.accounts.vault.keeper = keeper;
        Ok(())
    }
    pub fn set_paused(ctx: Context<Admin>, paused: bool) -> Result<()> {
        ctx.accounts.vault.paused = paused;
        Ok(())
    }
    pub fn propose_admin(ctx: Context<Admin>, admin: Pubkey) -> Result<()> {
        ctx.accounts.vault.pending_admin = admin;
        Ok(())
    }
    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        let v = &mut ctx.accounts.vault;
        require_keys_eq!(ctx.accounts.new_admin.key(), v.pending_admin, HopError::Unauthorized);
        v.admin = v.pending_admin;
        v.pending_admin = Pubkey::default();
        Ok(())
    }

    /// Lists a staking pool. It can receive funds only after a 24 hour wait, so holders can
    /// see it coming and leave. The very first pool is ready at once: there are no holders yet.
    pub fn add_pool(ctx: Context<AddPool>) -> Result<()> {
        let mint = ctx.accounts.lst_mint.key();
        let state = ctx.accounts.pool_state.to_account_info();
        pools::read_rate(&state, &mint, None)?;
        let now = Clock::get()?.unix_timestamp;
        let v = &mut ctx.accounts.vault;
        require!(v.pools.len() < MAX_POOLS, HopError::TooManyPools);
        require!(v.pools.iter().all(|p| p.mint != mint), HopError::DuplicatePool);
        let active_at = if v.pools.is_empty() && ctx.accounts.mint.supply == 0 {
            now
        } else {
            now.checked_add(POOL_DELAY_SECS).ok_or(HopError::Math)?
        };
        v.pools.push(PoolEntry { mint, state: state.key(), balance: 0, active_at, enabled: true });
        emit!(PoolAdded { mint, active_at });
        Ok(())
    }

    /// Turning a pool off is instant. Turning it back on restarts the 24 hour wait.
    pub fn set_pool_enabled(ctx: Context<Admin>, index: u8, enabled: bool) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let p = ctx.accounts.vault.pool_mut(index)?;
        if enabled && !p.enabled {
            p.active_at = now.checked_add(POOL_DELAY_SECS).ok_or(HopError::Math)?;
        }
        p.enabled = enabled;
        Ok(())
    }

    // ---- keeper ----

    /// Picks which pool takes new deposits.
    pub fn set_target(ctx: Context<Keeper>, index: u8) -> Result<()> {
        let v = &mut ctx.accounts.vault;
        v.require_ready(index, Clock::get()?.unix_timestamp)?;
        v.target = index;
        Ok(())
    }

    /// Swaps part or all of one holding into another through Jupiter.
    /// Remaining accounts: first `nav_accounts` pool states, then Jupiter's own accounts.
    pub fn hop<'info>(
        ctx: Context<'_, '_, 'info, 'info, Hop<'info>>,
        from: u8,
        to: u8,
        max_in: u64,
        nav_accounts: u8,
        data: Vec<u8>,
    ) -> Result<()> {
        let clock = Clock::get()?;
        let a = ctx.accounts;
        require!(!a.vault.paused, HopError::Paused);
        require!(from != to, HopError::NoSuchPool);
        a.vault.require_ready(to, clock.unix_timestamp)?;
        let n = nav_accounts as usize;
        require!(n <= ctx.remaining_accounts.len(), HopError::WrongAccounts);
        let (states, route) = ctx.remaining_accounts.split_at(n);

        let rates = a.vault.rates(Some(to), states, clock.epoch)?;
        let nav = a.vault.nav(&rates)?;
        let (rate_in, rate_out) = (
            rates[from as usize].ok_or(HopError::NoSuchPool)?,
            rates[to as usize].ok_or(HopError::NoSuchPool)?,
        );
        let auth = a.authority.key();
        let (pin, pout) = (*a.vault.pool(from)?, *a.vault.pool(to)?);
        require_keys_eq!(a.from_tokens.key(), get_associated_token_address(&auth, &pin.mint), HopError::WrongAccounts);
        require_keys_eq!(a.to_tokens.key(), get_associated_token_address(&auth, &pout.mint), HopError::WrongAccounts);
        require!(max_in > 0 && max_in <= pin.balance, HopError::TooSmall);

        // The swap may see only the two token accounts of this hop, never the vault's others.
        for acc in route {
            if *acc.owner == token::ID && acc.data_len() == spl_token::state::Account::LEN_ {
                let d = acc.try_borrow_data()?;
                let mint = Pubkey::try_from(&d[0..32]).map_err(|_| HopError::UnsafeSwap)?;
                if d[32..64] == auth.to_bytes()
                    && a.vault.pools.iter().any(|p| p.mint == mint)
                {
                    require!(
                        acc.key() == a.from_tokens.key() || acc.key() == a.to_tokens.key(),
                        HopError::UnsafeSwap
                    );
                }
            }
        }

        let (in_before, out_before) = (a.from_tokens.amount, a.to_tokens.amount);
        let metas = route
            .iter()
            .map(|x| AccountMeta {
                pubkey: x.key(),
                is_signer: x.key() == auth,
                is_writable: x.is_writable,
            })
            .collect();
        let bump = [a.vault.authority_bump];
        invoke_signed(
            &Instruction { program_id: JUPITER, accounts: metas, data },
            route,
            &[&[b"authority", &bump]],
        )?;

        // Trust nothing the swap says. Look at what actually moved.
        a.from_tokens.reload()?;
        a.to_tokens.reload()?;
        for t in [&a.from_tokens, &a.to_tokens] {
            require!(
                t.owner == auth && t.delegate == COption::None && t.close_authority == COption::None,
                HopError::UnsafeSwap
            );
        }
        let spent = in_before.checked_sub(a.from_tokens.amount).ok_or(HopError::UnsafeSwap)?;
        let got = a.to_tokens.amount.checked_sub(out_before).ok_or(HopError::UnsafeSwap)?;
        require!(spent > 0 && spent <= max_in, HopError::UnsafeSwap);

        let (value_in, value_out) = (rate_in.value(spent)?, rate_out.value(got)?);
        let loss = value_in.saturating_sub(value_out);
        let c = a.vault.config;
        let over = |loss: u64, base: u64, bps: u16| loss as u128 * BPS as u128 > base as u128 * bps as u128;
        require!(!over(loss, value_in, c.max_hop_loss_bps), HopError::HopTooExpensive);

        let v = &mut a.vault;
        if v.loss_epoch != clock.epoch {
            v.loss_epoch = clock.epoch;
            v.epoch_loss = 0;
        }
        v.epoch_loss = v.epoch_loss.checked_add(loss).ok_or(HopError::Math)?;
        require!(!over(v.epoch_loss, nav, c.max_epoch_loss_bps), HopError::BudgetSpent);

        let p = v.pool_mut(from)?;
        p.balance = p.balance.checked_sub(spent).ok_or(HopError::Math)?;
        let p = v.pool_mut(to)?;
        p.balance = p.balance.checked_add(got).ok_or(HopError::Math)?;
        v.hops = v.hops.saturating_add(1);
        emit!(Hopped { from: pin.mint, to: pout.mint, spent, got, value_in, value_out, at: clock.unix_timestamp });
        Ok(())
    }

    // ---- anyone ----

    /// Deposits the target staking token. Remaining accounts: states of held pools and the target.
    pub fn deposit<'info>(ctx: Context<'_, '_, 'info, 'info, Deposit<'info>>, amount: u64, min_shares: u64) -> Result<()> {
        let clock = Clock::get()?;
        let a = ctx.accounts;
        require!(!a.vault.paused, HopError::Paused);
        let t = a.vault.target;
        a.vault.require_ready(t, clock.unix_timestamp)?;
        let target = *a.vault.pool(t)?;
        require_keys_eq!(
            a.vault_tokens.key(),
            get_associated_token_address(&a.authority.key(), &target.mint),
            HopError::WrongAccounts
        );

        let rates = a.vault.rates(Some(t), ctx.remaining_accounts, clock.epoch)?;
        let nav = a.vault.nav(&rates)?;
        let fee = a.vault.take_fee(nav, a.mint.supply)?;
        mint_shares(&a.vault, &a.token_program, &a.mint, &a.treasury, &a.mint_authority, fee)?;
        let supply = a.mint.supply.checked_add(fee).ok_or(HopError::Math)?;

        let value = rates[t as usize].ok_or(HopError::NoSuchPool)?.value(amount)?;
        let first = supply == 0 || nav == 0;
        require!(value >= if first { MIN_FIRST_DEPOSIT_LAMPORTS } else { MIN_DEPOSIT_LAMPORTS }, HopError::TooSmall);
        let after = nav.checked_add(value).ok_or(HopError::Math)?;
        require!(after <= a.vault.config.cap_lamports, HopError::CapReached);
        let shares = if first { value } else { to_u64(mul_div(value as u128, supply as u128, nav as u128)?)? };
        require!(shares > 0 && shares >= min_shares, HopError::Slippage);
        if first {
            a.vault.high_water = PRICE_SCALE;
        }

        token::transfer(
            CpiContext::new(
                a.token_program.to_account_info(),
                Transfer {
                    from: a.user_tokens.to_account_info(),
                    to: a.vault_tokens.to_account_info(),
                    authority: a.user.to_account_info(),
                },
            ),
            amount,
        )?;
        mint_shares(&a.vault, &a.token_program, &a.mint, &a.user_shares, &a.mint_authority, shares)?;
        let p = a.vault.pool_mut(t)?;
        p.balance = p.balance.checked_add(amount).ok_or(HopError::Math)?;
        emit!(Deposited { user: a.user.key(), mint: target.mint, amount, value, shares });
        Ok(())
    }

    /// Burns hopSOL and pays out the same share of every holding. Never paused, needs no price.
    /// Remaining accounts: for each held pool in list order, the vault's token account then yours.
    pub fn withdraw<'info>(ctx: Context<'_, '_, 'info, 'info, Withdraw<'info>>, shares: u64) -> Result<()> {
        let a = ctx.accounts;
        require!(shares > 0, HopError::TooSmall);
        let supply = a.mint.supply;
        token::burn(
            CpiContext::new(
                a.token_program.to_account_info(),
                Burn {
                    mint: a.mint.to_account_info(),
                    from: a.user_shares.to_account_info(),
                    authority: a.user.to_account_info(),
                },
            ),
            shares,
        )?;
        let auth = a.authority.key();
        let bump = [a.vault.authority_bump];
        let mut it = ctx.remaining_accounts.iter();
        let mut paid = 0u64;
        for p in a.vault.pools.iter_mut().filter(|p| p.balance > 0) {
            let from = it.next().ok_or(HopError::WrongAccounts)?;
            let to = it.next().ok_or(HopError::WrongAccounts)?;
            require_keys_eq!(from.key(), get_associated_token_address(&auth, &p.mint), HopError::WrongAccounts);
            require_keys_neq!(from.key(), to.key(), HopError::WrongAccounts);
            let out = to_u64(mul_div(p.balance as u128, shares as u128, supply as u128)?)?;
            p.balance = p.balance.checked_sub(out).ok_or(HopError::Math)?;
            paid = paid.checked_add(out).ok_or(HopError::Math)?;
            token::transfer(
                CpiContext::new_with_signer(
                    a.token_program.to_account_info(),
                    Transfer { from: from.clone(), to: to.clone(), authority: a.authority.to_account_info() },
                    &[&[b"authority", &bump]],
                ),
                out,
            )?;
        }
        require!(it.next().is_none(), HopError::WrongAccounts);
        require!(paid > 0, HopError::TooSmall);
        emit!(Withdrawn { user: a.user.key(), shares });
        Ok(())
    }

    /// Books the fee on gains so far. Anyone can call it.
    pub fn accrue<'info>(ctx: Context<'_, '_, 'info, 'info, Accrue<'info>>) -> Result<()> {
        let a = ctx.accounts;
        let rates = a.vault.rates(None, ctx.remaining_accounts, Clock::get()?.epoch)?;
        let nav = a.vault.nav(&rates)?;
        let fee = a.vault.take_fee(nav, a.mint.supply)?;
        mint_shares(&a.vault, &a.token_program, &a.mint, &a.treasury, &a.mint_authority, fee)
    }
}

trait TokenLen {
    const LEN_: usize;
}
impl TokenLen for spl_token::state::Account {
    const LEN_: usize = 165;
}

fn mint_shares<'info>(
    vault: &Vault,
    program: &Program<'info, Token>,
    mint: &Account<'info, Mint>,
    to: &Account<'info, TokenAccount>,
    authority: &UncheckedAccount<'info>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token::mint_to(
        CpiContext::new_with_signer(
            program.to_account_info(),
            MintTo { mint: mint.to_account_info(), to: to.to_account_info(), authority: authority.to_account_info() },
            &[&[b"mint_authority", &[vault.mint_authority_bump]]],
        ),
        amount,
    )
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Vault::INIT_SPACE, seeds = [b"vault"], bump)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: empty address that owns the vault's staking tokens
    #[account(seeds = [b"authority"], bump)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: empty address that can mint hopSOL. Separate, so a swap never gets to sign as it
    #[account(seeds = [b"mint_authority"], bump)]
    pub mint_authority: UncheckedAccount<'info>,
    #[account(init, payer = admin, seeds = [b"mint"], bump, mint::decimals = 9, mint::authority = mint_authority)]
    pub mint: Box<Account<'info, Mint>>,
    /// CHECK: any wallet can be the fee receiver
    pub treasury_owner: UncheckedAccount<'info>,
    #[account(init, payer = admin, associated_token::mint = mint, associated_token::authority = treasury_owner)]
    pub treasury: Box<Account<'info, TokenAccount>>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ HopError::Unauthorized)]
    pub program: Program<'info, crate::program::Hopsol>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ HopError::Unauthorized)]
    pub program_data: Box<Account<'info, ProgramData>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Admin<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [b"vault"], bump = vault.bump, has_one = admin @ HopError::Unauthorized)]
    pub vault: Box<Account<'info, Vault>>,
}

#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub new_admin: Signer<'info>,
    #[account(mut, seeds = [b"vault"], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
}

#[derive(Accounts)]
pub struct AddPool<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [b"vault"], bump = vault.bump, has_one = admin @ HopError::Unauthorized, has_one = mint)]
    pub vault: Box<Account<'info, Vault>>,
    pub mint: Box<Account<'info, Mint>>,
    /// CHECK: owner of the vault's tokens
    #[account(seeds = [b"authority"], bump = vault.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    pub lst_mint: Box<Account<'info, Mint>>,
    /// CHECK: read_rate checks owner, type and mint
    pub pool_state: UncheckedAccount<'info>,
    #[account(init_if_needed, payer = admin, associated_token::mint = lst_mint, associated_token::authority = authority)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Keeper<'info> {
    pub keeper: Signer<'info>,
    #[account(mut, seeds = [b"vault"], bump = vault.bump, has_one = keeper @ HopError::Unauthorized)]
    pub vault: Box<Account<'info, Vault>>,
}

#[derive(Accounts)]
pub struct Hop<'info> {
    pub keeper: Signer<'info>,
    #[account(mut, seeds = [b"vault"], bump = vault.bump, has_one = keeper @ HopError::Unauthorized)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: owner of the vault's tokens
    #[account(seeds = [b"authority"], bump = vault.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    #[account(mut, token::authority = authority)]
    pub from_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::authority = authority)]
    pub to_tokens: Box<Account<'info, TokenAccount>>,
    /// CHECK: fixed address
    #[account(address = JUPITER)]
    pub jupiter: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    pub user: Signer<'info>,
    #[account(mut, seeds = [b"vault"], bump = vault.bump, has_one = mint, has_one = treasury)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: owner of the vault's tokens
    #[account(seeds = [b"authority"], bump = vault.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: mint authority
    #[account(seeds = [b"mint_authority"], bump = vault.mint_authority_bump)]
    pub mint_authority: UncheckedAccount<'info>,
    #[account(mut)]
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub treasury: Box<Account<'info, TokenAccount>>,
    #[account(mut)]
    pub user_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::authority = authority)]
    pub vault_tokens: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = mint)]
    pub user_shares: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    pub user: Signer<'info>,
    #[account(mut, seeds = [b"vault"], bump = vault.bump, has_one = mint)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: owner of the vault's tokens
    #[account(seeds = [b"authority"], bump = vault.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    #[account(mut)]
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = mint)]
    pub user_shares: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Accrue<'info> {
    #[account(mut, seeds = [b"vault"], bump = vault.bump, has_one = mint, has_one = treasury)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: mint authority
    #[account(seeds = [b"mint_authority"], bump = vault.mint_authority_bump)]
    pub mint_authority: UncheckedAccount<'info>,
    #[account(mut)]
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub treasury: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[event]
pub struct PoolAdded { pub mint: Pubkey, pub active_at: i64 }
#[event]
pub struct Hopped { pub from: Pubkey, pub to: Pubkey, pub spent: u64, pub got: u64, pub value_in: u64, pub value_out: u64, pub at: i64 }
#[event]
pub struct Deposited { pub user: Pubkey, pub mint: Pubkey, pub amount: u64, pub value: u64, pub shares: u64 }
#[event]
pub struct Withdrawn { pub user: Pubkey, pub shares: u64 }
