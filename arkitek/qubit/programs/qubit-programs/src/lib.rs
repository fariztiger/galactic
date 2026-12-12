//! QuBit's on-chain half.
//!
//! Two instructions that matter, plus the benchmark that decides Phase 4c:
//!
//! * `record_attestation` — writes a post-quantum attestation digest against a
//!   wallet, under a monotonic nonce. This is the anchor from Phase 4a, but
//!   enforced by a program instead of carried in a memo.
//! * `consume` — marks that digest as used, once. A guarded spend can require
//!   this, which is what stops an attestation being replayed for a second
//!   transfer.
//! * `bench_ntt` — runs Falcon-512's transform twice and returns fingerprints,
//!   so the compute-unit cost of a real verifier can be measured on-chain
//!   instead of guessed at.
//!
//! Nothing here verifies a Falcon signature yet. See docs/PHASE4.md: the
//! measurement comes before the port, not after.

extern crate alloc;

use alloc::vec;
use alloc::vec::Vec;
use solana_program::{
    account_info::{next_account_info, AccountInfo},
    entrypoint,
    entrypoint::ProgramResult,
    instruction::{AccountMeta, Instruction},
    msg,
    program::{invoke_signed, set_return_data},
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    sysvar::Sysvar,
};

pub mod ntt;

entrypoint!(process_instruction);

pub const TAG_RECORD: u8 = 0;
pub const TAG_CONSUME: u8 = 1;
pub const TAG_BENCH: u8 = 2;

/// The system program's address: thirty-two zero bytes. Written out instead of
/// imported because solana-program 3.x moved the system program into its own
/// crate, and hand-rolling the one instruction we need is cheaper than taking a
/// dependency for it. `system_instruction::create_account` bincode-encodes to
/// exactly this: u32 variant 0, then lamports, space, owner.
pub const SYSTEM_PROGRAM_ID: Pubkey = Pubkey::new_from_array([0u8; 32]);

pub const SEED_PREFIX: &[u8] = b"qubit";
pub const MAGIC: &[u8; 8] = b"qubitv1\0";
pub const RECORD_LEN: usize = 128;

/// Layout, little-endian, fixed width — readable by hand when you have to debug
/// an account in an explorer:
///
/// ```text
/// 0   .. 8    magic  "qubitv1\0"
/// 8   .. 40   authority
/// 40  .. 72   pq_key_hash   (sha256 of the post-quantum public key)
/// 72  .. 104  digest        (sha256 of the canonical claim)
/// 104 .. 112  nonce         u64
/// 112         scheme        1 = falcon-512, 2 = ml-dsa-44
/// 113         consumed      0 or 1
/// 114         bump
/// ```
pub struct Record {
    pub authority: Pubkey,
    pub pq_key_hash: [u8; 32],
    pub digest: [u8; 32],
    pub nonce: u64,
    pub scheme: u8,
    pub consumed: bool,
    pub bump: u8,
}

impl Record {
    fn deserialize(data: &[u8]) -> Result<Self, ProgramError> {
        if data.len() < RECORD_LEN || &data[0..8] != MAGIC {
            return Err(ProgramError::InvalidAccountData);
        }
        let mut pq_key_hash = [0u8; 32];
        pq_key_hash.copy_from_slice(&data[40..72]);
        let mut digest = [0u8; 32];
        digest.copy_from_slice(&data[72..104]);
        let mut nonce_bytes = [0u8; 8];
        nonce_bytes.copy_from_slice(&data[104..112]);
        Ok(Self {
            authority: Pubkey::new_from_array(data[8..40].try_into().unwrap()),
            pq_key_hash,
            digest,
            nonce: u64::from_le_bytes(nonce_bytes),
            scheme: data[112],
            consumed: data[113] != 0,
            bump: data[114],
        })
    }

    fn serialize_into(&self, data: &mut [u8]) {
        data[0..8].copy_from_slice(MAGIC);
        data[8..40].copy_from_slice(self.authority.as_ref());
        data[40..72].copy_from_slice(&self.pq_key_hash);
        data[72..104].copy_from_slice(&self.digest);
        data[104..112].copy_from_slice(&self.nonce.to_le_bytes());
        data[112] = self.scheme;
        data[113] = u8::from(self.consumed);
        data[114] = self.bump;
    }
}

