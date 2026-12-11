//! SBF-runnable tests: they exercise the program inside the Solana VM, which is
//! the only place a compute-unit number means anything.
//!
//! **These are ignored, and that is a known defect, not a pass.** Run them with
//! `cargo test -- --ignored`. Under `solana-program-test` the program is written
//! into its account and then rejected at execution — the ledger only says
//! "Program is not deployed". A hello-world program built by the same compiler
//! and run under the same harness fails identically, so the cause is the crate
//! and CLI release pairing, not this program: `solana-program-test` ships
//! separately from the compiler and lags it. The same checks and the same
//! measurement run green in CI against `solana-test-validator` instead — see
//! ../harness/qubit-check.mjs. Keep this file: it is the harness to return to
//! once the crate line and the CLI line are the same release again.

use qubit_programs::ntt::{powmod, Q};
use qubit_programs::{record_address, RECORD_LEN, TAG_BENCH, TAG_CONSUME, TAG_RECORD};
use solana_program_test::ProgramTest;
use solana_sdk::{
    instruction::{AccountMeta, Instruction},
    pubkey::Pubkey,
    signature::{Keypair, Signer},
    transaction::Transaction,
};

fn record_ix(program_id: &Pubkey, record: &Pubkey, authority: &Pubkey, digest: [u8; 32], nonce: u64) -> Instruction {
    let mut data = vec![TAG_RECORD];
    data.extend_from_slice(&digest);
    data.extend_from_slice(&nonce.to_le_bytes());
    data.push(1); // scheme: falcon-512
    data.extend_from_slice(&[7u8; 32]); // pq_key_hash
    Instruction {
        program_id: *program_id,
        accounts: vec![
            AccountMeta::new(*record, false),
            AccountMeta::new(*authority, true),
            AccountMeta::new_readonly(Pubkey::default(), false) // system program,
        ],
        data,
    }
}

fn consume_ix(program_id: &Pubkey, record: &Pubkey, payer: &Pubkey, digest: [u8; 32]) -> Instruction {
    let mut data = vec![TAG_CONSUME];
    data.extend_from_slice(&digest);
    Instruction {
        program_id: *program_id,
        accounts: vec![AccountMeta::new(*record, false), AccountMeta::new_readonly(*payer, true)],
        data,
    }
}

#[tokio::test]
#[ignore = "solana-program-test rejects the CI-built ELF at execution; see the module docs"]
async fn attestation_is_recorded_once_and_consumed_once() {
    let program_id = Pubkey::new_unique();
    let mut program_test = ProgramTest::default();
    // None = load the SBF binary cargo-test-sbf just built, so the program runs
    // in the VM and the compute-unit figures are real.
    program_test.add_program("qubit_programs", program_id, None);
    let (banks_client, payer, recent_blockhash) = program_test.start().await;

    let diag = |a: Option<solana_sdk::account::Account>| match a {
        Some(a) => format!("executable={} owner={} len={}", a.executable, a.owner, a.data.len()),
        None => "MISSING".to_string(),
    };
    let program_account = banks_client.get_account(program_id).await.unwrap();

    let authority = Keypair::new();
    let (record, _bump) = record_address(&authority.pubkey(), &program_id);
    let digest = [42u8; 32];

    // 1. first attestation
    let tx = Transaction::new_signed_with_payer(
        &[record_ix(&program_id, &record, &authority.pubkey(), digest, 1)],
        Some(&payer.pubkey()),
        &[&payer, &authority],
        recent_blockhash,
    );
    if let Err(e) = banks_client.process_transaction(tx).await {
        let after = banks_client.get_account(program_id).await.unwrap();
        panic!(
            "first attestation should land: {e:?}; program {} account before: {} after: {}; deploy dir: {:?}",
            program_id,
            diag(program_account),
            diag(after),
            std::env::var("BPF_OUT_DIR").or_else(|_| std::env::var("SBF_OUT_DIR")),
        );
    }

    let account = banks_client.get_account(record).await.unwrap().expect("record exists");
    assert_eq!(account.data.len(), RECORD_LEN);
    assert_eq!(&account.data[0..8], b"qubitv1\0");
    assert_eq!(&account.data[72..104], &digest);
    assert_eq!(u64::from_le_bytes(account.data[104..112].try_into().unwrap()), 1);
    assert_eq!(account.data[113], 0, "not consumed yet");

    // 2. a nonce that skips ahead is rejected
    let blockhash = banks_client.get_latest_blockhash().await.unwrap();
    let tx = Transaction::new_signed_with_payer(
        &[record_ix(&program_id, &record, &authority.pubkey(), digest, 5)],
        Some(&payer.pubkey()),
        &[&payer, &authority],
        blockhash,
    );
    assert!(banks_client.process_transaction(tx).await.is_err(), "skipped nonce must fail");

    // 3. a different digest cannot be consumed
    let blockhash = banks_client.get_latest_blockhash().await.unwrap();
    let tx = Transaction::new_signed_with_payer(
        &[consume_ix(&program_id, &record, &payer.pubkey(), [43u8; 32])],
        Some(&payer.pubkey()),
        &[&payer],
        blockhash,
    );
    assert!(banks_client.process_transaction(tx).await.is_err(), "wrong digest must fail");

    // 4. the right digest is consumed
    let blockhash = banks_client.get_latest_blockhash().await.unwrap();
    let tx = Transaction::new_signed_with_payer(
        &[consume_ix(&program_id, &record, &payer.pubkey(), digest)],
        Some(&payer.pubkey()),
        &[&payer],
        blockhash,
    );
    banks_client.process_transaction(tx).await.expect("consume should land");
    let account = banks_client.get_account(record).await.unwrap().unwrap();
    assert_eq!(account.data[113], 1, "consumed flag set");

    // 5. replaying the same digest fails
    let blockhash = banks_client.get_latest_blockhash().await.unwrap();
    let tx = Transaction::new_signed_with_payer(
        &[consume_ix(&program_id, &record, &payer.pubkey(), digest)],
        Some(&payer.pubkey()),
        &[&payer],
        blockhash,
    );
    assert!(banks_client.process_transaction(tx).await.is_err(), "replay must fail");

    // 6. a fresh attestation (nonce 2) opens a new window
    let fresh = [44u8; 32];
    let blockhash = banks_client.get_latest_blockhash().await.unwrap();
    let tx = Transaction::new_signed_with_payer(
        &[record_ix(&program_id, &record, &authority.pubkey(), fresh, 2)],
        Some(&payer.pubkey()),
        &[&payer, &authority],
        blockhash,
    );
    banks_client.process_transaction(tx).await.expect("second attestation should land");
    let account = banks_client.get_account(record).await.unwrap().unwrap();
    assert_eq!(&account.data[72..104], &fresh);
    assert_eq!(account.data[113], 0, "consumed flag resets with a new attestation");
}

