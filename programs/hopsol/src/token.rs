//! The few calls hopSOL makes to the System, Token and Associated Token programs.
//! Program addresses are fixed here, so a caller cannot swap in a fake one.
use crate::{ensure, Res};
use pinocchio::{
    cpi::{invoke, invoke_signed, Signer},
    instruction::{InstructionAccount, InstructionView},
    sysvars::{rent::Rent, Sysvar},
    AccountView, Address,
};

pub const SYSTEM: Address = Address::new_from_array([0; 32]);
pub const TOKEN: Address = Address::from_str_const("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const ATA: Address = Address::from_str_const("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
pub const TOKEN_LEN: usize = 165;

/// These two are never inlined: comparing addresses in place made the program far bigger.
#[inline(never)]
pub fn same(a: &Address, b: &Address) -> bool {
    a == b
}
#[inline(never)]
pub fn owned(a: &AccountView, by: &Address) -> bool {
    a.owned_by(by)
}
fn key(d: &[u8]) -> Address {
    let mut k = [0; 32];
    k.copy_from_slice(&d[..32]);
    Address::new_from_array(k)
}
fn number(d: &[u8]) -> u64 {
    let mut n = [0; 8];
    n.copy_from_slice(&d[..8]);
    u64::from_le_bytes(n)
}

pub struct Tokens {
    pub mint: Address,
    pub owner: Address,
    pub amount: u64,
    /// Somebody else may spend from it or close it.
    pub shared: bool,
}
pub fn is_tokens(a: &AccountView) -> bool {
    owned(a, &TOKEN) && a.data_len() == TOKEN_LEN
}
pub fn read_tokens(a: &AccountView) -> Res<Tokens> {
    ensure!(is_tokens(a), WrongAccounts);
    let d = a.try_borrow()?;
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
pub fn read_mint(a: &AccountView) -> Res<Mint> {
    ensure!(owned(a, &TOKEN) && a.data_len() == 82, WrongAccounts);
    let d = a.try_borrow()?;
    ensure!(d[45] == 1, WrongAccounts);
    Ok(Mint { supply: number(&d[36..]), decimals: d[44], can_freeze: d[46..50] != [0; 4] })
}

/// Token instructions that take two writable accounts, an owner and an amount.
fn token_call(op: u8, a: &AccountView, b: &AccountView, owner: &AccountView, amount: u64, by: &[Signer]) -> Res<()> {
    let mut data = [op; 9];
    data[1..].copy_from_slice(&amount.to_le_bytes());
    let accounts = [InstructionAccount::writable(a.address()), InstructionAccount::writable(b.address()), InstructionAccount::readonly_signer(owner.address())];
    invoke_signed(&InstructionView { program_id: &TOKEN, accounts: &accounts, data: &data }, &[a, b, owner], by)
}
pub fn transfer(from: &AccountView, to: &AccountView, owner: &AccountView, amount: u64, by: &[Signer]) -> Res<()> {
    token_call(3, from, to, owner, amount, by)
}
pub fn mint_to(mint: &AccountView, to: &AccountView, authority: &AccountView, amount: u64, by: &[Signer]) -> Res<()> {
    token_call(7, mint, to, authority, amount, by)
}
pub fn burn(from: &AccountView, mint: &AccountView, owner: &AccountView, amount: u64) -> Res<()> {
    token_call(8, from, mint, owner, amount, &[])
}
/// 9 decimals, minted only by `authority`, and nobody can freeze it.
pub fn init_mint(mint: &AccountView, authority: &Address) -> Res<()> {
    let mut data = [0; 35];
    data[0] = 20;
    data[1] = 9;
    data[2..34].copy_from_slice(authority.as_array());
    invoke(&InstructionView { program_id: &TOKEN, accounts: &[InstructionAccount::writable(mint.address())], data: &data }, &[mint])
}

/// Creates `owner`'s standard token account for `mint` if it is missing. The program called here
/// checks that `at` is the right address.
pub fn open_tokens(payer: &AccountView, at: &AccountView, owner: &AccountView, mint: &AccountView, system: &AccountView, token: &AccountView) -> Res<()> {
    let accounts = [
        InstructionAccount::writable_signer(payer.address()),
        InstructionAccount::writable(at.address()),
        InstructionAccount::readonly(owner.address()),
        InstructionAccount::readonly(mint.address()),
        InstructionAccount::readonly(&SYSTEM),
        InstructionAccount::readonly(&TOKEN),
    ];
    invoke(&InstructionView { program_id: &ATA, accounts: &accounts, data: &[1] }, &[payer, at, owner, mint, system, token])
}

/// Creates one of this program's own accounts. Works even if a stranger already sent SOL to the address.
pub fn create(payer: &AccountView, at: &AccountView, space: usize, owner: &Address, by: &[Signer]) -> Res<()> {
    let missing = Rent::get()?.try_minimum_balance(space)?.saturating_sub(at.lamports());
    if missing > 0 {
        let mut data = [0; 12];
        data[0] = 2; // transfer
        data[4..].copy_from_slice(&missing.to_le_bytes());
        let accounts = [InstructionAccount::writable_signer(payer.address()), InstructionAccount::writable(at.address())];
        invoke(&InstructionView { program_id: &SYSTEM, accounts: &accounts, data: &data }, &[payer, at])?;
    }
    let accounts = [InstructionAccount::writable_signer(at.address())];
    let mut data = [0; 12];
    data[0] = 8; // allocate
    data[4..].copy_from_slice(&(space as u64).to_le_bytes());
    invoke_signed(&InstructionView { program_id: &SYSTEM, accounts: &accounts, data: &data }, &[at], by)?;
    let mut data = [0; 36];
    data[0] = 1; // assign
    data[4..].copy_from_slice(owner.as_array());
    invoke_signed(&InstructionView { program_id: &SYSTEM, accounts: &accounts, data: &data }, &[at], by)
}