/// System `CreateAccount`: variant 0, lamports, space, owner — 52 bytes.
fn create_account_instruction(
    from: &Pubkey,
    to: &Pubkey,
    lamports: u64,
    space: u64,
    owner: &Pubkey,
) -> Instruction {
    let mut data = Vec::with_capacity(52);
    data.extend_from_slice(&0u32.to_le_bytes());
    data.extend_from_slice(&lamports.to_le_bytes());
    data.extend_from_slice(&space.to_le_bytes());
    data.extend_from_slice(owner.as_ref());
    Instruction {
        program_id: SYSTEM_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(*from, true),
            AccountMeta::new(*to, true),
        ],
        data,
    }
}

pub fn record_address(authority: &Pubkey, program_id: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[SEED_PREFIX, authority.as_ref()], program_id)
}

pub fn process_instruction(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    match data.first() {
        Some(&TAG_RECORD) => record_attestation(program_id, accounts, &data[1..]),
        Some(&TAG_CONSUME) => consume(program_id, accounts, &data[1..]),
        Some(&TAG_BENCH) => bench_ntt(&data[1..]),
        _ => {
            msg!("qubit: unknown instruction");
            Err(ProgramError::InvalidInstructionData)
        }
    }
}

/// data: digest(32) nonce(8 LE) scheme(1) pq_key_hash(32)
fn record_attestation(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() != 32 + 8 + 1 + 32 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let mut digest = [0u8; 32];
    digest.copy_from_slice(&data[0..32]);
    let mut nonce_bytes = [0u8; 8];
    nonce_bytes.copy_from_slice(&data[32..40]);
    let nonce = u64::from_le_bytes(nonce_bytes);
    let scheme = data[40];
    if scheme != 1 && scheme != 2 {
        msg!("qubit: unsupported scheme {}", scheme);
        return Err(ProgramError::InvalidInstructionData);
    }
    let mut pq_key_hash = [0u8; 32];
    pq_key_hash.copy_from_slice(&data[41..73]);

    let accounts_iter = &mut accounts.iter();
    let record_info = next_account_info(accounts_iter)?;
    let authority = next_account_info(accounts_iter)?;
    let system_program = next_account_info(accounts_iter)?;
    if system_program.key != &SYSTEM_PROGRAM_ID {
        msg!("qubit: third account must be the system program");
        return Err(ProgramError::InvalidArgument);
    }
    if !authority.is_signer {
        msg!("qubit: authority must sign");
        return Err(ProgramError::MissingRequiredSignature);
    }

    let (expected, bump) = record_address(authority.key, program_id);
    if record_info.key != &expected {
        msg!("qubit: wrong attestation account for this authority");
        return Err(ProgramError::InvalidArgument);
    }

    if record_info.data_is_empty() {
        if nonce != 1 {
            msg!("qubit: a new record starts at nonce 1, got {}", nonce);
            return Err(ProgramError::InvalidInstructionData);
        }
        let rent = Rent::get()?;
        let lamports = rent.minimum_balance(RECORD_LEN);
        let create = create_account_instruction(
            authority.key,
            record_info.key,
            lamports,
            RECORD_LEN as u64,
            program_id,
        );
        invoke_signed(
            &create,
            &[authority.clone(), record_info.clone(), system_program.clone()],
            &[&[SEED_PREFIX, authority.key.as_ref(), &[bump]]],
        )?;
        let mut raw = record_info.try_borrow_mut_data()?;
        let record = Record {
            authority: *authority.key,
            pq_key_hash,
            digest,
            nonce,
            scheme,
            consumed: false,
            bump,
        };
        record.serialize_into(&mut raw);
    } else {
        let existing = Record::deserialize(&record_info.try_borrow_data()?)?;
        if existing.authority != *authority.key {
            msg!("qubit: only the recorded authority may attest");
            return Err(ProgramError::MissingRequiredSignature);
        }
        if nonce != existing.nonce + 1 {
            msg!(
                "qubit: nonce must be {} (strictly increasing), got {}",
                existing.nonce + 1,
                nonce
            );
            return Err(ProgramError::InvalidInstructionData);
        }
        let mut raw = record_info.try_borrow_mut_data()?;
        let record = Record {
            authority: *authority.key,
            pq_key_hash,
            digest,
            nonce,
            scheme,
            consumed: false,
            bump,
        };
        record.serialize_into(&mut raw);
    }

    msg!("qubit: attested nonce {} digest {:02x?}", nonce, &digest[..4]);
    Ok(())
}