/// Phase 4c's deciding measurement: what does one Falcon-512 transform cost?
#[tokio::test]
#[ignore = "solana-program-test rejects the CI-built ELF at execution; see the module docs"]
async fn measure_ntt_compute_units() {
    let program_id = Pubkey::new_unique();
    let mut program_test = ProgramTest::default();
    program_test.add_program("qubit_programs", program_id, None);
    // A v1 transaction may spend up to 1.4M CU; give the simulation headroom so
    // a failure here means "too expensive", not "budget misconfigured".
    program_test.set_compute_max_units(1_400_000);
    let (banks_client, payer, recent_blockhash) = program_test.start().await;

    let root = primitive_root();
    let mut data = vec![TAG_BENCH];
    data.extend_from_slice(&root.to_le_bytes());
    let ix = Instruction {
        program_id,
        accounts: vec![AccountMeta::new_readonly(payer.pubkey(), true)],
        data,
    };
    let tx = Transaction::new_signed_with_payer(&[ix], Some(&payer.pubkey()), &[&payer], recent_blockhash);

    let simulation = banks_client
        .simulate_transaction(tx)
        .await
        .expect("simulation should run");
    assert!(
        simulation.result.is_none() || simulation.result == Some(Ok(())),
        "bench instruction failed: {:?}",
        simulation.result
    );
    let details = simulation.simulation_details.expect("simulation details");
    let return_data = details.return_data.expect("program must return data").data;
    assert_eq!(return_data.len(), 32, "program returned a fingerprint");
    assert_eq!(return_data[24], 1, "forward+inverse round trip must reproduce the input");
    assert_eq!(return_data[25], 1, "the forward transform must change the vector");
    assert_eq!(
        &return_data[0..8],
        &return_data[16..24],
        "checksum of the round trip must equal the original"
    );

    let per_transform = details.units_consumed / 2;
    println!("CU_TOTAL={}", details.units_consumed);
    println!("CU_PER_NTT={per_transform}");
    println!("CU_BUDGET_PER_INSTRUCTION=200000");
    println!("CU_BUDGET_PER_TX_V1=1400000");
    println!(
        "VERDICT={}",
        if per_transform < 200_000 { "fits" } else { "over budget" }
    );
}

/// A primitive 1024-th root of unity mod 12289, found by search so the test
/// proves the value rather than trusting a constant.
fn primitive_root() -> u64 {
    for candidate in 2..Q {
        if powmod(candidate, 1024) == 1 && powmod(candidate, 512) == Q - 1 {
            return candidate;
        }
    }
    panic!("no primitive 1024-th root of unity mod {Q}");
}
