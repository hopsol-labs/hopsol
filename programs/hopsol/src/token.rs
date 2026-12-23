//! The few calls hopSOL makes to the System, Token and Associated Token programs.
//! Program addresses are fixed here, so a caller cannot swap in a fake one.
use crate::{ensure, error::HopError, Res};
use pinocchio::{
    account_info::AccountInfo,
    cpi::{invoke, invoke_signed},
    instruction::{AccountMeta, Instruction, Signer},
    pubkey::Pubkey,
    sysvars::{rent::Rent, Sysvar},
};
use pinocchio_pubkey::pubkey;

pub const SYSTEM: Pubkey = [0; 32];
pub const TOKEN: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const ATA: Pubkey = pubkey!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
pub const TOKEN_LEN: usize = 165;

/// These two are never inlined: comparing addresses in place made the program far bigger.
#[inline(never)]
pub fn same(a: &Pubkey, b: &Pubkey) -> bool {
    a == b
}
#[inline(never)]
pub fn owned(a: &AccountInfo, by: &Pubkey) -> bool {
    a.is_owned_by(by)
}
fn key(d: &[u8]) -> Pubkey {
    let mut k = [0; 32];
    k.copy_from_slice(&d[..32]);
    k
}
fn number(d: &[u8]) -> u64 {
    let mut n = [0; 8];
    n.copy_from_slice(&d[..8]);
    u64::from_le_bytes(n)
}

pub struct Tokens {
    pub mint: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
    /// Somebody else may spend from it or close it.
    pub shared: bool,
}
pub fn is_tokens(a: &AccountInfo) -> bool {
    owned(a, &TOKEN) && a.data_len() == TOKEN_LEN
}
pub fn read_tokens(a: &AccountInfo) -> Res<Tokens> {
    ensure!(is_tokens(a), WrongAccounts);
    let d = a.try_borrow_data()?;
    ensure!(d[108] == 1, WrongAccounts); // set up and not frozen
    Ok(Tokens {
        mint: key(&d[0..]),
        owner: key(&d[32..]),
        amount: number(&d[64..]),
        shared: d[72..76] != [0; 4] || d[129..133] != [0; 4],
    })
}

pub struct Mint {
    pub supply: u64,
    pub decimals: u8,
    pub can_freeze: bool,
}
pub fn read_mint(a: &AccountInfo) -> Res<Mint> {
    ensure!(owned(a, &TOKEN) && a.data_len() == 82, WrongAccounts);
    let d = a.try_borrow_data()?;
    ensure!(d[45] == 1, WrongAccounts);
    Ok(Mint { supply: number(&d[36..]), decimals: d[44], can_freeze: d[46..50] != [0; 4] })
}

/// Token instructions that take two writable accounts, an owner and an amount.
fn token_call(op: u8, a: &AccountInfo, b: &AccountInfo, owner: &AccountInfo, amount: u64, by: &[Signer]) -> Res<()> {
    let mut data = [op; 9];
    data[1..].copy_from_slice(&amount.to_le_bytes());
    let accounts = [AccountMeta::writable(a.key()), AccountMeta::writable(b.key()), AccountMeta::readonly_signer(owner.key())];
    invoke_signed(&Instruction { program_id: &TOKEN, accounts: &accounts, data: &data }, &[a, b, owner], by)
}
pub fn transfer(from: &AccountInfo, to: &AccountInfo, owner: &AccountInfo, amount: u64, by: &[Signer]) -> Res<()> {
    token_call(3, from, to, owner, amount, by)
}
pub fn mint_to(mint: &AccountInfo, to: &AccountInfo, authority: &AccountInfo, amount: u64, by: &[Signer]) -> Res<()> {
    token_call(7, mint, to, authority, amount, by)
}
pub fn burn(from: &AccountInfo, mint: &AccountInfo, owner: &AccountInfo, amount: u64) -> Res<()> {
    token_call(8, from, mint, owner, amount, &[])
}
/// 9 decimals, minted only by `authority`, and nobody can freeze it.
pub fn init_mint(mint: &AccountInfo, authority: &Pubkey) -> Res<()> {
    let mut data = [0; 35];
    data[0] = 20;
    data[1] = 9;
    data[2..34].copy_from_slice(authority);
    invoke(&Instruction { program_id: &TOKEN, accounts: &[AccountMeta::writable(mint.key())], data: &data }, &[mint])
}

/// Creates `owner`'s standard token account for `mint` if it is missing. The program called here
/// checks that `at` is the right address.
pub fn open_tokens(payer: &AccountInfo, at: &AccountInfo, owner: &AccountInfo, mint: &AccountInfo, system: &AccountInfo, token: &AccountInfo) -> Res<()> {
    let accounts = [
        AccountMeta::writable_signer(payer.key()),
        AccountMeta::writable(at.key()),
        AccountMeta::readonly(owner.key()),
        AccountMeta::readonly(mint.key()),
        AccountMeta::readonly(&SYSTEM),
        AccountMeta::readonly(&TOKEN),
    ];
    invoke(&Instruction { program_id: &ATA, accounts: &accounts, data: &[1] }, &[payer, at, owner, mint, system, token])
}

/// Smallest balance an account of this size may have. The network's multiplier is stored as a decimal
/// that is only ever 1 or 2, so compare its bits instead of pulling in decimal maths.
#[allow(deprecated)]
fn rent(space: usize) -> Res<u64> {
    let r = Rent::get()?;
    let times = match r.exemption_threshold.to_bits() {
        x if x == 1f64.to_bits() => 1,
        x if x == 2f64.to_bits() => 2,
        _ => return Err(HopError::Math.into()),
    };
    (space as u64 + 128).checked_mul(r.lamports_per_byte_year).and_then(|x| x.checked_mul(times)).ok_or(HopError::Math.into())
}

/// Creates one of this program's own accounts. Works even if a stranger already sent SOL to the address.
pub fn create(payer: &AccountInfo, at: &AccountInfo, space: usize, owner: &Pubkey, by: &[Signer]) -> Res<()> {
    let missing = rent(space)?.saturating_sub(at.lamports());
    if missing > 0 {
        let mut data = [0; 12];
        data[0] = 2; // transfer
        data[4..].copy_from_slice(&missing.to_le_bytes());
        let accounts = [AccountMeta::writable_signer(payer.key()), AccountMeta::writable(at.key())];
        invoke(&Instruction { program_id: &SYSTEM, accounts: &accounts, data: &data }, &[payer, at])?;
    }
    let accounts = [AccountMeta::writable_signer(at.key())];
    let mut data = [0; 12];
    data[0] = 8; // allocate
    data[4..].copy_from_slice(&(space as u64).to_le_bytes());
    invoke_signed(&Instruction { program_id: &SYSTEM, accounts: &accounts, data: &data }, &[at], by)?;
    let mut data = [0; 36];
    data[0] = 1; // assign
    data[4..].copy_from_slice(owner);
    invoke_signed(&Instruction { program_id: &SYSTEM, accounts: &accounts, data: &data }, &[at], by)
}