/// data: digest(32)
fn consume(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() != 32 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let accounts_iter = &mut accounts.iter();
    let record_info = next_account_info(accounts_iter)?;
    // The signer here is whoever is submitting the spend; the record decides
    // whether that spend was attested, not who is asking.
    let _payer = next_account_info(accounts_iter)?;

    let mut raw = record_info.try_borrow_mut_data()?;
    let mut record = Record::deserialize(&raw)?;
    // The account must be the PDA of the authority it names, so a look-alike
    // account with the right bytes cannot stand in for a real attestation.
    let (expected, _) = record_address(&record.authority, program_id);
    if record_info.key != &expected {
        msg!("qubit: not the attestation PDA for this authority");
        return Err(ProgramError::InvalidArgument);
    }
    if record.consumed {
        msg!("qubit: attestation already consumed; this is a replay");
        return Err(ProgramError::InvalidAccountData);
    }
    if record.digest != data {
        msg!("qubit: digest does not match the attested claim");
        return Err(ProgramError::InvalidInstructionData);
    }
    record.consumed = true;
    record.serialize_into(&mut raw);
    msg!("qubit: consumed digest {:02x?}", &data[..4]);
    Ok(())
}

/// data: root(8 LE) — a primitive 2N-th root of unity, computed and checked by
/// the test harness so the measured region contains only the transform.
fn bench_ntt(data: &[u8]) -> ProgramResult {
    if data.len() != 8 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let mut root_bytes = [0u8; 8];
    root_bytes.copy_from_slice(&data[0..8]);
    let root = u64::from_le_bytes(root_bytes);
    if root < 2 || root >= ntt::Q {
        return Err(ProgramError::InvalidInstructionData);
    }

    // Heap, not stack: SBF caps a stack frame at 4 KiB and this needs three
    // 512-coefficient buffers (12 KiB). The program's heap is 32 KiB.
    let mut original: Vec<u64> = vec![0u64; ntt::N];
    ntt::fill_vector(&mut original, 0x51_b1_7);

    let mut forward = original.clone();
    ntt::ntt(&mut forward, root);

    let mut round_trip = forward.clone();
    ntt::intt(&mut round_trip, root);

    let round_trip_ok = round_trip == original;
    let changed = forward != original;

    let mut out = [0u8; 32];
    out[0..8].copy_from_slice(&ntt::checksum(&original).to_le_bytes());
    out[8..16].copy_from_slice(&ntt::checksum(&forward).to_le_bytes());
    out[16..24].copy_from_slice(&ntt::checksum(&round_trip).to_le_bytes());
    out[24] = u8::from(round_trip_ok);
    out[25] = u8::from(changed);
    out[26..32].copy_from_slice(&forward[0].to_le_bytes()[0..6]);
    set_return_data(&out);

    msg!(
        "qubit: ntt round_trip={} changed={} coeff0={}",
        round_trip_ok,
        changed,
        forward[0]
    );
    if !round_trip_ok {
        return Err(ProgramError::InvalidArgument);
    }
    Ok(())
}

#[cfg(not(feature = "no-entrypoint"))]
solana_security_txt::security_txt! {
    name: "QuBit",
    project_url: "https://github.com/fariztiger/galactic/tree/main/arkitek/qubit",
    contacts: "email:tigerhyip@gmail.com",
    policy: "https://github.com/fariztiger/galactic/blob/main/arkitek/qubit/programs/qubit-programs/SECURITY.md",
    source_code: "https://github.com/fariztiger/galactic"
}
