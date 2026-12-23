#![no_std]
use pinocchio::{account_info::AccountInfo, program_error::ProgramError, pubkey::Pubkey};
pinocchio::program_entrypoint!(run, 3);
pinocchio::no_allocator!();
pinocchio::nostd_panic_handler!();
type Res<T> = Result<T, ProgramError>;
const MATH: ProgramError = ProgramError::ArithmeticOverflow;
fn muldiv(a: u64, b: u64, d: u64) -> Res<u64> {
    (a as u128 * b as u128).checked_div(d as u128).and_then(|x| u64::try_from(x).ok()).ok_or(MATH)
}
fn at(d: &[u8], i: usize) -> u64 { u64::from_le_bytes(d[i * 8..i * 8 + 8].try_into().unwrap()) }
fn need(ok: bool, code: u32) -> Res<()> { if ok { Ok(()) } else { Err(ProgramError::Custom(code)) } }
fn run(id: &Pubkey, a: &[AccountInfo], data: &[u8]) -> Res<()> {
    let [user, state] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    if data.len() != 16 || !user.is_signer() || !state.is_owned_by(id) || state.data_len() != 40 { return Err(ProgramError::InvalidArgument); }
    let (amount, min) = (at(data, 0), at(data, 1));
    let mut d = state.try_borrow_mut_data()?;
    let (balance, supply, sol, tok, cap) = (at(&d, 0), at(&d, 1), at(&d, 2), at(&d, 3), at(&d, 4));
    let nav = muldiv(balance, sol, tok)?;
    let value = muldiv(amount, sol, tok)?;
    need(value >= 1_000_000, 20)?;
    need(nav.checked_add(value).ok_or(MATH)? <= cap, 21)?;
    let shares = muldiv(value, supply, nav)?;
    need(shares >= 1000 && shares >= min, 22)?;
    d[..8].copy_from_slice(&balance.checked_add(amount).ok_or(MATH)?.to_le_bytes());
    d[8..16].copy_from_slice(&supply.checked_add(shares).ok_or(MATH)?.to_le_bytes());
    Ok(())
}
