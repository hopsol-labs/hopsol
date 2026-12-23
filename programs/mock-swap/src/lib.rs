//! TEST ONLY. Loaded at Jupiter's address inside the test VM to play an honest or hostile swap.
//! data: [mode u8][in u64][out u64]; accounts: authority, from, to, pot_in, pot_out, pot_authority, token program
use anchor_lang::prelude::*;
use anchor_lang::solana_program::{entrypoint, entrypoint::ProgramResult, program::{invoke, invoke_signed}};
use anchor_spl::token::spl_token;

entrypoint!(process);
fn process(id: &Pubkey, a: &[AccountInfo], d: &[u8]) -> ProgramResult {
    let n = |i: usize| u64::from_le_bytes(d[i..i + 8].try_into().unwrap());
    let t = spl_token::ID;
    let (inn, out) = (n(1), n(9));
    let bump = [Pubkey::find_program_address(&[b"pot"], id).1];
    invoke(&spl_token::instruction::transfer(&t, a[1].key, a[3].key, a[0].key, &[], inn)?, a)?;
    if out > 0 {
        invoke_signed(&spl_token::instruction::transfer(&t, a[4].key, a[2].key, a[5].key, &[], out)?, a, &[&[b"pot", &bump]])?;
    }
    if d[0] == 1 {
        // hostile: leave ourselves an approval on the vault's account
        invoke(&spl_token::instruction::approve(&t, a[2].key, a[5].key, a[0].key, &[], u64::MAX)?, a)?;
    }
    Ok(())
}
